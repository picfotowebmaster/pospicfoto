import { describe, expect, it } from "vitest";
import {
  construirReporteContable,
  type PedidoReporteContable,
} from "./reportesContables";

function pedido(
  overrides: Partial<PedidoReporteContable> = {},
): PedidoReporteContable {
  return {
    id: "p1",
    numero_pedido: "PIC-PAL-00001",
    cliente_nombre: "Jessica Herrera",
    cliente_rfc: "XAXX010101000",
    cajero_id: "v1",
    fecha_recepcion: "2026-11-10",
    estado: "entregado",
    subtotal: 116,
    anticipo: 58,
    total: 116,
    metodo_pago: "Tarjeta",
    saldo_cobrado: false,
    saldo_metodo_pago: null,
    saldo_cobrado_en: null,
    saldo_cobrado_por: null,
    factura_folio: null,
    factura_uuid: null,
    factura_estado: null,
    ...overrides,
  };
}

const NOVIEMBRE = { desde: "2026-11-01", hasta: "2026-11-30" };
const DICIEMBRE = { desde: "2026-12-01", hasta: "2026-12-31" };

describe("construirReporteContable", () => {
  it("separa vendido y anticipo cobrado", () => {
    const reporte = construirReporteContable([pedido()], NOVIEMBRE);

    expect(reporte.totalVendido).toBe(116);
    expect(reporte.totalCobrado).toBe(58);
    expect(reporte.saldoPendiente).toBe(58);
    expect(reporte.totalPedidos).toBe(1);
    expect(reporte.ticketPromedio).toBe(116);
    expect(reporte.movimientos).toHaveLength(1);
    expect(reporte.movimientos[0]).toMatchObject({
      tipo: "Anticipo",
      metodoPago: "Tarjeta",
      importe: 58,
      subtotal: 100,
      iva: 16,
      total: 116,
    });
  });

  it("cobra el saldo en la fecha y método de liquidación", () => {
    const pagado = pedido({
      saldo_cobrado: true,
      saldo_metodo_pago: "Transferencia",
      saldo_cobrado_en: "2026-12-02T18:00:00.000Z",
    });

    const noviembre = construirReporteContable([pagado], NOVIEMBRE);
    expect(noviembre.totalVendido).toBe(116);
    expect(noviembre.totalCobrado).toBe(58);
    expect(noviembre.movimientos.map((m) => m.tipo)).toEqual(["Anticipo"]);

    const diciembre = construirReporteContable([pagado], DICIEMBRE);
    expect(diciembre.totalVendido).toBe(0);
    expect(diciembre.totalCobrado).toBe(58);
    expect(diciembre.movimientos[0]).toMatchObject({
      tipo: "Saldo",
      metodoPago: "Transferencia",
      fechaCobro: "2026-12-02",
    });
  });

  it("filtra por método tanto anticipo como saldo", () => {
    const pagado = pedido({
      anticipo: 50,
      total: 100,
      saldo_cobrado: true,
      saldo_metodo_pago: "Efectivo",
      saldo_cobrado_en: "2026-11-20T10:00:00.000Z",
    });

    const tarjeta = construirReporteContable([pagado], NOVIEMBRE, "Tarjeta");
    expect(tarjeta.totalCobrado).toBe(50);
    expect(tarjeta.movimientos).toHaveLength(1);
    expect(tarjeta.movimientos[0].tipo).toBe("Anticipo");

    const efectivo = construirReporteContable([pagado], NOVIEMBRE, "Efectivo");
    expect(efectivo.totalCobrado).toBe(50);
    expect(efectivo.movimientos).toHaveLength(1);
    expect(efectivo.movimientos[0].tipo).toBe("Saldo");
  });

  it("registra pagos divididos y filtra por método", () => {
    const dividido = pedido({
      anticipo: 100,
      total: 116,
      saldo_cobrado: true,
      saldo_metodo_pago: "Transferencia",
      saldo_cobrado_en: "2026-11-20T18:00:00.000Z",
      pagos_pedido: [
        {
          tipo: "anticipo",
          metodo_pago: "Efectivo",
          monto: 60,
          cobrado_por: "v1",
          cobrado_en: "2026-11-10T18:00:00.000Z",
        },
        {
          tipo: "anticipo",
          metodo_pago: "Tarjeta",
          monto: 40,
          cobrado_por: "v1",
          cobrado_en: "2026-11-10T18:00:00.000Z",
        },
        {
          tipo: "saldo",
          metodo_pago: "Transferencia",
          monto: 16,
          cobrado_por: "v2",
          cobrado_en: "2026-11-20T18:00:00.000Z",
        },
      ],
    });

    const reporte = construirReporteContable([dividido], NOVIEMBRE);
    expect(reporte.totalCobrado).toBe(116);
    expect(
      Object.fromEntries(
        reporte.cobradoPorMetodo.map((m) => [m.metodo_pago, m.total]),
      ),
    ).toEqual({ Efectivo: 60, Tarjeta: 40, Transferencia: 16 });

    const tarjeta = construirReporteContable([dividido], NOVIEMBRE, "Tarjeta");
    expect(tarjeta.totalCobrado).toBe(40);
    expect(tarjeta.movimientos).toHaveLength(1);
    expect(tarjeta.movimientos[0]).toMatchObject({
      tipo: "Anticipo",
      metodoPago: "Tarjeta",
      importe: 40,
    });
  });

  it("excluye por completo los pedidos cancelados", () => {
    const reporte = construirReporteContable(
      [pedido({ estado: "cancelado" })],
      NOVIEMBRE,
    );

    expect(reporte.totalVendido).toBe(0);
    expect(reporte.totalPedidos).toBe(0);
    expect(reporte.totalCobrado).toBe(0);
    expect(reporte.saldoPendiente).toBe(0);
    expect(reporte.movimientos).toHaveLength(0);
    expect(reporte.cobradoPorMetodo).toEqual([]);
  });

  it("no cuenta cobros ni reembolsos de pedidos cancelados", () => {
    const reporte = construirReporteContable(
      [
        pedido({
          estado: "cancelado",
          saldo_cobrado: true,
          saldo_metodo_pago: "Efectivo",
          saldo_cobrado_en: "2026-11-15T10:00:00.000Z",
          saldo_cobrado_por: "v2",
          reembolso_estado: "realizado",
          reembolso_monto: 116,
          reembolso_realizado_en: "2026-11-20T18:00:00.000Z",
          reembolso_realizado_por: "v1",
        }),
      ],
      NOVIEMBRE,
      "",
      {
        nombresVendedores: new Map([
          ["v1", "Jessica Herrera"],
          ["v2", "Carlos Ruiz"],
        ]),
      },
    );

    expect(reporte.totalVendido).toBe(0);
    expect(reporte.totalCobrado).toBe(0);
    expect(reporte.totalReembolsado).toBe(0);
    expect(reporte.movimientos).toEqual([]);
    expect(reporte.cobradoPorMetodo).toEqual([]);
  });

  it("excluye pedidos cancelados sin importar la fecha del reembolso", () => {
    const reporte = construirReporteContable(
      [
        pedido({
          estado: "cancelado",
          reembolso_estado: "realizado",
          reembolso_monto: 58,
          reembolso_realizado_en: "2026-12-02T18:00:00.000Z",
        }),
      ],
      NOVIEMBRE,
    );

    expect(reporte.totalReembolsado).toBe(0);
    expect(reporte.totalCobrado).toBe(0);
    expect(reporte.movimientos).toEqual([]);
  });

  it("resuelve el nombre de la sucursal del movimiento", () => {
    const reporte = construirReporteContable(
      [pedido({ sucursal_id: "suc-1" })],
      NOVIEMBRE,
      "",
      {
        nombresSucursales: new Map([["suc-1", "Palma"]]),
      },
    );

    expect(reporte.movimientos[0]).toMatchObject({
      sucursalId: "suc-1",
      sucursalNombre: "Palma",
    });
  });

  it("calcula el IVA incluido en el total", () => {
    const reporte = construirReporteContable(
      [pedido({ total: 100, anticipo: 100, subtotal: 100 })],
      NOVIEMBRE,
    );

    expect(reporte.movimientos[0].subtotal).toBe(86.21);
    expect(reporte.movimientos[0].iva).toBe(13.79);
  });

  it("agrupa ventas y cobros por día", () => {
    const reporte = construirReporteContable(
      [
        pedido({
          saldo_cobrado: true,
          saldo_metodo_pago: "Efectivo",
          saldo_cobrado_en: "2026-11-12T10:00:00.000Z",
        }),
      ],
      NOVIEMBRE,
    );

    expect(reporte.porDia).toEqual([
      {
        fecha: "2026-11-10",
        pedidos: 1,
        vendido: 116,
        cobrado: 58,
        saldoPendiente: 0,
      },
      {
        fecha: "2026-11-12",
        pedidos: 0,
        vendido: 0,
        cobrado: 58,
        saldoPendiente: 0,
      },
    ]);
  });

  it("no suma saldo pendiente cuando ya fue cobrado", () => {
    const reporte = construirReporteContable(
      [
        pedido({
          saldo_cobrado: true,
          saldo_metodo_pago: "Efectivo",
          saldo_cobrado_en: "2026-11-15T10:00:00.000Z",
        }),
      ],
      NOVIEMBRE,
    );

    expect(reporte.saldoPendiente).toBe(0);
  });

  it("resuelve vendedor y quién cobró el saldo", () => {
    const nombres = new Map([
      ["v1", "Jessica Herrera"],
      ["v2", "Carlos Ruiz"],
    ]);
    const reporte = construirReporteContable(
      [
        pedido({
          saldo_cobrado: true,
          saldo_metodo_pago: "Efectivo",
          saldo_cobrado_en: "2026-11-12T10:00:00.000Z",
          saldo_cobrado_por: "v2",
        }),
      ],
      NOVIEMBRE,
      "",
      { nombresVendedores: nombres },
    );

    expect(reporte.movimientos[0]).toMatchObject({
      tipo: "Anticipo",
      vendedorNombre: "Jessica Herrera",
      cobradoPorNombre: "Jessica Herrera",
    });
    expect(reporte.movimientos[1]).toMatchObject({
      tipo: "Saldo",
      vendedorNombre: "Jessica Herrera",
      cobradoPorNombre: "Carlos Ruiz",
    });
    expect(reporte.porVendedor).toEqual([
      {
        vendedorId: "v1",
        vendedorNombre: "Jessica Herrera",
        pedidos: 1,
        vendido: 116,
        cobrado: 116,
      },
    ]);
    expect(reporte.porCobrador).toEqual([
      {
        cobradorId: "v2",
        cobradorNombre: "Carlos Ruiz",
        movimientos: 1,
        cobrado: 58,
      },
      {
        cobradorId: "v1",
        cobradorNombre: "Jessica Herrera",
        movimientos: 1,
        cobrado: 58,
      },
    ]);
  });

  it("agrupa el cobro del saldo por fecha de México", () => {
    const pagado = pedido({
      saldo_cobrado: true,
      saldo_metodo_pago: "Efectivo",
      saldo_cobrado_en: "2026-11-13T01:00:00.000Z",
    });

    const reporte = construirReporteContable([pagado], {
      desde: "2026-11-12",
      hasta: "2026-11-12",
    });

    expect(reporte.totalCobrado).toBe(58);
    expect(reporte.movimientos[0]).toMatchObject({
      tipo: "Saldo",
      fechaCobro: "2026-11-12",
    });
    expect(
      reporte.porDia.find((dia) => dia.fecha === "2026-11-12")?.cobrado,
    ).toBe(58);
  });

  it("resuelve el nombre de la marca del movimiento", () => {
    const reporte = construirReporteContable(
      [pedido({ marca_id: "mar-1" })],
      NOVIEMBRE,
      "",
      {
        nombresMarcas: new Map([["mar-1", "Picfoto"]]),
      },
    );

    expect(reporte.movimientos[0]).toMatchObject({
      marcaId: "mar-1",
      marcaNombre: "Picfoto",
    });
  });

  it("agrupa ventas y cobros por sucursal", () => {
    const nombres = new Map([
      ["s1", "Palma"],
      ["s2", "Cuba"],
    ]);
    const reporte = construirReporteContable(
      [
        pedido({ id: "p1", sucursal_id: "s1" }),
        pedido({
          id: "p2",
          sucursal_id: "s2",
          total: 200,
          anticipo: 200,
          subtotal: 200,
        }),
      ],
      NOVIEMBRE,
      "",
      { nombresSucursales: nombres },
    );

    expect(reporte.porSucursal).toEqual([
      {
        sucursalId: "s2",
        sucursalNombre: "Cuba",
        pedidos: 1,
        vendido: 200,
        cobrado: 200,
        saldoPendiente: 0,
      },
      {
        sucursalId: "s1",
        sucursalNombre: "Palma",
        pedidos: 1,
        vendido: 116,
        cobrado: 58,
        saldoPendiente: 58,
      },
    ]);
  });

  it("filtra por vendedor y agrupa sus ventas", () => {
    const nombres = new Map([
      ["v1", "Jessica Herrera"],
      ["v2", "Carlos Ruiz"],
    ]);
    const reporte = construirReporteContable(
      [
        pedido({ id: "p1", cajero_id: "v1" }),
        pedido({ id: "p2", cajero_id: "v2", total: 200, anticipo: 200 }),
      ],
      NOVIEMBRE,
      "",
      { vendedorId: "v1", nombresVendedores: nombres },
    );

    expect(reporte.totalPedidos).toBe(1);
    expect(reporte.totalVendido).toBe(116);
    expect(reporte.movimientos).toHaveLength(1);
    expect(reporte.porVendedor).toEqual([
      {
        vendedorId: "v1",
        vendedorNombre: "Jessica Herrera",
        pedidos: 1,
        vendido: 116,
        cobrado: 58,
      },
    ]);
  });

  it("filtra ventas sin vendedor", () => {
    const reporte = construirReporteContable(
      [
        pedido({ id: "p1", cajero_id: "v1" }),
        pedido({ id: "p2", cajero_id: null }),
      ],
      NOVIEMBRE,
      "",
      { vendedorId: "sin_vendedor" },
    );

    expect(reporte.totalPedidos).toBe(1);
    expect(reporte.porVendedor[0].vendedorNombre).toBe("Sin vendedor");
  });

  it("atribuye el anticipo a la fecha real de cobro registrada", () => {
    const conAnticipoTardio = pedido({
      fecha_recepcion: "2026-10-28",
      pagos_pedido: [
        {
          tipo: "anticipo",
          metodo_pago: "Efectivo",
          monto: 58,
          cobrado_por: "v1",
          cobrado_en: "2026-11-02T18:00:00.000Z",
        },
      ],
    });

    const noviembre = construirReporteContable(
      [conAnticipoTardio],
      NOVIEMBRE,
    );

    expect(noviembre.totalVendido).toBe(0);
    expect(noviembre.totalCobrado).toBe(58);
    expect(noviembre.movimientos[0]).toMatchObject({
      tipo: "Anticipo",
      fechaCobro: "2026-11-02",
    });
  });

  it("prefiere la fecha de cobro sobre la recepción para el anticipo", () => {
    const reporte = construirReporteContable(
      [
        pedido({
          fecha_recepcion: "2026-11-10",
          pagos_pedido: [
            {
              tipo: "anticipo",
              metodo_pago: "Tarjeta",
              monto: 58,
              cobrado_por: "v1",
              cobrado_en: "2026-11-12T18:00:00.000Z",
            },
          ],
        }),
      ],
      NOVIEMBRE,
    );

    expect(reporte.movimientos[0]).toMatchObject({
      tipo: "Anticipo",
      fechaCobro: "2026-11-12",
    });
    expect(
      reporte.porDia.find((dia) => dia.fecha === "2026-11-12")?.cobrado,
    ).toBe(58);
  });
});
