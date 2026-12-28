import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModalDatosFiscales } from "./ModalDatosFiscales";
import type { Pedido } from "@/lib/supabase/types";

vi.mock("@/lib/services/clientesFiscales", () => ({
  buscarClienteFiscal: vi.fn().mockResolvedValue(null),
  buscarClienteFiscalPorRfc: vi.fn().mockResolvedValue(null),
}));

const pedidoBase = {
  id: "p1",
  numero_pedido: "PIC-001",
  cliente_nombre: "Ana López",
  cliente_telefono: "5551234567",
  cliente_email: "ana@correo.com",
  cliente_rfc: "",
  cliente_razon_social: "",
  cliente_regimen_fiscal: "",
  cliente_uso_cfdi: "",
  cliente_cp_fiscal: "",
  total: 116,
  anticipo: 116,
} as unknown as Pedido;

describe("ModalDatosFiscales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("muestra errores y no guarda con datos incompletos", async () => {
    const user = userEvent.setup();
    const onGuardar = vi.fn();
    render(
      <ModalDatosFiscales
        pedido={pedidoBase}
        onClose={vi.fn()}
        onGuardar={onGuardar}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Solo guardar" }));

    expect(
      await screen.findByText(/Revisa los datos fiscales/i),
    ).toBeInTheDocument();
    expect(onGuardar).not.toHaveBeenCalled();
  });

  it("guarda los datos fiscales completos y normalizados", async () => {
    const user = userEvent.setup();
    const onGuardar = vi.fn().mockResolvedValue(undefined);
    render(
      <ModalDatosFiscales
        pedido={pedidoBase}
        onClose={vi.fn()}
        onGuardar={onGuardar}
        onGuardarYFacturar={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/^RFC/i), "abc010101ab1");
    await user.type(screen.getByLabelText(/Razón social/i), "ACME SA DE CV");
    await user.selectOptions(screen.getByLabelText(/Régimen fiscal/i), "601");
    await user.selectOptions(screen.getByLabelText(/Uso de CFDI/i), "G03");
    await user.type(screen.getByLabelText(/Código postal fiscal/i), "06450");

    await user.click(screen.getByRole("button", { name: "Solo guardar" }));

    await waitFor(() => {
      expect(onGuardar).toHaveBeenCalledWith(
        expect.objectContaining({
          cliente_rfc: "ABC010101AB1",
          cliente_razon_social: "ACME SA DE CV",
          cliente_regimen_fiscal: "601",
          cliente_uso_cfdi: "G03",
          cliente_cp_fiscal: "06450",
          cliente_email: "ana@correo.com",
        }),
      );
    });
  });

  it("deshabilita Guardar y facturar con RFC de público en general", () => {
    render(
      <ModalDatosFiscales
        pedido={{ ...pedidoBase, cliente_rfc: "XAXX010101000" }}
        onClose={vi.fn()}
        onGuardar={vi.fn()}
        onGuardarYFacturar={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: /Guardar y facturar/i }),
    ).toBeDisabled();
  });
});
