import { supabase } from "../supabase/client";
import type { RangoReporte } from "../utils/reportesContables";
import type {
  CorteCaja,
  ResumenEfectivoSucursal,
} from "../supabase/types";

export async function obtenerCobradoEfectivoCaja(
  rango: RangoReporte,
  sucursalId?: string | null,
): Promise<number> {
  const { data, error } = await supabase.rpc("cobrado_efectivo_caja", {
    p_desde: rango.desde,
    p_hasta: rango.hasta,
    p_sucursal_id: sucursalId ?? null,
  });

  if (error) throw error;

  return Number(data ?? 0);
}

export async function obtenerCorteCaja(
  sucursalId: string,
  fecha: string,
): Promise<CorteCaja> {
  const { data, error } = await supabase.rpc("corte_caja", {
    p_sucursal_id: sucursalId,
    p_fecha: fecha,
  });

  if (error) throw error;

  const fila = Array.isArray(data) ? data[0] : data;

  if (!fila) {
    throw new Error("No se pudo calcular el corte de caja.");
  }

  return {
    sucursal_id: fila.sucursal_id,
    fecha: fila.fecha,
    fondo_inicial: Number(fila.fondo_inicial ?? 0),
    efectivo_cobrado: Number(fila.efectivo_cobrado ?? 0),
    efectivo_cancelados: Number(fila.efectivo_cancelados ?? 0),
    ingresos: Number(fila.ingresos ?? 0),
    gastos: Number(fila.gastos ?? 0),
    retiros: Number(fila.retiros ?? 0),
    reembolsos_efectivo: Number(fila.reembolsos_efectivo ?? 0),
    reembolsos_sin_metodo: Number(fila.reembolsos_sin_metodo ?? 0),
    efectivo_esperado: Number(fila.efectivo_esperado ?? 0),
    efectivo_contado:
      fila.efectivo_contado === null || fila.efectivo_contado === undefined
        ? null
        : Number(fila.efectivo_contado),
    diferencia:
      fila.diferencia === null || fila.diferencia === undefined
        ? null
        : Number(fila.diferencia),
    estado: fila.estado,
    abierta_por_nombre: (fila.abierta_por_nombre as string | null) ?? null,
    cerrada_por_nombre: (fila.cerrada_por_nombre as string | null) ?? null,
    abierta_en: (fila.abierta_en as string | null) ?? null,
    cerrada_en: (fila.cerrada_en as string | null) ?? null,
  };
}

export async function obtenerResumenEfectivoPeriodo(
  rango: RangoReporte,
  sucursalId?: string | null,
): Promise<ResumenEfectivoSucursal[]> {
  const { data, error } = await supabase.rpc("resumen_efectivo_periodo", {
    p_desde: rango.desde,
    p_hasta: rango.hasta,
    p_sucursal_id: sucursalId ?? null,
  });

  if (error) throw error;

  return ((data ?? []) as Record<string, unknown>[]).map((fila) => ({
    sucursal_id: String(fila.sucursal_id),
    efectivo_cobrado: Number(fila.efectivo_cobrado ?? 0),
    efectivo_cancelados: Number(fila.efectivo_cancelados ?? 0),
    ingresos: Number(fila.ingresos ?? 0),
    gastos: Number(fila.gastos ?? 0),
    retiros: Number(fila.retiros ?? 0),
    reembolsos_efectivo: Number(fila.reembolsos_efectivo ?? 0),
    reembolsos_sin_metodo: Number(fila.reembolsos_sin_metodo ?? 0),
    neto: Number(fila.neto ?? 0),
  }));
}

export async function abrirCaja(
  sucursalId: string,
  fecha: string,
  fondoInicial: number,
): Promise<void> {
  const { error } = await supabase.rpc("abrir_caja", {
    p_sucursal_id: sucursalId,
    p_fecha: fecha,
    p_fondo: fondoInicial,
  });

  if (error) throw error;
}

export async function cerrarCaja(
  sucursalId: string,
  fecha: string,
  efectivoContado: number,
  notas?: string | null,
): Promise<void> {
  const { error } = await supabase.rpc("cerrar_caja", {
    p_sucursal_id: sucursalId,
    p_fecha: fecha,
    p_contado: efectivoContado,
    p_notas: notas ?? null,
  });

  if (error) throw error;
}
