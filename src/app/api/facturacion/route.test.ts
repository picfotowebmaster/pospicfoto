import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  timbrarTxt: vi.fn(),
  subirFacturaAStorage: vi.fn(),
  resolverUrlFactura: vi.fn(),
  enviarFacturaPorCorreo: vi.fn(),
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
  resolverUrlFactura: mocks.resolverUrlFactura,
}));

vi.mock("@/lib/services/email", () => ({
  enviarFacturaPorCorreo: mocks.enviarFacturaPorCorreo,
}));

import { POST } from "./route";

const UUID_NUEVO = "8FB84357-A5A3-A842-AE09-4A84ACA916A0";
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

const pedidoBase: Record<string, unknown> = {
  id: "p1",
  numero_pedido: "PIC-001",
  factura_numero: null,
  entidad_emisora_id: "e1",
  estado: "entregado",
  total: 116,
  anticipo: 116,
  saldo_cobrado: true,
  metodo_pago: "Efectivo",
  saldo_metodo_pago: null,
  cliente_nombre: "Ana López",
  cliente_email: "ana@correo.com",
  cliente_rfc: "ABC010101AB1",
  cliente_razon_social: "ACME SA DE CV",
  cliente_regimen_fiscal: "601",
  cliente_uso_cfdi: "G03",
  cliente_cp_fiscal: "06450",
  factura_uuid: null,
  factura_estado: null,
  factura_global_id: null,
  detalle_pedidos: [
    {
      producto_nombre: "Foto 4x6",
      cantidad: 1,
      precio_unitario: 116,
    },
  ],
};

interface AdminOverrides {
  principal?: Record<string, unknown> | null;
  entidad?: Record<string, unknown> | null;
  pedidosFactura?: Record<string, unknown>[];
  claimResult?: unknown;
  claimError?: unknown;
  folioError?: unknown;
  updateError?: unknown;
  profileRol?: string;
}

function crearAdmin(overrides: AdminOverrides = {}) {
  const updates: { table: string; cambios: Record<string, unknown> }[] = [];
  const principal =
    overrides.principal === undefined ? pedidoBase : overrides.principal;
  const pedidosFactura =
    overrides.pedidosFactura ??
    (principal ? [principal] : []);

  const admin = {
    from: vi.fn((table: string) => {
      const state: {
        eq: Record<string, unknown>;
        op: "select" | "update";
        cambios?: Record<string, unknown>;
        single: boolean;
      } = { eq: {}, op: "select", single: false };

      const builder: Record<string, unknown> = {};
      for (const metodo of [
        "select",
        "in",
        "order",
        "limit",
        "lt",
        "gte",
        "neq",
        "is",
      ]) {
        builder[metodo] = vi.fn(() => builder);
      }
      builder.maybeSingle = vi.fn(() => {
        state.single = true;
        return builder;
      });
      builder.single = vi.fn(() => {
        state.single = true;
        return builder;
      });
      builder.eq = vi.fn((col: string, val: unknown) => {
        state.eq[col] = val;
        return builder;
      });
      builder.update = vi.fn((cambios: Record<string, unknown>) => {
        state.op = "update";
        state.cambios = cambios;
        updates.push({ table, cambios });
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

        if (table === "pedidos" && state.op === "update") {
          const esActualizacionFactura =
            state.cambios &&
            Object.prototype.hasOwnProperty.call(state.cambios, "factura_estado");
          resultado = {
            data: null,
            error: esActualizacionFactura ? overrides.updateError ?? null : null,
          };
        } else if (table === "pedidos") {
          if ("numero_pedido" in state.eq) {
            resultado = {
              data: state.single ? principal : pedidosFactura,
              error: null,
            };
          } else if ("factura_numero" in state.eq) {
            resultado = {
              data: state.single ? principal : pedidosFactura,
              error: null,
            };
          }
        } else if (table === "pagos_pedido") {
          resultado = { data: [], error: null };
        } else if (table === "entidades_emisoras") {
          resultado =
            overrides.entidad === undefined
              ? { data: entidad, error: null }
              : { data: overrides.entidad, error: null };
        } else if (table === "profiles") {
          resultado = {
            data: { rol: overrides.profileRol ?? "admin" },
            error: null,
          };
        }

        return Promise.resolve(resultado).then(resolve, reject);
      };

      return builder;
    }),
    rpc: vi.fn(async (nombre: string) => {
      if (nombre === "reclamar_factura_pedidos") {
        return {
          data:
            overrides.claimResult ??
            (principal ? [{ id: principal.id }] : []),
          error: overrides.claimError ?? null,
        };
      }
      if (nombre === "generar_folio_factura_entidad") {
        return { data: "00000007", error: overrides.folioError ?? null };
      }
      return { data: null, error: null };
    }),
  };

  return { admin, updates };
}

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/facturacion", {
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
        data: { user: { id: "u1", email: "admin@correo.com" } },
      })),
    },
    from: vi.fn((table: string) => {
      const builder: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "maybeSingle", "single"]) {
        builder[metodo] = vi.fn(() => builder);
      }
      builder.then = (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown,
      ) => {
        const resultado =
          table === "profiles"
            ? { data: { rol: overrides.profileRol ?? "admin" }, error: null }
            : { data: null, error: null };
        return Promise.resolve(resultado).then(resolve, reject);
      };
      return builder;
    }),
  };

  mocks.createServerClient.mockReturnValue(serverClient);
  mocks.createAdminClient.mockReturnValue(admin);
  return { admin, updates, serverClient };
}

describe("POST /api/facturacion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.NEXT_PUBLIC_FACTURACION_HABILITADA = "true";
    process.env.FACTUREMOSYA_USUARIO = "pic-user";
    process.env.FACTUREMOSYA_PASSWORD = "pic-pass";
    delete process.env.FACTUREMOSYA_USUARIO_PIC;
    delete process.env.FACTUREMOSYA_PASSWORD_PIC;

    mocks.timbrarTxt.mockResolvedValue({
      codigo: "201",
      descripcion: XML_CFDI,
      timbrefiscal: `1.1|${UUID_NUEVO}|2026-08-20T12:48:45|sello`,
      documentopdf: "JVBERi0x",
    });
    mocks.subirFacturaAStorage.mockResolvedValue({
      xmlPath: `${UUID_NUEVO}.xml`,
      pdfPath: `${UUID_NUEVO}.pdf`,
      xmlUrl: "https://firmada/xml",
      pdfUrl: "https://firmada/pdf",
    });
    mocks.resolverUrlFactura.mockImplementation(
      async (_admin: unknown, _valor: unknown, _uuid: unknown, tipo: string) =>
        `https://firmada/${tipo}`,
    );
    mocks.enviarFacturaPorCorreo.mockResolvedValue("email-1");
  });

  it.each(["contador", "mostrador"])(
    "responde 403 cuando el rol es %s",
    async (rol) => {
      configurar({ profileRol: rol });

      const res = await POST(request({ id: "PIC-001" }));
      const data = await res.json();

      expect(res.status).toBe(403);
      expect(data.error).toBe("No autorizado");
      expect(mocks.timbrarTxt).not.toHaveBeenCalled();
    },
  );

  it("responde 503 si faltan credenciales de FacturemosYa", async () => {
    delete process.env.FACTUREMOSYA_USUARIO;
    delete process.env.FACTUREMOSYA_PASSWORD;
    configurar();

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(503);
    expect(data.error).toMatch(/no configurada/i);
    expect(mocks.timbrarTxt).not.toHaveBeenCalled();
  });

  it("rechaza RFC de público en general para factura individual", async () => {
    const { admin } = configurar({
      principal: { ...pedidoBase, cliente_rfc: "XAXX010101000" },
    });

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toContain("XAXX010101000");
    expect(admin.rpc).not.toHaveBeenCalled();
    expect(mocks.timbrarTxt).not.toHaveBeenCalled();
  });

  it("indica los datos fiscales faltantes", async () => {
    configurar({
      principal: {
        ...pedidoBase,
        cliente_razon_social: "",
        cliente_email: "",
        cliente_cp_fiscal: "12",
      },
    });

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toContain("Razón social");
    expect(data.error).toContain("Correo electrónico");
    expect(data.error).toContain("Código postal fiscal inválido");
    expect(mocks.timbrarTxt).not.toHaveBeenCalled();
  });

  it("devuelve yaEmitida si la factura está vigente", async () => {
    const { admin } = configurar({
      principal: {
        ...pedidoBase,
        factura_uuid: "uuid-vigente",
        factura_estado: "emitida",
        factura_xml_url: "uuid-vigente.xml",
        factura_pdf_url: "uuid-vigente.pdf",
      },
    });

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.yaEmitida).toBe(true);
    expect(data.uuid).toBe("uuid-vigente");
    expect(data.xmlUrl).toBe("https://firmada/xml");
    expect(admin.rpc).not.toHaveBeenCalled();
    expect(mocks.timbrarTxt).not.toHaveBeenCalled();
  });

  it("permite emitir una nueva factura después de cancelar", async () => {
    const { admin, updates } = configurar({
      principal: {
        ...pedidoBase,
        factura_uuid: "uuid-cancelado",
        factura_estado: "cancelada",
      },
    });

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.uuid).toBe(UUID_NUEVO);
    expect(admin.rpc).toHaveBeenCalledWith("reclamar_factura_pedidos", {
      p_ids: ["p1"],
    });
    const actualizacion = updates.find(
      (u) => u.cambios.factura_estado === "emitida",
    );
    expect(actualizacion?.cambios.factura_uuid).toBe(UUID_NUEVO);
  });

  it("responde 409 si el pedido ya está en proceso de facturación", async () => {
    configurar({ claimResult: [] });

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toMatch(/en proceso/i);
    expect(mocks.timbrarTxt).not.toHaveBeenCalled();
  });

  it("marca error y devuelve 502 si falla la conexión con FacturemosYa", async () => {
    mocks.timbrarTxt.mockRejectedValue(new Error("sin conexión"));
    const { updates } = configurar();

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(502);
    expect(data.error).toBe("sin conexión");
    const error = updates.find((u) => u.cambios.factura_estado === "error");
    expect(error?.cambios.factura_error).toBe("sin conexión");
  });

  it("marca revisión si el timbre no trae un UUID válido", async () => {
    mocks.timbrarTxt.mockResolvedValue({
      codigo: "201",
      descripcion: XML_CFDI,
      timbrefiscal: "1.1|no-es-uuid|2026-08-20T12:48:45",
      documentopdf: "JVBERi0x",
    });
    const { updates } = configurar();

    const res = await POST(request({ id: "PIC-001" }));
    const data = await res.json();

    expect(res.status).toBe(502);
    expect(data.error).toMatch(/UUID válido/i);
    const revision = updates.find((u) => u.cambios.factura_estado === "revision");
    expect(revision).toBeDefined();
    expect(mocks.subirFacturaAStorage).not.toHaveBeenCalled();
  });
});
