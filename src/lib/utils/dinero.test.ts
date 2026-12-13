import { describe, expect, it } from "vitest";
import {
  formatearMxn,
  parsearPrecioMxn,
  redondearCentavos,
} from "./dinero";

describe("redondearCentavos", () => {
  it("redondea a dos decimales", () => {
    expect(redondearCentavos(1.005)).toBe(1.01);
    expect(redondearCentavos(99.994)).toBe(99.99);
    expect(redondearCentavos(0.335)).toBe(0.34);
  });

  it("devuelve 0 para valores no finitos", () => {
    expect(redondearCentavos(Number.NaN)).toBe(0);
    expect(redondearCentavos(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("parsearPrecioMxn", () => {
  it("acepta números", () => {
    expect(parsearPrecioMxn(125.5)).toBe(125.5);
    expect(parsearPrecioMxn(99.999)).toBe(100);
  });

  it("acepta punto decimal", () => {
    expect(parsearPrecioMxn("1234.50")).toBe(1234.5);
  });

  it("acepta coma decimal", () => {
    expect(parsearPrecioMxn("1,50")).toBe(1.5);
    expect(parsearPrecioMxn("0,99")).toBe(0.99);
  });

  it("interpreta la coma de tres dígitos como separador de miles", () => {
    expect(parsearPrecioMxn("1,000")).toBe(1000);
    expect(parsearPrecioMxn("12,500")).toBe(12500);
  });

  it("acepta coma de miles con punto decimal", () => {
    expect(parsearPrecioMxn("1,234.50")).toBe(1234.5);
  });

  it("ignora símbolos de moneda y espacios", () => {
    expect(parsearPrecioMxn("$ 1,234.50")).toBe(1234.5);
  });

  it("devuelve null para vacío o inválido", () => {
    expect(parsearPrecioMxn("")).toBeNull();
    expect(parsearPrecioMxn("   ")).toBeNull();
    expect(parsearPrecioMxn("abc")).toBeNull();
    expect(parsearPrecioMxn("-")).toBeNull();
    expect(parsearPrecioMxn(null)).toBeNull();
    expect(parsearPrecioMxn(undefined)).toBeNull();
  });

  it("rechaza texto que no contiene dígitos", () => {
    expect(parsearPrecioMxn("$")).toBeNull();
  });
});

describe("formatearMxn", () => {
  it("formatea montos en MXN", () => {
    expect(formatearMxn(100)).toBe("$100.00");
    expect(formatearMxn(1234.5)).toBe("$1,234.50");
  });

  it("devuelve guion para valores inválidos", () => {
    expect(formatearMxn(null)).toBe("—");
    expect(formatearMxn(undefined)).toBe("—");
    expect(formatearMxn(Number.NaN)).toBe("—");
  });
});
