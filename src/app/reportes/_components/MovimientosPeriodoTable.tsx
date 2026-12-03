"use client";

import { useMemo, useState } from "react";
import { Paginador } from "@/app/admin/pedidos/_components/Paginador";
import type { MovimientoContable } from "@/lib/utils/reportesContables";

interface MovimientosPeriodoTableProps {
  movimientos: MovimientoContable[];
  porPaginaInicial?: number;
}

const formatoMoneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});

export function MovimientosPeriodoTable({
  movimientos,
  porPaginaInicial = 20,
}: MovimientosPeriodoTableProps) {
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(porPaginaInicial);

  const total = movimientos.length;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const paginaActual = Math.min(pagina, totalPaginas);

  const visibles = useMemo(() => {
    const inicio = (paginaActual - 1) * porPagina;
    return movimientos.slice(inicio, inicio + porPagina);
  }, [movimientos, paginaActual, porPagina]);

  if (total === 0) {
    return (
      <div className="text-gray-400 dark:text-gray-500 text-sm text-center py-8">
        No hay movimientos en este periodo.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-800 sticky top-0 z-10">
            <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
              <th scope="col" className="px-3 py-2 font-medium">
                Pedido
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Sucursal
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Marca
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Fecha cobro
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Cliente
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Vendedor
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Tipo
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Método
              </th>
              <th scope="col" className="px-3 py-2 font-medium text-right">
                Importe
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Cobrado por
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Factura
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {visibles.map((movimiento, indice) => (
              <tr
                key={`${movimiento.pedidoId}-${movimiento.tipo}-${
                  (paginaActual - 1) * porPagina + indice
                }`}
              >
                <td className="px-3 py-2 font-mono text-xs text-gray-700 dark:text-gray-300 whitespace-nowrap">
                  {movimiento.numeroPedido ?? "—"}
                </td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                  {movimiento.sucursalNombre}
                </td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                  {movimiento.marcaNombre}
                </td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                  {movimiento.fechaCobro}
                </td>
                <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                  {movimiento.clienteNombre}
                </td>
                <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                  {movimiento.vendedorNombre}
                </td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                  {movimiento.tipo}
                </td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                  {movimiento.metodoPago}
                </td>
                <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                  {formatoMoneda.format(movimiento.importe)}
                </td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                  {movimiento.cobradoPorNombre}
                </td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                  {movimiento.facturaEstado || "Sin factura"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Paginador
        pagina={paginaActual}
        hasMore={paginaActual < totalPaginas}
        total={total}
        porPagina={porPagina}
        onChange={setPagina}
        onPorPaginaChange={(n) => {
          setPorPagina(n);
          setPagina(1);
        }}
        etiqueta="movimiento"
      />
    </div>
  );
}
