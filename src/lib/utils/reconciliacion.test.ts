import { describe, expect, it } from "vitest";
import {
  construirReporteContable,
  type PedidoReporteContable,
  type RangoReporte,
} from "./reportesContables";
import { fechaNegocio } from "./fechas";

/**
 * Arnés de reconciliación determinista.
 *
 * Invariante: reporte contable == caja (efectivo) == suma del ledger, al centavo.
 * El ledger incluye una venta dividida, un cancelado con reembolso en efectivo
 * y un cobro cerca de la medianoche de México (-06:00).
 */

const RANGO: RangoReporte = { desde: "2026-11-01", hasta: "2026-11-30" };

function pedido(
  overrides: Partial<PedidoReporteContable> = {},
): PedidoReporteContable {
  return {
    id: "p0",
    numero_pedido: "PIC-TST-00001",
    cliente_nombre: "Cliente",
    cajero_id: "v1",
    sucursal_id: "s1",
    marca_id: "m1",
    fecha_recepcion: "2026-11-10",
    estado: "entregado",
    subtotal: 0,
    anticipo: 0,
    total: 0,
    metodo_pago: "Efectivo",
    saldo_cobrado: false,
    saldo_metodo_pago: null,
    saldo_cobrado_en: null,
    saldo_cobrado_por: null,
    reembolso_estado: null,
    reembolso_monto: null,
    reembolso_realizado_en: null,
    reembolso_realizado_por: null,
    pagos_pedido: [],
    ...overrides,
  };
}

const ledger: {
  pedidos: PedidoReporteContable[];
  reembolsosEfectivo: number;
} = {
  reembolsosEfectivo: 100,
  pedidos: [
    // Venta dividida: 60 efectivo + 40 tarjeta + 16 transferencia.
    pedido({
      id: "p1",
      numero_pedido: "PIC-TST-00001",
      total: 116,
      anticipo: 100,
      saldo_cobrado: true,
      saldo_metodo_pago: "Transferencia",
      saldo_cobrado_en: "2026-11-20T18:00:00.000Z",
      pagos_pedido: [
        {
          tipo: "anticipo",
          metodo_pago: "Efectivo",
          monto: 60,
          cobrado_en: "2026-11-10T18:00:00.000Z",
        },
        {
          tipo: "anticipo",
          metodo_pago: "Tarjeta",
          monto: 40,
          cobrado_en: "2026-11-10T18:00:00.000Z",
        },
        {
          tipo: "saldo",
          metodo_pago: "Transferencia",
          monto: 16,
          cobrado_en: "2026-11-20T18:00:00.000Z",
        },
      ],
    }),
    // Cancelado: cobró 100 efectivo y se reembolsaron 100 efectivo.
    pedido({
      id: "p2",
      numero_pedido: "PIC-TST-00002",
      estado: "cancelado",
      total: 100,
      anticipo: 100,
      saldo_cobrado: false,
      reembolso_estado: "realizado",
      reembolso_monto: 100,
      reembolso_realizado_en: "2026-11-25T18:00:00.000Z",
      reembolso_realizado_por: "v1",
      pagos_pedido: [
        {
          tipo: "anticipo",
          metodo_pago: "Efectivo",
          monto: 100,
          cobrado_en: "2026-11-15T18:00:00.000Z",
        },
      ],
    }),
    // Cobro a las 02:00 UTC del 13 => 20:00 del día 12 en México (-06:00).
    pedido({
      id: "p3",
      numero_pedido: "PIC-TST-00003",
      total: 50,
      anticipo: 50,
      pagos_pedido: [
        {
          tipo: "anticipo",
          metodo_pago: "Efectivo",
          monto: 50,
          cobrado_en: "2026-11-13T02:00:00.000Z",
        },
      ],
    }),
  ],
};

function cajaEfectivoDesdeLedger(): { cobrado: number; reembolsos: number } {
  let cobrado = 0;
  for (const p of ledger.pedidos) {
    for (const pago of p.pagos_pedido ?? []) {
      if (pago.metodo_pago !== "Efectivo") continue;
      if (!pago.cobrado_en) continue;
      const dia = fechaNegocio(pago.cobrado_en);
      if (dia >= RANGO.desde && dia <= RANGO.hasta) {
        cobrado += Number(pago.monto);
      }
    }
  }
  return { cobrado: redondear(cobrado), reembolsos: ledger.reembolsosEfectivo };
}

function redondear(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

describe("reconciliación reporte / caja / ledger", () => {
  const reporte = construirReporteContable(ledger.pedidos, RANGO);
  const caja = cajaEfectivoDesdeLedger();

  it("el ledger y el reporte cobrado coinciden (bruto - reembolsos)", () => {
    const brutoLedger = ledger.pedidos.reduce(
      (suma, p) =>
        suma +
        (p.pagos_pedido ?? []).reduce(
          (s, pago) => s + Number(pago.monto),
          0,
        ),
      0,
    );
    const netoLedger = redondear(brutoLedger - ledger.reembolsosEfectivo);

    expect(redondear(brutoLedger)).toBe(266);
    expect(netoLedger).toBe(166);
    expect(reporte.totalCobrado).toBe(netoLedger);
    expect(reporte.totalReembolsado).toBe(100);
  });

  it("el efectivo del reporte coincide con la caja", () => {
    const efectivoReporte = reporte.cobradoPorMetodo.find(
      (m) => m.metodo_pago === "Efectivo",
    );
    const netoReporte = redondear(
      (efectivoReporte?.total ?? 0) - reporte.totalReembolsado,
    );
    const netoCaja = redondear(caja.cobrado - caja.reembolsos);

    expect(caja.cobrado).toBe(210);
    expect(netoCaja).toBe(110);
    expect(netoReporte).toBe(netoCaja);
  });

  it("los métodos suman el cobrado bruto del reporte", () => {
    const totalMetodos = redondear(
      reporte.cobradoPorMetodo.reduce((suma, m) => suma + m.total, 0),
    );
    expect(totalMetodos).toBe(
      redondear(reporte.totalCobrado + reporte.totalReembolsado),
    );
  });

  it("agrupa el cobro de las 02:00 UTC en el día anterior de México", () => {
    expect(fechaNegocio("2026-11-13T02:00:00.000Z")).toBe("2026-11-12");
    const dia12 = reporte.porDia.find((d) => d.fecha === "2026-11-12");
    expect(dia12?.cobrado).toBe(50);
    expect(reporte.porDia.find((d) => d.fecha === "2026-11-13")).toBeUndefined();
  });

  it("el cancelado no cuenta como venta aunque sí como efectivo", () => {
    expect(reporte.totalVendido).toBe(166);
    expect(reporte.totalPedidos).toBe(2);
  });
});
