import { beforeEach, describe, expect, it, vi } from "vitest";

const { fromMock, upsertMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  upsertMock: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  supabase: { from: fromMock },
}));

import { guardarClienteFiscal } from "./clientesFiscales";

const datosCompletos = {
  requiere_factura: true,
  cliente_rfc: "abc010101ab1",
  cliente_razon_social: "ACME SA DE CV",
  cliente_regimen_fiscal: "601",
  cliente_uso_cfdi: "G03",
  cliente_cp_fiscal: "06450",
  email: "cliente@correo.com",
  telefono: "5551234567",
};

describe("guardarClienteFiscal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fromMock.mockReturnValue({ upsert: upsertMock });
    upsertMock.mockResolvedValue({ error: null });
  });

  it("guarda datos fiscales completos con RFC normalizado", async () => {
    await guardarClienteFiscal(datosCompletos);

    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        rfc: "ABC010101AB1",
        razon_social: "ACME SA DE CV",
        email: "cliente@correo.com",
        telefono: "5551234567",
      }),
      { onConflict: "rfc" },
    );
  });

  it("no guarda datos incompletos", async () => {
    await guardarClienteFiscal({
      ...datosCompletos,
      cliente_cp_fiscal: "",
    });

    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("no guarda el RFC de público en general", async () => {
    await guardarClienteFiscal({
      ...datosCompletos,
      cliente_rfc: "XAXX010101000",
    });

    expect(upsertMock).not.toHaveBeenCalled();
  });
});
