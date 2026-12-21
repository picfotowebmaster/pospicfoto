import { saveCatalogo, getCatalogo, hasCatalogo, catalogoStaleMs } from "./db";
import {
  construirCatalogo,
  fetchCatalogoConAtributos,
  type Catalogo,
  type CatalogoRaw,
} from "@/lib/services/catalogo";
import { sincronizarClientesCache } from "@/lib/services/clientes";
import { supabase } from "@/lib/supabase/client";
import type { Atributo, AtributoValor } from "@/lib/supabase/types";

export interface RefreshCatalogResult {
  atributos: (Atributo & { valores: AtributoValor[] })[];
  catalogo: Catalogo;
}

const CATALOG_KEYS = {
  ATRIBUTOS: "atributos",
  MARCAS: "marcas",
  SUCURSALES: "sucursales",
  ENTIDADES: "entidadesEmisoras",
  CATALOGO: "catalogoProductos:v4",
  RAW: "catalogoRaw:v1",
  WATERMARK: "catalogoWatermark:v1",
  VERSION: "catalogoVersion:v2",
} as const;

const TABLAS_CATALOGO = [
  "categorias",
  "productos",
  "producto_atributos",
  "producto_atributo_valores",
  "atributos",
  "atributo_valores",
  "producto_precios",
  "descuentos",
] as const;

type TablaCatalogo = (typeof TABLAS_CATALOGO)[number];

interface CatalogoDelta {
  watermark?: string;
  cambios?: Partial<Record<TablaCatalogo, Record<string, unknown>[]>>;
  eliminados?: Partial<Record<TablaCatalogo, string[]>>;
}

export function fusionarDeltaCatalogo(
  raw: CatalogoRaw,
  delta: CatalogoDelta,
): CatalogoRaw {
  const resultado: CatalogoRaw = { ...raw };
  const mapas = resultado as unknown as Record<
    TablaCatalogo,
    { id: string }[]
  >;

  for (const tabla of TABLAS_CATALOGO) {
    const actuales = [...(mapas[tabla] ?? [])];
    const mapa = new Map(actuales.map((fila) => [fila.id, fila]));
    const cambios = delta.cambios?.[tabla];
    if (Array.isArray(cambios)) {
      for (const fila of cambios) {
        const id = (fila as { id?: string }).id;
        if (!id) continue;
        const existente = mapa.get(id);
        mapa.set(
          id,
          (existente ? { ...existente, ...fila } : fila) as { id: string },
        );
      }
    }
    const eliminados = delta.eliminados?.[tabla];
    if (Array.isArray(eliminados) && eliminados.length > 0) {
      const set = new Set(eliminados);
      for (const id of set) mapa.delete(id);
    }
    mapas[tabla] = [...mapa.values()];
  }

  const productosVigentes = new Set(resultado.productos.map((p) => p.id));
  resultado.producto_atributos = resultado.producto_atributos.filter((m) =>
    productosVigentes.has(m.producto_id),
  );
  resultado.producto_precios = resultado.producto_precios.filter((p) =>
    productosVigentes.has(p.producto_id),
  );

  const productoAtributosVigentes = new Set(
    resultado.producto_atributos.map((m) => m.id),
  );
  resultado.producto_atributo_valores =
    resultado.producto_atributo_valores.filter((v) =>
      productoAtributosVigentes.has(v.producto_atributo_id),
    );

  const atributosVigentes = new Set(resultado.atributos.map((a) => a.id));
  resultado.atributo_valores = resultado.atributo_valores.filter((v) =>
    atributosVigentes.has(v.atributo_id),
  );
  const valoresVigentes = new Set(
    resultado.atributo_valores.map((v) => v.id),
  );
  resultado.producto_atributo_valores =
    resultado.producto_atributo_valores.filter((v) =>
      valoresVigentes.has(v.valor_id),
    );

  return resultado;
}

const STALE_THRESHOLD_MS = 15 * 60 * 1000;
const REINTENTO_PRECIOS_VACIOS_MS = 60 * 1000;

let syncEnCurso: Promise<void> | null = null;
let refreshEnCurso: Promise<RefreshCatalogResult> | null = null;
let ultimoIntentoPreciosVacios = 0;

// Un catálogo con productos que tienen atributos de precio pero con la suma
// total de precios en cero es señal de una sincronización incompleta (por
// ejemplo, un fallo transitorio al leer producto_precios). En ese caso no
// debemos sellar la versión: la caché quedaría "envenenada" y nunca se
// volvería a descargar aunque el servidor sí tenga precios.
function catalogoPreciosSospechosos(
  catalogo: Catalogo | null | undefined,
): boolean {
  if (!catalogo || catalogo.productos.length === 0) return false;
  const tieneAtributosPrecio = catalogo.productos.some((p) =>
    (p.atributos ?? []).some((a) => a.afecta_precio),
  );
  if (!tieneAtributosPrecio) return false;
  const totalPrecios = catalogo.productos.reduce(
    (total, p) => total + (p.precios?.length ?? 0),
    0,
  );
  return totalPrecios === 0;
}

async function fetchCatalogVersion(): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("catalogo_version_actual");
    if (error) return null;
    const version = Number(data);
    return Number.isFinite(version) ? version : null;
  } catch {
    return null;
  }
}

async function guardarVersionCatalogo(version: number | null): Promise<void> {
  if (version === null) return;
  try {
    await saveCatalogo(CATALOG_KEYS.VERSION, version);
  } catch {
    // La versión es best-effort; no bloquear la venta.
  }
}

async function fetchWatermark(): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc("catalogo_watermark_actual");
    if (error) return null;
    return typeof data === "string" && data.length > 0 ? data : null;
  } catch {
    return null;
  }
}

async function intentarSincronizacionIncremental(): Promise<RefreshCatalogResult | null> {
  const [raw, watermark] = await Promise.all([
    getCatalogo<CatalogoRaw>(CATALOG_KEYS.RAW),
    getCatalogo<string>(CATALOG_KEYS.WATERMARK),
  ]);

  if (!raw || typeof watermark !== "string" || watermark.length === 0) {
    return null;
  }

  try {
    const { data, error } = await supabase.rpc("catalogo_delta", {
      p_desde: watermark,
    });
    if (error || !data || typeof data !== "object") return null;

    const delta = data as CatalogoDelta;
    const actualizado = fusionarDeltaCatalogo(raw, delta);
    const built = construirCatalogo(actualizado);
    if (catalogoPreciosSospechosos(built.catalogo)) return null;

    await saveCatalogo(CATALOG_KEYS.RAW, actualizado);
    await saveCatalogo(CATALOG_KEYS.ATRIBUTOS, built.atributos);
    await saveCatalogo(CATALOG_KEYS.CATALOGO, built.catalogo);
    if (typeof delta.watermark === "string" && delta.watermark.length > 0) {
      await saveCatalogo(CATALOG_KEYS.WATERMARK, delta.watermark);
    }
    return built;
  } catch {
    return null;
  }
}

async function descargarCatalogoCompleto(): Promise<RefreshCatalogResult> {
  const watermarkPromise = fetchWatermark();
  const { atributos, catalogo, raw } = await fetchCatalogoConAtributos();
  const watermark = await watermarkPromise;

  if (raw) {
    await saveCatalogo(CATALOG_KEYS.RAW, raw);
    if (watermark) await saveCatalogo(CATALOG_KEYS.WATERMARK, watermark);
  }

  return { atributos, catalogo };
}

async function necesitaSincronizarCatalogo(): Promise<{
  necesita: boolean;
  version: number | null;
}> {
  const version = await fetchCatalogVersion();

  if (version === null) {
    // Sin RPC de versión: comportamiento por TTL, pero también exigimos que
    // exista el catálogo (por ejemplo, tras cambiar la clave de caché).
    const existeCatalogo = await hasCatalogo(CATALOG_KEYS.CATALOGO);
    return {
      necesita: !existeCatalogo || (await isCatalogStale()),
      version: null,
    };
  }

  const cacheada = await getCatalogo<number>(CATALOG_KEYS.VERSION);
  const existeCatalogo = await hasCatalogo(CATALOG_KEYS.CATALOGO);
  return {
    necesita:
      !existeCatalogo || cacheada === null || Number(cacheada) !== version,
    version,
  };
}

export async function syncCatalogFromServer(
  versionAntes?: number | null,
): Promise<void> {
  if (syncEnCurso) return syncEnCurso;

  const version =
    versionAntes === undefined ? await fetchCatalogVersion() : versionAntes;

  syncEnCurso = (async () => {
    let atributosOk = false;
    let catalogoOk = false;

    try {
      const incremental = await intentarSincronizacionIncremental();
      if (incremental) {
        atributosOk = true;
        catalogoOk = true;
      } else {
        const { atributos, catalogo } = await descargarCatalogoCompleto();
        await saveCatalogo(CATALOG_KEYS.ATRIBUTOS, atributos);
        atributosOk = true;
        await saveCatalogo(CATALOG_KEYS.CATALOGO, catalogo);
        // No sellamos la versión si el catálogo llegó sin precios.
        catalogoOk = !catalogoPreciosSospechosos(catalogo);
      }
    } catch {
      // silencioso si falla la red
    }

    try {
      const { data: marcas } = await supabase
        .from("marcas")
        .select("id, nombre, codigo");
      if (marcas) await saveCatalogo(CATALOG_KEYS.MARCAS, marcas);
    } catch {
      // silencioso
    }

    try {
      const { data: sucursales } = await supabase
        .from("sucursales")
        .select("id, nombre, codigo");
      if (sucursales) await saveCatalogo(CATALOG_KEYS.SUCURSALES, sucursales);
    } catch {
      // silencioso
    }

    try {
      const { data: entidades } = await supabase
        .from("entidades_emisoras")
        .select("*")
        .eq("activo", true)
        .order("orden", { ascending: true });
      if (entidades) await saveCatalogo(CATALOG_KEYS.ENTIDADES, entidades);
    } catch {
      // silencioso
    }

    await sincronizarClientesCache().catch(() => {});
    if (atributosOk && catalogoOk) {
      await guardarVersionCatalogo(version);
    }
  })();

  try {
    await syncEnCurso;
  } finally {
    syncEnCurso = null;
  }
}

export async function getCatalogFromCache() {
  const [atributos, marcas, sucursales, entidades, catalogo] =
    await Promise.all([
      getCatalogo(CATALOG_KEYS.ATRIBUTOS),
      getCatalogo(CATALOG_KEYS.MARCAS),
      getCatalogo(CATALOG_KEYS.SUCURSALES),
      getCatalogo(CATALOG_KEYS.ENTIDADES),
      getCatalogo(CATALOG_KEYS.CATALOGO),
    ]);

  return { atributos, marcas, sucursales, entidades, catalogo };
}

export async function isCatalogStale(): Promise<boolean> {
  const stale = await catalogoStaleMs(CATALOG_KEYS.CATALOGO);
  if (stale === null) {
    const fallback = await catalogoStaleMs(CATALOG_KEYS.ATRIBUTOS);
    return fallback === null || fallback > STALE_THRESHOLD_MS;
  }
  return stale > STALE_THRESHOLD_MS;
}

export async function loadCatalog(isOnline: boolean) {
  if (isOnline) {
    const { necesita, version } = await necesitaSincronizarCatalogo();
    if (necesita) {
      await syncCatalogFromServer(version);
    }
  }

  const cache = await getCatalogFromCache();

  // Auto-recuperación: si la caché tiene productos con atributos de precio
  // pero ningún precio, se descarta la versión local y se fuerza una nueva
  // descarga (con un pequeño throttle para no repetir en bucle).
  if (isOnline && catalogoPreciosSospechosos(cache.catalogo as Catalogo | null)) {
    const ahora = Date.now();
    if (ahora - ultimoIntentoPreciosVacios > REINTENTO_PRECIOS_VACIOS_MS) {
      ultimoIntentoPreciosVacios = ahora;
      await syncCatalogFromServer(await fetchCatalogVersion());
      return getCatalogFromCache();
    }
  }

  return cache;
}

export async function refreshCatalog(
  opciones: { force?: boolean } = {},
): Promise<RefreshCatalogResult> {
  const force = opciones.force ?? true;

  if (refreshEnCurso) return refreshEnCurso;

  refreshEnCurso = (async () => {
    let versionAntes: number | null;
    let intentarIncremental = false;

    if (!force) {
      const { necesita, version } = await necesitaSincronizarCatalogo();
      versionAntes = version;

      if (!necesita) {
        const [atributos, catalogo] = await Promise.all([
          getCatalogo(CATALOG_KEYS.ATRIBUTOS),
          getCatalogo(CATALOG_KEYS.CATALOGO),
        ]);
        const catalogoCache = (catalogo ?? {
          categorias: [],
          productos: [],
          descuentos: [],
        }) as Catalogo;
        if (!catalogoPreciosSospechosos(catalogoCache)) {
          return {
            atributos: (atributos ?? []) as RefreshCatalogResult["atributos"],
            catalogo: catalogoCache,
          };
        }
      }
      intentarIncremental = true;
    } else {
      versionAntes = await fetchCatalogVersion();
    }

    if (intentarIncremental) {
      const incremental = await intentarSincronizacionIncremental();
      if (incremental) {
        await sincronizarClientesCache().catch(() => {});
        await guardarVersionCatalogo(versionAntes);
        return incremental;
      }
    }

    const { atributos, catalogo } = await descargarCatalogoCompleto();
    await saveCatalogo(CATALOG_KEYS.ATRIBUTOS, atributos);
    await saveCatalogo(CATALOG_KEYS.CATALOGO, catalogo);
    await sincronizarClientesCache().catch(() => {});
    if (!catalogoPreciosSospechosos(catalogo)) {
      await guardarVersionCatalogo(versionAntes);
    }
    return { atributos, catalogo };
  })();

  try {
    return await refreshEnCurso;
  } finally {
    refreshEnCurso = null;
  }
}
