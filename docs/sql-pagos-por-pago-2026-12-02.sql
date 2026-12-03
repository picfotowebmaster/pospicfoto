-- =============================================
-- SQL combinado: edición de pagos por pago + corrección de datos
-- Fecha: 2026-12-02
--
-- Ejecutar en el SQL Editor de Supabase en este orden:
--   1) Función actualizar_pedido (migración 103)
--   2) Corrección de datos y backfill de pagos (migración 104)
--
-- Este archivo se genera a partir de las migraciones canónicas:
--   supabase/migrations/103_editar_pedido_pagos.sql
--   supabase/migrations/104_corrige_pagos_metodo.sql
-- =============================================

-- =============================================
-- MIGRACIÓN 103: edición de pagos por pago
--
-- Problema: `actualizar_pedido` solo actualizaba
-- `pedidos.metodo_pago` y reinsertaba las filas de
-- `pagos_pedido.tipo = 'anticipo'`. Las filas de saldo
-- (y `pedidos.saldo_metodo_pago`) quedaban intactas, por
-- lo que un cambio de método en un pedido ya cobrado no
-- se reflejaba en reportes ni en el corte de caja.
--
-- Solución:
--   - Se conserva la firma del RPC.
--   - Si `p_pedido` incluye el arreglo `pagos`, se
--     reemplazan TODAS las filas de pagos de forma
--     transaccional, respetando método y monto por pago
--     y preservando fecha/cobrador originales.
--   - Se derivan `pedidos.metodo_pago` y
--     `pedidos.saldo_metodo_pago` del principal de cada
--     grupo (anticipo / saldo).
--   - Si `pagos` no viene, se mantiene el comportamiento
--     anterior y se sincroniza el saldo cuando hay un
--     único método (compatibilidad con clientes viejos).
-- =============================================

CREATE OR REPLACE FUNCTION public.actualizar_pedido(
  p_pedido_id UUID,
  p_pedido JSONB,
  p_lineas JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pedido public.pedidos%ROWTYPE;
  v_anticipo NUMERIC(12,2);
  v_total NUMERIC(12,2);
  v_saldo NUMERIC(12,2);
  v_metodo public.metodo_pago_enum;
  v_saldo_metodo public.metodo_pago_enum;
  v_pagos JSONB;
  v_modo_pagos BOOLEAN;
  v_suma_anticipo NUMERIC(12,2);
  v_suma_saldo NUMERIC(12,2);
  v_saldo_distintos BIGINT;
  v_cobrado_en TIMESTAMPTZ;
  v_cobrado_por UUID;
  v_existentes JSONB;
BEGIN
  IF NOT (
    public.rol_actual() IN ('mostrador', 'admin', 'superadmin')
    AND public.puede_ver_pedido(p_pedido_id)
  ) THEN
    RAISE EXCEPTION 'No autorizado para editar este pedido';
  END IF;

  SELECT * INTO v_pedido
  FROM public.pedidos
  WHERE id = p_pedido_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  v_pagos := NULLIF(p_pedido->'pagos', 'null'::jsonb);
  v_modo_pagos := v_pagos IS NOT NULL AND jsonb_typeof(v_pagos) = 'array';

  v_anticipo := ROUND(
    COALESCE((p_pedido->>'anticipo')::numeric, v_pedido.anticipo, 0),
    2
  );
  v_total := ROUND(
    COALESCE((p_pedido->>'total')::numeric, v_pedido.total, 0),
    2
  );
  v_saldo := GREATEST(0, ROUND(v_total - v_anticipo, 2));

  v_metodo := COALESCE(
    (NULLIF(p_pedido->>'metodo_pago', ''))::public.metodo_pago_enum,
    v_pedido.metodo_pago,
    'Efectivo'::public.metodo_pago_enum
  );
  v_saldo_metodo := CASE
    WHEN v_pedido.saldo_metodo_pago IN (
      'Efectivo', 'Tarjeta', 'Transferencia', 'Depósito'
    ) THEN v_pedido.saldo_metodo_pago::public.metodo_pago_enum
    ELSE NULL
  END;

  IF v_anticipo > v_total + 0.01 THEN
    RAISE EXCEPTION 'El anticipo no puede superar el total del pedido';
  END IF;

  -- =============================================
  -- Validación y reemplazo de pagos por pago
  -- =============================================
  IF v_modo_pagos THEN
    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements(v_pagos) AS elem
      WHERE COALESCE(elem->>'tipo', '') NOT IN ('anticipo', 'saldo')
        OR COALESCE(elem->>'metodo_pago', '') NOT IN (
          'Efectivo', 'Tarjeta', 'Transferencia', 'Depósito'
        )
        OR COALESCE((elem->>'monto')::numeric, -1) < 0
    ) THEN
      RAISE EXCEPTION 'Pago inválido: revisa tipo, método y monto';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM (
        SELECT elem->>'id' AS id
        FROM jsonb_array_elements(v_pagos) AS elem
        WHERE COALESCE(elem->>'id', '') <> ''
      ) AS ids
      GROUP BY id
      HAVING COUNT(*) > 1
    ) THEN
      RAISE EXCEPTION 'Pago inválido: hay identificadores duplicados';
    END IF;

    SELECT COALESCE(SUM((elem->>'monto')::numeric), 0)
    INTO v_suma_anticipo
    FROM jsonb_array_elements(v_pagos) AS elem
    WHERE elem->>'tipo' = 'anticipo';

    SELECT COALESCE(SUM((elem->>'monto')::numeric), 0)
    INTO v_suma_saldo
    FROM jsonb_array_elements(v_pagos) AS elem
    WHERE elem->>'tipo' = 'saldo';

    IF ABS(ROUND(v_suma_anticipo, 2) - v_anticipo) > 0.01 THEN
      RAISE EXCEPTION
        'La suma de anticipos (%) no coincide con el anticipo del pedido (%)',
        ROUND(v_suma_anticipo, 2), v_anticipo;
    END IF;

    IF COALESCE(v_pedido.saldo_cobrado, false) THEN
      IF ABS(ROUND(v_suma_saldo, 2) - v_saldo) > 0.01 THEN
        RAISE EXCEPTION
          'La suma de saldos (%) no coincide con el saldo del pedido (%)',
          ROUND(v_suma_saldo, 2), v_saldo;
      END IF;
    ELSIF v_suma_saldo > 0.01 THEN
      RAISE EXCEPTION 'No se puede registrar un pago de saldo si aún no está cobrado';
    END IF;

    -- Metadatos actuales para conservar fecha y cobrador de cada fila.
    SELECT COALESCE(
      jsonb_object_agg(
        id::text,
        jsonb_build_object(
          'cobrado_en', cobrado_en,
          'cobrado_por', cobrado_por,
          'created_at', created_at
        )
      ),
      '{}'::jsonb
    )
    INTO v_existentes
    FROM public.pagos_pedido
    WHERE pedido_id = p_pedido_id;

    DELETE FROM public.pagos_pedido WHERE pedido_id = p_pedido_id;

    INSERT INTO public.pagos_pedido (
      id, pedido_id, tipo, metodo_pago, monto,
      cobrado_por, cobrado_en, created_at
    )
    SELECT
      COALESCE(NULLIF(elem->>'id', '')::uuid, gen_random_uuid()),
      p_pedido_id,
      elem->>'tipo',
      elem->>'metodo_pago',
      ROUND((elem->>'monto')::numeric, 2),
      COALESCE(
        (v_existentes -> (elem->>'id') ->> 'cobrado_por')::uuid,
        auth.uid()
      ),
      COALESCE(
        (v_existentes -> (elem->>'id') ->> 'cobrado_en')::timestamptz,
        now()
      ),
      COALESCE(
        (v_existentes -> (elem->>'id') ->> 'created_at')::timestamptz,
        now()
      )
    FROM jsonb_array_elements(v_pagos) AS elem
    WHERE COALESCE((elem->>'monto')::numeric, 0) > 0;

    -- Método principal de anticipos (o de saldos si no hay anticipo).
    SELECT (elem->>'metodo_pago')::public.metodo_pago_enum
    INTO v_metodo
    FROM jsonb_array_elements(v_pagos) AS elem
    WHERE elem->>'tipo' = 'anticipo'
      AND COALESCE((elem->>'monto')::numeric, 0) > 0
    GROUP BY elem->>'metodo_pago'
    ORDER BY SUM((elem->>'monto')::numeric) DESC, elem->>'metodo_pago'
    LIMIT 1;

    IF v_metodo IS NULL THEN
      SELECT (elem->>'metodo_pago')::public.metodo_pago_enum
      INTO v_metodo
      FROM jsonb_array_elements(v_pagos) AS elem
      WHERE elem->>'tipo' = 'saldo'
        AND COALESCE((elem->>'monto')::numeric, 0) > 0
      GROUP BY elem->>'metodo_pago'
      ORDER BY SUM((elem->>'monto')::numeric) DESC, elem->>'metodo_pago'
      LIMIT 1;
    END IF;

    v_metodo := COALESCE(
      v_metodo,
      (NULLIF(p_pedido->>'metodo_pago', ''))::public.metodo_pago_enum,
      v_pedido.metodo_pago,
      'Efectivo'
    );

    SELECT (elem->>'metodo_pago')::public.metodo_pago_enum
    INTO v_saldo_metodo
    FROM jsonb_array_elements(v_pagos) AS elem
    WHERE elem->>'tipo' = 'saldo'
      AND COALESCE((elem->>'monto')::numeric, 0) > 0
    GROUP BY elem->>'metodo_pago'
    ORDER BY SUM((elem->>'monto')::numeric) DESC, elem->>'metodo_pago'
    LIMIT 1;

    v_saldo_metodo := COALESCE(
      v_saldo_metodo,
      CASE
        WHEN v_pedido.saldo_metodo_pago IN (
          'Efectivo', 'Tarjeta', 'Transferencia', 'Depósito'
        ) THEN v_pedido.saldo_metodo_pago::public.metodo_pago_enum
        ELSE NULL
      END
    );
  ELSE
    -- =============================================
    -- Compatibilidad: un solo método para todo el pedido
    -- =============================================
    SELECT cobrado_en, cobrado_por
    INTO v_cobrado_en, v_cobrado_por
    FROM public.pagos_pedido
    WHERE pedido_id = p_pedido_id AND tipo = 'anticipo'
    ORDER BY cobrado_en ASC
    LIMIT 1;

    DELETE FROM public.pagos_pedido
    WHERE pedido_id = p_pedido_id AND tipo = 'anticipo';

    IF v_anticipo > 0.01 THEN
      INSERT INTO public.pagos_pedido (
        pedido_id, tipo, metodo_pago, monto, cobrado_por, cobrado_en
      )
      VALUES (
        p_pedido_id,
        'anticipo',
        v_metodo::text,
        v_anticipo,
        COALESCE(v_cobrado_por, auth.uid()),
        COALESCE(v_cobrado_en, now())
      );
    END IF;

    IF v_metodo IS DISTINCT FROM v_pedido.metodo_pago THEN
      SELECT COUNT(DISTINCT metodo_pago)
      INTO v_saldo_distintos
      FROM public.pagos_pedido
      WHERE pedido_id = p_pedido_id
        AND tipo = 'saldo'
        AND monto > 0;

      IF v_saldo_distintos = 1 THEN
        UPDATE public.pagos_pedido
        SET metodo_pago = v_metodo::text
        WHERE pedido_id = p_pedido_id AND tipo = 'saldo';
        v_saldo_metodo := v_metodo;
      ELSIF v_saldo_distintos = 0
        AND COALESCE(v_pedido.saldo_cobrado, false)
        AND v_saldo > 0.01 THEN
        INSERT INTO public.pagos_pedido (
          pedido_id, tipo, metodo_pago, monto, cobrado_por, cobrado_en
        )
        VALUES (
          p_pedido_id,
          'saldo',
          v_metodo::text,
          v_saldo,
          COALESCE(v_pedido.saldo_cobrado_por, auth.uid()),
          COALESCE(v_pedido.saldo_cobrado_en, now())
        );
        v_saldo_metodo := v_metodo;
      END IF;
    END IF;
  END IF;

  -- =============================================
  -- Encabezado
  -- =============================================
  UPDATE public.pedidos
  SET
    cliente_nombre = COALESCE(
      NULLIF(btrim(p_pedido->>'cliente_nombre'), ''),
      v_pedido.cliente_nombre
    ),
    cliente_telefono = NULLIF(btrim(COALESCE(p_pedido->>'cliente_telefono', '')), ''),
    cliente_email = NULLIF(btrim(COALESCE(p_pedido->>'cliente_email', '')), ''),
    fecha_entrega = COALESCE(
      (NULLIF(p_pedido->>'fecha_entrega', ''))::date,
      v_pedido.fecha_entrega
    ),
    hora_entrega = COALESCE(
      (NULLIF(p_pedido->>'hora_entrega', ''))::time,
      v_pedido.hora_entrega
    ),
    requiere_correccion = COALESCE(
      (p_pedido->>'requiere_correccion')::boolean,
      v_pedido.requiere_correccion
    ),
    subtotal = COALESCE((p_pedido->>'subtotal')::numeric, v_pedido.subtotal),
    anticipo = v_anticipo,
    total = v_total,
    metodo_pago = v_metodo,
    saldo_metodo_pago = v_saldo_metodo::text,
    ruta = COALESCE(NULLIF(p_pedido->>'ruta', ''), v_pedido.ruta)
  WHERE id = p_pedido_id;

  -- =============================================
  -- Reemplazo de líneas dentro de la misma transacción
  -- =============================================
  DELETE FROM public.detalle_pedidos WHERE pedido_id = p_pedido_id;

  INSERT INTO public.detalle_pedidos (
    pedido_id, producto_nombre, cantidad, precio_unitario, precio_lista,
    descuento_id, descuento_nombre, descuento_tipo, descuento_valor,
    descuento_monto, importe_linea, atributos, categoria_id, producto_id
  )
  SELECT
    p_pedido_id,
    COALESCE(NULLIF(elem->>'producto_nombre', ''), 'Producto'),
    GREATEST(COALESCE((elem->>'cantidad')::int, 1), 1),
    COALESCE((elem->>'precio_unitario')::numeric, 0),
    (elem->>'precio_lista')::numeric,
    CASE WHEN tiene_descuento THEN NULLIF(elem->>'descuento_id', '')::uuid ELSE NULL END,
    CASE WHEN tiene_descuento THEN elem->>'descuento_nombre' ELSE NULL END,
    CASE WHEN tiene_descuento THEN elem->>'descuento_tipo' ELSE NULL END,
    CASE WHEN tiene_descuento THEN (elem->>'descuento_valor')::numeric ELSE NULL END,
    CASE WHEN tiene_descuento THEN (elem->>'descuento_monto')::numeric ELSE NULL END,
    GREATEST(COALESCE((elem->>'cantidad')::int, 1), 1)
      * COALESCE((elem->>'precio_unitario')::numeric, 0),
    COALESCE(elem->'atributos', '{}'::jsonb),
    NULLIF(elem->>'categoria_id', '')::uuid,
    NULLIF(elem->>'producto_id', '')::uuid
  FROM (
    SELECT
      elem,
      COALESCE((elem->>'descuento_monto')::numeric, 0) > 0 AS tiene_descuento
    FROM jsonb_array_elements(COALESCE(p_lineas, '[]'::jsonb)) AS t(elem)
  ) AS filas;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.actualizar_pedido(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.actualizar_pedido(UUID, JSONB, JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';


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
