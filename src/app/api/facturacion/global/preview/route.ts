import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { desglosarTotales } from "@/lib/services/facturacion";
import {
  calcularPeriodo,
  construirLineasGlobal,
  contarPedidosGlobal,
  filtrarPedidosGlobal,
} from "@/lib/services/facturacionGlobal";
import type { Pedido } from "@/lib/supabase/types";
import {
  facturacionHabilitada,
  MENSAJE_FACTURACION_DESHABILITADA,
} from "@/lib/config/features";
import { puedeOperarFacturacion } from "@/lib/utils/roles";


function periodoActualMexico(): string {
  const partes: Record<string, string> = {};
  for (const parte of new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date())) {
    if (parte.type !== "literal") partes[parte.type] = parte.value;
  }
  return `${partes.year}-${partes.month}`;
}

export async function GET(request: NextRequest) {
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

  const periodo = request.nextUrl.searchParams.get("periodo");
  const entidadEmisoraId = request.nextUrl.searchParams.get(
    "entidad_emisora_id",
  );

  if (!periodo) {
    return NextResponse.json(
      { error: "El periodo es requerido (formato YYYY-MM)" },
      { status: 400 },
    );
  }
  if (!entidadEmisoraId) {
    return NextResponse.json(
      { error: "La razón social / sucursal es requerida" },
      { status: 400 },
    );
  }

  const info = calcularPeriodo(periodo);
  if (!info) {
    return NextResponse.json(
      { error: "Periodo inválido. Usa el formato YYYY-MM" },
      { status: 400 },
    );
  }

  const admin = createAdminClient();

  const { data: entidad } = await admin
    .from("entidades_emisoras")
    .select("id")
    .eq("id", entidadEmisoraId)
    .eq("activo", true)
    .maybeSingle();

  if (!entidad) {
    return NextResponse.json(
      { error: "Entidad emisora no encontrada o inactiva" },
      { status: 400 },
    );
  }

  const { data, error } = await admin
    .from("pedidos")
    .select("*, detalle_pedidos(*)")
    .eq("entidad_emisora_id", entidadEmisoraId)
    .gte("fecha_pago_total", info.desdeISO)
    .lt("fecha_pago_total", info.hastaISO)
    .is("factura_uuid", null)
    .is("factura_global_id", null)
    .neq("estado", "cancelado");

  if (error) {
    console.error("Error al consultar vista previa de factura global:", error);
    return NextResponse.json(
      { error: "Error al consultar los pedidos del periodo" },
      { status: 500 },
    );
  }

  const pedidos = filtrarPedidosGlobal(
    (data ?? []) as unknown as Pedido[],
    info,
  );
  const lineas = construirLineasGlobal(pedidos);
  const totales = lineas.length > 0 ? desglosarTotales(lineas, 0.16) : null;

  return NextResponse.json({
    periodo: info.periodo,
    periodoActual: periodoActualMexico(),
    pedidosCount: contarPedidosGlobal(pedidos),
    subtotal: totales?.subtotal ?? 0,
    iva: totales?.iva ?? 0,
    total: totales?.total ?? 0,
  });
}
