-- =============================================
-- Prueba del ledger append-only (pagos_pedido_historial) SIN dejar datos.
--
-- Qué hace, todo en UNA transacción:
--   1. Inserta un pago de prueba ($0.01, cobrado_en 2020-01-01) en un pedido.
--      => el trigger inserta una fila 'insert' en el historial.
--   2. Lee esa fila del historial para comprobar que el trigger funcionó.
--   3. Borra el pago de prueba (el trigger registra 'delete').
--   4. Borra las filas de historial de ESTA prueba.
--   5. Al terminar, la BD queda exactamente como estaba (0 rastro).
--
-- Por qué no afecta el cierre de caja:
--   - Todo ocurre y se limpia en la misma transacción (no hay commit intermedio).
--   - Además cobrado_en está en 2020, fuera de cualquier periodo actual.
--
-- Ejecutar en el SQL Editor de Supabase. Ejecutar SOLO en un entorno controlado.
-- En producción el historial NO se debe borrar: esto es únicamente una prueba.
-- =============================================

DO $$
DECLARE
  v_pedido    UUID;
  v_pago      UUID;
  v_operacion TEXT;
  v_monto     TEXT;
  v_antes     BIGINT;
  v_despues   BIGINT;
BEGIN
  SELECT count(*) INTO v_antes FROM public.pagos_pedido_historial;

  SELECT id INTO v_pedido FROM public.pedidos LIMIT 1;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'No hay pedidos para la prueba';
  END IF;

  INSERT INTO public.pagos_pedido
    (pedido_id, tipo, metodo_pago, monto, cobrado_en)
  VALUES
    (v_pedido, 'saldo', 'Efectivo', 0.01, '2020-01-01T12:00:00Z')
  RETURNING id INTO v_pago;

  SELECT operacion, datos_nuevos->>'monto'
  INTO v_operacion, v_monto
  FROM public.pagos_pedido_historial
  WHERE pago_id = v_pago
  ORDER BY id DESC
  LIMIT 1;

  RAISE NOTICE 'LEDGER -> operacion=%, pago=%, monto=%', v_operacion, v_pago, v_monto;

  -- Limpieza de la prueba (genera una fila 'delete' por el trigger).
  DELETE FROM public.pagos_pedido WHERE id = v_pago;

  -- Borra el rastro de auditoría de ESTA prueba únicamente.
  DELETE FROM public.pagos_pedido_historial WHERE pago_id = v_pago;

  SELECT count(*) INTO v_despues FROM public.pagos_pedido_historial;

  RAISE NOTICE 'LEDGER -> filas antes=% despues=% (debe ser igual)', v_antes, v_despues;
END $$;

-- Debe coincidir con el valor previo (normalmente 0): no persistió nada.
SELECT count(*) AS filas_historial_total FROM public.pagos_pedido_historial;
