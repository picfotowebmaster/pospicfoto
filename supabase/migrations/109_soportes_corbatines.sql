-- =============================================
-- MIGRACIÓN 109: Catálogo "Soportes y Corbatines"
--   - Crea la categoría Soportes y Corbatines.
--   - Crea productos simples (sin atributos de precio).
--   - Tamaños y colores se registran como productos separados.
--   - El paquete de 25 pzas usa precio total (25 x precio unitario del PDF).
--   - Registra el precio base de cada producto (valores_ids = '{}').
--   - Idempotente: no duplica productos ni sobreescribe precios existentes.
-- Precios en MXN, tomados del catálogo FrameX.
-- =============================================

-- 1. Categoría
INSERT INTO categorias (nombre, orden, activo)
SELECT 'Soportes y Corbatines', 16, true
WHERE NOT EXISTS (
  SELECT 1 FROM categorias
  WHERE lower(trim(nombre)) = lower('Soportes y Corbatines')
);

-- 2. Productos (ruta R1 por defecto)
INSERT INTO productos (categoria_id, nombre, ruta, orden, activo)
SELECT c.id, v.nombre, 'R1', v.orden, true
FROM categorias c
CROSS JOIN (VALUES
  ('Corbatín MDF 2.5mm 15cm', 0),
  ('Corbatín MDF 2.5mm 20cm', 1),
  ('Corbatín MDF 2.5mm 25cm', 2),
  ('Corbatín MDF 2.5mm 30cm', 3),
  ('Respaldo con Corbatín 4x6" 10x15cm (pza)', 4),
  ('Respaldo con Corbatín 5x7" 12.5x17.5cm (pza)', 5),
  ('Respaldo con Corbatín 6x8" 15x20cm (pza)', 6),
  ('Respaldo con Corbatín 8x10" 20x25cm (pza)', 7),
  ('Respaldo con Corbatín 8.5x11" 21.5x28cm (pza)', 8),
  ('Respaldo con Corbatín 11x14" 28x35cm (pza)', 9),
  ('Respaldo con Corbatín 4x6" 10x15cm (paquete 25 pzas)', 10),
  ('Respaldo con Corbatín 5x7" 12.5x17.5cm (paquete 25 pzas)', 11),
  ('Respaldo con Corbatín 6x8" 15x20cm (paquete 25 pzas)', 12),
  ('Respaldo con Corbatín 8x10" 20x25cm (paquete 25 pzas)', 13),
  ('Respaldo con Corbatín 8.5x11" 21.5x28cm (paquete 25 pzas)', 14),
  ('Respaldo con Corbatín 11x14" 28x35cm (paquete 25 pzas)', 15),
  ('Soporte Blanco Chico 9cm', 16),
  ('Soporte Negro Chico 9cm', 17),
  ('Soporte Blanco Grande 13cm', 18),
  ('Soporte Negro Grande 13cm', 19),
  ('Soporte Chico Metálico para Marco 9cm', 20),
  ('Soporte Grande Metálico para Marco 11.5cm', 21),
  ('Corbatín Plástico Negro Chico 13cm', 22),
  ('Corbatín Plástico Negro Grande 18cm', 23),
  ('Soporte Deluxe Chico Autoadhesivo 7" (17.5cm)', 24),
  ('Soporte Deluxe Grande Autoadhesivo 10" (25cm)', 25)
) AS v(nombre, orden)
WHERE lower(trim(c.nombre)) = lower('Soportes y Corbatines')
ON CONFLICT (categoria_id, nombre) DO NOTHING;

-- 3. Precios base
INSERT INTO producto_precios (producto_id, valores_ids, precio, activo, updated_at)
SELECT p.id, '{}'::uuid[], v.precio, true, now()
FROM (VALUES
  ('Corbatín MDF 2.5mm 15cm', 5.00),
  ('Corbatín MDF 2.5mm 20cm', 7.00),
  ('Corbatín MDF 2.5mm 25cm', 15.00),
  ('Corbatín MDF 2.5mm 30cm', 23.00),
  ('Respaldo con Corbatín 4x6" 10x15cm (pza)', 10.00),
  ('Respaldo con Corbatín 5x7" 12.5x17.5cm (pza)', 13.00),
  ('Respaldo con Corbatín 6x8" 15x20cm (pza)', 15.00),
  ('Respaldo con Corbatín 8x10" 20x25cm (pza)', 25.00),
  ('Respaldo con Corbatín 8.5x11" 21.5x28cm (pza)', 30.00),
  ('Respaldo con Corbatín 11x14" 28x35cm (pza)', 38.00),
  ('Respaldo con Corbatín 4x6" 10x15cm (paquete 25 pzas)', 200.00),
  ('Respaldo con Corbatín 5x7" 12.5x17.5cm (paquete 25 pzas)', 262.50),
  ('Respaldo con Corbatín 6x8" 15x20cm (paquete 25 pzas)', 300.00),
  ('Respaldo con Corbatín 8x10" 20x25cm (paquete 25 pzas)', 500.00),
  ('Respaldo con Corbatín 8.5x11" 21.5x28cm (paquete 25 pzas)', 675.00),
  ('Respaldo con Corbatín 11x14" 28x35cm (paquete 25 pzas)', 850.00),
  ('Soporte Blanco Chico 9cm', 3.50),
  ('Soporte Negro Chico 9cm', 3.50),
  ('Soporte Blanco Grande 13cm', 4.50),
  ('Soporte Negro Grande 13cm', 4.50),
  ('Soporte Chico Metálico para Marco 9cm', 12.00),
  ('Soporte Grande Metálico para Marco 11.5cm', 15.00),
  ('Corbatín Plástico Negro Chico 13cm', 10.00),
  ('Corbatín Plástico Negro Grande 18cm', 15.00),
  ('Soporte Deluxe Chico Autoadhesivo 7" (17.5cm)', 30.00),
  ('Soporte Deluxe Grande Autoadhesivo 10" (25cm)', 40.00)
) AS v(nombre, precio)
JOIN categorias c ON lower(trim(c.nombre)) = lower('Soportes y Corbatines')
JOIN productos p ON p.categoria_id = c.id AND p.nombre = v.nombre
ON CONFLICT (producto_id, valores_ids) DO NOTHING;
