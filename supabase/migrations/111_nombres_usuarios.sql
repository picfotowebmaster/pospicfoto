-- =============================================
-- MIGRACIÓN 111: Nombres de usuarios por IDs
-- Permite resolver el nombre de cobradores/vendedores que no
-- pertenecen a la sucursal/marca del filtro (p. ej. reportes
-- restringidos a mostrador) sin exponer todo el directorio.
-- =============================================

CREATE OR REPLACE FUNCTION public.nombres_usuarios(
  p_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  nombre TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT
    p.id,
    COALESCE(NULLIF(trim(p.nombre), ''), u.email, 'Sin nombre')::text AS nombre
  FROM profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE p_ids IS NULL OR p.id = ANY(p_ids);
$$;

REVOKE ALL ON FUNCTION public.nombres_usuarios(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.nombres_usuarios(UUID[]) TO authenticated;
