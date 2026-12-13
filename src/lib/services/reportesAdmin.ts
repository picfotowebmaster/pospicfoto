import { supabase } from "../supabase/client";
import type { ResumenReporte } from "../utils/reportes";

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
