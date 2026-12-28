import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TicketTemplate } from "@/components/ui/TicketTemplate";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  esTokenValido,
  obtenerEnlaceValido,
} from "@/lib/services/enlacesCompartidos";
import {
  resolverNombresVendedor,
  type PerfilVendedor,
} from "@/lib/utils/vendedorTicket";
import type { EntidadEmisora, Pedido } from "@/lib/supabase/types";
import { resolverUrlFactura } from "@/lib/services/facturaStorage";
import { BotonImprimir } from "./BotonImprimir";

export const dynamic = "force-dynamic";

const SELECT_COMPLETO = "*, detalle_pedidos(*), pagos_pedido(*)";
const SELECT_BASICO = "*, detalle_pedidos(*)";

const BASE_URL =
  process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://pos.picfoto.mx";

const TITULO = "Ticket PIC FOTO";
const DESCRIPCION = "Consulta tu ticket en línea de PIC FOTO.";

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  title: TITULO,
  description: DESCRIPCION,
  openGraph: {
    type: "website",
    siteName: "PIC FOTO",
    locale: "es_MX",
    title: TITULO,
    description: DESCRIPCION,
    images: [
      {
        url: "/icons/icon-512.png",
        width: 512,
        height: 512,
        alt: "PIC FOTO",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: TITULO,
    description: DESCRIPCION,
    images: ["/icons/icon-512.png"],
  },
};

export default async function TicketPublicoPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  if (!esTokenValido(token)) notFound();

  let enlace;
  try {
    enlace = await obtenerEnlaceValido(token);
  } catch {
    notFound();
  }

  if (!enlace) notFound();

  const admin = createAdminClient();

  const consultaPrincipal = await admin
    .from("pedidos")
    .select(SELECT_COMPLETO)
    .eq("id", enlace.pedido_id)
    .maybeSingle();

  let principal = consultaPrincipal.data;

  if (consultaPrincipal.error) {
    console.error(
      "No se pudo cargar el ticket con pagos_pedido; se reintenta sin el detalle de pagos:",
      consultaPrincipal.error,
    );
    const { data: basico } = await admin
      .from("pedidos")
      .select(SELECT_BASICO)
      .eq("id", enlace.pedido_id)
      .maybeSingle();
    principal = basico;
  }

  if (!principal) notFound();

  const pedido = principal as unknown as Pedido;
  let pedidos: Pedido[] = [pedido];

  if (
    pedido.factura_numero &&
    pedido.factura_numero !== pedido.numero_pedido
  ) {
    const consultaFactura = await admin
      .from("pedidos")
      .select(SELECT_COMPLETO)
      .eq("factura_numero", pedido.factura_numero)
      .order("created_at", { ascending: true });

    let data = consultaFactura.data;

    if (consultaFactura.error) {
      console.error(
        "No se pudieron cargar los pedidos de la factura con pagos_pedido; se reintenta sin el detalle de pagos:",
        consultaFactura.error,
      );
      const { data: basico } = await admin
        .from("pedidos")
        .select(SELECT_BASICO)
        .eq("factura_numero", pedido.factura_numero)
        .order("created_at", { ascending: true });
      data = basico;
    }

    if (data && data.length > 0) {
      pedidos = data as unknown as Pedido[];
    }
  }

  const emisorPromise = pedido.entidad_emisora_id
    ? admin
        .from("entidades_emisoras")
        .select("*")
        .eq("id", pedido.entidad_emisora_id)
        .maybeSingle()
    : Promise.resolve({ data: null });

  const [pedidosConNombres, emisorRes] = await Promise.all([
    resolverNombresVendedor(pedidos, async (ids) => {
      const { data } = await admin
        .from("profiles")
        .select("id, nombre")
        .in("id", ids);
      return (data ?? []) as PerfilVendedor[];
    }),
    emisorPromise,
  ]);

  pedidos = pedidosConNombres;
  const emisor = (emisorRes.data as EntidadEmisora | null) ?? null;

  const facturaVigente =
    Boolean(pedido.factura_uuid) && pedido.factura_estado !== "cancelada";

  const [pdfUrl, xmlUrl] = facturaVigente
    ? await Promise.all([
        resolverUrlFactura(
          admin,
          pedido.factura_pdf_url,
          pedido.factura_uuid,
          "pdf",
          "",
          3600,
        ),
        resolverUrlFactura(
          admin,
          pedido.factura_xml_url,
          pedido.factura_uuid,
          "xml",
          "",
          3600,
        ),
      ])
    : [null, null];

  return (
    <div className="ticket-page min-h-screen bg-gray-50 p-4 flex flex-col items-center">
      <div className="mb-4 flex flex-wrap gap-2 no-print">
        <BotonImprimir />
      </div>

      {(pdfUrl || xmlUrl) && (
        <div className="mb-4 w-full max-w-[72mm] no-print bg-green-50 border border-green-300 rounded-lg p-3 text-center text-sm">
          <p className="font-semibold text-green-800">Factura disponible</p>
          <div className="flex justify-center gap-3 mt-2">
            {pdfUrl && (
              <a
                href={pdfUrl}
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline text-xs font-medium"
              >
                Descargar PDF
              </a>
            )}
            {xmlUrl && (
              <a
                href={xmlUrl}
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline text-xs font-medium"
              >
                Ver XML
              </a>
            )}
          </div>
        </div>
      )}

      <div className="ticket-print-area">
        {pedidos.length === 1 ? (
          <div className="ticket-print-item">
            <TicketTemplate pedido={pedidos[0]} emisor={emisor} />
          </div>
        ) : (
          <div>
            <div className="ticket-container max-w-[72mm] mx-auto font-mono text-[10px] leading-tight text-black bg-white mb-4 no-print">
              <div className="text-center p-2 border border-dashed border-gray-400 rounded">
                <div className="font-bold text-xs">
                  FACTURA: {pedido.factura_numero}
                </div>
                <div className="text-[8px] text-gray-500 mt-1">
                  Esta factura contiene {pedidos.length} pedidos.
                </div>
              </div>
            </div>
            {pedidos.map((p, i) => (
              <div key={p.id} className="ticket-print-item">
                {i > 0 && (
                  <div className="border-t-4 border-dashed border-gray-300 my-4 max-w-[72mm] mx-auto no-print" />
                )}
                <TicketTemplate
                  pedido={p}
                  emisor={
                    p.entidad_emisora_id === pedido.entidad_emisora_id
                      ? emisor
                      : null
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
