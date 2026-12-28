import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  construirDocumentoTxt,
  extraerUUIDTimbre,
  pareceXmlCfdi,
  type LineaFactura,
  type ReceptorFactura,
} from "@/lib/services/facturacion";
import { timbrarTxt } from "@/lib/services/facturemosya";
import { formatearErrorFacturemosya } from "@/lib/services/facturemosyaErrores";
import { enviarFacturaPorCorreo, type AdjuntoCorreo } from "@/lib/services/email";
import {
  resolverUrlFactura,
  subirFacturaAStorage,
} from "@/lib/services/facturaStorage";
import {
  resolverConfigFacturacion,
  validarConfigFacturacion,
} from "@/lib/services/facturacionConfig";
import { puedeOperarFacturacion } from "@/lib/utils/roles";
import {
  esRfcPublicoGeneral,
  normalizarRfc,
  pedidoPagado,
  validarDatosFiscales,
} from "@/lib/utils/fiscal";
import type { EntidadEmisora } from "@/lib/supabase/types";
import {
  facturacionHabilitada,
  MENSAJE_FACTURACION_DESHABILITADA,
} from "@/lib/config/features";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AdminClient = ReturnType<typeof createAdminClient>;

function mapearFormaPago(metodoPago: string | null | undefined): string {
  if (metodoPago === "Tarjeta") return "04";
  if (metodoPago === "Transferencia" || metodoPago === "Depósito") return "03";
  return "01";
}

function mapearFormaPagoFinal(
  principal: Record<string, unknown>,
  pagos: { tipo: string; metodo_pago: string }[] = [],
): string {
  const metodosDistintos = new Set(
    pagos
      .map((pago) => pago.metodo_pago)
      .filter((metodo): metodo is string => Boolean(metodo)),
  );

  if (metodosDistintos.size > 1) return "99";
  if (metodosDistintos.size === 1) {
    return mapearFormaPago([...metodosDistintos][0]);
  }

  const metodoAnticipo = principal.metodo_pago as string | null | undefined;
  const metodoSaldo = principal.saldo_metodo_pago as string | null | undefined;
  const anticipo = Number(principal.anticipo ?? 0);

  if (anticipo > 0) {
    if (
      principal.saldo_cobrado &&
      metodoSaldo &&
      metodoAnticipo &&
      metodoSaldo !== metodoAnticipo
    ) {
      return "99";
    }
    return mapearFormaPago(metodoAnticipo);
  }

  return mapearFormaPago(metodoSaldo || metodoAnticipo);
}

async function actualizarFactura(
  admin: AdminClient,
  ids: string[],
  cambios: Record<string, unknown>,
): Promise<boolean> {
  const { error } = await admin.from("pedidos").update(cambios).in("id", ids);
  if (error) {
    console.error("No se pudo actualizar el estado de facturación:", error);
    return false;
  }
  return true;
}

export async function POST(request: NextRequest) {
  if (!facturacionHabilitada()) {
    return NextResponse.json(
      { error: MENSAJE_FACTURACION_DESHABILITADA },
      { status: 503 },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { error: "Configuración de Supabase faltante" },
      { status: 500 },
    );
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll() {
        // no-op en API route
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("rol")
    .eq("id", user.id)
    .single();

  if (!profile || !puedeOperarFacturacion(profile.rol)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  let body: { id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const id = body?.id;
  if (!id || typeof id !== "string") {
    return NextResponse.json({ error: "id requerido" }, { status: 400 });
  }

  const admin = createAdminClient();

  let principal: Record<string, unknown> | null = null;

  const { data: porNumero } = await admin
    .from("pedidos")
    .select("*")
    .eq("numero_pedido", id)
    .maybeSingle();

  if (porNumero) {
    principal = porNumero as unknown as Record<string, unknown>;
  } else if (UUID_RE.test(id)) {
    const { data: porId } = await admin
      .from("pedidos")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    principal = (porId as unknown as Record<string, unknown>) ?? null;
  }

  if (!principal) {
    return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  }

  const { data: pagosPrincipal, error: pagosPrincipalError } = await admin
    .from("pagos_pedido")
    .select("tipo, metodo_pago")
    .eq("pedido_id", principal.id as string);

  if (pagosPrincipalError) {
    console.error(
      "No se pudieron leer los pagos del pedido para la factura:",
      pagosPrincipalError,
    );
  }

  let entidad: EntidadEmisora | null = null;
  if (principal.entidad_emisora_id) {
    const { data } = await admin
      .from("entidades_emisoras")
      .select("*")
      .eq("id", principal.entidad_emisora_id as string)
      .maybeSingle();
    entidad = (data as EntidadEmisora | null) ?? null;

    if (!entidad) {
      return NextResponse.json(
        { error: "La razón social del pedido no existe." },
        { status: 400 },
      );
    }
    if (entidad.activo === false) {
      return NextResponse.json(
        { error: "La razón social del pedido está inactiva y no puede facturar." },
        { status: 400 },
      );
    }
  }

  const configFacturacion = resolverConfigFacturacion(entidad);
  const errorConfig = validarConfigFacturacion(configFacturacion);
  if (errorConfig) {
    return NextResponse.json({ error: errorConfig }, { status: 503 });
  }

  const facturaVigente =
    Boolean(principal.factura_uuid) && principal.factura_estado !== "cancelada";

  if (facturaVigente) {
    const xmlUrl = await resolverUrlFactura(
      admin,
      principal.factura_xml_url as string | null,
      principal.factura_uuid as string,
      "xml",
    );
    const pdfUrl = await resolverUrlFactura(
      admin,
      principal.factura_pdf_url as string | null,
      principal.factura_uuid as string,
      "pdf",
    );
    return NextResponse.json({
      success: true,
      uuid: principal.factura_uuid,
      xmlUrl,
      pdfUrl,
      yaEmitida: true,
    });
  }

  if (principal.factura_global_id) {
    return NextResponse.json(
      {
        error:
          "El pedido ya está incluido en una factura global y no puede facturarse individualmente.",
      },
      { status: 400 },
    );
  }

  const clave =
    (principal.factura_numero as string | null) ??
    (principal.numero_pedido as string | null);

  if (!clave) {
    return NextResponse.json(
      { error: "El pedido no tiene número de factura" },
      { status: 400 },
    );
  }

  let pedidosData: Record<string, unknown>[] = [];
  if (principal.factura_numero) {
    const { data } = await admin
      .from("pedidos")
      .select("*, detalle_pedidos(*)")
      .eq("factura_numero", clave);
    pedidosData = (data as unknown as Record<string, unknown>[]) ?? [];
  } else {
    const { data } = await admin
      .from("pedidos")
      .select("*, detalle_pedidos(*)")
      .eq("numero_pedido", clave);
    pedidosData = (data as unknown as Record<string, unknown>[]) ?? [];
  }

  if (pedidosData.length === 0) {
    return NextResponse.json(
      { error: "No se encontraron pedidos para facturar" },
      { status: 404 },
    );
  }

  const todosPagados = pedidosData.every((p) =>
    pedidoPagado(
      p as unknown as {
        total: number;
        anticipo: number;
        saldo_cobrado?: boolean | null;
      },
    ),
  );

  if (!todosPagados) {
    return NextResponse.json(
      {
        error:
          "El pedido debe estar pagado en su totalidad para poder facturarse.",
      },
      { status: 400 },
    );
  }

  const rfc = normalizarRfc(String(principal.cliente_rfc ?? ""));
  const razonSocial = String(principal.cliente_razon_social ?? "").trim();
  const regimenFiscal = String(principal.cliente_regimen_fiscal ?? "").trim();
  const usoCfdi = String(principal.cliente_uso_cfdi ?? "").trim();
  const cpFiscal = String(principal.cliente_cp_fiscal ?? "").trim();
  const emailCliente = String(principal.cliente_email ?? "").trim();

  if (!rfc) {
    return NextResponse.json(
      {
        error:
          "Sin RFC no se puede emitir factura individual; el pedido se incluirá en la factura global mensual.",
      },
      { status: 400 },
    );
  }

  if (esRfcPublicoGeneral(rfc)) {
    return NextResponse.json(
      {
        error:
          "El RFC XAXX010101000 corresponde a público en general; el pedido se incluirá en la factura global mensual.",
      },
      { status: 400 },
    );
  }

  const erroresFiscales = validarDatosFiscales({
    cliente_rfc: rfc,
    cliente_razon_social: razonSocial,
    cliente_regimen_fiscal: regimenFiscal,
    cliente_uso_cfdi: usoCfdi,
    cliente_cp_fiscal: cpFiscal,
    cliente_email: emailCliente,
  });

  if (erroresFiscales.length > 0) {
    return NextResponse.json(
      {
        error: `Faltan datos fiscales del comprador: ${erroresFiscales.join(", ")}.`,
      },
      { status: 400 },
    );
  }

  const receptor: ReceptorFactura = {
    rfc,
    nombre: razonSocial,
    usoCfdi,
    regimenFiscal,
    cpFiscal,
  };

  const lineas: LineaFactura[] = pedidosData.flatMap((p) => {
    const detalles = (p.detalle_pedidos ?? []) as Record<string, unknown>[];
    return detalles.map((d) => ({
      producto_nombre: String(d.producto_nombre ?? ""),
      cantidad: Number(d.cantidad ?? 0),
      precio_unitario: Number(d.precio_unitario ?? 0),
    }));
  });

  if (lineas.length === 0 || lineas.some((l) => l.cantidad <= 0)) {
    return NextResponse.json(
      { error: "El pedido no tiene conceptos válidos" },
      { status: 400 },
    );
  }

  const ids = pedidosData.map((p) => p.id as string);

  const { data: reclamados, error: claimError } = await admin.rpc(
    "reclamar_factura_pedidos",
    { p_ids: ids },
  );

  if (claimError) {
    console.error("Error al reclamar pedidos para facturación:", claimError);
    return NextResponse.json(
      { error: "No se pudo iniciar la facturación. Intenta nuevamente." },
      { status: 500 },
    );
  }

  const idsReclamados = ((reclamados ?? []) as unknown[])
    .map((r) =>
      typeof r === "string" ? r : ((r as { id?: string } | null)?.id ?? ""),
    )
    .filter(Boolean);

  if (idsReclamados.length !== ids.length) {
    return NextResponse.json(
      {
        error:
          "El pedido ya está en proceso de facturación o ya fue facturado. Espera unos minutos o revisa su estatus.",
      },
      { status: 409 },
    );
  }

  const { data: folioData, error: folioError } = entidad
    ? await admin.rpc("generar_folio_factura_entidad", {
        p_entidad_id: entidad.id,
      })
    : await admin.rpc("generar_folio_factura");

  if (folioError) {
    console.error("Error al generar folio de factura:", folioError);
    await actualizarFactura(admin, ids, {
      factura_estado: "error",
      factura_error: "No se pudo generar el folio de la factura.",
      factura_procesando_desde: null,
    });
    return NextResponse.json(
      { error: "No se pudo generar el folio de la factura." },
      { status: 500 },
    );
  }

  const folioFactura = String(folioData ?? Date.now());
  const serieFactura = configFacturacion.serie;

  const documento = construirDocumentoTxt(lineas, {
    tasaIVA: 0.16,
    regimenEmisor: configFacturacion.regimenEmisor,
    cpExpedicion: configFacturacion.cpExpedicion,
    folio: folioFactura,
    serie: serieFactura,
    formaPago: mapearFormaPagoFinal(
      principal,
      (pagosPrincipal ?? []) as { tipo: string; metodo_pago: string }[],
    ),
    metodoPago: "PUE",
    receptor,
    global: false,
  });

  let respuesta;
  try {
    respuesta = await timbrarTxt(
      {
        url: configFacturacion.url,
        usuario: configFacturacion.usuario,
        password: configFacturacion.password,
      },
      documento,
      "0",
    );
  } catch (err) {
    console.error("FacturemosYa timbrarTxt error:", err);
    const mensaje =
      err instanceof Error ? err.message : "Error de conexión con FacturemosYa";
    await actualizarFactura(admin, ids, {
      factura_estado: "error",
      factura_error: mensaje,
      factura_procesando_desde: null,
    });
    return NextResponse.json({ error: mensaje }, { status: 502 });
  }

  if (respuesta.codigo !== "201") {
    console.error(
      "FacturemosYa respuesta con error:",
      respuesta.codigo,
      respuesta.descripcion,
    );
    const mensaje = formatearErrorFacturemosya(
      respuesta.codigo,
      respuesta.descripcion,
    );
    await actualizarFactura(admin, ids, {
      factura_estado: "error",
      factura_error: mensaje,
      factura_procesando_desde: null,
    });
    return NextResponse.json({ error: mensaje }, { status: 502 });
  }

  const uuid = extraerUUIDTimbre(respuesta.timbrefiscal);
  if (!uuid) {
    const mensaje =
      "FacturemosYa reportó la factura como timbrada, pero no devolvió un UUID válido. No reintentes: revisa la factura en FacturemosYa antes de continuar.";
    console.error("FacturemosYa timbre sin UUID válido:", {
      codigo: respuesta.codigo,
      timbrefiscal: respuesta.timbrefiscal,
    });
    await actualizarFactura(admin, ids, {
      factura_estado: "revision",
      factura_error: mensaje,
      factura_procesando_desde: null,
    });
    return NextResponse.json({ error: mensaje }, { status: 502 });
  }

  const xmlValido = pareceXmlCfdi(respuesta.descripcion);
  const advertencias: string[] = [];
  if (!xmlValido) {
    advertencias.push("El XML no se recibió en un formato válido.");
    console.error("FacturemosYa no devolvió un XML reconocible en descripción.");
  }

  const archivos = await subirFacturaAStorage(
    admin,
    uuid,
    xmlValido ? respuesta.descripcion : "",
    respuesta.documentopdf,
  );

  if (xmlValido && !archivos.xmlPath) {
    advertencias.push("No se pudo guardar el XML.");
  }
  if (respuesta.documentopdf && !archivos.pdfPath) {
    advertencias.push("No se pudo guardar el PDF.");
  }

  const advertencia = advertencias.length > 0 ? advertencias.join(" ") : null;

  const actualizado = await actualizarFactura(admin, ids, {
    factura_uuid: uuid,
    factura_xml_url: archivos.xmlPath,
    factura_pdf_url: archivos.pdfPath,
    factura_estado: "emitida",
    factura_error: advertencia,
    factura_fecha: new Date().toISOString(),
    factura_serie: serieFactura,
    factura_folio: folioFactura,
    factura_procesando_desde: null,
    entidad_emisora_id:
      entidad?.id ?? (principal.entidad_emisora_id as string | null) ?? null,
  });

  if (!actualizado) {
    return NextResponse.json(
      {
        error:
          "La factura fue timbrada, pero no se pudo guardar la información del pedido. No reintentes: revisa FacturemosYa.",
      },
      { status: 500 },
    );
  }

  let emailEnviado = false;
  const clienteEmail = principal.cliente_email as string | null | undefined;
  if (clienteEmail) {
    try {
      const adjuntos: AdjuntoCorreo[] = [];
      if (respuesta.documentopdf) {
        adjuntos.push({
          filename: `${uuid}.pdf`,
          content: respuesta.documentopdf,
          contentType: "application/pdf",
        });
      }
      if (xmlValido) {
        adjuntos.push({
          filename: `${uuid}.xml`,
          content: Buffer.from(respuesta.descripcion).toString("base64"),
          contentType: "application/xml",
        });
      }

      await enviarFacturaPorCorreo({
        to: clienteEmail,
        clienteNombre: String(principal.cliente_nombre ?? "Cliente"),
        numeroPedido: String(principal.numero_pedido ?? clave),
        uuid,
        pdfUrl: archivos.pdfUrl,
        xmlUrl: archivos.xmlUrl,
        emisorNombre: entidad?.nombre_comercial,
        adjuntos,
      });

      await admin
        .from("pedidos")
        .update({ factura_email_enviado: new Date().toISOString() })
        .in("id", ids);

      emailEnviado = true;
      console.log(`Factura ${uuid} enviada por correo a ${clienteEmail}`);
    } catch (err) {
      console.error("Error al enviar factura por correo:", err);
    }
  }

  return NextResponse.json({
    success: true,
    uuid,
    xmlUrl: archivos.xmlUrl,
    pdfUrl: archivos.pdfUrl,
    emailEnviado,
    advertencia,
  });
}
