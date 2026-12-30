import { supabase } from "../supabase/client";
import type { GastoCaja, TipoMovimientoCaja } from "../supabase/types";
import type { RangoReporte } from "../utils/reportesContables";

const CAMPOS =
  "id, sucursal_id, marca_id, concepto, categoria, monto, fecha, tipo, registrado_por, created_at, anulado, anulado_por, anulado_en, registrado:profiles!gastos_caja_registrado_por_fkey(nombre)";

const CAMPOS_LEGACY =
  "id, sucursal_id, concepto, categoria, monto, fecha, registrado_por, created_at, anulado, anulado_por, anulado_en, registrado:profiles!gastos_caja_registrado_por_fkey(nombre)";

interface GastoCajaRow
  extends Omit<GastoCaja, "registrado_por_nombre" | "marca_id"> {
  marca_id?: string | null;
  registrado?: { nombre: string | null } | { nombre: string | null }[] | null;
}

function normalizar(row: GastoCajaRow): GastoCaja {
  const registrado = Array.isArray(row.registrado)
    ? row.registrado[0]
    : row.registrado;

  return {
    ...row,
    marca_id: row.marca_id ?? null,
    monto: Number(row.monto),
    tipo: row.tipo ?? "gasto",
    registrado_por_nombre: registrado?.nombre ?? null,
  };
}

function esErrorColumnaTipo(error: { message?: string } | null): boolean {
  return Boolean(
    error?.message &&
      /column .*\.tipo does not exist|column .*tipo.*does not exist/i.test(
        error.message,
      ),
  );
}

async function consultarGastos(
  campos: string,
  rango: RangoReporte,
  sucursalId?: string | null,
  tipos?: TipoMovimientoCaja[],
  marcaId?: string | null,
): Promise<GastoCaja[]> {
  let consulta = supabase
    .from("gastos_caja")
    .select(campos)
    .gte("fecha", rango.desde)
    .lte("fecha", rango.hasta);

  if (sucursalId) {
    consulta = consulta.eq("sucursal_id", sucursalId);
  }

  if (marcaId) {
    consulta = consulta.eq("marca_id", marcaId);
  }

  if (tipos && tipos.length > 0) {
    consulta = consulta.in("tipo", tipos);
  }

  const { data, error } = await consulta.order("fecha", { ascending: true });

  if (error) {
    if (esErrorColumnaTipo(error)) {
      return consultarGastos(CAMPOS_LEGACY, rango, sucursalId, tipos, marcaId);
    }
    throw error;
  }

  return ((data ?? []) as unknown as GastoCajaRow[]).map(normalizar);
}

export async function listarGastosCaja(
  rango: RangoReporte,
  sucursalId?: string | null,
  tipos?: TipoMovimientoCaja[],
  marcaId?: string | null,
): Promise<GastoCaja[]> {
  return consultarGastos(CAMPOS, rango, sucursalId, tipos, marcaId);
}

export async function listarMovimientosCaja(
  fecha: string,
  sucursalId: string,
): Promise<GastoCaja[]> {
  let { data, error } = await supabase
    .from("gastos_caja")
    .select(CAMPOS)
    .eq("sucursal_id", sucursalId)
    .eq("fecha", fecha)
    .order("created_at", { ascending: true });

  if (esErrorColumnaTipo(error)) {
    ({ data, error } = await supabase
      .from("gastos_caja")
      .select(CAMPOS_LEGACY)
      .eq("sucursal_id", sucursalId)
      .eq("fecha", fecha)
      .order("created_at", { ascending: true }));
  }

  if (error) throw error;

  return ((data ?? []) as unknown as GastoCajaRow[]).map(normalizar);
}

export interface NuevoGastoCaja {
  sucursal_id: string;
  marca_id: string;
  concepto: string;
  categoria: string | null;
  monto: number;
  fecha: string;
  tipo?: TipoMovimientoCaja;
}

export async function crearGastoCaja(gasto: NuevoGastoCaja): Promise<void> {
  if (!gasto.marca_id?.trim()) {
    throw new Error("La tienda/marca es requerida para el gasto.");
  }

  const base = {
    sucursal_id: gasto.sucursal_id,
    marca_id: gasto.marca_id,
    concepto: gasto.concepto.trim(),
    categoria: gasto.categoria,
    monto: gasto.monto,
    fecha: gasto.fecha,
  };

  const { error } = await supabase.from("gastos_caja").insert({
    ...base,
    tipo: gasto.tipo ?? "gasto",
  });

  if (esErrorColumnaTipo(error)) {
    const { error: errorLegacy } = await supabase
      .from("gastos_caja")
      .insert(base);
    if (errorLegacy) throw errorLegacy;
    return;
  }

  if (error) throw error;
}

export async function anularGastoCaja(id: string): Promise<void> {
  const { error } = await supabase.rpc("anular_gasto_caja", { p_id: id });

  if (error) throw error;
}
