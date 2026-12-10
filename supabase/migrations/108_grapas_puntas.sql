-- =============================================
-- MIGRACIÓN 108: Catálogo "Grapas y Puntas"
--   - Crea la categoría Grapas y Puntas.
--   - Crea productos simples: 7 cajas individuales + 5 cartones/racks.
--   - Los cartones usan precio total (cajas x precio unitario del PDF).
--   - Registra el precio base de cada producto (valores_ids = '{}').
--   - Idempotente: no duplica productos ni sobreescribe precios existentes.
-- Precios en MXN, tomados del catálogo FrameX.
-- =============================================

-- 1. Categoría
INSERT INTO categorias (nombre, orden, activo)
SELECT 'Grapas y Puntas', 15, true
WHERE NOT EXISTS (
  SELECT 1 FROM categorias
  WHERE lower(trim(nombre)) = lower('Grapas y Puntas')
);

-- 2. Productos (ruta R1 por defecto)
INSERT INTO productos (categoria_id, nombre, ruta, orden, activo)
SELECT c.id, v.nombre, 'R1', v.orden, true
FROM categorias c
CROSS JOIN (VALUES
  ('Grapa Tapicera TF-7110S (caja 10,000 pzs)', 0),
  ('Caja de Clavillo F20 20mm (5,000 pzs)', 1),
  ('Grapa Encolada 7mm UNI #7mm (caja 4,300 pzs)', 2),
  ('Grapa Encolada 10mm UNI #10mm (caja 4,300 pzs)', 3),
  ('Grapa Encolada 12mm UNI #12mm (caja 4,300 pzs)', 4),
  ('Flexipuntas 15mm 15-0.35 (caja 10,000 pzs)', 5),
  ('Puntas Rígidas 16mm TS-D59 (caja 10,000 pzs)', 6),
  ('Cartón 18 cajas Grapa 7mm UNI #7mm', 7),
  ('Cartón 14 cajas Grapa 10mm UNI #10mm', 8),
  ('Cartón 12 cajas Grapa 12mm UNI #12mm', 9),
  ('Cartón 15 cajas Flexipuntas 15-0.35', 10),
  ('Cartón 15 cajas Puntas Rígidas TS-D59', 11)
) AS v(nombre, orden)
WHERE lower(trim(c.nombre)) = lower('Grapas y Puntas')
ON CONFLICT (categoria_id, nombre) DO NOTHING;

-- 3. Precios base
INSERT INTO producto_precios (producto_id, valores_ids, precio, activo, updated_at)
SELECT p.id, '{}'::uuid[], v.precio, true, now()
FROM (VALUES
  ('Grapa Tapicera TF-7110S (caja 10,000 pzs)', 200.00),
  ('Caja de Clavillo F20 20mm (5,000 pzs)', 200.00),
  ('Grapa Encolada 7mm UNI #7mm (caja 4,300 pzs)', 250.00),
  ('Grapa Encolada 10mm UNI #10mm (caja 4,300 pzs)', 250.00),
  ('Grapa Encolada 12mm UNI #12mm (caja 4,300 pzs)', 300.00),
  ('Flexipuntas 15mm 15-0.35 (caja 10,000 pzs)', 550.00),
  ('Puntas Rígidas 16mm TS-D59 (caja 10,000 pzs)', 650.00),
  ('Cartón 18 cajas Grapa 7mm UNI #7mm', 3600.00),
  ('Cartón 14 cajas Grapa 10mm UNI #10mm', 2800.00),
  ('Cartón 12 cajas Grapa 12mm UNI #12mm', 3000.00),
  ('Cartón 15 cajas Flexipuntas 15-0.35', 7425.00),
  ('Cartón 15 cajas Puntas Rígidas TS-D59', 8775.00)
) AS v(nombre, precio)
JOIN categorias c ON lower(trim(c.nombre)) = lower('Grapas y Puntas')
JOIN productos p ON p.categoria_id = c.id AND p.nombre = v.nombre
ON CONFLICT (producto_id, valores_ids) DO NOTHING;
