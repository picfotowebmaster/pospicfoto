"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import type { ReembolsoPendiente } from "@/lib/utils/reportesContables";

interface ReembolsosPendientesPanelProps {
  reembolsos: ReembolsoPendiente[];
  total: number;
  cargando: boolean;
  error: string | null;
  onReintentar?: () => void;
  mostrarContexto?: boolean;
  puedeVerPedido?: boolean;
}

const formatoMoneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});

const UMBRAL_ALERTA_DIAS = 2;
const LIMITE_INICIAL = 10;

function hrefPedido(reembolso: ReembolsoPendiente): string {
  if (!reembolso.numeroPedido) return "/admin/pedidos";
  return `/admin/pedidos?pedido=${encodeURIComponent(reembolso.numeroPedido)}`;
}

export function ReembolsosPendientesPanel({
  reembolsos,
  total,
  cargando,
  error,
  onReintentar,
  mostrarContexto = false,
  puedeVerPedido = false,
}: ReembolsosPendientesPanelProps) {
  const esMovil = useMediaQuery("(max-width: 767px)");
  const [mostrarTodos, setMostrarTodos] = useState(false);
  const vencidos = reembolsos.filter(
    (reembolso) => reembolso.diasPendiente > UMBRAL_ALERTA_DIAS,
  ).length;

  const hayMas = reembolsos.length > LIMITE_INICIAL;
  const visibles = mostrarTodos
    ? reembolsos
    : reembolsos.slice(0, LIMITE_INICIAL);

  if (!cargando && !error && reembolsos.length === 0) {
    return (
      <div
        role="status"
        className="bg-emerald-50 dark:bg-emerald-900/20 rounded-xl px-3 py-2.5 border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-2"
      >
        <i
          className="fas fa-circle-check text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
        <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
          Sin reembolsos pendientes
        </p>
      </div>
    );
  }

  return (
    <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-3 space-y-3 border border-amber-200 dark:border-amber-800/50">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-300 uppercase tracking-wide flex items-center gap-2">
            <i className="fas fa-rotate-left" aria-hidden="true" />
            Reembolsos pendientes
            {vencidos > 0 && (
              <span className="rounded-full bg-red-100 dark:bg-red-900/40 px-2 py-0.5 text-[10px] font-semibold normal-case text-red-700 dark:text-red-300">
                {vencidos} vencido{vencidos === 1 ? "" : "s"}
              </span>
            )}
          </h3>
          <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
            Cancelaciones con dinero por devolver. Se acumulan y no dependen
            del periodo seleccionado; respetan los filtros de sucursal y marca.
          </p>
          {!puedeVerPedido && (
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-0.5">
              El reembolso se registra desde Pedidos (admin/superadmin).
            </p>
          )}
        </div>
        <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
          Total: {cargando ? "…" : formatoMoneda.format(total)}
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm px-3 py-2 rounded-lg flex items-center justify-between gap-2 flex-wrap"
        >
          <span>No se pudieron cargar los reembolsos pendientes: {error}</span>
          {onReintentar && (
            <Button size="sm" variant="ghost" onClick={onReintentar}>
              Reintentar
            </Button>
          )}
        </div>
      ) : cargando ? (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="space-y-2 py-1"
        >
          <span className="sr-only">Cargando reembolsos...</span>
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-2/3" />
        </div>
      ) : (
        <>
          {vencidos > 0 && (
            <p className="text-xs font-semibold text-red-700 dark:text-red-400">
              {vencidos} con más de {UMBRAL_ALERTA_DIAS} días (48 h)
              pendientes.
            </p>
          )}

          {esMovil ? (
            <div className="space-y-2">
              {visibles.map((reembolso) => {
                const vencido =
                  reembolso.diasPendiente > UMBRAL_ALERTA_DIAS;
                const folio =
                  reembolso.numeroPedido || reembolso.id.slice(0, 8);
                return (
                  <article
                    key={reembolso.id}
                    className={`rounded-lg border bg-white dark:bg-gray-900 p-3 space-y-1.5 ${
                      vencido
                        ? "border-red-200 dark:border-red-800/60"
                        : "border-amber-200 dark:border-amber-800/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs text-gray-600 dark:text-gray-400">
                          {folio}
                        </p>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
                          {reembolso.clienteNombre}
                        </p>
                      </div>
                      <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                        {formatoMoneda.format(reembolso.monto)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                      <span>{reembolso.fechaCancelacion || "—"}</span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          vencido
                            ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                            : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                        }`}
                      >
                        {reembolso.diasPendiente} día
                        {reembolso.diasPendiente === 1 ? "" : "s"}
                      </span>
                      {mostrarContexto && (
                        <>
                          <span>{reembolso.sucursalNombre}</span>
                          <span>{reembolso.marcaNombre}</span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Vendió: {reembolso.vendedorNombre} · Canceló:{" "}
                      {reembolso.canceladoPorNombre}
                    </p>
                    {puedeVerPedido && (
                      <div className="flex justify-end pt-1">
                        <Link
                          href={hrefPedido(reembolso)}
                          aria-label={`Ver pedido ${folio}`}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Ver pedido
                        </Link>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="overflow-auto border border-amber-200 dark:border-amber-800/50 rounded-lg bg-white dark:bg-gray-900 max-h-96">
              <table className="min-w-full text-sm">
                <caption className="sr-only">
                  Reembolsos pendientes de devolver
                </caption>
                <thead className="bg-amber-100/60 dark:bg-amber-900/30 sticky top-0 z-10">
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
                    <th
                      scope="col"
                      className="px-3 py-2 font-medium text-right"
                    >
                      Días
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Vendió
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Canceló
                    </th>
                    {mostrarContexto && (
                      <>
                        <th scope="col" className="px-3 py-2 font-medium">
                          Sucursal
                        </th>
                        <th scope="col" className="px-3 py-2 font-medium">
                          Marca
                        </th>
                      </>
                    )}
                    <th
                      scope="col"
                      className="px-3 py-2 font-medium text-right"
                    >
                      Monto
                    </th>
                    {puedeVerPedido && (
                      <th scope="col" className="px-3 py-2 font-medium">
                        <span className="sr-only">Acciones</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-amber-100 dark:divide-amber-900/40">
                  {visibles.map((reembolso) => {
                    const folio =
                      reembolso.numeroPedido || reembolso.id.slice(0, 8);
                    return (
                      <tr key={reembolso.id}>
                        <td className="px-3 py-2 font-mono text-xs text-gray-600 dark:text-gray-400 whitespace-nowrap">
                          {folio}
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
                        {mostrarContexto && (
                          <>
                            <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                              {reembolso.sucursalNombre}
                            </td>
                            <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                              {reembolso.marcaNombre}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-2 text-right font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                          {formatoMoneda.format(reembolso.monto)}
                        </td>
                        {puedeVerPedido && (
                          <td className="px-3 py-2 text-right">
                            <Link
                              href={hrefPedido(reembolso)}
                              aria-label={`Ver pedido ${folio}`}
                              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                            >
                              Ver pedido
                            </Link>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  <tr className="bg-amber-100/60 dark:bg-amber-900/30 font-semibold">
                    <td
                      colSpan={6 + (mostrarContexto ? 2 : 0)}
                      className="px-3 py-2 text-amber-800 dark:text-amber-300"
                    >
                      Total pendiente
                    </td>
                    <td className="px-3 py-2 text-right text-amber-900 dark:text-amber-200 whitespace-nowrap">
                      {formatoMoneda.format(total)}
                    </td>
                    {puedeVerPedido && <td className="px-3 py-2" />}
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {hayMas && (
            <div className="flex justify-center">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setMostrarTodos((valor) => !valor)}
              >
                {mostrarTodos
                  ? "Mostrar menos"
                  : `Mostrar todos (${reembolsos.length})`}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
