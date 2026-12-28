-- =============================================
-- MIGRACIÓN 124: control de concurrencia y refacturación de facturas
--   - Bloqueo de intentos de facturación en proceso.
--   - Historial mínimo de la factura previa cuando un pedido se vuelve a facturar.
--   - Evita facturas globales duplicadas para la misma entidad y periodo.
--
-- Antes de aplicar en producción, verificar que no existan duplicados activos:
--   SELECT entidad_emisora_id, periodo, COUNT(*)
--   FROM facturas_globales
--   WHERE estado IN ('procesando', 'pendiente', 'emitida', 'cancelacion_pendiente', 'revision')
--   GROUP BY entidad_emisora_id, periodo
--   HAVING COUNT(*) > 1;
-- =============================================

ALTER TABLE pedidos
  ADD COLUMN IF NOT EXISTS factura_procesando_desde TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS factura_anterior_uuid TEXT,
  ADD COLUMN IF NOT EXISTS factura_anterior_serie TEXT,
  ADD COLUMN IF NOT EXISTS factura_anterior_folio TEXT;

CREATE INDEX IF NOT EXISTS idx_pedidos_factura_procesando
  ON pedidos(factura_procesando_desde)
  WHERE factura_estado = 'procesando';

-- Libera intentos que hayan quedado bloqueados antes de esta migración.
UPDATE pedidos
SET factura_estado = CASE
      WHEN factura_uuid IS NULL THEN 'error'
      ELSE factura_estado
    END,
    factura_error = COALESCE(
      factura_error,
      'El intento de facturación anterior se interrumpió. Puedes reintentarlo.'
    ),
    factura_procesando_desde = NULL
WHERE factura_estado = 'procesando';

-- Reclama de forma atómica todos los pedidos de una factura.
-- Devuelve los IDs reclamados solo si todos están disponibles; si alguno
-- está en proceso o ya facturado, no reclama ninguno.
CREATE OR REPLACE FUNCTION public.reclamar_factura_pedidos(p_ids UUID[])
RETURNS TABLE (id UUID) AS $$
DECLARE
  v_total INT;
  v_disponibles INT;
BEGIN
  IF p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  SELECT COUNT(DISTINCT x.id) INTO v_total
  FROM unnest(p_ids) AS x(id);

  PERFORM p.id
  FROM pedidos p
  WHERE p.id = ANY(p_ids)
  FOR UPDATE;

  SELECT COUNT(DISTINCT p.id) INTO v_disponibles
  FROM pedidos p
  WHERE p.id = ANY(p_ids)
    AND (
      (
        p.factura_uuid IS NULL
        AND (
          p.factura_estado IS NULL
          OR p.factura_estado = 'error'
          OR (
            p.factura_estado = 'procesando'
            AND (
              p.factura_procesando_desde IS NULL
              OR p.factura_procesando_desde < now() - interval '10 minutes'
            )
          )
        )
      )
      OR p.factura_estado = 'cancelada'
    );

  IF v_disponibles <> v_total THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE pedidos p
  SET factura_anterior_uuid = CASE
        WHEN p.factura_estado = 'cancelada'
          THEN COALESCE(p.factura_uuid, p.factura_anterior_uuid)
        ELSE p.factura_anterior_uuid
      END,
      factura_anterior_serie = CASE
        WHEN p.factura_estado = 'cancelada'
          THEN COALESCE(p.factura_serie, p.factura_anterior_serie)
        ELSE p.factura_anterior_serie
      END,
      factura_anterior_folio = CASE
        WHEN p.factura_estado = 'cancelada'
          THEN COALESCE(p.factura_folio, p.factura_anterior_folio)
        ELSE p.factura_anterior_folio
      END,
      factura_uuid = CASE
        WHEN p.factura_estado = 'cancelada' THEN NULL
        ELSE p.factura_uuid
      END,
      factura_serie = CASE
        WHEN p.factura_estado = 'cancelada' THEN NULL
        ELSE p.factura_serie
      END,
      factura_folio = CASE
        WHEN p.factura_estado = 'cancelada' THEN NULL
        ELSE p.factura_folio
      END,
      factura_xml_url = CASE
        WHEN p.factura_estado = 'cancelada' THEN NULL
        ELSE p.factura_xml_url
      END,
      factura_pdf_url = CASE
        WHEN p.factura_estado = 'cancelada' THEN NULL
        ELSE p.factura_pdf_url
      END,
      factura_estado = 'procesando',
      factura_error = NULL,
      factura_procesando_desde = now(),
      updated_at = now()
  WHERE p.id = ANY(p_ids)
  RETURNING p.id;
END;
$$ LANGUAGE plpgsql;

REVOKE ALL ON FUNCTION public.reclamar_factura_pedidos(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reclamar_factura_pedidos(UUID[]) TO service_role;

-- Una sola factura global activa por entidad y periodo.
CREATE UNIQUE INDEX IF NOT EXISTS uq_facturas_globales_activa
  ON facturas_globales (entidad_emisora_id, periodo)
  WHERE estado IN ('procesando', 'pendiente', 'emitida', 'cancelacion_pendiente', 'revision');
