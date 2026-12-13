-- =============================================
-- MIGRACIÓN 118: el ledger de pagos registra al actor (remediación F4-2)
--
-- Hallazgo de auditoría: `auditar_pago_pedido` (115) solo leía
-- `app.usuario_id`, pero los flujos de pago (insert directo en pedidos.ts y el
-- RPC actualizar_pedido) no setean ese GUC, así que `usuario_id` quedaba NULL.
-- Los pagos se escriben desde el navegador autenticado, así que `auth.uid()`
-- está disponible como respaldo.
-- =============================================

CREATE OR REPLACE FUNCTION public.auditar_pago_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_usuario UUID;
BEGIN
  v_usuario := COALESCE(
    NULLIF(current_setting('app.usuario_id', true), '')::UUID,
    auth.uid()
  );

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.pagos_pedido_historial
      (pago_id, pedido_id, operacion, datos_anteriores, datos_nuevos, usuario_id)
    VALUES
      (NEW.id, NEW.pedido_id, 'insert', NULL, to_jsonb(NEW), v_usuario);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO public.pagos_pedido_historial
      (pago_id, pedido_id, operacion, datos_anteriores, datos_nuevos, usuario_id)
    VALUES
      (NEW.id, NEW.pedido_id, 'update', to_jsonb(OLD), to_jsonb(NEW), v_usuario);
    RETURN NEW;
  ELSE
    INSERT INTO public.pagos_pedido_historial
      (pago_id, pedido_id, operacion, datos_anteriores, datos_nuevos, usuario_id)
    VALUES
      (OLD.id, OLD.pedido_id, 'delete', to_jsonb(OLD), NULL, v_usuario);
    RETURN OLD;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
