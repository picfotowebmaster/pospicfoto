"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import type { LineaPedidoDraft } from "@/lib/supabase/types";
import { RUTAS_PRODUCCION } from "@/lib/utils/constantes";
import { formatearMxn } from "@/lib/utils/dinero";

interface TablaLineasProps {
  lineas: LineaPedidoDraft[];
  onEditar: (linea: LineaPedidoDraft) => void;
  onEliminar: (id: string) => void;
}

export const TablaLineas = React.memo(function TablaLineas({
  lineas,
  onEditar,
  onEliminar,
}: TablaLineasProps) {
  if (lineas.length === 0) {
    return (
      <div className="text-center text-gray-400 dark:text-gray-500 text-sm py-8">
        No hay productos agregados. Agrega una línea para comenzar.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 text-left text-xs text-gray-500 uppercase">
            <th className="pb-2 pr-2">#</th>
            <th className="pb-2 pr-2">Producto</th>
            <th className="pb-2 pr-2">Ruta</th>
            <th className="pb-2 pr-2">Detalles</th>
            <th className="pb-2 pr-2 text-center">Cant</th>
            <th className="pb-2 pr-2 text-right">P.U.</th>
            <th className="pb-2 text-right">Importe</th>
            <th className="pb-2"></th>
          </tr>
        </thead>
        <tbody>
          {lineas.map((linea, idx) => {
            const routeLabel = RUTAS_PRODUCCION.find((r) => r.value === linea.ruta);
            return (
              <tr key={linea.id} className="border-b border-gray-100 hover:bg-gray-50">
                <td className="py-2 pr-2 text-gray-400">{idx + 1}</td>
                <td className="py-2 pr-2 font-medium">{linea.producto_nombre}</td>
                <td className="py-2 pr-2">
                  <span className="inline-block bg-blue-50 text-blue-700 text-xs font-medium px-1.5 py-0.5 rounded">
                    {routeLabel?.label || linea.ruta}
                  </span>
                </td>
                <td className="py-2 pr-2">
                  {Object.entries(linea.atributos).map(([k, v]) => (
                    <span
                      key={k}
                      className="inline-block bg-gray-100 text-gray-600 text-xs px-1.5 py-0.5 rounded mr-1 mb-1"
                    >
                      {k}: {v}
                    </span>
                  ))}
                </td>
                <td className="py-2 pr-2 text-center">{linea.cantidad}</td>
                <td className="py-2 pr-2 text-right">{formatearMxn(linea.precio_unitario)}</td>
                <td className="py-2 text-right font-semibold">
                  {formatearMxn(linea.cantidad * linea.precio_unitario)}
                </td>
                <td className="py-2 text-right">
                  <div className="flex gap-1 justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Editar ${linea.producto_nombre}`}
                      onClick={() => onEditar(linea)}
                    >
                      <i className="fas fa-edit" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onEliminar(linea.id)}
                    >
                      <i className="fas fa-trash" />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});
