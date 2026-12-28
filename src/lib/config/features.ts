import { puedeOperarFacturacion } from "@/lib/utils/roles";

export function facturacionHabilitada(): boolean {
  return process.env.NEXT_PUBLIC_FACTURACION_HABILITADA === "true";
}

export function facturacionDisponibleParaRol(
  rol: string | null | undefined,
): boolean {
  return facturacionHabilitada() && puedeOperarFacturacion(rol);
}

export const MENSAJE_FACTURACION_DESHABILITADA =
  "La facturación está temporalmente deshabilitada.";
