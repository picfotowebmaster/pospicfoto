import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ReportesContables } from "./ReportesContables";

const mockUseReportes = vi.hoisted(() => vi.fn());

vi.mock("@/lib/hooks/useAuth", () => ({
  useAuth: () => ({ signOut: vi.fn() }),
}));

vi.mock("@/lib/hooks/useReportesContables", () => ({
  useReportesContables: mockUseReportes,
}));

vi.mock("@/components/ui/ThemeToggle", () => ({
  ThemeToggle: () => <button type="button">Tema</button>,
}));

vi.mock("@/components/ui/Logo", () => ({
  Logo: () => <span />,
}));

vi.mock("next/dynamic", () => ({
  default: () => () => <div data-testid="grafica" />,
}));

function reporteVacio(overrides = {}) {
  return {
    periodo: "mes",
    setPeriodo: vi.fn(),
    desdeCustom: "",
    setDesdeCustom: vi.fn(),
    hastaCustom: "",
    setHastaCustom: vi.fn(),
    metodoPago: "",
    setMetodoPago: vi.fn(),
    vendedorId: "",
    setVendedorId: vi.fn(),
    vendedores: [],
    sucursales: [],
    sucursalSeleccionada: "",
    setSucursalSeleccionada: vi.fn(),
    sucursalEfectiva: null,
    marcas: [],
    marcaSeleccionada: "",
    setMarcaSeleccionada: vi.fn(),
    marcaEfectiva: null,
    rango: { desde: "2026-11-01", hasta: "2026-11-30" },
    rangoValido: true,
    reporte: {
      totalVendido: 999,
      totalCobrado: 888,
      totalReembolsado: 0,
      saldoPendiente: 111,
      totalPedidos: 7,
      ticketPromedio: 142.71,
      porDia: [],
      movimientos: [],
      porVendedor: [],
      porCobrador: [],
      porSucursal: [],
      cobradoPorMetodo: [],
    },
    cargando: false,
    error: null,
    recargar: vi.fn(),
    gastos: [],
    totalGastos: 0,
    gastosPorSucursal: new Map<string, number>(),
    gastosCargando: false,
    errorGastos: null,
    crearGasto: vi.fn(),
    anularGasto: vi.fn(),
    resumenEfectivo: [],
    resumenEfectivoTotales: {
      efectivo_cobrado: 0,
      efectivo_cancelados: 0,
      ingresos: 0,
      gastos: 0,
      retiros: 0,
      reembolsos_efectivo: 0,
      reembolsos_sin_metodo: 0,
      neto: 0,
    },
    resumenCargando: false,
    errorResumenEfectivo: null,
    reembolsosPendientes: [],
    totalReembolsosPendientes: 0,
    reembolsosCargando: false,
    errorReembolsos: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ReportesContables", () => {
  it("muestra el reporte completo de la sucursal a mostrador", () => {
    const base = reporteVacio();
    base.reporte = {
      ...base.reporte,
      movimientos: [
        {
          pedidoId: "p1",
          numeroPedido: "PIC-CUB-00092",
          clienteNombre: "Baldemar Menchaca",
          clienteRfc: null,
          sucursalId: "suc-1",
          sucursalNombre: "Palma",
          marcaId: "mar-1",
          marcaNombre: "Picfoto",
          vendedorId: "u1",
          vendedorNombre: "Jesus",
          cobradoPorId: "u1",
          cobradoPorNombre: "Jesus",
          fechaVenta: "2026-11-12",
          fechaCobro: "2026-11-12",
          tipo: "Anticipo",
          metodoPago: "Efectivo",
          importe: 126,
          subtotal: 155.17,
          iva: 24.83,
          total: 180,
          estado: "pendiente",
          facturaFolio: null,
          facturaUuid: null,
          facturaEstado: null,
        },
      ],
    } as unknown as typeof base.reporte;
    mockUseReportes.mockReturnValue(base);

    render(
      <ReportesContables
        rol="mostrador"
        puedeVerTodo={false}
        sucursalId="suc-1"
        sucursalNombre="Palma"
        marcaId="mar-1"
        marcaNombre="Picfoto"
      />,
    );

    expect(screen.getByText("Reportes contables")).toBeInTheDocument();
    expect(screen.getByText("Vendido")).toBeInTheDocument();
    expect(screen.getByText("$999.00")).toBeInTheDocument();
    expect(screen.getAllByText("$888.00").length).toBeGreaterThan(0);
    expect(screen.getByText("Ventas por vendedor")).toBeInTheDocument();
    expect(screen.getByText("Movimientos del periodo")).toBeInTheDocument();
    expect(screen.getByText("PIC-CUB-00092")).toBeInTheDocument();
    expect(screen.getByText("$126.00")).toBeInTheDocument();
    expect(screen.getByText(/Sucursal: Palma/i)).toBeInTheDocument();
    expect(screen.getByText(/Marca: Picfoto/i)).toBeInTheDocument();
    expect(screen.getByText(/Descargar movimientos CSV/i)).toBeInTheDocument();
    expect(screen.getByText(/Descargar corte CSV/i)).toBeInTheDocument();
    expect(screen.queryByText("Mis ventas")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/Vendedor/i),
    ).not.toBeInTheDocument();
  });

  it("muestra el neto por sucursal descontando gastos", () => {
    const base = reporteVacio();
    base.reporte = {
      ...base.reporte,
      porSucursal: [
        {
          sucursalId: "s-1",
          sucursalNombre: "Palma",
          pedidos: 2,
          vendido: 500,
          cobrado: 400,
          saldoPendiente: 100,
        },
        {
          sucursalId: "s-2",
          sucursalNombre: "Cuba",
          pedidos: 1,
          vendido: 300,
          cobrado: 300,
          saldoPendiente: 0,
        },
      ],
    } as unknown as typeof base.reporte;
    base.totalGastos = 50;
    base.gastosPorSucursal = new Map([["s-2", 50]]);
    mockUseReportes.mockReturnValue(base);

    render(
      <ReportesContables
        rol="admin"
        puedeVerTodo
        sucursalId={null}
        sucursalNombre={null}
        marcaId={null}
        marcaNombre={null}
      />,
    );

    expect(
      screen.getByText("Resumen por sucursal (cobrado − gastos)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Palma")).toBeInTheDocument();
    expect(screen.getByText("Cuba")).toBeInTheDocument();
    expect(screen.getAllByText("$400.00").length).toBeGreaterThan(0);
    expect(screen.getByText("$250.00")).toBeInTheDocument();
    expect(
      screen.getByText("Neto (cobrado − gastos)"),
    ).toBeInTheDocument();
  });

  it("muestra tarjetas y movimientos a admin y contador", () => {
    mockUseReportes.mockReturnValue(reporteVacio());

    render(
      <ReportesContables
        rol="admin"
        puedeVerTodo
        sucursalId={null}
        sucursalNombre={null}
        marcaId={null}
        marcaNombre={null}
      />,
    );

    expect(screen.getByText("Reportes contables")).toBeInTheDocument();
    expect(screen.getByText("Vendido")).toBeInTheDocument();
    expect(screen.getByText("$999.00")).toBeInTheDocument();
    expect(screen.getAllByText("$888.00").length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Vendedor/i)).toBeInTheDocument();
  });

  it("bloquea la exportación si fallan los gastos de caja", () => {
    const base = reporteVacio({ errorGastos: "fallo de red" });
    base.reporte = {
      ...base.reporte,
      porDia: [
        {
          fecha: "2026-11-01",
          pedidos: 1,
          vendido: 100,
          cobrado: 100,
          saldoPendiente: 0,
        },
      ],
    } as unknown as typeof base.reporte;
    mockUseReportes.mockReturnValue(base);

    render(
      <ReportesContables
        rol="mostrador"
        puedeVerTodo={false}
        sucursalId="suc-1"
        sucursalNombre="Palma"
        marcaId="mar-1"
        marcaNombre="Picfoto"
      />,
    );

    expect(
      screen.getByRole("button", { name: /Descargar corte CSV/i }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Descargar gastos CSV/i }),
    ).toBeDisabled();
    expect(
      screen
        .getAllByRole("alert")
        .some((elemento) =>
          /No se pudieron cargar los gastos/i.test(elemento.textContent ?? ""),
        ),
    ).toBe(true);
  });

  it("permite exportar el corte si solo hay gastos y no ventas", () => {
    const base = reporteVacio();
    base.reporte = {
      ...base.reporte,
      porDia: [],
    } as unknown as typeof base.reporte;
    base.gastos = [
      {
        id: "g1",
        sucursal_id: "suc-1",
        concepto: "Tinta",
        categoria: "Insumos",
        monto: 30,
        fecha: "2026-11-01",
        tipo: "gasto",
        registrado_por: "u1",
        registrado_por_nombre: "Jessica",
        created_at: "2026-11-01T10:00:00.000Z",
        anulado: false,
      },
    ] as unknown as typeof base.gastos;
    base.totalGastos = 30;
    base.resumenEfectivo = [
      {
        sucursal_id: "suc-1",
        efectivo_cobrado: 100,
        efectivo_cancelados: 10,
        ingresos: 0,
        gastos: 30,
        retiros: 0,
        reembolsos_efectivo: 0,
        reembolsos_sin_metodo: 0,
        neto: 70,
      },
    ] as unknown as typeof base.resumenEfectivo;
    base.resumenEfectivoTotales = {
      efectivo_cobrado: 100,
      efectivo_cancelados: 10,
      ingresos: 0,
      gastos: 30,
      retiros: 0,
      reembolsos_efectivo: 0,
      reembolsos_sin_metodo: 0,
      neto: 70,
    } as unknown as typeof base.resumenEfectivoTotales;
    mockUseReportes.mockReturnValue(base);

    render(
      <ReportesContables
        rol="admin"
        puedeVerTodo
        sucursalId={null}
        sucursalNombre={null}
        marcaId={null}
        marcaNombre={null}
      />,
    );

    expect(
      screen.getByRole("button", { name: /Descargar corte CSV/i }),
    ).toBeEnabled();
    expect(
      screen.getByText(/10\.00 de ventas canceladas/),
    ).toBeInTheDocument();
  });

  it("oculta el efectivo cuando hay filtro de vendedor", () => {
    const base = reporteVacio();
    base.vendedorId = "u1";
    base.resumenEfectivoTotales = {
      efectivo_cobrado: 100,
      efectivo_cancelados: 0,
      ingresos: 0,
      gastos: 0,
      retiros: 0,
      reembolsos_efectivo: 0,
      reembolsos_sin_metodo: 0,
      neto: 100,
    } as unknown as typeof base.resumenEfectivoTotales;
    mockUseReportes.mockReturnValue(base);

    render(
      <ReportesContables
        rol="admin"
        puedeVerTodo
        sucursalId={null}
        sucursalNombre={null}
        marcaId={null}
        marcaNombre={null}
      />,
    );

    expect(
      screen.getByText(/El efectivo es por sucursal y no se filtra/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Efectivo neto")).not.toBeInTheDocument();
  });

  it("muestra los reembolsos pendientes con su antigüedad", () => {
    const base = reporteVacio();
    base.reembolsosPendientes = [
      {
        id: "r1",
        numeroPedido: "PIC-CUB-00100",
        clienteNombre: "Cliente Prueba",
        monto: 2600,
        fechaCancelacion: "2026-11-24",
        diasPendiente: 5,
        sucursalNombre: "Cuba",
        marcaNombre: "Picfoto",
        vendedorNombre: "Adriana",
        canceladoPorNombre: "Camila",
      },
    ] as unknown as typeof base.reembolsosPendientes;
    base.totalReembolsosPendientes = 2600;
    mockUseReportes.mockReturnValue(base);

    render(
      <ReportesContables
        rol="admin"
        puedeVerTodo
        sucursalId={null}
        sucursalNombre={null}
        marcaId={null}
        marcaNombre={null}
      />,
    );

    expect(screen.getByText("Reembolsos pendientes")).toBeInTheDocument();
    expect(screen.getByText("PIC-CUB-00100")).toBeInTheDocument();
    expect(screen.getAllByText("$2,600.00").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/1 con más de 2 días \(48 h\) pendientes/i),
    ).toBeInTheDocument();
  });

  it("pagina los movimientos del periodo", () => {
    const base = reporteVacio();
    const movimientos = Array.from({ length: 25 }, (_, indice) => ({
      pedidoId: `p${indice + 1}`,
      numeroPedido: `PIC-${String(indice + 1).padStart(3, "0")}`,
      clienteNombre: `Cliente ${indice + 1}`,
      clienteRfc: null,
      sucursalId: "suc-1",
      sucursalNombre: "Cuba",
      marcaId: "mar-1",
      marcaNombre: "Picfoto",
      vendedorId: "u1",
      vendedorNombre: "Adriana",
      cobradoPorId: "u1",
      cobradoPorNombre: "Adriana",
      fechaVenta: "2026-11-27",
      fechaCobro: "2026-11-27",
      tipo: "Anticipo",
      metodoPago: "Tarjeta",
      importe: 100,
      subtotal: 86.21,
      iva: 13.79,
      total: 100,
      estado: "pendiente",
      facturaFolio: null,
      facturaUuid: null,
      facturaEstado: null,
    }));
    base.reporte = {
      ...base.reporte,
      movimientos,
    } as unknown as typeof base.reporte;
    mockUseReportes.mockReturnValue(base);

    render(
      <ReportesContables
        rol="admin"
        puedeVerTodo
        sucursalId={null}
        sucursalNombre={null}
        marcaId={null}
        marcaNombre={null}
      />,
    );

    expect(screen.getByText("PIC-001")).toBeInTheDocument();
    expect(screen.getByText("PIC-020")).toBeInTheDocument();
    expect(screen.queryByText("PIC-021")).not.toBeInTheDocument();
    expect(screen.getByText("Página 1 de 2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));

    expect(screen.getByText("PIC-021")).toBeInTheDocument();
    expect(screen.getByText("PIC-025")).toBeInTheDocument();
    expect(screen.queryByText("PIC-001")).not.toBeInTheDocument();
  });
});
