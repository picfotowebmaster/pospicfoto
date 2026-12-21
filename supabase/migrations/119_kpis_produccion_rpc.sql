-- =============================================
-- MIGRACIÓN 119: KPIs de producción pre-agregados
--
-- Devuelve en una sola llamada los KPIs que consume /admin/reportes en lugar
-- de descargar pedidos y pedido_movimientos al navegador. Replica la lógica
-- de src/lib/utils/kpis.ts y src/lib/utils/pedido.ts (America/Mexico_City).
-- =============================================

CREATE OR REPLACE FUNCTION public.kpis_produccion_admin(p_dias INT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_dias       INT := GREATEST(COALESCE(p_dias, 1), 1);
  v_start      TIMESTAMPTZ := (
    (CURRENT_DATE - (GREATEST(COALESCE(p_dias, 1), 1) - 1))::timestamp
    AT TIME ZONE 'America/Mexico_City'
  );
  v_total      INT := 0;
  v_vencidos   INT := 0;
  v_retrabajos INT := 0;
  v_tiempos    JSONB := '[]'::jsonb;
  v_operarios  JSONB := '[]'::jsonb;
BEGIN
  SELECT
    COUNT(*)::int,
    COUNT(*) FILTER (
      WHERE (fecha_entrega + hora_entrega)
        < (now() AT TIME ZONE 'America/Mexico_City')
    )::int,
    COUNT(*) FILTER (
      WHERE COALESCE(requiere_correccion, false)
        OR btrim(COALESCE(motivo_correccion, '')) <> ''
    )::int
  INTO v_total, v_vencidos, v_retrabajos
  FROM public.pedidos
  WHERE created_at >= v_start;

  WITH movs AS (
    SELECT
      pedido_id,
      to_area,
      created_at,
      lead(created_at) OVER (
        PARTITION BY pedido_id
        ORDER BY created_at
      ) AS next_at
    FROM public.pedido_movimientos
    WHERE created_at >= v_start
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'area', area,
        'horas', horas,
        'muestras', muestras
      )
      ORDER BY horas DESC
    ),
    '[]'::jsonb
  )
  INTO v_tiempos
  FROM (
    SELECT
      to_area AS area,
      ROUND(
        (SUM(EXTRACT(EPOCH FROM (next_at - created_at))) / 3600.0 / COUNT(*))::numeric,
        4
      )::float8 AS horas,
      COUNT(*)::int AS muestras
    FROM movs
    WHERE next_at IS NOT NULL
      AND next_at >= created_at
    GROUP BY to_area
  ) t;

  WITH conteo AS (
    SELECT
      operador_id,
      COUNT(*)::int AS acciones
    FROM public.pedido_movimientos
    WHERE created_at >= v_start
      AND operador_id IS NOT NULL
    GROUP BY operador_id
    ORDER BY acciones DESC, operador_id
    LIMIT 8
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'operadorId', c.operador_id,
        'nombre', COALESCE(p.nombre, left(c.operador_id::text, 8)),
        'acciones', c.acciones
      )
      ORDER BY c.acciones DESC
    ),
    '[]'::jsonb
  )
  INTO v_operarios
  FROM conteo c
  LEFT JOIN public.profiles p ON p.id = c.operador_id;

  RETURN jsonb_build_object(
    'tiempoPorEtapa', v_tiempos,
    'total', v_total,
    'vencidos', v_vencidos,
    'porcentajeVencidos',
      CASE
        WHEN v_total > 0 THEN (v_vencidos::numeric * 100.0 / v_total)::float8
        ELSE 0
      END,
    'reTrabajos', v_retrabajos,
    'accionesPorOperario', v_operarios
  );
END;
$$;

REVOKE ALL ON FUNCTION public.kpis_produccion_admin(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.kpis_produccion_admin(INT)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
