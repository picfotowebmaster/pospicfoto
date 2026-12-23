import { supabase } from "../supabase/client";
import type { PedidoReporteContable, RangoReporte } from "../utils/reportesContables";
import { cachedQuery, invalidateQueryCache } from "../utils/queryCache";

const CAMPOS =
  "id, numero_pedido, factura_numero, cliente_nombre, cliente_rfc, cajero_id, sucursal_id, marca_id, fecha_recepcion, estado, subtotal, iva_tasa, iva_monto, subtotal_neto, anticipo, total, metodo_pago, saldo_cobrado, saldo_metodo_pago, saldo_cobrado_en, saldo_cobrado_por, reembolso_estado, reembolso_monto, reembolso_metodo, reembolso_realizado_en, reembolso_realizado_por, factura_folio, factura_uuid, factura_estado, factura_fecha, pagos_pedido(tipo, metodo_pago, monto, cobrado_por, cobrado_en)";

const TAMANO_LOTE = 1000;
const LOTE_IDS = 200;
const OFFSET_ZONA = "-06:00";

function inicioDia(fecha: string): string {
  return `${fecha}T00:00:00${OFFSET_ZONA}`;
}

function finDia(fecha: string): string {
  return `${fecha}T23:59:59.999${OFFSET_ZONA}`;
}

function construirConsulta(
  rango: RangoReporte,
  sucursalId?: string | null,
  marcaId?: string | null,
) {
  const desde = inicioDia(rango.desde);
  const hasta = finDia(rango.hasta);

  let consulta = supabase
    .from("pedidos")
    .select(CAMPOS)
    .or(
      `and(fecha_recepcion.gte.${rango.desde},fecha_recepcion.lte.${rango.hasta}),and(saldo_cobrado_en.gte.${desde},saldo_cobrado_en.lte.${hasta}),and(reembolso_realizado_en.gte.${desde},reembolso_realizado_en.lte.${hasta})`,
    );

  if (sucursalId) {
    consulta = consulta.eq("sucursal_id", sucursalId);
  }

  if (marcaId) {
    consulta = consulta.eq("marca_id", marcaId);
  }

  return consulta
    .order("fecha_recepcion", { ascending: true })
    .order("id", { ascending: true });
}

async function obtenerPedidosPorActividad(
  rango: RangoReporte,
  sucursalId?: string | null,
  marcaId?: string | null,
): Promise<PedidoReporteContable[]> {
  const pedidos: PedidoReporteContable[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await construirConsulta(
      rango,
      sucursalId,
      marcaId,
    ).range(offset, offset + TAMANO_LOTE - 1);

    if (error) throw error;

    const lote = (data ?? []) as unknown as PedidoReporteContable[];
    pedidos.push(...lote);
    if (lote.length < TAMANO_LOTE) break;
    offset += TAMANO_LOTE;
  }

  return pedidos;
}

async function obtenerIdsConPagosEnRango(
  rango: RangoReporte,
  sucursalId?: string | null,
  marcaId?: string | null,
): Promise<string[]> {
  const ids = new Set<string>();
  let offset = 0;

  while (true) {
    let consulta = supabase
      .from("pagos_pedido")
      .select("pedido_id, pedidos!inner(sucursal_id, marca_id)")
      .gte("cobrado_en", inicioDia(rango.desde))
      .lte("cobrado_en", finDia(rango.hasta));

    if (sucursalId) {
      consulta = consulta.eq("pedidos.sucursal_id", sucursalId);
    }

    if (marcaId) {
      consulta = consulta.eq("pedidos.marca_id", marcaId);
    }

    const { data, error } = await consulta
      .order("id", { ascending: true })
      .range(offset, offset + TAMANO_LOTE - 1);

    if (error) throw error;

    const lote = (data ?? []) as unknown as { pedido_id: string }[];
    for (const pago of lote) ids.add(pago.pedido_id);
    if (lote.length < TAMANO_LOTE) break;
    offset += TAMANO_LOTE;
  }

  return [...ids];
}

async function obtenerPedidosPorIds(
  ids: string[],
  sucursalId?: string | null,
  marcaId?: string | null,
): Promise<PedidoReporteContable[]> {
  const pedidos: PedidoReporteContable[] = [];

  for (let index = 0; index < ids.length; index += LOTE_IDS) {
    const loteIds = ids.slice(index, index + LOTE_IDS);

    let consulta = supabase
      .from("pedidos")
      .select(CAMPOS)
      .in("id", loteIds);

    if (sucursalId) {
      consulta = consulta.eq("sucursal_id", sucursalId);
    }

    if (marcaId) {
      consulta = consulta.eq("marca_id", marcaId);
    }

    const { data, error } = await consulta
      .order("id", { ascending: true })
      .range(0, LOTE_IDS - 1);

    if (error) throw error;

    pedidos.push(
      ...((data ?? []) as unknown as PedidoReporteContable[]),
    );
  }

  return pedidos;
}

async function obtenerPedidosReporteRpc(
  rango: RangoReporte,
  sucursalId?: string | null,
  marcaId?: string | null,
): Promise<PedidoReporteContable[] | null> {
  try {
    const respuesta = (await supabase.rpc("reporte_contable_pedidos", {
      p_desde: rango.desde,
      p_hasta: rango.hasta,
      p_sucursal_id: sucursalId ?? null,
      p_marca_id: marcaId ?? null,
    })) as { data?: unknown; error?: { message?: string } } | undefined;

    if (respuesta && !respuesta.error && Array.isArray(respuesta.data)) {
      const filas = respuesta.data as PedidoReporteContable[];
      const primera = filas[0];
      if (
        primera &&
        !Object.prototype.hasOwnProperty.call(primera, "reembolso_metodo")
      ) {
        console.warn(
          "RPC reporte_contable_pedidos sin reembolso_metodo; usando consulta paginada.",
        );
        return null;
      }
      return filas;
    }
    if (respuesta?.error) {
      console.warn(
        "RPC reporte_contable_pedidos no disponible; usando consulta paginada.",
        respuesta.error,
      );
    }
  } catch (error) {
    console.warn(
      "RPC reporte_contable_pedidos no disponible; usando consulta paginada.",
      error,
    );
  }
  return null;
}

async function cargarPedidosReporteDirecto(
  rango: RangoReporte,
  sucursalId?: string | null,
  marcaId?: string | null,
): Promise<PedidoReporteContable[]> {
  const [pedidos, idsConPagos] = await Promise.all([
    obtenerPedidosPorActividad(rango, sucursalId, marcaId),
    // Incluye pedidos con anticipos cobrados en el rango aunque su fecha de
    // recepción quede fuera (p. ej. venta anterior con anticipo registrado
    // después). El filtro principal solo cubre recepción, saldo y reembolsos.
    obtenerIdsConPagosEnRango(rango, sucursalId, marcaId),
  ]);

  const incluidos = new Set(pedidos.map((pedido) => pedido.id));
  const faltantes = idsConPagos.filter((id) => !incluidos.has(id));

  if (faltantes.length > 0) {
    const extra = await obtenerPedidosPorIds(
      faltantes,
      sucursalId,
      marcaId,
    );
    pedidos.push(...extra);
  }

  return pedidos;
}

export function invalidarCacheReporteContable() {
  invalidateQueryCache("reportesContables:");
}

export async function obtenerPedidosReporte(
  rango: RangoReporte,
  sucursalId?: string | null,
  marcaId?: string | null,
): Promise<PedidoReporteContable[]> {
  const clave = `reportesContables:pedidos:${rango.desde}|${rango.hasta}|${sucursalId ?? ""}|${marcaId ?? ""}`;
  return cachedQuery(
    clave,
    async () => {
      const rpc = await obtenerPedidosReporteRpc(rango, sucursalId, marcaId);
      if (rpc) return rpc;
      return cargarPedidosReporteDirecto(rango, sucursalId, marcaId);
    },
    30_000,
  );
}

export interface ReembolsoPendienteRow {
  id: string;
  numero_pedido: string | null;
  cliente_nombre: string;
  sucursal_id: string | null;
  marca_id: string | null;
  cajero_id: string | null;
  cancelado_por: string | null;
  cancelado_en: string | null;
  fecha_recepcion: string;
  reembolso_estado: string | null;
  reembolso_monto: number | null;
}

const CAMPOS_REEMBOLSOS =
  "id, numero_pedido, cliente_nombre, sucursal_id, marca_id, cajero_id, cancelado_por, cancelado_en, fecha_recepcion, reembolso_estado, reembolso_monto";

export async function obtenerReembolsosPendientes(
  sucursalId?: string | null,
  marcaId?: string | null,
): Promise<ReembolsoPendienteRow[]> {
  let consulta = supabase
    .from("pedidos")
    .select(CAMPOS_REEMBOLSOS)
    .eq("reembolso_estado", "pendiente")
    .gt("reembolso_monto", 0)
    .order("cancelado_en", { ascending: true, nullsFirst: true });

  if (sucursalId) {
    consulta = consulta.eq("sucursal_id", sucursalId);
  }

  if (marcaId) {
    consulta = consulta.eq("marca_id", marcaId);
  }

  const { data, error } = await consulta;

  if (error) throw error;

  return (data ?? []) as unknown as ReembolsoPendienteRow[];
}
