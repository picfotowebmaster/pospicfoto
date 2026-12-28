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
    return NextResponse.json(
      { error: "id de factura global requerido" },
      { status: 400 },
    );
  }

  const admin = createAdminClient();

  const { data: global, error: globalErr } = await admin
    .from("facturas_globales")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (globalErr) {
    return NextResponse.json(
      { error: "Error al consultar la factura global" },
      { status: 500 },
    );
  }

  if (!global) {
    return NextResponse.json(
      { error: "Factura global no encontrada" },
      { status: 404 },
    );
  }

  let entidad: EntidadEmisora | null = null;
  if (global.entidad_emisora_id) {
    const { data } = await admin
      .from("entidades_emisoras")
      .select("*")
      .eq("id", global.entidad_emisora_id)
      .maybeSingle();
    entidad = (data as EntidadEmisora | null) ?? null;
  }

  const configFacturacion = resolverConfigFacturacion(entidad);
  const errorConfig = validarConfigFacturacion(configFacturacion);
  if (errorConfig) {
    return NextResponse.json({ error: errorConfig }, { status: 503 });
  }

  if (global.estado === "cancelada") {
    return NextResponse.json({
      success: true,
      estado: "cancelada",
      yaCancelada: true,
    });
  }

  if (!global.uuid) {
    return NextResponse.json(
      { error: "La factura global no tiene UUID" },
      { status: 400 },
    );
  }

  let respuesta;
  try {
    respuesta = await comprobarStatusCancelacion(
      {
        url: configFacturacion.urlCancelacion,
        usuario: configFacturacion.usuario,
        password: configFacturacion.password,
      },
      global.uuid,
    );
  } catch (err) {
    console.error(
      "FacturemosYa comprobarStatusCancelacion factura global error:",
      err,
    );
    const mensaje =
      err instanceof Error ? err.message : "Error de conexión con FacturemosYa";
    return NextResponse.json({ error: mensaje }, { status: 502 });
  }

  const resultado = interpretarEstatusCancelacion(respuesta);

  if (resultado.estado === "cancelada") {
    await admin
      .from("facturas_globales")
      .update({
        estado: "cancelada",
        cancelacion_acuse: resultado.descripcion,
        cancelacion_fecha: new Date().toISOString(),
        cancelacion_pendiente_desde: null,
      })
      .eq("id", global.id);

    await admin
      .from("pedidos")
      .update({
        factura_global_id: null,
        factura_global_incluida_en: null,
      })
      .eq("factura_global_id", global.id);

    return NextResponse.json({
      success: true,
      estado: "cancelada",
      descripcion: resultado.descripcion,
      fecha: respuesta.fecha,
    });
  }

  if (resultado.estado === "cancelacion_pendiente") {
    await admin
      .from("facturas_globales")
      .update({
        estado: "cancelacion_pendiente",
        cancelacion_acuse: resultado.descripcion,
        cancelacion_pendiente_desde:
          global.cancelacion_pendiente_desde ?? new Date().toISOString(),
      })
      .eq("id", global.id);

    return NextResponse.json({
      success: true,
      estado: "cancelacion_pendiente",
      descripcion: resultado.descripcion,
      fecha: respuesta.fecha,
    });
  }

  if (resultado.estado === "rechazada") {
    await admin
      .from("facturas_globales")
      .update({
        estado: "emitida",
        cancelacion_acuse: resultado.descripcion,
        cancelacion_pendiente_desde: null,
      })
      .eq("id", global.id);

    return NextResponse.json(
      { success: false, estado: "rechazada", error: resultado.descripcion },
      { status: 409 },
    );
  }

  return NextResponse.json(
    { success: false, estado: "desconocido", error: resultado.descripcion },
    { status: 502 },
  );
}
