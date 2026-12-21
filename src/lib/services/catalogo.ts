import { supabase } from "../supabase/client";
import type {
  Atributo,
  AtributoValor,
  Categoria,
  Descuento,
  Producto,
  ProductoAtributo,
  ProductoAtributoValor,
  ProductoConAtributos,
  ProductoPrecio,
} from "../supabase/types";
import { esTablaPreciosFaltante } from "../utils/precios";
import { esTablaDescuentosFaltante } from "../utils/descuentos";
import { fetchAllPages } from "../utils/paginado";

export interface Catalogo {
  categorias: Categoria[];
  productos: ProductoConAtributos[];
  descuentos: Descuento[];
}

export interface CatalogoConAtributos {
  catalogo: Catalogo;
  atributos: (Atributo & { valores: AtributoValor[] })[];
  raw?: CatalogoRaw;
}

/**
 * Snapshot "crudo" del catálogo, tal como está en las tablas. Se usa para
 * aplicar deltas incrementales y reconstruir el catálogo sin volver a
 * descargarlo completo.
 */
export interface CatalogoRaw {
  categorias: Categoria[];
  productos: Producto[];
  producto_atributos: ProductoAtributo[];
  atributos: Atributo[];
  atributo_valores: AtributoValor[];
  producto_precios: ProductoPrecio[];
  producto_atributo_valores: ProductoAtributoValor[];
  descuentos: Descuento[];
}

interface ProductoAtributoValorRow {
  id?: string;
  producto_atributo_id: string;
  valor_id: string;
  orden: number;
  atributo_valores?: AtributoValor | null;
}

export async function fetchCatalogo(): Promise<Catalogo> {
  const { catalogo } = await fetchCatalogoConAtributos();
  return catalogo;
}

export async function fetchCatalogoConAtributos(): Promise<CatalogoConAtributos> {
  const raw = await fetchCatalogoRaw();
  return { ...construirCatalogo(raw), raw };
}

export async function fetchCatalogoRaw(): Promise<CatalogoRaw> {
  const [catsRes, prodsRes, mapRes, attrsRes, precios, pavRows, descuentosRes] =
    await Promise.all([
      supabase.from("categorias").select("*").order("orden").order("nombre"),
      supabase.from("productos").select("*").order("orden").order("nombre"),
      supabase.from("producto_atributos").select("*").order("orden"),
      supabase
        .from("atributos")
        .select("*, atributo_valores(*)")
        .order("nombre"),
      fetchAllPages<ProductoPrecio>((from, to) =>
        supabase
          .from("producto_precios")
          .select("*")
          .order("id")
          .range(from, to),
      ).catch((error) => {
        if (esTablaPreciosFaltante(error)) return [];
        throw error;
      }),
      fetchAllPages<ProductoAtributoValorRow>((from, to) =>
        supabase
          .from("producto_atributo_valores")
          .select("id, producto_atributo_id, valor_id, orden")
          .order("producto_atributo_id")
          .order("orden")
          .order("valor_id")
          .range(from, to),
      ).catch(() => []),
      supabase
        .from("descuentos")
        .select("*")
        .order("created_at", { ascending: false }),
    ]);

  if (catsRes.error) throw catsRes.error;
  if (prodsRes.error) throw prodsRes.error;
  if (mapRes.error) throw mapRes.error;
  if (attrsRes.error) throw attrsRes.error;
  if (
    descuentosRes.error &&
    !esTablaDescuentosFaltante(descuentosRes.error)
  ) {
    throw descuentosRes.error;
  }

  const attrsRaw = (attrsRes.data ?? []) as (Atributo & {
    atributo_valores: AtributoValor[] | null;
  })[];

  const atributos: Atributo[] = attrsRaw.map((a) => ({
    id: a.id,
    nombre: a.nombre,
    activo: a.activo,
  }));

  const atributo_valores: AtributoValor[] = [];
  for (const a of attrsRaw) {
    for (const v of a.atributo_valores ?? []) {
      atributo_valores.push({
        id: v.id,
        atributo_id: v.atributo_id,
        valor: v.valor,
      });
    }
  }

  const producto_atributo_valores: ProductoAtributoValor[] = pavRows.map(
    (row) => ({
      id:
        row.id ??
        `${row.producto_atributo_id}:${row.valor_id}`,
      producto_atributo_id: row.producto_atributo_id,
      valor_id: row.valor_id,
      orden: row.orden,
    }),
  );

  return {
    categorias: (catsRes.data ?? []) as Categoria[],
    productos: (prodsRes.data ?? []) as Producto[],
    producto_atributos: (mapRes.data ?? []) as ProductoAtributo[],
    atributos,
    atributo_valores,
    producto_precios: precios,
    producto_atributo_valores,
    descuentos: (descuentosRes.data ?? []) as Descuento[],
  };
}

export function construirCatalogo(raw: CatalogoRaw): {
  catalogo: Catalogo;
  atributos: (Atributo & { valores: AtributoValor[] })[];
} {
  const categorias = raw.categorias
    .filter((c) => Boolean(c.activo))
    .sort(
      (a, b) =>
        (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre),
    );

  const productos = raw.productos
    .filter((p) => Boolean(p.activo))
    .sort(
      (a, b) =>
        (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre),
    );

  const descuentos = raw.descuentos.filter((d) => Boolean(d.activo));

  const valoresPorAtributo = new Map<string, AtributoValor[]>();
  for (const valor of raw.atributo_valores) {
    const lista = valoresPorAtributo.get(valor.atributo_id) ?? [];
    lista.push(valor);
    valoresPorAtributo.set(valor.atributo_id, lista);
  }

  const attrsById = new Map<string, Atributo & { valores: AtributoValor[] }>();
  for (const a of raw.atributos
    .filter((attr) => Boolean(attr.activo))
    .sort((x, y) => x.nombre.localeCompare(y.nombre))) {
    attrsById.set(a.id, {
      id: a.id,
      nombre: a.nombre,
      activo: a.activo,
      valores: [...(valoresPorAtributo.get(a.id) ?? [])].sort((x, y) =>
        x.valor.localeCompare(y.valor),
      ),
    });
  }

  const valorPorId = new Map(
    raw.atributo_valores.map((valor) => [valor.id, valor]),
  );
  const valoresPorProductoAtributo = new Map<string, AtributoValor[]>();
  const pavOrdenados = [...raw.producto_atributo_valores].sort(
    (a, b) =>
      a.producto_atributo_id.localeCompare(b.producto_atributo_id) ||
      (a.orden ?? 0) - (b.orden ?? 0) ||
      a.valor_id.localeCompare(b.valor_id),
  );
  for (const row of pavOrdenados) {
    const av = valorPorId.get(row.valor_id);
    if (!av) continue;
    const lista = valoresPorProductoAtributo.get(row.producto_atributo_id) ?? [];
    lista.push({ id: av.id, atributo_id: av.atributo_id, valor: av.valor });
    valoresPorProductoAtributo.set(row.producto_atributo_id, lista);
  }

  const mappingPorProducto = new Map<string, ProductoAtributo[]>();
  for (const m of raw.producto_atributos) {
    const lista = mappingPorProducto.get(m.producto_id) ?? [];
    lista.push(m);
    mappingPorProducto.set(m.producto_id, lista);
  }

  const preciosPorProducto = new Map<string, ProductoPrecio[]>();
  for (const precio of raw.producto_precios) {
    if (!precio.activo) continue;
    const lista = preciosPorProducto.get(precio.producto_id) ?? [];
    lista.push(precio);
    preciosPorProducto.set(precio.producto_id, lista);
  }

  const catById = new Map(categorias.map((c) => [c.id, c.nombre]));

  const productosConAtributos: ProductoConAtributos[] = productos.map((p) => ({
    ...p,
    categoria_nombre: catById.get(p.categoria_id) ?? "",
    atributos: [...(mappingPorProducto.get(p.id) ?? [])]
      .sort((x, y) => x.orden - y.orden)
      .map((m) => {
        const base = attrsById.get(m.atributo_id);
        if (!base) return null;
        const porProducto = valoresPorProductoAtributo.get(m.id);
        return {
          ...base,
          afecta_precio: Boolean(m.afecta_precio),
          valores: porProducto && porProducto.length > 0 ? porProducto : base.valores,
        };
      })
      .filter(
        (a): a is Atributo & { valores: AtributoValor[]; afecta_precio: boolean } =>
          Boolean(a),
      ),
    precios: preciosPorProducto.get(p.id) ?? [],
  }));

  return {
    catalogo: { categorias, productos: productosConAtributos, descuentos },
    atributos: [...attrsById.values()],
  };
}
