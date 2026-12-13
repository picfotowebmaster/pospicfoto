-- =============================================
-- Prueba de la remediación 118: el ledger registra al actor (auth.uid()).
--
-- Simula un JWT autenticado con set_config('request.jwt.claims', ...) para que
-- auth.uid() devuelva un usuario, inserta un pago de prueba, comprueba que
-- pagos_pedido_historial.usuario_id quedó con ese usuario y limpia todo.
--
-- No deja datos ni afecta cierre de caja (todo en una transacción, pago en 2020).
-- Ejecutar en el SQL Editor de Supabase.
-- =============================================

DO $$
DECLARE
  v_pedido        UUID;
  v_pago          UUID;
  v_actor_esperado UUID;
  v_actor_obtenido UUID;
  v_antes         BIGINT;
  v_despues       BIGINT;
BEGIN
  SELECT count(*) INTO v_antes FROM public.pagos_pedido_historial;

  SELECT id INTO v_actor_esperado FROM public.profiles LIMIT 1;
  IF v_actor_esperado IS NULL THEN
    v_actor_esperado := gen_random_uuid();
  END IF;

  -- Simula un JWT autenticado (solo para esta transacción).
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_actor_esperado::text, 'role', 'authenticated')::text,
    true
  );

  SELECT id INTO v_pedido FROM public.pedidos LIMIT 1;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'No hay pedidos para la prueba';
  END IF;

  INSERT INTO public.pagos_pedido
    (pedido_id, tipo, metodo_pago, monto, cobrado_en)
  VALUES
    (v_pedido, 'saldo', 'Efectivo', 0.01, '2020-01-01T12:00:00Z')
  RETURNING id INTO v_pago;

  SELECT usuario_id INTO v_actor_obtenido
  FROM public.pagos_pedido_historial
  WHERE pago_id = v_pago AND operacion = 'insert'
  ORDER BY id DESC
  LIMIT 1;

  IF v_actor_obtenido IS NULL THEN
    RAISE EXCEPTION 'FALLA: usuario_id quedó NULL (118 no está aplicada o auth.uid() no resolvió)';
  END IF;
  IF v_actor_obtenido <> v_actor_esperado THEN
    RAISE EXCEPTION 'FALLA: actor % distinto de esperado %', v_actor_obtenido, v_actor_esperado;
  END IF;

  RAISE NOTICE 'LEDGER ACTOR OK -> esperado=%, obtenido=%', v_actor_esperado, v_actor_obtenido;

  -- Limpieza de la prueba.
  DELETE FROM public.pagos_pedido WHERE id = v_pago;
  DELETE FROM public.pagos_pedido_historial WHERE pago_id = v_pago;

  SELECT count(*) INTO v_despues FROM public.pagos_pedido_historial;
  RAISE NOTICE 'LEDGER filas antes=% despues=% (debe ser igual)', v_antes, v_despues;
END $$;

SELECT count(*) AS filas_historial_total FROM public.pagos_pedido_historial;
