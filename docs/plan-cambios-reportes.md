# Plan de cambios — Reportes y conciliación de efectivo

Fecha: 2026-12-12

## Plan A — Nombres en reportes contables

### Problema
En "Cobrado por cobrador" / "Ventas por vendedor" la fila muestra el nombre
con correo (`Camila Torres (camilatorres@picfoto.mx)`) porque
`useReportesContables` construye el mapa con `indexarVendedores`, que usa
`etiquetaVendedor` (agrega email para desambiguar el selector).

Registro de referencia: **Cuba / Picfoto · 2026-12-09** debe mostrar
`Camila Torres · 4 · $3,125.00`.

### Cambios
1. `src/lib/services/vendedores.ts`: agregar `indexarNombresVendedores`
   (`Map<id, nombre>` plano). No tocar `indexarVendedores` ni
   `etiquetaVendedor` (los usa admin y el selector).
2. `src/lib/hooks/useReportesContables.ts`: construir `nombresVendedores`
   con `indexarNombresVendedores` + `nombresExtra` (ambos planos).
   El selector de Vendedor conserva `etiquetaVendedor` (email).
3. Migración `111_nombres_usuarios.sql`: aplicarla para resolver
   cobradores fuera del catálogo filtrado (SECURITY DEFINER). Mantener
   el fallback a `profiles`.
4. Tests:
   - `reportesContables.test.ts`: 4 movimientos efectivo por $3,125 →
     `porCobrador` = Camila Torres, 4 movimientos, $3,125.
   - Ajustar mock de `useReportesContables.test.ts`.

### Verificación
- `npm test` / `npm run lint`.
- `npx tsx scripts/verificar-reportes.ts --desde 2026-12-09 --hasta 2026-12-09 --sucursal <Cuba> --marca <Picfoto>`

## Plan B — Conciliación de efectivo

### Hallazgos (datos reales, 2026-12-09)
- CSV `corte-movimientos-...-efectivo`: 39 movimientos que suman
  **8,746.00** (igual que la pantalla y la fila "Totales").
- El **8,900.00** del Excel equivale a 8,746 + **154**, y esos 154 salen de
  3 renglones sumando "Total pedido" en vez de "Importe cobrado":
  - PIC-CUB-01264: importe 27 / total 72 (+45)
  - PIC-CUB-01266 anticipo: importe 50 / total 109
  - PIC-CUB-01266 saldo: importe 59 / total 109 (+109)
- La diferencia reportada como "250" no coincide con estas cifras; la
  diferencia real entre 8,900 y 8,746 es 154.
- **Alcance distinto:** la caja es por **sucursal, todas las marcas**
  (Cuba efectivo = **20,017.00**); el reporte está filtrado a
  **marca Picfoto** (8,746.00). Compararlos siempre descuadra.

### Definiciones de efectivo
- **Caja** (`cobrado_efectivo_caja` / `corte_caja`): `pagos_pedido`
  método `Efectivo`, por sucursal, sin cancelados (sin fallback legacy).
- **Reporte** (`pagosDelPedido`): `pagos_pedido` + fallback legacy
  (anticipo/saldo del pedido), por marca/vendedor, sin cancelados.
- `resumen_efectivo_periodo` incluye cancelados en `efectivo_cobrado`
  y expone `efectivo_cancelados` por separado.

### Cambios
1. `scripts/conciliar-efectivo.ts` (solo lectura): por rango/sucursal/marca
   compara reporte vs caja, y reporta legacy, cancelados, duplicados y
   desglose por marca.
2. Script npm `conciliar:efectivo`.
3. Documentar en pantalla/CSV el alcance (sucursal todas marcas vs marca).
4. Tests de regresión con los totales verificados.

### Verificación
- `npx tsx scripts/conciliar-efectivo.ts --desde 2026-12-09 --hasta 2026-12-09 --sucursal <Cuba> --marca <Picfoto>`
