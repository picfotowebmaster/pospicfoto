-- =============================================
-- MIGRACIÓN 107: Catálogo "Herrajes y Colgaderas"
--   - Crea la categoría Herrajes y Colgaderas.
--   - Crea productos simples (sin atributos de precio).
--   - Pieza y bolsa/mayoreo se registran como productos separados.
--   - Registra el precio base de cada producto (valores_ids = '{}').
--   - Idempotente: no duplica productos ni sobreescribe precios existentes.
-- Precios en MXN, tomados del catálogo FrameX.
-- =============================================

-- 1. Categoría
INSERT INTO categorias (nombre, orden, activo)
SELECT 'Herrajes y Colgaderas', 14, true
WHERE NOT EXISTS (
  SELECT 1 FROM categorias
  WHERE lower(trim(nombre)) = lower('Herrajes y Colgaderas')
);

-- 2. Productos (ruta R1 por defecto)
INSERT INTO productos (categoria_id, nombre, ruta, orden, activo)
SELECT c.id, v.nombre, 'R1', v.orden, true
FROM categorias c
CROSS JOIN (VALUES
  ('Caimán de Bisagra de Presión TS-K096 (pza)', 0),
  ('Bisagra de Golpe Negra 3cm (pza)', 1),
  ('Caimán Chico de Golpe TS-K071 (pza)', 2),
  ('Caimán Chico TS-K068 (pza)', 3),
  ('Caimán Grande de Golpe TS-K081 (pza)', 4),
  ('Caimán Grande TS-K067 (pza)', 5),
  ('Colgadera de Metal TS-K007 (pza)', 6),
  ('Chapetón Chico', 7),
  ('Chapetón Mediano', 8),
  ('Chapetón Grande', 9),
  ('Caimán Chico de Golpe TS-K071 (bolsa 1000 pzs)', 10),
  ('Caimán Chico TS-K068 (bolsa 1000 pzs)', 11),
  ('Caimán Grande de Golpe TS-K081 (bolsa 500 pzs)', 12),
  ('Caimán Grande TS-K067 (bolsa 400 pzs)', 13),
  ('Colgadera de Metal TS-K007 (bolsa 100 pzs)', 14)
) AS v(nombre, orden)
WHERE lower(trim(c.nombre)) = lower('Herrajes y Colgaderas')
ON CONFLICT (categoria_id, nombre) DO NOTHING;

-- 3. Precios base
INSERT INTO producto_precios (producto_id, valores_ids, precio, activo, updated_at)
SELECT p.id, '{}'::uuid[], v.precio, true, now()
FROM (VALUES
  ('Caimán de Bisagra de Presión TS-K096 (pza)', 3.50),
  ('Bisagra de Golpe Negra 3cm (pza)', 3.50),
  ('Caimán Chico de Golpe TS-K071 (pza)', 1.50),
  ('Caimán Chico TS-K068 (pza)', 1.50),
  ('Caimán Grande de Golpe TS-K081 (pza)', 2.50),
  ('Caimán Grande TS-K067 (pza)', 3.00),
  ('Colgadera de Metal TS-K007 (pza)', 3.50),
  ('Chapetón Chico', 36.00),
  ('Chapetón Mediano', 45.00),
  ('Chapetón Grande', 60.00),
  ('Caimán Chico de Golpe TS-K071 (bolsa 1000 pzs)', 510.00),
  ('Caimán Chico TS-K068 (bolsa 1000 pzs)', 600.00),
  ('Caimán Grande de Golpe TS-K081 (bolsa 500 pzs)', 600.00),
  ('Caimán Grande TS-K067 (bolsa 400 pzs)', 600.00),
  ('Colgadera de Metal TS-K007 (bolsa 100 pzs)', 250.00)
) AS v(nombre, precio)
JOIN categorias c ON lower(trim(c.nombre)) = lower('Herrajes y Colgaderas')
JOIN productos p ON p.categoria_id = c.id AND p.nombre = v.nombre
ON CONFLICT (producto_id, valores_ids) DO NOTHING;
