import { Suspense } from "react";
import { HistorialPedidos } from "./_components/HistorialPedidos";

export default function PedidosPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto p-4 text-center text-gray-400 dark:text-gray-500 text-sm py-8">
          Cargando pedidos...
        </div>
      }
    >
      <HistorialPedidos />
    </Suspense>
  );
}
