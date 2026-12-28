"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { PedidoTimeline } from "@/components/pedidos/PedidoTimeline";
import {
  ModalDatosFiscales,
  type DatosFiscalesForm,
} from "@/components/facturacion/ModalDatosFiscales";
import { ModalConfirmarFactura } from "@/components/facturacion/ModalConfirmarFactura";
import { fetchEntidadesEmisoras } from "@/lib/services/entidadesEmisoras";
import { actualizarDatosFiscalesPedido } from "@/lib/services/pedidos";
import { datosFiscalesCompletos, pedidoPagado } from "@/lib/utils/fiscal";
import type { Pedido } from "@/lib/supabase/types";

const COLOR_PAGO: Record<string, string> = {
  Efectivo: "bg-emerald-500",
  Tarjeta: "bg-blue-500",
  Transferencia: "bg-purple-500",
};

const MOTIVOS_LABELS: Record<string, string> = {
  "01": "01 - Errores con relación",
  "02": "02 - Errores sin relación",
  "03": "03 - No se llevó a cabo la operación",
  "04": "04 - Operación nominativa en factura global",
};

function formatearFecha(fecha: string): string {
  const d = new Date(fecha + "T00:00:00");
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
}

interface FacturasTableProps {
  pedidos: Pedido[];
  onFacturado: () => void;
}

export function FacturasTable({ pedidos, onFacturado }: FacturasTableProps) {
  const { showError, showSuccess } = useToast();
  const [facturando, setFacturando] = useState<string | null>(null);
  const [enviandoTicket, setEnviandoTicket] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [cancelModal, setCancelModal] = useState<Pedido | null>(null);
  const [detalleModal, setDetalleModal] = useState<Pedido | null>(null);
  const [motivo, setMotivo] = useState("02");
  const [uuidRelacionado, setUuidRelacionado] = useState("");
  const [entidades, setEntidades] = useState<Map<string, string>>(new Map());
  const [actualizandoEstatus, setActualizandoEstatus] = useState<string | null>(
    null,
  );
  const [reenviandoFactura, setReenviandoFactura] = useState<string | null>(
    null,
  );
  const [pedidoDatosFiscales, setPedidoDatosFiscales] = useState<Pedido | null>(
    null,
  );
  const [pedidoConfirmar, setPedidoConfirmar] = useState<Pedido | null>(null);

  useEffect(() => {
    fetchEntidadesEmisoras()
      .then((lista) =>
        setEntidades(
          new Map(lista.map((entidad) => [entidad.id, entidad.nombre_comercial])),
        ),
      )
      .catch(() => {});
  }, []);

  function solicitarFacturar(pedido: Pedido) {
    if (datosFiscalesCompletos(pedido)) {
      setPedidoConfirmar(pedido);
    } else {
      setPedidoDatosFiscales(pedido);
    }
  }

  async function guardarDatosFiscales(
    datos: DatosFiscalesForm,
    facturar: boolean,
  ) {
    if (!pedidoDatosFiscales) return;
    const pedido = pedidoDatosFiscales;
    await actualizarDatosFiscalesPedido(pedido.id, {
      ...datos,
      cliente_telefono: pedido.cliente_telefono ?? undefined,
    });
    setPedidoDatosFiscales(null);
    if (facturar) {
      showSuccess("Datos fiscales guardados. Emitiendo factura...");
      const emitida = await emitirFactura({ ...pedido, ...datos });
      if (!emitida) onFacturado();
    } else {
      showSuccess("Datos fiscales guardados.");
      onFacturado();
    }
  }

  async function confirmarEmision() {
    if (!pedidoConfirmar) return;
    const pedido = pedidoConfirmar;
    await emitirFactura(pedido);
    setPedidoConfirmar(null);
  }

  async function emitirFactura(pedido: Pedido): Promise<boolean> {
    setFacturando(pedido.id);
    try {
      const res = await fetch("/api/facturacion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pedido.numero_pedido || pedido.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError(data.error || "Error al emitir la factura");
        return false;
      } else if (data.yaEmitida) {
        showSuccess("La factura ya estaba emitida.");
        onFacturado();
      } else if (data.advertencia) {
        showSuccess(`Factura emitida con advertencias: ${data.advertencia}`);
        onFacturado();
      } else if (data.emailEnviado) {
        showSuccess(`Factura emitida y enviada a ${pedido.cliente_email}`);
        onFacturado();
      } else if (pedido.cliente_email) {
        showSuccess("Factura emitida, pero no se pudo enviar el correo (revisa los logs).");
        onFacturado();
      } else {
        showSuccess("Factura emitida correctamente");
        onFacturado();
      }
      return true;
    } catch {
      showError("Error de conexión al emitir la factura");
      return false;
    } finally {
      setFacturando(null);
    }
  }

  async function handleEnviarTicket(pedido: Pedido) {
    if (!pedido.cliente_email) {
      showError("El pedido no tiene correo del cliente.");
      return;
    }
    setEnviandoTicket(pedido.id);
    try {
      const res = await fetch("/api/ticket/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pedido.numero_pedido || pedido.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError(data.error || "Error al enviar el ticket");
      } else {
        showSuccess(`Ticket enviado a ${pedido.cliente_email}`);
      }
    } catch {
      showError("Error de conexión al enviar el ticket");
    } finally {
      setEnviandoTicket(null);
    }
  }

  function handleCancelar(pedido: Pedido) {
    setMotivo("02");
    setUuidRelacionado("");
    setCancelModal(pedido);
  }

  async function executeCancelar() {
    if (!cancelModal) return;
    const pedido = cancelModal;
    setCancelando(pedido.id);
    try {
      const res = await fetch("/api/facturacion/cancelar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: pedido.numero_pedido || pedido.id,
          motivo,
          uuidRelacionado: motivo === "01" ? uuidRelacionado : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError(data.error || "Error al cancelar la factura");
      } else if (data.estado === "cancelacion_pendiente") {
        showSuccess("Cancelación solicitada: en espera de aceptación del receptor.");
        setCancelModal(null);
        onFacturado();
      } else {
        showSuccess("Factura cancelada correctamente.");
        setCancelModal(null);
        onFacturado();
      }
    } catch {
      showError("Error de conexión al cancelar la factura");
    } finally {
      setCancelando(null);
    }
  }

  async function handleActualizarEstatus(pedido: Pedido) {
    setActualizandoEstatus(pedido.id);
    try {
      const res = await fetch("/api/facturacion/cancelar/estado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pedido.numero_pedido || pedido.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError(data.error || "Error al actualizar el estatus");
      } else if (data.estado === "cancelada") {
        showSuccess("Factura cancelada confirmada.");
        onFacturado();
      } else {
        showSuccess(
          "La cancelación sigue en espera de aceptación del receptor.",
        );
        onFacturado();
      }
    } catch {
      showError("Error de conexión al actualizar el estatus");
    } finally {
      setActualizandoEstatus(null);
    }
  }

  async function handleReenviarFactura(pedido: Pedido) {
    setReenviandoFactura(pedido.id);
    try {
      const res = await fetch("/api/facturacion/reenviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pedido.numero_pedido || pedido.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError(data.error || "Error al reenviar la factura");
      } else {
        showSuccess(`Factura reenviada a ${data.destinatario || pedido.cliente_email}`);
      }
    } catch {
      showError("Error de conexión al reenviar la factura");
    } finally {
      setReenviandoFactura(null);
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead>
          <tr className="border-b border-gray-200">
            <th className="py-2 px-3 font-medium text-gray-500 w-[140px]">Pedido</th>
            <th className="py-2 px-3 font-medium text-gray-500">Emisor</th>
            <th className="py-2 px-3 font-medium text-gray-500">Cliente</th>
            <th className="py-2 px-3 font-medium text-gray-500">Fecha</th>
            <th className="py-2 px-3 font-medium text-gray-500">Total</th>
            <th className="py-2 px-3 font-medium text-gray-500 hidden sm:table-cell">
              Anticipo
            </th>
            <th className="py-2 px-3 font-medium text-gray-500">Pago</th>
            <th className="py-2 px-3 font-medium text-gray-500">Factura</th>
            <th className="py-2 px-3 font-medium text-gray-500 text-right">
              Acciones
            </th>
          </tr>
        </thead>
        <tbody>
          {pedidos.map((p) => {
            const facturandoEste = facturando === p.id;
            const cancelada = p.factura_estado === "cancelada";
            const pendiente = p.factura_estado === "cancelacion_pendiente";
            const revision = p.factura_estado === "revision";
            const procesando = p.factura_estado === "procesando";
            const errorFactura = p.factura_estado === "error";
            const pagado = pedidoPagado(p);
            const enGlobal = Boolean(p.factura_global_id);
            const datosCompletos = datosFiscalesCompletos(p);
            const faltaDatosFiscales =
              pagado &&
              !datosCompletos &&
              !p.factura_global_id &&
              !p.factura_uuid;
            return (
              <tr
                key={p.id}
                className="border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/60"
              >
                <td className="py-2 px-3 text-gray-900 dark:text-gray-100 font-mono text-xs font-medium">
                  {p.numero_pedido || "\u2014"}
                </td>
                <td className="py-2 px-3 text-gray-600 dark:text-gray-400 text-xs">
                  {p.entidad_emisora_id
                    ? entidades.get(p.entidad_emisora_id) || "PIC PHOTO"
                    : "PIC PHOTO"}
                </td>
                <td className="py-2 px-3 text-gray-900 dark:text-gray-100 font-medium">
                  {p.cliente_nombre}
                </td>
                <td className="py-2 px-3 text-gray-600 dark:text-gray-400 text-xs">
                  {formatearFecha(p.fecha_recepcion)}
                </td>
                <td className="py-2 px-3 text-gray-900 dark:text-gray-100 font-medium">
                  ${p.total.toFixed(2)}
                </td>
                <td className="py-2 px-3 text-gray-600 hidden sm:table-cell dark:text-gray-400">
                  ${p.anticipo.toFixed(2)}
                </td>
                <td className="py-2 px-3">
                  <Badge color={COLOR_PAGO[p.metodo_pago] || "bg-gray-500"}>
                    {p.metodo_pago}
                  </Badge>
                </td>
                <td className="py-2 px-3">
                  {cancelada ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                      Cancelada
                    </span>
                  ) : pendiente ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
                      Canc. pendiente
                    </span>
                  ) : revision ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                      Requiere revisión
                    </span>
                  ) : procesando ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                      En proceso
                    </span>
                  ) : errorFactura ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                      Error
                    </span>
                  ) : p.requiere_factura && faltaDatosFiscales ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
                      Falta datos fiscales
                    </span>
                  ) : p.factura_uuid ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">
                      Emitida
                    </span>
                  ) : p.factura_global_id ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-indigo-100 text-indigo-700">
                      Global
                    </span>
                  ) : (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-500">
                      Pendiente
                    </span>
                  )}
                  {p.factura_uuid && (p.factura_folio || p.factura_serie) && (
                    <div className="mt-1 font-mono text-[11px] text-gray-500 dark:text-gray-400">
                      {(p.factura_serie || "") + (p.factura_folio || "")}
                    </div>
                  )}
                  {p.factura_error && !cancelada && (
                    <div
                      className={`mt-1 max-w-[260px] text-[11px] ${
                        revision || errorFactura
                          ? "text-red-600 dark:text-red-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {p.factura_error}
                    </div>
                  )}
                </td>
                <td className="py-2 px-3 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setDetalleModal(p)}
                      className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                      title="Ver historial y detalle"
                    >
                      Detalle
                    </button>
                    <a
                      href={`/mostrador/ticket/${p.numero_pedido || p.id}`}
                      className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer"
                      title="Ver ticket"
                    >
                      Ticket
                    </a>
                    <button
                      type="button"
                      onClick={() => handleEnviarTicket(p)}
                      disabled={enviandoTicket === p.id}
                      className="text-xs rounded px-1.5 py-0.5 transition-colors cursor-pointer disabled:opacity-50 text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                      title="Enviar ticket por correo"
                    >
                      {enviandoTicket === p.id ? "..." : "Enviar Ticket"}
                    </button>
                    {p.factura_uuid ? (
                      <>
                        {!cancelada && (
                          <>
                            {p.factura_pdf_url && (
                              <a
                                href={`/api/facturacion/archivo?pedidoId=${encodeURIComponent(p.id)}&tipo=pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer"
                                title="Descargar factura PDF"
                              >
                                PDF
                              </a>
                            )}
                            {p.factura_xml_url && (
                              <a
                                href={`/api/facturacion/archivo?pedidoId=${encodeURIComponent(p.id)}&tipo=xml`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer"
                                title="Ver XML"
                              >
                                XML
                              </a>
                            )}
                            {p.cliente_email && (
                              <button
                                type="button"
                                onClick={() => handleReenviarFactura(p)}
                                disabled={reenviandoFactura === p.id}
                                className="text-xs rounded px-1.5 py-0.5 transition-colors cursor-pointer disabled:opacity-50 text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                                title="Reenviar factura por correo"
                              >
                                {reenviandoFactura === p.id ? "..." : "Reenviar"}
                              </button>
                            )}
                            {pendiente ? (
                              <button
                                type="button"
                                onClick={() => handleActualizarEstatus(p)}
                                disabled={actualizandoEstatus === p.id}
                                className="text-xs rounded px-1.5 py-0.5 transition-colors cursor-pointer disabled:opacity-50 text-amber-700 hover:text-amber-900 hover:bg-amber-50"
                                title="Consultar estatus de cancelación"
                              >
                                {actualizandoEstatus === p.id
                                  ? "..."
                                  : "Actualizar estatus"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCancelar(p)}
                                className="text-xs rounded px-1.5 py-0.5 transition-colors cursor-pointer text-red-600 hover:text-red-800 hover:bg-red-50"
                                title="Cancelar factura"
                              >
                                Cancelar
                              </button>
                            )}
                          </>
                        )}
                        {cancelada && pagado && (
                          <button
                            type="button"
                            onClick={() => solicitarFacturar(p)}
                            disabled={facturandoEste}
                            className="text-xs rounded px-1.5 py-0.5 transition-colors cursor-pointer disabled:opacity-50 text-green-600 hover:text-green-800 hover:bg-green-50"
                            title="Emitir una nueva factura"
                          >
                            {facturandoEste
                              ? "..."
                              : datosCompletos
                                ? "Facturar de nuevo"
                                : "Datos fiscales"}
                          </button>
                        )}
                      </>
                    ) : revision ? (
                      <span
                        className="text-xs text-red-600 dark:text-red-400"
                        title="Revisa la factura directamente en FacturemosYa antes de continuar"
                      >
                        Revisar en FacturemosYa
                      </span>
                    ) : procesando ? (
                      <span className="text-xs text-blue-600 dark:text-blue-400">
                        En proceso
                      </span>
                    ) : enGlobal ? (
                      <span
                        className="text-xs text-indigo-600 dark:text-indigo-400"
                        title="Incluido en la factura global del periodo"
                      >
                        Global
                      </span>
                    ) : pagado ? (
                      datosCompletos ? (
                        <button
                          type="button"
                          onClick={() => solicitarFacturar(p)}
                          disabled={facturandoEste}
                          className="text-xs rounded px-1.5 py-0.5 transition-colors cursor-pointer disabled:opacity-50 text-green-600 hover:text-green-800 hover:bg-green-50"
                          title="Emitir factura"
                        >
                          {facturandoEste
                            ? "..."
                            : errorFactura
                              ? "Reintentar"
                              : "Facturar"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => solicitarFacturar(p)}
                          disabled={facturandoEste}
                          className="text-xs rounded px-1.5 py-0.5 transition-colors cursor-pointer disabled:opacity-50 text-amber-700 hover:text-amber-900 hover:bg-amber-50"
                          title="Capturar datos fiscales para facturar"
                        >
                          {facturandoEste ? "..." : "Datos fiscales"}
                        </button>
                      )
                    ) : (
                      <span
                        className="text-xs text-gray-400 dark:text-gray-500 cursor-not-allowed"
                        title={
                          pagado
                            ? "Sin RFC: se incluirá en la factura global"
                            : "Se factura al liquidar el saldo"
                        }
                      >
                        {pagado ? "Sin RFC" : "Sin pago"}
                      </span>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
          {pedidos.length === 0 && (
            <tr>
              <td colSpan={9} className="py-8 text-center text-gray-400 dark:text-gray-500">
                No se encontraron pedidos.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {cancelModal && (
        <div className="fixed inset-0 z-70 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50 dark:bg-black/70"
            onClick={() => setCancelModal(null)}
          />
          <div className="relative bg-white dark:bg-gray-900 rounded-xl shadow-2xl p-6 w-full max-w-md mx-4 border border-gray-200 dark:border-gray-700">
            <div className="flex items-start gap-4">
              <div className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400">
                <i className="fas fa-triangle-exclamation text-lg" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                  Cancelar factura
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                  Factura de {cancelModal.cliente_nombre} ({cancelModal.numero_pedido || "—"})
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Motivo de cancelación
                </label>
                <select
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100"
                >
                  {Object.entries(MOTIVOS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {motivo === "01" && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    UUID relacionado (folio de sustitución)
                  </label>
                  <input
                    value={uuidRelacionado}
                    onChange={(e) => setUuidRelacionado(e.target.value)}
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm font-mono text-gray-900 dark:text-gray-100"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <Button variant="ghost" size="sm" onClick={() => setCancelModal(null)}>
                Cancelar
              </Button>
              <button
                type="button"
                onClick={executeCancelar}
                disabled={cancelando === cancelModal.id}
                className="px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 bg-red-600 hover:bg-red-700"
              >
                {cancelando === cancelModal.id ? "..." : "Sí, cancelar factura"}
              </button>
            </div>
          </div>
        </div>
      )}

      {pedidoDatosFiscales && (
        <ModalDatosFiscales
          pedido={pedidoDatosFiscales}
          onClose={() => setPedidoDatosFiscales(null)}
          onGuardar={(datos) => guardarDatosFiscales(datos, false)}
          onGuardarYFacturar={(datos) => guardarDatosFiscales(datos, true)}
        />
      )}

      {pedidoConfirmar && (
        <ModalConfirmarFactura
          pedido={pedidoConfirmar}
          emitiendo={facturando === pedidoConfirmar.id}
          onClose={() => setPedidoConfirmar(null)}
          onConfirm={confirmarEmision}
        />
      )}

      {detalleModal && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 dark:bg-black/70"
            onClick={() => setDetalleModal(null)}
          />
          <div className="relative bg-white dark:bg-gray-900 rounded-xl shadow-2xl p-5 w-full max-w-lg max-h-[85vh] overflow-y-auto border border-gray-200 dark:border-gray-700">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                  {detalleModal.cliente_nombre}
                </h3>
                <p className="text-xs font-mono text-gray-400 dark:text-gray-500">
                  {detalleModal.numero_pedido || "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetalleModal(null)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                aria-label="Cerrar"
              >
                <i className="fas fa-times text-lg" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs mb-4">
              <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
                <p className="text-[10px] text-gray-400 dark:text-gray-500 uppercase font-medium">Total</p>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">${detalleModal.total.toFixed(2)}</p>
              </div>
              <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
                <p className="text-[10px] text-gray-400 dark:text-gray-500 uppercase font-medium">Saldo</p>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  ${(detalleModal.total - detalleModal.anticipo).toFixed(2)}
                  {detalleModal.saldo_cobrado && (
                    <span className="ml-1 text-green-600 dark:text-green-400 text-[10px]">cobrado</span>
                  )}
                </p>
              </div>
            </div>

            <h4 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-3 flex items-center gap-2">
              <i className="fas fa-clock-rotate-left text-gray-400" />
              Historial de producción
            </h4>
            <PedidoTimeline pedidoId={detalleModal.id} />
          </div>
        </div>
      )}
    </div>
  );
}
