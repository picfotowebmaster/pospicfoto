-- =============================================
-- MIGRACIÓN 104: corrige pagos con método incorrecto
-- y reconstruye filas faltantes en pagos_pedido.
--
-- 1) PIC-PAL-00213: el pedido se cobró como saldo en
--    Efectivo y luego se cambió el encabezado a
--    Transferencia. El cambio no llegó a pagos_pedido.
--    Se corrige la fila de saldo y el método principal.
--
-- 2) Anticipos faltantes: pedidos con anticipo > 0 pero
--    sin fila en pagos_pedido. Afecta el corte de caja
--    porque `cobrado_efectivo_caja` suma pagos_pedido.
--
-- 3) Saldos faltantes: pedidos con saldo_cobrado = true
--    pero sin fila de saldo en pagos_pedido.
--
-- Los backfills son idempotentes y usan los datos
-- originales del pedido (método, monto, fecha y
-- cobrador). No tocan pedidos que ya tienen su fila.
-- =============================================

-- =============================================
-- 1. PIC-PAL-00213
-- =============================================
UPDATE public.pagos_pedido pp
SET metodo_pago = 'Transferencia'
FROM public.pedidos p
WHERE pp.pedido_id = p.id
  AND p.numero_pedido = 'PIC-PAL-00213'
  AND pp.tipo = 'saldo'
  AND pp.metodo_pago = 'Efectivo';

UPDATE public.pedidos p
SET saldo_metodo_pago = (
  SELECT pp.metodo_pago
  FROM public.pagos_pedido pp
  WHERE pp.pedido_id = p.id
    AND pp.tipo = 'saldo'
    AND pp.monto > 0
  ORDER BY pp.monto DESC
  LIMIT 1
)
WHERE p.numero_pedido = 'PIC-PAL-00213'
  AND COALESCE(p.saldo_cobrado, false)
  AND EXISTS (
    SELECT 1
    FROM public.pagos_pedido pp
    WHERE pp.pedido_id = p.id
      AND pp.tipo = 'saldo'
      AND pp.monto > 0
  );

-- =============================================
-- 2. Backfill de anticipos faltantes
-- =============================================
INSERT INTO public.pagos_pedido (
  pedido_id, tipo, metodo_pago, monto, cobrado_por, cobrado_en, created_at
)
SELECT
  p.id,
  'anticipo',
  CASE
    WHEN COALESCE(p.metodo_pago::text, '') IN (
      'Efectivo', 'Tarjeta', 'Transferencia', 'Depósito'
    ) THEN p.metodo_pago::text
    ELSE 'Efectivo'
  END,
  ROUND(COALESCE(p.anticipo, 0), 2),
  p.cajero_id,
  COALESCE(
    (p.fecha_recepcion::text || 'T12:00:00-06:00')::timestamptz,
    p.created_at,
    now()
  ),
  COALESCE(p.created_at, now())
FROM public.pedidos p
WHERE COALESCE(p.anticipo, 0) > 0.01
  AND NOT EXISTS (
    SELECT 1
    FROM public.pagos_pedido pp
    WHERE pp.pedido_id = p.id AND pp.tipo = 'anticipo'
  );

-- =============================================
-- 3. Backfill de saldos faltantes
-- =============================================
INSERT INTO public.pagos_pedido (
  pedido_id, tipo, metodo_pago, monto, cobrado_por, cobrado_en, created_at
)
SELECT
  p.id,
  'saldo',
  CASE
    WHEN COALESCE(p.saldo_metodo_pago, p.metodo_pago::text, '') IN (
      'Efectivo', 'Tarjeta', 'Transferencia', 'Depósito'
    ) THEN COALESCE(p.saldo_metodo_pago, p.metodo_pago::text)
    ELSE 'Efectivo'
  END,
  ROUND(GREATEST(0, COALESCE(p.total, 0) - COALESCE(p.anticipo, 0)), 2),
  COALESCE(p.saldo_cobrado_por, p.cajero_id),
  COALESCE(p.saldo_cobrado_en, p.fecha_pago_total, now()),
  COALESCE(p.created_at, now())
FROM public.pedidos p
WHERE COALESCE(p.saldo_cobrado, false)
  AND ROUND(GREATEST(0, COALESCE(p.total, 0) - COALESCE(p.anticipo, 0)), 2) > 0.01
  AND NOT EXISTS (
    SELECT 1
    FROM public.pagos_pedido pp
    WHERE pp.pedido_id = p.id AND pp.tipo = 'saldo'
  );
