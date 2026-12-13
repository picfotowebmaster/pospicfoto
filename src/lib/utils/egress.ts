/**
 * Instrumentación de egress por pantalla (F4-5).
 *
 * Mide el tamaño de las respuestas de Supabase REST/RPC que consume el
 * navegador, las acumula por ruta (window.location.pathname) y las envía en
 * lote a `egress_metricas`. No mide Storage ni la propia tabla de métricas.
 *
 * Nota: el tamaño es el de la respuesta ya descomprimida; sirve para comparar
 * pantallas entre sí, aunque puede sobreestimar el egress real (gzip).
 */

export interface EntradaEgress {
  ruta: string;
  bytes: number;
  requests: number;
}

type Registrador = (entradas: EntradaEgress[]) => Promise<void>;

const INTERVALO_MS = 15_000;
const MAX_RUTAS = 40;
const TABLA_EXCLUIDA = "egress_metricas";

let buffer = new Map<string, EntradaEgress>();
let enviando = false;
let registrador: Registrador | null = null;
let listenersListos = false;

export function configurarRegistroEgress(fn: Registrador) {
  registrador = fn;
}

function rutaActual(): string {
  if (typeof window === "undefined") return "server";
  const ruta = window.location?.pathname ?? "/";
  return ruta.startsWith("/") ? ruta : `/${ruta}`;
}

function esMedible(url: string): boolean {
  if (!url || url.includes(TABLA_EXCLUIDA)) return false;
  return url.includes("/rest/v1/") || url.includes("/rpc/");
}

function prepararDisparadores() {
  if (listenersListos || typeof window === "undefined") return;
  listenersListos = true;

  setInterval(() => {
    void flush();
  }, INTERVALO_MS);

  window.addEventListener("pagehide", () => {
    void flush();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });
}

function acumular(ruta: string, bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return;

  const actual = buffer.get(ruta) ?? { ruta, bytes: 0, requests: 0 };
  actual.bytes += bytes;
  actual.requests += 1;
  buffer.set(ruta, actual);

  prepararDisparadores();
  if (buffer.size >= MAX_RUTAS) void flush();
}

async function flush() {
  if (enviando || !registrador || buffer.size === 0) return;

  const entradas = [...buffer.values()];
  buffer = new Map();
  enviando = true;
  try {
    await registrador(entradas);
  } catch {
    // Si la migración 117 aún no está aplicada, se descarta la muestra.
  } finally {
    enviando = false;
  }
}

async function medirRespuesta(ruta: string, respuesta: Response) {
  try {
    const clon = respuesta.clone();
    const cuerpo = await clon.arrayBuffer();
    acumular(ruta, cuerpo.byteLength);
  } catch {
    // Respuestas sin cuerpo o no clonables: se ignoran.
  }
}

export const fetchConEgress: typeof fetch = async (input, init) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const ruta = rutaActual();
  const respuesta = await fetch(input, init);

  if (esMedible(url)) {
    void medirRespuesta(ruta, respuesta);
  }

  return respuesta;
};
