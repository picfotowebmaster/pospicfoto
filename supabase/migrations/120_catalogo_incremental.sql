-- =============================================
-- MIGRACIÓN 120: Catálogo incremental (watermark + tombstones)
--
-- Agrega updated_at a las tablas de catálogo, registra eliminaciones
-- (tombstones) para que el cliente pueda borrar filas cacheadas y expone
-- RPCs para obtener un delta desde un watermark.
-- =============================================

-- 1. updated_at en todas las tablas de catálogo
ALTER TABLE public.categorias
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.productos
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.producto_atributos
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.producto_atributo_valores
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.atributos
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.atributo_valores
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.producto_precios
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.descuentos
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.touch_updated_at_catalogo()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = clock_timestamp();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'categorias', 'productos', 'producto_atributos',
    'producto_atributo_valores', 'atributos', 'atributo_valores',
    'producto_precios', 'descuentos'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_catalogo ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_touch_catalogo BEFORE UPDATE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_catalogo()',
      t
    );
  END LOOP;
END $$;

-- 2. Tombstones de eliminaciones
CREATE TABLE IF NOT EXISTS public.catalogo_tombstones (
  id         BIGSERIAL PRIMARY KEY,
  tabla      TEXT NOT NULL,
  row_id     UUID NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_catalogo_tombstones_tabla_fecha
  ON public.catalogo_tombstones(tabla, deleted_at);

ALTER TABLE public.catalogo_tombstones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalogo_tombstones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.catalogo_tombstones TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.catalogo_tombstones_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.registrar_tombstone_catalogo()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.id IS NOT NULL THEN
    INSERT INTO public.catalogo_tombstones(tabla, row_id)
    VALUES (TG_TABLE_NAME, OLD.id);
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_tombstone_catalogo() FROM PUBLIC;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'categorias', 'productos', 'producto_atributos',
    'producto_atributo_valores', 'atributos', 'atributo_valores',
    'producto_precios', 'descuentos'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_tombstone_catalogo ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_tombstone_catalogo AFTER DELETE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.registrar_tombstone_catalogo()',
      t
    );
  END LOOP;
END $$;

-- 3. Watermark actual del catálogo
CREATE OR REPLACE FUNCTION public.catalogo_watermark_actual()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT updated_at::text FROM public.catalogo_version WHERE id = 'global';
$$;

REVOKE ALL ON FUNCTION public.catalogo_watermark_actual() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_watermark_actual()
  TO authenticated, service_role;

-- 4. Delta del catálogo desde un watermark
CREATE OR REPLACE FUNCTION public.catalogo_delta(p_desde TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ahora TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF p_desde IS NULL THEN
    RAISE EXCEPTION 'p_desde es requerido';
  END IF;

  RETURN jsonb_build_object(
    'watermark', v_ahora::text,
    'cambios', jsonb_build_object(
      'categorias', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.categorias t WHERE t.updated_at > p_desde
      ), '[]'::jsonb),
      'productos', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.productos t WHERE t.updated_at > p_desde
      ), '[]'::jsonb),
      'producto_atributos', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.producto_atributos t WHERE t.updated_at > p_desde
      ), '[]'::jsonb),
      'producto_atributo_valores', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.producto_atributo_valores t WHERE t.updated_at > p_desde
      ), '[]'::jsonb),
      'atributos', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.atributos t WHERE t.updated_at > p_desde
      ), '[]'::jsonb),
      'atributo_valores', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.atributo_valores t WHERE t.updated_at > p_desde
      ), '[]'::jsonb),
      'producto_precios', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.producto_precios t WHERE t.updated_at > p_desde
      ), '[]'::jsonb),
      'descuentos', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
        FROM public.descuentos t WHERE t.updated_at > p_desde
      ), '[]'::jsonb)
    ),
    'eliminados', jsonb_build_object(
      'categorias', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'categorias' AND deleted_at > p_desde
      ), '[]'::jsonb),
      'productos', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'productos' AND deleted_at > p_desde
      ), '[]'::jsonb),
      'producto_atributos', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'producto_atributos' AND deleted_at > p_desde
      ), '[]'::jsonb),
      'producto_atributo_valores', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'producto_atributo_valores' AND deleted_at > p_desde
      ), '[]'::jsonb),
      'atributos', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'atributos' AND deleted_at > p_desde
      ), '[]'::jsonb),
      'atributo_valores', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'atributo_valores' AND deleted_at > p_desde
      ), '[]'::jsonb),
      'producto_precios', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'producto_precios' AND deleted_at > p_desde
      ), '[]'::jsonb),
      'descuentos', COALESCE((
        SELECT jsonb_agg(row_id)
        FROM public.catalogo_tombstones
        WHERE tabla = 'descuentos' AND deleted_at > p_desde
      ), '[]'::jsonb)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.catalogo_delta(TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_delta(TIMESTAMPTZ)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
