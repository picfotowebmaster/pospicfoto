-- =============================================
-- MIGRACIÓN 102: edición de pedido atómica
--
-- Problema: `actualizarPedido` hacía UPDATE del encabezado, luego
-- reemplazaba pagos y por último borraba/reinsertaba el detalle en
-- pasos separados. Si el DELETE de `detalle_pedidos` fallaba (por
-- permisos faltantes: el GRANT UPDATE/DELETE solo existía en la
-- migración 005), el pedido quedaba actualizado pero sus líneas no,
-- sin mostrar error al usuario.
--
-- Solución:
--   1. Restaura (idempotente) los GRANT y las políticas RLS de
--      UPDATE/DELETE sobre detalle_pedidos.
--   2. Reemplaza todo el guardado por una función SECURITY DEFINER
--      transaccional: encabezado + anticipo + líneas. Si algo falla,
--      no se aplica nada y el error se propaga al cliente.
-- =============================================

-- =============================================
-- 1. Permisos y RLS de detalle_pedidos
-- =============================================
GRANT UPDATE, DELETE ON public.detalle_pedidos TO authenticated;

DROP POLICY IF EXISTS "Detalle pedidos actualizable por admin/mostrador" ON public.detalle_pedidos;
CREATE POLICY "Detalle pedidos actualizable por admin/mostrador" ON public.detalle_pedidos
  FOR UPDATE TO authenticated
  USING (
    public.rol_actual() IN ('mostrador', 'admin', 'superadmin')
    AND public.puede_ver_pedido(detalle_pedidos.pedido_id)
  );

DROP POLICY IF EXISTS "Detalle pedidos eliminable por admin/mostrador" ON public.detalle_pedidos;
CREATE POLICY "Detalle pedidos eliminable por admin/mostrador" ON public.detalle_pedidos
  FOR DELETE TO authenticated
  USING (
    public.rol_actual() IN ('mostrador', 'admin', 'superadmin')
    AND public.puede_ver_pedido(detalle_pedidos.pedido_id)
  );

-- =============================================
-- 2. Guardado atómico del pedido
-- =============================================
CREATE OR REPLACE FUNCTION public.actualizar_pedido(
  p_pedido_id UUID,
  p_pedido JSONB,
  p_lineas JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pedido public.pedidos%ROWTYPE;
  v_anticipo NUMERIC(12,2);
  v_metodo public.metodo_pago_enum;
  v_cobrado_en TIMESTAMPTZ;
  v_cobrado_por UUID;
BEGIN
  IF NOT (
    public.rol_actual() IN ('mostrador', 'admin', 'superadmin')
    AND public.puede_ver_pedido(p_pedido_id)
  ) THEN
    RAISE EXCEPTION 'No autorizado para editar este pedido';
  END IF;

  SELECT * INTO v_pedido
  FROM public.pedidos
  WHERE id = p_pedido_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  UPDATE public.pedidos
  SET
    cliente_nombre = COALESCE(
      NULLIF(btrim(p_pedido->>'cliente_nombre'), ''),
      v_pedido.cliente_nombre
    ),
    cliente_telefono = NULLIF(btrim(COALESCE(p_pedido->>'cliente_telefono', '')), ''),
    cliente_email = NULLIF(btrim(COALESCE(p_pedido->>'cliente_email', '')), ''),
    fecha_entrega = COALESCE(
      (NULLIF(p_pedido->>'fecha_entrega', ''))::date,
      v_pedido.fecha_entrega
    ),
    hora_entrega = COALESCE(
      (NULLIF(p_pedido->>'hora_entrega', ''))::time,
      v_pedido.hora_entrega
    ),
    requiere_correccion = COALESCE(
      (p_pedido->>'requiere_correccion')::boolean,
      v_pedido.requiere_correccion
    ),
    subtotal = COALESCE((p_pedido->>'subtotal')::numeric, v_pedido.subtotal),
    anticipo = COALESCE((p_pedido->>'anticipo')::numeric, v_pedido.anticipo),
    total = COALESCE((p_pedido->>'total')::numeric, v_pedido.total),
    metodo_pago = COALESCE(
      (NULLIF(p_pedido->>'metodo_pago', ''))::public.metodo_pago_enum,
      v_pedido.metodo_pago
    ),
    ruta = COALESCE(NULLIF(p_pedido->>'ruta', ''), v_pedido.ruta)
  WHERE id = p_pedido_id;

  -- Anticipo: conserva la fecha y el cobrador originales.
  v_anticipo := ROUND(
    COALESCE((p_pedido->>'anticipo')::numeric, v_pedido.anticipo, 0),
    2
  );
  v_metodo := COALESCE(
    (NULLIF(p_pedido->>'metodo_pago', ''))::public.metodo_pago_enum,
    v_pedido.metodo_pago,
    'Efectivo'::public.metodo_pago_enum
  );

  SELECT cobrado_en, cobrado_por
  INTO v_cobrado_en, v_cobrado_por
  FROM public.pagos_pedido
  WHERE pedido_id = p_pedido_id AND tipo = 'anticipo'
  ORDER BY cobrado_en ASC
  LIMIT 1;

  DELETE FROM public.pagos_pedido
  WHERE pedido_id = p_pedido_id AND tipo = 'anticipo';

  IF v_anticipo > 0.01 THEN
    INSERT INTO public.pagos_pedido (
      pedido_id, tipo, metodo_pago, monto, cobrado_por, cobrado_en
    )
    VALUES (
      p_pedido_id,
      'anticipo',
      v_metodo,
      v_anticipo,
      COALESCE(v_cobrado_por, auth.uid()),
      COALESCE(v_cobrado_en, now())
    );
  END IF;

  -- Reemplazo de líneas dentro de la misma transacción.
  DELETE FROM public.detalle_pedidos WHERE pedido_id = p_pedido_id;

  INSERT INTO public.detalle_pedidos (
    pedido_id, producto_nombre, cantidad, precio_unitario, precio_lista,
    descuento_id, descuento_nombre, descuento_tipo, descuento_valor,
    descuento_monto, importe_linea, atributos, categoria_id, producto_id
  )
  SELECT
    p_pedido_id,
    COALESCE(NULLIF(elem->>'producto_nombre', ''), 'Producto'),
    GREATEST(COALESCE((elem->>'cantidad')::int, 1), 1),
    COALESCE((elem->>'precio_unitario')::numeric, 0),
    (elem->>'precio_lista')::numeric,
    CASE WHEN tiene_descuento THEN NULLIF(elem->>'descuento_id', '')::uuid ELSE NULL END,
    CASE WHEN tiene_descuento THEN elem->>'descuento_nombre' ELSE NULL END,
    CASE WHEN tiene_descuento THEN elem->>'descuento_tipo' ELSE NULL END,
    CASE WHEN tiene_descuento THEN (elem->>'descuento_valor')::numeric ELSE NULL END,
    CASE WHEN tiene_descuento THEN (elem->>'descuento_monto')::numeric ELSE NULL END,
    GREATEST(COALESCE((elem->>'cantidad')::int, 1), 1)
      * COALESCE((elem->>'precio_unitario')::numeric, 0),
    COALESCE(elem->'atributos', '{}'::jsonb),
    NULLIF(elem->>'categoria_id', '')::uuid,
    NULLIF(elem->>'producto_id', '')::uuid
  FROM (
    SELECT
      elem,
      COALESCE((elem->>'descuento_monto')::numeric, 0) > 0 AS tiene_descuento
    FROM jsonb_array_elements(COALESCE(p_lineas, '[]'::jsonb)) AS t(elem)
  ) AS filas;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.actualizar_pedido(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.actualizar_pedido(UUID, JSONB, JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
