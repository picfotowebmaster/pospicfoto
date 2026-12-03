"use client";

import type { ReembolsoPendiente } from "@/lib/utils/reportesContables";

interface ReembolsosPendientesPanelProps {
  reembolsos: ReembolsoPendiente[];
  total: number;
  cargando: boolean;
  error: string | null;
}

const formatoMoneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});

const UMBRAL_ALERTA_DIAS = 2;

export function ReembolsosPendientesPanel({
  reembolsos,
  total,
  cargando,
  error,
}: ReembolsosPendientesPanelProps) {
  const vencidos = reembolsos.filter(
    (reembolso) => reembolso.diasPendiente > UMBRAL_ALERTA_DIAS,
  ).length;

  return (
    <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-3 space-y-3 border border-amber-200 dark:border-amber-800/50">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-300 uppercase tracking-wide flex items-center gap-2">
            <i className="fas fa-rotate-left" aria-hidden="true" />
            Reembolsos pendientes
          </h3>
          <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
            Cancelaciones con dinero por devolver. Se acumulan y no dependen
            del periodo seleccionado.
          </p>
        </div>
        <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
          Total: {formatoMoneda.format(total)}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm px-3 py-2 rounded-lg"
        >
          No se pudieron cargar los reembolsos pendientes: {error}
        </div>
      )}

      {cargando ? (
        <p className="text-amber-700 dark:text-amber-400 text-sm text-center py-4">
          Cargando reembolsos...
        </p>
      ) : reembolsos.length === 0 ? (
        <p className="text-amber-700 dark:text-amber-400 text-sm text-center py-4">
          No hay reembolsos pendientes.
        </p>
      ) : (
        <>
          {vencidos > 0 && (
            <p className="text-xs font-semibold text-red-700 dark:text-red-400">
              {vencidos} con más de {UMBRAL_ALERTA_DIAS * 24} h pendientes.
            </p>
          )}
          <div className="overflow-auto border border-amber-200 dark:border-amber-800/50 rounded-lg bg-white dark:bg-gray-900">
            <table className="min-w-full text-sm">
              <caption className="sr-only">
                Reembolsos pendientes de devolver
              </caption>
              <thead className="bg-amber-100/60 dark:bg-amber-900/30">
                <tr className="text-left text-xs uppercase text-amber-800 dark:text-amber-300">
                  <th scope="col" className="px-3 py-2 font-medium">
                    Folio
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Cliente
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Cancelación
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium text-right">
                    Días
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Vendió
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Canceló
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium text-right">
                    Monto
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100 dark:divide-amber-900/40">
                {reembolsos.map((reembolso) => (
                  <tr key={reembolso.id}>
                    <td className="px-3 py-2 font-mono text-xs text-gray-600 dark:text-gray-400 whitespace-nowrap">
                      {reembolso.numeroPedido || reembolso.id.slice(0, 8)}
                    </td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                      {reembolso.clienteNombre}
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                      {reembolso.fechaCancelacion || "—"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          reembolso.diasPendiente > UMBRAL_ALERTA_DIAS
                            ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                            : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                        }`}
                      >
                        {reembolso.diasPendiente}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                      {reembolso.vendedorNombre}
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                      {reembolso.canceladoPorNombre}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                      {formatoMoneda.format(reembolso.monto)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-amber-100/60 dark:bg-amber-900/30 font-semibold">
                  <td
                    colSpan={6}
                    className="px-3 py-2 text-amber-800 dark:text-amber-300"
                  >
                    Total pendiente
                  </td>
                  <td className="px-3 py-2 text-right text-amber-900 dark:text-amber-200 whitespace-nowrap">
                    {formatoMoneda.format(total)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
