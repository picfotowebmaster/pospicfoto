import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 dark:bg-gray-950 p-4">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-lg p-8 w-full max-w-md text-center">
        <h1 className="text-4xl font-bold text-gray-900 dark:text-gray-100">
          404
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
          No se encontró la página o el enlace ya no es válido.
        </p>
        <Link
          href="/"
          className="inline-block mt-6 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
        >
          Ir al inicio
        </Link>
      </div>
    </div>
  );
}
