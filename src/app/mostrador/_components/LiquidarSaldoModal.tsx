"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { PagosEditor } from "./PagosEditor";
import { validarPagos } from "@/lib/utils/pagos";
import type { PagoDraft } from "@/lib/supabase/types";
import type { PedidoPendienteVenta } from "@/lib/utils/pedido";

interface LiquidarSaldoModalProps {
  numeroPedido?: string | null;
  clienteNombre: string;
  saldo: number;
  pedidosPendientes?: PedidoPendienteVenta[];
  onConfirm: (pagos: PagoDraft[]) => Promise<void>;
  onClose: () => void;
}

export function LiquidarSaldoModal({
  numeroPedido,
  clienteNombre,
  saldo,
  pedidosPendientes = [],
  onConfirm,
  onClose,
}: LiquidarSaldoModalProps) {
  const [pagos, setPagos] = useState<PagoDraft[]>([
    { metodo: "Efectivo", monto: saldo },
  ]);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState("");

  const validacion = validarPagos(pagos, saldo);

  async function handleConfirm() {
    if (!validacion.valido) return;
    setProcesando(true);
    setError("");
    try {
      await onConfirm(pagos);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Error al liquidar el saldo.",
      );
    } finally {
      setProcesando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/40 dark:bg-black/60"
        onClick={onClose}
      />
      <div className="relative bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              Liquidar saldo
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {numeroPedido ? `${numeroPedido} · ` : ""}
              {clienteNombre}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
            aria-label="Cerrar"
          >
            <i className="fas fa-times text-lg" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4 text-center">
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300 uppercase tracking-wide">
              Saldo total de la venta
            </p>
            <p className="text-3xl font-bold text-amber-700 dark:text-amber-300 mt-1">
              ${saldo.toFixed(2)}
            </p>
            {pedidosPendientes.length > 1 && (
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-2">
                Se liquidarán los {pedidosPendientes.length} tickets pendientes
                de esta venta.
              </p>
            )}
          </div>

          {pedidosPendientes.length > 1 && (
            <div className="border border-amber-200 dark:border-amber-800 rounded-xl p-3 space-y-1.5">
              <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                Tickets incluidos
              </p>
              {pedidosPendientes.map((pedido) => (
                <div
                  key={pedido.id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-mono text-gray-700 dark:text-gray-300">
                    {pedido.numeroPedido || pedido.id.slice(0, 8)}
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    ${pedido.saldo.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
              Método(s) de pago
            </label>
            <PagosEditor pagos={pagos} total={saldo} onChange={setPagos} />
          </div>

          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            Se registrará el saldo total de la venta y todos los tickets
            pendientes quedarán liquidados.
          </p>

          {error && (
            <div className="bg-red-50 text-red-600 text-xs px-3 py-2 rounded-lg">
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-gray-200 dark:border-gray-700 flex gap-2 justify-end">
          <Button variant="ghost" onClick={onClose} disabled={procesando}>
            Cancelar
          </Button>
          <Button
            variant="success"
            onClick={handleConfirm}
            disabled={procesando || !validacion.valido}
          >
            {procesando ? (
              <span className="inline-flex items-center gap-1">
                <i className="fas fa-spinner animate-spin" />
                Liquidando...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <i className="fas fa-hand-holding-dollar" />
                Liquidar ${saldo.toFixed(2)}
              </span>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
