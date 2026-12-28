import { afterEach, describe, expect, it } from "vitest";
import {
  facturacionDisponibleParaRol,
  facturacionHabilitada,
} from "./features";

describe("facturacionDisponibleParaRol", () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_FACTURACION_HABILITADA;
  });

  it("depende del flag y del rol autorizado", () => {
    process.env.NEXT_PUBLIC_FACTURACION_HABILITADA = "true";

    expect(facturacionHabilitada()).toBe(true);
    expect(facturacionDisponibleParaRol("admin")).toBe(true);
    expect(facturacionDisponibleParaRol("superadmin")).toBe(true);
    expect(facturacionDisponibleParaRol("contador")).toBe(false);
    expect(facturacionDisponibleParaRol("mostrador")).toBe(false);
    expect(facturacionDisponibleParaRol(null)).toBe(false);
  });

  it("queda deshabilitada para todos si el flag está apagado", () => {
    process.env.NEXT_PUBLIC_FACTURACION_HABILITADA = "false";

    expect(facturacionDisponibleParaRol("admin")).toBe(false);
    expect(facturacionDisponibleParaRol("superadmin")).toBe(false);
  });
});
