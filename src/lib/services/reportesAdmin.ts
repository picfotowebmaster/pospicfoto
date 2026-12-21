import { supabase } from "../supabase/client";
import type { Pedido } from "../supabase/types";
import type { ResumenReporte } from "../utils/reportes";

export const PENDIENTES_POR_PAGINA = 30;

/**
 * Pedidos pendientes de entrega paginados en el servidor. Evita traer toda la
 * tabla al navegador cuando hay muchos pedidos activos.
 */
export async function obtenerPendientesEntrega(
  pagina: number,
  porPagina = PENDIENTES_POR_PAGINA,
): Promise<{ pedidos: Pedido[]; total: number }> {
  const paginaSegura = Math.max(1, Math.floor(pagina));
  const from = (paginaSegura - 1) * porPagina;
  const to = from + porPagina - 1;

  const { data, error, count } = await supabase
    .from("pedidos")
    .select(
      "id, numero_pedido, cliente_nombre, fecha_entrega, hora_entrega, area_actual, estado, total",
      { count: "exact" },
    )
    .not("estado", "in", '("entregado","cancelado")')
    .order("fecha_entrega", { ascending: true })
    .order("hora_entrega", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to);

  if (error) throw error;

  return {
    pedidos: (data ?? []) as Pedido[],
    total: count ?? 0,
  };
}

/**
 * Resumen del reporte admin calculado en la base (migración 116).
 * Una sola llamada reemplaza traer todos los pedidos al navegador.
 */
export async function obtenerResumenReporteAdmin(
  desde: string,
  hasta: string,
): Promise<ResumenReporte> {
  const { data, error } = await supabase.rpc("resumen_reporte_admin", {
    p_desde: desde,
    p_hasta: hasta,
  });

  if (error) throw error;

  return data as ResumenReporte;
}
