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
