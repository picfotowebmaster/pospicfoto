-- ============================================================
-- FASE 3 · Limpieza de venta agrupada por VTA
-- Proyecto: POS PIC FOTO · 2026-11-30
--
-- Aplicar en el SQL Editor de Supabase ANTES de desplegar el
-- cliente que usa p_factura_numero como token de operación.
-- ============================================================

-- =============================================
-- MIGRACIÓN 100: limpieza de venta agrupada por token
--
-- El folio de venta (VTA-...) es el identificador único de una
-- venta con varias rutas. Se usa como token de operación para
-- limpiar subpedidos parciales si algo falla, sin heurística de
-- tiempo y sin tocar operaciones de otros dispositivos.
--
-- Se mantiene la versión anterior (p_ids UUID[]) por
-- compatibilidad; el cliente nuevo usa p_factura_numero.
-- =============================================

CREATE OR REPLACE FUNCTION public.descartar_pedidos_parciales(
  p_factura_numero TEXT
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rol TEXT := public.rol_actual();
  v_borrados INT := 0;
BEGIN
  IF v_rol IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF v_rol NOT IN ('mostrador', 'admin', 'superadmin') THEN
    RAISE EXCEPTION 'No autorizado para descartar pedidos parciales';
  END IF;

  IF p_factura_numero IS NULL OR btrim(p_factura_numero) = '' THEN
    RETURN 0;
  END IF;

  DELETE FROM public.pedidos p
  WHERE p.factura_numero = p_factura_numero
    AND p.estado = 'pendiente'
    AND (
      v_rol IN ('admin', 'superadmin')
      OR p.cajero_id = auth.uid()
    );

  GET DIAGNOSTICS v_borrados = ROW_COUNT;
  RETURN v_borrados;
END;
$$;

REVOKE ALL ON FUNCTION public.descartar_pedidos_parciales(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.descartar_pedidos_parciales(TEXT)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
