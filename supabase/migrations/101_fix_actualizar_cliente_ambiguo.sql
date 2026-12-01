-- =============================================
-- MIGRACIÓN 101: corrige ambigüedad en actualizar_cliente
--
-- Error: "column reference \"id\" is ambiguous" al editar un
-- cliente desde el panel de administración.
--
-- Causa: la función declara RETURNS TABLE (id, nombre, ...), por
-- lo que `id` existe como variable PL/pgSQL. La comprobación de
-- permisos usaba `WHERE id = auth.uid()` sin calificar y colisionaba
-- con esa variable.
--
-- Se reemplaza la definición de la migración 061 calificando la
-- columna `profiles.id`. No cambia la lógica ni los permisos.
-- =============================================

CREATE OR REPLACE FUNCTION public.actualizar_cliente(
  p_id UUID,
  p_nombre TEXT,
  p_telefono TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_notas TEXT DEFAULT NULL,
  p_rfc TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  nombre TEXT,
  telefono TEXT,
  email TEXT,
  notas TEXT,
  rfc TEXT,
  last_order_at TIMESTAMPTZ,
  pedidos_count INTEGER,
  total_gastado NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_nombre TEXT := trim(COALESCE(p_nombre, ''));
  v_telefono TEXT := NULLIF(trim(COALESCE(p_telefono, '')), '');
  v_email TEXT := NULLIF(lower(trim(COALESCE(p_email, ''))), '');
  v_notas TEXT := NULLIF(trim(COALESCE(p_notas, '')), '');
  v_rfc TEXT := NULLIF(upper(trim(COALESCE(p_rfc, ''))), '');
  v_telefono_normalizado TEXT := public.normalizar_telefono_cliente(p_telefono);
  v_conflicto UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles pr
    WHERE pr.id = auth.uid()
      AND pr.rol IN ('admin', 'superadmin')
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF v_nombre = '' THEN
    RAISE EXCEPTION 'El nombre del cliente es obligatorio';
  END IF;

  IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'El correo electrónico no es válido';
  END IF;

  IF v_telefono_normalizado <> '' THEN
    SELECT c.id INTO v_conflicto
    FROM clientes c
    WHERE c.telefono_normalizado = v_telefono_normalizado
      AND c.id <> p_id
    LIMIT 1;

    IF v_conflicto IS NOT NULL THEN
      RAISE EXCEPTION 'Ya existe otro cliente con ese teléfono';
    END IF;
  END IF;

  UPDATE clientes c
  SET
    nombre = v_nombre,
    telefono = v_telefono,
    email = v_email,
    notas = v_notas,
    rfc = v_rfc
  WHERE c.id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente no encontrado';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.nombre,
    c.telefono,
    c.email,
    c.notas,
    c.rfc,
    c.last_order_at,
    c.pedidos_count,
    c.total_gastado
  FROM clientes c
  WHERE c.id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.actualizar_cliente(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.actualizar_cliente(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
