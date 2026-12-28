import { describe, it, expect } from "vitest";
import {
  desglosarLinea,
  desglosarTotales,
  construirDocumentoTxt,
  formatearFechaISO,
  extraerUUIDTimbre,
  pareceXmlCfdi,
} from "./facturacion";

const TASA = 0.16;

describe("desglosarLinea", () => {
  it("desglosa IVA incluido en un precio unitario", () => {
    const d = desglosarLinea(1, 116, TASA);
    expect(d.valorUnitarioNeto).toBe(100);
    expect(d.importeNeto).toBe(100);
    expect(d.importeIVA).toBe(16);
  });

  it("desglosa múltiples cantidades", () => {
    const d = desglosarLinea(3, 116, TASA);
    expect(d.valorUnitarioNeto).toBe(100);
    expect(d.importeNeto).toBe(300);
    expect(d.importeIVA).toBe(48);
  });

  it("redondea a 2 decimales", () => {
    const d = desglosarLinea(1, 99.99, TASA);
    expect(d.valorUnitarioNeto).toBeCloseTo(86.2, 2);
    expect(d.importeIVA).toBeCloseTo(13.79, 2);
  });
});

describe("desglosarTotales", () => {
  it("calcula subtotal, IVA y total consistentes", () => {
    const lineas = [
      { producto_nombre: "A", cantidad: 1, precio_unitario: 116 },
      { producto_nombre: "B", cantidad: 2, precio_unitario: 58 },
    ];
    const t = desglosarTotales(lineas, TASA);
    expect(t.subtotal).toBe(200);
    expect(t.iva).toBe(32);
    expect(t.total).toBe(232);
  });

  it("el IVA total es la suma del IVA por línea", () => {
    const lineas = [
      { producto_nombre: "A", cantidad: 3, precio_unitario: 99.99 },
      { producto_nombre: "B", cantidad: 1, precio_unitario: 25.5 },
    ];
    const t = desglosarTotales(lineas, TASA);
    const ivaLineas = t.detalles.reduce((s, d) => s + d.importeIVA, 0);
    expect(t.iva).toBeCloseTo(ivaLineas, 2);
    expect(t.total).toBeCloseTo(t.subtotal + t.iva, 2);
  });
});

describe("construirDocumentoTxt", () => {
  const config = {
    tasaIVA: TASA,
    regimenEmisor: "612",
    cpExpedicion: "06000",
    folio: "1",
    formaPago: "01",
    metodoPago: "PUE",
  };

  it("genera las líneas requeridas para público en general", () => {
    const fecha = new Date("2026-08-17T16:30:05.000Z");
    const txt = construirDocumentoTxt(
      [{ producto_nombre: "Foto 4x6", cantidad: 2, precio_unitario: 58 }],
      config,
      fecha,
    );

    expect(txt).toContain("COM|||version|4.0");
    expect(txt).toContain("fecha|2026-08-17T10:30:05");
    expect(txt).toContain("MetodoPago|PUE");
    expect(txt).toContain("IGL|||Periodicidad|04");
    expect(txt).toContain("EMI|||Regimen|612");
    expect(txt).toContain(
      "REC|||rfc|XAXX010101000||nombre|PUBLICO EN GENERAL||UsoCFDI|S01||RegimenFiscalReceptor|616",
    );
    expect(txt).toContain("DOR|||codigoPostal|06000");
  });

  it("usa el periodo indicado para la información global", () => {
    const txt = construirDocumentoTxt(
      [{ producto_nombre: "Venta global", cantidad: 1, precio_unitario: 116 }],
      {
        ...config,
        global: true,
        periodoGlobal: { mes: 10, anio: 2025 },
      },
      new Date("2026-08-17T16:30:05.000Z"),
    );

    expect(txt).toContain("IGL|||Periodicidad|04||Meses|10||Año|2025");
    expect(txt).toContain("fecha|2026-08-17T10:30:05");
  });

  it("genera factura individual con los datos del receptor", () => {
    const txt = construirDocumentoTxt(
      [{ producto_nombre: "Foto 4x6", cantidad: 1, precio_unitario: 116 }],
      {
        ...config,
        receptor: {
          rfc: "ABC010101AB1",
          nombre: "ACME SA DE CV",
          usoCfdi: "G03",
          regimenFiscal: "601",
          cpFiscal: "06450",
        },
        global: false,
      },
      new Date("2026-08-17T18:00:00.000Z"),
    );

    expect(txt).toContain(
      "REC|||rfc|ABC010101AB1||nombre|ACME SA DE CV||UsoCFDI|G03||RegimenFiscalReceptor|601",
    );
    expect(txt).toContain("DOR|||codigoPostal|06450");
    expect(txt).not.toContain("IGL|||");
  });

  it("incluye un CON y CONIT por cada línea y la línea TRA", () => {
    const txt = construirDocumentoTxt(
      [
        { producto_nombre: "Foto", cantidad: 1, precio_unitario: 116 },
        { producto_nombre: "Marco", cantidad: 2, precio_unitario: 58 },
      ],
      config,
      new Date(2026, 7, 17),
    );

    expect(txt.match(/^CON\|\|\|/gm)).toHaveLength(2);
    expect(txt.match(/^CONIT\|\|\|/gm)).toHaveLength(2);
    expect(txt.match(/^TRA\|\|\|/gm)).toHaveLength(1);
    expect(txt).toContain("TRA|||Base|200.00");
    expect(txt).toContain("importe|32.00");
  });

  it("desglosa el valor unitario sin IVA en el concepto", () => {
    const txt = construirDocumentoTxt(
      [{ producto_nombre: "Foto", cantidad: 1, precio_unitario: 116 }],
      config,
      new Date(2026, 7, 17),
    );
    expect(txt).toContain("valorUnitario|100.00");
    expect(txt).toContain("importe|100.00");
  });

  it("sanitiza delimitadores en la descripción", () => {
    const txt = construirDocumentoTxt(
      [{ producto_nombre: "Foto | grande", cantidad: 1, precio_unitario: 116 }],
      config,
      new Date(2026, 7, 17),
    );
    expect(txt).toContain("descripcion|Foto   grande");
  });
});

describe("formatearFechaISO", () => {
  it("formatea en la zona horaria de México", () => {
    expect(formatearFechaISO(new Date("2026-01-05T15:03:07.000Z"))).toBe(
      "2026-01-05T09:03:07",
    );
  });

  it("cambia de día cuando en UTC ya es el día siguiente", () => {
    expect(formatearFechaISO(new Date("2026-01-06T03:03:07.000Z"))).toBe(
      "2026-01-05T21:03:07",
    );
  });
});

describe("extraerUUIDTimbre", () => {
  it("extrae y valida el UUID del timbre fiscal", () => {
    expect(
      extraerUUIDTimbre(
        "1.1|8FB84357-A5A3-A842-AE09-4A84ACA916A0|2026-08-20T12:48:45|sello",
      ),
    ).toBe("8FB84357-A5A3-A842-AE09-4A84ACA916A0");
  });

  it("devuelve vacío cuando el UUID no es válido", () => {
    expect(extraerUUIDTimbre("1.1|no-es-uuid|fecha")).toBe("");
    expect(extraerUUIDTimbre("")).toBe("");
    expect(extraerUUIDTimbre(undefined)).toBe("");
  });
});

describe("pareceXmlCfdi", () => {
  it("reconoce un CFDI con o sin prefijo", () => {
    expect(pareceXmlCfdi("<cfdi:Comprobante version='4.0'/>")).toBe(true);
    expect(pareceXmlCfdi("<Comprobante/>")).toBe(true);
  });

  it("rechaza mensajes de texto y XML incompleto", () => {
    expect(pareceXmlCfdi("cfdi timbrado")).toBe(false);
    expect(pareceXmlCfdi("")).toBe(false);
    expect(pareceXmlCfdi("<html><body>Error</body></html>")).toBe(false);
  });
});
