-- =============================================
-- MIGRACIÓN 091: corrige fecha y cobrador de anticipos
-- reinsertados al editar el método de pago.
--
-- Contexto: al editar un pedido, `actualizarPedido` borraba y
-- reinsertaba sus pagos de anticipo con `now()` y el usuario editor.
-- Eso movió el cobro de PIC-CUB-00428 y PIC-CUB-00429 del 27 al 28
-- de noviembre y cambió al cobrador. Esta corrección es idempotente:
-- solo actúa si el cobro quedó registrado a partir del 28 de nov.
-- =============================================

UPDATE public.pagos_pedido pp
SET
  cobrado_en = p.created_at,
  cobrado_por = p.cajero_id
FROM public.pedidos p
WHERE pp.pedido_id = p.id
  AND pp.tipo = 'anticipo'
  AND p.numero_pedido IN ('PIC-CUB-00428', 'PIC-CUB-00429')
  AND p.fecha_recepcion = DATE '2026-11-27'
  AND pp.cobrado_en >= TIMESTAMPTZ '2026-11-28 00:00:00-06';
