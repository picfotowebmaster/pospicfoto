"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { RUTAS_PRODUCCION } from "@/lib/utils/constantes";
import type {
  LineaPedidoDraft,
  MetodoPago,
  PagoDraft,
} from "@/lib/supabase/types";
import { facturacionHabilitada } from "@/lib/config/features";
import { formatearMxn } from "@/lib/utils/dinero";

interface ModalConfirmarPedidoProps {
  open: boolean;
  clienteNombre: string;
  telefono: string;
  requiereFactura: boolean;
  rfc: string;
  razonSocial: string;
  fechaEntrega: string;
  horaEntrega: string;
  lineas: LineaPedidoDraft[];
  subtotal: number;
  anticipo: number;
  anticipoEsManual?: boolean;
  total: number;
  metodoPago: MetodoPago;
  pagosAnticipo: PagoDraft[];
  cargando: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ModalConfirmarPedido({
  open,
  clienteNombre,
  telefono,
  requiereFactura,
  rfc,
  razonSocial,
  fechaEntrega,
  horaEntrega,
  lineas,
  subtotal,
  anticipo,
  anticipoEsManual = false,
  total,
  metodoPago,
  pagosAnticipo,
  cargando,
  onConfirm,
  onCancel,
}: ModalConfirmarPedidoProps) {
  const titleId = useId();
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !cargando) onCancelRef.current();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, cargando]);

  if (!open) return null;

  const saldo = Math.max(0, total - anticipo);
  const porcentaje =
    total > 0 ? Math.round((anticipo / total) * 100) : 0;
  const etiquetaConfirmar =
    anticipo <= 0
      ? "Confirmar pedido"
      : anticipo >= total
        ? "Confirmar y cobrar total"
        : anticipoEsManual
          ? `Confirmar y cobrar ${formatearMxn(anticipo)}`
          : `Confirmar y cobrar ${porcentaje}%`;
  const fecha = fechaEntrega
    ? new Date(`${fechaEntrega}T${horaEntrega || "00:00"}`).toLocaleDateString("es-MX", {
        weekday: "long",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/40 dark:bg-black/60" onClick={onCancel} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col animate-[fadeIn_150ms_ease-out]"
      >
        <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
          <div>
            <h2 id={titleId} className="text-lg font-bold text-gray-900 dark:text-gray-100">
              Confirmar pedido
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Revisa antes de cobrar y generar el ticket
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
            aria-label="Cerrar"
          >
            <i className="fas fa-times text-lg" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
              <p className="text-[10px] text-gray-400 dark:text-gray-500 uppercase tracking-wider font-medium">
                Cliente
              </p>
              <p className="font-semibold text-gray-900 dark:text-gray-100">{clienteNombre}</p>
              {telefono && (
                <p className="text-xs text-gray-500 dark:text-gray-400">{telefono}</p>
              )}
              {facturacionHabilitada() && requiereFactura && (
                <p className="text-[10px] text-blue-600 dark:text-blue-400 mt-1">
                  Factura: {rfc} · {razonSocial}
                </p>
              )}
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
              <p className="text-[10px] text-gray-400 dark:text-gray-500 uppercase tracking-wider font-medium">
                Entrega
              </p>
              <p className="font-semibold text-gray-900 dark:text-gray-100 capitalize">{fecha}</p>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-2">
              Productos ({lineas.length})
            </h3>
            <div className="space-y-1.5">
              {lineas.map((l, i) => {
                const rutaLabel = RUTAS_PRODUCCION.find((r) => r.value === l.ruta);
                const attrs = Object.entries(l.atributos || {})
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(" · ");
                return (
                  <div
                    key={l.id || i}
                    className="flex items-start justify-between gap-3 bg-gray-50 dark:bg-gray-800 rounded-lg p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {l.cantidad}x {l.producto_nombre}
                      </p>
                      <p className="text-[10px] text-gray-400 dark:text-gray-500">
                        {rutaLabel?.label || l.ruta}
                        {attrs ? ` · ${attrs}` : ""}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-gray-800 dark:text-gray-200 shrink-0">
                      {formatearMxn(l.cantidad * l.precio_unitario)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-1.5 text-sm">
            <div className="flex justify-between text-gray-500 dark:text-gray-400">
              <span>Subtotal</span>
              <span>{formatearMxn(subtotal)}</span>
            </div>
            <div className="flex justify-between text-gray-500 dark:text-gray-400">
              <span>
                Anticipo{" "}
                {anticipo > 0
                  ? pagosAnticipo.length > 1
                    ? "(dividido)"
                    : `(${metodoPago})`
                  : "(sin cobro inicial)"}
              </span>
              <span>{formatearMxn(anticipo)}</span>
            </div>
            {pagosAnticipo.length > 1 &&
              pagosAnticipo.map((pago, index) => (
                <div
                  key={index}
                  className="flex justify-between text-[11px] text-gray-400 dark:text-gray-500 pl-3"
                >
                  <span>
                    <i className="fas fa-angle-right mr-1" />
                    {pago.metodo}
                  </span>
                  <span>{formatearMxn(pago.monto)}</span>
                </div>
              ))}
            <div className="flex justify-between font-bold text-gray-900 dark:text-gray-100 border-t border-gray-200 dark:border-gray-700 pt-1.5">
              <span>Total</span>
              <span>{formatearMxn(total)}</span>
            </div>
            <div className="flex justify-between font-semibold text-amber-700 dark:text-amber-300">
              <span>Saldo pendiente al entregar</span>
              <span>{formatearMxn(saldo)}</span>
            </div>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-gray-200 dark:border-gray-700 flex gap-2 justify-end">
          <Button variant="ghost" onClick={onCancel} disabled={cargando}>
            <i className="fas fa-arrow-left mr-1" />
            Volver a editar
          </Button>
          <Button variant="success" onClick={onConfirm} disabled={cargando}>
            {cargando ? (
              <span className="inline-flex items-center gap-1">
                <i className="fas fa-spinner animate-spin" />
                Procesando...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <i className="fas fa-check-circle" />
                {etiquetaConfirmar}
              </span>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
