const FORMATO_MXN = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Redondea un monto a centavos. Toda aritmética de dinero debe pasar por aquí
 * para que el cliente coincida con las columnas NUMERIC(x,2) de la base.
 */
export function redondearCentavos(valor: number): number {
  if (!Number.isFinite(valor)) return 0;
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

/**
 * Convierte el texto capturado por un usuario a un monto en MXN.
 * - Acepta coma decimal ("1,50" -> 1.5).
 * - Si hay coma y punto, asume coma como separador de miles ("1,234.50" -> 1234.5).
 * - Devuelve null si está vacío o no es un número válido.
 */
export function parsearPrecioMxn(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") {
    return Number.isFinite(input) ? redondearCentavos(input) : null;
  }

  let texto = input.trim();
  if (texto === "") return null;

  texto = texto.replace(/[^\d.,-]/g, "");
  if (texto === "" || texto === "-") return null;

  const tieneComa = texto.includes(",");
  const tienePunto = texto.includes(".");

  if (tieneComa && tienePunto) {
    // Formato es-MX: "1,234.50" -> coma de miles, punto decimal.
    texto = texto.replace(/,/g, "");
  } else if (tieneComa) {
    // Solo coma: "1,50" (decimal) vs "1,000" (miles).
    const partes = texto.split(",");
    const esMiles =
      partes.length === 2 &&
      partes[1].length === 3 &&
      /^\d{1,3}$/.test(partes[0]);
    texto = esMiles ? partes.join("") : texto.replace(",", ".");
  }

  const numero = Number(texto);
  if (!Number.isFinite(numero)) return null;
  return redondearCentavos(numero);
}

/** Formatea un monto en MXN (es-MX). Devuelve "—" para null/NaN. */
export function formatearMxn(valor: number | null | undefined): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) {
    return "—";
  }
  return FORMATO_MXN.format(valor);
}
