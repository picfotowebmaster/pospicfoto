import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { CajaClient } from "./CajaClient";

vi.mock("@/lib/hooks/useAuth", () => ({
  useAuth: () => ({ signOut: vi.fn() }),
}));

vi.mock("@/components/ui/ThemeToggle", () => ({
  ThemeToggle: () => <button type="button">Tema</button>,
}));

vi.mock("@/components/ui/Logo", () => ({
  Logo: () => <span />,
}));

vi.mock("@/lib/services/caja", () => ({
  obtenerCorteCaja: vi.fn(),
  obtenerResumenEfectivoPeriodo: vi.fn().mockResolvedValue([]),
  abrirCaja: vi.fn().mockResolvedValue(undefined),
  cerrarCaja: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/services/gastos", () => ({
  listarMovimientosCaja: vi.fn().mockResolvedValue([]),
  crearGastoCaja: vi.fn().mockResolvedValue(undefined),
  anularGastoCaja: vi.fn().mockResolvedValue(undefined),
}));

import {
  obtenerCorteCaja,
  obtenerResumenEfectivoPeriodo,
} from "@/lib/services/caja";

const corteAbierto = {
  sucursal_id: "s1",
  fecha: "2026-11-27",
  fondo_inicial: 500,
  efectivo_cobrado: 1000,
  efectivo_cancelados: 100,
  ingresos: 0,
  gastos: 200,
  retiros: 2000,
  reembolsos_efectivo: 50,
  reembolsos_sin_metodo: 25,
  efectivo_esperado: -750,
  efectivo_contado: null,
  diferencia: null,
  estado: "abierta" as const,
  abierta_por_nombre: "Adriana",
  cerrada_por_nombre: null,
  abierta_en: "2026-11-27T18:00:00.000Z",
  cerrada_en: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("CajaClient", () => {
  it("muestra el desglose del corte y el estado", async () => {
    vi.mocked(obtenerCorteCaja).mockResolvedValue(corteAbierto);

    render(
      <CajaClient
        rol="mostrador"
        puedeVerTodo={false}
        puedeAnular={false}
        sucursalFijaId="s1"
        sucursales={[{ id: "s1", nombre: "Cuba" }]}
        marcaFijaId="mar-1"
        marcas={[{ id: "mar-1", nombre: "Framex" }]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Efectivo esperado")).toBeInTheDocument();
    });

    expect(screen.getByText("Abierta")).toBeInTheDocument();
    expect(screen.getByText("Fondo inicial")).toBeInTheDocument();
    expect(screen.getByText("$500.00")).toBeInTheDocument();
    expect(screen.getByText("$1,000.00")).toBeInTheDocument();
    expect(screen.getByText("$2,000.00")).toBeInTheDocument();
    expect(screen.getByText("$50.00")).toBeInTheDocument();
    expect(screen.getByText("$25.00")).toBeInTheDocument();
    expect(screen.getByText("-$750.00")).toBeInTheDocument();
    expect(screen.getByText(/Abrió: Adriana/)).toBeInTheDocument();
    expect(
      screen.getByText(/100\.00 de canceladas/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Cerrar caja/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Abrir caja/i }),
    ).not.toBeInTheDocument();
  });

  it("muestra el neto y el resumen por sucursal para admin", async () => {
    vi.mocked(obtenerCorteCaja).mockResolvedValue(corteAbierto);
    vi.mocked(obtenerResumenEfectivoPeriodo).mockResolvedValue([
      {
        sucursal_id: "s1",
        efectivo_cobrado: 1000,
        efectivo_cancelados: 0,
        ingresos: 0,
        gastos: 200,
        retiros: 0,
        reembolsos_efectivo: 0,
        reembolsos_sin_metodo: 0,
        neto: 800,
      },
      {
        sucursal_id: "s2",
        efectivo_cobrado: 500,
        efectivo_cancelados: 0,
        ingresos: 0,
        gastos: 50,
        retiros: 0,
        reembolsos_efectivo: 0,
        reembolsos_sin_metodo: 0,
        neto: 450,
      },
    ]);

    render(
      <CajaClient
        rol="admin"
        puedeVerTodo
        puedeAnular
        sucursalFijaId={null}
        sucursalInicialId="s2"
        sucursales={[
          { id: "s1", nombre: "Cuba" },
          { id: "s2", nombre: "Palma" },
        ]}
        marcaFijaId={null}
        marcaInicialId="mar-1"
        marcas={[
          { id: "mar-1", nombre: "Framex" },
          { id: "mar-2", nombre: "Picfoto" },
        ]}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText("Resumen por sucursal del día"),
      ).toBeInTheDocument();
    });

    expect(obtenerCorteCaja).toHaveBeenCalledWith("s2", expect.any(String));
    expect(screen.getByText("Neto del día")).toBeInTheDocument();
    // Neto del día = 1000 + 0 − 200 − 2000 − 50 = -1250
    expect(screen.getAllByText(/1,250\.00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("$800.00").length).toBeGreaterThan(0);
    expect(screen.getByText("$450.00")).toBeInTheDocument();
  });
});
