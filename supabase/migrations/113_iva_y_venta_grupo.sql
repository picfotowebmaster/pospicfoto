-- =============================================
-- MIGRACIÓN 113: IVA almacenado por pedido + venta única multi-ruta
--
-- F2-8 (IVA real):
--   - Agrega `iva_tasa` por pedido (default 16%).
--   - Agrega columnas GENERADAS `iva_monto` y `subtotal_neto` a partir de
--     `total` e `iva_tasa`. Se recalculan solas cuando cambia `total`
--     (que ya recalcula el trigger de la migración 112), así que no se
--     confía en el cliente ni se sintetiza 16% fijo en los reportes.
--   - Pedidos exentos: basta con `iva_tasa = 0`.
--
-- F2-10 (venta única multi-ruta):
--   - No requiere columnas nuevas: una venta multi-ruta comparte
--     `factura_numero` (VTA-...). Los reportes deben contar pedidos por
--     COALESCE(NULLIF(factura_numero,''), NULLIF(numero_pedido,''), id::text),
--     igual que la cancelación grupal (065) y facturacionGlobal.
--   - Se agrega un índice para esa clave de agrupación.
-- =============================================

-- =============================================
-- 1. Tasa de IVA por pedido
-- =============================================
ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS iva_tasa NUMERIC(5,4) NOT NULL DEFAULT 0.16;

ALTER TABLE public.pedidos
  DROP CONSTRAINT IF EXISTS pedidos_iva_tasa_valida;
ALTER TABLE public.pedidos
  ADD CONSTRAINT pedidos_iva_tasa_valida
  CHECK (iva_tasa >= 0 AND iva_tasa < 1) NOT VALID;

-- =============================================
-- 2. Desglose de IVA almacenado (columnas generadas)
-- =============================================
ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS iva_monto NUMERIC(12,2)
  GENERATED ALWAYS AS (
    CASE
      WHEN total IS NULL THEN NULL
      ELSE ROUND(total - total / (1 + iva_tasa), 2)
    END
  ) STORED;

ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS subtotal_neto NUMERIC(12,2)
  GENERATED ALWAYS AS (
    CASE
      WHEN total IS NULL THEN NULL
      ELSE total - ROUND(total - total / (1 + iva_tasa), 2)
    END
  ) STORED;

-- =============================================
-- 3. Índice para agrupar la venta multi-ruta
-- =============================================
CREATE INDEX IF NOT EXISTS idx_pedidos_venta_grupo
  ON public.pedidos (
    (COALESCE(NULLIF(factura_numero, ''), NULLIF(numero_pedido, ''), id::text))
  );

NOTIFY pgrst, 'reload schema';
