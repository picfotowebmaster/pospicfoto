-- =============================================
-- MIGRACIÓN 110: Catálogo "Laminadoras"
--   - Crea la categoría Laminadoras.
--   - Crea productos simples: laminadoras manuales y eléctricas.
--   - Registra el precio base de cada producto (valores_ids = '{}').
--   - Idempotente: no duplica productos ni sobreescribe precios existentes.
-- Precios en MXN, tomados del catálogo FrameX.
-- =============================================

-- 1. Categoría
INSERT INTO categorias (nombre, orden, activo)
SELECT 'Laminadoras', 17, true
WHERE NOT EXISTS (
  SELECT 1 FROM categorias
  WHERE lower(trim(nombre)) = lower('Laminadoras')
);

-- 2. Productos (ruta R1 por defecto)
INSERT INTO productos (categoria_id, nombre, ruta, orden, activo)
SELECT c.id, v.nombre, 'R1', v.orden, true
FROM categorias c
CROSS JOIN (VALUES
  ('Laminadora Manual LBS750', 0),
  ('Laminadora Manual TSS-1300', 1),
  ('Laminadora Eléctrica TSD-1300', 2),
  ('Laminadora Eléctrica en Frío TSD-650', 3),
  ('Laminadora Eléctrica en Frío TSD-1100', 4)
) AS v(nombre, orden)
WHERE lower(trim(c.nombre)) = lower('Laminadoras')
ON CONFLICT (categoria_id, nombre) DO NOTHING;

-- 3. Precios base
INSERT INTO producto_precios (producto_id, valores_ids, precio, activo, updated_at)
SELECT p.id, '{}'::uuid[], v.precio, true, now()
FROM (VALUES
  ('Laminadora Manual LBS750', 3200.00),
  ('Laminadora Manual TSS-1300', 15490.00),
  ('Laminadora Eléctrica TSD-1300', 16500.00),
  ('Laminadora Eléctrica en Frío TSD-650', 18000.00),
  ('Laminadora Eléctrica en Frío TSD-1100', 20800.00)
) AS v(nombre, precio)
JOIN categorias c ON lower(trim(c.nombre)) = lower('Laminadoras')
JOIN productos p ON p.categoria_id = c.id AND p.nombre = v.nombre
ON CONFLICT (producto_id, valores_ids) DO NOTHING;
