import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  construirResumenReporte,
  type PedidoReporte,
  type ResumenReporte,
} from "../src/lib/utils/reportes";
import { fetchAllPages } from "../src/lib/utils/paginado";

const OFFSET = "-06:00";
const CAMPOS =
  "id, fecha_recepcion, total, anticipo, metodo_pago, saldo_cobrado, saldo_metodo_pago, saldo_cobrado_en, estado, reembolso_estado, reembolso_monto, reembolso_realizado_en, pagos_pedido(tipo, metodo_pago, monto, cobrado_en)";

type PedidoVerif = PedidoReporte & { id: string };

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
    // sin .env.local
  }
}

function arg(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function fechaHoy(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(new Date());
}

function haceDias(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(d);
}

function cerca(a: number, b: number): boolean {
  return Math.abs(Number(a) - Number(b)) <= 0.01;
}

function compararMapa(
  nombre: string,
  local: { clave: string; count: number; total: number }[],
  remoto: { clave: string; count: number; total: number }[],
  difs: string[],
) {
  const a = new Map(local.map((x) => [x.clave, x]));
  const b = new Map(remoto.map((x) => [x.clave, x]));
  const claves = new Set([...a.keys(), ...b.keys()]);
  for (const clave of claves) {
    const l = a.get(clave);
    const r = b.get(clave);
    if (!l || !r) {
      difs.push(`${nombre} ${clave}: local=${l ? "sí" : "no"} rpc=${r ? "sí" : "no"}`);
      continue;
    }
    if (l.count !== r.count) {
      difs.push(`${nombre} ${clave}: count ${l.count} vs ${r.count}`);
    }
    if (!cerca(l.total, r.total)) {
      difs.push(`${nombre} ${clave}: total ${l.total} vs ${r.total}`);
    }
  }
}

async function main() {
  cargarEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Faltan credenciales en .env.local");
    process.exit(1);
  }
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const desde = arg("desde") ?? haceDias(12);
  const hasta = arg("hasta") ?? fechaHoy();

  console.log(`Comparando reporte admin · ${desde} → ${hasta}\n`);

  const pedidos = await fetchAllPages<PedidoVerif>((from, to) =>
    supabase
      .from("pedidos")
      .select(CAMPOS)
      .or(
        `and(fecha_recepcion.gte.${desde},fecha_recepcion.lte.${hasta}),and(saldo_cobrado_en.gte.${desde}T00:00:00${OFFSET},saldo_cobrado_en.lte.${hasta}T23:59:59.999${OFFSET}),and(reembolso_realizado_en.gte.${desde}T00:00:00${OFFSET},reembolso_realizado_en.lte.${hasta}T23:59:59.999${OFFSET})`,
      )
      .order("fecha_recepcion", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );

  // Incluye pedidos con pagos cobrados en el rango aunque su recepción/otros
  // eventos queden fuera (misma cobertura que el reporte contable).
  const idsConPagos = new Set<string>();
  {
    let offset = 0;
    while (true) {
      const { data, error } = await supabase
        .from("pagos_pedido")
        .select("pedido_id")
        .gte("cobrado_en", `${desde}T00:00:00${OFFSET}`)
        .lte("cobrado_en", `${hasta}T23:59:59.999${OFFSET}`)
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (error) throw error;
      const lote = (data ?? []) as { pedido_id: string }[];
      for (const pago of lote) idsConPagos.add(pago.pedido_id);
      if (lote.length < 1000) break;
      offset += 1000;
    }
  }

  const porId = new Map(pedidos.map((p) => [p.id, p]));
  const faltantes = [...idsConPagos].filter((id) => !porId.has(id));
  for (let i = 0; i < faltantes.length; i += 200) {
    const chunk = faltantes.slice(i, i + 200);
    const { data, error } = await supabase
      .from("pedidos")
      .select(CAMPOS)
      .in("id", chunk);
    if (error) throw error;
    pedidos.push(...((data ?? []) as unknown as PedidoVerif[]));
  }

  const local: ResumenReporte = construirResumenReporte(pedidos, desde, hasta);

  const { data, error } = await supabase.rpc("resumen_reporte_admin", {
    p_desde: desde,
    p_hasta: hasta,
  });
  if (error) {
    console.error("RPC resumen_reporte_admin falló:", error.message);
    console.error("¿Aplicaste la migración 116?");
    process.exit(1);
  }
  const remoto = data as ResumenReporte;

  const difs: string[] = [];
  if (!cerca(local.totalVendido, remoto.totalVendido)) {
    difs.push(`totalVendido: ${local.totalVendido} vs ${remoto.totalVendido}`);
  }
  if (!cerca(local.totalCobrado, remoto.totalCobrado)) {
    difs.push(`totalCobrado: ${local.totalCobrado} vs ${remoto.totalCobrado}`);
  }
  if (!cerca(local.saldoPendiente, remoto.saldoPendiente)) {
    difs.push(`saldoPendiente: ${local.saldoPendiente} vs ${remoto.saldoPendiente}`);
  }

  compararMapa(
    "ventasPorDia",
    local.ventasPorDia.map((x) => ({
      clave: x.fecha_recepcion,
      count: x.count,
      total: x.total,
    })),
    (remoto.ventasPorDia ?? []).map((x) => ({
      clave: x.fecha_recepcion,
      count: x.count,
      total: x.total,
    })),
    difs,
  );
  compararMapa(
    "cobradoPorDia",
    local.cobradoPorDia.map((x) => ({
      clave: x.fecha_recepcion,
      count: x.count,
      total: x.total,
    })),
    (remoto.cobradoPorDia ?? []).map((x) => ({
      clave: x.fecha_recepcion,
      count: x.count,
      total: x.total,
    })),
    difs,
  );
  compararMapa(
    "cobradoPorMetodo",
    local.cobradoPorMetodo.map((x) => ({
      clave: x.metodo_pago,
      count: x.count,
      total: x.total,
    })),
    (remoto.cobradoPorMetodo ?? []).map((x) => ({
      clave: x.metodo_pago,
      count: x.count,
      total: x.total,
    })),
    difs,
  );

  if (difs.length === 0) {
    console.log("OK: RPC y agregación local coinciden (totales y desgloses).");
  } else {
    console.log(`DIFERENCIAS (${difs.length}):`);
    for (const d of difs.slice(0, 40)) console.log("  -", d);
    if (difs.length > 40) console.log(`  … y ${difs.length - 40} más`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
