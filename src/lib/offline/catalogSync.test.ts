import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  syncCatalogFromServer,
  getCatalogFromCache,
  isCatalogStale,
  loadCatalog,
  refreshCatalog,
  fusionarDeltaCatalogo,
} from "./catalogSync";
import { supabase } from "@/lib/supabase/client";
import { fetchCatalogoConAtributos } from "@/lib/services/catalogo";

vi.mock("@/lib/services/catalogo", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/services/catalogo")>();
  return {
    ...actual,
    fetchCatalogoConAtributos: vi.fn().mockResolvedValue({
      catalogo: {
        categorias: [],
        productos: [],
        descuentos: [],
      },
      atributos: [{ id: "a1", nombre: "Material", valores: [] }],
    }),
  };
});

vi.mock("./db", () => ({
  saveCatalogo: vi.fn(),
  getCatalogo: vi.fn(),
  hasCatalogo: vi.fn(),
  catalogoStaleMs: vi.fn(),
}));

import {
  saveCatalogo,
  getCatalogo,
  hasCatalogo,
  catalogoStaleMs,
} from "./db";

function mockCache(version: number | null) {
  vi.mocked(hasCatalogo).mockResolvedValue(true);
  vi.mocked(getCatalogo).mockImplementation(((key: string) => {
    if (key === "catalogoVersion:v2") return Promise.resolve(version);
    if (key === "atributos") return Promise.resolve([{ id: "a1" }]);
    if (key === "marcas") return Promise.resolve([{ id: "m1" }]);
    if (key === "sucursales") return Promise.resolve([{ id: "s1" }]);
    return Promise.resolve(null);
  }) as never);
}

const catalogoSinPrecios = {
  categorias: [],
  productos: [
    {
      id: "p1",
      categoria_id: "c1",
      nombre: "Impresión Fotográfica Digital",
      activo: true,
      orden: 0,
      ruta: "R1",
      categoria_nombre: "Impresiones",
      atributos: [
        {
          id: "a1",
          nombre: "Impresión Tamaño",
          activo: true,
          afecta_precio: true,
          valores: [],
        },
      ],
      precios: [],
    },
  ],
  descuentos: [],
};

function mockFromOk() {
  vi.mocked(supabase.from).mockReturnValue({
    select: vi.fn().mockResolvedValue({ data: [], error: null }),
  } as ReturnType<typeof supabase.from>);
}

describe("syncCatalogFromServer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(supabase.rpc).mockResolvedValue({ data: 1, error: null } as never);
    mockCache(null);
  });

  it("sincroniza atributos, marcas, sucursales y guarda la versión", async () => {
    mockFromOk();

    await syncCatalogFromServer();

    expect(saveCatalogo).toHaveBeenCalledWith("atributos", expect.any(Array));
    expect(saveCatalogo).toHaveBeenCalledWith("marcas", expect.any(Array));
    expect(saveCatalogo).toHaveBeenCalledWith("sucursales", expect.any(Array));
    expect(saveCatalogo).toHaveBeenCalledWith("catalogoVersion:v2", 1);
  });

  it("no lanza error si marcas falla", async () => {
    let callCount = 0;
    vi.mocked(supabase.from).mockImplementation(() => {
      callCount++;
      if (callCount === 2) {
        return {
          select: vi.fn().mockResolvedValue({ data: null, error: new Error("fail") }),
        } as ReturnType<typeof supabase.from>;
      }
      return {
        select: vi.fn().mockResolvedValue({ data: [{ id: "s1", nombre: "Palma", codigo: "PAL" }], error: null }),
      } as ReturnType<typeof supabase.from>;
    });

    await expect(syncCatalogFromServer()).resolves.toBeUndefined();
  });

  it("no guarda la versión si el catálogo no se pudo descargar", async () => {
    mockFromOk();
    vi.mocked(fetchCatalogoConAtributos).mockRejectedValueOnce(new Error("sin red"));

    await syncCatalogFromServer();

    expect(saveCatalogo).not.toHaveBeenCalledWith("catalogoVersion:v2", expect.anything());
  });

  it("no guarda la versión si falla la RPC de versión", async () => {
    mockFromOk();
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: new Error("rpc") } as never);

    await syncCatalogFromServer();

    expect(saveCatalogo).not.toHaveBeenCalledWith("catalogoVersion:v2", expect.anything());
  });

  it("no sella la versión si el catálogo llega sin precios", async () => {
    mockFromOk();
    vi.mocked(fetchCatalogoConAtributos).mockResolvedValueOnce({
      catalogo: catalogoSinPrecios,
      atributos: [{ id: "a1", nombre: "Material", valores: [] }],
    } as never);

    await syncCatalogFromServer();

    expect(saveCatalogo).toHaveBeenCalledWith(
      "catalogoProductos:v4",
      expect.anything(),
    );
    expect(saveCatalogo).not.toHaveBeenCalledWith(
      "catalogoVersion:v2",
      expect.anything(),
    );
  });
});

describe("getCatalogFromCache", () => {
  it("retorna datos cacheados", async () => {
    vi.mocked(getCatalogo)
      .mockResolvedValueOnce([{ id: "a1", nombre: "Material" }])
      .mockResolvedValueOnce([{ id: "m1", nombre: "Picfoto" }])
      .mockResolvedValueOnce([{ id: "s1", nombre: "Palma" }]);

    const result = await getCatalogFromCache();
    expect(result.atributos).toEqual([{ id: "a1", nombre: "Material" }]);
    expect(result.marcas).toEqual([{ id: "m1", nombre: "Picfoto" }]);
    expect(result.sucursales).toEqual([{ id: "s1", nombre: "Palma" }]);
  });
});

describe("isCatalogStale", () => {
  it("retorna true si no hay cache", async () => {
    vi.mocked(catalogoStaleMs).mockResolvedValue(null);
    expect(await isCatalogStale()).toBe(true);
  });

  it("retorna true si tiene mas de 15 minutos", async () => {
    vi.mocked(catalogoStaleMs).mockResolvedValue(16 * 60 * 1000);
    expect(await isCatalogStale()).toBe(true);
  });

  it("retorna false si es reciente", async () => {
    vi.mocked(catalogoStaleMs).mockResolvedValue(2 * 60 * 1000);
    expect(await isCatalogStale()).toBe(false);
  });
});

describe("loadCatalog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(supabase.rpc).mockResolvedValue({ data: 1, error: null } as never);
    mockFromOk();
  });

  it("sincroniza si la versión cambió", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: 2, error: null } as never);
    mockCache(1);

    const result = await loadCatalog(true);

    expect(saveCatalogo).toHaveBeenCalledWith("marcas", []);
    expect(saveCatalogo).toHaveBeenCalledWith("catalogoVersion:v2", 2);
    expect(result.marcas).toBeDefined();
  });

  it("no sincroniza si la versión es igual", async () => {
    mockCache(1);

    const result = await loadCatalog(true);

    expect(saveCatalogo).not.toHaveBeenCalled();
    expect(result.marcas).toBeDefined();
  });

  it("usa TTL si la RPC de versión falla y está stale", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: new Error("rpc") } as never);
    vi.mocked(catalogoStaleMs).mockResolvedValue(16 * 60 * 1000);
    mockCache(null);

    await loadCatalog(true);

    expect(saveCatalogo).toHaveBeenCalledWith("marcas", []);
  });

  it("no sincroniza si la RPC de versión falla y está fresco", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: new Error("rpc") } as never);
    vi.mocked(catalogoStaleMs).mockResolvedValue(1 * 60 * 1000);
    mockCache(null);

    await loadCatalog(true);

    expect(saveCatalogo).not.toHaveBeenCalled();
  });

  it("usa solo cache si esta offline", async () => {
    mockCache(null);

    const result = await loadCatalog(false);

    expect(saveCatalogo).not.toHaveBeenCalled();
    expect(result.marcas).toBeDefined();
  });

  it("fuerza resync si el cache no tiene precios aunque la versión coincida", async () => {
    vi.mocked(hasCatalogo).mockResolvedValue(true);
    vi.mocked(getCatalogo).mockImplementation(((key: string) => {
      if (key === "catalogoVersion:v2") return Promise.resolve(1);
      if (key === "catalogoProductos:v4") return Promise.resolve(catalogoSinPrecios);
      if (key === "atributos") return Promise.resolve([{ id: "a1" }]);
      if (key === "marcas") return Promise.resolve([{ id: "m1" }]);
      if (key === "sucursales") return Promise.resolve([{ id: "s1" }]);
      return Promise.resolve(null);
    }) as never);

    await loadCatalog(true);

    expect(fetchCatalogoConAtributos).toHaveBeenCalled();
    expect(saveCatalogo).toHaveBeenCalledWith("catalogoVersion:v2", 1);
  });
});

describe("catálogo incremental", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCache(null);
    mockFromOk();
  });

  it("aplica un delta sin descargar el catálogo completo", async () => {
    const rawVacio = {
      categorias: [],
      productos: [],
      producto_atributos: [],
      atributos: [],
      atributo_valores: [],
      producto_precios: [],
      producto_atributo_valores: [],
      descuentos: [],
    };

    vi.mocked(getCatalogo).mockImplementation(((key: string) => {
      if (key === "catalogoRaw:v1") return Promise.resolve(rawVacio);
      if (key === "catalogoWatermark:v1") {
        return Promise.resolve("2026-01-01T00:00:00Z");
      }
      return Promise.resolve(null);
    }) as never);

    vi.mocked(supabase.rpc).mockImplementation(((fn: string) => {
      if (fn === "catalogo_version_actual") {
        return Promise.resolve({ data: 2, error: null });
      }
      if (fn === "catalogo_delta") {
        return Promise.resolve({
          data: {
            watermark: "2026-01-02T00:00:00Z",
            cambios: {
              categorias: [
                { id: "c1", nombre: "Nueva", orden: 0, activo: true },
              ],
            },
            eliminados: {},
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    }) as never);

    await syncCatalogFromServer(2);

    expect(fetchCatalogoConAtributos).not.toHaveBeenCalled();
    expect(saveCatalogo).toHaveBeenCalledWith(
      "catalogoRaw:v1",
      expect.objectContaining({
        categorias: [expect.objectContaining({ id: "c1" })],
      }),
    );
    expect(saveCatalogo).toHaveBeenCalledWith(
      "catalogoProductos:v4",
      expect.objectContaining({
        categorias: [expect.objectContaining({ id: "c1" })],
      }),
    );
    expect(saveCatalogo).toHaveBeenCalledWith(
      "catalogoWatermark:v1",
      "2026-01-02T00:00:00Z",
    );
    expect(saveCatalogo).toHaveBeenCalledWith("catalogoVersion:v2", 2);
  });

  it("elimina tombstones y filas hijas huérfanas", () => {
    const raw = {
      categorias: [],
      productos: [
        { id: "p1", categoria_id: "c1", nombre: "Prod", ruta: "R1", orden: 0, activo: true },
      ],
      producto_atributos: [
        { id: "pa1", producto_id: "p1", atributo_id: "a1", orden: 0, requerido: false, afecta_precio: false },
      ],
      atributos: [{ id: "a1", nombre: "Attr", activo: true }],
      atributo_valores: [{ id: "v1", atributo_id: "a1", valor: "X" }],
      producto_precios: [
        { id: "pr1", producto_id: "p1", valores_ids: [], precio: 10, activo: true },
      ],
      producto_atributo_valores: [
        { id: "pv1", producto_atributo_id: "pa1", valor_id: "v1", orden: 0 },
      ],
      descuentos: [],
    };

    const merged = fusionarDeltaCatalogo(raw as never, {
      eliminados: { productos: ["p1"] },
    });

    expect(merged.productos).toEqual([]);
    expect(merged.producto_atributos).toEqual([]);
    expect(merged.producto_precios).toEqual([]);
    expect(merged.producto_atributo_valores).toEqual([]);
  });
});

describe("refreshCatalog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(supabase.rpc).mockResolvedValue({ data: 5, error: null } as never);
    mockCache(null);
  });

  it("refresca, guarda atributos, catálogo y versión", async () => {
    const resultado = await refreshCatalog();

    expect(resultado.atributos).toEqual([
      { id: "a1", nombre: "Material", valores: [] },
    ]);
    expect(resultado.catalogo).toEqual({
      categorias: [],
      productos: [],
      descuentos: [],
    });
    expect(saveCatalogo).toHaveBeenCalledWith("atributos", resultado.atributos);
    expect(saveCatalogo).toHaveBeenCalledWith(
      "catalogoProductos:v4",
      resultado.catalogo,
    );
    expect(saveCatalogo).toHaveBeenCalledWith("catalogoVersion:v2", 5);
  });

  it("con force:false y versión igual no descarga nada", async () => {
    mockCache(5);

    const resultado = await refreshCatalog({ force: false });

    expect(resultado.catalogo).toEqual({
      categorias: [],
      productos: [],
      descuentos: [],
    });
    expect(fetchCatalogoConAtributos).not.toHaveBeenCalled();
  });
});
