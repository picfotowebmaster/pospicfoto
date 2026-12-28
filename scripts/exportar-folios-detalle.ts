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

function folioCompleto(prefijo: string, numero: number): string {
  return `${prefijo}-${String(numero).padStart(5, "0")}`;
}

function slug(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const RE_PEDIDO = /^([A-Za-z]+)-([A-Za-z]+)-(\d+)$/;
const RE_VTA = /^VTA-([A-Za-z]+)-([A-Za-z]+)-(\d+)$/;

interface Pedido {
  numero_pedido: string | null;
  factura_numero: string | null;
  fecha_recepcion: string | null;
  estado: string | null;
  cliente_nombre: string | null;
  total: number | null;
}

interface VentaAgrupada {
  prefijo: string;
  numero: number;
  folio: string;
  pedidos: number;
  fecha: string;
  estados: Map<string, number>;
}

interface FilaDetalle {
  sucursalCodigo: string;
  sucursalNombre: string;
  marcaCodigo: string;
  tipo: "Pedido" | "Venta agrupada";
  prefijo: string;
  folio: string;
  numero: number;
  anterior: number | null;
  diferencia: number | null;
  consecutivo: string;
  faltantes: number;
  fecha: string;
  estado: string;
  pedidos: number;
  cliente: string;
  total: number | null;
  observacion: string;
  orden: number;
}

interface Salto {
  sucursalCodigo: string;
  sucursalNombre: string;
  marcaCodigo: string;
  tipo: "Pedido" | "Venta agrupada";
  prefijo: string;
  cantidad: number;
  desde: number;
  hasta: number;
  folioAnterior: string | null;
  folioSiguiente: string;
  fechaAnterior: string;
  fechaSiguiente: string;
  observacion: string;
  orden: number;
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

  let pedidos: Pedido[];
  try {
    pedidos = await fetchAllPages((from, to) =>
      supabase
        .from("pedidos")
        .select(
          "numero_pedido, factura_numero, fecha_recepcion, estado, cliente_nombre, total",
        )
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

  const pedidosPorPrefijo = new Map<
    string,
    {
      sucursalCodigo: string;
      marcaCodigo: string;
      items: {
        numero: number;
        folio: string;
        fecha: string;
        estado: string;
        cliente: string;
        total: number | null;
      }[];
    }
  >();
  const vtaPorPrefijo = new Map<string, Map<number, VentaAgrupada>>();

  for (const pedido of pedidos ?? []) {
    const numero = pedido.numero_pedido ?? "";
    const match = numero.match(RE_PEDIDO);
    if (match) {
      const prefijo = `${match[1]}-${match[2]}`;
      const grupo =
        pedidosPorPrefijo.get(prefijo) ?? {
          sucursalCodigo: match[2],
          marcaCodigo: match[1],
          items: [],
        };
      grupo.items.push({
        numero: Number(match[3]),
        folio: numero,
        fecha: pedido.fecha_recepcion ?? "",
        estado: pedido.estado ?? "",
        cliente: pedido.cliente_nombre ?? "",
        total: pedido.total ?? null,
      });
      pedidosPorPrefijo.set(prefijo, grupo);
    }

    const factura = pedido.factura_numero ?? "";
    const matchVta = factura.match(RE_VTA);
    if (matchVta) {
      const prefijo = `VTA-${matchVta[1]}-${matchVta[2]}`;
      const numeroVta = Number(matchVta[3]);
      const mapa = vtaPorPrefijo.get(prefijo) ?? new Map<number, VentaAgrupada>();
      const actual = mapa.get(numeroVta) ?? {
        prefijo,
        numero: numeroVta,
        folio: factura,
        pedidos: 0,
        fecha: "",
        estados: new Map<string, number>(),
      };
      actual.pedidos += 1;
      if (
        pedido.fecha_recepcion &&
        (!actual.fecha || pedido.fecha_recepcion > actual.fecha)
      ) {
        actual.fecha = pedido.fecha_recepcion;
      }
      const estado = pedido.estado ?? "";
      actual.estados.set(estado, (actual.estados.get(estado) ?? 0) + 1);
      mapa.set(numeroVta, actual);
      vtaPorPrefijo.set(prefijo, mapa);
    }
  }

  const detalle: FilaDetalle[] = [];
  const saltos: Salto[] = [];

  for (const [prefijo, grupo] of pedidosPorPrefijo) {
    const ordenados = [...grupo.items].sort(
      (a, b) =>
        a.numero - b.numero ||
        a.fecha.localeCompare(b.fecha) ||
        a.folio.localeCompare(b.folio),
    );
    let anterior: number | null = null;
    let fechaAnterior = "";
    for (const item of ordenados) {
      let diferencia: number | null = null;
      let consecutivo = "Primero";
      let faltantes = 0;
      let observacion = "";
      if (anterior !== null) {
        diferencia = item.numero - anterior;
        if (diferencia === 0) {
          consecutivo = "Duplicado";
          observacion = `Folio repetido ${item.folio}`;
        } else if (diferencia === 1) {
          consecutivo = "Sí";
        } else {
          consecutivo = "No";
          faltantes = diferencia - 1;
          observacion = `Faltan ${faltantes}: ${folioCompleto(prefijo, anterior + 1)} a ${folioCompleto(prefijo, item.numero - 1)}`;
          saltos.push({
            sucursalCodigo: grupo.sucursalCodigo,
            sucursalNombre:
              nombresSucursal.get(grupo.sucursalCodigo) ?? grupo.sucursalCodigo,
            marcaCodigo: grupo.marcaCodigo,
            tipo: "Pedido",
            prefijo,
            cantidad: faltantes,
            desde: anterior + 1,
            hasta: item.numero - 1,
            folioAnterior: folioCompleto(prefijo, anterior),
            folioSiguiente: item.folio,
            fechaAnterior,
            fechaSiguiente: item.fecha,
            observacion: `Entre ${folioCompleto(prefijo, anterior)} y ${item.folio}`,
            orden: 0,
          });
        }
      }
      detalle.push({
        sucursalCodigo: grupo.sucursalCodigo,
        sucursalNombre:
          nombresSucursal.get(grupo.sucursalCodigo) ?? grupo.sucursalCodigo,
        marcaCodigo: grupo.marcaCodigo,
        tipo: "Pedido",
        prefijo,
        folio: item.folio,
        numero: item.numero,
        anterior,
        diferencia,
        consecutivo,
        faltantes,
        fecha: item.fecha,
        estado: item.estado,
        pedidos: 1,
        cliente: item.cliente,
        total: item.total,
        observacion,
        orden: 0,
      });
      anterior = item.numero;
      fechaAnterior = item.fecha;
    }
  }

  for (const [prefijo, mapa] of vtaPorPrefijo) {
    const primera = [...mapa.values()][0];
    const matchVta = prefijo.match(/^VTA-([A-Za-z]+)-([A-Za-z]+)$/);
    const marcaCodigo = matchVta?.[1] ?? primera.prefijo;
    const sucursalCodigo = matchVta?.[2] ?? "";
    const ordenados = [...mapa.values()].sort((a, b) => a.numero - b.numero);
    let anterior: number | null = null;
    let fechaAnterior = "";
    for (const item of ordenados) {
      let diferencia: number | null = null;
      let consecutivo = "Primero";
      let faltantes = 0;
      let observacion = "";
      if (anterior !== null) {
        diferencia = item.numero - anterior;
        if (diferencia === 0) {
          consecutivo = "Duplicado";
          observacion = `Folio repetido ${item.folio}`;
        } else if (diferencia === 1) {
          consecutivo = "Sí";
        } else {
          consecutivo = "No";
          faltantes = diferencia - 1;
          observacion = `Faltan ${faltantes}: ${folioCompleto(prefijo, anterior + 1)} a ${folioCompleto(prefijo, item.numero - 1)}`;
          saltos.push({
            sucursalCodigo,
            sucursalNombre: nombresSucursal.get(sucursalCodigo) ?? sucursalCodigo,
            marcaCodigo,
            tipo: "Venta agrupada",
            prefijo,
            cantidad: faltantes,
            desde: anterior + 1,
            hasta: item.numero - 1,
            folioAnterior: folioCompleto(prefijo, anterior),
            folioSiguiente: item.folio,
            fechaAnterior,
            fechaSiguiente: item.fecha,
            observacion: `Entre ${folioCompleto(prefijo, anterior)} y ${item.folio}`,
            orden: 1,
          });
        }
      }
      const estados = [...item.estados.entries()]
        .map(([estado, cantidad]) => `${estado || "sin_estado"}: ${cantidad}`)
        .join("; ");
      detalle.push({
        sucursalCodigo,
        sucursalNombre: nombresSucursal.get(sucursalCodigo) ?? sucursalCodigo,
        marcaCodigo,
        tipo: "Venta agrupada",
        prefijo,
        folio: item.folio,
        numero: item.numero,
        anterior,
        diferencia,
        consecutivo,
        faltantes,
        fecha: item.fecha,
        estado: estados,
        pedidos: item.pedidos,
        cliente: "",
        total: null,
        observacion,
        orden: 1,
      });
      anterior = item.numero;
      fechaAnterior = item.fecha;
    }
  }

  const encabezadoDetalle: CeldaCSV[] = [
    "Sucursal",
    "Marca",
    "Prefijo",
    "Tipo",
    "Folio",
    "Número",
    "Folio anterior",
    "Diferencia",
    "Consecutivo",
    "Faltantes antes",
    "Fecha",
    "Estado",
    "Pedidos",
    "Observación",
  ];

  const filaDetalle = (fila: FilaDetalle): CeldaCSV[] => [
    fila.sucursalNombre,
    nombresMarca.get(fila.marcaCodigo) ?? fila.marcaCodigo,
    fila.prefijo,
    fila.tipo,
    fila.folio,
    fila.numero,
    fila.anterior === null
      ? ""
      : folioCompleto(fila.prefijo, fila.anterior),
    fila.diferencia ?? "",
    fila.consecutivo,
    fila.faltantes,
    fila.fecha,
    fila.estado,
    fila.pedidos,
    fila.observacion,
  ];

  const encabezadoPedidos: CeldaCSV[] = [
    "Sucursal",
    "Marca",
    "Prefijo",
    "Folio",
    "Número",
    "Folio anterior",
    "Diferencia",
    "Consecutivo",
    "Faltantes antes",
    "Fecha recepción",
    "Estado",
    "Cliente",
    "Total",
    "Observación",
  ];

  const filaPedido = (fila: FilaDetalle): CeldaCSV[] => [
    fila.sucursalNombre,
    nombresMarca.get(fila.marcaCodigo) ?? fila.marcaCodigo,
    fila.prefijo,
    fila.folio,
    fila.numero,
    fila.anterior === null
      ? ""
      : folioCompleto(fila.prefijo, fila.anterior),
    fila.diferencia ?? "",
    fila.consecutivo,
    fila.faltantes,
    fila.fecha,
    fila.estado,
    fila.cliente,
    fila.total ?? "",
    fila.observacion,
  ];

  const ordenarDetalle = (a: FilaDetalle, b: FilaDetalle): number =>
    a.orden - b.orden ||
    a.prefijo.localeCompare(b.prefijo) ||
    a.numero - b.numero ||
    a.fecha.localeCompare(b.fecha);

  const fecha = new Date();
  const hoy = [
    fecha.getFullYear(),
    String(fecha.getMonth() + 1).padStart(2, "0"),
    String(fecha.getDate()).padStart(2, "0"),
  ].join("-");

  const directorio = "reportes";
  mkdirSync(directorio, { recursive: true });

  const sucursales = new Map<string, { nombre: string; codigo: string }>();
  for (const fila of detalle) {
    sucursales.set(fila.sucursalCodigo, {
      nombre: fila.sucursalNombre,
      codigo: fila.sucursalCodigo,
    });
  }

  const archivosGenerados: string[] = [];
  for (const sucursal of [...sucursales.values()].sort((a, b) =>
    a.nombre.localeCompare(b.nombre),
  )) {
    const filas = [
      encabezadoDetalle,
      ...detalle
        .filter((fila) => fila.sucursalCodigo === sucursal.codigo)
        .sort(ordenarDetalle)
        .map(filaDetalle),
    ];
    const ruta = join(
      directorio,
      `foliacion-detalle-${slug(sucursal.nombre)}-${hoy}.csv`,
    );
    writeFileSync(ruta, "\uFEFF" + filasACsv(filas), "utf8");
    archivosGenerados.push(ruta);

    const filasPedidos = [
      encabezadoPedidos,
      ...detalle
        .filter(
          (fila) =>
            fila.sucursalCodigo === sucursal.codigo && fila.tipo === "Pedido",
        )
        .sort(ordenarDetalle)
        .map(filaPedido),
    ];
    const rutaPedidos = join(
      directorio,
      `pedidos-${slug(sucursal.nombre)}-${hoy}.csv`,
    );
    writeFileSync(rutaPedidos, "\uFEFF" + filasACsv(filasPedidos), "utf8");
    archivosGenerados.push(rutaPedidos);
  }

  const filasSaltos: CeldaCSV[][] = [
    [
      "Sucursal",
      "Marca",
      "Prefijo",
      "Tipo",
      "Cantidad faltante",
      "Desde número",
      "Hasta número",
      "Folio anterior",
      "Folio siguiente",
      "Fecha anterior",
      "Fecha siguiente",
      "Observación",
    ],
    ...saltos
      .sort(
        (a, b) =>
          a.orden - b.orden ||
          a.prefijo.localeCompare(b.prefijo) ||
          a.desde - b.desde,
      )
      .map((salto) => [
        salto.sucursalNombre,
        nombresMarca.get(salto.marcaCodigo) ?? salto.marcaCodigo,
        salto.prefijo,
        salto.tipo,
        salto.cantidad,
        salto.desde,
        salto.hasta,
        salto.folioAnterior ?? "",
        salto.folioSiguiente,
        salto.fechaAnterior,
        salto.fechaSiguiente,
        salto.observacion,
      ]),
  ];
  const rutaSaltos = join(directorio, `foliacion-saltos-${hoy}.csv`);
  writeFileSync(rutaSaltos, "\uFEFF" + filasACsv(filasSaltos), "utf8");
  archivosGenerados.push(rutaSaltos);

  console.log("Archivos generados:");
  for (const archivo of archivosGenerados) {
    console.log(`  ${archivo}`);
  }
  console.log(`Filas de detalle: ${detalle.length}`);
  console.log(`Saltos detectados: ${saltos.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
