import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  BUCKET_FACTURAS,
  resolverUrlFactura,
  rutaFactura,
} from "@/lib/services/facturaStorage";
import {
  enviarFacturaPorCorreo,
  type AdjuntoCorreo,
} from "@/lib/services/email";
import type { EntidadEmisora } from "@/lib/supabase/types";
import {
  facturacionHabilitada,
  MENSAJE_FACTURACION_DESHABILITADA,
} from "@/lib/config/features";
import { puedeOperarFacturacion } from "@/lib/utils/roles";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AdminClient = ReturnType<typeof createAdminClient>;

async function descargarArchivo(
  admin: AdminClient,
  valor: string | null | undefined,
  uuid: string,
  tipo: "xml" | "pdf",
): Promise<Buffer | null> {
  if (valor && /^https?:\/\//i.test(valor)) {
    try {
      const res = await fetch(valor);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    } catch {
      // Si la URL pública ya no funciona, se intenta la ruta privada.
    }
  }

  const path = rutaFactura(valor, uuid, tipo);
  if (!path) return null;

  try {
    const { data, error } = await admin.storage
      .from(BUCKET_FACTURAS)
      .download(path);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  } catch {
    return null;
  }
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

  const uuid = principal.factura_uuid as string | null;
  if (!uuid || principal.factura_estado === "cancelada") {
    return NextResponse.json(
      { error: "El pedido no tiene una factura vigente" },
      { status: 400 },
    );
  }

  const clienteEmail = String(principal.cliente_email ?? "").trim();
  if (!clienteEmail) {
    return NextResponse.json(
      { error: "El pedido no tiene correo del cliente." },
      { status: 400 },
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
  }

  const [pdfBuffer, xmlBuffer, pdfUrl, xmlUrl] = await Promise.all([
    descargarArchivo(
      admin,
      principal.factura_pdf_url as string | null,
      uuid,
      "pdf",
    ),
    descargarArchivo(
      admin,
      principal.factura_xml_url as string | null,
      uuid,
      "xml",
    ),
    resolverUrlFactura(
      admin,
      principal.factura_pdf_url as string | null,
      uuid,
      "pdf",
      "",
      60 * 60 * 24 * 7,
    ),
    resolverUrlFactura(
      admin,
      principal.factura_xml_url as string | null,
      uuid,
      "xml",
      "",
      60 * 60 * 24 * 7,
    ),
  ]);

  if (!pdfBuffer && !xmlBuffer && !pdfUrl && !xmlUrl) {
    return NextResponse.json(
      { error: "No están disponibles los archivos de la factura." },
      { status: 400 },
    );
  }

  const adjuntos: AdjuntoCorreo[] = [];
  if (pdfBuffer) {
    adjuntos.push({
      filename: `${uuid}.pdf`,
      content: pdfBuffer.toString("base64"),
      contentType: "application/pdf",
    });
  }
  if (xmlBuffer) {
    adjuntos.push({
      filename: `${uuid}.xml`,
      content: xmlBuffer.toString("base64"),
      contentType: "application/xml",
    });
  }

  try {
    await enviarFacturaPorCorreo({
      to: clienteEmail,
      clienteNombre: String(principal.cliente_nombre ?? "Cliente"),
      numeroPedido: String(
        principal.numero_pedido ?? principal.factura_numero ?? id,
      ),
      uuid,
      pdfUrl,
      xmlUrl,
      emisorNombre: entidad?.nombre_comercial,
      adjuntos,
    });
  } catch (err) {
    console.error("Error al reenviar factura por correo:", err);
    const mensaje =
      err instanceof Error ? err.message : "Error al enviar la factura";
    return NextResponse.json({ error: mensaje }, { status: 502 });
  }

  const ids = principal.factura_numero
    ? ((await admin
        .from("pedidos")
        .select("id")
        .eq("factura_numero", principal.factura_numero as string)
        .then((r) => (r.data ?? []).map((p) => p.id))) as string[])
    : [principal.id as string];

  await admin
    .from("pedidos")
    .update({ factura_email_enviado: new Date().toISOString() })
    .in("id", ids);

  return NextResponse.json({
    success: true,
    emailEnviado: true,
    destinatario: clienteEmail,
  });
}
