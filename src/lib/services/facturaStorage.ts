import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

export const BUCKET_FACTURAS = "facturas";
export const URL_FIRMA_FACTURA_SEGUNDOS = 60 * 60 * 24 * 7;

export interface ArchivosFacturaSubida {
  xmlPath: string | null;
  pdfPath: string | null;
  xmlUrl: string | null;
  pdfUrl: string | null;
}

function esUrlHttp(valor: string | null | undefined): boolean {
  return Boolean(valor && /^https?:\/\//i.test(valor.trim()));
}

export function rutaFactura(
  valorGuardado: string | null | undefined,
  uuid: string | null | undefined,
  tipo: "xml" | "pdf",
  prefijo = "",
): string | null {
  if (valorGuardado && !esUrlHttp(valorGuardado)) return valorGuardado;
  if (!uuid) return null;
  return `${prefijo}${uuid}.${tipo}`;
}

export async function crearUrlFirmadaFactura(
  admin: AdminClient,
  path: string,
  expiraSegundos = 60,
): Promise<string | null> {
  try {
    const { data, error } = await admin.storage
      .from(BUCKET_FACTURAS)
      .createSignedUrl(path, expiraSegundos);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

export async function resolverUrlFactura(
  admin: AdminClient,
  valorGuardado: string | null | undefined,
  uuid: string | null | undefined,
  tipo: "xml" | "pdf",
  prefijo = "",
  expiraSegundos = 60,
): Promise<string | null> {
  if (valorGuardado && esUrlHttp(valorGuardado)) return valorGuardado;
  const path = rutaFactura(valorGuardado, uuid, tipo, prefijo);
  if (!path) return null;
  return crearUrlFirmadaFactura(admin, path, expiraSegundos);
}

export async function subirFacturaAStorage(
  admin: AdminClient,
  uuid: string,
  xml: string,
  pdfBase64: string | undefined,
  prefijo = "",
): Promise<ArchivosFacturaSubida> {
  // El bucket se crea privado. Si ya existe como público, debe cambiarse
  // manualmente en Supabase antes de activar la facturación.
  try {
    await admin.storage.createBucket(BUCKET_FACTURAS, { public: false });
  } catch {
    // el bucket ya existe o no hay permisos; se intenta subir de todas formas
  }

  const base = `${prefijo}${uuid}`;
  let xmlPath: string | null = null;
  let pdfPath: string | null = null;
  let xmlUrl: string | null = null;
  let pdfUrl: string | null = null;

  if (xml.trim()) {
    try {
      xmlPath = `${base}.xml`;
      await admin.storage
        .from(BUCKET_FACTURAS)
        .upload(xmlPath, new TextEncoder().encode(xml), {
          contentType: "application/xml",
          upsert: true,
        });
      xmlUrl = await crearUrlFirmadaFactura(
        admin,
        xmlPath,
        URL_FIRMA_FACTURA_SEGUNDOS,
      );
    } catch {
      xmlPath = null;
      xmlUrl = null;
    }
  }

  if (pdfBase64) {
    try {
      pdfPath = `${base}.pdf`;
      const pdfBytes = Uint8Array.from(Buffer.from(pdfBase64, "base64"));
      await admin.storage
        .from(BUCKET_FACTURAS)
        .upload(pdfPath, pdfBytes, {
          contentType: "application/pdf",
          upsert: true,
        });
      pdfUrl = await crearUrlFirmadaFactura(
        admin,
        pdfPath,
        URL_FIRMA_FACTURA_SEGUNDOS,
      );
    } catch {
      pdfPath = null;
      pdfUrl = null;
    }
  }

  return { xmlPath, pdfPath, xmlUrl, pdfUrl };
}
