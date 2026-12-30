import type { CeldaCSV } from "./csv";
import type {
  MovimientoContable,
  MovimientoDiaReporte,
  ReporteContable,
} from "./reportesContables";
import type {
  GastoCaja,
  ResumenEfectivoSucursal,
} from "@/lib/supabase/types";

export interface MetaReporteContable {
  desde: string;
  hasta: string;
  metodoPago: string;
  vendedor?: string;
  sucursal?: string;
  marca?: string;
  generadoEn?: string;
  generadoPor?: string;
}

function filasMeta(meta: MetaReporteContable): CeldaCSV[][] {
  return [
    ["Reporte contable de corte"],
    ["Sucursal", meta.sucursal || "Todas"],
    ["Marca", meta.marca || "Todas"],
    ["Periodo", `${meta.desde} a ${meta.hasta}`],
    ["Método de pago", meta.metodoPago || "Todos"],
    ["Vendedor", meta.vendedor || "Todos"],
    ["Generado", meta.generadoEn || ""],
    ["Generado por", meta.generadoPor || ""],
    [],
  ];
}

function dinero(valor: number): string {
  return Number(valor).toFixed(2);
}

function redondear2(valor: number): number {
  return Math.round((Number(valor) || 0) * 100) / 100;
}

function filaTotales(columnas: number, indiceImporte: number, total: number): CeldaCSV[] {
  const fila: CeldaCSV[] = Array(columnas).fill("");
  fila[0] = "Totales";
  fila[indiceImporte] = dinero(total);
  return fila;
}

export function filasResumenContable(
  reporte: ReporteContable,
  meta: MetaReporteContable,
  gastos: GastoCaja[] = [],
  resumenEfectivo: ResumenEfectivoSucursal[] = [],
  incluirEfectivo = true,
  nombresSucursales?: Map<string, string>,
  nombresMarcas?: Map<string, string>,
): CeldaCSV[][] {
  const encabezado: CeldaCSV[] = [
    "Fecha",
    "Pedidos",
    "Vendido",
    "Cobrado",
    "Saldo pendiente",
  ];

  const detalle: CeldaCSV[][] = reporte.porDia.map(
    (dia: MovimientoDiaReporte) => [
      dia.fecha,
      dia.pedidos,
      dinero(dia.vendido),
      dinero(dia.cobrado),
      dinero(dia.saldoPendiente),
    ],
  );

  const totalPedidosVendedor = reporte.porVendedor.reduce(
    (suma, vendedor) => suma + vendedor.pedidos,
    0,
  );
  const totalVendidoVendedor = reporte.porVendedor.reduce(
    (suma, vendedor) => suma + vendedor.vendido,
    0,
  );
  const totalCobradoVendedor = reporte.porVendedor.reduce(
    (suma, vendedor) => suma + vendedor.cobrado,
    0,
  );

  const totalMovimientosCobrador = reporte.porCobrador.reduce(
    (suma, cobrador) => suma + cobrador.movimientos,
    0,
  );
  const totalCobradoCobrador = reporte.porCobrador.reduce(
    (suma, cobrador) => suma + cobrador.cobrado,
    0,
  );

  const totalMovimientosMetodo = reporte.cobradoPorMetodo.reduce(
    (suma, metodo) => suma + metodo.count,
    0,
  );
  const totalCobradoMetodo = reporte.cobradoPorMetodo.reduce(
    (suma, metodo) => suma + metodo.total,
    0,
  );

  const gastosActivos = gastos.filter((gasto) => !gasto.anulado);
  const totalGastos = gastosActivos.reduce(
    (suma, gasto) => suma + Number(gasto.monto ?? 0),
    0,
  );
  const gastosPorSucursal = new Map<string, number>();
  for (const gasto of gastosActivos) {
    const clave = gasto.sucursal_id ?? "sin_sucursal";
    gastosPorSucursal.set(
      clave,
      redondear2((gastosPorSucursal.get(clave) ?? 0) + Number(gasto.monto ?? 0)),
    );
  }

  const resumenSucursal = new Map<
    string,
    {
      sucursalId: string | null;
      sucursalNombre: string;
      pedidos: number;
      vendido: number;
      cobrado: number;
      saldoPendiente: number;
      gastos: number;
    }
  >();
  for (const sucursal of reporte.porSucursal) {
    const clave = sucursal.sucursalId ?? "sin_sucursal";
    resumenSucursal.set(clave, {
      ...sucursal,
      gastos: gastosPorSucursal.get(sucursal.sucursalId ?? "") ?? 0,
    });
  }
  for (const [sucursalId, gastosSucursal] of gastosPorSucursal) {
    if (resumenSucursal.has(sucursalId)) continue;
    resumenSucursal.set(sucursalId, {
      sucursalId,
      sucursalNombre:
        nombresSucursales?.get(sucursalId) ?? "Sin sucursal",
      pedidos: 0,
      vendido: 0,
      cobrado: 0,
      saldoPendiente: 0,
      gastos: gastosSucursal,
    });
  }
  const resumenSucursalOrdenado = [...resumenSucursal.values()].sort((a, b) =>
    a.sucursalNombre.localeCompare(b.sucursalNombre),
  );
  const totalesEfectivo = resumenEfectivo.reduce(
    (acumulado, fila) => ({
      efectivo_cobrado:
        acumulado.efectivo_cobrado + Number(fila.efectivo_cobrado ?? 0),
      efectivo_cancelados:
        acumulado.efectivo_cancelados + Number(fila.efectivo_cancelados ?? 0),
      ingresos: acumulado.ingresos + Number(fila.ingresos ?? 0),
      gastos: acumulado.gastos + Number(fila.gastos ?? 0),
      retiros: acumulado.retiros + Number(fila.retiros ?? 0),
      reembolsos_efectivo:
        acumulado.reembolsos_efectivo + Number(fila.reembolsos_efectivo ?? 0),
      reembolsos_sin_metodo:
        acumulado.reembolsos_sin_metodo +
        Number(fila.reembolsos_sin_metodo ?? 0),
      neto: acumulado.neto + Number(fila.neto ?? 0),
    }),
    {
      efectivo_cobrado: 0,
      efectivo_cancelados: 0,
      ingresos: 0,
      gastos: 0,
      retiros: 0,
      reembolsos_efectivo: 0,
      reembolsos_sin_metodo: 0,
      neto: 0,
    },
  );

  const hayResumen = resumenEfectivo.length > 0;
  const cobradoEfectivo = hayResumen
    ? totalesEfectivo.efectivo_cobrado
    : (reporte.cobradoPorMetodo.find(
        (metodo) => metodo.metodo_pago === "Efectivo",
      )?.total ?? 0);
  const gastosCaja = hayResumen ? totalesEfectivo.gastos : totalGastos;
  const ingresosCaja = totalesEfectivo.ingresos;
  const retirosCaja = totalesEfectivo.retiros;
  const reembolsosEfectivo = totalesEfectivo.reembolsos_efectivo;
  const efectivoCancelados = totalesEfectivo.efectivo_cancelados;
  const reembolsosSinMetodo = totalesEfectivo.reembolsos_sin_metodo;
  const efectivoVigente =
    Math.round((cobradoEfectivo - efectivoCancelados) * 100) / 100;
  const efectivoNeto = hayResumen
    ? totalesEfectivo.neto
    : Math.round((cobradoEfectivo - totalGastos) * 100) / 100;
  const aplicaEfectivo =
    incluirEfectivo &&
    (!meta.metodoPago || meta.metodoPago === "Efectivo");

  return [
    ...filasMeta(meta),
    encabezado,
    ...detalle,
    [
      "Totales",
      reporte.totalPedidos,
      dinero(reporte.totalVendido),
      dinero(reporte.totalCobrado),
      dinero(reporte.saldoPendiente),
    ],
    ...(resumenSucursalOrdenado.length > 0
      ? [
          [],
          ["Resumen por sucursal"],
          ["Sucursal", "Pedidos", "Vendido", "Cobrado", "Gastos", "Neto"],
          ...resumenSucursalOrdenado.map((sucursal) => {
            const gastosSucursal = sucursal.gastos;
            return [
              sucursal.sucursalNombre,
              sucursal.pedidos,
              dinero(sucursal.vendido),
              dinero(sucursal.cobrado),
              dinero(gastosSucursal),
              dinero(redondear2(sucursal.cobrado - gastosSucursal)),
            ];
          }),
          [
            "Totales",
            resumenSucursalOrdenado.reduce((suma, s) => suma + s.pedidos, 0),
            dinero(
              resumenSucursalOrdenado.reduce((suma, s) => suma + s.vendido, 0),
            ),
            dinero(
              resumenSucursalOrdenado.reduce((suma, s) => suma + s.cobrado, 0),
            ),
            dinero(totalGastos),
            dinero(
              redondear2(
                resumenSucursalOrdenado.reduce(
                  (suma, s) => suma + s.cobrado,
                  0,
                ) - totalGastos,
              ),
            ),
          ],
        ]
      : []),
    [],
    ["Cobrado bruto", dinero(reporte.totalCobrado + reporte.totalReembolsado)],
    ["Reembolsos realizados", dinero(reporte.totalReembolsado)],
    ["Cobrado neto", dinero(reporte.totalCobrado)],
    [],
    ...(aplicaEfectivo
      ? [
          ["Efectivo cobrado", dinero(cobradoEfectivo)],
          ["— Ventas canceladas", dinero(efectivoCancelados)],
          ["— Efectivo vigente", dinero(efectivoVigente)],
          ["Ingresos de caja", dinero(ingresosCaja)],
          ["Gastos de caja", dinero(gastosCaja)],
          ["Retiros/entregas", dinero(retirosCaja)],
          ["Reembolsos en efectivo", dinero(reembolsosEfectivo)],
          [
            "Reembolsos sin método (no restados)",
            dinero(reembolsosSinMetodo),
          ],
          ["Efectivo neto del periodo", dinero(efectivoNeto)],
          ["Nota: efectivo cobrado incluye ventas canceladas", ""],
          [],
        ]
      : []),
    ["Resumen por vendedor"],
    ["Vendedor", "Pedidos", "Vendido", "Cobrado"],
    ...reporte.porVendedor.map((vendedor) => [
      vendedor.vendedorNombre,
      vendedor.pedidos,
      dinero(vendedor.vendido),
      dinero(vendedor.cobrado),
    ]),
    [
      "Totales",
      totalPedidosVendedor,
      dinero(totalVendidoVendedor),
      dinero(totalCobradoVendedor),
    ],
    [],
    ["Cobrado por cobrador"],
    ["Cobrador", "Movimientos", "Cobrado"],
    ...reporte.porCobrador.map((cobrador) => [
      cobrador.cobradorNombre,
      cobrador.movimientos,
      dinero(cobrador.cobrado),
    ]),
    [
      "Totales",
      totalMovimientosCobrador,
      dinero(totalCobradoCobrador),
    ],
    [],
    ["Cobrado por método"],
    ["Método", "Movimientos", "Cobrado"],
    ...reporte.cobradoPorMetodo.map((metodo) => [
      metodo.metodo_pago,
      metodo.count,
      dinero(metodo.total),
    ]),
    [
      "Totales",
      totalMovimientosMetodo,
      dinero(totalCobradoMetodo),
    ],
    ...(aplicaEfectivo
      ? [
          [],
          ["Gastos de caja del periodo"],
          ["Fecha", "Marca", "Concepto", "Categoría", "Monto", "Registrado por"],
          ...gastosActivos.map((gasto) => [
            gasto.fecha,
            nombresMarcas?.get(gasto.marca_id ?? "") ?? "Sin marca",
            gasto.concepto,
            gasto.categoria ?? "",
            dinero(gasto.monto),
            gasto.registrado_por_nombre ?? "",
          ]),
          ["Totales", "", "", "", dinero(totalGastos), ""],
        ]
      : []),
  ];
}

export function filasGastosCaja(
  gastos: GastoCaja[],
  meta: MetaReporteContable,
  nombresSucursales?: Map<string, string>,
  nombresMarcas?: Map<string, string>,
): CeldaCSV[][] {
  const totalGastos = gastos
    .filter((gasto) => !gasto.anulado)
    .reduce((suma, gasto) => suma + Number(gasto.monto ?? 0), 0);

  const grupos = new Map<string, GastoCaja[]>();
  for (const gasto of gastos) {
    const clave = `${gasto.sucursal_id ?? "sin_sucursal"}::${gasto.marca_id ?? "sin_marca"}`;
    const filas = grupos.get(clave) ?? [];
    filas.push(gasto);
    grupos.set(clave, filas);
  }

  const detalle: CeldaCSV[][] = [];
  for (const filas of grupos.values()) {
    const sucursalNombre =
      nombresSucursales?.get(filas[0]?.sucursal_id ?? "") ?? "Sin sucursal";
    const marcaNombre =
      nombresMarcas?.get(filas[0]?.marca_id ?? "") ?? "Sin marca";
    for (const gasto of filas) {
      detalle.push([
        gasto.fecha,
        sucursalNombre,
        marcaNombre,
        gasto.concepto,
        gasto.categoria ?? "",
        dinero(gasto.monto),
        gasto.anulado ? "Anulado" : "Activo",
        gasto.registrado_por_nombre ?? "",
      ]);
    }
    const subtotal = filas
      .filter((gasto) => !gasto.anulado)
      .reduce((suma, gasto) => suma + Number(gasto.monto ?? 0), 0);
    detalle.push([
      "Subtotal",
      sucursalNombre,
      marcaNombre,
      "",
      "",
      dinero(subtotal),
      "",
      "",
    ]);
  }

  return [
    ...filasMeta(meta),
    ["Gastos de caja del periodo"],
    [
      "Fecha",
      "Sucursal",
      "Marca",
      "Concepto",
      "Categoría",
      "Monto",
      "Estado",
      "Registrado por",
    ],
    ...detalle,
    ["Totales", "", "", "", "", dinero(totalGastos), "", ""],
  ];
}

export function filasMovimientosContables(
  movimientos: MovimientoContable[],
  meta: MetaReporteContable,
): CeldaCSV[][] {
  const encabezado: CeldaCSV[] = [
    "Pedido",
    "Sucursal",
    "Marca",
    "Cliente",
    "RFC",
    "Vendedor",
    "Cobrado por",
    "Fecha venta",
    "Fecha cobro",
    "Tipo",
    "Método",
    "Importe cobrado",
    "Subtotal pedido",
    "IVA pedido",
    "Total pedido",
    "Estado",
    "Factura folio",
    "Factura UUID",
    "Estado factura",
  ];

  const filas: CeldaCSV[][] = movimientos.map((movimiento) => [
    movimiento.numeroPedido ?? movimiento.pedidoId,
    movimiento.sucursalNombre,
    movimiento.marcaNombre,
    movimiento.clienteNombre,
    movimiento.clienteRfc ?? "",
    movimiento.vendedorNombre,
    movimiento.cobradoPorNombre,
    movimiento.fechaVenta,
    movimiento.fechaCobro,
    movimiento.tipo,
    movimiento.metodoPago,
    dinero(movimiento.importe),
    dinero(movimiento.subtotal),
    dinero(movimiento.iva),
    dinero(movimiento.total),
    movimiento.estado,
    movimiento.facturaFolio ?? "",
    movimiento.facturaUuid ?? "",
    movimiento.facturaEstado ?? "",
  ]);

  const totalImporte = redondear2(
    movimientos.reduce(
      (suma, movimiento) => suma + Number(movimiento.importe ?? 0),
      0,
    ),
  );
  const totalBruto = redondear2(
    movimientos
      .filter((movimiento) => movimiento.tipo !== "Reembolso")
      .reduce((suma, movimiento) => suma + Number(movimiento.importe ?? 0), 0),
  );
  const totalCanceladas = redondear2(
    movimientos
      .filter(
        (movimiento) =>
          movimiento.tipo !== "Reembolso" &&
          movimiento.estado === "cancelado",
      )
      .reduce((suma, movimiento) => suma + Number(movimiento.importe ?? 0), 0),
  );
  const totalReembolsos = redondear2(
    movimientos
      .filter((movimiento) => movimiento.tipo === "Reembolso")
      .reduce(
        (suma, movimiento) => suma + Math.abs(Number(movimiento.importe ?? 0)),
        0,
      ),
  );

  return [
    ...filasMeta(meta),
    encabezado,
    ...filas,
    filaTotales(encabezado.length, 11, totalImporte),
    [],
    ["Cobrado bruto", dinero(totalBruto)],
    ["Ventas canceladas", dinero(totalCanceladas)],
    ["Reembolsos", dinero(totalReembolsos)],
    ["Cobrado neto", dinero(totalImporte)],
    [
      "Nota: las ventas canceladas permanecen en caja hasta registrar el reembolso",
      "",
    ],
  ];
}
