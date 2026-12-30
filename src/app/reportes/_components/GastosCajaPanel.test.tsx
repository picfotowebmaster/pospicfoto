import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GastosCajaPanel } from "./GastosCajaPanel";
import type { GastoCaja } from "@/lib/supabase/types";

function gasto(overrides: Partial<GastoCaja> = {}): GastoCaja {
  return {
    id: "g1",
    sucursal_id: "suc-1",
    marca_id: "mar-1",
    concepto: "Compra de tinta",
    categoria: "Insumos",
    monto: 30,
    fecha: "2026-11-10",
    tipo: "gasto",
    registrado_por: "u1",
    registrado_por_nombre: "Jessica",
    created_at: "2026-11-10T15:00:00.000Z",
    anulado: false,
    ...overrides,
  };
}

function renderPanel(
  overrides: Partial<ComponentProps<typeof GastosCajaPanel>> = {},
) {
  const props = {
    gastos: [] as GastoCaja[],
    totalGastos: 0,
    cargando: false,
    error: null,
    puedeCrear: false,
    puedeAnular: false,
    sucursalFijaId: "suc-1" as string | null,
    sucursales: [],
    marcaFijaId: "mar-1" as string | null,
    marcas: [
      { id: "mar-1", nombre: "Picfoto", codigo: "PIC" },
      { id: "mar-2", nombre: "Framex", codigo: "FRX" },
    ],
    onCrear: vi.fn().mockResolvedValue(undefined),
    onAnular: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };

  render(<GastosCajaPanel {...props} />);
  return props;
}

describe("GastosCajaPanel", () => {
  it("expone labels accesibles y crea un gasto", async () => {
    const user = userEvent.setup();
    const { onCrear } = renderPanel({ puedeCrear: true });

    await user.click(screen.getByRole("button", { name: /Agregar gasto/i }));
    await user.type(screen.getByLabelText(/Concepto/i), "Compra de tinta");
    await user.type(screen.getByLabelText(/Monto/i), "30");
    await user.click(screen.getByRole("button", { name: /Guardar gasto/i }));

    await waitFor(() => expect(onCrear).toHaveBeenCalled());
    expect(onCrear).toHaveBeenCalledWith(
      expect.objectContaining({
        sucursal_id: "suc-1",
        marca_id: "mar-1",
        concepto: "Compra de tinta",
        categoria: null,
        monto: 30,
      }),
    );
  });

  it("muestra sucursal y subtotales cuando no hay sucursal fija", () => {
    renderPanel({
      sucursalFijaId: null,
      marcaFijaId: "mar-1",
      sucursales: [
        { id: "suc-1", nombre: "Palma", codigo: "PAL" },
        { id: "suc-2", nombre: "Cuba", codigo: "CUB" },
      ],
      gastos: [
        gasto({
          id: "g1",
          sucursal_id: "suc-1",
          concepto: "Gasto Palma",
          monto: 10,
        }),
        gasto({
          id: "g2",
          sucursal_id: "suc-2",
          concepto: "Gasto Cuba",
          monto: 30,
        }),
      ],
      totalGastos: 40,
    });

    expect(screen.getByText("Sucursal")).toBeInTheDocument();
    expect(screen.getByText("Subtotal Palma")).toBeInTheDocument();
    expect(screen.getByText("Subtotal Cuba")).toBeInTheDocument();
    expect(screen.getAllByText("$10.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$30.00").length).toBeGreaterThan(0);
  });

  it("separa los gastos por tienda/marca", () => {
    renderPanel({
      sucursalFijaId: "suc-1",
      marcaFijaId: null,
      sucursales: [{ id: "suc-1", nombre: "Cuba", codigo: "CUB" }],
      gastos: [
        gasto({ id: "g1", marca_id: "mar-1", concepto: "Gasto Pic" }),
        gasto({ id: "g2", marca_id: "mar-2", concepto: "Gasto Framex" }),
      ],
      totalGastos: 60,
    });

    expect(screen.getByText("Tienda / Marca")).toBeInTheDocument();
    expect(screen.getByText("Subtotal Picfoto")).toBeInTheDocument();
    expect(screen.getByText("Subtotal Framex")).toBeInTheDocument();
    expect(screen.getAllByText("Picfoto").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Framex").length).toBeGreaterThan(0);
  });

  it("muestra el error de la anulación dentro del modal", async () => {
    const user = userEvent.setup();
    const onAnular = vi.fn().mockRejectedValue(new Error("fallo RPC"));
    renderPanel({
      gastos: [gasto()],
      totalGastos: 30,
      puedeAnular: true,
      onAnular,
    });

    await user.click(
      screen.getByRole("button", { name: /Anular gasto Compra de tinta/i }),
    );
    await user.click(screen.getByRole("button", { name: /^Anular$/i }));

    expect(await screen.findByText(/fallo RPC/i)).toBeInTheDocument();
    expect(onAnular).toHaveBeenCalledWith("g1");
  });

  it("oculta los anulados por defecto y los muestra con el toggle", async () => {
    const user = userEvent.setup();
    renderPanel({
      gastos: [gasto({ id: "g2", concepto: "Gasto anulado", anulado: true })],
      totalGastos: 0,
      puedeAnular: true,
    });

    expect(screen.queryByText("Gasto anulado")).not.toBeInTheDocument();

    await user.click(screen.getByLabelText(/Mostrar anulados/i));

    expect(screen.getByText("Gasto anulado")).toBeInTheDocument();
  });

  it("inicializa la fecha dentro del periodo consultado y avisa fuera de rango", async () => {
    const user = userEvent.setup();
    renderPanel({
      puedeCrear: true,
      rango: { desde: "2020-01-01", hasta: "2020-01-31" },
    });

    await user.click(screen.getByRole("button", { name: /Agregar gasto/i }));
    const fecha = screen.getByLabelText(/^Fecha$/i);
    expect(fecha).toHaveValue("2020-01-31");

    fireEvent.change(fecha, { target: { value: "2020-02-05" } });
    expect(
      screen.getByText(/no aparecerá en el periodo consultado/i),
    ).toBeInTheDocument();
  });

  it("marca errores de campo accesibles al enviar el formulario", async () => {
    const user = userEvent.setup();
    renderPanel({ puedeCrear: true });

    await user.click(screen.getByRole("button", { name: /Agregar gasto/i }));
    await user.click(screen.getByRole("button", { name: /Guardar gasto/i }));

    expect(screen.getByText("Escribe el concepto del gasto.")).toBeInTheDocument();
    expect(screen.getByText("El monto debe ser mayor a cero.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Concepto/i)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText(/Monto/i)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("muestra el error general con opción de reintentar", async () => {
    const user = userEvent.setup();
    const onReintentar = vi.fn();
    renderPanel({
      error: "fallo de red",
      onReintentar,
    });

    expect(screen.getByRole("alert")).toHaveTextContent("fallo de red");
    await user.click(screen.getByRole("button", { name: /Reintentar/i }));
    expect(onReintentar).toHaveBeenCalledTimes(1);
  });
});
