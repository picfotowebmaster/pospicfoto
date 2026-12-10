-- ============================================================
-- FIX · Folios de pedido atómicos
-- Proyecto: POS PIC FOTO · 2026-11-30
--
-- Aplicar en el SQL Editor de Supabase ANTES de desplegar el
-- cambio de cliente que deja de pedir el folio por RPC.
-- ============================================================

-- =============================================
-- MIGRACIÓN 097: folios de pedido atómicos
--
-- Problema: el cliente pedía el folio antes de insertar el pedido.
-- Si el insert fallaba o la venta se abandonaba, el número se perdía
-- y dejaba huecos en la numeración.
--
-- Solución:
--   1. Un trigger BEFORE INSERT asigna el folio en la misma
--      transacción que crea el pedido. Si el insert falla, el
--      incremento del contador se revierte con la transacción.
--   2. RPC para descartar subpedidos parciales si falla una venta
--      agrupada (solo pedidos propios, pendientes y recientes).
--   3. Limpieza de contadores de prueba ZZZ-ZZZ.
--
-- No se renumeran pedidos históricos.
-- =============================================

-- =============================================
-- 1. Asignación atómica del folio de pedido
-- =============================================
CREATE OR REPLACE FUNCTION public.asignar_numero_pedido()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_marca_codigo TEXT;
  v_sucursal_codigo TEXT;
  v_folio BIGINT;
BEGIN
  -- Si el pedido ya trae número (importaciones/pruebas), se respeta.
  IF NEW.numero_pedido IS NOT NULL AND btrim(NEW.numero_pedido) <> '' THEN
    RETURN NEW;
  END IF;

  IF NEW.marca_id IS NULL OR NEW.sucursal_id IS NULL THEN
    RAISE EXCEPTION 'El pedido requiere marca_id y sucursal_id para asignar folio';
  END IF;

  SELECT m.codigo INTO v_marca_codigo
  FROM public.marcas m
  WHERE m.id = NEW.marca_id;

  SELECT s.codigo INTO v_sucursal_codigo
  FROM public.sucursales s
  WHERE s.id = NEW.sucursal_id;

  IF v_marca_codigo IS NULL OR v_sucursal_codigo IS NULL THEN
    RAISE EXCEPTION 'No se encontró el código de marca o sucursal para el folio';
  END IF;

  v_folio := public._siguiente_folio(
    v_marca_codigo,
    v_sucursal_codigo,
    'pedido'
  );

  NEW.numero_pedido :=
    v_marca_codigo || '-' || v_sucursal_codigo || '-' ||
    LPAD(v_folio::TEXT, 5, '0');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.asignar_numero_pedido() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_asignar_numero_pedido ON public.pedidos;
CREATE TRIGGER trg_asignar_numero_pedido
BEFORE INSERT ON public.pedidos
FOR EACH ROW EXECUTE FUNCTION public.asignar_numero_pedido();

-- =============================================
-- 2. Descartar subpedidos parciales de una venta agrupada fallida
--    Solo permite pedidos propios (o admin), pendientes y recientes.
-- =============================================
CREATE OR REPLACE FUNCTION public.descartar_pedidos_parciales(p_ids UUID[])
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

  IF p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  DELETE FROM public.pedidos p
  WHERE p.id = ANY(p_ids)
    AND p.estado = 'pendiente'
    AND p.created_at > now() - INTERVAL '15 minutes'
    AND (
      v_rol IN ('admin', 'superadmin')
      OR p.cajero_id = auth.uid()
    );

  GET DIAGNOSTICS v_borrados = ROW_COUNT;
  RETURN v_borrados;
END;
$$;

REVOKE ALL ON FUNCTION public.descartar_pedidos_parciales(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.descartar_pedidos_parciales(UUID[])
  TO authenticated;

-- =============================================
-- 3. Limpieza de contadores de prueba ZZZ-ZZZ
-- =============================================
DELETE FROM public.folios_correlativos fc
WHERE fc.marca_codigo = 'ZZZ'
  AND fc.sucursal_codigo = 'ZZZ'
  AND NOT EXISTS (
    SELECT 1
    FROM public.pedidos p
    WHERE p.numero_pedido LIKE 'ZZZ-ZZZ-%'
       OR p.factura_numero LIKE 'VTA-ZZZ-ZZZ-%'
  );

NOTIFY pgrst, 'reload schema';
