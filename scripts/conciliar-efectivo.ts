import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  construirReporteContable,
  type PedidoReporteContable,
  type RangoReporte,
} from "../src/lib/utils/reportesContables";
import { fechaNegocio } from "../src/lib/utils/fechas";

// Conciliación de efectivo: compara el efectivo del reporte contable
// (pagos_pedido + fallback legacy, por marca/sucursal) contra la caja
// (pagos_pedido, por sucursal) y señala las causas típicas de faltantes.
// Solo lectura: no modifica datos.

const CAMPOS =
  "id, numero_pedido, cliente_nombre, cliente_rfc, cajero_id, sucursal_id, marca_id, fecha_recepcion, estado, subtotal, anticipo, total, metodo_pago, saldo_cobrado, saldo_metodo_pago, saldo_cobrado_en, saldo_cobrado_por, reembolso_estado, reembolso_monto, reembolso_realizado_en, reembolso_realizado_por, factura_folio, factura_uuid, factura_estado, factura_fecha, pagos_pedido(tipo, metodo_pago, monto, cobrado_por, cobrado_en)";

const OFFSET = "-06:00";
const LOTE = 1000;
const LOTE_IDS = 200;

function cargarEnvLocal() {
  try {
    for (const linea of readFileSync(".env.local", "utf8").split("\n")) {
      const texto = linea.trim();
      if (!texto || texto.startsWith("#")) continue;
      const separador = texto.indexOf("=");
      if (separador === -1) continue;
      const clave = texto.slice(0, separador).trim();
      let valor = texto.slice(separador + 1).trim();
      if (
        (valor.startsWith('"') && valor.endsWith('"')) ||
        (valor.startsWith("'") && valor.endsWith("'"))
      ) {
        valor = valor.slice(1, -1);
      }
      if (!process.env[clave]) process.env[clave] = valor;
    }
  } catch {
    // Sin .env.local: se usan las variables del entorno.
  }
}

function arg(nombre: string): string | undefined {
  const indice = process.argv.indexOf(`--${nombre}`);
  if (indice === -1) return undefined;
  return process.argv[indice + 1];
}

function round2(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function money(valor: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(valor);
}

const inicioDia = (fecha: string) => `${fecha}T00:00:00${OFFSET}`;
const finDia = (fecha: string) => `${fecha}T23:59:59.999${OFFSET}`;

function dentroDeRango(fecha: string, rango: RangoReporte): boolean {
  return fecha !== "" && fecha >= rango.desde && fecha <= rango.hasta;
}

interface PagoEfectivo {
  monto: number | string | null;
  tipo: string | null;
  cobrado_en: string | null;
  pedido_id: string;
  pedidos: {
    numero_pedido: string | null;
    estado: string | null;
    sucursal_id: string | null;
    marca_id: string | null;
  };
}

interface PedidoLegacy {
  id: string;
  numero_pedido: string | null;
  estado: string | null;
  total: number | null;
  anticipo: number | null;
  metodo_pago: string | null;
  saldo_cobrado: boolean | null;
  saldo_metodo_pago: string | null;
  saldo_cobrado_en: string | null;
  fecha_recepcion: string;
  pagos_pedido: { tipo: string; monto: number | string | null }[] | null;
}

async function main() {
  cargarEnvLocal();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY (revisa .env.local).",
    );
    process.exit(1);
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const rango: RangoReporte =
    arg("desde") && arg("hasta")
      ? { desde: arg("desde")!, hasta: arg("hasta")! }
      : (() => {
          const hoy = fechaNegocio(new Date());
          return { desde: hoy, hasta: hoy };
        })();
  const sucursalFiltro = arg("sucursal") ?? null;
  const marcaFiltro = arg("marca") ?? null;

  console.log(
    `Conciliación de efectivo · ${rango.desde} → ${rango.hasta}` +
      (sucursalFiltro ? ` · sucursal ${sucursalFiltro}` : "") +
      (marcaFiltro ? ` · marca ${marcaFiltro}` : ""),
  );

  const { data: sucursales } = await supabase
    .from("sucursales")
    .select("id, nombre");
  const { data: marcas } = await supabase.from("marcas").select("id, nombre");
  const nombresSucursales = new Map<string, string>(
    (sucursales ?? []).map((s) => [s.id as string, s.nombre as string]),
  );
  const nombresMarcas = new Map<string, string>(
    (marcas ?? []).map((m) => [m.id as string, m.nombre as string]),
  );

  // --- Pedidos para reconstruir el reporte contable ---
  async function obtenerPorActividad(): Promise<PedidoReporteContable[]> {
    const pedidos: PedidoReporteContable[] = [];
    let pos = 0;
    while (true) {
      let consulta = supabase
        .from("pedidos")
        .select(CAMPOS)
        .or(
          `and(fecha_recepcion.gte.${rango.desde},fecha_recepcion.lte.${rango.hasta}),and(saldo_cobrado_en.gte.${inicioDia(rango.desde)},saldo_cobrado_en.lte.${finDia(rango.hasta)}),and(reembolso_realizado_en.gte.${inicioDia(rango.desde)},reembolso_realizado_en.lte.${finDia(rango.hasta)})`,
        );
      if (sucursalFiltro) consulta = consulta.eq("sucursal_id", sucursalFiltro);
      if (marcaFiltro) consulta = consulta.eq("marca_id", marcaFiltro);
      const { data, error } = await consulta
        .order("fecha_recepcion", { ascending: true })
        .range(pos, pos + LOTE - 1);
      if (error) throw error;
      const lote = (data ?? []) as unknown as PedidoReporteContable[];
      pedidos.push(...lote);
      if (lote.length < LOTE) break;
      pos += LOTE;
    }
    return pedidos;
  }

  async function obtenerIdsConPagos(): Promise<string[]> {
    const ids = new Set<string>();
    let pos = 0;
    while (true) {
      let consulta = supabase
        .from("pagos_pedido")
        .select("pedido_id, pedidos!inner(sucursal_id, marca_id)")
        .gte("cobrado_en", inicioDia(rango.desde))
        .lte("cobrado_en", finDia(rango.hasta));
      if (sucursalFiltro)
        consulta = consulta.eq("pedidos.sucursal_id", sucursalFiltro);
      if (marcaFiltro) consulta = consulta.eq("pedidos.marca_id", marcaFiltro);
      const { data, error } = await consulta.range(pos, pos + LOTE - 1);
      if (error) throw error;
      const lote = (data ?? []) as unknown as { pedido_id: string }[];
      for (const pago of lote) ids.add(pago.pedido_id);
      if (lote.length < LOTE) break;
      pos += LOTE;
    }
    return [...ids];
  }

  async function obtenerPorIds(ids: string[]): Promise<PedidoReporteContable[]> {
    const pedidos: PedidoReporteContable[] = [];
    for (let i = 0; i < ids.length; i += LOTE_IDS) {
      let consulta = supabase
        .from("pedidos")
        .select(CAMPOS)
        .in("id", ids.slice(i, i + LOTE_IDS));
      if (sucursalFiltro) consulta = consulta.eq("sucursal_id", sucursalFiltro);
      if (marcaFiltro) consulta = consulta.eq("marca_id", marcaFiltro);
      const { data, error } = await consulta.range(0, LOTE_IDS - 1);
      if (error) throw error;
      pedidos.push(...((data ?? []) as unknown as PedidoReporteContable[]));
    }
    return pedidos;
  }

  const pedidos = await obtenerPorActividad();
  const idsConPagos = await obtenerIdsConPagos();
  const incluidos = new Set(pedidos.map((p) => p.id));
  const faltantes = idsConPagos.filter((id) => !incluidos.has(id));
  if (faltantes.length > 0) {
    pedidos.push(...(await obtenerPorIds(faltantes)));
  }

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, nombre");
  const nombresVendedores = new Map<string, string>(
    (profiles ?? []).map((p) => [
      p.id as string,
      (p.nombre as string) ?? "Sin nombre",
    ]),
  );

  const reporte = construirReporteContable(pedidos, rango, "Efectivo", {
    nombresSucursales,
    nombresMarcas,
    nombresVendedores,
  });
  const metodo = reporte.cobradoPorMetodo.find(
    (m) => m.metodo_pago === "Efectivo",
  );
  const reporteTotal = metodo?.total ?? 0;
  const reporteCount = metodo?.count ?? 0;

  // --- Caja: pagos_pedido en efectivo (sin fallback legacy) ---
  const pagosEfectivo: PagoEfectivo[] = [];
  {
    let pos = 0;
    while (true) {
      let consulta = supabase
        .from("pagos_pedido")
        .select(
          "monto, tipo, cobrado_en, pedido_id, pedidos!inner(numero_pedido, estado, sucursal_id, marca_id)",
        )
        .eq("metodo_pago", "Efectivo")
        .gte("cobrado_en", inicioDia(rango.desde))
        .lte("cobrado_en", finDia(rango.hasta));
      if (sucursalFiltro)
        consulta = consulta.eq("pedidos.sucursal_id", sucursalFiltro);
      if (marcaFiltro) consulta = consulta.eq("pedidos.marca_id", marcaFiltro);
      const { data, error } = await consulta.range(pos, pos + LOTE - 1);
      if (error) throw error;
      const lote = (data ?? []) as unknown as PagoEfectivo[];
      pagosEfectivo.push(...lote);
      if (lote.length < LOTE) break;
      pos += LOTE;
    }
  }

  const vigentes = pagosEfectivo.filter(
    (p) => p.pedidos.estado !== "cancelado",
  );
  const cancelados = pagosEfectivo.filter(
    (p) => p.pedidos.estado === "cancelado",
  );
  const cajaVigente = round2(
    vigentes.reduce((suma, p) => suma + Number(p.monto ?? 0), 0),
  );
  const cajaConCancelados = round2(
    pagosEfectivo.reduce((suma, p) => suma + Number(p.monto ?? 0), 0),
  );
  const totalCancelados = round2(
    cancelados.reduce((suma, p) => suma + Number(p.monto ?? 0), 0),
  );

  // --- Legacy: efectivo registrado sin fila en pagos_pedido ---
  const legacy: {
    numeroPedido: string | null;
    tipo: "anticipo" | "saldo";
    monto: number;
  }[] = [];
  for (const pedido of pedidos as unknown as PedidoLegacy[]) {
    if (pedido.estado === "cancelado") continue;
    const pagos = pedido.pagos_pedido ?? [];
    const tieneAnticipo = pagos.some(
      (p) => p.tipo === "anticipo" && Number(p.monto) > 0.01,
    );
    const tieneSaldo = pagos.some(
      (p) => p.tipo === "saldo" && Number(p.monto) > 0.01,
    );
    const anticipo = Number(pedido.anticipo ?? 0);
    const total = Number(pedido.total ?? 0);
    const saldo = Math.max(0, round2(total - anticipo));

    if (
      !tieneAnticipo &&
      anticipo > 0.01 &&
      pedido.metodo_pago === "Efectivo" &&
      dentroDeRango(fechaNegocio(pedido.fecha_recepcion), rango)
    ) {
      legacy.push({
        numeroPedido: pedido.numero_pedido,
        tipo: "anticipo",
        monto: round2(anticipo),
      });
    }
    if (
      !tieneSaldo &&
      pedido.saldo_cobrado &&
      saldo > 0.01 &&
      pedido.saldo_metodo_pago === "Efectivo" &&
      dentroDeRango(
        fechaNegocio(pedido.saldo_cobrado_en ?? pedido.fecha_recepcion),
        rango,
      )
    ) {
      legacy.push({
        numeroPedido: pedido.numero_pedido,
        tipo: "saldo",
        monto: saldo,
      });
    }
  }
  const legacyTotal = round2(
    legacy.reduce((suma, item) => suma + item.monto, 0),
  );

  // --- Duplicados: mismo pedido/tipo/monto/fecha de cobro ---
  const grupos = new Map<string, { monto: number; veces: number }>();
  for (const pago of pagosEfectivo) {
    const clave = [
      pago.pedido_id,
      pago.tipo ?? "",
      Number(pago.monto ?? 0).toFixed(2),
      String(pago.cobrado_en ?? "").slice(0, 19),
    ].join("|");
    const actual = grupos.get(clave) ?? {
      monto: Number(pago.monto ?? 0),
      veces: 0,
    };
    actual.veces += 1;
    grupos.set(clave, actual);
  }
  const duplicados = [...grupos.values()].filter((g) => g.veces > 1);
  const duplicadosMonto = round2(
    duplicados.reduce((suma, g) => suma + g.monto * (g.veces - 1), 0),
  );

  // --- Desglose por marca (para detectar alcance sucursal vs marca) ---
  const porMarca = new Map<string, number>();
  for (const pago of vigentes) {
    const marca =
      nombresMarcas.get(pago.pedidos.marca_id ?? "") ?? "Sin marca";
    porMarca.set(marca, round2((porMarca.get(marca) ?? 0) + Number(pago.monto ?? 0)));
  }

  console.log("\n================ EFECTIVO ================");
  console.log(
    `Reporte contable (método Efectivo): ${money(reporteTotal)} · ${reporteCount} movimientos`,
  );
  console.log(
    `Caja · pagos_pedido sin cancelados:  ${money(cajaVigente)} · ${vigentes.length} pagos`,
  );
  console.log(
    `Caja · incluyendo cancelados:        ${money(cajaConCancelados)} · cancelados ${money(totalCancelados)}`,
  );
  console.log(
    `Legacy (sin pagos_pedido):           ${money(legacyTotal)} · ${legacy.length} registros`,
  );
  console.log(
    `Duplicados (mismo pedido/tipo/monto/fecha): ${duplicados.length} · excedente ${money(duplicadosMonto)}`,
  );

  // D-2: el reporte incluye el efectivo de canceladas (bruto, sin reembolsos en
  // el desglose por método), igual que la caja "incluyendo cancelados". El
  // legacy son cobros sin fila en pagos_pedido que el reporte sí agrega.
  const difReporteCaja = round2(
    reporteTotal - cajaConCancelados - legacyTotal,
  );
  console.log(
    `\nDiferencia reporte − caja (incluye cancelados − legacy): ${money(
      difReporteCaja,
    )}` +
      (Math.abs(difReporteCaja) < 0.01
        ? " (cuadra)"
        : " (revisar método/alcance)"),
  );

  if (porMarca.size > 0) {
    console.log("\nCaja por marca (sin cancelados):");
    for (const [nombre, total] of [...porMarca.entries()].sort()) {
      console.log(`  - ${nombre}: ${money(total)}`);
    }
    if (!marcaFiltro && porMarca.size > 1) {
      console.log(
        "  · Nota: la caja es por sucursal (todas las marcas); el reporte puede estar filtrado a una marca.",
      );
    }
  }

  if (legacy.length > 0) {
    console.log("\nDetalle legacy (no está en pagos_pedido → puede faltar en caja):");
    for (const item of legacy) {
      console.log(
        `  - ${item.numeroPedido ?? "?"}: ${item.tipo} ${money(item.monto)}`,
      );
    }
  }

  if (duplicados.length > 0) {
    console.log("\nPosibles pagos duplicados:");
    for (const grupo of duplicados) {
      console.log(
        `  - ${money(grupo.monto)} x${grupo.veces} (excedente ${money(
          grupo.monto * (grupo.veces - 1),
        )})`,
      );
    }
  }
}

main().catch((error) => {
  console.error("Error al conciliar efectivo:", error);
  process.exit(1);
});
