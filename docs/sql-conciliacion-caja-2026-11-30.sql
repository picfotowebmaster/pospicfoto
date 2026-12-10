-- ============================================================
-- FASE 1 · Conciliación de caja
-- Proyecto: POS PIC FOTO · 2026-11-30
--
-- Aplicar en el SQL Editor de Supabase.
-- Incluye el puente de efectivo (canceladas / sin método) y el
-- backfill puntual del reembolso de PIC-CUB-00315.
-- ============================================================

-- >>> 098_conciliacion_caja.sql <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<

-- =============================================
-- MIGRACIÓN 098: puente de conciliación y auditoría de caja
--
-- Extiende las funciones de caja con:
--   efectivo_cancelados       parte de "Efectivo cobrado" que viene de
--                             ventas canceladas (explica el +$227.50).
--   reembolsos_sin_metodo     reembolsos realizados con método NULL.
--                             Son informativos: NO se restan del neto.
--   abierta_por_nombre, cerrada_por_nombre, abierta_en, cerrada_en
--                             auditoría de la sesión de caja.
--
-- Se hace DROP + CREATE porque cambia la lista de columnas de salida.
-- =============================================

DROP FUNCTION IF EXISTS public.resumen_efectivo_periodo(DATE, DATE, UUID);

CREATE FUNCTION public.resumen_efectivo_periodo(
  p_desde DATE,
  p_hasta DATE,
  p_sucursal_id UUID DEFAULT NULL
)
RETURNS TABLE (
  sucursal_id UUID,
  efectivo_cobrado NUMERIC,
  efectivo_cancelados NUMERIC,
  ingresos NUMERIC,
  gastos NUMERIC,
  retiros NUMERIC,
  reembolsos_efectivo NUMERIC,
  reembolsos_sin_metodo NUMERIC,
  neto NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rol TEXT := public.rol_actual();
BEGIN
  IF v_rol IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF v_rol NOT IN ('admin', 'superadmin', 'contador', 'mostrador') THEN
    RAISE EXCEPTION 'No autorizado para ver el efectivo';
  END IF;

  RETURN QUERY
  WITH alcance AS (
    SELECT s.id
    FROM public.sucursales s
    WHERE
      (
        v_rol IN ('admin', 'superadmin', 'contador')
        AND (p_sucursal_id IS NULL OR s.id = p_sucursal_id)
      )
      OR (
        v_rol = 'mostrador'
        AND s.id = public.sucursal_actual()
      )
  ),
  cobrado AS (
    SELECT
      p.sucursal_id,
      SUM(pp.monto) AS total,
      SUM(pp.monto) FILTER (WHERE p.estado = 'cancelado') AS cancelados
    FROM public.pagos_pedido pp
    JOIN public.pedidos p ON p.id = pp.pedido_id
    WHERE pp.metodo_pago = 'Efectivo'
      AND (pp.cobrado_en AT TIME ZONE 'America/Mexico_City')::date
            BETWEEN p_desde AND p_hasta
    GROUP BY p.sucursal_id
  ),
  movimientos AS (
    SELECT
      gc.sucursal_id,
      SUM(gc.monto) FILTER (WHERE gc.tipo = 'ingreso') AS ingresos,
      SUM(gc.monto) FILTER (WHERE gc.tipo = 'gasto') AS gastos,
      SUM(gc.monto) FILTER (WHERE gc.tipo = 'retiro') AS retiros
    FROM public.gastos_caja gc
    WHERE NOT gc.anulado
      AND gc.fecha BETWEEN p_desde AND p_hasta
    GROUP BY gc.sucursal_id
  ),
  reembolsos AS (
    SELECT
      p.sucursal_id,
      SUM(p.reembolso_monto) FILTER (
        WHERE p.reembolso_metodo = 'Efectivo'
      ) AS efectivo,
      SUM(p.reembolso_monto) FILTER (
        WHERE p.reembolso_metodo IS NULL
      ) AS sin_metodo
    FROM public.pedidos p
    WHERE p.reembolso_estado = 'realizado'
      AND (p.reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date
            BETWEEN p_desde AND p_hasta
    GROUP BY p.sucursal_id
  )
  SELECT
    a.id,
    COALESCE(c.total, 0),
    COALESCE(c.cancelados, 0),
    COALESCE(m.ingresos, 0),
    COALESCE(m.gastos, 0),
    COALESCE(m.retiros, 0),
    COALESCE(r.efectivo, 0),
    COALESCE(r.sin_metodo, 0),
    COALESCE(c.total, 0)
      + COALESCE(m.ingresos, 0)
      - COALESCE(m.gastos, 0)
      - COALESCE(m.retiros, 0)
      - COALESCE(r.efectivo, 0)
  FROM alcance a
  LEFT JOIN cobrado c ON c.sucursal_id = a.id
  LEFT JOIN movimientos m ON m.sucursal_id = a.id
  LEFT JOIN reembolsos r ON r.sucursal_id = a.id
  ORDER BY a.id;
END;
$$;

DROP FUNCTION IF EXISTS public.corte_caja(UUID, DATE);

CREATE FUNCTION public.corte_caja(
  p_sucursal_id UUID,
  p_fecha DATE
)
RETURNS TABLE (
  sucursal_id UUID,
  fecha DATE,
  fondo_inicial NUMERIC,
  efectivo_cobrado NUMERIC,
  efectivo_cancelados NUMERIC,
  ingresos NUMERIC,
  gastos NUMERIC,
  retiros NUMERIC,
  reembolsos_efectivo NUMERIC,
  reembolsos_sin_metodo NUMERIC,
  efectivo_esperado NUMERIC,
  efectivo_contado NUMERIC,
  diferencia NUMERIC,
  estado TEXT,
  abierta_por_nombre TEXT,
  cerrada_por_nombre TEXT,
  abierta_en TIMESTAMPTZ,
  cerrada_en TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rol TEXT := public.rol_actual();
  v_sucursal UUID := p_sucursal_id;
  v_fondo NUMERIC := 0;
  v_contado NUMERIC := NULL;
  v_estado TEXT := 'sin_abrir';
  v_cobrado NUMERIC := 0;
  v_cancelados NUMERIC := 0;
  v_ingresos NUMERIC := 0;
  v_gastos NUMERIC := 0;
  v_retiros NUMERIC := 0;
  v_reembolsos NUMERIC := 0;
  v_reembolsos_sin NUMERIC := 0;
  v_esperado NUMERIC := 0;
  v_abierta_por_nombre TEXT := NULL;
  v_cerrada_por_nombre TEXT := NULL;
  v_abierta_en TIMESTAMPTZ := NULL;
  v_cerrada_en TIMESTAMPTZ := NULL;
BEGIN
  IF v_rol IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF v_rol NOT IN ('admin', 'superadmin', 'contador', 'mostrador') THEN
    RAISE EXCEPTION 'No autorizado para ver el corte de caja';
  END IF;

  IF v_rol = 'mostrador' THEN
    v_sucursal := public.sucursal_actual();
  END IF;

  IF v_sucursal IS NULL THEN
    RAISE EXCEPTION 'Sucursal requerida';
  END IF;

  SELECT
    COALESCE(SUM(pp.monto), 0),
    COALESCE(SUM(pp.monto) FILTER (WHERE p.estado = 'cancelado'), 0)
  INTO v_cobrado, v_cancelados
  FROM public.pagos_pedido pp
  JOIN public.pedidos p ON p.id = pp.pedido_id
  WHERE pp.metodo_pago = 'Efectivo'
    AND p.sucursal_id = v_sucursal
    AND (pp.cobrado_en AT TIME ZONE 'America/Mexico_City')::date = p_fecha;

  SELECT
    COALESCE(SUM(gc.monto) FILTER (WHERE gc.tipo = 'ingreso'), 0),
    COALESCE(SUM(gc.monto) FILTER (WHERE gc.tipo = 'gasto'), 0),
    COALESCE(SUM(gc.monto) FILTER (WHERE gc.tipo = 'retiro'), 0)
  INTO v_ingresos, v_gastos, v_retiros
  FROM public.gastos_caja gc
  WHERE gc.sucursal_id = v_sucursal
    AND gc.fecha = p_fecha
    AND NOT gc.anulado;

  SELECT
    COALESCE(SUM(p.reembolso_monto) FILTER (
      WHERE p.reembolso_metodo = 'Efectivo'
    ), 0),
    COALESCE(SUM(p.reembolso_monto) FILTER (
      WHERE p.reembolso_metodo IS NULL
    ), 0)
  INTO v_reembolsos, v_reembolsos_sin
  FROM public.pedidos p
  WHERE p.sucursal_id = v_sucursal
    AND p.reembolso_estado = 'realizado'
    AND (p.reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date = p_fecha;

  SELECT
    cs.fondo_inicial,
    cs.efectivo_contado,
    cs.estado,
    cs.abierta_en,
    cs.cerrada_en,
    pa.nombre,
    pc.nombre
  INTO
    v_fondo,
    v_contado,
    v_estado,
    v_abierta_en,
    v_cerrada_en,
    v_abierta_por_nombre,
    v_cerrada_por_nombre
  FROM public.caja_sesiones cs
  LEFT JOIN public.profiles pa ON pa.id = cs.abierta_por
  LEFT JOIN public.profiles pc ON pc.id = cs.cerrada_por
  WHERE cs.sucursal_id = v_sucursal
    AND cs.fecha = p_fecha;

  IF NOT FOUND THEN
    v_fondo := 0;
    v_contado := NULL;
    v_estado := 'sin_abrir';
    v_abierta_por_nombre := NULL;
    v_cerrada_por_nombre := NULL;
    v_abierta_en := NULL;
    v_cerrada_en := NULL;
  END IF;

  v_esperado :=
    v_fondo + v_cobrado + v_ingresos - v_gastos - v_retiros - v_reembolsos;

  RETURN QUERY SELECT
    v_sucursal,
    p_fecha,
    v_fondo,
    v_cobrado,
    v_cancelados,
    v_ingresos,
    v_gastos,
    v_retiros,
    v_reembolsos,
    v_reembolsos_sin,
    v_esperado,
    v_contado,
    CASE WHEN v_contado IS NULL THEN NULL ELSE v_contado - v_esperado END,
    v_estado,
    v_abierta_por_nombre,
    v_cerrada_por_nombre,
    v_abierta_en,
    v_cerrada_en;
END;
$$;

REVOKE ALL ON FUNCTION public.resumen_efectivo_periodo(DATE, DATE, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.corte_caja(UUID, DATE) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.resumen_efectivo_periodo(DATE, DATE, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.corte_caja(UUID, DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';


-- >>> 099_backfill_reembolso_metodo.sql <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<

-- =============================================
-- MIGRACIÓN 099: backfill puntual del método de reembolso
--
-- Solo completa el caso inequívoco:
--   PIC-CUB-00315, reembolso realizado sin método, cuyo pago original
--   fue con Tarjeta. No se inventan métodos para otros casos.
-- Los reembolsos históricos que sigan en NULL se muestran como
-- "Sin método" y NO se restan del efectivo.
-- =============================================

UPDATE public.pedidos p
SET reembolso_metodo = 'Tarjeta'
WHERE p.numero_pedido = 'PIC-CUB-00315'
  AND p.reembolso_estado = 'realizado'
  AND p.reembolso_metodo IS NULL
  AND EXISTS (
    SELECT 1
    FROM public.pagos_pedido pp
    WHERE pp.pedido_id = p.id
      AND pp.metodo_pago = 'Tarjeta'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.pagos_pedido pp
    WHERE pp.pedido_id = p.id
      AND pp.metodo_pago = 'Efectivo'
  );

NOTIFY pgrst, 'reload schema';


