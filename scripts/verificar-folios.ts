import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fetchAllPages } from "../src/lib/utils/paginado";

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

function pct(parte: number, total: number): string {
  if (total <= 0) return "0.0%";
  return `${((parte / total) * 100).toFixed(1)}%`;
}

const RE_PEDIDO = /^([A-Za-z]+)-([A-Za-z]+)-(\d+)$/;
const RE_VTA = /^VTA-([A-Za-z]+)-([A-Za-z]+)-(\d+)$/;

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

  let pedidos: {
    numero_pedido: string | null;
    factura_numero: string | null;
    fecha_recepcion: string | null;
  }[];
  try {
    pedidos = await fetchAllPages((from, to) =>
      supabase
        .from("pedidos")
        .select("numero_pedido, factura_numero, fecha_recepcion")
        .order("id", { ascending: true })
        .range(from, to),
    );
  } catch (error) {
    console.error(
      "Error al leer pedidos:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }

  const { data: folios, error: errorFolios } = await supabase
    .from("folios_correlativos")
    .select("marca_codigo, sucursal_codigo, tipo, ultimo_folio, updated_at")
    .order("marca_codigo");

  if (errorFolios) {
    console.error("Error al leer folios_correlativos:", errorFolios.message);
    process.exit(1);
  }

  const porPrefijo = new Map<
    string,
    { numeros: number[]; fechas: string[] }
  >();
  const vtaPorPrefijo = new Map<string, Set<number>>();

  for (const pedido of pedidos ?? []) {
    const numero = pedido.numero_pedido ?? "";
    const match = numero.match(RE_PEDIDO);
    if (match) {
      const clave = `${match[1]}-${match[2]}`;
      const actual = porPrefijo.get(clave) ?? { numeros: [], fechas: [] };
      actual.numeros.push(Number(match[3]));
      if (pedido.fecha_recepcion) actual.fechas.push(pedido.fecha_recepcion);
      porPrefijo.set(clave, actual);
    }

    const factura = pedido.factura_numero ?? "";
    const matchVta = factura.match(RE_VTA);
    if (matchVta) {
      const clave = `${matchVta[1]}-${matchVta[2]}`;
      const set = vtaPorPrefijo.get(clave) ?? new Set<number>();
      set.add(Number(matchVta[3]));
      vtaPorPrefijo.set(clave, set);
    }
  }

  console.log("Verificación de folios · solo lectura\n");
  console.log(
    "Prefijo       Pedidos   Primer   Último   Rango   Faltantes   % saltos   Contador   Siguiente   Última venta",
  );

  const avisos: string[] = [];

  for (const [prefijo, datos] of [...porPrefijo.entries()].sort()) {
    const numeros = [...datos.numeros].sort((a, b) => a - b);
    const min = numeros[0];
    const max = numeros[numeros.length - 1];
    const rango = max - min + 1;
    const set = new Set(numeros);
    let faltantes = 0;
    for (let i = min; i <= max; i++) {
      if (!set.has(i)) faltantes += 1;
    }
    const contador =
      (folios ?? []).find(
        (folio) =>
          folio.tipo === "pedido" &&
          `${folio.marca_codigo}-${folio.sucursal_codigo}` === prefijo,
      )?.ultimo_folio ?? 0;
    const fechas = [...datos.fechas].sort();
    const ultimaVenta = fechas[fechas.length - 1] ?? "—";

    const duplicados = numeros.length - set.size;
    if (duplicados > 0) {
      avisos.push(`${prefijo}: ${duplicados} folio(s) duplicado(s)`);
    }
    if (contador < max) {
      avisos.push(
        `${prefijo}: contador ${contador} por debajo del máximo usado ${max}`,
      );
    } else if (contador > max + 1) {
      avisos.push(
        `${prefijo}: contador ${contador} por delante del máximo usado ${max}`,
      );
    }

    console.log(
      [
        prefijo.padEnd(12),
        String(numeros.length).padStart(7),
        String(min).padStart(8),
        String(max).padStart(7),
        String(rango).padStart(7),
        String(faltantes).padStart(10),
        pct(faltantes, rango).padStart(9),
        String(contador).padStart(9),
        String(contador + 1).padStart(10),
        ultimaVenta.padStart(12),
      ].join("  "),
    );
  }

  if (avisos.length > 0) {
    console.log("\nAvisos de folios:");
    for (const aviso of avisos) console.log(`  AVISO: ${aviso}`);
  } else {
    console.log("\nAvisos de folios: sin duplicados ni contadores desfasados.");
  }

  console.log("\nFolios de venta agrupada (VTA):");  if (vtaPorPrefijo.size === 0) {
    console.log("  Sin folios VTA registrados.");
  } else {
    for (const [prefijo, set] of [...vtaPorPrefijo.entries()].sort()) {
      const numeros = [...set].sort((a, b) => a - b);
      const min = numeros[0];
      const max = numeros[numeros.length - 1];
      const faltantes = max - min + 1 - numeros.length;
      const contador =
        (folios ?? []).find(
          (folio) =>
            folio.tipo === "venta" &&
            `${folio.marca_codigo}-${folio.sucursal_codigo}` === prefijo,
        )?.ultimo_folio ?? 0;
      console.log(
        `  ${prefijo}: usados ${numeros.length} (${min}–${max}) · faltantes ${faltantes} · contador ${contador} · siguiente ${contador + 1}`,
      );
    }
  }

  const zzz = (folios ?? []).filter(
    (folio) => folio.marca_codigo === "ZZZ" || folio.sucursal_codigo === "ZZZ",
  );
  console.log("\nContadores de prueba ZZZ:");
  if (zzz.length === 0) {
    console.log("  Sin contadores ZZZ.");
  } else {
    for (const folio of zzz) {
      console.log(
        `  ${folio.marca_codigo}-${folio.sucursal_codigo} ${folio.tipo}: ${folio.ultimo_folio}`,
      );
    }
  }

  const sinFolio = (pedidos ?? []).filter((pedido) => !pedido.numero_pedido);
  console.log(
    `\nPedidos sin número: ${sinFolio.length}. Si es mayor a 0, revisa que la migración 097 esté aplicada.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
