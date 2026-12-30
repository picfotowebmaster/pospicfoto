-- =============================================
-- MIGRACIÓN 125: separar gastos de caja por marca/tienda
--
-- Los gastos de caja estaban ligados solo a la sucursal, por lo que
-- un gasto de Framex aparecía y se restaba también en el corte de
-- Picfoto de la misma sucursal. Se agrega marca_id y se rellenan los
-- gastos históricos con la marca del perfil que los registró.
-- =============================================

ALTER TABLE public.gastos_caja
  ADD COLUMN IF NOT EXISTS marca_id UUID REFERENCES public.marcas(id);

UPDATE public.gastos_caja gc
SET marca_id = p.marca_id
FROM public.profiles p
WHERE gc.marca_id IS NULL
  AND gc.registrado_por = p.id
  AND p.marca_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_gastos_caja_sucursal_marca_fecha_tipo
  ON public.gastos_caja(sucursal_id, marca_id, fecha, tipo)
  WHERE anulado = false;

CREATE OR REPLACE FUNCTION public.gastos_caja_proteger_campos()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.sucursal_id IS DISTINCT FROM OLD.sucursal_id
     OR NEW.marca_id IS DISTINCT FROM OLD.marca_id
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

NOTIFY pgrst, 'reload schema';
