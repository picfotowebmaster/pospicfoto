-- =============================================
-- MIGRACIÓN 117: métricas de egress por pantalla (F4-5)
--
-- El cliente mide el tamaño de las respuestas REST/RPC que consume cada
-- navegador y las envía en lote aquí (una fila por ruta cada ~15s).
-- El reporte diario se genera con `npm run reporte:egress`.
-- =============================================

CREATE TABLE IF NOT EXISTS public.egress_metricas (
  id          BIGSERIAL PRIMARY KEY,
  ruta        TEXT NOT NULL,
  bytes       BIGINT NOT NULL CHECK (bytes >= 0),
  requests    INTEGER NOT NULL CHECK (requests >= 0),
  usuario_id  UUID DEFAULT auth.uid(),
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_egress_creado
  ON public.egress_metricas(creado_en);
CREATE INDEX IF NOT EXISTS idx_egress_ruta
  ON public.egress_metricas(ruta, creado_en);

ALTER TABLE public.egress_metricas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "egress_insert_authenticated" ON public.egress_metricas;
CREATE POLICY "egress_insert_authenticated" ON public.egress_metricas
  FOR INSERT TO authenticated
  WITH CHECK (usuario_id = auth.uid());

DROP POLICY IF EXISTS "egress_select_admin" ON public.egress_metricas;
CREATE POLICY "egress_select_admin" ON public.egress_metricas
  FOR SELECT TO authenticated
  USING (COALESCE(public.rol_actual(), '') IN ('admin', 'superadmin', 'contador'));

GRANT INSERT, SELECT ON public.egress_metricas TO authenticated;
GRANT ALL ON public.egress_metricas TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.egress_metricas_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.egress_metricas_id_seq TO service_role;

NOTIFY pgrst, 'reload schema';
