-- =============================================
-- MIGRACIÓN 094: método del reembolso
--
-- Permite saber si un reembolso realizado salió de la caja en
-- efectivo (para restarlo del corte) o por otro medio.
-- Los reembolsos históricos quedan NULL: no se asume efectivo.
-- =============================================

ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS reembolso_metodo TEXT
  CHECK (reembolso_metodo IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Depósito'));

DROP FUNCTION IF EXISTS public.registrar_reembolso(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.registrar_reembolso(
  p_pedido_id UUID,
  p_notas TEXT DEFAULT NULL,
  p_metodo TEXT DEFAULT 'Efectivo'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rol TEXT;
  v_principal pedidos%ROWTYPE;
  v_clave TEXT;
  v_ids UUID[];
  v_actualizados INT;
  v_notas TEXT := NULLIF(trim(COALESCE(p_notas, '')), '');
  v_metodo TEXT := COALESCE(NULLIF(trim(p_metodo), ''), 'Efectivo');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT rol INTO v_rol FROM profiles WHERE id = v_uid;

  IF v_rol IS NULL OR v_rol NOT IN ('admin', 'superadmin') THEN
    RAISE EXCEPTION 'No autorizado para registrar reembolsos';
  END IF;

  IF v_metodo NOT IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Depósito') THEN
    RAISE EXCEPTION 'Método de reembolso inválido';
  END IF;

  SELECT * INTO v_principal FROM pedidos WHERE id = p_pedido_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  v_clave := COALESCE(
    NULLIF(v_principal.factura_numero, ''),
    NULLIF(v_principal.numero_pedido, ''),
    v_principal.id::text
  );

  SELECT array_agg(id) INTO v_ids
  FROM pedidos
  WHERE COALESCE(NULLIF(factura_numero, ''), NULLIF(numero_pedido, ''), id::text) = v_clave;

  UPDATE pedidos
  SET
    reembolso_estado = 'realizado',
    reembolso_metodo = v_metodo,
    reembolso_realizado_por = v_uid,
    reembolso_realizado_en = now(),
    cancelacion_notas = COALESCE(v_notas, cancelacion_notas)
  WHERE id = ANY(v_ids)
    AND reembolso_estado = 'pendiente';

  GET DIAGNOSTICS v_actualizados = ROW_COUNT;

  IF v_actualizados = 0 THEN
    RAISE EXCEPTION 'La venta no tiene un reembolso pendiente';
  END IF;

  RETURN jsonb_build_object('actualizados', v_actualizados);
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_reembolso(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_reembolso(UUID, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
