import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReembolsosPendientesPanel } from "./ReembolsosPendientesPanel";
import type { ReembolsoPendiente } from "@/lib/utils/reportesContables";

function reembolso(
  overrides: Partial<ReembolsoPendiente> = {},
): ReembolsoPendiente {
  return {
    id: "r1",
    numeroPedido: "PIC-PAL-00100",
    clienteNombre: "Ana López",
    monto: 120,
    fechaCancelacion: "2026-11-10",
    diasPendiente: 1,
    sucursalNombre: "Palma",
    marcaNombre: "Picfoto",
    vendedorNombre: "Jesús",
    canceladoPorNombre: "Admin",
    ...overrides,
  };
}

describe("ReembolsosPendientesPanel", () => {
  it("muestra un estado neutro cuando no hay pendientes", () => {
    render(
      <ReembolsosPendientesPanel
        reembolsos={[]}
        total={0}
        cargando={false}
        error={null}
      />,
    );

    expect(screen.getByText("Sin reembolsos pendientes")).toBeInTheDocument();
    expect(screen.queryByText("Reembolsos pendientes")).not.toBeInTheDocument();
  });

  it("muestra error con reintento y sin estados de carga o vacío", async () => {
    const user = userEvent.setup();
    const onReintentar = vi.fn();
    render(
      <ReembolsosPendientesPanel
        reembolsos={[]}
        total={0}
        cargando={false}
        error="fallo de red"
        onReintentar={onReintentar}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("fallo de red");
    expect(screen.queryByText("Sin reembolsos pendientes")).not.toBeInTheDocument();
    expect(screen.queryByText(/Cargando reembolsos/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Reintentar/i }));
    expect(onReintentar).toHaveBeenCalledTimes(1);
  });

  it("muestra sucursal, marca y enlace al pedido para admin", () => {
    render(
      <ReembolsosPendientesPanel
        reembolsos={[
          reembolso({ diasPendiente: 3 }),
          reembolso({ id: "r2", numeroPedido: "PIC-PAL-00101" }),
        ]}
        total={240}
        cargando={false}
        error={null}
        mostrarContexto
        puedeVerPedido
      />,
    );

    expect(screen.getByText("1 vencido")).toBeInTheDocument();
    expect(screen.getAllByText("Palma").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Picfoto").length).toBeGreaterThan(0);

    const enlace = screen.getByRole("link", {
      name: /Ver pedido PIC-PAL-00100/i,
    });
    expect(enlace).toHaveAttribute(
      "href",
      "/admin/pedidos?pedido=PIC-PAL-00100",
    );
  });

  it("limita la lista inicial y permite mostrar todos", async () => {
    const user = userEvent.setup();
    const reembolsos = Array.from({ length: 12 }, (_, i) =>
      reembolso({
        id: `r${i + 1}`,
        numeroPedido: `PIC-PAL-${String(i + 1).padStart(5, "0")}`,
        clienteNombre: `Cliente ${i + 1}`,
      }),
    );

    render(
      <ReembolsosPendientesPanel
        reembolsos={reembolsos}
        total={1440}
        cargando={false}
        error={null}
      />,
    );

    expect(screen.queryByText("Cliente 12")).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /Mostrar todos \(12\)/i }),
    );
    expect(screen.getByText("Cliente 12")).toBeInTheDocument();
  });

  it("registra el reembolso directamente desde el panel", async () => {
    const user = userEvent.setup();
    const onRegistrarReembolso = vi.fn().mockResolvedValue(undefined);

    render(
      <ReembolsosPendientesPanel
        reembolsos={[reembolso()]}
        total={120}
        cargando={false}
        error={null}
        puedeVerPedido
        puedeRegistrarReembolso
        onRegistrarReembolso={onRegistrarReembolso}
      />,
    );

    await user.click(
      screen.getByRole("button", {
        name: /Registrar reembolso PIC-PAL-00100/i,
      }),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText(/Método del reembolso/i),
      "Tarjeta",
    );
    await user.click(
      screen.getByRole("button", { name: /Marcar reembolso realizado/i }),
    );

    expect(onRegistrarReembolso).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r1" }),
      "Tarjeta",
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });
});
