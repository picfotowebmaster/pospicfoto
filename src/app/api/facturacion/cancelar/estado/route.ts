import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  comprobarStatusCancelacion,
  interpretarEstatusCancelacion,
} from "@/lib/services/facturemosyaCancelacion";
import {
  resolverConfigFacturacion,
  validarConfigFacturacion,
} from "@/lib/services/facturacionConfig";
import { puedeOperarFacturacion } from "@/lib/utils/roles";
import type { EntidadEmisora } from "@/lib/supabase/types";
import {
  facturacionHabilitada,
  MENSAJE_FACTURACION_DESHABILITADA,
} from "@/lib/config/features";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  let entidad: EntidadEmisora | null = null;
  if (principal.entidad_emisora_id) {
    const { data } = await admin
      .from("entidades_emisoras")
      .select("*")
      .eq("id", principal.entidad_emisora_id as string)
      .maybeSingle();
    entidad = (data as EntidadEmisora | null) ?? null;
  }

  const configFacturacion = resolverConfigFacturacion(entidad);
  const errorConfig = validarConfigFacturacion(configFacturacion);
  if (errorConfig) {
    return NextResponse.json({ error: errorConfig }, { status: 503 });
  }

  const uuid = principal.factura_uuid as string | null;
  if (!uuid) {
    return NextResponse.json(
      { error: "El pedido no tiene una factura emitida" },
      { status: 400 },
    );
  }

  if (principal.factura_estado === "cancelada") {
    return NextResponse.json({
      success: true,
      estado: "cancelada",
      yaCancelada: true,
    });
  }

  let respuesta;
  try {
    respuesta = await comprobarStatusCancelacion(
      {
        url: configFacturacion.urlCancelacion,
        usuario: configFacturacion.usuario,
        password: configFacturacion.password,
      },
      uuid,
    );
  } catch (err) {
    console.error("FacturemosYa comprobarStatusCancelacion error:", err);
    const mensaje =
      err instanceof Error ? err.message : "Error de conexión con FacturemosYa";
    return NextResponse.json({ error: mensaje }, { status: 502 });
  }

  const resultado = interpretarEstatusCancelacion(respuesta);

  const ids = principal.factura_numero
    ? ((await admin
        .from("pedidos")
        .select("id")
        .eq("factura_numero", principal.factura_numero as string)
        .then((r) => (r.data ?? []).map((p) => p.id))) as string[])
    : [principal.id as string];

  if (resultado.estado === "cancelada") {
    await admin
      .from("pedidos")
      .update({
        factura_estado: "cancelada",
        factura_cancelacion_acuse: resultado.descripcion,
        factura_cancelacion_fecha: new Date().toISOString(),
      })
      .in("id", ids);

    return NextResponse.json({
      success: true,
      estado: "cancelada",
      descripcion: resultado.descripcion,
      fecha: respuesta.fecha,
    });
  }

  if (resultado.estado === "cancelacion_pendiente") {
    await admin
      .from("pedidos")
      .update({
        factura_estado: "cancelacion_pendiente",
        factura_cancelacion_acuse: resultado.descripcion,
      })
      .in("id", ids);

    return NextResponse.json({
      success: true,
      estado: "cancelacion_pendiente",
      descripcion: resultado.descripcion,
      fecha: respuesta.fecha,
    });
  }

  if (resultado.estado === "rechazada") {
    await admin
      .from("pedidos")
      .update({
        factura_estado: "emitida",
        factura_cancelacion_acuse: resultado.descripcion,
      })
      .in("id", ids);

    return NextResponse.json(
      { success: false, estado: "rechazada", error: resultado.descripcion },
      { status: 409 },
    );
  }

  return NextResponse.json(
    {
      success: false,
      estado: "desconocido",
      error: resultado.descripcion,
    },
    { status: 502 },
  );
}
