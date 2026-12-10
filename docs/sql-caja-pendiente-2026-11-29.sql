-- ============================================================
-- SQL PENDIENTE · Corte de caja (aplicar en este orden)
-- Proyecto: POS PIC FOTO
-- Generado: 2026-11-29
--
-- Aplicar completo en el SQL Editor de Supabase (o con supabase db push).
-- La migración 091 ya está reflejada en los datos: PIC-CUB-00428/00429
-- quedaron en 27/11, método Tarjeta y cobrador Adriana; es idempotente.
-- ============================================================

-- >>> 092_gastos_caja_tipo.sql <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<

-- =============================================
-- MIGRACIÓN 092: tipo de movimiento en gastos_caja
--
-- Unifica gastos, retiros/entregas e ingresos de caja en la misma
-- tabla para poder calcular el corte real. El movimiento confirmado
-- "CAMILA $2,000" del 27/11/2026 se reclasifica como retiro.
-- =============================================

ALTER TABLE public.gastos_caja
  ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'gasto'
  CHECK (tipo IN ('gasto', 'retiro', 'ingreso'));

CREATE INDEX IF NOT EXISTS idx_gastos_caja_sucursal_fecha_tipo
  ON public.gastos_caja(sucursal_id, fecha, tipo)
  WHERE anulado = false;

UPDATE public.gastos_caja
SET tipo = 'retiro'
WHERE tipo = 'gasto'
  AND fecha = DATE '2026-11-27'
  AND monto = 2000
  AND concepto ILIKE 'CAMILA';

-- Protege también el tipo contra cambios posteriores.
CREATE OR REPLACE FUNCTION public.gastos_caja_proteger_campos()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.sucursal_id IS DISTINCT FROM OLD.sucursal_id
     OR NEW.concepto IS DISTINCT FROM OLD.concepto
     OR NEW.categoria IS DISTINCT FROM OLD.categoria
     OR NEW.monto IS DISTINCT FROM OLD.monto
     OR NEW.fecha IS DISTINCT FROM OLD.fecha
     OR NEW.tipo IS DISTINCT FROM OLD.tipo
     OR NEW.registrado_por IS DISTINCT FROM OLD.registrado_por
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Los datos del movimiento no se pueden modificar; solo anular';
  END IF;

  IF OLD.anulado AND NOT NEW.anulado THEN
    RAISE EXCEPTION 'Un movimiento anulado no se puede reactivar';
  END IF;

  RETURN NEW;
END;
$$;

-- El contador también puede registrar movimientos de caja.
DROP POLICY IF EXISTS "gastos_caja_insert" ON public.gastos_caja;
CREATE POLICY "gastos_caja_insert" ON public.gastos_caja
  FOR INSERT TO authenticated
  WITH CHECK (
    public.rol_actual() IN ('mostrador', 'admin', 'superadmin', 'contador')
    AND registrado_por = auth.uid()
    AND (
      public.rol_actual() IN ('admin', 'superadmin', 'contador')
      OR sucursal_id = public.sucursal_actual()
    )
  );

CREATE OR REPLACE FUNCTION public.anular_gasto_caja(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_gasto public.gastos_caja%ROWTYPE;
BEGIN
  IF public.rol_actual() NOT IN ('admin', 'superadmin', 'contador') THEN
    RAISE EXCEPTION 'No autorizado para anular movimientos de caja';
  END IF;

  SELECT * INTO v_gasto
  FROM public.gastos_caja
  WHERE id = p_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Movimiento no encontrado';
  END IF;

  IF v_gasto.anulado THEN
    RETURN;
  END IF;

  UPDATE public.gastos_caja
  SET anulado = true,
      anulado_por = auth.uid(),
      anulado_en = now()
  WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.anular_gasto_caja(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.anular_gasto_caja(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';


-- >>> 093_caja_sesiones.sql <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<

-- =============================================
-- MIGRACIÓN 093: sesiones de caja por sucursal y día
--
-- Guarda el fondo inicial y el efectivo contado (arqueo) del día.
-- La apertura y el cierre pasan por RPC (ver migración 095); la
-- tabla solo permite lectura directa.
-- =============================================

CREATE TABLE IF NOT EXISTS public.caja_sesiones (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sucursal_id      UUID NOT NULL REFERENCES public.sucursales(id),
  fecha            DATE NOT NULL,
  fondo_inicial    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fondo_inicial >= 0),
  efectivo_contado NUMERIC(12,2) CHECK (efectivo_contado >= 0),
  estado           TEXT NOT NULL DEFAULT 'abierta'
                     CHECK (estado IN ('abierta', 'cerrada')),
  abierta_por      UUID REFERENCES public.profiles(id) DEFAULT auth.uid(),
  abierta_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  cerrada_por      UUID REFERENCES public.profiles(id),
  cerrada_en       TIMESTAMPTZ,
  notas            TEXT,
  UNIQUE (sucursal_id, fecha)
);

CREATE INDEX IF NOT EXISTS idx_caja_sesiones_sucursal_fecha
  ON public.caja_sesiones(sucursal_id, fecha);

ALTER TABLE public.caja_sesiones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "caja_sesiones_select" ON public.caja_sesiones;
CREATE POLICY "caja_sesiones_select" ON public.caja_sesiones
  FOR SELECT TO authenticated
  USING (
    public.rol_actual() IN ('admin', 'superadmin', 'contador')
    OR (
      public.rol_actual() = 'mostrador'
      AND sucursal_id = public.sucursal_actual()
    )
  );

GRANT SELECT ON public.caja_sesiones TO authenticated;
GRANT ALL ON public.caja_sesiones TO service_role;

NOTIFY pgrst, 'reload schema';


-- >>> 094_reembolso_metodo.sql <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<

-- =============================================
-- MIGRACIÓN 094: método del reembolso
--
-- Permite saber si un reembolso realizado salió de la caja en
-- efectivo (para restarlo del corte) o por otro medio.
-- Los reembolsos históricos quedan NULL: no se asume efectivo.
-- =============================================

ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS reembolso_metodo TEXT
  CHECK (reembolso_metodo IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Depósito'));

DROP FUNCTION IF EXISTS public.registrar_reembolso(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.registrar_reembolso(
  p_pedido_id UUID,
  p_notas TEXT DEFAULT NULL,
  p_metodo TEXT DEFAULT 'Efectivo'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rol TEXT;
  v_principal pedidos%ROWTYPE;
  v_clave TEXT;
  v_ids UUID[];
  v_actualizados INT;
  v_notas TEXT := NULLIF(trim(COALESCE(p_notas, '')), '');
  v_metodo TEXT := COALESCE(NULLIF(trim(p_metodo), ''), 'Efectivo');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT rol INTO v_rol FROM profiles WHERE id = v_uid;

  IF v_rol IS NULL OR v_rol NOT IN ('admin', 'superadmin') THEN
    RAISE EXCEPTION 'No autorizado para registrar reembolsos';
  END IF;

  IF v_metodo NOT IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Depósito') THEN
    RAISE EXCEPTION 'Método de reembolso inválido';
  END IF;

  SELECT * INTO v_principal FROM pedidos WHERE id = p_pedido_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  v_clave := COALESCE(
    NULLIF(v_principal.factura_numero, ''),
    NULLIF(v_principal.numero_pedido, ''),
    v_principal.id::text
  );

  SELECT array_agg(id) INTO v_ids
  FROM pedidos
  WHERE COALESCE(NULLIF(factura_numero, ''), NULLIF(numero_pedido, ''), id::text) = v_clave;

  UPDATE pedidos
  SET
    reembolso_estado = 'realizado',
    reembolso_metodo = v_metodo,
    reembolso_realizado_por = v_uid,
    reembolso_realizado_en = now(),
    cancelacion_notas = COALESCE(v_notas, cancelacion_notas)
  WHERE id = ANY(v_ids)
    AND reembolso_estado = 'pendiente';

  GET DIAGNOSTICS v_actualizados = ROW_COUNT;

  IF v_actualizados = 0 THEN
    RAISE EXCEPTION 'La venta no tiene un reembolso pendiente';
  END IF;

  RETURN jsonb_build_object('actualizados', v_actualizados);
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_reembolso(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_reembolso(UUID, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';


-- >>> 095_caja_rpcs.sql <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<

-- =============================================
-- MIGRACIÓN 095: RPCs del corte de caja
--
-- Modelo:
--   efectivo cobrado = pagos Efectivo del día (incluye cancelados)
--   esperado = fondo inicial + cobrado + ingresos
--              - gastos - retiros - reembolsos en efectivo
--   diferencia = contado - esperado
--
-- El efectivo es por sucursal: no se filtra por marca ni vendedor.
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
    COALESCE(SUM(monto) FILTER (WHERE tipo = 'ingreso'), 0),
    COALESCE(SUM(monto) FILTER (WHERE tipo = 'gasto'), 0),
    COALESCE(SUM(monto) FILTER (WHERE tipo = 'retiro'), 0)
  INTO v_ingresos, v_gastos, v_retiros
  FROM public.gastos_caja
  WHERE sucursal_id = v_sucursal
    AND fecha = p_fecha
    AND NOT anulado;

  SELECT COALESCE(SUM(reembolso_monto), 0)
  INTO v_reembolsos
  FROM public.pedidos
  WHERE sucursal_id = v_sucursal
    AND reembolso_estado = 'realizado'
    AND reembolso_metodo = 'Efectivo'
    AND (reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date = p_fecha;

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
--    (sin fondo ni arqueo; flujo neto)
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
      sucursal_id,
      SUM(monto) FILTER (WHERE tipo = 'ingreso') AS ingresos,
      SUM(monto) FILTER (WHERE tipo = 'gasto') AS gastos,
      SUM(monto) FILTER (WHERE tipo = 'retiro') AS retiros
    FROM public.gastos_caja
    WHERE NOT anulado
      AND fecha BETWEEN p_desde AND p_hasta
    GROUP BY sucursal_id
  ),
  reembolsos AS (
    SELECT sucursal_id, SUM(reembolso_monto) AS total
    FROM public.pedidos
    WHERE reembolso_estado = 'realizado'
      AND reembolso_metodo = 'Efectivo'
      AND (reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date
            BETWEEN p_desde AND p_hasta
    GROUP BY sucursal_id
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
-- 3. Abrir caja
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
    SELECT 1 FROM public.caja_sesiones
    WHERE sucursal_id = v_sucursal AND fecha = p_fecha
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
-- 4. Cerrar caja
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

  SELECT * INTO v_sesion
  FROM public.caja_sesiones
  WHERE sucursal_id = v_sucursal AND fecha = p_fecha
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


