import { Resend } from "resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { NOMBRE_EMPRESA } from "@/lib/utils/constantes";
import { renderTicketsHtml } from "@/lib/utils/ticketEmailHtml";
import type { EntidadEmisora, Pedido } from "@/lib/supabase/types";

export type TipoEnvioCorreo =
  | "ticket"
  | "factura"
  | "factura_global"
  | "cancelacion"
  | "otro";

export interface AdjuntoCorreo {
  filename: string;
  content: string;
  contentType?: string;
}

interface EnviarCorreoParams {
  to: string;
  subject: string;
  html: string;
  adjuntos?: AdjuntoCorreo[];
  tipo?: TipoEnvioCorreo;
  referenciaId?: string | null;
}

interface EnviarFacturaParams {
  to: string;
  clienteNombre: string;
  numeroPedido: string;
  uuid: string;
  pdfUrl: string | null;
  xmlUrl: string | null;
  emisorNombre?: string;
  adjuntos?: AdjuntoCorreo[];
}

interface EnviarTicketParams {
  to: string;
  pedidos: Pedido[];
  emisores?: Map<string, EntidadEmisora> | null;
  baseUrl?: string;
  urlTicket?: string | null;
}

export interface EnviarCancelacionParams {
  to: string;
  numeroPedido: string;
  clienteNombre: string;
  total: number;
  montoPagado: number;
  motivo: string;
  notas?: string | null;
  solicitadoPor?: string | null;
  autorizadoPor?: string | null;
  fecha: string;
  cancelados: number;
  urlPedidos?: string | null;
  urlTicket?: string | null;
}

interface EnviarFacturaGlobalParams {
  to: string;
  periodo: string;
  folio: string;
  uuid: string;
  total: number;
  pedidosCount: number;
  pdfUrl: string | null;
  xmlUrl: string | null;
  emisorNombre?: string;
  adjuntos?: AdjuntoCorreo[];
}

interface RegistrarEnvioParams {
  resendEmailId: string;
  tipo: TipoEnvioCorreo;
  referenciaId?: string | null;
  destinatario: string;
  asunto: string;
}

async function registrarEnvio({
  resendEmailId,
  tipo,
  referenciaId,
  destinatario,
  asunto,
}: RegistrarEnvioParams): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("email_envios").insert({
      resend_email_id: resendEmailId,
      tipo,
      referencia_id: referenciaId ?? null,
      destinatario,
      asunto,
    });

    if (error) {
      console.warn("No se pudo registrar el envío de correo:", error.message);
    }
  } catch (err) {
    const detalle = err instanceof Error ? err.message : String(err);
    console.warn("No se pudo registrar el envío de correo:", detalle);
  }
}

async function enviarCorreo({
  to,
  subject,
  html,
  adjuntos = [],
  tipo = "otro",
  referenciaId = null,
}: EnviarCorreoParams): Promise<string | null> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;

  if (!apiKey || !from) {
    throw new Error("Correo no configurado (RESEND_API_KEY / RESEND_FROM_EMAIL).");
  }

  const resend = new Resend(apiKey);

  const { data, error } = await resend.emails.send({
    from,
    to: [to],
    subject,
    html,
    attachments:
      adjuntos.length > 0
        ? adjuntos.map((a) => ({
            filename: a.filename,
            content: a.content,
            contentType: a.contentType || "application/octet-stream",
          }))
        : undefined,
  });

  if (error) {
    throw new Error(
      `Error al enviar correo (${error.statusCode ?? "?"}): ${error.message || error.name}`,
    );
  }

  const resendEmailId = data?.id ?? null;
  if (resendEmailId) {
    await registrarEnvio({
      resendEmailId,
      tipo,
      referenciaId,
      destinatario: to,
      asunto: subject,
    });
  }

  return resendEmailId;
}

export async function enviarFacturaPorCorreo({
  to,
  clienteNombre,
  numeroPedido,
  uuid,
  pdfUrl,
  xmlUrl,
  emisorNombre,
  adjuntos = [],
}: EnviarFacturaParams): Promise<string | null> {
  const enlaces = [
    pdfUrl ? `<a href="${escaparHtml(pdfUrl)}">Descargar PDF</a>` : "",
    xmlUrl ? `<a href="${escaparHtml(xmlUrl)}">Ver XML</a>` : "",
  ]
    .filter(Boolean)
    .join(" &nbsp;·&nbsp; ");

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1f2937;">
      <h2 style="margin:0 0 8px;">Factura emitida</h2>
      <p>Hola ${escaparHtml(clienteNombre)}, tu factura ha sido emitida correctamente.</p>
      <table style="font-size:14px; margin:12px 0;">
        ${emisorNombre ? `<tr><td><strong>Emisor:</strong></td><td>${escaparHtml(emisorNombre)}</td></tr>` : ""}
        <tr><td><strong>Pedido:</strong></td><td>${escaparHtml(numeroPedido)}</td></tr>
        <tr><td><strong>UUID:</strong></td><td>${escaparHtml(uuid)}</td></tr>
      </table>
      ${enlaces ? `<p>${enlaces}</p>` : ""}
      <p style="color:#6b7280; font-size:12px;">Adjuntamos el PDF y XML de tu factura.</p>
    </div>
  `;

  return enviarCorreo({
    to,
    subject: `Tu factura ${numeroPedido} - ${emisorNombre || NOMBRE_EMPRESA}`,
    html,
    adjuntos,
    tipo: "factura",
    referenciaId: uuid,
  });
}

export async function enviarFacturaGlobalPorCorreo({
  to,
  periodo,
  folio,
  uuid,
  total,
  pedidosCount,
  pdfUrl,
  xmlUrl,
  emisorNombre,
  adjuntos = [],
}: EnviarFacturaGlobalParams): Promise<string | null> {
  const enlaces = [
    pdfUrl ? `<a href="${escaparHtml(pdfUrl)}">Descargar PDF</a>` : "",
    xmlUrl ? `<a href="${escaparHtml(xmlUrl)}">Ver XML</a>` : "",
  ]
    .filter(Boolean)
    .join(" &nbsp;·&nbsp; ");

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1f2937;">
      <h2 style="margin:0 0 8px;">Factura global emitida</h2>
      <p>Se emitió la factura global correspondiente al periodo <strong>${escaparHtml(periodo)}</strong>.</p>
      <table style="font-size:14px; margin:12px 0;">
        ${emisorNombre ? `<tr><td><strong>Emisor:</strong></td><td>${escaparHtml(emisorNombre)}</td></tr>` : ""}
        <tr><td><strong>Periodo:</strong></td><td>${escaparHtml(periodo)}</td></tr>
        <tr><td><strong>Folio:</strong></td><td>${escaparHtml(folio)}</td></tr>
        <tr><td><strong>Tickets:</strong></td><td>${escaparHtml(pedidosCount)}</td></tr>
        <tr><td><strong>Total:</strong></td><td>$${total.toFixed(2)}</td></tr>
        <tr><td><strong>UUID:</strong></td><td>${escaparHtml(uuid)}</td></tr>
      </table>
      ${enlaces ? `<p>${enlaces}</p>` : ""}
      <p style="color:#6b7280; font-size:12px;">Adjuntamos el PDF y XML de la factura global.</p>
    </div>
  `;

  return enviarCorreo({
    to,
    subject: `Factura global ${periodo} - ${emisorNombre || NOMBRE_EMPRESA}`,
    html,
    adjuntos,
    tipo: "factura_global",
    referenciaId: folio,
  });
}

export async function enviarTicketPorCorreo({
  to,
  pedidos,
  emisores,
  baseUrl,
  urlTicket,
}: EnviarTicketParams): Promise<string | null> {
  const principal = pedidos[0];
  if (!principal) {
    throw new Error("No hay pedidos para enviar");
  }

  const numeroTicket =
    principal.factura_numero ||
    principal.numero_pedido ||
    principal.id.slice(0, 8).toUpperCase();
  const primerEmisor = principal.entidad_emisora_id
    ? emisores?.get(principal.entidad_emisora_id)
    : null;
  const nombreEmisor = primerEmisor?.nombre_comercial || NOMBRE_EMPRESA;

  return enviarCorreo({
    to,
    subject: `Tu ticket ${numeroTicket} - ${nombreEmisor}`,
    html: renderTicketsHtml(pedidos, emisores, baseUrl, urlTicket),
    tipo: "ticket",
    referenciaId: principal.id,
  });
}

function escaparHtml(valor: string | number | null | undefined): string {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function enviarCancelacionVenta({
  to,
  numeroPedido,
  clienteNombre,
  total,
  montoPagado,
  motivo,
  notas,
  solicitadoPor,
  autorizadoPor,
  fecha,
  cancelados,
  urlPedidos,
  urlTicket,
}: EnviarCancelacionParams): Promise<string | null> {
  const totalFormateado = `$${total.toFixed(2)}`;
  const pagadoFormateado = `$${montoPagado.toFixed(2)}`;
  const enlace =
    urlPedidos && /^https?:\/\//i.test(urlPedidos) ? urlPedidos : null;
  const enlaceTicket =
    urlTicket && /^https?:\/\//i.test(urlTicket) ? urlTicket : null;

  const filas = [
    ["Pedidos cancelados", String(cancelados)],
    ["Total de la venta", totalFormateado],
    ["Monto pagado", pagadoFormateado],
    ["Motivo", motivo],
    ...(notas ? [["Notas", notas]] : []),
    ["Solicitó", solicitadoPor || "No registrado"],
    ["Autorizó", autorizadoPor || "No registrado"],
    ["Fecha", fecha],
  ]
    .map(
      ([etiqueta, valor]) =>
        `<tr><td style="padding:4px 10px 4px 0; vertical-align:top;"><strong>${escaparHtml(etiqueta)}:</strong></td><td style="padding:4px 0;">${escaparHtml(valor)}</td></tr>`,
    )
    .join("");

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1f2937; max-width: 620px;">
      <h2 style="margin:0 0 8px; color:#b01c1c;">Venta cancelada</h2>
      <p style="margin:0 0 12px;">
        Se canceló la venta <strong>${escaparHtml(numeroPedido)}</strong> del cliente
        <strong>${escaparHtml(clienteNombre)}</strong>.
      </p>
      <table style="font-size:14px; border-collapse:collapse; margin:12px 0;">
        ${filas}
      </table>
      ${
        montoPagado > 0
          ? `<p style="background:#fff7e6; border:1px solid #f0c36d; padding:10px; border-radius:6px;">
              Hay un monto pagado de <strong>${escaparHtml(pagadoFormateado)}</strong> que queda como reembolso pendiente de registrar por un administrador.
            </p>`
          : ""
      }
      ${
        enlace || enlaceTicket
          ? `<p>
              ${enlace ? `<a href="${escaparHtml(enlace)}" style="color:#1f3864;">Ver pedidos en el sistema</a>` : ""}
              ${enlace && enlaceTicket ? " &nbsp;·&nbsp; " : ""}
              ${enlaceTicket ? `<a href="${escaparHtml(enlaceTicket)}" style="color:#1f3864;">Ver ticket cancelado</a>` : ""}
            </p>`
          : ""
      }
      <p style="color:#6b7280; font-size:12px; margin-top:16px;">
        Aviso automático del sistema de ${escaparHtml(NOMBRE_EMPRESA)}.
      </p>
    </div>
  `;

  return enviarCorreo({
    to,
    subject: `Venta cancelada ${numeroPedido} - ${NOMBRE_EMPRESA}`,
    html,
    tipo: "cancelacion",
    referenciaId: numeroPedido,
  });
}
