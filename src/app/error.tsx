"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    console.error("Error no controlado en la aplicación:", error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 dark:bg-gray-950 p-4">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-lg p-8 w-full max-w-md text-center">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
          Algo salió mal
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
          Ocurrió un error inesperado. Puedes intentar de nuevo o recargar la
          página.
        </p>
        <div className="flex justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
          >
            Intentar de nuevo
          </button>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            Ir al inicio
          </button>
        </div>
      </div>
    </div>
  );
}
