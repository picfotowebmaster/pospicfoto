"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { useAuth } from "@/lib/hooks/useAuth";
import { fechaNegocio } from "@/lib/utils/fechas";
import { rutaInicioPorRol } from "@/lib/utils/roles";
import {
  abrirCaja,
  cerrarCaja,
  obtenerCorteCaja,
  obtenerResumenEfectivoPeriodo,
} from "@/lib/services/caja";
import {
  anularGastoCaja,
  crearGastoCaja,
  listarMovimientosCaja,
} from "@/lib/services/gastos";
import type {
  CorteCaja,
  GastoCaja,
  ResumenEfectivoSucursal,
  TipoMovimientoCaja,
} from "@/lib/supabase/types";

interface CajaClientProps {
  rol: string;
  puedeVerTodo: boolean;
  puedeAnular: boolean;
  sucursalFijaId: string | null;
  sucursalInicialId?: string | null;
  sucursales: { id: string; nombre: string }[];
  marcaFijaId: string | null;
  marcaInicialId?: string | null;
  marcas: { id: string; nombre: string }[];
}

const formatoMoneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});

const formatoFechaHora = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Mexico_City",
});

const TIPOS_MOVIMIENTO: { value: TipoMovimientoCaja; label: string }[] = [
  { value: "gasto", label: "Gasto" },
  { value: "retiro", label: "Retiro / entrega" },
  { value: "ingreso", label: "Ingreso" },
];

const ESTADO_CORTE: Record<string, { label: string; clase: string }> = {
  sin_abrir: {
    label: "Sin abrir",
    clase:
      "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300",
  },
  abierta: {
    label: "Abierta",
    clase:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  },
  cerrada: {
    label: "Cerrada",
    clase:
      "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  },
};

function mensajeError(error: unknown, fallback: string): string {
  return (
    (error instanceof Error && error.message) ||
    ((error as Record<string, unknown>)?.message as string) ||
    fallback
  );
}

export function CajaClient({
  rol,
  puedeVerTodo,
  puedeAnular,
  sucursalFijaId,
  sucursalInicialId,
  sucursales,
  marcaFijaId,
  marcaInicialId,
  marcas,
}: CajaClientProps) {
  const { signOut } = useAuth();
  const [sucursalId, setSucursalId] = useState(
    sucursalFijaId ?? sucursalInicialId ?? sucursales[0]?.id ?? "",
  );
  const [marcaId, setMarcaId] = useState(
    marcaFijaId ?? marcaInicialId ?? marcas[0]?.id ?? "",
  );
  const marcaEfectiva = marcaFijaId ?? marcaId;
  const [fecha, setFecha] = useState(fechaNegocio());
  const [corte, setCorte] = useState<CorteCaja | null>(null);
  const [movimientos, setMovimientos] = useState<GastoCaja[]>([]);
  const [resumenSucursales, setResumenSucursales] = useState<
    ResumenEfectivoSucursal[]
  >([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [trigger, setTrigger] = useState(0);
  const [movimientoAAnular, setMovimientoAAnular] =
    useState<GastoCaja | null>(null);

  const [fondo, setFondo] = useState("");
  const [contado, setContado] = useState("");
  const [notas, setNotas] = useState("");
  const [mostrarMovimiento, setMostrarMovimiento] = useState(false);
  const [movTipo, setMovTipo] = useState<TipoMovimientoCaja>("gasto");
  const [movConcepto, setMovConcepto] = useState("");
  const [movCategoria, setMovCategoria] = useState("");
  const [movMonto, setMovMonto] = useState("");

  const recargar = useCallback(() => {
    setCargando(true);
    setTrigger((valor) => valor + 1);
  }, []);

  useEffect(() => {
    if (!sucursalId || !fecha) return;
    let ignore = false;

    Promise.all([
      obtenerCorteCaja(sucursalId, fecha),
      listarMovimientosCaja(fecha, sucursalId),
      puedeVerTodo
        ? obtenerResumenEfectivoPeriodo({ desde: fecha, hasta: fecha })
        : Promise.resolve<ResumenEfectivoSucursal[]>([]),
    ])
      .then(([dataCorte, dataMovimientos, dataResumen]) => {
        if (ignore) return;
        setCorte(dataCorte);
        setMovimientos(dataMovimientos);
        setResumenSucursales(dataResumen);
        setError(null);
        setCargando(false);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        setError(mensajeError(err, "No se pudo cargar el corte de caja."));
        setCorte(null);
        setMovimientos([]);
        setResumenSucursales([]);
        setCargando(false);
      });

    return () => {
      ignore = true;
    };
  }, [sucursalId, fecha, trigger, puedeVerTodo]);

  const sucursalNombre = useMemo(
    () =>
      sucursales.find((sucursal) => sucursal.id === sucursalId)?.nombre ??
      "Sin sucursal",
    [sucursales, sucursalId],
  );
  const nombresMarcas = useMemo(
    () => new Map(marcas.map((marca) => [marca.id, marca.nombre])),
    [marcas],
  );

  function cambiarSucursal(valor: string) {
    setSucursalId(valor);
    setCargando(true);
    setError(null);
    setErrorAccion(null);
  }

  function cambiarFecha(valor: string) {
    setFecha(valor);
    setCargando(true);
    setError(null);
    setErrorAccion(null);
  }

  async function handleAbrir(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAccion(null);

    const valor = Number(fondo);
    if (!Number.isFinite(valor) || valor < 0) {
      setErrorAccion("El fondo inicial debe ser mayor o igual a cero.");
      return;
    }

    setGuardando(true);
    try {
      await abrirCaja(sucursalId, fecha, valor);
      setFondo("");
      recargar();
    } catch (err) {
      setErrorAccion(mensajeError(err, "No se pudo abrir la caja."));
    } finally {
      setGuardando(false);
    }
  }

  async function handleCerrar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAccion(null);

    const valor = Number(contado);
    if (!Number.isFinite(valor) || valor < 0) {
      setErrorAccion("El efectivo contado debe ser mayor o igual a cero.");
      return;
    }

    setGuardando(true);
    try {
      await cerrarCaja(sucursalId, fecha, valor, notas.trim() || null);
      setContado("");
      setNotas("");
      recargar();
    } catch (err) {
      setErrorAccion(mensajeError(err, "No se pudo cerrar la caja."));
    } finally {
      setGuardando(false);
    }
  }

  async function handleAgregarMovimiento(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAccion(null);

    if (movConcepto.trim() === "") {
      setErrorAccion("Escribe el concepto del movimiento.");
      return;
    }

    const monto = Number(movMonto);
    if (!Number.isFinite(monto) || monto <= 0) {
      setErrorAccion("El monto debe ser mayor a cero.");
      return;
    }

    if (!marcaEfectiva) {
      setErrorAccion("Selecciona la tienda/marca del movimiento.");
      return;
    }

    setGuardando(true);
    try {
      await crearGastoCaja({
        sucursal_id: sucursalId,
        marca_id: marcaEfectiva,
        concepto: movConcepto.trim(),
        categoria: movTipo === "gasto" ? movCategoria || null : null,
        monto,
        fecha,
        tipo: movTipo,
      });
      setMovConcepto("");
      setMovCategoria("");
      setMovMonto("");
      setMostrarMovimiento(false);
      recargar();
    } catch (err) {
      setErrorAccion(mensajeError(err, "No se pudo registrar el movimiento."));
    } finally {
      setGuardando(false);
    }
  }

  async function handleAnular(id: string) {
    setErrorAccion(null);
    setGuardando(true);
    try {
      await anularGastoCaja(id);
      setMovimientoAAnular(null);
      recargar();
    } catch (err) {
      setErrorAccion(mensajeError(err, "No se pudo anular el movimiento."));
    } finally {
      setGuardando(false);
    }
  }

  const estado = corte?.estado ?? "sin_abrir";
  const estadoInfo = ESTADO_CORTE[estado] ?? ESTADO_CORTE.sin_abrir;
  const puedeAgregarMovimiento = estado !== "cerrada";

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-950">
      <header className="bg-white dark:bg-gray-900 shadow-sm border-b border-gray-200 dark:border-gray-800 px-4 py-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Logo size={32} className="shrink-0" />
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              Corte de caja
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Fondo, movimientos, arqueo y diferencia por sucursal
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href={rutaInicioPorRol(rol)}>
            <Button variant="ghost" size="sm">
              <i className="fas fa-arrow-left mr-1.5" />
              Volver
            </Button>
          </Link>
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={signOut}>
            Salir
          </Button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 space-y-4">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow p-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="caja-fecha"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Fecha
              </label>
              <input
                id="caja-fecha"
                type="date"
                value={fecha}
                onChange={(e) => cambiarFecha(e.target.value)}
                className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {puedeVerTodo ? (
              <div>
                <label
                  htmlFor="caja-sucursal"
                  className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                >
                  Sucursal
                </label>
                <select
                  id="caja-sucursal"
                  value={sucursalId}
                  onChange={(e) => cambiarSucursal(e.target.value)}
                  className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {sucursales.map((sucursal) => (
                    <option key={sucursal.id} value={sucursal.id}>
                      {sucursal.nombre}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Sucursal: <span className="font-semibold">{sucursalNombre}</span>
              </p>
            )}

            <span
              className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${estadoInfo.clase}`}
            >
              {estadoInfo.label}
            </span>

            <Button variant="ghost" size="sm" onClick={recargar}>
              Refrescar
            </Button>
          </div>

          <p className="text-[11px] text-gray-400 dark:text-gray-500">
            El efectivo es por sucursal: no se filtra por marca ni vendedor.
            Una sesión por sucursal/día; las marcas comparten el cajón.
          </p>

          {error && (
            <div
              role="alert"
              className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm px-4 py-3 rounded-lg"
            >
              {error}
            </div>
          )}

          {errorAccion && (
            <div
              role="alert"
              className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm px-4 py-3 rounded-lg"
            >
              {errorAccion}
            </div>
          )}

          {puedeVerTodo && !cargando && resumenSucursales.length > 0 && (
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
                  Resumen por sucursal del día
                </p>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Neto = cobrado − gastos
                </p>
              </div>
              <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                      <th className="px-3 py-2 font-medium">Sucursal</th>
                      <th className="px-3 py-2 font-medium text-right">
                        Efectivo cobrado
                      </th>
                      <th className="px-3 py-2 font-medium text-right">
                        Gastos
                      </th>
                      <th className="px-3 py-2 font-medium text-right">
                        Neto
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {[...resumenSucursales]
                      .sort((a, b) => {
                        const nombreA =
                          sucursales.find((s) => s.id === a.sucursal_id)
                            ?.nombre ?? "";
                        const nombreB =
                          sucursales.find((s) => s.id === b.sucursal_id)
                            ?.nombre ?? "";
                        return nombreA.localeCompare(nombreB);
                      })
                      .map((fila) => {
                        const nombre =
                          sucursales.find((s) => s.id === fila.sucursal_id)
                            ?.nombre ?? "Sin sucursal";
                        const neto = fila.neto;
                        return (
                          <tr
                            key={fila.sucursal_id}
                            className={
                              fila.sucursal_id === sucursalId
                                ? "bg-blue-50 dark:bg-blue-900/20"
                                : undefined
                            }
                          >
                            <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                              {nombre}
                            </td>
                            <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                              {formatoMoneda.format(fila.efectivo_cobrado)}
                            </td>
                            <td className="px-3 py-2 text-right text-red-600 dark:text-red-400 whitespace-nowrap">
                              {formatoMoneda.format(fila.gastos)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${
                                neto < 0
                                  ? "text-red-600 dark:text-red-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {formatoMoneda.format(neto)}
                            </td>
                          </tr>
                        );
                      })}
                    <tr className="bg-gray-50 dark:bg-gray-800 font-semibold">
                      <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                        Totales
                      </td>
                      <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                        {formatoMoneda.format(
                          resumenSucursales.reduce(
                            (suma, fila) => suma + fila.efectivo_cobrado,
                            0,
                          ),
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-red-600 dark:text-red-400 whitespace-nowrap">
                        {formatoMoneda.format(
                          resumenSucursales.reduce(
                            (suma, fila) => suma + fila.gastos,
                            0,
                          ),
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                        {formatoMoneda.format(
                          resumenSucursales.reduce(
                            (suma, fila) => suma + fila.neto,
                            0,
                          ),
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {cargando ? (
            <p className="text-gray-400 dark:text-gray-500 text-sm text-center py-8">
              Cargando corte de caja...
            </p>
          ) : !corte ? (
            <p className="text-gray-400 dark:text-gray-500 text-sm text-center py-8">
              No se pudo cargar el corte.
            </p>
          ) : (
            <>
              {(corte.abierta_por_nombre || corte.cerrada_por_nombre) && (
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  {corte.abierta_por_nombre && (
                    <>
                      Abrió: {corte.abierta_por_nombre}
                      {corte.abierta_en
                        ? ` · ${formatoFechaHora.format(
                            new Date(corte.abierta_en),
                          )}`
                        : ""}
                    </>
                  )}
                  {corte.abierta_por_nombre && corte.cerrada_por_nombre && " · "}
                  {corte.cerrada_por_nombre && (
                    <>
                      Cerró: {corte.cerrada_por_nombre}
                      {corte.cerrada_en
                        ? ` · ${formatoFechaHora.format(
                            new Date(corte.cerrada_en),
                          )}`
                        : ""}
                    </>
                  )}
                </p>
              )}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <ResumenCard titulo="Fondo inicial" valor={corte.fondo_inicial} />
                <ResumenCard
                  titulo="Efectivo cobrado"
                  valor={corte.efectivo_cobrado}
                  detalle={`Incluye ${formatoMoneda.format(
                    corte.efectivo_cancelados,
                  )} de canceladas`}
                />
                <ResumenCard titulo="Ingresos" valor={corte.ingresos} />
                <ResumenCard titulo="Gastos" valor={corte.gastos} negativo />
                <ResumenCard
                  titulo="Neto del día"
                  valor={
                    corte.efectivo_cobrado +
                    corte.ingresos -
                    corte.gastos -
                    corte.retiros -
                    corte.reembolsos_efectivo
                  }
                  detalle="Cobrado + ingresos − gastos − retiros − reembolsos"
                />
                <ResumenCard titulo="Retiros" valor={corte.retiros} negativo />
                <ResumenCard
                  titulo="Reembolsos efectivo"
                  valor={corte.reembolsos_efectivo}
                  negativo
                />
                <ResumenCard
                  titulo="Reembolsos sin método"
                  valor={corte.reembolsos_sin_metodo}
                  detalle="No se restan"
                />
                <ResumenCard
                  titulo="Efectivo esperado"
                  valor={corte.efectivo_esperado}
                />
                <ResumenCard
                  titulo="Efectivo contado"
                  valor={corte.efectivo_contado}
                />
                <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                  <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                    Diferencia
                  </p>
                  <p
                    className={`text-xl font-bold mt-1 ${
                      corte.diferencia === null
                        ? "text-gray-400 dark:text-gray-500"
                        : corte.diferencia === 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {corte.diferencia === null
                      ? "—"
                      : formatoMoneda.format(corte.diferencia)}
                  </p>
                </div>
              </div>

              {estado === "sin_abrir" && (
                <form
                  onSubmit={handleAbrir}
                  className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3 flex flex-wrap items-end gap-3"
                >
                  <div>
                    <label
                      htmlFor="caja-fondo"
                      className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                    >
                      Fondo inicial
                    </label>
                    <input
                      id="caja-fondo"
                      type="number"
                      min={0}
                      step={0.01}
                      inputMode="decimal"
                      value={fondo}
                      onChange={(e) => setFondo(e.target.value)}
                      placeholder="0.00"
                      className="border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <Button size="sm" type="submit" disabled={guardando}>
                    {guardando ? "Abriendo..." : "Abrir caja"}
                  </Button>
                </form>
              )}

              {estado === "abierta" && (
                <form
                  onSubmit={handleCerrar}
                  className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3 space-y-3"
                >
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label
                        htmlFor="caja-contado"
                        className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                      >
                        Efectivo contado (arqueo)
                      </label>
                      <input
                        id="caja-contado"
                        type="number"
                        min={0}
                        step={0.01}
                        inputMode="decimal"
                        value={contado}
                        onChange={(e) => setContado(e.target.value)}
                        placeholder="0.00"
                        className="border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="flex-1 min-w-[200px]">
                      <label
                        htmlFor="caja-notas"
                        className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                      >
                        Notas del cierre
                      </label>
                      <input
                        id="caja-notas"
                        type="text"
                        value={notas}
                        onChange={(e) => setNotas(e.target.value)}
                        className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <Button size="sm" type="submit" disabled={guardando}>
                      {guardando ? "Cerrando..." : "Cerrar caja"}
                    </Button>
                  </div>
                </form>
              )}

              {estado === "cerrada" && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Caja cerrada. No se pueden agregar movimientos; el corte queda
                  como histórico.
                </p>
              )}
            </>
          )}
        </div>

        {corte && (
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                  Movimientos de caja
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Gastos, retiros e ingresos del día.
                </p>
              </div>
              {puedeAgregarMovimiento && (
                <Button
                  size="sm"
                  variant={mostrarMovimiento ? "ghost" : "primary"}
                  onClick={() => {
                    setMostrarMovimiento((valor) => !valor);
                    setErrorAccion(null);
                  }}
                >
                  <i
                    className={`fas ${
                      mostrarMovimiento ? "fa-xmark" : "fa-plus"
                    } mr-1`}
                  />
                  {mostrarMovimiento ? "Cancelar" : "Agregar movimiento"}
                </Button>
              )}
            </div>

            {mostrarMovimiento && puedeAgregarMovimiento && (
              <form
                onSubmit={handleAgregarMovimiento}
                className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label
                      htmlFor="mov-tipo"
                      className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                    >
                      Tipo
                    </label>
                    <select
                      id="mov-tipo"
                      value={movTipo}
                      onChange={(e) =>
                        setMovTipo(e.target.value as TipoMovimientoCaja)
                      }
                      className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {TIPOS_MOVIMIENTO.map((tipo) => (
                        <option key={tipo.value} value={tipo.value}>
                          {tipo.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="mov-concepto"
                      className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                    >
                      Concepto *
                    </label>
                    <input
                      id="mov-concepto"
                      type="text"
                      value={movConcepto}
                      onChange={(e) => setMovConcepto(e.target.value)}
                      placeholder="Ej. Compra de tinta"
                      className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="mov-categoria"
                      className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                    >
                      Categoría
                    </label>
                    <input
                      id="mov-categoria"
                      type="text"
                      value={movCategoria}
                      onChange={(e) => setMovCategoria(e.target.value)}
                      disabled={movTipo !== "gasto"}
                      className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="mov-monto"
                      className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                    >
                      Monto *
                    </label>
                    <input
                      id="mov-monto"
                      type="number"
                      min={0}
                      step={0.01}
                      inputMode="decimal"
                      value={movMonto}
                      onChange={(e) => setMovMonto(e.target.value)}
                      placeholder="0.00"
                      className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
                {!marcaFijaId && (
                  <div className="max-w-xs">
                    <label
                      htmlFor="mov-marca"
                      className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                    >
                      Tienda / Marca *
                    </label>
                    <select
                      id="mov-marca"
                      value={marcaId}
                      onChange={(e) => setMarcaId(e.target.value)}
                      className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Selecciona una tienda</option>
                      {marcas.map((marca) => (
                        <option key={marca.id} value={marca.id}>
                          {marca.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="flex justify-end">
                  <Button size="sm" type="submit" disabled={guardando}>
                    {guardando ? "Guardando..." : "Guardar movimiento"}
                  </Button>
                </div>
              </form>
            )}

            {movimientos.length === 0 ? (
              <p className="text-gray-400 dark:text-gray-500 text-sm text-center py-6">
                No hay gastos, retiros ni ingresos registrados este día.
              </p>
            ) : (
              <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                      <th scope="col" className="px-3 py-2 font-medium">
                        Tipo
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Tienda / Marca
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Concepto
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Categoría
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Registrado por
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 font-medium text-right"
                      >
                        Monto
                      </th>
                      {puedeAnular && (
                        <th scope="col" className="px-3 py-2 font-medium" />
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {movimientos.map((movimiento) => (
                      <tr
                        key={movimiento.id}
                        className={movimiento.anulado ? "opacity-60" : undefined}
                      >
                        <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                          {TIPOS_MOVIMIENTO.find(
                            (tipo) => tipo.value === movimiento.tipo,
                          )?.label ?? movimiento.tipo}
                          {movimiento.anulado && (
                            <span className="ml-2 inline-flex items-center rounded-full bg-red-100 dark:bg-red-900/30 px-2 py-0.5 text-[10px] font-semibold uppercase text-red-600 dark:text-red-400">
                              Anulado
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                          {nombresMarcas.get(movimiento.marca_id ?? "") ??
                            "Sin marca"}
                        </td>
                        <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                          <span
                            className={
                              movimiento.anulado
                                ? "line-through decoration-red-500"
                                : undefined
                            }
                          >
                            {movimiento.concepto}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                          {movimiento.categoria || "—"}
                        </td>
                        <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                          {movimiento.registrado_por_nombre || "—"}
                        </td>
                        <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                          {formatoMoneda.format(movimiento.monto)}
                        </td>
                        {puedeAnular && (
                          <td className="px-3 py-2 text-right">
                            {!movimiento.anulado && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setMovimientoAAnular(movimiento)}
                                disabled={guardando}
                              >
                                Anular
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>

      <ConfirmModal
        open={movimientoAAnular !== null}
        title="Anular movimiento"
        message={`¿Anular "${movimientoAAnular?.concepto ?? ""}"? Dejará de contar en el corte.`}
        error={errorAccion}
        confirmLabel="Anular"
        confirmDisabled={guardando}
        onConfirm={() => {
          if (movimientoAAnular) {
            void handleAnular(movimientoAAnular.id);
          }
        }}
        onCancel={() => {
          setMovimientoAAnular(null);
          setErrorAccion(null);
        }}
      />
    </div>
  );
}

function ResumenCard({
  titulo,
  valor,
  negativo = false,
  detalle,
}: {
  titulo: string;
  valor: number | null;
  negativo?: boolean;
  detalle?: string;
}) {
  return (
    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
        {titulo}
      </p>
      <p
        className={`text-xl font-bold mt-1 ${
          negativo
            ? "text-red-600 dark:text-red-400"
            : "text-gray-900 dark:text-gray-100"
        }`}
      >
        {valor === null ? "—" : formatoMoneda.format(valor)}
      </p>
      {detalle && (
        <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
          {detalle}
        </p>
      )}
    </div>
  );
}
