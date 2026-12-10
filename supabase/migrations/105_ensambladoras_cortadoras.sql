-- =============================================
-- MIGRACIÓN 105: Catálogo "Ensambladoras y Cortadoras"
--   - Crea la categoría Ensambladoras y Cortadoras.
--   - Crea 6 productos simples (sin atributos de precio).
--   - Registra el precio base de cada producto (valores_ids = '{}').
--   - Idempotente: no duplica productos ni sobreescribe precios existentes.
-- Precios en MXN, tomados del catálogo FrameX.
-- =============================================

-- 1. Categoría
INSERT INTO categorias (nombre, orden, activo)
SELECT 'Ensambladoras y Cortadoras', 12, true
WHERE NOT EXISTS (
  SELECT 1 FROM categorias
  WHERE lower(trim(nombre)) = lower('Ensambladoras y Cortadoras')
);

-- 2. Productos (ruta R1 por defecto)
INSERT INTO productos (categoria_id, nombre, ruta, orden, activo)
SELECT c.id, v.nombre, 'R1', v.orden, true
FROM categorias c
CROSS JOIN (VALUES
  ('Sierra Cortadora de Moldura TS J-04', 0),
  ('Sierra Cortadora de Moldura TS-J03', 1),
  ('Ensambladora Automática/Neumática TS-J 37 T', 2),
  ('Ensambladora Manual TS-J 19', 3),
  ('Plegadora Neumática', 4),
  ('Formadora Neumática', 5)
) AS v(nombre, orden)
WHERE lower(trim(c.nombre)) = lower('Ensambladoras y Cortadoras')
ON CONFLICT (categoria_id, nombre) DO NOTHING;

-- 3. Precios base
INSERT INTO producto_precios (producto_id, valores_ids, precio, activo, updated_at)
SELECT p.id, '{}'::uuid[], v.precio, true, now()
FROM (VALUES
  ('Sierra Cortadora de Moldura TS J-04', 33000.00),
  ('Sierra Cortadora de Moldura TS-J03', 55500.00),
  ('Ensambladora Automática/Neumática TS-J 37 T', 59000.00),
  ('Ensambladora Manual TS-J 19', 21000.00),
  ('Plegadora Neumática', 16000.00),
  ('Formadora Neumática', 16000.00)
) AS v(nombre, precio)
JOIN categorias c ON lower(trim(c.nombre)) = lower('Ensambladoras y Cortadoras')
JOIN productos p ON p.categoria_id = c.id AND p.nombre = v.nombre
ON CONFLICT (producto_id, valores_ids) DO NOTHING;
