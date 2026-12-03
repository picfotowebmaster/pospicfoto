import { fechaNegocio } from "./fechas";

export interface RangoReporte {
  desde: string;
  hasta: string;
}

export interface PagoReporte {
  tipo: "anticipo" | "saldo";
  metodo_pago: string;
  monto: number;
  cobrado_por?: string | null;
  cobrado_en?: string | null;
}

export interface PedidoReporteContable {
  id: string;
  numero_pedido?: string | null;
  cliente_nombre: string;
  cliente_rfc?: string | null;
  cajero_id?: string | null;
  sucursal_id?: string | null;
  marca_id?: string | null;
  fecha_recepcion: string;
  estado?: string | null;
  subtotal?: number | null;
  anticipo?: number | null;
  total?: number | null;
  metodo_pago?: string | null;
  saldo_cobrado?: boolean | null;
  saldo_metodo_pago?: string | null;
  saldo_cobrado_en?: string | null;
  saldo_cobrado_por?: string | null;
  reembolso_estado?: string | null;
  reembolso_monto?: number | null;
  reembolso_realizado_en?: string | null;
  reembolso_realizado_por?: string | null;
  factura_folio?: string | null;
  factura_uuid?: string | null;
  factura_estado?: string | null;
  factura_fecha?: string | null;
  pagos_pedido?: PagoReporte[] | null;
}

interface PagoCalculado {
  tipo: "Anticipo" | "Saldo";
  metodo: string;
  monto: number;
  fecha: string;
  cobradoPorId: string | null;
}

function pagosDelPedido(pedido: PedidoReporteContable): PagoCalculado[] {
  const resultado: PagoCalculado[] = [];
  const registrados = pedido.pagos_pedido ?? [];
  const anticipos = registrados.filter(
    (p) => p.tipo === "anticipo" && redondear2(p.monto) > 0.01,
  );
  const saldos = registrados.filter(
    (p) => p.tipo === "saldo" && redondear2(p.monto) > 0.01,
  );

  const anticipo = redondear2(Number(pedido.anticipo ?? 0));
  if (anticipos.length > 0) {
    for (const pago of anticipos) {
      resultado.push({
        tipo: "Anticipo",
        metodo: pago.metodo_pago || pedido.metodo_pago || "Efectivo",
        monto: redondear2(pago.monto),
        fecha:
          fechaDia(pago.cobrado_en) || fechaDia(pedido.fecha_recepcion),
        cobradoPorId: pago.cobrado_por ?? pedido.cajero_id ?? null,
      });
    }
  } else if (anticipo > 0.01) {
    resultado.push({
      tipo: "Anticipo",
      metodo: pedido.metodo_pago ?? "Efectivo",
      monto: anticipo,
      fecha: fechaDia(pedido.fecha_recepcion),
      cobradoPorId: pedido.cajero_id ?? null,
    });
  }

  const total = redondear2(Number(pedido.total ?? 0));
  const saldo = Math.max(0, redondear2(total - Number(pedido.anticipo ?? 0)));
  if (saldos.length > 0) {
    for (const pago of saldos) {
      resultado.push({
        tipo: "Saldo",
        metodo:
          pago.metodo_pago ||
          pedido.saldo_metodo_pago ||
          pedido.metodo_pago ||
          "Efectivo",
        monto: redondear2(pago.monto),
        fecha:
          fechaDia(pago.cobrado_en) ||
          fechaDia(pedido.saldo_cobrado_en) ||
          fechaDia(pedido.fecha_recepcion),
        cobradoPorId: pago.cobrado_por ?? pedido.saldo_cobrado_por ?? null,
      });
    }
  } else if (saldo > 0.01 && pedido.saldo_cobrado) {
    resultado.push({
      tipo: "Saldo",
      metodo:
        pedido.saldo_metodo_pago ?? pedido.metodo_pago ?? "Efectivo",
      monto: saldo,
      fecha:
        fechaDia(pedido.saldo_cobrado_en) ||
        fechaDia(pedido.fecha_recepcion),
      cobradoPorId: pedido.saldo_cobrado_por ?? null,
    });
  }

  return resultado;
}

export interface MovimientoContable {
  pedidoId: string;
  numeroPedido: string | null;
  clienteNombre: string;
  clienteRfc: string | null;
  sucursalId: string | null;
  sucursalNombre: string;
  marcaId: string | null;
  marcaNombre: string;
  vendedorId: string | null;
  vendedorNombre: string;
  cobradoPorId: string | null;
  cobradoPorNombre: string;
  fechaVenta: string;
  fechaCobro: string;
  tipo: "Anticipo" | "Saldo" | "Reembolso";
  metodoPago: string;
  importe: number;
  subtotal: number;
  iva: number;
  total: number;
  estado: string;
  facturaFolio: string | null;
  facturaUuid: string | null;
  facturaEstado: string | null;
}

export interface ResumenVendedor {
  vendedorId: string | null;
  vendedorNombre: string;
  pedidos: number;
  vendido: number;
  cobrado: number;
}

export interface ResumenCobrador {
  cobradorId: string | null;
  cobradorNombre: string;
  movimientos: number;
  cobrado: number;
}

export interface ResumenSucursal {
  sucursalId: string | null;
  sucursalNombre: string;
  pedidos: number;
  vendido: number;
  cobrado: number;
  saldoPendiente: number;
}

export interface OpcionesReporteContable {
  vendedorId?: string;
  nombresVendedores?: Map<string, string>;
  nombresSucursales?: Map<string, string>;
  nombresMarcas?: Map<string, string>;
}

export interface MovimientoDiaReporte {
  fecha: string;
  pedidos: number;
  vendido: number;
  cobrado: number;
  saldoPendiente: number;
}

export interface ReporteContable {
  totalVendido: number;
  totalCobrado: number;
  totalReembolsado: number;
  saldoPendiente: number;
  totalPedidos: number;
  ticketPromedio: number;
  porDia: MovimientoDiaReporte[];
  movimientos: MovimientoContable[];
  porVendedor: ResumenVendedor[];
  porCobrador: ResumenCobrador[];
  porSucursal: ResumenSucursal[];
  cobradoPorMetodo: { metodo_pago: string; count: number; total: number }[];
}

const TASA_IVA = 0.16;
const SIN_SUCURSAL = "Sin sucursal";
const SIN_MARCA = "Sin marca";

function redondear2(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function fechaDia(fecha: string | null | undefined): string {
  if (!fecha) return "";
  return fechaNegocio(fecha);
}

function dentroDeRango(fecha: string | null | undefined, rango: RangoReporte): boolean {
  const dia = fechaDia(fecha);
  return dia !== "" && dia >= rango.desde && dia <= rango.hasta;
}

function desglosarIva(total: number): { subtotal: number; iva: number } {
  const subtotal = redondear2(total / (1 + TASA_IVA));
  return { subtotal, iva: redondear2(total - subtotal) };
}

function coincideMetodo(
  pedido: PedidoReporteContable,
  metodoPago: string,
): boolean {
  if (!metodoPago) return true;
  return pagosDelPedido(pedido).some((pago) => pago.metodo === metodoPago);
}

function saldoPendientePedido(pedido: PedidoReporteContable): number {
  if (pedido.estado === "cancelado" || pedido.saldo_cobrado) return 0;
  const total = Number(pedido.total ?? 0);
  const anticipo = Number(pedido.anticipo ?? 0);
  return Math.max(0, redondear2(total - anticipo));
}

function nombreDe(
  id: string | null | undefined,
  nombres: Map<string, string>,
  fallback: string,
): string {
  if (!id) return fallback;
  return nombres.get(id) ?? fallback;
}

export function construirReporteContable(
  pedidos: PedidoReporteContable[],
  rango: RangoReporte,
  metodoPago = "",
  opciones: OpcionesReporteContable = {},
): ReporteContable {
  const vendedorFiltro = opciones.vendedorId ?? "";
  const nombres = opciones.nombresVendedores ?? new Map<string, string>();
  const nombresSucursales =
    opciones.nombresSucursales ?? new Map<string, string>();
  const nombresMarcas = opciones.nombresMarcas ?? new Map<string, string>();
  const dias = new Map<string, MovimientoDiaReporte>();
  const metodos = new Map<string, { count: number; total: number }>();
  const vendedores = new Map<string, ResumenVendedor>();
  const cobradores = new Map<string, ResumenCobrador>();
  const sucursales = new Map<string, ResumenSucursal>();
  const movimientos: MovimientoContable[] = [];

  let totalVendido = 0;
  let totalCobrado = 0;
  let totalReembolsado = 0;
  let totalSaldoPendiente = 0;
  let totalPedidos = 0;

  function coincideVendedor(pedido: PedidoReporteContable): boolean {
    if (!vendedorFiltro) return true;
    if (vendedorFiltro === "sin_vendedor") return !pedido.cajero_id;
    return pedido.cajero_id === vendedorFiltro;
  }

  function entradaVendedor(id: string | null): ResumenVendedor {
    const clave = id ?? "sin_vendedor";
    const actual = vendedores.get(clave) ?? {
      vendedorId: id,
      vendedorNombre: nombreDe(id, nombres, "Sin vendedor"),
      pedidos: 0,
      vendido: 0,
      cobrado: 0,
    };
    vendedores.set(clave, actual);
    return actual;
  }

  function entradaCobrador(id: string | null): ResumenCobrador {
    const clave = id ?? "sin_cobrador";
    const actual = cobradores.get(clave) ?? {
      cobradorId: id,
      cobradorNombre: nombreDe(id, nombres, "Sin registro"),
      movimientos: 0,
      cobrado: 0,
    };
    cobradores.set(clave, actual);
    return actual;
  }

  function entradaSucursal(id: string | null): ResumenSucursal {
    const clave = id ?? "sin_sucursal";
    const actual = sucursales.get(clave) ?? {
      sucursalId: id,
      sucursalNombre: nombreDe(id, nombresSucursales, SIN_SUCURSAL),
      pedidos: 0,
      vendido: 0,
      cobrado: 0,
      saldoPendiente: 0,
    };
    sucursales.set(clave, actual);
    return actual;
  }

  function dia(fecha: string): MovimientoDiaReporte {
    const actual = dias.get(fecha) ?? {
      fecha,
      pedidos: 0,
      vendido: 0,
      cobrado: 0,
      saldoPendiente: 0,
    };
    dias.set(fecha, actual);
    return actual;
  }

  function sumarCobro(
    pedido: PedidoReporteContable,
    tipo: "Anticipo" | "Saldo" | "Reembolso",
    fechaCobro: string,
    metodo: string,
    importe: number,
    total: number,
    desglose: { subtotal: number; iva: number },
    cobradoPorIdOverride?: string | null,
  ) {
    const redondeado = redondear2(importe);
    const esReembolso = tipo === "Reembolso";
    totalCobrado = redondear2(totalCobrado + redondeado);

    const diaActual = dia(fechaCobro);
    diaActual.cobrado = redondear2(diaActual.cobrado + redondeado);

    if (esReembolso) {
      totalReembolsado = redondear2(totalReembolsado + Math.abs(redondeado));
    } else {
      const metodoActual = metodos.get(metodo) ?? { count: 0, total: 0 };
      metodoActual.count += 1;
      metodoActual.total = redondear2(metodoActual.total + redondeado);
      metodos.set(metodo, metodoActual);
    }

    const vendedorId = pedido.cajero_id ?? null;
    const vendedorNombre = nombreDe(vendedorId, nombres, "Sin vendedor");
    const cobradoPorId = esReembolso
      ? (pedido.reembolso_realizado_por ?? null)
      : (cobradoPorIdOverride ??
        (tipo === "Anticipo"
          ? vendedorId
          : (pedido.saldo_cobrado_por ?? null)));
    const cobradoPorNombre = esReembolso
      ? nombreDe(cobradoPorId, nombres, "Sin registro")
      : tipo === "Anticipo"
        ? vendedorNombre
        : nombreDe(cobradoPorId, nombres, "Sin registro");

    const resumenVendedor = entradaVendedor(vendedorId);
    resumenVendedor.cobrado = redondear2(
      resumenVendedor.cobrado + redondeado,
    );

    const resumenCobrador = entradaCobrador(cobradoPorId);
    resumenCobrador.movimientos += 1;
    resumenCobrador.cobrado = redondear2(
      resumenCobrador.cobrado + redondeado,
    );

    const resumenSucursal = entradaSucursal(pedido.sucursal_id ?? null);
    resumenSucursal.cobrado = redondear2(
      resumenSucursal.cobrado + redondeado,
    );

    movimientos.push({
      pedidoId: pedido.id,
      numeroPedido: pedido.numero_pedido ?? null,
      clienteNombre: pedido.cliente_nombre,
      clienteRfc: pedido.cliente_rfc ?? null,
      sucursalId: pedido.sucursal_id ?? null,
      sucursalNombre: nombreDe(
        pedido.sucursal_id ?? null,
        nombresSucursales,
        SIN_SUCURSAL,
      ),
      marcaId: pedido.marca_id ?? null,
      marcaNombre: nombreDe(
        pedido.marca_id ?? null,
        nombresMarcas,
        SIN_MARCA,
      ),
      vendedorId,
      vendedorNombre,
      cobradoPorId,
      cobradoPorNombre,
      fechaVenta: pedido.fecha_recepcion,
      fechaCobro,
      tipo,
      metodoPago: metodo,
      importe: redondeado,
      subtotal: desglose.subtotal,
      iva: desglose.iva,
      total,
      estado: pedido.estado ?? "pendiente",
      facturaFolio: pedido.factura_folio ?? null,
      facturaUuid: pedido.factura_uuid ?? null,
      facturaEstado: pedido.factura_estado ?? null,
    });
  }

  for (const pedido of pedidos) {
    // Los pedidos cancelados se excluyen por completo de ventas y cobros,
    // igual que en el resumen de reportes.ts. Así una venta cancelada no
    // aparece como "cobrada" mientras su reembolso siga pendiente.
    if (pedido.estado === "cancelado") continue;

    const total = redondear2(Number(pedido.total ?? 0));
    const desglose = desglosarIva(total);
    const vendidoEnRango = dentroDeRango(pedido.fecha_recepcion, rango);
    const coincide = coincideMetodo(pedido, metodoPago);
    const coincideV = coincideVendedor(pedido);

    if (vendidoEnRango && coincide && coincideV) {
      totalVendido = redondear2(totalVendido + total);
      totalPedidos += 1;
      const resumenVendedor = entradaVendedor(pedido.cajero_id ?? null);
      resumenVendedor.pedidos += 1;
      resumenVendedor.vendido = redondear2(
        resumenVendedor.vendido + total,
      );
      const resumenSucursal = entradaSucursal(pedido.sucursal_id ?? null);
      resumenSucursal.pedidos += 1;
      resumenSucursal.vendido = redondear2(resumenSucursal.vendido + total);
      const diaVenta = fechaDia(pedido.fecha_recepcion);
      const diaActual = dia(diaVenta);
      diaActual.pedidos += 1;
      diaActual.vendido = redondear2(diaActual.vendido + total);

      const pendiente = saldoPendientePedido(pedido);
      if (pendiente > 0.01) {
        totalSaldoPendiente = redondear2(totalSaldoPendiente + pendiente);
        diaActual.saldoPendiente = redondear2(
          diaActual.saldoPendiente + pendiente,
        );
        resumenSucursal.saldoPendiente = redondear2(
          resumenSucursal.saldoPendiente + pendiente,
        );
      }
    }

    if (coincideV) {
      for (const pago of pagosDelPedido(pedido)) {
        if (metodoPago && pago.metodo !== metodoPago) continue;
        if (!dentroDeRango(pago.fecha, rango)) continue;
        sumarCobro(
          pedido,
          pago.tipo,
          pago.fecha,
          pago.metodo,
          pago.monto,
          total,
          desglose,
          pago.cobradoPorId,
        );
      }
    }

    const reembolso = redondear2(Number(pedido.reembolso_monto ?? 0));
    if (
      reembolso > 0.01 &&
      pedido.reembolso_estado === "realizado" &&
      !metodoPago &&
      coincideV
    ) {
      const fechaReembolso = fechaDia(pedido.reembolso_realizado_en);
      if (dentroDeRango(fechaReembolso, rango)) {
        sumarCobro(
          pedido,
          "Reembolso",
          fechaReembolso,
          "Reembolso",
          -reembolso,
          total,
          desglose,
        );
      }
    }
  }

  movimientos.sort((a, b) => {
    const fecha = a.fechaCobro.localeCompare(b.fechaCobro);
    if (fecha !== 0) return fecha;
    return String(a.numeroPedido ?? "").localeCompare(
      String(b.numeroPedido ?? ""),
    );
  });

  return {
    totalVendido,
    totalCobrado,
    totalReembolsado,
    saldoPendiente: totalSaldoPendiente,
    totalPedidos,
    ticketPromedio:
      totalPedidos > 0 ? redondear2(totalVendido / totalPedidos) : 0,
    porDia: [...dias.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)),
    movimientos,
    porVendedor: [...vendedores.values()].sort((a, b) => {
      if (b.vendido !== a.vendido) return b.vendido - a.vendido;
      return a.vendedorNombre.localeCompare(b.vendedorNombre);
    }),
    porCobrador: [...cobradores.values()].sort((a, b) => {
      if (b.cobrado !== a.cobrado) return b.cobrado - a.cobrado;
      return a.cobradorNombre.localeCompare(b.cobradorNombre);
    }),
    porSucursal: [...sucursales.values()].sort((a, b) => {
      if (b.cobrado !== a.cobrado) return b.cobrado - a.cobrado;
      return a.sucursalNombre.localeCompare(b.sucursalNombre);
    }),
    cobradoPorMetodo: [...metodos.entries()]
      .map(([metodo_pago, datos]) => ({ metodo_pago, ...datos }))
      .sort((a, b) => b.total - a.total),
  };
}

export interface ReembolsoPendiente {
  id: string;
  numeroPedido: string | null;
  clienteNombre: string;
  monto: number;
  fechaCancelacion: string | null;
  diasPendiente: number;
  sucursalNombre: string;
  marcaNombre: string;
  vendedorNombre: string;
  canceladoPorNombre: string;
}

export function diasPendientes(
  fecha: string | null | undefined,
  hoy: string,
): number {
  if (!fecha) return 0;
  const dia = fecha.slice(0, 10);
  const ref = hoy.slice(0, 10);
  const partesDia = dia.split("-").map(Number);
  const partesRef = ref.split("-").map(Number);
  if (
    partesDia.length !== 3 ||
    partesRef.length !== 3 ||
    partesDia.some((valor) => !Number.isFinite(valor)) ||
    partesRef.some((valor) => !Number.isFinite(valor))
  ) {
    return 0;
  }
  const ms =
    Date.UTC(partesRef[0], partesRef[1] - 1, partesRef[2]) -
    Date.UTC(partesDia[0], partesDia[1] - 1, partesDia[2]);
  return Math.max(0, Math.round(ms / 86_400_000));
}
