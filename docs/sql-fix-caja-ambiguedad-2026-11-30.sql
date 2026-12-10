-- ============================================================
-- FIX · Ambigüedad en RPCs de caja
-- Error: column reference "sucursal_id" is ambiguous
-- Proyecto: POS PIC FOTO · 2026-11-30
--
-- Aplicar completo en el SQL Editor de Supabase.
-- Reemplaza las funciones de la migración 095 con columnas calificadas.
-- ============================================================

-- =============================================
-- MIGRACIÓN 096: corrige ambigüedad en los RPCs de caja
--
-- Error: "column reference sucursal_id is ambiguous".
-- Causa: las funciones RETURNS TABLE declaran columnas de salida
-- llamadas sucursal_id / fecha, y algunas consultas usaban esas
-- columnas sin calificar. Se agregan alias a todas las tablas.
--
-- Reemplaza las definiciones de la migración 095. No cambia la
-- lógica ni los permisos, solo califica columnas.
-- =============================================

-- =============================================
-- 1. Corte de un día/sucursal
-- =============================================
CREATE OR REPLACE FUNCTION public.corte_caja(
  p_sucursal_id UUID,
  p_fecha DATE
)
RETURNS TABLE (
  sucursal_id UUID,
  fecha DATE,
  fondo_inicial NUMERIC,
  efectivo_cobrado NUMERIC,
  ingresos NUMERIC,
  gastos NUMERIC,
  retiros NUMERIC,
  reembolsos_efectivo NUMERIC,
  efectivo_esperado NUMERIC,
  efectivo_contado NUMERIC,
  diferencia NUMERIC,
  estado TEXT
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
  v_ingresos NUMERIC := 0;
  v_gastos NUMERIC := 0;
  v_retiros NUMERIC := 0;
  v_reembolsos NUMERIC := 0;
  v_esperado NUMERIC := 0;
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

  SELECT COALESCE(SUM(pp.monto), 0)
  INTO v_cobrado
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

  SELECT COALESCE(SUM(p.reembolso_monto), 0)
  INTO v_reembolsos
  FROM public.pedidos p
  WHERE p.sucursal_id = v_sucursal
    AND p.reembolso_estado = 'realizado'
    AND p.reembolso_metodo = 'Efectivo'
    AND (p.reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date = p_fecha;

  SELECT cs.fondo_inicial, cs.efectivo_contado, cs.estado
  INTO v_fondo, v_contado, v_estado
  FROM public.caja_sesiones cs
  WHERE cs.sucursal_id = v_sucursal AND cs.fecha = p_fecha;

  IF NOT FOUND THEN
    v_fondo := 0;
    v_contado := NULL;
    v_estado := 'sin_abrir';
  END IF;

  v_esperado :=
    v_fondo + v_cobrado + v_ingresos - v_gastos - v_retiros - v_reembolsos;

  RETURN QUERY SELECT
    v_sucursal,
    p_fecha,
    v_fondo,
    v_cobrado,
    v_ingresos,
    v_gastos,
    v_retiros,
    v_reembolsos,
    v_esperado,
    v_contado,
    CASE WHEN v_contado IS NULL THEN NULL ELSE v_contado - v_esperado END,
    v_estado;
END;
$$;

-- =============================================
-- 2. Resumen del periodo por sucursal
-- =============================================
CREATE OR REPLACE FUNCTION public.resumen_efectivo_periodo(
  p_desde DATE,
  p_hasta DATE,
  p_sucursal_id UUID DEFAULT NULL
)
RETURNS TABLE (
  sucursal_id UUID,
  efectivo_cobrado NUMERIC,
  ingresos NUMERIC,
  gastos NUMERIC,
  retiros NUMERIC,
  reembolsos_efectivo NUMERIC,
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
    SELECT p.sucursal_id, SUM(pp.monto) AS total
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
    SELECT p.sucursal_id, SUM(p.reembolso_monto) AS total
    FROM public.pedidos p
    WHERE p.reembolso_estado = 'realizado'
      AND p.reembolso_metodo = 'Efectivo'
      AND (p.reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date
            BETWEEN p_desde AND p_hasta
    GROUP BY p.sucursal_id
  )
  SELECT
    a.id,
    COALESCE(c.total, 0),
    COALESCE(m.ingresos, 0),
    COALESCE(m.gastos, 0),
    COALESCE(m.retiros, 0),
    COALESCE(r.total, 0),
    COALESCE(c.total, 0)
      + COALESCE(m.ingresos, 0)
      - COALESCE(m.gastos, 0)
      - COALESCE(m.retiros, 0)
      - COALESCE(r.total, 0)
  FROM alcance a
  LEFT JOIN cobrado c ON c.sucursal_id = a.id
  LEFT JOIN movimientos m ON m.sucursal_id = a.id
  LEFT JOIN reembolsos r ON r.sucursal_id = a.id
  ORDER BY a.id;
END;
$$;

-- =============================================
-- 3. Abrir caja (alias por consistencia)
-- =============================================
CREATE OR REPLACE FUNCTION public.abrir_caja(
  p_sucursal_id UUID,
  p_fecha DATE,
  p_fondo NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rol TEXT := public.rol_actual();
  v_sucursal UUID := p_sucursal_id;
BEGIN
  IF v_rol IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF v_rol NOT IN ('admin', 'superadmin', 'contador', 'mostrador') THEN
    RAISE EXCEPTION 'No autorizado para abrir caja';
  END IF;

  IF v_rol = 'mostrador' THEN
    v_sucursal := public.sucursal_actual();
  END IF;

  IF v_sucursal IS NULL THEN
    RAISE EXCEPTION 'Sucursal requerida';
  END IF;

  IF p_fondo IS NULL OR p_fondo < 0 THEN
    RAISE EXCEPTION 'Fondo inicial inválido';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.caja_sesiones cs
    WHERE cs.sucursal_id = v_sucursal
      AND cs.fecha = p_fecha
  ) THEN
    RAISE EXCEPTION 'La caja de ese día ya fue abierta';
  END IF;

  INSERT INTO public.caja_sesiones (
    sucursal_id, fecha, fondo_inicial, abierta_por
  ) VALUES (
    v_sucursal, p_fecha, p_fondo, auth.uid()
  );
END;
$$;

-- =============================================
-- 4. Cerrar caja (alias por consistencia)
-- =============================================
CREATE OR REPLACE FUNCTION public.cerrar_caja(
  p_sucursal_id UUID,
  p_fecha DATE,
  p_contado NUMERIC,
  p_notas TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rol TEXT := public.rol_actual();
  v_sucursal UUID := p_sucursal_id;
  v_sesion public.caja_sesiones%ROWTYPE;
BEGIN
  IF v_rol IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF v_rol NOT IN ('admin', 'superadmin', 'contador', 'mostrador') THEN
    RAISE EXCEPTION 'No autorizado para cerrar caja';
  END IF;

  IF v_rol = 'mostrador' THEN
    v_sucursal := public.sucursal_actual();
  END IF;

  IF v_sucursal IS NULL THEN
    RAISE EXCEPTION 'Sucursal requerida';
  END IF;

  IF p_contado IS NULL OR p_contado < 0 THEN
    RAISE EXCEPTION 'Efectivo contado inválido';
  END IF;

  SELECT cs.* INTO v_sesion
  FROM public.caja_sesiones cs
  WHERE cs.sucursal_id = v_sucursal
    AND cs.fecha = p_fecha
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La caja no está abierta';
  END IF;

  IF v_sesion.estado = 'cerrada' THEN
    RAISE EXCEPTION 'La caja ya está cerrada';
  END IF;

  UPDATE public.caja_sesiones
  SET estado = 'cerrada',
      efectivo_contado = p_contado,
      cerrada_por = auth.uid(),
      cerrada_en = now(),
      notas = COALESCE(NULLIF(trim(p_notas), ''), notas)
  WHERE id = v_sesion.id;
END;
$$;

REVOKE ALL ON FUNCTION public.corte_caja(UUID, DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resumen_efectivo_periodo(DATE, DATE, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.abrir_caja(UUID, DATE, NUMERIC) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cerrar_caja(UUID, DATE, NUMERIC, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.corte_caja(UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resumen_efectivo_periodo(DATE, DATE, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.abrir_caja(UUID, DATE, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cerrar_caja(UUID, DATE, NUMERIC, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
