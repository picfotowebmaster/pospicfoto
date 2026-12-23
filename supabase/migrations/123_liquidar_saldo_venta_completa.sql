-- =============================================
-- MIGRACIÓN 123: liquidación de saldo por venta completa
--
-- Una venta multi-ruta crea varios subpedidos que comparten
-- `factura_numero` (VTA-...). Antes `registrar_pagos_saldo` solo
-- liquidaba el subpedido recibido, dejando el resto pendiente.
-- Ahora localiza toda la venta, valida el saldo total pendiente y
-- reparte los pagos entre todos los subpedidos activos no liquidados,
-- con montos exactos al centavo por subpedido y por método.
-- =============================================

CREATE OR REPLACE FUNCTION public.registrar_pagos_saldo(
  p_pedido_id UUID,
  p_pagos JSONB,
  p_cobrado_por UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ancla public.pedidos%ROWTYPE;
  v_clave TEXT;
  v_pedido RECORD;
  v_targets UUID[] := '{}';
  v_saldos_c BIGINT[] := '{}';
  v_n INT;
  v_m INT;
  v_saldo_total_c BIGINT := 0;
  v_pagos_total_c BIGINT := 0;
  v_item JSONB;
  v_metodo TEXT;
  v_monto NUMERIC(12,2);
  v_monto_c BIGINT;
  v_metodos TEXT[] := '{}';
  v_montos_c BIGINT[] := '{}';
  v_col_rem BIGINT[];
  v_alloc BIGINT[];
  v_row_rem BIGINT;
  v_alloc_sum BIGINT;
  v_total_rem BIGINT;
  v_i INT;
  v_j INT;
  v_k INT;
  v_best_j INT;
  v_best_rem BIGINT;
  v_frac BIGINT;
  v_principal TEXT;
  v_mayor BIGINT;
  v_saldo NUMERIC(12,2);
BEGIN
  SELECT * INTO v_ancla
  FROM public.pedidos
  WHERE id = p_pedido_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  IF NOT (
    public.puede_ver_pedido(p_pedido_id)
    AND public.rol_actual() IN ('mostrador', 'admin', 'superadmin')
  ) THEN
    RAISE EXCEPTION 'No autorizado para cobrar este pedido';
  END IF;

  v_clave := COALESCE(
    NULLIF(v_ancla.factura_numero, ''),
    NULLIF(v_ancla.numero_pedido, ''),
    v_ancla.id::text
  );

  -- Bloquear toda la venta en orden estable para evitar carreras.
  PERFORM 1
  FROM public.pedidos p
  WHERE COALESCE(
      NULLIF(p.factura_numero, ''),
      NULLIF(p.numero_pedido, ''),
      p.id::text
    ) = v_clave
  ORDER BY p.created_at ASC, p.id ASC
  FOR UPDATE;

  FOR v_pedido IN
    SELECT p.id, p.total, p.anticipo, p.saldo_cobrado, p.estado
    FROM public.pedidos p
    WHERE COALESCE(
        NULLIF(p.factura_numero, ''),
        NULLIF(p.numero_pedido, ''),
        p.id::text
      ) = v_clave
    ORDER BY p.created_at ASC, p.id ASC
  LOOP
    IF v_pedido.estado = 'cancelado' THEN
      CONTINUE;
    END IF;
    IF COALESCE(v_pedido.saldo_cobrado, false) THEN
      CONTINUE;
    END IF;

    v_saldo := ROUND(
      GREATEST(0, COALESCE(v_pedido.total, 0) - COALESCE(v_pedido.anticipo, 0)),
      2
    );
    IF v_saldo <= 0.01 THEN
      CONTINUE;
    END IF;

    v_targets := array_append(v_targets, v_pedido.id);
    v_saldos_c := array_append(v_saldos_c, ROUND(v_saldo * 100)::BIGINT);
    v_saldo_total_c := v_saldo_total_c + ROUND(v_saldo * 100)::BIGINT;
  END LOOP;

  IF COALESCE(array_length(v_targets, 1), 0) = 0 THEN
    IF v_ancla.estado = 'cancelado' THEN
      RAISE EXCEPTION 'No se puede cobrar un pedido cancelado';
    END IF;
    RAISE EXCEPTION 'El saldo ya fue cobrado o la venta no tiene saldo pendiente.';
  END IF;

  -- Normalizar y validar los pagos recibidos.
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_pagos, '[]'::jsonb))
  LOOP
    v_metodo := v_item->>'metodo';
    v_monto := ROUND(COALESCE((v_item->>'monto')::NUMERIC, 0), 2);

    IF v_metodo IS NULL OR v_monto <= 0 THEN
      CONTINUE;
    END IF;

    IF v_metodo NOT IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Depósito') THEN
      RAISE EXCEPTION 'Método de pago inválido: %', v_metodo;
    END IF;

    v_monto_c := ROUND(v_monto * 100)::BIGINT;
    v_metodos := array_append(v_metodos, v_metodo);
    v_montos_c := array_append(v_montos_c, v_monto_c);
    v_pagos_total_c := v_pagos_total_c + v_monto_c;
  END LOOP;

  v_m := COALESCE(array_length(v_metodos, 1), 0);
  IF v_m = 0 THEN
    RAISE EXCEPTION 'Debes registrar al menos un pago';
  END IF;

  IF v_pagos_total_c <> v_saldo_total_c THEN
    RAISE EXCEPTION 'La suma de pagos (%) no coincide con el saldo de la venta (%)',
      ROUND(v_pagos_total_c / 100.0, 2),
      ROUND(v_saldo_total_c / 100.0, 2);
  END IF;

  v_n := array_length(v_targets, 1);
  v_col_rem := v_montos_c;
  v_total_rem := v_saldo_total_c;

  FOR v_i IN 1..v_n LOOP
    IF NOT public.puede_ver_pedido(v_targets[v_i]) THEN
      RAISE EXCEPTION 'No autorizado para cobrar este pedido';
    END IF;

    v_alloc := array_fill(0::BIGINT, ARRAY[v_m]);
    v_alloc_sum := 0;

    IF v_i = v_n THEN
      FOR v_j IN 1..v_m LOOP
        v_alloc[v_j] := v_col_rem[v_j];
        v_alloc_sum := v_alloc_sum + v_alloc[v_j];
      END LOOP;
    ELSE
      FOR v_j IN 1..v_m LOOP
        v_alloc[v_j] := (v_saldos_c[v_i] * v_col_rem[v_j]) / v_total_rem;
        v_alloc_sum := v_alloc_sum + v_alloc[v_j];
      END LOOP;

      v_row_rem := v_saldos_c[v_i] - v_alloc_sum;
      WHILE v_row_rem > 0 LOOP
        v_best_j := NULL;
        v_best_rem := -1;
        FOR v_j IN 1..v_m LOOP
          IF v_col_rem[v_j] - v_alloc[v_j] > 0 THEN
            v_frac := (v_saldos_c[v_i] * v_col_rem[v_j]) % v_total_rem;
            IF v_frac > v_best_rem THEN
              v_best_rem := v_frac;
              v_best_j := v_j;
            END IF;
          END IF;
        END LOOP;

        IF v_best_j IS NULL THEN
          RAISE EXCEPTION 'No se pudo repartir el pago entre los tickets de la venta';
        END IF;

        v_alloc[v_best_j] := v_alloc[v_best_j] + 1;
        v_alloc_sum := v_alloc_sum + 1;
        v_row_rem := v_row_rem - 1;
      END LOOP;

      FOR v_j IN 1..v_m LOOP
        v_col_rem[v_j] := v_col_rem[v_j] - v_alloc[v_j];
      END LOOP;
    END IF;

    IF v_alloc_sum <> v_saldos_c[v_i] THEN
      RAISE EXCEPTION 'No se pudo repartir el pago entre los tickets de la venta';
    END IF;

    v_total_rem := v_total_rem - v_saldos_c[v_i];

    DELETE FROM public.pagos_pedido
    WHERE pedido_id = v_targets[v_i] AND tipo = 'saldo';

    v_principal := NULL;
    v_mayor := -1;

    FOR v_j IN 1..v_m LOOP
      IF v_alloc[v_j] <= 0 THEN
        CONTINUE;
      END IF;

      INSERT INTO public.pagos_pedido (
        pedido_id, tipo, metodo_pago, monto, cobrado_por, cobrado_en
      )
      VALUES (
        v_targets[v_i],
        'saldo',
        v_metodos[v_j],
        ROUND(v_alloc[v_j] / 100.0, 2),
        p_cobrado_por,
        now()
      );

      IF v_alloc[v_j] > v_mayor THEN
        v_mayor := v_alloc[v_j];
        v_principal := v_metodos[v_j];
      END IF;
    END LOOP;

    UPDATE public.pedidos
    SET saldo_cobrado = true,
        saldo_metodo_pago = v_principal,
        saldo_cobrado_en = now(),
        saldo_cobrado_por = p_cobrado_por,
        fecha_pago_total = now(),
        updated_at = now()
    WHERE id = v_targets[v_i];
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_pagos_saldo(UUID, JSONB, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_pagos_saldo(UUID, JSONB, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
