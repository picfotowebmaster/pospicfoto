import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  timbrarTxt: vi.fn(),
  subirFacturaAStorage: vi.fn(),
  enviarFacturaGlobalPorCorreo: vi.fn(),
  createServerClient: vi.fn(),
  createAdminClient: vi.fn(),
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
  timbrarTxt: mocks.timbrarTxt,
}));

vi.mock("@/lib/services/facturaStorage", () => ({
  subirFacturaAStorage: mocks.subirFacturaAStorage,
}));

vi.mock("@/lib/services/email", () => ({
  enviarFacturaGlobalPorCorreo: mocks.enviarFacturaGlobalPorCorreo,
}));

import { POST } from "./route";

const UUID_GLOBAL = "8FB84357-A5A3-A842-AE09-4A84ACA916A0";
const XML_CFDI = `<?xml version="1.0"?><cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" version="4.0"/>`;

const entidad = {
  id: "e1",
  codigo: "PIC_CUB",
  facturacion_key: "PIC",
  nombre_comercial: "PIC PHOTO",
  activo: true,
  cp_expedicion: "06010",
  serie_factura: "PIC",
};

const pedidoGlobal = {
  id: "p1",
  entidad_emisora_id: "e1",
  numero_pedido: "PIC-001",
  estado: "entregado",
  total: 116,
  anticipo: 116,
  saldo_cobrado: true,
  cliente_rfc: "XAXX010101000",
  fecha_pago_total: "2026-11-15T18:00:00.000Z",
  factura_uuid: null,
  factura_global_id: null,
  detalle_pedidos: [
    { producto_nombre: "Foto", cantidad: 1, precio_unitario: 116 },
  ],
};

interface AdminOverrides {
  globalActiva?: Record<string, unknown> | null;
  pedidos?: Record<string, unknown>[];
  insertError?: unknown;
  profileRol?: string;
}

function crearAdmin(overrides: AdminOverrides = {}) {
  const updates: { table: string; cambios: Record<string, unknown> }[] = [];
  const pedidos = overrides.pedidos ?? [pedidoGlobal];
  let globalSelects = 0;

  const admin = {
    from: vi.fn((table: string) => {
      const state: {
        eq: Record<string, unknown>;
        op: "select" | "update" | "insert";
        cambios?: Record<string, unknown>;
        single: boolean;
      } = { eq: {}, op: "select", single: false };

      const builder: Record<string, unknown> = {};
      for (const metodo of ["select", "in", "order", "limit"]) {
        builder[metodo] = vi.fn(() => builder);
      }
      for (const metodo of [
        "eq",
        "gte",
        "lt",
        "neq",
        "is",
      ]) {
        builder[metodo] = vi.fn((col: string, val: unknown) => {
          if (metodo === "eq") state.eq[col] = val;
          return builder;
        });
      }
      builder.maybeSingle = vi.fn(() => {
        state.single = true;
        return builder;
      });
      builder.single = vi.fn(() => {
        state.single = true;
        return builder;
      });
      builder.update = vi.fn((cambios: Record<string, unknown>) => {
        state.op = "update";
        state.cambios = cambios;
        updates.push({ table, cambios });
        return builder;
      });
      builder.insert = vi.fn((cambios: Record<string, unknown>) => {
        state.op = "insert";
        state.cambios = cambios;
        return builder;
      });
      builder.then = (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown,
      ) => {
        let resultado: { data: unknown; error: unknown } = {
          data: null,
          error: null,
        };

        if (table === "entidades_emisoras") {
          resultado = { data: entidad, error: null };
        } else if (table === "facturas_globales") {
          if (state.op === "insert") {
            resultado = overrides.insertError
              ? { data: null, error: overrides.insertError }
              : { data: { id: "g1" }, error: null };
          } else if (state.op === "update") {
            resultado = { data: null, error: null };
          } else if (state.single) {
            globalSelects += 1;
            resultado =
              globalSelects === 1
                ? { data: overrides.globalActiva ?? null, error: null }
                : { data: null, error: null };
          }
        } else if (table === "pedidos") {
          if (state.op === "update") {
            resultado = { data: null, error: null };
          } else {
            resultado = { data: pedidos, error: null };
          }
        }

        return Promise.resolve(resultado).then(resolve, reject);
      };

      return builder;
    }),
    rpc: vi.fn(async (nombre: string) => {
      if (nombre === "generar_folio_factura_entidad") {
        return { data: "00000010", error: null };
      }
      return { data: null, error: null };
    }),
  };

  return { admin, updates };
}

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/facturacion/global", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  }) as unknown as Parameters<typeof POST>[0];
}

function configurar(overrides: AdminOverrides = {}) {
  const { admin, updates } = crearAdmin(overrides);

  const serverClient = {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "u1", email: "contador@correo.com" } },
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
        Promise.resolve({
          data: { rol: overrides.profileRol ?? "admin" },
          error: null,
        }).then(resolve, reject);
      return builder;
    }),
  };

  mocks.createServerClient.mockReturnValue(serverClient);
  mocks.createAdminClient.mockReturnValue(admin);
  return { admin, updates };
}

describe("POST /api/facturacion/global", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.NEXT_PUBLIC_FACTURACION_HABILITADA = "true";
    process.env.FACTUREMOSYA_USUARIO = "pic-user";
    process.env.FACTUREMOSYA_PASSWORD = "pic-pass";
    delete process.env.CONTADOR_EMAIL;
    delete process.env.FACTURACION_EMAIL;

    mocks.timbrarTxt.mockResolvedValue({
      codigo: "201",
      descripcion: XML_CFDI,
      timbrefiscal: `1.1|${UUID_GLOBAL}|2026-12-01T10:00:00|sello`,
      documentopdf: "JVBERi0x",
    });
    mocks.subirFacturaAStorage.mockResolvedValue({
      xmlPath: `global-${UUID_GLOBAL}.xml`,
      pdfPath: `global-${UUID_GLOBAL}.pdf`,
      xmlUrl: "https://firmada/xml",
      pdfUrl: "https://firmada/pdf",
    });
  });

  it.each(["contador", "mostrador"])(
    "responde 403 cuando el rol es %s",
    async (rol) => {
      configurar({ profileRol: rol });

      const res = await POST(
        request({ periodo: "2026-11", entidad_emisora_id: "e1" }),
      );
      const data = await res.json();

      expect(res.status).toBe(403);
      expect(data.error).toBe("No autorizado");
      expect(mocks.timbrarTxt).not.toHaveBeenCalled();
    },
  );

  it("incluye pedidos con RFC de público en general y emite la global", async () => {
    const { admin, updates } = configurar();

    const res = await POST(
      request({ periodo: "2026-11", entidad_emisora_id: "e1" }),
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.uuid).toBe(UUID_GLOBAL);
    expect(data.pedidosCount).toBe(1);
    expect(mocks.timbrarTxt).toHaveBeenCalledTimes(1);

    const documento = mocks.timbrarTxt.mock.calls[0][1] as string;
    expect(documento).toContain("IGL|||Periodicidad|04||Meses|11||Año|2026");
    expect(documento).toContain("rfc|XAXX010101000");

    const updateGlobal = updates.find(
      (u) =>
        u.table === "facturas_globales" && u.cambios.estado === "emitida",
    );
    expect(updateGlobal?.cambios.uuid).toBe(UUID_GLOBAL);
    const linkPedidos = updates.find(
      (u) => u.table === "pedidos" && u.cambios.factura_global_id === "g1",
    );
    expect(linkPedidos).toBeDefined();
    expect(admin.rpc).toHaveBeenCalledWith("generar_folio_factura_entidad", {
      p_entidad_id: "e1",
    });
  });

  it("responde 409 si ya existe una factura global emitida del periodo", async () => {
    const { admin } = configurar({
      globalActiva: { id: "g0", estado: "emitida" },
    });

    const res = await POST(
      request({ periodo: "2026-11", entidad_emisora_id: "e1" }),
    );
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toMatch(/ya existe una factura global/i);
    expect(mocks.timbrarTxt).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("convierte el conflicto de índice único en 409", async () => {
    configurar({
      insertError: { code: "23505", message: "duplicado" },
    });

    const res = await POST(
      request({ periodo: "2026-11", entidad_emisora_id: "e1" }),
    );
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toMatch(/en proceso o emitida/i);
    expect(mocks.timbrarTxt).not.toHaveBeenCalled();
  });
});
