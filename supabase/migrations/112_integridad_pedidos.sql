-- =============================================
-- MIGRACIÓN 112: integridad de líneas/totales y captura de precios
--
-- Fase 1 (frenar datos malos nuevos):
--   1. Normaliza cada línea: cantidad >= 1, importe_linea = ROUND(cantidad * precio_unitario, 2).
--      Para líneas con descuento, recalcula el precio final en servidor
--      (precio_unitario = precio_lista - descuento_monto) en lugar de confiar en el cliente.
--   2. Recalcula pedidos.subtotal/total desde las líneas en cada cambio, de modo que
--      el encabezado nunca dependa de los números enviados por el navegador.
--   3. Endurece guardar_precios_producto: rechaza precios <= 0 y agrega un token
--      de concurrencia (p_esperado) para evitar que dos admins se pisen.
--
-- Las CHECK se agregan NOT VALID para no reescribir histórico; sí se aplican a
-- filas nuevas y actualizadas (las que pasan por el trigger quedan coherentes).
-- =============================================

-- =============================================
-- 1. Normalización de líneas
-- =============================================
CREATE OR REPLACE FUNCTION public.normalizar_detalle_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.cantidad := GREATEST(COALESCE(NEW.cantidad, 1), 1);

  IF NEW.precio_unitario IS NULL THEN
    NEW.precio_unitario := 0;
  END IF;
  NEW.precio_unitario := ROUND(NEW.precio_unitario, 2);

  -- Línea con descuento: el precio final se deriva del precio de lista y el monto
  -- del descuento. Evita que un cliente/bug envíe un precio final arbitrario.
  IF COALESCE(NEW.descuento_monto, 0) > 0 AND NEW.precio_lista IS NOT NULL THEN
    NEW.precio_unitario := ROUND(GREATEST(NEW.precio_lista - NEW.descuento_monto, 0), 2);
  END IF;

  NEW.importe_linea := ROUND(NEW.cantidad * NEW.precio_unitario, 2);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalizar_detalle_pedido ON public.detalle_pedidos;
CREATE TRIGGER trg_normalizar_detalle_pedido
  BEFORE INSERT OR UPDATE ON public.detalle_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.normalizar_detalle_pedido();

-- Constraints (NOT VALID: no validan histórico, sí nuevas escrituras)
ALTER TABLE public.detalle_pedidos
  DROP CONSTRAINT IF EXISTS detalle_cantidad_positiva,
  DROP CONSTRAINT IF EXISTS detalle_precio_no_negativo,
  DROP CONSTRAINT IF EXISTS detalle_importe_coherente;

ALTER TABLE public.detalle_pedidos
  ADD CONSTRAINT detalle_cantidad_positiva CHECK (cantidad >= 1) NOT VALID,
  ADD CONSTRAINT detalle_precio_no_negativo CHECK (precio_unitario >= 0) NOT VALID,
  ADD CONSTRAINT detalle_importe_coherente
    CHECK (importe_linea = ROUND(cantidad * precio_unitario, 2)) NOT VALID;

-- =============================================
-- 2. Recalcular totales del pedido desde las líneas
-- =============================================
CREATE OR REPLACE FUNCTION public.recalcular_totales_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_pedido_id := OLD.pedido_id;
  ELSE
    v_pedido_id := NEW.pedido_id;
  END IF;

  IF v_pedido_id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.pedidos p
  SET subtotal = s.total,
      total = s.total
  FROM (
    SELECT COALESCE(SUM(d.importe_linea), 0) AS total
    FROM public.detalle_pedidos d
    WHERE d.pedido_id = v_pedido_id
  ) s
  WHERE p.id = v_pedido_id;

  -- Si una línea cambió de pedido, recalcula también el pedido anterior.
  IF TG_OP = 'UPDATE' AND NEW.pedido_id IS DISTINCT FROM OLD.pedido_id THEN
    UPDATE public.pedidos p
    SET subtotal = s.total,
        total = s.total
    FROM (
      SELECT COALESCE(SUM(d.importe_linea), 0) AS total
      FROM public.detalle_pedidos d
      WHERE d.pedido_id = OLD.pedido_id
    ) s
    WHERE p.id = OLD.pedido_id;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_recalcular_totales_pedido ON public.detalle_pedidos;
CREATE TRIGGER trg_recalcular_totales_pedido
  AFTER INSERT OR UPDATE OR DELETE ON public.detalle_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.recalcular_totales_pedido();

-- =============================================
-- 3. guardar_precios_producto: precios > 0 + concurrencia
--    Se reemplaza la firma (se agrega p_esperado con DEFAULT) para conservar
--    compatibilidad con llamadas de 4 argumentos.
-- =============================================
DROP FUNCTION IF EXISTS public.guardar_precios_producto(UUID, UUID[], JSONB, UUID);

CREATE OR REPLACE FUNCTION public.guardar_precios_producto(
  p_producto_id UUID,
  p_atributos_precio UUID[],
  p_precios JSONB,
  p_usuario_id UUID DEFAULT NULL,
  p_esperado JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attr_count INT;
  v_insertados INT := 0;
  v_eliminados INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM productos WHERE id = p_producto_id) THEN
    RAISE EXCEPTION 'Producto no encontrado';
  END IF;

  IF p_atributos_precio IS NULL THEN
    p_atributos_precio := ARRAY[]::UUID[];
  END IF;

  p_atributos_precio := ARRAY(
    SELECT DISTINCT valor
    FROM unnest(p_atributos_precio) AS t(valor)
    ORDER BY valor
  );

  IF EXISTS (
    SELECT 1
    FROM unnest(p_atributos_precio) AS x(atributo_id)
    WHERE NOT EXISTS (
      SELECT 1
      FROM producto_atributos pa
      WHERE pa.producto_id = p_producto_id
        AND pa.atributo_id = x.atributo_id
    )
  ) THEN
    RAISE EXCEPTION 'Atributo de precio no pertenece al producto';
  END IF;

  -- Los precios se guardan con el usuario que hizo el cambio.
  PERFORM set_config('app.usuario_id', COALESCE(p_usuario_id::TEXT, ''), true);

  UPDATE producto_atributos pa
  SET afecta_precio = (pa.atributo_id = ANY(p_atributos_precio))
  WHERE pa.producto_id = p_producto_id;

  IF p_precios IS NULL THEN
    p_precios := '[]'::JSONB;
  END IF;

  IF jsonb_typeof(p_precios) <> 'array' THEN
    RAISE EXCEPTION 'Formato de precios inválido';
  END IF;

  v_attr_count := COALESCE(array_length(p_atributos_precio, 1), 0);

  CREATE TEMP TABLE IF NOT EXISTS _precios_nuevos (
    valores_ids UUID[] PRIMARY KEY,
    precio NUMERIC(12,2) NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE _precios_nuevos;

  INSERT INTO _precios_nuevos (valores_ids, precio)
  SELECT
    ARRAY(
      SELECT v
      FROM (
        SELECT DISTINCT t.valor::UUID AS v
        FROM unnest(
          ARRAY(
            SELECT jsonb_array_elements_text(n->'valores_ids')
          )
        ) AS t(valor)
      ) AS valores
      ORDER BY v::TEXT
    ),
    (n->>'precio')::NUMERIC
  FROM jsonb_array_elements(p_precios) AS n;

  IF (SELECT count(*) FROM _precios_nuevos) <> jsonb_array_length(p_precios) THEN
    RAISE EXCEPTION 'Variantes duplicadas';
  END IF;

  IF EXISTS (
    SELECT 1 FROM _precios_nuevos
    WHERE precio IS NULL OR precio <= 0
  ) THEN
    RAISE EXCEPTION 'Cada precio debe ser mayor a 0';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM _precios_nuevos n
    WHERE COALESCE(array_length(n.valores_ids, 1), 0) <> v_attr_count
  ) THEN
    RAISE EXCEPTION 'La variante no coincide con los atributos de precio';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM _precios_nuevos n
    CROSS JOIN LATERAL unnest(n.valores_ids) AS vid(valor_id)
    WHERE vid.valor_id NOT IN (
      SELECT pav.valor_id
      FROM producto_atributos pa
      JOIN producto_atributo_valores pav ON pav.producto_atributo_id = pa.id
      WHERE pa.producto_id = p_producto_id
    )
  ) THEN
    RAISE EXCEPTION 'Valor no permitido para el producto';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM _precios_nuevos n
    CROSS JOIN LATERAL unnest(n.valores_ids) AS vid(valor_id)
    JOIN atributo_valores av ON av.id = vid.valor_id
    WHERE NOT (av.atributo_id = ANY(p_atributos_precio))
  ) THEN
    RAISE EXCEPTION 'La variante contiene valores que no son de precio';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM _precios_nuevos n
    WHERE (
      SELECT count(DISTINCT av.atributo_id)
      FROM atributo_valores av
      WHERE av.id = ANY(n.valores_ids)
    ) <> v_attr_count
  ) THEN
    RAISE EXCEPTION 'La variante debe tener un valor por atributo de precio';
  END IF;

  -- Control de concurrencia optimista: si el cliente envía el conjunto de precios
  -- que cargó (p_esperado), comparamos contra el estado actual y rechazamos si
  -- otro usuario lo cambió mientras tanto.
  IF p_esperado IS NOT NULL THEN
    IF jsonb_typeof(p_esperado) <> 'array' THEN
      RAISE EXCEPTION 'Formato de precios esperados inválido';
    END IF;

    CREATE TEMP TABLE IF NOT EXISTS _precios_esperados (
      firma TEXT,
      precio NUMERIC(12,2) NOT NULL
    ) ON COMMIT DROP;
    TRUNCATE _precios_esperados;

    INSERT INTO _precios_esperados (firma, precio)
    SELECT
      ARRAY(
        SELECT v
        FROM (
          SELECT DISTINCT t.valor::UUID AS v
          FROM unnest(
            ARRAY(
              SELECT jsonb_array_elements_text(e->'valores_ids')
            )
          ) AS t(valor)
        ) AS valores
        ORDER BY v::TEXT
      )::TEXT,
      (e->>'precio')::NUMERIC
    FROM jsonb_array_elements(p_esperado) AS e;

    CREATE TEMP TABLE IF NOT EXISTS _precios_actuales (
      firma TEXT,
      precio NUMERIC(12,2) NOT NULL
    ) ON COMMIT DROP;
    TRUNCATE _precios_actuales;

    INSERT INTO _precios_actuales (firma, precio)
    SELECT
      ARRAY(
        SELECT v
        FROM (
          SELECT DISTINCT t.v AS v
          FROM unnest(pp.valores_ids) AS t(v)
        ) AS valores
        ORDER BY v::TEXT
      )::TEXT,
      pp.precio
    FROM producto_precios pp
    WHERE pp.producto_id = p_producto_id
      AND pp.activo;

    IF EXISTS (
      SELECT firma, precio FROM _precios_actuales
      EXCEPT
      SELECT firma, precio FROM _precios_esperados
    ) OR EXISTS (
      SELECT firma, precio FROM _precios_esperados
      EXCEPT
      SELECT firma, precio FROM _precios_actuales
    ) THEN
      RAISE EXCEPTION 'Los precios fueron modificados por otro usuario. Recarga e intenta de nuevo.';
    END IF;
  END IF;

  DELETE FROM producto_precios pp
  WHERE pp.producto_id = p_producto_id
    AND NOT EXISTS (
      SELECT 1 FROM _precios_nuevos n
      WHERE n.valores_ids = pp.valores_ids
    );
  GET DIAGNOSTICS v_eliminados = ROW_COUNT;

  INSERT INTO producto_precios (producto_id, valores_ids, precio, updated_at)
  SELECT p_producto_id, n.valores_ids, n.precio, now()
  FROM _precios_nuevos n
  ON CONFLICT (producto_id, valores_ids) DO UPDATE
    SET precio = EXCLUDED.precio,
        activo = true,
        updated_at = now()
    WHERE producto_precios.precio IS DISTINCT FROM EXCLUDED.precio
       OR producto_precios.activo IS DISTINCT FROM true;
  GET DIAGNOSTICS v_insertados = ROW_COUNT;

  RETURN jsonb_build_object(
    'insertados', v_insertados,
    'eliminados', v_eliminados
  );
END;
$$;

REVOKE ALL ON FUNCTION public.guardar_precios_producto(UUID, UUID[], JSONB, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guardar_precios_producto(UUID, UUID[], JSONB, UUID, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
