"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { CATEGORIAS_GASTO } from "@/lib/utils/constantes";
import { fechaNegocio } from "@/lib/utils/fechas";
import type { NuevoGastoCaja } from "@/lib/services/gastos";
import type { GastoCaja, Marca, Sucursal } from "@/lib/supabase/types";

interface RangoFechas {
  desde: string;
  hasta: string;
}

interface GastosCajaPanelProps {
  gastos: GastoCaja[];
  totalGastos: number;
  cargando: boolean;
  error: string | null;
  puedeCrear: boolean;
  puedeAnular: boolean;
  sucursalFijaId: string | null;
  sucursales: Sucursal[];
  marcaFijaId: string | null;
  marcas: Marca[];
  rango?: RangoFechas;
  onReintentar?: () => void;
  onCrear: (gasto: NuevoGastoCaja) => Promise<void>;
  onAnular: (id: string) => Promise<void>;
}

interface ErroresCampo {
  concepto?: string;
  monto?: string;
  sucursal?: string;
  marca?: string;
}

interface GrupoGastos {
  key: string;
  sucursalId: string;
  marcaId: string | null;
  filas: GastoCaja[];
}

const formatoMoneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});

function fechaPorDefecto(rango?: RangoFechas): string {
  const hoy = fechaNegocio();
  if (!rango) return hoy;
  if (hoy < rango.desde) return rango.desde;
  if (hoy > rango.hasta) return rango.hasta;
  return hoy;
}

export function GastosCajaPanel({
  gastos,
  totalGastos,
  cargando,
  error,
  puedeCrear,
  puedeAnular,
  sucursalFijaId,
  sucursales,
  marcaFijaId,
  marcas,
  rango,
  onReintentar,
  onCrear,
  onAnular,
}: GastosCajaPanelProps) {
  const esMovil = useMediaQuery("(max-width: 767px)");
  const [abierto, setAbierto] = useState(false);
  const [fecha, setFecha] = useState(() => fechaPorDefecto(rango));
  const [concepto, setConcepto] = useState("");
  const [categoria, setCategoria] = useState("");
  const [montoTexto, setMontoTexto] = useState("");
  const [sucursalId, setSucursalId] = useState(sucursalFijaId ?? "");
  const [marcaId, setMarcaId] = useState(marcaFijaId ?? "");
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [erroresCampo, setErroresCampo] = useState<ErroresCampo>({});
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);
  const [anulandoId, setAnulandoId] = useState<string | null>(null);
  const [gastoAAnular, setGastoAAnular] = useState<GastoCaja | null>(null);
  const [mostrarAnulados, setMostrarAnulados] = useState(false);
  const [errorAnular, setErrorAnular] = useState<string | null>(null);
  const conceptoRef = useRef<HTMLInputElement>(null);

  const sucursalEfectiva = sucursalFijaId ?? sucursalId;
  const marcaEfectiva = marcaFijaId ?? marcaId;
  const monto = Number(montoTexto);
  const fueraDeRango = rango
    ? fecha < rango.desde || fecha > rango.hasta
    : false;
  const hayAnulados = gastos.some((gasto) => gasto.anulado);
  const visibles = mostrarAnulados
    ? gastos
    : gastos.filter((gasto) => !gasto.anulado);
  const mostrarSucursal = !sucursalFijaId;
  const mostrarMarca = !marcaFijaId;
  const agrupar = mostrarSucursal || mostrarMarca;
  const columnasTexto =
    4 + (mostrarSucursal ? 1 : 0) + (mostrarMarca ? 1 : 0);
  const etiquetaTotal = mostrarAnulados ? "Total activo" : "Total";

  const nombresSucursales = useMemo(
    () => new Map(sucursales.map((sucursal) => [sucursal.id, sucursal.nombre])),
    [sucursales],
  );
  const nombresMarcas = useMemo(
    () => new Map(marcas.map((marca) => [marca.id, marca.nombre])),
    [marcas],
  );

  const gruposPorSucursal = useMemo(() => {
    const grupos = new Map<string, GrupoGastos>();
    for (const gasto of visibles) {
      const marcaGasto = gasto.marca_id ?? null;
      const key = `${gasto.sucursal_id}::${marcaGasto ?? "sin_marca"}`;
      const existente = grupos.get(key) ?? {
        key,
        sucursalId: gasto.sucursal_id,
        marcaId: marcaGasto,
        filas: [],
      };
      existente.filas.push(gasto);
      grupos.set(key, existente);
    }
    return grupos;
  }, [visibles]);

  function etiquetaGrupo(grupo: GrupoGastos): string {
    const sucursalNombre =
      nombresSucursales.get(grupo.sucursalId) ?? "Sin sucursal";
    const marcaNombre = nombresMarcas.get(grupo.marcaId ?? "") ?? "Sin marca";
    if (mostrarSucursal && mostrarMarca) {
      return `${sucursalNombre} · ${marcaNombre}`;
    }
    if (mostrarSucursal) return sucursalNombre;
    if (mostrarMarca) return marcaNombre;
    return "";
  }

  useEffect(() => {
    if (abierto) conceptoRef.current?.focus();
  }, [abierto]);

  function limpiarFormulario() {
    setFecha(fechaPorDefecto(rango));
    setConcepto("");
    setCategoria("");
    setMontoTexto("");
    if (!sucursalFijaId) setSucursalId("");
    if (!marcaFijaId) setMarcaId("");
    setErrorForm(null);
    setErroresCampo({});
  }

  function cerrarFormulario() {
    setAbierto(false);
    limpiarFormulario();
    document.getElementById("gastos-toggle")?.focus();
  }

  function handleToggleFormulario() {
    setMensajeExito(null);
    if (abierto) {
      cerrarFormulario();
      return;
    }
    setFecha(fechaPorDefecto(rango));
    setErrorForm(null);
    setErroresCampo({});
    setAbierto(true);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorForm(null);

    const nuevosErrores: ErroresCampo = {};
    if (concepto.trim() === "") {
      nuevosErrores.concepto = "Escribe el concepto del gasto.";
    }
    if (!Number.isFinite(monto) || monto <= 0) {
      nuevosErrores.monto = "El monto debe ser mayor a cero.";
    }
    if (!sucursalEfectiva) {
      nuevosErrores.sucursal = "Selecciona la sucursal del gasto.";
    }
    if (!marcaEfectiva) {
      nuevosErrores.marca = "Selecciona la tienda/marca del gasto.";
    }
    setErroresCampo(nuevosErrores);

    if (nuevosErrores.concepto) {
      conceptoRef.current?.focus();
      return;
    }
    if (nuevosErrores.monto) {
      document.getElementById("gasto-monto")?.focus();
      return;
    }
    if (nuevosErrores.sucursal) {
      document.getElementById("gasto-sucursal")?.focus();
      return;
    }
    if (nuevosErrores.marca) {
      document.getElementById("gasto-marca")?.focus();
      return;
    }

    setGuardando(true);
    try {
      await onCrear({
        sucursal_id: sucursalEfectiva,
        marca_id: marcaEfectiva,
        concepto: concepto.trim(),
        categoria: categoria || null,
        monto,
        fecha,
      });
      limpiarFormulario();
      setAbierto(false);
      setMensajeExito("Gasto registrado correctamente.");
      document.getElementById("gastos-toggle")?.focus();
    } catch (err) {
      setErrorForm(
        err instanceof Error ? err.message : "No se pudo registrar el gasto.",
      );
    } finally {
      setGuardando(false);
    }
  }

  async function handleAnular() {
    if (!gastoAAnular || anulandoId) return;
    setErrorAnular(null);
    setAnulandoId(gastoAAnular.id);
    try {
      await onAnular(gastoAAnular.id);
      setGastoAAnular(null);
      setMensajeExito("Gasto anulado correctamente.");
    } catch (err) {
      setErrorAnular(
        err instanceof Error ? err.message : "No se pudo anular el gasto.",
      );
    } finally {
      setAnulandoId(null);
    }
  }

  function renderTarjetaMovil(gasto: GastoCaja) {
    return (
      <article
        key={gasto.id}
        className={`rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-3 space-y-1.5 ${
          gasto.anulado ? "opacity-60" : ""
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <p
            className={`text-sm font-medium text-gray-800 dark:text-gray-200 ${
              gasto.anulado ? "line-through decoration-red-500" : ""
            }`}
          >
            {gasto.concepto}
          </p>
          <p
            className={`text-sm font-semibold whitespace-nowrap ${
              gasto.anulado
                ? "text-gray-400 dark:text-gray-500 line-through"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {formatoMoneda.format(gasto.monto)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
          <span>{gasto.fecha}</span>
          {mostrarSucursal && (
            <span>
              {nombresSucursales.get(gasto.sucursal_id) ?? "Sin sucursal"}
            </span>
          )}
          {mostrarMarca && (
            <span>
              {nombresMarcas.get(gasto.marca_id ?? "") ?? "Sin marca"}
            </span>
          )}
          {gasto.categoria && <span>{gasto.categoria}</span>}
          {gasto.registrado_por_nombre && (
            <span>{gasto.registrado_por_nombre}</span>
          )}
          {gasto.anulado && (
            <span className="inline-flex items-center rounded-full bg-red-100 dark:bg-red-900/30 px-2 py-0.5 text-[10px] font-semibold uppercase text-red-600 dark:text-red-400">
              Anulado
            </span>
          )}
        </div>
        {puedeAnular && !gasto.anulado && (
          <div className="flex justify-end pt-1">
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Anular gasto ${gasto.concepto}`}
              onClick={() => {
                setErrorAnular(null);
                setGastoAAnular(gasto);
              }}
              disabled={anulandoId === gasto.id}
            >
              Anular
            </Button>
          </div>
        )}
      </article>
    );
  }

  function renderFila(gasto: GastoCaja) {
    return (
      <tr key={gasto.id} className={gasto.anulado ? "opacity-60" : undefined}>
        <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
          {gasto.fecha}
        </td>
        {mostrarSucursal && (
          <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
            {nombresSucursales.get(gasto.sucursal_id) ?? "Sin sucursal"}
          </td>
        )}
        {mostrarMarca && (
          <td className="px-3 py-2 text-gray-600 dark:text-gray-400 whitespace-nowrap">
            {nombresMarcas.get(gasto.marca_id ?? "") ?? "Sin marca"}
          </td>
        )}
        <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
          <span
            className={
              gasto.anulado
                ? "line-through decoration-red-500"
                : undefined
            }
          >
            {gasto.concepto}
          </span>
          {gasto.anulado && (
            <span className="ml-2 inline-flex items-center rounded-full bg-red-100 dark:bg-red-900/30 px-2 py-0.5 text-[10px] font-semibold uppercase text-red-600 dark:text-red-400">
              Anulado
            </span>
          )}
        </td>
        <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
          {gasto.categoria || "—"}
        </td>
        <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
          {gasto.registrado_por_nombre || "—"}
        </td>
        <td
          className={`px-3 py-2 text-right whitespace-nowrap ${
            gasto.anulado
              ? "text-gray-400 dark:text-gray-500 line-through"
              : "text-red-600 dark:text-red-400"
          }`}
        >
          {formatoMoneda.format(gasto.monto)}
        </td>
        {puedeAnular && (
          <td className="px-3 py-2 text-right">
            {!gasto.anulado && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Anular gasto ${gasto.concepto}`}
                onClick={() => {
                  setErrorAnular(null);
                  setGastoAAnular(gasto);
                }}
                disabled={anulandoId === gasto.id}
              >
                Anular
              </Button>
            )}
          </td>
        )}
      </tr>
    );
  }

  return (
    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Gastos de caja
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Gastos pagados del efectivo de caja en el periodo.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {puedeAnular && hayAnulados && (
            <label className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
              <input
                type="checkbox"
                checked={mostrarAnulados}
                onChange={(e) => setMostrarAnulados(e.target.checked)}
              />
              Mostrar anulados
            </label>
          )}
          <p className="text-sm font-semibold text-red-600 dark:text-red-400">
            {etiquetaTotal}: {formatoMoneda.format(totalGastos)}
          </p>
          {puedeCrear && (
            <Button
              size="sm"
              variant={abierto ? "ghost" : "primary"}
              id="gastos-toggle"
              aria-expanded={abierto}
              aria-controls="gasto-form"
              onClick={handleToggleFormulario}
            >
              <i className={`fas ${abierto ? "fa-xmark" : "fa-plus"} mr-1`} />
              {abierto ? "Cancelar" : "Agregar gasto"}
            </Button>
          )}
        </div>
      </div>

      {mensajeExito && (
        <p
          role="status"
          aria-live="polite"
          className="text-xs font-medium text-emerald-700 dark:text-emerald-300"
        >
          {mensajeExito}
        </p>
      )}

      {abierto && puedeCrear && (
        <form
          id="gasto-form"
          onSubmit={handleSubmit}
          className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="gasto-fecha"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Fecha
              </label>
              <input
                id="gasto-fecha"
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                aria-describedby={
                  fueraDeRango ? "gasto-fecha-aviso" : undefined
                }
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {fueraDeRango && rango && (
                <p
                  id="gasto-fecha-aviso"
                  role="status"
                  className="text-[11px] text-amber-700 dark:text-amber-300 mt-1"
                >
                  Este gasto no aparecerá en el periodo consultado (
                  {rango.desde} a {rango.hasta}).
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="gasto-concepto"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Concepto *
              </label>
              <input
                ref={conceptoRef}
                id="gasto-concepto"
                type="text"
                value={concepto}
                onChange={(e) => setConcepto(e.target.value)}
                placeholder="Ej. Compra de tinta"
                aria-invalid={Boolean(erroresCampo.concepto)}
                aria-describedby={
                  erroresCampo.concepto ? "gasto-concepto-error" : undefined
                }
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {erroresCampo.concepto && (
                <p
                  id="gasto-concepto-error"
                  role="alert"
                  className="text-[11px] text-red-600 dark:text-red-400 mt-1"
                >
                  {erroresCampo.concepto}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="gasto-categoria"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Categoría
              </label>
              <select
                id="gasto-categoria"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Sin categoría</option>
                {CATEGORIAS_GASTO.map((opcion) => (
                  <option key={opcion} value={opcion}>
                    {opcion}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="gasto-monto"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Monto *
              </label>
              <input
                id="gasto-monto"
                type="number"
                min={0}
                step={0.01}
                inputMode="decimal"
                value={montoTexto}
                onChange={(e) => setMontoTexto(e.target.value)}
                placeholder="0.00"
                aria-invalid={Boolean(erroresCampo.monto)}
                aria-describedby={
                  erroresCampo.monto ? "gasto-monto-error" : undefined
                }
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {erroresCampo.monto && (
                <p
                  id="gasto-monto-error"
                  role="alert"
                  className="text-[11px] text-red-600 dark:text-red-400 mt-1"
                >
                  {erroresCampo.monto}
                </p>
              )}
            </div>
          </div>

          {(!sucursalFijaId || !marcaFijaId) && (
            <div className="flex flex-wrap gap-3">
              {!sucursalFijaId && (
                <div className="max-w-xs w-full sm:w-auto">
                  <label
                    htmlFor="gasto-sucursal"
                    className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                  >
                    Sucursal *
                  </label>
                  <select
                    id="gasto-sucursal"
                    value={sucursalId}
                    onChange={(e) => setSucursalId(e.target.value)}
                    aria-invalid={Boolean(erroresCampo.sucursal)}
                    aria-describedby={
                      erroresCampo.sucursal ? "gasto-sucursal-error" : undefined
                    }
                    className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Selecciona una sucursal</option>
                    {sucursales.map((sucursal) => (
                      <option key={sucursal.id} value={sucursal.id}>
                        {sucursal.nombre}
                      </option>
                    ))}
                  </select>
                  {erroresCampo.sucursal && (
                    <p
                      id="gasto-sucursal-error"
                      role="alert"
                      className="text-[11px] text-red-600 dark:text-red-400 mt-1"
                    >
                      {erroresCampo.sucursal}
                    </p>
                  )}
                </div>
              )}
              {!marcaFijaId && (
                <div className="max-w-xs w-full sm:w-auto">
                  <label
                    htmlFor="gasto-marca"
                    className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                  >
                    Tienda / Marca *
                  </label>
                  <select
                    id="gasto-marca"
                    value={marcaId}
                    onChange={(e) => setMarcaId(e.target.value)}
                    aria-invalid={Boolean(erroresCampo.marca)}
                    aria-describedby={
                      erroresCampo.marca ? "gasto-marca-error" : undefined
                    }
                    className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Selecciona una tienda</option>
                    {marcas.map((marca) => (
                      <option key={marca.id} value={marca.id}>
                        {marca.nombre}
                      </option>
                    ))}
                  </select>
                  {erroresCampo.marca && (
                    <p
                      id="gasto-marca-error"
                      role="alert"
                      className="text-[11px] text-red-600 dark:text-red-400 mt-1"
                    >
                      {erroresCampo.marca}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {errorForm && (
            <p
              role="alert"
              className="text-xs text-red-600 dark:text-red-400"
            >
              {errorForm}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={cerrarFormulario}
              disabled={guardando}
            >
              Cancelar
            </Button>
            <Button size="sm" type="submit" disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar gasto"}
            </Button>
          </div>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm px-3 py-2 rounded-lg flex items-center justify-between gap-2 flex-wrap"
        >
          <span>{error}</span>
          {onReintentar && (
            <Button size="sm" variant="ghost" onClick={onReintentar}>
              Reintentar
            </Button>
          )}
        </div>
      )}

      {cargando ? (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="space-y-2 py-2"
        >
          <span className="sr-only">Cargando gastos...</span>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : error ? null : visibles.length === 0 ? (
        <div className="text-center py-6 space-y-2">
          <i
            className="fas fa-receipt text-2xl text-gray-300 dark:text-gray-600"
            aria-hidden="true"
          />
          <p className="text-gray-400 dark:text-gray-500 text-sm">
            {gastos.length === 0
              ? "No hay gastos registrados en este periodo."
              : "No hay gastos activos en este periodo."}
          </p>
          {puedeCrear && gastos.length === 0 && (
            <Button size="sm" variant="primary" onClick={handleToggleFormulario}>
              <i className="fas fa-plus mr-1" />
              Registrar primer gasto
            </Button>
          )}
        </div>
      ) : esMovil ? (
        <div className="space-y-3">
          {agrupar
            ? [...gruposPorSucursal.values()].map((grupo) => {
                const etiqueta = etiquetaGrupo(grupo);
                const subtotal = grupo.filas
                  .filter((gasto) => !gasto.anulado)
                  .reduce(
                    (suma, gasto) => suma + Number(gasto.monto ?? 0),
                    0,
                  );
                return (
                  <div key={grupo.key} className="space-y-2">
                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                      {etiqueta}
                    </p>
                    {grupo.filas.map(renderTarjetaMovil)}
                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 text-right">
                      Subtotal {etiqueta}: {formatoMoneda.format(subtotal)}
                    </p>
                  </div>
                );
              })
            : visibles.map(renderTarjetaMovil)}
          <div className="flex items-center justify-between rounded-lg bg-gray-100 dark:bg-gray-900 px-3 py-2 text-sm font-semibold">
            <span className="text-gray-700 dark:text-gray-300">
              {etiquetaTotal}
            </span>
            <span className="text-gray-900 dark:text-gray-100">
              {formatoMoneda.format(totalGastos)}
            </span>
          </div>
        </div>
      ) : (
        <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg max-h-[28rem]">
          <table className="min-w-full text-sm">
            <caption className="sr-only">
              Gastos de caja registrados en el periodo
            </caption>
            <thead className="bg-gray-50 dark:bg-gray-800 sticky top-0 z-10">
              <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                <th scope="col" className="px-3 py-2 font-medium">
                  Fecha
                </th>
                {mostrarSucursal && (
                  <th scope="col" className="px-3 py-2 font-medium">
                    Sucursal
                  </th>
                )}
                {mostrarMarca && (
                  <th scope="col" className="px-3 py-2 font-medium">
                    Tienda / Marca
                  </th>
                )}
                <th scope="col" className="px-3 py-2 font-medium">
                  Concepto
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Categoría
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Registrado por
                </th>
                <th scope="col" className="px-3 py-2 font-medium text-right">
                  Monto
                </th>
                {puedeAnular && (
                  <th scope="col" className="px-3 py-2 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {agrupar
                ? [...gruposPorSucursal.values()].flatMap((grupo) => {
                    const etiqueta = etiquetaGrupo(grupo);
                    const subtotal = grupo.filas
                      .filter((gasto) => !gasto.anulado)
                      .reduce(
                        (suma, gasto) => suma + Number(gasto.monto ?? 0),
                        0,
                      );
                    return [
                      ...grupo.filas.map(renderFila),
                      <tr
                        key={`subtotal-${grupo.key}`}
                        className="bg-gray-50 dark:bg-gray-800/60 text-xs font-semibold"
                      >
                        <td
                          className="px-3 py-1.5 text-gray-600 dark:text-gray-300"
                          colSpan={columnasTexto}
                        >
                          Subtotal {etiqueta}
                        </td>
                        <td className="px-3 py-1.5 text-right text-gray-800 dark:text-gray-200 whitespace-nowrap">
                          {formatoMoneda.format(subtotal)}
                        </td>
                        {puedeAnular && <td className="px-3 py-1.5" />}
                      </tr>,
                    ];
                  })
                : visibles.map(renderFila)}
              <tr className="bg-gray-50 dark:bg-gray-800 font-semibold">
                <td
                  className="px-3 py-2 text-gray-700 dark:text-gray-300"
                  colSpan={columnasTexto}
                >
                  {etiquetaTotal}
                </td>
                <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                  {formatoMoneda.format(totalGastos)}
                </td>
                {puedeAnular && <td className="px-3 py-2" />}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <ConfirmModal
        open={gastoAAnular !== null}
        title="Anular gasto"
        message={`¿Anular el gasto "${gastoAAnular?.concepto ?? ""}"? Dejará de contar en el corte.`}
        error={errorAnular}
        confirmLabel="Anular"
        confirmDisabled={anulandoId !== null}
        onConfirm={() => void handleAnular()}
        onCancel={() => {
          setGastoAAnular(null);
          setErrorAnular(null);
        }}
      />
    </div>
  );
}
