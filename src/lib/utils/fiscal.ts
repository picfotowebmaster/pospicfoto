import { REGIMENES_FISCALES, USOS_CFDI } from "./fiscalCatalogos";

export const RFC_PUBLICO_GENERAL = "XAXX010101000";

const REGIMENES_VALIDOS = new Set(REGIMENES_FISCALES.map((r) => r.value));
const USOS_CFDI_VALIDOS = new Set(USOS_CFDI.map((u) => u.value));

export interface DatosFiscalesValidables {
  cliente_rfc?: string | null;
  cliente_razon_social?: string | null;
  cliente_regimen_fiscal?: string | null;
  cliente_uso_cfdi?: string | null;
  cliente_cp_fiscal?: string | null;
  cliente_email?: string | null;
}

export function esRfcPublicoGeneral(rfc: string | null | undefined): boolean {
  return (rfc ?? "").trim().toUpperCase() === RFC_PUBLICO_GENERAL;
}

export function normalizarRfc(valor: string): string {
  return valor.toUpperCase().replace(/[^A-ZÑ&0-9]/g, "");
}

export function rfcValido(rfc: string): boolean {
  return /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(normalizarRfc(rfc));
}

export function cpValido(cp: string): boolean {
  return /^\d{5}$/.test(cp.trim());
}

export function emailValido(email: string | null | undefined): boolean {
  const valor = (email ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor);
}

export function validarDatosFiscales(
  datos: DatosFiscalesValidables,
): string[] {
  const errores: string[] = [];
  const rfc = normalizarRfc(datos.cliente_rfc ?? "");

  if (!rfc) {
    errores.push("RFC");
  } else if (esRfcPublicoGeneral(rfc)) {
    return [
      "RFC de público en general: no permite factura individual, se incluye en la factura global",
    ];
  } else if (!rfcValido(rfc)) {
    errores.push("RFC con formato inválido");
  }

  if (!(datos.cliente_razon_social ?? "").trim()) {
    errores.push("Razón social");
  }

  const regimen = (datos.cliente_regimen_fiscal ?? "").trim();
  if (!regimen) {
    errores.push("Régimen fiscal");
  } else if (!REGIMENES_VALIDOS.has(regimen)) {
    errores.push("Régimen fiscal inválido");
  }

  const uso = (datos.cliente_uso_cfdi ?? "").trim();
  if (!uso) {
    errores.push("Uso de CFDI");
  } else if (!USOS_CFDI_VALIDOS.has(uso)) {
    errores.push("Uso de CFDI inválido");
  }

  const cp = (datos.cliente_cp_fiscal ?? "").trim();
  if (!cp) {
    errores.push("Código postal fiscal");
  } else if (!cpValido(cp)) {
    errores.push("Código postal fiscal inválido");
  }

  const email = (datos.cliente_email ?? "").trim();
  if (!email) {
    errores.push("Correo electrónico");
  } else if (!emailValido(email)) {
    errores.push("Correo electrónico inválido");
  }

  return errores;
}

export function datosFiscalesCompletos(
  datos: DatosFiscalesValidables,
): boolean {
  return validarDatosFiscales(datos).length === 0;
}

export function pedidoPagado(pedido: {
  total: number;
  anticipo: number;
  saldo_cobrado?: boolean | null;
}): boolean {
  const total = Number(pedido.total ?? 0);
  const anticipo = Number(pedido.anticipo ?? 0);
  return Boolean(pedido.saldo_cobrado) || total - anticipo <= 0.01;
}

