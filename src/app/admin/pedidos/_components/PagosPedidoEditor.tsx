"use client";

import { Button } from "@/components/ui/Button";
import { METODOS_PAGO } from "@/lib/utils/constantes";
import { redondear2, sumarPagos, TOLERANCIA_PAGO } from "@/lib/utils/pagos";
import type {
  MetodoPago,
  PagoPedidoEdicion,
  TipoPagoPedido,
} from "@/lib/supabase/types";

interface PagosPedidoEditorProps {
  pagos: PagoPedidoEdicion[];
  onChange: (pagos: PagoPedidoEdicion[]) => void;
  total: number;
  saldoCobrado: boolean;
  disabled?: boolean;
}

function formatoFecha(valor?: string | null): string {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  return fecha.toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function PagosPedidoEditor({
  pagos,
  onChange,
  total,
  saldoCobrado,
  disabled = false,
}: PagosPedidoEditorProps) {
  const anticipos = pagos.filter((pago) => pago.tipo === "anticipo");
  const saldos = pagos.filter((pago) => pago.tipo === "saldo");
  const totalAnticipo = sumarPagos(anticipos);
  const totalSaldo = sumarPagos(saldos);
  const saldoEsperado = redondear2(Math.max(0, total - totalAnticipo));
  const diferencia = redondear2(saldoEsperado - totalSaldo);
  const saldoCuadra = Math.abs(diferencia) <= TOLERANCIA_PAGO;

  function actualizar(index: number, cambios: Partial<PagoPedidoEdicion>) {
    onChange(pagos.map((pago, i) => (i === index ? { ...pago, ...cambios } : pago)));
  }

  function agregar(tipo: TipoPagoPedido) {
    const monto =
      tipo === "saldo" ? Math.max(0, redondear2(saldoEsperado - totalSaldo)) : 0;
    onChange([...pagos, { tipo, metodo_pago: "Efectivo", monto }]);
  }

  function quitar(index: number) {
    onChange(pagos.filter((_, i) => i !== index));
  }

  function renderFila(pago: PagoPedidoEdicion, index: number) {
    return (
      <div key={pago.id ?? `${pago.tipo}-${index}`} className="space-y-1">
        <div className="flex items-center gap-2">
          <select
            value={pago.metodo_pago}
            onChange={(e) =>
              actualizar(index, { metodo_pago: e.target.value as MetodoPago })
            }
            disabled={disabled}
            aria-label={`Método de pago ${pago.tipo} ${index + 1}`}
            className="flex-1 border border-gray-300 dark:border-gray-600 rounded-lg px-2 py-1.5 text-sm bg-white dark:bg-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {METODOS_PAGO.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <div className="relative w-28 shrink-0">
            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-gray-400">
              $
            </span>
            <input
              type="number"
              min={0}
              step={0.01}
              value={pago.monto || ""}
              onChange={(e) =>
                actualizar(index, { monto: Number(e.target.value) })
              }
              disabled={disabled}
              aria-label={`Monto de pago ${pago.tipo} ${index + 1}`}
              className="w-full border border-gray-300 dark:border-gray-600 rounded-lg pl-5 pr-2 py-1.5 text-sm bg-white dark:bg-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="button"
            onClick={() => quitar(index)}
            disabled={disabled}
            aria-label={`Quitar pago ${pago.tipo} ${index + 1}`}
            className="p-1.5 text-gray-400 hover:text-red-600 disabled:opacity-50 cursor-pointer"
          >
            <i className="fas fa-times" />
          </button>
        </div>
        {pago.cobrado_en && (
          <p className="text-[10px] text-gray-400 dark:text-gray-500 pl-1">
            Cobrado el {formatoFecha(pago.cobrado_en)}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
            Anticipo
          </span>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            ${totalAnticipo.toFixed(2)}
          </span>
        </div>
        {anticipos.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-gray-500">
            Sin anticipo registrado.
          </p>
        ) : (
          pagos.map((pago, index) =>
            pago.tipo === "anticipo" ? renderFila(pago, index) : null,
          )
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => agregar("anticipo")}
          disabled={disabled}
        >
          <i className="fas fa-plus mr-1" />
          Agregar anticipo
        </Button>
      </div>

      <div className="border-t border-gray-100 dark:border-gray-700 pt-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
            Saldo
          </span>
          <span
            className={`text-xs font-medium ${
              saldoCobrado
                ? saldoCuadra
                  ? "text-green-600 dark:text-green-400"
                  : "text-amber-600 dark:text-amber-400"
                : "text-gray-500 dark:text-gray-400"
            }`}
          >
            {saldoCobrado
              ? `$${totalSaldo.toFixed(2)} / $${saldoEsperado.toFixed(2)}`
              : `Pendiente $${saldoEsperado.toFixed(2)}`}
          </span>
        </div>

        {saldoCobrado ? (
          <>
            {saldos.length === 0 && saldoEsperado > 0.01 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                El saldo está marcado como cobrado pero no tiene desglose de
                pagos. Agrega el pago para corregirlo.
              </p>
            )}
            {pagos.map((pago, index) =>
              pago.tipo === "saldo" ? renderFila(pago, index) : null,
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => agregar("saldo")}
              disabled={disabled || saldoEsperado <= 0.01}
            >
              <i className="fas fa-plus mr-1" />
              Agregar saldo
            </Button>
            {!saldoCuadra && (
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                Diferencia del saldo: ${Math.abs(diferencia).toFixed(2)}
                {diferencia > 0 ? " faltante" : " excedente"}.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              El saldo se cobra en mostrador; no se registra un pago aquí.
            </p>
            {saldos.length > 0 && (
              <>
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  Hay pagos de saldo registrados sin cobro marcado. Quítalos o
                  corrige el cobro del pedido.
                </p>
                {pagos.map((pago, index) =>
                  pago.tipo === "saldo" ? renderFila(pago, index) : null,
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
