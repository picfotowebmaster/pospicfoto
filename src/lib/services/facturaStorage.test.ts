import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  BUCKET_FACTURAS,
  resolverUrlFactura,
  rutaFactura,
  subirFacturaAStorage,
} from "./facturaStorage";

function adminStorageMock(overrides: {
  uploadError?: unknown;
  signedUrl?: string;
} = {}) {
  const upload = vi.fn(async () => ({ data: { path: "ok" }, error: null }));
  const createSignedUrl = vi.fn(async (path: string) => ({
    data: {
      signedUrl:
        overrides.uploadError
          ? null
          : `${overrides.signedUrl ?? "https://firmada"}/${path}`,
    },
    error: overrides.uploadError ?? null,
  }));
  const createBucket = vi.fn(async () => ({ data: null, error: null }));

  const storage = {
    createBucket,
    from: vi.fn(() => ({ upload, createSignedUrl })),
  };

  return {
    admin: { storage } as unknown as Parameters<
      typeof subirFacturaAStorage
    >[0],
    upload,
    createSignedUrl,
    createBucket,
  };
}

describe("rutaFactura", () => {
  it("usa la ruta guardada cuando no es una URL pública", () => {
    expect(rutaFactura("abc.pdf", "uuid-1", "pdf")).toBe("abc.pdf");
  });

  it("deriva la ruta desde el UUID cuando el valor es una URL o está vacío", () => {
    expect(rutaFactura("https://publica/x.pdf", "uuid-1", "pdf")).toBe(
      "uuid-1.pdf",
    );
    expect(rutaFactura(null, "uuid-1", "xml", "global-")).toBe(
      "global-uuid-1.xml",
    );
    expect(rutaFactura(null, null, "xml")).toBeNull();
  });
});

describe("resolverUrlFactura", () => {
  it("devuelve la URL pública heredada sin firmar", async () => {
    const { admin, createSignedUrl } = adminStorageMock();

    await expect(
      resolverUrlFactura(admin, "https://publica/x.pdf", "uuid-1", "pdf"),
    ).resolves.toBe("https://publica/x.pdf");
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it("firma la ruta privada con expiración", async () => {
    const { admin, createSignedUrl } = adminStorageMock();
    admin.storage.from(BUCKET_FACTURAS);

    await expect(
      resolverUrlFactura(admin, "uuid-1.pdf", "uuid-1", "pdf", "", 120),
    ).resolves.toBe("https://firmada/uuid-1.pdf");
    expect(createSignedUrl).toHaveBeenCalledWith("uuid-1.pdf", 120);
  });

  it("devuelve null si no se puede firmar", async () => {
    const { admin } = adminStorageMock({ uploadError: new Error("fallo") });
    await expect(
      resolverUrlFactura(admin, "uuid-1.pdf", "uuid-1", "pdf"),
    ).resolves.toBeNull();
  });
});

describe("subirFacturaAStorage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("sube XML y PDF a un bucket privado y devuelve rutas y URLs firmadas", async () => {
    const { admin, upload, createBucket } = adminStorageMock();

    const resultado = await subirFacturaAStorage(
      admin,
      "uuid-1",
      "<cfdi:Comprobante/>",
      Buffer.from("pdf").toString("base64"),
    );

    expect(createBucket).toHaveBeenCalledWith(BUCKET_FACTURAS, {
      public: false,
    });
    expect(upload).toHaveBeenCalledTimes(2);
    expect(resultado).toEqual({
      xmlPath: "uuid-1.xml",
      pdfPath: "uuid-1.pdf",
      xmlUrl: "https://firmada/uuid-1.xml",
      pdfUrl: "https://firmada/uuid-1.pdf",
    });
  });

  it("no sube XML vacío y usa el prefijo global", async () => {
    const { admin, upload } = adminStorageMock();

    const resultado = await subirFacturaAStorage(
      admin,
      "uuid-2",
      "",
      undefined,
      "global-",
    );

    expect(upload).not.toHaveBeenCalled();
    expect(resultado.xmlPath).toBeNull();
    expect(resultado.pdfPath).toBeNull();
  });
});
