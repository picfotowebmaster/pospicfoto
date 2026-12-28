import { describe, expect, it } from "vitest";
import {
  cpValido,
  datosFiscalesCompletos,
  pedidoPagado,
  rfcValido,
  validarDatosFiscales,
} from "./fiscal";

describe("rfcValido", () => {
  it("acepta RFC de persona física y moral", () => {
    expect(rfcValido("XAXX010101000")).toBe(true);
    expect(rfcValido("ABC010101AB1")).toBe(true);
  });

  it("rechaza RFC incompletos", () => {
    expect(rfcValido("")).toBe(false);
    expect(rfcValido("ABC123")).toBe(false);
  });
});

describe("cpValido", () => {
  it("acepta cinco dígitos", () => {
    expect(cpValido("06450")).toBe(true);
  });

  it("rechaza longitudes distintas", () => {
    expect(cpValido("6450")).toBe(false);
    expect(cpValido("064500")).toBe(false);
  });
});

describe("pedidoPagado", () => {
  it("considera pagado cuando el saldo fue cobrado", () => {
    expect(pedidoPagado({ total: 100, anticipo: 70, saldo_cobrado: true })).toBe(true);
  });

  it("considera pagado cuando el anticipo cubre el total", () => {
    expect(pedidoPagado({ total: 100, anticipo: 100 })).toBe(true);
  });

  it("considera pendiente cuando queda saldo", () => {
    expect(pedidoPagado({ total: 100, anticipo: 70 })).toBe(false);
  });
});

describe("validarDatosFiscales", () => {
  const completos = {
    cliente_rfc: "ABC010101AB1",
    cliente_razon_social: "ACME SA DE CV",
    cliente_regimen_fiscal: "601",
    cliente_uso_cfdi: "G03",
    cliente_cp_fiscal: "06450",
    cliente_email: "cliente@correo.com",
  };

  it("acepta datos fiscales completos y válidos", () => {
    expect(validarDatosFiscales(completos)).toEqual([]);
    expect(datosFiscalesCompletos(completos)).toBe(true);
  });

  it("reporta los datos faltantes con mensajes claros", () => {
    const errores = validarDatosFiscales({
      ...completos,
      cliente_rfc: "",
      cliente_razon_social: "",
      cliente_email: "",
    });

    expect(errores).toEqual(
      expect.arrayContaining(["RFC", "Razón social", "Correo electrónico"]),
    );
  });

  it("rechaza RFC público general para factura individual", () => {
    const errores = validarDatosFiscales({
      ...completos,
      cliente_rfc: "XAXX010101000",
    });

    expect(errores[0]).toMatch(/público en general/i);
  });

  it("valida catálogos, CP y correo", () => {
    const errores = validarDatosFiscales({
      ...completos,
      cliente_regimen_fiscal: "999",
      cliente_uso_cfdi: "ZZZ",
      cliente_cp_fiscal: "123",
      cliente_email: "correo-invalido",
    });

    expect(errores).toEqual(
      expect.arrayContaining([
        "Régimen fiscal inválido",
        "Uso de CFDI inválido",
        "Código postal fiscal inválido",
        "Correo electrónico inválido",
      ]),
    );
  });
});
