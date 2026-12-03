-- =============================================
-- MIGRACIÓN 093: sesiones de caja por sucursal y día
--
-- Guarda el fondo inicial y el efectivo contado (arqueo) del día.
-- La apertura y el cierre pasan por RPC (ver migración 095); la
-- tabla solo permite lectura directa.
-- =============================================

CREATE TABLE IF NOT EXISTS public.caja_sesiones (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sucursal_id      UUID NOT NULL REFERENCES public.sucursales(id),
  fecha            DATE NOT NULL,
  fondo_inicial    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fondo_inicial >= 0),
  efectivo_contado NUMERIC(12,2) CHECK (efectivo_contado >= 0),
  estado           TEXT NOT NULL DEFAULT 'abierta'
                     CHECK (estado IN ('abierta', 'cerrada')),
  abierta_por      UUID REFERENCES public.profiles(id) DEFAULT auth.uid(),
  abierta_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  cerrada_por      UUID REFERENCES public.profiles(id),
  cerrada_en       TIMESTAMPTZ,
  notas            TEXT,
  UNIQUE (sucursal_id, fecha)
);

CREATE INDEX IF NOT EXISTS idx_caja_sesiones_sucursal_fecha
  ON public.caja_sesiones(sucursal_id, fecha);

ALTER TABLE public.caja_sesiones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "caja_sesiones_select" ON public.caja_sesiones;
CREATE POLICY "caja_sesiones_select" ON public.caja_sesiones
  FOR SELECT TO authenticated
  USING (
    public.rol_actual() IN ('admin', 'superadmin', 'contador')
    OR (
      public.rol_actual() = 'mostrador'
      AND sucursal_id = public.sucursal_actual()
    )
  );

GRANT SELECT ON public.caja_sesiones TO authenticated;
GRANT ALL ON public.caja_sesiones TO service_role;

NOTIFY pgrst, 'reload schema';
