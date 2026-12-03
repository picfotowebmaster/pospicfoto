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
