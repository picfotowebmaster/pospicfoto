import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PagosPedidoEditor } from "./PagosPedidoEditor";
import type { PagoPedidoEdicion } from "@/lib/supabase/types";

const pagoSaldo: PagoPedidoEdicion = {
  id: "pg1",
  tipo: "saldo",
  metodo_pago: "Efectivo",
  monto: 400,
};

describe("PagosPedidoEditor", () => {
  it("permite cambiar el método de un pago de saldo", async () => {
    const onChange = vi.fn();
    render(
      <PagosPedidoEditor
        pagos={[pagoSaldo]}
        onChange={onChange}
        total={400}
        saldoCobrado
      />,
    );

    await userEvent.selectOptions(
      screen.getByLabelText("Método de pago saldo 1"),
      "Transferencia",
    );

    expect(onChange).toHaveBeenCalledWith([
      { ...pagoSaldo, metodo_pago: "Transferencia" },
    ]);
  });

  it("muestra la diferencia cuando el saldo no cuadra", () => {
    render(
      <PagosPedidoEditor
        pagos={[pagoSaldo]}
        onChange={vi.fn()}
        total={500}
        saldoCobrado
      />,
    );

    expect(screen.getByText(/Diferencia del saldo/)).toHaveTextContent(
      "$100.00 faltante",
    );
  });

  it("agrega un pago de anticipo", async () => {
    const onChange = vi.fn();
    render(
      <PagosPedidoEditor
        pagos={[pagoSaldo]}
        onChange={onChange}
        total={500}
        saldoCobrado
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: /Agregar anticipo/i }),
    );

    expect(onChange).toHaveBeenCalledWith([
      pagoSaldo,
      { tipo: "anticipo", metodo_pago: "Efectivo", monto: 0 },
    ]);
  });
});
