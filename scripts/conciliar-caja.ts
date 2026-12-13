import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fechaNegocio } from "../src/lib/utils/fechas";
import { fetchAllPages } from "../src/lib/utils/paginado";

const OFFSET = "-06:00";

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

const round2 = (valor: number) => Math.round(valor * 100) / 100;
const money = (valor: number) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(valor);

const relacion = <T>(valor: T | T[] | null | undefined): T | null =>
  Array.isArray(valor) ? (valor[0] ?? null) : (valor ?? null);

interface ResumenSucursal {
  sucursalId: string;
  sucursal: string;
  cobradoTotal: number;
  cobradoCancelados: number;
  gastos: number;
  retiros: number;
  ingresos: number;
  reembolsosCash: number;
  reembolsosSinMetodo: number;
  reembolsosOtros: number;
}

function resumenVacio(sucursalId: string, sucursal: string): ResumenSucursal {
  return {
    sucursalId,
    sucursal,
    cobradoTotal: 0,
    cobradoCancelados: 0,
    gastos: 0,
    retiros: 0,
    ingresos: 0,
    reembolsosCash: 0,
    reembolsosSinMetodo: 0,
    reembolsosOtros: 0,
  };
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

  const hoy = fechaNegocio();
  const desde = arg("desde") ?? hoy;
  const hasta = arg("hasta") ?? hoy;
  const filtroSucursal = arg("sucursal");
  const salidaCsv = arg("csv");

  const { data: sucursales, error: errorSucursales } = await supabase
    .from("sucursales")
    .select("id, nombre")
    .order("nombre");

  if (errorSucursales) {
    console.error("Error al leer sucursales:", errorSucursales.message);
    process.exit(1);
  }

  const seleccionadas = filtroSucursal
    ? (sucursales ?? []).filter(
        (sucursal) =>
          sucursal.id === filtroSucursal ||
          sucursal.nombre.toLowerCase() === filtroSucursal.toLowerCase(),
      )
    : (sucursales ?? []);

  if (seleccionadas.length === 0) {
    console.error("No se encontró la sucursal indicada.");
    process.exit(1);
  }

  const porSucursal = new Map<string, ResumenSucursal>();
  for (const sucursal of seleccionadas) {
    porSucursal.set(
      sucursal.id,
      resumenVacio(sucursal.id, sucursal.nombre),
    );
  }

  const cancelados: {
    fecha: string;
    folio: string;
    monto: number;
    sucursal: string;
  }[] = [];
  const reembolsosSinMetodo: {
    fecha: string;
    folio: string;
    monto: number;
    sucursal: string;
    metodo: string | null;
  }[] = [];

  type PagoCajaFila = {
    monto: number;
    cobrado_en: string;
    pedidos:
      | { numero_pedido: string; sucursal_id: string; estado: string }
      | { numero_pedido: string; sucursal_id: string; estado: string }[]
      | null;
  };

  let pagos: PagoCajaFila[];
  try {
    pagos = (await fetchAllPages((from, to) =>
      supabase
        .from("pagos_pedido")
        .select("monto, cobrado_en, pedidos(numero_pedido, sucursal_id, estado)")
        .eq("metodo_pago", "Efectivo")
        .gte("cobrado_en", `${desde}T00:00:00${OFFSET}`)
        .lte("cobrado_en", `${hasta}T23:59:59.999${OFFSET}`)
        .order("id", { ascending: true })
        .range(from, to),
    )) as PagoCajaFila[];
  } catch (error) {
    console.error(
      "Error al leer pagos:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }

  for (const pago of pagos ?? []) {
    const pedido = relacion(
      pago.pedidos as
        | { numero_pedido: string; sucursal_id: string; estado: string }
        | { numero_pedido: string; sucursal_id: string; estado: string }[]
        | null,
    );
    if (!pedido) continue;
    const resumen = porSucursal.get(pedido.sucursal_id);
    if (!resumen) continue;

    const monto = Number(pago.monto ?? 0);
    resumen.cobradoTotal = round2(resumen.cobradoTotal + monto);
    if (pedido.estado === "cancelado") {
      resumen.cobradoCancelados = round2(resumen.cobradoCancelados + monto);
      cancelados.push({
        fecha: String(pago.cobrado_en).slice(0, 10),
        folio: pedido.numero_pedido,
        monto,
        sucursal: resumen.sucursal,
      });
    }
  }

  let movimientos: {
    sucursal_id: string;
    tipo: string;
    monto: number;
    anulado: boolean;
  }[];
  try {
    movimientos = (await fetchAllPages((from, to) =>
      supabase
        .from("gastos_caja")
        .select("sucursal_id, tipo, monto, anulado")
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id", { ascending: true })
        .range(from, to),
    ));
  } catch (error) {
    console.error(
      "Error al leer gastos_caja:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }

  for (const movimiento of movimientos ?? []) {
    if (movimiento.anulado) continue;
    const resumen = porSucursal.get(movimiento.sucursal_id);
    if (!resumen) continue;
    const monto = Number(movimiento.monto ?? 0);
    if (movimiento.tipo === "gasto") resumen.gastos = round2(resumen.gastos + monto);
    if (movimiento.tipo === "retiro") resumen.retiros = round2(resumen.retiros + monto);
    if (movimiento.tipo === "ingreso") resumen.ingresos = round2(resumen.ingresos + monto);
  }

  let reembolsos: {
    numero_pedido: string | null;
    sucursal_id: string;
    reembolso_monto: number;
    reembolso_metodo: string | null;
    reembolso_realizado_en: string;
  }[];
  try {
    reembolsos = await fetchAllPages((from, to) =>
      supabase
        .from("pedidos")
        .select(
          "numero_pedido, sucursal_id, reembolso_monto, reembolso_metodo, reembolso_realizado_en",
        )
        .eq("reembolso_estado", "realizado")
        .gte("reembolso_realizado_en", `${desde}T00:00:00${OFFSET}`)
        .lte("reembolso_realizado_en", `${hasta}T23:59:59.999${OFFSET}`)
        .order("id", { ascending: true })
        .range(from, to),
    );
  } catch (error) {
    console.error(
      "Error al leer reembolsos:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }

  for (const reembolso of reembolsos ?? []) {
    const resumen = porSucursal.get(reembolso.sucursal_id);
    if (!resumen) continue;
    const monto = Number(reembolso.reembolso_monto ?? 0);
    const metodo = reembolso.reembolso_metodo as string | null;
    if (metodo === "Efectivo") {
      resumen.reembolsosCash = round2(resumen.reembolsosCash + monto);
    } else if (metodo === null) {
      resumen.reembolsosSinMetodo = round2(
        resumen.reembolsosSinMetodo + monto,
      );
      reembolsosSinMetodo.push({
        fecha: String(reembolso.reembolso_realizado_en).slice(0, 10),
        folio: reembolso.numero_pedido ?? "—",
        monto,
        sucursal: resumen.sucursal,
        metodo,
      });
    } else {
      resumen.reembolsosOtros = round2(resumen.reembolsosOtros + monto);
    }
  }

  const filas = [...porSucursal.values()];

  console.log(`Conciliación de caja · ${desde} → ${hasta}`);
  console.log("Solo lectura. Método viejo vs nuevo.\n");

  for (const fila of filas) {
    const vigente = round2(fila.cobradoTotal - fila.cobradoCancelados);
    // "Viejo" usa el mismo signo de ingresos; así el delta mide solo el
    // cambio metodológico (canceladas + reembolsos), no un error de signo.
    const netoViejo = round2(
      vigente + fila.ingresos - fila.gastos - fila.retiros,
    );
    const netoNuevo = round2(
      fila.cobradoTotal +
        fila.ingresos -
        fila.gastos -
        fila.retiros -
        fila.reembolsosCash,
    );
    const delta = round2(netoNuevo - netoViejo);

    console.log(`■ ${fila.sucursal}`);
    console.log(`  Efectivo vigente (sin canceladas)   ${money(vigente)}`);
    console.log(`  + Efectivo de ventas canceladas     ${money(fila.cobradoCancelados)}`);
    console.log(`  = Efectivo cobrado total            ${money(fila.cobradoTotal)}`);
    console.log(`  + Ingresos                          ${money(fila.ingresos)}`);
    console.log(`  − Gastos                            ${money(fila.gastos)}`);
    console.log(`  − Retiros                           ${money(fila.retiros)}`);
    console.log(`  − Reembolsos en efectivo            ${money(fila.reembolsosCash)}`);
    console.log(`  = Efectivo neto nuevo               ${money(netoNuevo)}`);
    console.log(`    (Reembolsos sin método, no restados: ${money(fila.reembolsosSinMetodo)})`);
    console.log(`  Neto viejo (excluía canceladas)     ${money(netoViejo)}`);
    console.log(`  Delta metodológico                  ${money(delta)}\n`);
  }

  const totalCancelados = round2(
    filas.reduce((suma, fila) => suma + fila.cobradoCancelados, 0),
  );
  const totalSinMetodo = round2(
    filas.reduce((suma, fila) => suma + fila.reembolsosSinMetodo, 0),
  );

  console.log(`Total efectivo de canceladas: ${money(totalCancelados)}`);
  console.log(`Total reembolsos sin método: ${money(totalSinMetodo)}`);
  console.log("\nCobros en efectivo de ventas canceladas:");
  if (cancelados.length === 0) {
    console.log("  Sin casos.");
  } else {
    for (const caso of cancelados.sort((a, b) => a.fecha.localeCompare(b.fecha))) {
      console.log(`  ${caso.fecha} · ${caso.folio} · ${caso.sucursal} · ${money(caso.monto)}`);
    }
  }

  console.log("\nReembolsos realizados sin método:");
  if (reembolsosSinMetodo.length === 0) {
    console.log("  Sin casos.");
  } else {
    for (const caso of reembolsosSinMetodo) {
      console.log(`  ${caso.fecha} · ${caso.folio} · ${caso.sucursal} · ${money(caso.monto)}`);
    }
  }

  if (salidaCsv) {
    const lineas = [
      "sucursal,efectivo_vigente,efectivo_cancelados,efectivo_total,ingresos,gastos,retiros,reembolsos_efectivo,reembolsos_sin_metodo,neto_nuevo,neto_viejo,delta",
      ...filas.map((fila) => {
        const vigente = round2(fila.cobradoTotal - fila.cobradoCancelados);
        const netoViejo = round2(
          vigente + fila.ingresos - fila.gastos - fila.retiros,
        );
        const netoNuevo = round2(
          fila.cobradoTotal +
            fila.ingresos -
            fila.gastos -
            fila.retiros -
            fila.reembolsosCash,
        );
        return [
          fila.sucursal,
          vigente,
          fila.cobradoCancelados,
          fila.cobradoTotal,
          fila.ingresos,
          fila.gastos,
          fila.retiros,
          fila.reembolsosCash,
          fila.reembolsosSinMetodo,
          netoNuevo,
          netoViejo,
          round2(netoNuevo - netoViejo),
        ].join(",");
      }),
    ];
    writeFileSync(salidaCsv, lineas.join("\n") + "\n", "utf8");
    console.log(`\nCSV escrito en ${salidaCsv}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
