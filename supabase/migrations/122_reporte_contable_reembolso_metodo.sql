-- =============================================
-- MIGRACIÓN 122: Reporte contable — incluye método del reembolso
--
-- Devuelve los pedidos relevantes del periodo (venta, saldo o reembolso en
-- rango, más pedidos con pagos cobrados en el rango) con sus pagos anidados.
-- Reemplaza las múltiples consultas paginadas del navegador y respeta RLS
-- (SECURITY INVOKER). El cliente conserva la agregación local como fallback.
-- =============================================

CREATE OR REPLACE FUNCTION public.reporte_contable_pedidos(
  p_desde DATE,
  p_hasta DATE,
  p_sucursal_id UUID DEFAULT NULL,
  p_marca_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH rango AS (
    SELECT
      (p_desde::timestamp AT TIME ZONE 'America/Mexico_City') AS inicio,
      ((p_hasta + 1)::timestamp AT TIME ZONE 'America/Mexico_City') AS fin
  ),
  ids_pagos AS (
    SELECT DISTINCT pp.pedido_id
    FROM public.pagos_pedido pp
    JOIN public.pedidos p ON p.id = pp.pedido_id
    CROSS JOIN rango r
    WHERE pp.cobrado_en >= r.inicio
      AND pp.cobrado_en < r.fin
      AND (p_sucursal_id IS NULL OR p.sucursal_id = p_sucursal_id)
      AND (p_marca_id IS NULL OR p.marca_id = p_marca_id)
  ),
  seleccion AS (
    SELECT
      p.id,
      p.numero_pedido,
      p.factura_numero,
      p.cliente_nombre,
      p.cliente_rfc,
      p.cajero_id,
      p.sucursal_id,
      p.marca_id,
      p.fecha_recepcion,
      p.estado,
      p.subtotal,
      p.iva_tasa,
      p.iva_monto,
      p.subtotal_neto,
      p.anticipo,
      p.total,
      p.metodo_pago,
      p.saldo_cobrado,
      p.saldo_metodo_pago,
      p.saldo_cobrado_en,
      p.saldo_cobrado_por,
      p.reembolso_estado,
      p.reembolso_monto,
      p.reembolso_metodo,
      p.reembolso_realizado_en,
      p.reembolso_realizado_por,
      p.factura_folio,
      p.factura_uuid,
      p.factura_estado,
      p.factura_fecha
    FROM public.pedidos p
    CROSS JOIN rango r
    LEFT JOIN ids_pagos ip ON ip.pedido_id = p.id
    WHERE (
        (p.fecha_recepcion BETWEEN p_desde AND p_hasta)
        OR (p.saldo_cobrado_en >= r.inicio AND p.saldo_cobrado_en < r.fin)
        OR (p.reembolso_realizado_en >= r.inicio AND p.reembolso_realizado_en < r.fin)
        OR ip.pedido_id IS NOT NULL
      )
      AND (p_sucursal_id IS NULL OR p.sucursal_id = p_sucursal_id)
      AND (p_marca_id IS NULL OR p.marca_id = p_marca_id)
    ORDER BY p.fecha_recepcion ASC, p.id ASC
  )
  SELECT COALESCE(
    jsonb_agg(
      to_jsonb(s) || jsonb_build_object(
        'pagos_pedido',
        COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'tipo', pp.tipo,
              'metodo_pago', pp.metodo_pago,
              'monto', pp.monto,
              'cobrado_por', pp.cobrado_por,
              'cobrado_en', pp.cobrado_en
            )
            ORDER BY pp.cobrado_en ASC NULLS LAST, pp.id ASC
          )
          FROM public.pagos_pedido pp
          WHERE pp.pedido_id = s.id
        ), '[]'::jsonb)
      )
      ORDER BY s.fecha_recepcion ASC, s.id ASC
    ),
    '[]'::jsonb
  )
  FROM seleccion s;
$$;

REVOKE ALL ON FUNCTION public.reporte_contable_pedidos(DATE, DATE, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reporte_contable_pedidos(DATE, DATE, UUID, UUID)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
