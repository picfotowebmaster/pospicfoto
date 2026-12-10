-- =============================================
-- MIGRACIÓN 106: Catálogo "Herramientas"
--   - Crea la categoría Herramientas.
--   - Crea 9 productos simples (sin atributos de precio).
--   - Registra el precio base de cada producto (valores_ids = '{}').
--   - Idempotente: no duplica productos ni sobreescribe precios existentes.
-- Precios en MXN, tomados del catálogo FrameX.
-- =============================================

-- 1. Categoría
INSERT INTO categorias (nombre, orden, activo)
SELECT 'Herramientas', 13, true
WHERE NOT EXISTS (
  SELECT 1 FROM categorias
  WHERE lower(trim(nombre)) = lower('Herramientas')
);

-- 2. Productos (ruta R1 por defecto)
INSERT INTO productos (categoria_id, nombre, ruta, orden, activo)
SELECT c.id, v.nombre, 'R1', v.orden, true
FROM categorias c
CROSS JOIN (VALUES
  ('Pistola Manual para Flexipunta F15 Flex', 0),
  ('Pistola Neumática Flexipunta J520-C1', 1),
  ('Pistola Manual para Clavillo F18', 2),
  ('Pistola Engrapadora Neumática BFW05', 3),
  ('Pistola Manual para Puntilla Rígida TS-D60', 4),
  ('Pistola Manual para Bisagras', 5),
  ('Prensa Neumática para Bisagras', 6),
  ('Disco para Sierra TS-B03', 7),
  ('Disco para Sierra TS-B05', 8)
) AS v(nombre, orden)
WHERE lower(trim(c.nombre)) = lower('Herramientas')
ON CONFLICT (categoria_id, nombre) DO NOTHING;

-- 3. Precios base
INSERT INTO producto_precios (producto_id, valores_ids, precio, activo, updated_at)
SELECT p.id, '{}'::uuid[], v.precio, true, now()
FROM (VALUES
  ('Pistola Manual para Flexipunta F15 Flex', 1800.00),
  ('Pistola Neumática Flexipunta J520-C1', 1500.00),
  ('Pistola Manual para Clavillo F18', 1800.00),
  ('Pistola Engrapadora Neumática BFW05', 1900.00),
  ('Pistola Manual para Puntilla Rígida TS-D60', 1900.00),
  ('Pistola Manual para Bisagras', 2100.00),
  ('Prensa Neumática para Bisagras', 24000.00),
  ('Disco para Sierra TS-B03', 1800.00),
  ('Disco para Sierra TS-B05', 2800.00)
) AS v(nombre, precio)
JOIN categorias c ON lower(trim(c.nombre)) = lower('Herramientas')
JOIN productos p ON p.categoria_id = c.id AND p.nombre = v.nombre
ON CONFLICT (producto_id, valores_ids) DO NOTHING;
