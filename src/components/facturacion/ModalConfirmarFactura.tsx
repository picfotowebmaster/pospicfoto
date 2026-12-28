"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { validarDatosFiscales } from "@/lib/utils/fiscal";
import {
  REGIMENES_FISCALES,
  USOS_CFDI,
} from "@/lib/utils/fiscalCatalogos";
import type { Pedido } from "@/lib/supabase/types";

interface ModalConfirmarFacturaProps {
  pedido: Pedido;
  onClose: () => void;
  onConfirm: () => void;
  emitiendo?: boolean;
}

export function ModalConfirmarFactura({
  pedido,
  onClose,
  onConfirm,
  emitiendo = false,
}: ModalConfirmarFacturaProps) {
  const errores = validarDatosFiscales(pedido);
  const regimen =
    REGIMENES_FISCALES.find(
      (r) => r.value === pedido.cliente_regimen_fiscal,
    )?.label ?? pedido.cliente_regimen_fiscal ?? "—";
  const uso =
    USOS_CFDI.find((u) => u.value === pedido.cliente_uso_cfdi)?.label ??
    pedido.cliente_uso_cfdi ??
    "—";

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !emitiendo) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [emitiendo, onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-confirmar-factura-titulo"
    >
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-gray-900 shadow-2xl border border-gray-200 dark:border-gray-700">
        <div className="border-b border-gray-200 dark:border-gray-700 px-5 py-4">
          <h2
            id="modal-confirmar-factura-titulo"
            className="text-lg font-bold text-gray-900 dark:text-gray-100"
          >
            Confirmar datos para facturar
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Pedido {pedido.numero_pedido || pedido.id} ·{" "}
            {pedido.cliente_nombre}
          </p>
        </div>

        <div className="p-5 space-y-3 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs">
            <dt className="text-gray-500 dark:text-gray-400">RFC</dt>
            <dd className="font-medium text-gray-900 dark:text-gray-100">
              {pedido.cliente_rfc}
            </dd>
            <dt className="text-gray-500 dark:text-gray-400">Razón social</dt>
            <dd className="font-medium text-gray-900 dark:text-gray-100">
              {pedido.cliente_razon_social}
            </dd>
            <dt className="text-gray-500 dark:text-gray-400">Régimen fiscal</dt>
            <dd className="text-gray-800 dark:text-gray-200">{regimen}</dd>
            <dt className="text-gray-500 dark:text-gray-400">Uso de CFDI</dt>
            <dd className="text-gray-800 dark:text-gray-200">{uso}</dd>
            <dt className="text-gray-500 dark:text-gray-400">CP fiscal</dt>
            <dd className="text-gray-800 dark:text-gray-200">
              {pedido.cliente_cp_fiscal}
            </dd>
            <dt className="text-gray-500 dark:text-gray-400">Correo</dt>
            <dd className="text-gray-800 dark:text-gray-200 break-all">
              {pedido.cliente_email}
            </dd>
            <dt className="text-gray-500 dark:text-gray-400">Total</dt>
            <dd className="font-semibold text-gray-900 dark:text-gray-100">
              ${Number(pedido.total).toFixed(2)}
            </dd>
          </dl>

          {errores.length > 0 && (
            <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              <p className="font-semibold">Faltan datos fiscales:</p>
              <ul className="list-disc pl-4 mt-1 space-y-0.5">
                {errores.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-[11px] text-gray-500 dark:text-gray-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2 text-amber-800 dark:text-amber-200">
            Verifica que los datos coincidan con la constancia fiscal del
            cliente. Una vez timbrada, la factura solo puede corregirse
            cancelándola y emitiendo una nueva.
          </p>
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-200 dark:border-gray-700 px-5 py-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={emitiendo}
          >
            Cancelar
          </Button>
          <Button
            variant="success"
            size="sm"
            onClick={onConfirm}
            disabled={emitiendo || errores.length > 0}
          >
            <i className="fas fa-file-invoice mr-1" />
            {emitiendo ? "Emitiendo..." : "Emitir factura"}
          </Button>
        </div>
      </div>
    </div>
  );
}
