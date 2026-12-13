-- =============================================
-- MIGRACIÓN 114: escritura de precios segura (F4-4)
--
-- - Reemplaza el CHECK `precio >= 0` por `precio > 0` (NOT VALID para no
--   reescribir histórico) para que ninguna escritura directa (CSV, seeds,
--   scripts) pueda guardar precios en 0 o negativos.
-- - Redondea a centavos en cualquier INSERT/UPDATE sobre producto_precios.
-- - Desactiva los precios 0 existentes ("sin precio") para que el POS no los use.
-- =============================================

ALTER TABLE public.producto_precios
  DROP CONSTRAINT IF EXISTS producto_precios_precio_check;

ALTER TABLE public.producto_precios
  DROP CONSTRAINT IF EXISTS producto_precios_precio_positivo;

ALTER TABLE public.producto_precios
  ADD CONSTRAINT producto_precios_precio_positivo
  CHECK (precio > 0) NOT VALID;

-- Un precio 0 equivale a "sin precio": se desactiva (el CHECK NOT VALID no
-- valida el histórico, pero el POS no debe usar esas filas).
UPDATE public.producto_precios
SET activo = false,
    updated_at = now()
WHERE precio <= 0
  AND activo;

CREATE OR REPLACE FUNCTION public.normalizar_precio_producto()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.precio := ROUND(NEW.precio, 2);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalizar_precio_producto ON public.producto_precios;
CREATE TRIGGER trg_normalizar_precio_producto
  BEFORE INSERT OR UPDATE ON public.producto_precios
  FOR EACH ROW EXECUTE FUNCTION public.normalizar_precio_producto();

NOTIFY pgrst, 'reload schema';
