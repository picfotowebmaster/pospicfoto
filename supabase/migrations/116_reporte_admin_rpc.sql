-- =============================================
-- MIGRACIÓN 116: reporte admin pre-agregado (F4-1/F4-3)
--
-- Devuelve el resumen que consume /admin/reportes en UNA sola llamada, en vez
-- de traer todos los pedidos al navegador. Replica la semántica de
-- src/lib/utils/reportes.ts (incluye efectivo de cancelados y resta reembolsos,
-- fechas en zona America/Mexico_City, fallback legacy de anticipo/saldo).
-- =============================================

CREATE OR REPLACE FUNCTION public.resumen_reporte_admin(
  p_desde DATE,
  p_hasta DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_start TIMESTAMPTZ := (p_desde::timestamp AT TIME ZONE 'America/Mexico_City');
  v_end   TIMESTAMPTZ := ((p_hasta + 1)::timestamp AT TIME ZONE 'America/Mexico_City');
  v_total_vendido NUMERIC := 0;
  v_total_cobrado NUMERIC := 0;
  v_saldo NUMERIC := 0;
  v_ventas JSONB := '[]'::jsonb;
  v_cobrado_dia JSONB := '[]'::jsonb;
  v_metodos JSONB := '[]'::jsonb;
BEGIN
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde THEN
    RAISE EXCEPTION 'Rango inválido';
  END IF;

  SELECT ROUND(COALESCE(SUM(COALESCE(total, 0)), 0), 2)
  INTO v_total_vendido
  FROM public.pedidos
  WHERE estado IS DISTINCT FROM 'cancelado'
    AND fecha_recepcion BETWEEN p_desde AND p_hasta;

  SELECT ROUND(
    COALESCE(SUM(GREATEST(COALESCE(total, 0) - COALESCE(anticipo, 0), 0)), 0),
    2
  )
  INTO v_saldo
  FROM public.pedidos
  WHERE estado IS DISTINCT FROM 'cancelado'
    AND fecha_recepcion BETWEEN p_desde AND p_hasta
    AND COALESCE(saldo_cobrado, false) = false
    AND GREATEST(COALESCE(total, 0) - COALESCE(anticipo, 0), 0) > 0.01;

  WITH cobros AS (
    -- Pagos registrados (todas las ventas, incluidos cancelados)
    SELECT COALESCE(pp.metodo_pago, p.metodo_pago::text, 'Efectivo') AS metodo,
           (pp.cobrado_en AT TIME ZONE 'America/Mexico_City')::date AS fecha,
           ROUND(pp.monto, 2) AS monto
    FROM public.pagos_pedido pp
    JOIN public.pedidos p ON p.id = pp.pedido_id
    WHERE pp.cobrado_en >= v_start
      AND pp.cobrado_en < v_end
      AND ROUND(pp.monto, 2) > 0.01

    UNION ALL

    -- Anticipo legacy (sin fila en pagos_pedido)
    SELECT COALESCE(p.metodo_pago::text, 'Efectivo'),
           p.fecha_recepcion,
           ROUND(p.anticipo, 2)
    FROM public.pedidos p
    WHERE COALESCE(p.anticipo, 0) > 0.01
      AND p.fecha_recepcion BETWEEN p_desde AND p_hasta
      AND NOT EXISTS (
        SELECT 1 FROM public.pagos_pedido pp
        WHERE pp.pedido_id = p.id
          AND pp.tipo = 'anticipo'
          AND ROUND(pp.monto, 2) > 0.01
      )

    UNION ALL

    -- Saldo legacy (sin fila en pagos_pedido)
    SELECT COALESCE(p.saldo_metodo_pago::text, p.metodo_pago::text, 'Efectivo'),
           CASE
             WHEN p.saldo_cobrado_en IS NOT NULL
               THEN (p.saldo_cobrado_en AT TIME ZONE 'America/Mexico_City')::date
             ELSE p.fecha_recepcion
           END,
           ROUND(GREATEST(COALESCE(p.total, 0) - COALESCE(p.anticipo, 0), 0), 2)
    FROM public.pedidos p
    WHERE COALESCE(p.saldo_cobrado, false)
      AND ROUND(GREATEST(COALESCE(p.total, 0) - COALESCE(p.anticipo, 0), 0), 2) > 0.01
      AND NOT EXISTS (
        SELECT 1 FROM public.pagos_pedido pp
        WHERE pp.pedido_id = p.id
          AND pp.tipo = 'saldo'
          AND ROUND(pp.monto, 2) > 0.01
      )
      AND (
        CASE
          WHEN p.saldo_cobrado_en IS NOT NULL
            THEN (p.saldo_cobrado_en AT TIME ZONE 'America/Mexico_City')::date
          ELSE p.fecha_recepcion
        END
      ) BETWEEN p_desde AND p_hasta
  ),
  cobros_validos AS (
    SELECT * FROM cobros WHERE fecha BETWEEN p_desde AND p_hasta
  ),
  reembolsos AS (
    SELECT (p.reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date AS fecha,
           ROUND(p.reembolso_monto, 2) AS monto
    FROM public.pedidos p
    WHERE p.reembolso_estado = 'realizado'
      AND COALESCE(p.reembolso_monto, 0) > 0.01
      AND p.reembolso_realizado_en >= v_start
      AND p.reembolso_realizado_en < v_end
  )
  SELECT ROUND(
    COALESCE((SELECT SUM(monto) FROM cobros_validos), 0)
    + COALESCE((SELECT -SUM(monto) FROM reembolsos), 0),
    2
  )
  INTO v_total_cobrado;

  WITH cobros AS (
    SELECT COALESCE(pp.metodo_pago, p.metodo_pago::text, 'Efectivo') AS metodo,
           (pp.cobrado_en AT TIME ZONE 'America/Mexico_City')::date AS fecha,
           ROUND(pp.monto, 2) AS monto
    FROM public.pagos_pedido pp
    JOIN public.pedidos p ON p.id = pp.pedido_id
    WHERE pp.cobrado_en >= v_start
      AND pp.cobrado_en < v_end
      AND ROUND(pp.monto, 2) > 0.01
    UNION ALL
    SELECT COALESCE(p.metodo_pago::text, 'Efectivo'),
           p.fecha_recepcion,
           ROUND(p.anticipo, 2)
    FROM public.pedidos p
    WHERE COALESCE(p.anticipo, 0) > 0.01
      AND p.fecha_recepcion BETWEEN p_desde AND p_hasta
      AND NOT EXISTS (
        SELECT 1 FROM public.pagos_pedido pp
        WHERE pp.pedido_id = p.id AND pp.tipo = 'anticipo' AND ROUND(pp.monto, 2) > 0.01
      )
    UNION ALL
    SELECT COALESCE(p.saldo_metodo_pago::text, p.metodo_pago::text, 'Efectivo'),
           CASE
             WHEN p.saldo_cobrado_en IS NOT NULL
               THEN (p.saldo_cobrado_en AT TIME ZONE 'America/Mexico_City')::date
             ELSE p.fecha_recepcion
           END,
           ROUND(GREATEST(COALESCE(p.total, 0) - COALESCE(p.anticipo, 0), 0), 2)
    FROM public.pedidos p
    WHERE COALESCE(p.saldo_cobrado, false)
      AND ROUND(GREATEST(COALESCE(p.total, 0) - COALESCE(p.anticipo, 0), 0), 2) > 0.01
      AND NOT EXISTS (
        SELECT 1 FROM public.pagos_pedido pp
        WHERE pp.pedido_id = p.id AND pp.tipo = 'saldo' AND ROUND(pp.monto, 2) > 0.01
      )
      AND (
        CASE
          WHEN p.saldo_cobrado_en IS NOT NULL
            THEN (p.saldo_cobrado_en AT TIME ZONE 'America/Mexico_City')::date
          ELSE p.fecha_recepcion
        END
      ) BETWEEN p_desde AND p_hasta
  ),
  reembolsos AS (
    SELECT (p.reembolso_realizado_en AT TIME ZONE 'America/Mexico_City')::date AS fecha,
           ROUND(p.reembolso_monto, 2) AS monto
    FROM public.pedidos p
    WHERE p.reembolso_estado = 'realizado'
      AND COALESCE(p.reembolso_monto, 0) > 0.01
      AND p.reembolso_realizado_en >= v_start
      AND p.reembolso_realizado_en < v_end
  ),
  dias AS (
    SELECT fecha, count(*)::int AS count, SUM(monto) AS total
    FROM (SELECT * FROM cobros WHERE fecha BETWEEN p_desde AND p_hasta) c
    GROUP BY fecha
    UNION ALL
    SELECT fecha, 0 AS count, -SUM(monto) AS total
    FROM reembolsos
    GROUP BY fecha
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'fecha_recepcion', fecha,
        'count', count,
        'total', ROUND(total, 2)
      )
      ORDER BY fecha
    ),
    '[]'::jsonb
  )
  INTO v_cobrado_dia
  FROM (
    SELECT fecha, SUM(count)::int AS count, SUM(total) AS total
    FROM dias
    GROUP BY fecha
  ) d;

  WITH cobros AS (
    SELECT COALESCE(pp.metodo_pago, p.metodo_pago::text, 'Efectivo') AS metodo,
           ROUND(pp.monto, 2) AS monto
    FROM public.pagos_pedido pp
    JOIN public.pedidos p ON p.id = pp.pedido_id
    WHERE pp.cobrado_en >= v_start
      AND pp.cobrado_en < v_end
      AND ROUND(pp.monto, 2) > 0.01
    UNION ALL
    SELECT COALESCE(p.metodo_pago::text, 'Efectivo'), ROUND(p.anticipo, 2)
    FROM public.pedidos p
    WHERE COALESCE(p.anticipo, 0) > 0.01
      AND p.fecha_recepcion BETWEEN p_desde AND p_hasta
      AND NOT EXISTS (
        SELECT 1 FROM public.pagos_pedido pp
        WHERE pp.pedido_id = p.id AND pp.tipo = 'anticipo' AND ROUND(pp.monto, 2) > 0.01
      )
    UNION ALL
    SELECT COALESCE(p.saldo_metodo_pago::text, p.metodo_pago::text, 'Efectivo'),
           ROUND(GREATEST(COALESCE(p.total, 0) - COALESCE(p.anticipo, 0), 0), 2)
    FROM public.pedidos p
    WHERE COALESCE(p.saldo_cobrado, false)
      AND ROUND(GREATEST(COALESCE(p.total, 0) - COALESCE(p.anticipo, 0), 0), 2) > 0.01
      AND NOT EXISTS (
        SELECT 1 FROM public.pagos_pedido pp
        WHERE pp.pedido_id = p.id AND pp.tipo = 'saldo' AND ROUND(pp.monto, 2) > 0.01
      )
      AND (
        CASE
          WHEN p.saldo_cobrado_en IS NOT NULL
            THEN (p.saldo_cobrado_en AT TIME ZONE 'America/Mexico_City')::date
          ELSE p.fecha_recepcion
        END
      ) BETWEEN p_desde AND p_hasta
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'metodo_pago', metodo,
        'count', count,
        'total', ROUND(total, 2)
      )
      ORDER BY total DESC, metodo
    ),
    '[]'::jsonb
  )
  INTO v_metodos
  FROM (
    SELECT metodo, count(*)::int AS count, SUM(monto) AS total
    FROM cobros
    GROUP BY metodo
  ) m;

  WITH ventas AS (
    SELECT fecha_recepcion AS fecha,
           count(*)::int AS count,
           ROUND(SUM(COALESCE(total, 0)), 2) AS total
    FROM public.pedidos
    WHERE estado IS DISTINCT FROM 'cancelado'
      AND fecha_recepcion BETWEEN p_desde AND p_hasta
    GROUP BY fecha_recepcion
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'fecha_recepcion', fecha,
        'count', count,
        'total', total
      )
      ORDER BY fecha
    ),
    '[]'::jsonb
  )
  INTO v_ventas
  FROM ventas;

  RETURN jsonb_build_object(
    'ventasPorDia', v_ventas,
    'cobradoPorDia', v_cobrado_dia,
    'cobradoPorMetodo', v_metodos,
    'totalVendido', v_total_vendido,
    'totalCobrado', v_total_cobrado,
    'saldoPendiente', v_saldo
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resumen_reporte_admin(DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resumen_reporte_admin(DATE, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resumen_reporte_admin(DATE, DATE) TO service_role;

NOTIFY pgrst, 'reload schema';
