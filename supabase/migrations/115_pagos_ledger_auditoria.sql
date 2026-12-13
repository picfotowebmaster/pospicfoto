-- =============================================
-- MIGRACIÓN 115: ledger append-only de pagos (F4-2, primer paso)
--
-- Las ediciones de pedido siguen borrando/reinsertando `pagos_pedido`, pero
-- ahora cada cambio (insert/update/delete) queda registrado de forma inmutable
-- en `pagos_pedido_historial`. Así se preserva la historia aunque la tabla
-- operativa cambie, y los reportes pueden auditar contra el ledger.
-- =============================================

CREATE TABLE IF NOT EXISTS public.pagos_pedido_historial (
  id              BIGSERIAL PRIMARY KEY,
  pago_id         UUID,
  pedido_id       UUID,
  operacion       TEXT NOT NULL CHECK (operacion IN ('insert', 'update', 'delete')),
  datos_anteriores JSONB,
  datos_nuevos    JSONB,
  usuario_id      UUID,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pagos_hist_pedido
  ON public.pagos_pedido_historial(pedido_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pagos_hist_pago
  ON public.pagos_pedido_historial(pago_id, created_at);

ALTER TABLE public.pagos_pedido_historial ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pagos_hist_select" ON public.pagos_pedido_historial;
CREATE POLICY "pagos_hist_select" ON public.pagos_pedido_historial
  FOR SELECT TO authenticated
  USING (COALESCE(public.rol_actual(), '') IN ('admin', 'superadmin', 'contador'));

-- No se permite modificar ni borrar el ledger desde la API.
REVOKE UPDATE, DELETE, INSERT ON public.pagos_pedido_historial FROM authenticated;
REVOKE UPDATE, DELETE, INSERT ON public.pagos_pedido_historial FROM anon;

-- Lectura para admins (authenticated) y para scripts con service role.
GRANT SELECT ON public.pagos_pedido_historial TO authenticated;
GRANT SELECT ON public.pagos_pedido_historial TO service_role;

CREATE OR REPLACE FUNCTION public.auditar_pago_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_usuario UUID;
BEGIN
  v_usuario := NULLIF(current_setting('app.usuario_id', true), '')::UUID;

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

DROP TRIGGER IF EXISTS trg_auditar_pago_pedido ON public.pagos_pedido;
CREATE TRIGGER trg_auditar_pago_pedido
  AFTER INSERT OR UPDATE OR DELETE ON public.pagos_pedido
  FOR EACH ROW EXECUTE FUNCTION public.auditar_pago_pedido();

NOTIFY pgrst, 'reload schema';
