import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { fetchAllPages } from "../src/lib/utils/paginado";
import { filasACsv, type CeldaCSV } from "../src/lib/utils/csv";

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

function folioCompleto(prefijo: string, numero: number): string {
  return `${prefijo}-${String(numero).padStart(5, "0")}`;
}

const RE_PEDIDO = /^([A-Za-z]+)-([A-Za-z]+)-(\d+)$/;
const RE_VTA = /^VTA-([A-Za-z]+)-([A-Za-z]+)-(\d+)$/;

interface Resumen {
  prefijo: string;
  tiendaCodigo: string;
  marcaCodigo: string;
  tipo: "pedido" | "venta";
  total: number;
  numeros: number[];
  fechas: string[];
}

function alertasDe(
  prefijo: string,
  numeros: number[],
  duplicados: number,
  contador: number | undefined,
): { contador: number; avisos: string[] } {
  const avisos: string[] = [];
  const actual = contador ?? 0;
  if (duplicados > 0) avisos.push(`${duplicados} duplicado(s)`);
  if (numeros.length > 0) {
    const max = Math.max(...numeros);
    if (actual < max) {
      avisos.push(`contador ${actual} por debajo del máximo usado ${max}`);
    } else if (actual > max + 1) {
      avisos.push(`contador ${actual} por delante del máximo usado ${max}`);
    }
  } else if (actual > 0) {
    avisos.push(`contador ${actual} sin folios usados`);
  }
  return { contador: actual, avisos };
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

  const nombresSucursal = new Map<string, string>([
    ["CUB", "Cuba"],
    ["PAL", "Palma"],
  ]);
  const nombresMarca = new Map<string, string>();
  try {
    const [{ data: sucursales }, { data: marcas }] = await Promise.all([
      supabase.from("sucursales").select("codigo, nombre"),
      supabase.from("marcas").select("codigo, nombre"),
    ]);
    for (const s of sucursales ?? []) {
      if (s.codigo && s.nombre) nombresSucursal.set(s.codigo, s.nombre);
    }
    for (const m of marcas ?? []) {
      if (m.codigo && m.nombre) nombresMarca.set(m.codigo, m.nombre);
    }
  } catch {
    // Se usan los códigos como respaldo.
  }

  const porPrefijo = new Map<string, Resumen>();
  const vtaPorPrefijo = new Map<string, Resumen>();

  const registrar = (
    mapa: Map<string, Resumen>,
    prefijo: string,
    tiendaCodigo: string,
    marcaCodigo: string,
    tipo: "pedido" | "venta",
    numero: number,
    fecha: string | null,
  ) => {
    const actual =
      mapa.get(prefijo) ?? {
        prefijo,
        tiendaCodigo,
        marcaCodigo,
        tipo,
        total: 0,
        numeros: [],
        fechas: [],
      };
    actual.total += 1;
    actual.numeros.push(numero);
    if (fecha) actual.fechas.push(fecha);
    mapa.set(prefijo, actual);
  };

  for (const pedido of pedidos ?? []) {
    const numero = pedido.numero_pedido ?? "";
    const match = numero.match(RE_PEDIDO);
    if (match) {
      registrar(
        porPrefijo,
        `${match[1]}-${match[2]}`,
        match[2],
        match[1],
        "pedido",
        Number(match[3]),
        pedido.fecha_recepcion,
      );
    }

    const factura = pedido.factura_numero ?? "";
    const matchVta = factura.match(RE_VTA);
    if (matchVta) {
      registrar(
        vtaPorPrefijo,
        `VTA-${matchVta[1]}-${matchVta[2]}`,
        matchVta[2],
        matchVta[1],
        "venta",
        Number(matchVta[3]),
        pedido.fecha_recepcion,
      );
    }
  }

  const buscarContador = (
    prefijo: string,
    tipo: "pedido" | "venta",
    tiendaCodigo: string,
    marcaCodigo: string,
  ): number | undefined =>
    (folios ?? []).find(
      (folio) =>
        folio.tipo === tipo &&
        folio.marca_codigo === marcaCodigo &&
        folio.sucursal_codigo === tiendaCodigo,
    )?.ultimo_folio;

  const filas: CeldaCSV[][] = [
    [
      "Tienda",
      "Marca",
      "Prefijo",
      "Tipo",
      "Pedidos / usados",
      "Primer folio",
      "Último folio",
      "Rango",
      "Faltantes",
      "% saltos",
      "Contador actual",
      "Siguiente folio",
      "Última venta",
      "Alerta",
    ],
  ];

  const construirFilas = (
    mapa: Map<string, Resumen>,
    tipo: "pedido" | "venta",
  ) => {
    const entradas = [...mapa.values()].sort((a, b) =>
      a.prefijo.localeCompare(b.prefijo),
    );
    for (const datos of entradas) {
      const numeros = [...datos.numeros].sort((a, b) => a - b);
      const set = new Set(numeros);
      const min = numeros[0];
      const max = numeros[numeros.length - 1];
      const rango = max - min + 1;
      const faltantes = rango - set.size;
      const duplicados = tipo === "venta" ? 0 : numeros.length - set.size;
      const contador = buscarContador(
        datos.prefijo,
        tipo,
        datos.tiendaCodigo,
        datos.marcaCodigo,
      );
      const { contador: actual, avisos } = alertasDe(
        datos.prefijo,
        numeros,
        duplicados,
        contador,
      );
      const fechas = [...datos.fechas].sort();
      filas.push([
        nombresSucursal.get(datos.tiendaCodigo) ?? datos.tiendaCodigo,
        nombresMarca.get(datos.marcaCodigo) ?? datos.marcaCodigo,
        datos.prefijo,
        tipo === "pedido" ? "Pedido" : "Venta agrupada",
        tipo === "pedido" ? numeros.length : set.size,
        folioCompleto(datos.prefijo, min),
        folioCompleto(datos.prefijo, max),
        rango,
        faltantes,
        pct(faltantes, rango),
        actual,
        folioCompleto(datos.prefijo, actual + 1),
        fechas[fechas.length - 1] ?? "",
        avisos.length > 0 ? avisos.join("; ") : "OK",
      ]);
    }
  };

  construirFilas(porPrefijo, "pedido");
  construirFilas(vtaPorPrefijo, "venta");

  const fecha = new Date();
  const hoy = [
    fecha.getFullYear(),
    String(fecha.getMonth() + 1).padStart(2, "0"),
    String(fecha.getDate()).padStart(2, "0"),
  ].join("-");

  const directorio = "reportes";
  mkdirSync(directorio, { recursive: true });
  const ruta = join(directorio, `foliacion-tickets-${hoy}.csv`);
  writeFileSync(ruta, "\uFEFF" + filasACsv(filas), "utf8");

  console.log(`Reporte generado: ${ruta}`);
  console.log(`Filas: ${filas.length - 1}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
