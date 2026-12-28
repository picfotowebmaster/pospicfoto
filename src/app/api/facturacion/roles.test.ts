import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  createAdminClient: vi.fn(),
  rol: "mostrador",
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [] })),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: mocks.createServerClient,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));

vi.mock("@/lib/services/facturemosya", () => ({
  timbrarTxt: vi.fn(),
}));

vi.mock("@/lib/services/facturemosyaCancelacion", () => ({
  cancelarCFDI: vi.fn(),
  comprobarStatusCancelacion: vi.fn(),
  interpretarEstatusCancelacion: vi.fn(),
  MOTIVOS_CANCELACION: ["01", "02", "03", "04"],
}));

vi.mock("@/lib/services/facturaStorage", () => ({
  BUCKET_FACTURAS: "facturas",
  resolverUrlFactura: vi.fn(),
  rutaFactura: vi.fn(),
  subirFacturaAStorage: vi.fn(),
}));

vi.mock("@/lib/services/email", () => ({
  enviarFacturaGlobalPorCorreo: vi.fn(),
  enviarFacturaPorCorreo: vi.fn(),
}));

import { POST as facturaIndividual } from "./route";
import { POST as cancelarIndividual } from "./cancelar/route";
import { POST as estadoCancelacionIndividual } from "./cancelar/estado/route";
import { POST as facturaGlobal } from "./global/route";
import { POST as cancelarGlobal } from "./global/cancelar/route";
import { POST as estadoCancelacionGlobal } from "./global/cancelar/estado/route";
import { GET as previewGlobal } from "./global/preview/route";
import { GET as archivoFactura } from "./archivo/route";
import { POST as reenviarFactura } from "./reenviar/route";

function request(url = "http://localhost/api/facturacion") {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  }) as unknown as Parameters<typeof facturaIndividual>[0];
}

const rutas: [string, () => Promise<Response>][] = [
  ["POST /api/facturacion", () => facturaIndividual(request())],
  ["POST /api/facturacion/cancelar", () => cancelarIndividual(request())],
  [
    "POST /api/facturacion/cancelar/estado",
    () => estadoCancelacionIndividual(request()),
  ],
  ["POST /api/facturacion/global", () => facturaGlobal(request())],
  [
    "POST /api/facturacion/global/cancelar",
    () => cancelarGlobal(request()),
  ],
  [
    "POST /api/facturacion/global/cancelar/estado",
    () => estadoCancelacionGlobal(request()),
  ],
  [
    "GET /api/facturacion/global/preview",
    () =>
      previewGlobal(
        request(
          "http://localhost/api/facturacion/global/preview?periodo=2026-11&entidad_emisora_id=e1",
        ),
      ),
  ],
  [
    "GET /api/facturacion/archivo",
    () =>
      archivoFactura(
        request(
          "http://localhost/api/facturacion/archivo?pedidoId=p1&tipo=pdf",
        ),
      ),
  ],
  ["POST /api/facturacion/reenviar", () => reenviarFactura(request())],
];

describe.each(["mostrador", "contador"])(
  "rutas de facturación para rol %s",
  (rol) => {
    beforeEach(() => {
      vi.clearAllMocks();
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      process.env.NEXT_PUBLIC_FACTURACION_HABILITADA = "true";

      const serverClient = {
        auth: {
          getUser: vi.fn(async () => ({
            data: { user: { id: "u1", email: `${rol}@correo.com` } },
          })),
        },
        from: vi.fn(() => {
          const builder: Record<string, unknown> = {};
          for (const metodo of ["select", "eq", "maybeSingle", "single"]) {
            builder[metodo] = vi.fn(() => builder);
          }
          builder.then = (
            resolve: (value: unknown) => unknown,
            reject: (reason: unknown) => unknown,
          ) =>
            Promise.resolve({ data: { rol }, error: null }).then(
              resolve,
              reject,
            );
          return builder;
        }),
      };

      mocks.createServerClient.mockReturnValue(serverClient);
      mocks.createAdminClient.mockReturnValue({
        from: vi.fn(),
        rpc: vi.fn(),
        storage: {},
      });
    });

    it.each(rutas)("%s responde 403", async (_nombre, ejecutar) => {
      const res = await ejecutar();
      expect(res.status).toBe(403);
      expect(mocks.createAdminClient).not.toHaveBeenCalled();
    });
  },
);
