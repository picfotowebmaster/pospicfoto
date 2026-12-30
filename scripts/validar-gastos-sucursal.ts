import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  construirReporteContable,
  type PedidoReporteContable,
} from "../src/lib/utils/reportesContables";
import {
  filasResumenContable,
  filasGastosCaja,
} from "../src/lib/utils/reportesContablesCsv";
import type { CeldaCSV } from "../src/lib/utils/csv";
import type { GastoCaja } from "../src/lib/supabase/types";

function cargarEnvLocal() {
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
}

cargarEnvLocal();

async function main() {
const desde = process.argv[2] ?? "2026-12-01";
const hasta = process.argv[3] ?? "2026-12-02";

const CAMPOS =
  "id, numero_pedido, cliente_nombre, cliente_rfc, cajero_id, sucursal_id, marca_id, fecha_recepcion, estado, subtotal, anticipo, total, metodo_pago, saldo_cobrado, saldo_metodo_pago, saldo_cobrado_en, saldo_cobrado_por, reembolso_estado, reembolso_monto, reembolso_realizado_en, reembolso_realizado_por, factura_folio, factura_uuid, factura_estado, factura_fecha, pagos_pedido(tipo, metodo_pago, monto, cobrado_por, cobrado_en)";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL as string,
  process.env.SUPABASE_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const desdeIso = `${desde}T00:00:00-06:00`;
const hastaIso = `${hasta}T23:59:59.999-06:00`;

const { data: pedidosBase, error: errorPedidos } = await supabase
  .from("pedidos")
  .select(CAMPOS)
  .or(
    `and(fecha_recepcion.gte.${desde},fecha_recepcion.lte.${hasta}),and(saldo_cobrado_en.gte.${desdeIso},saldo_cobrado_en.lte.${hastaIso}),and(reembolso_realizado_en.gte.${desdeIso},reembolso_realizado_en.lte.${hastaIso})`,
  );
if (errorPedidos) throw errorPedidos;

const { data: pagosEnRango, error: errorPagos } = await supabase
  .from("pagos_pedido")
  .select("pedido_id")
  .gte("cobrado_en", desdeIso)
  .lte("cobrado_en", hastaIso);
if (errorPagos) throw errorPagos;

const idsBase = new Set((pedidosBase ?? []).map((p) => p.id as string));
const idsFaltantes = [
  ...new Set(
    (pagosEnRango ?? [])
      .map((p) => p.pedido_id as string)
      .filter((id) => !idsBase.has(id)),
  ),
];

let pedidosExtra: unknown[] = [];
if (idsFaltantes.length > 0) {
  const { data: extra, error: errorExtra } = await supabase
    .from("pedidos")
    .select(CAMPOS)
    .in("id", idsFaltantes);
  if (errorExtra) throw errorExtra;
  pedidosExtra = extra ?? [];
}

const pedidos = [...(pedidosBase ?? []), ...pedidosExtra];

const { data: gastosRaw, error: errorGastos } = await supabase
  .from("gastos_caja")
  .select(
    "id, sucursal_id, marca_id, concepto, categoria, monto, fecha, tipo, registrado_por, created_at, anulado",
  )
  .gte("fecha", desde)
  .lte("fecha", hasta);
if (errorGastos) throw errorGastos;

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

const gastos: GastoCaja[] = (gastosRaw ?? [])
  .filter((g) => g.tipo === "gasto")
  .map((g) => ({
    id: g.id as string,
    sucursal_id: g.sucursal_id as string,
    marca_id: (g.marca_id as string | null) ?? null,
    concepto: g.concepto as string,
    categoria: (g.categoria as string | null) ?? null,
    monto: Number(g.monto ?? 0),
    fecha: g.fecha as string,
    tipo: g.tipo as GastoCaja["tipo"],
    registrado_por: (g.registrado_por as string | null) ?? null,
    created_at: g.created_at as string,
    anulado: Boolean(g.anulado),
    registrado_por_nombre: null,
  }));

const reporte = construirReporteContable(
  (pedidos ?? []) as unknown as PedidoReporteContable[],
  { desde, hasta },
  "",
  { nombresSucursales, nombresMarcas },
);

const gastosPorSucursal = new Map<string, number>();
for (const gasto of gastos) {
  if (gasto.anulado) continue;
  gastosPorSucursal.set(
    gasto.sucursal_id,
    (gastosPorSucursal.get(gasto.sucursal_id) ?? 0) + gasto.monto,
  );
}

const combinado = new Map<
  string,
  {
    sucursalNombre: string;
    pedidos: number;
    vendido: number;
    cobrado: number;
    gastos: number;
  }
>();
for (const s of reporte.porSucursal) {
  const clave = s.sucursalId ?? "sin_sucursal";
  combinado.set(clave, {
    sucursalNombre: s.sucursalNombre,
    pedidos: s.pedidos,
    vendido: s.vendido,
    cobrado: s.cobrado,
    gastos: gastosPorSucursal.get(s.sucursalId ?? "") ?? 0,
  });
}
for (const [sucursalId, monto] of gastosPorSucursal) {
  if (combinado.has(sucursalId)) continue;
  combinado.set(sucursalId, {
    sucursalNombre: nombresSucursales.get(sucursalId) ?? "Sin sucursal",
    pedidos: 0,
    vendido: 0,
    cobrado: 0,
    gastos: monto,
  });
}

const fmt = (n: number) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(n);

console.log(`\nValidación reportes · ${desde} → ${hasta}`);
console.log("Sucursal | Pedidos | Vendido | Cobrado | Gastos | Neto (Cobrado−Gastos)");
let totalGastos = 0;
for (const s of [...combinado.values()].sort((a, b) =>
  a.sucursalNombre.localeCompare(b.sucursalNombre),
)) {
  totalGastos += s.gastos;
  console.log(
    `${s.sucursalNombre} | ${s.pedidos} | ${fmt(s.vendido)} | ${fmt(s.cobrado)} | ${fmt(s.gastos)} | ${fmt(s.cobrado - s.gastos)}`,
  );
}
console.log(
  `TOTAL | ${reporte.totalPedidos} | ${fmt(reporte.totalVendido)} | ${fmt(reporte.totalCobrado)} | ${fmt(totalGastos)} | ${fmt(reporte.totalCobrado - totalGastos)}`,
);

const meta = {
  desde,
  hasta,
  metodoPago: "",
  vendedor: "Todos",
  sucursal: "Todas",
  marca: "Todas",
  generadoEn: "validacion",
  generadoPor: "script",
};
const filasCsv = filasResumenContable(
  reporte,
  meta,
  gastos,
  [],
  false,
  nombresSucursales,
);
const idx = filasCsv.findIndex((f: CeldaCSV[]) => f[0] === "Resumen por sucursal");
console.log("\nCSV resumen por sucursal:");
console.table(filasCsv.slice(idx, idx + 2 + combinado.size));

const filasGastos = filasGastosCaja(gastos, meta, nombresSucursales);
console.log("CSV gastos (encabezado y totales):");
console.log(filasGastos.find((f: CeldaCSV[]) => f[0] === "Fecha"));
console.log(filasGastos[filasGastos.length - 1]);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
