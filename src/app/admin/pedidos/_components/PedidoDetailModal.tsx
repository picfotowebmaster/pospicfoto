"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  ESTADOS_PEDIDO,
  AREAS_PRODUCCION_DATA,
  METODOS_PAGO,
} from "@/lib/utils/constantes";
import { PedidoTimeline } from "@/components/pedidos/PedidoTimeline";
import {
  datosFiscalesCompletos,
  pedidoPagado,
  validarDatosFiscales,
} from "@/lib/utils/fiscal";
import { EditPedidoForm } from "./EditPedidoForm";
import { etiquetaMotivoCancelacion } from "@/lib/utils/cancelacion";
import { registrarReembolso } from "@/lib/services/pedidos";
import { useToast } from "@/components/ui/Toast";
import type { Pedido, Atributo, AtributoValor, MetodoPago, PagoPedidoEdicion, RutaProduccion, LineaPedidoDraft } from "@/lib/supabase/types";

const COLOR_PAGO: Record<string, string> = {
  Efectivo: "bg-emerald-500",
  Tarjeta: "bg-blue-500",
  Transferencia: "bg-purple-500",
  Depósito: "bg-amber-500",
};

function formatearFecha(fecha: string): string {
  const d = new Date(fecha + "T00:00:00");
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
}

interface PedidoDetailModalProps {
  pedido: Pedido | null;
  open: boolean;
  editando: boolean;
  facturando: boolean;
  vendedorNombre: string;
  cobradoPorNombre: string | null;
  atributosPool: (Atributo & { valores: AtributoValor[] })[];
  onClose: () => void;
  onIniciarEdicion: () => void;
  onCancelarEdicion: () => void;
  onFacturar: () => void;
  puedeGestionarReembolso?: boolean;
  onReembolsado?: () => void;
  onGuardarEdicion: (data: {
    cliente_nombre: string;
    cliente_telefono: string;
    cliente_email: string;
    fecha_entrega: string;
    hora_entrega: string;
    requiere_correccion: boolean;
    subtotal: number;
    anticipo: number;
    total: number;
    metodo_pago: MetodoPago;
    ruta: RutaProduccion;
    lineas: LineaPedidoDraft[];
    pagos: PagoPedidoEdicion[];
  }) => Promise<void>;
}

export function PedidoDetailModal({
  pedido,
  open,
  editando,
  facturando,
  vendedorNombre,
  cobradoPorNombre,
  atributosPool,
  onClose,
  onIniciarEdicion,
  onCancelarEdicion,
  onFacturar,
  puedeGestionarReembolso = false,
  onReembolsado,
  onGuardarEdicion,
}: PedidoDetailModalProps) {
  const { showError, showSuccess } = useToast();
  const [reembolsando, setReembolsando] = useState(false);

  async function handleRegistrarReembolso(metodo: MetodoPago) {
    if (!pedido) return;
    setReembolsando(true);
    try {
      await registrarReembolso(pedido.id, null, metodo);
      showSuccess("Reembolso registrado.");
      onReembolsado?.();
      onClose();
    } catch (err) {
      showError(
        err instanceof Error ? err.message : "Error al registrar el reembolso.",
      );
    } finally {
      setReembolsando(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!pedido) return null;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-60 bg-black/30 dark:bg-black/50 transition-opacity animate-[fadeIn_150ms_ease-out]"
          onClick={onClose}
        />
      )}

      <div
        className={`fixed top-0 right-0 z-60 h-full w-full ${editando ? "max-w-2xl" : "max-w-lg"} bg-white dark:bg-gray-900 shadow-2xl border-l border-gray-200 dark:border-gray-700 transition-transform duration-300 ease-in-out ${open ? "translate-x-0" : "translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-700">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 truncate">
              {pedido.cliente_nombre}
            </h2>
            <p className="text-xs font-mono text-gray-400 dark:text-gray-500">
              {pedido.numero_pedido || "\u2014"}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {!editando && pedido.estado !== "cancelado" && (
              <Button variant="ghost" size="sm" onClick={onIniciarEdicion}>
                <i className="fas fa-pen mr-1" />
                Editar
              </Button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer transition-colors"
            >
              <i className="fas fa-times text-lg" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto h-[calc(100%-60px)] p-5">
          {editando ? (
            <EditPedidoForm
              pedido={pedido}
              atributosPool={atributosPool}
              onSave={onGuardarEdicion}
              onCancel={onCancelarEdicion}
            />
          ) : (
            <DetallePedido
              pedido={pedido}
              facturando={facturando}
              vendedorNombre={vendedorNombre}
              cobradoPorNombre={cobradoPorNombre}
              onFacturar={onFacturar}
              puedeGestionarReembolso={puedeGestionarReembolso}
              reembolsando={reembolsando}
              onReembolsar={handleRegistrarReembolso}
            />
          )}
        </div>
      </div>
    </>
  );
}

function DetallePedido({
  pedido,
  facturando,
  vendedorNombre,
  cobradoPorNombre,
  onFacturar,
  puedeGestionarReembolso,
  reembolsando,
  onReembolsar,
}: {
  pedido: Pedido;
  facturando: boolean;
  vendedorNombre: string;
  cobradoPorNombre: string | null;
  onFacturar: () => void;
  puedeGestionarReembolso: boolean;
  reembolsando: boolean;
  onReembolsar: (metodo: MetodoPago) => void;
}) {
  const lineas = pedido.detalle_pedidos ?? [];
  const pagado = pedidoPagado(pedido);
  const datosCompletos = datosFiscalesCompletos(pedido);
  const erroresFiscales = validarDatosFiscales(pedido);
  const enGlobal = Boolean(pedido.factura_global_id);
  const [metodoReembolso, setMetodoReembolso] =
    useState<MetodoPago>("Efectivo");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <EstadoBadge estado={pedido.estado} />
        <Badge color={COLOR_PAGO[pedido.metodo_pago] || "bg-gray-500"}>
          {pedido.metodo_pago}
        </Badge>
        {pedido.requiere_correccion && (
          <span className="rounded px-3 py-1 text-xs font-semibold bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300">
            <i className="fas fa-triangle-exclamation mr-1" />
            Requiere corrección
          </span>
        )}
        {pedido.prioridad === "urgente" && (
          <span className="rounded px-3 py-1 text-xs font-semibold bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300">
            <i className="fas fa-flag mr-1" />
            Prioritario
          </span>
        )}
      </div>

      {pedido.requiere_correccion && pedido.motivo_correccion && (
        <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-3">
          <p className="text-xs text-gray-700 dark:text-gray-200">
            <span className="font-semibold">Motivo de corrección:</span> {pedido.motivo_correccion}
          </p>
        </div>
      )}

      {(pedido.estado === "cancelado" || pedido.cancelado_en) && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3 space-y-1.5">
          <p className="text-sm font-semibold text-red-700 dark:text-red-300 flex items-center gap-1.5">
            <i className="fas fa-times-circle" />
            {pedido.estado === "cancelado"
              ? "Venta cancelada"
              : "Cancelación registrada con estado inconsistente"}
          </p>
          {pedido.estado !== "cancelado" && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              El pedido está en estado “{pedido.estado}”, pero tiene una
              cancelación registrada.
            </p>
          )}
          <p className="text-xs text-gray-700 dark:text-gray-200">
            <span className="font-semibold">Motivo:</span>{" "}
            {etiquetaMotivoCancelacion(pedido.motivo_cancelacion)}
          </p>
          {pedido.cancelado_en && (
            <p className="text-xs text-gray-600 dark:text-gray-400">
              <span className="font-semibold">Fecha:</span>{" "}
              {new Date(pedido.cancelado_en).toLocaleString("es-MX")}
            </p>
          )}
          {pedido.cancelacion_notas && (
            <p className="text-xs text-gray-700 dark:text-gray-200 whitespace-pre-wrap">
              <span className="font-semibold">Notas:</span>{" "}
              {pedido.cancelacion_notas}
            </p>
          )}
        </div>
      )}

      {(pedido.reembolso_estado === "pendiente" ||
        pedido.reembolso_estado === "realizado") && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 space-y-2">
          {pedido.reembolso_estado === "pendiente" ? (
            <>
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                Reembolso pendiente:{" "}
                {new Intl.NumberFormat("es-MX", {
                  style: "currency",
                  currency: "MXN",
                }).format(pedido.reembolso_monto ?? 0)}
              </p>
              {puedeGestionarReembolso && (
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label
                      htmlFor="reembolso-metodo"
                      className="block text-[11px] font-medium text-amber-700 dark:text-amber-300 mb-1"
                    >
                      Método del reembolso
                    </label>
                    <select
                      id="reembolso-metodo"
                      value={metodoReembolso}
                      onChange={(e) =>
                        setMetodoReembolso(e.target.value as MetodoPago)
                      }
                      className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {METODOS_PAGO.map((metodo) => (
                        <option key={metodo.value} value={metodo.value}>
                          {metodo.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    size="sm"
                    variant="success"
                    onClick={() => onReembolsar(metodoReembolso)}
                    disabled={reembolsando}
                  >
                    <i className="fas fa-hand-holding-dollar mr-1" />
                    {reembolsando
                      ? "Registrando..."
                      : "Marcar reembolso realizado"}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm font-semibold text-green-700 dark:text-green-300">
              <i className="fas fa-check-circle mr-1" />
              Reembolso realizado
              {pedido.reembolso_metodo ? ` (${pedido.reembolso_metodo})` : ""}
            </p>
          )}
        </div>
      )}

      {pedido.notas && (
        <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
          <p className="text-[10px] text-gray-400 dark:text-gray-500 uppercase tracking-wider font-medium mb-1">
            Notas
          </p>
          <p className="text-xs text-gray-700 dark:text-gray-200 whitespace-pre-wrap">{pedido.notas}</p>
        </div>
      )}

      {pedido.estado === "entregado" && (
        <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 border border-gray-100 dark:border-gray-700">
          {pedido.factura_uuid && pedido.factura_estado !== "cancelada" ? (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-green-700 dark:text-green-400 flex items-center gap-1.5">
                <i className="fas fa-check-circle" />
                Factura emitida
              </p>
              <p className="font-mono text-xs text-gray-500 dark:text-gray-400 break-all">
                UUID: {pedido.factura_uuid}
              </p>
              {pedido.factura_error && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {pedido.factura_error}
                </p>
              )}
              {pedido.cliente_email && (
                <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                  <i className="fas fa-envelope" />
                  {pedido.factura_email_enviado
                    ? `Enviada a ${pedido.cliente_email}`
                    : `Correo del cliente: ${pedido.cliente_email}`}
                </p>
              )}
              <div className="flex gap-3">
                {pedido.factura_pdf_url && (
                  <a
                    href={`/api/facturacion/archivo?pedidoId=${encodeURIComponent(pedido.id)}&tipo=pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                  >
                    <i className="fas fa-file-pdf mr-1" />
                    Descargar PDF
                  </a>
                )}
                {pedido.factura_xml_url && (
                  <a
                    href={`/api/facturacion/archivo?pedidoId=${encodeURIComponent(pedido.id)}&tipo=xml`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                  >
                    <i className="fas fa-file-code mr-1" />
                    Ver XML
                  </a>
                )}
              </div>
            </div>
          ) : pedido.factura_uuid && pedido.factura_estado === "cancelada" ? (
            pagado ? (
              <Button size="sm" variant="success" onClick={onFacturar} disabled={facturando} className="w-full">
                <i className="fas fa-file-invoice mr-1" />
                {facturando
                  ? "Emitiendo factura..."
                  : datosCompletos
                    ? "Facturar de nuevo"
                    : "Capturar datos y facturar"}
              </Button>
            ) : (
              <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-900/20 rounded-lg p-2 text-center">
                La factura de este pedido fue cancelada.
              </p>
            )
          ) : pedido.factura_estado === "revision" ? (
            <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-900/20 rounded-lg p-2 text-center">
              {pedido.factura_error ||
                "La factura requiere revisión manual en FacturemosYa."}
            </p>
          ) : pedido.factura_estado === "procesando" ? (
            <p className="text-xs text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 rounded-lg p-2 text-center">
              La factura está en proceso de emisión.
            </p>
          ) : enGlobal ? (
            <p className="text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg p-2 text-center">
              Incluida en la factura global del periodo.
            </p>
          ) : pagado ? (
            <>
              {pedido.factura_error && (
                <p className="text-xs text-red-600 dark:text-red-400 mb-2">
                  {pedido.factura_error}
                </p>
              )}
              {!datosCompletos && (
                <div className="mb-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-2.5 py-2">
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                    Falta completar datos fiscales
                  </p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                    {erroresFiscales.join(", ")}
                  </p>
                </div>
              )}
              <Button size="sm" variant="success" onClick={onFacturar} disabled={facturando} className="w-full">
                <i className="fas fa-file-invoice mr-1" />
                {facturando
                  ? "Emitiendo factura..."
                  : datosCompletos
                    ? pedido.factura_estado === "error"
                      ? "Reintentar factura (CFDI)"
                      : "Facturar (CFDI)"
                    : "Capturar datos fiscales"}
              </Button>
            </>
          ) : (
            <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-2 text-center">
              Se factura al liquidar el saldo del pedido.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 text-xs">
        <Campo label="Recibido" value={`${formatearFecha(pedido.fecha_recepcion)} ${pedido.hora_recepcion?.slice(0, 5)}`} />
        <Campo label="Entrega" value={`${formatearFecha(pedido.fecha_entrega)} ${pedido.hora_entrega.slice(0, 5)}`} />
        <Campo label="Vendedor" value={vendedorNombre} />
        {cobradoPorNombre && <Campo label="Cobrado por" value={cobradoPorNombre} />}
        <Campo label="Subtotal" value={`$${pedido.subtotal.toFixed(2)}`} />
        <Campo label="Anticipo" value={`$${pedido.anticipo.toFixed(2)}`} />
        <Campo label="Resta" value={`$${(pedido.total - pedido.anticipo).toFixed(2)}`} />
        <Campo label="Área actual" value={<AreaBadge area={pedido.area_actual} />} />
      </div>

      <div>
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-3 flex items-center gap-2">
          <i className="fas fa-boxes text-gray-400" />
          Productos ({lineas.length})
        </h3>
        {lineas.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500">Sin productos.</p>
        ) : (
          <div className="space-y-2">
            {lineas.map((l) => (
              <div
                key={l.id}
                className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 border border-gray-100 dark:border-gray-700"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    {l.producto_nombre}
                  </span>
                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 rounded-full px-2 py-0.5 shrink-0">
                    x{l.cantidad}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-1 text-xs text-gray-500 dark:text-gray-400">
                  <span>${l.precio_unitario.toFixed(2)} c/u</span>
                  <span className="font-medium text-gray-800 dark:text-gray-200">
                    ${l.importe_linea.toFixed(2)}
                  </span>
                </div>
                {l.precio_lista != null &&
                  l.precio_lista !== l.precio_unitario && (
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                      Precio de lista: ${l.precio_lista.toFixed(2)}
                    </p>
                  )}
                {l.descuento_monto != null && l.descuento_monto > 0 && (
                  <p className="text-[10px] text-green-600 dark:text-green-400 mt-0.5">
                    Descuento{l.descuento_nombre ? ` ${l.descuento_nombre}` : ""}:{" "}
                    -${l.descuento_monto.toFixed(2)}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-3 flex items-center gap-2">
          <i className="fas fa-clock-rotate-left text-gray-400" />
          Historial de producción
        </h3>
        <PedidoTimeline pedidoId={pedido.id} areas={AREAS_PRODUCCION_DATA} />
      </div>
    </div>
  );
}

function Campo({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
      <p className="text-[10px] text-gray-400 dark:text-gray-500 uppercase tracking-wider font-medium">
        {label}
      </p>
      <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 mt-0.5">{value}</div>
    </div>
  );
}

function EstadoBadge({ estado }: { estado: string }) {
  const def = ESTADOS_PEDIDO.find((e) => e.value === estado);
  const color = def ? def.color.replace("-500", "-100") : "bg-gray-100";
  const textoColor = def
    ? def.color.replace("bg-", "text-").replace("-500", "-700")
    : "text-gray-700";
  const label = def?.label ?? estado;

  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${color} ${textoColor}`}>
      {label}
    </span>
  );
}

function AreaBadge({ area }: { area: string }) {
  const def = AREAS_PRODUCCION_DATA.find((a) => a.id === area);
  const color = def ? def.color.replace("-500", "-50") : "bg-gray-50";
  const textoColor = def
    ? def.color.replace("-500", "-700").replace("bg-", "text-")
    : "text-gray-700";
  const borderColor = def
    ? def.color.replace("-500", "-400").replace("bg-", "border-")
    : "border-gray-300";
  const label = def?.nombre ?? area;

  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium border ${color} ${textoColor} ${borderColor}`}>
      {label}
    </span>
  );
}
