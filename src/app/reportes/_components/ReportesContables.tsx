"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { useAuth } from "@/lib/hooks/useAuth";
import { useReportesContables } from "@/lib/hooks/useReportesContables";
import { descargarCSV } from "@/lib/utils/csv";
import { etiquetaVendedor } from "@/lib/services/vendedores";
import { registrarReembolso } from "@/lib/services/pedidos";
import { METODOS_PAGO, NOMBRE_EMPRESA } from "@/lib/utils/constantes";
import { esAdminRol } from "@/lib/utils/roles";
import {
  ETIQUETAS_PERIODO,
  type PeriodoKey,
} from "@/lib/utils/periodos";
import { ZONA_NEGOCIO } from "@/lib/utils/fechas";
import {
  filasGastosCaja,
  filasMovimientosContables,
  filasResumenContable,
} from "@/lib/utils/reportesContablesCsv";
import { GastosCajaPanel } from "./GastosCajaPanel";
import type { ResumenSucursal } from "@/lib/utils/reportesContables";
import { MovimientosPeriodoTable } from "./MovimientosPeriodoTable";
import { ReembolsosPendientesPanel } from "./ReembolsosPendientesPanel";

const VentasChart = dynamic(
  () =>
    import("@/app/admin/reportes/_components/VentasChart").then((m) => ({
      default: m.VentasChart,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="h-[300px] bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" />
    ),
  },
);

const MetodoPagoChart = dynamic(
  () =>
    import("@/app/admin/reportes/_components/MetodoPagoChart").then((m) => ({
      default: m.MetodoPagoChart,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="h-[300px] bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" />
    ),
  },
);

interface ReportesContablesProps {
  rol: string;
  puedeVerTodo: boolean;
  sucursalId: string | null;
  sucursalNombre: string | null;
  marcaId?: string | null;
  marcaNombre?: string | null;
}

const PERIODOS: PeriodoKey[] = ["hoy", "semana", "mes", "anio", "personalizado"];

const formatoMoneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});

function rutaInicio(rol: string): string {
  if (rol === "admin" || rol === "superadmin") return "/admin";
  if (rol === "contador") return "/contabilidad";
  if (rol !== "mostrador") return "/produccion/kanban";
  return "/mostrador";
}

function slug(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function ReportesContables({
  rol,
  puedeVerTodo,
  sucursalId,
  sucursalNombre,
  marcaId = null,
  marcaNombre = null,
}: ReportesContablesProps) {
  const { signOut, profile, session } = useAuth();
  const {
    periodo,
    setPeriodo,
    desdeCustom,
    setDesdeCustom,
    hastaCustom,
    setHastaCustom,
    metodoPago,
    setMetodoPago,
    vendedorId,
    setVendedorId,
    vendedores,
    sucursales,
    sucursalSeleccionada,
    setSucursalSeleccionada,
    sucursalEfectiva,
    marcas,
    marcaSeleccionada,
    setMarcaSeleccionada,
    marcaEfectiva,
    rango,
    rangoValido,
    reporte,
    cargando,
    error,
    recargar,
    gastos,
    totalGastos,
    gastosPorSucursal,
    gastosCargando,
    errorGastos,
    crearGasto,
    anularGasto,
    resumenEfectivo,
    resumenEfectivoTotales,
    resumenCargando,
    errorResumenEfectivo,
    reembolsosPendientes,
    totalReembolsosPendientes,
    reembolsosCargando,
    errorReembolsos,
  } = useReportesContables({
    sucursalFijo: puedeVerTodo ? undefined : sucursalId,
    marcaFijo: puedeVerTodo ? undefined : marcaId,
    restringido: !puedeVerTodo,
  });

  const sucursalEtiqueta = useMemo(() => {
    if (!puedeVerTodo) return sucursalNombre ?? "Sin sucursal";
    if (!sucursalEfectiva) return "Todas las sucursales";
    return (
      sucursales.find((sucursal) => sucursal.id === sucursalEfectiva)?.nombre ??
      "Sucursal seleccionada"
    );
  }, [puedeVerTodo, sucursalNombre, sucursalEfectiva, sucursales]);

  const marcaEtiqueta = useMemo(() => {
    if (!puedeVerTodo) {
      return (
        marcaNombre ??
        marcas.find((marca) => marca.id === marcaId)?.nombre ??
        "Sin marca"
      );
    }
    if (!marcaEfectiva) return "Todas las marcas";
    return (
      marcas.find((marca) => marca.id === marcaEfectiva)?.nombre ??
      "Marca seleccionada"
    );
  }, [puedeVerTodo, marcaNombre, marcaId, marcaEfectiva, marcas]);

  const puedeCrearGasto =
    rol === "mostrador" || rol === "admin" || rol === "superadmin";
  const puedeAnularGasto = rol === "admin" || rol === "superadmin";

  const gastosActivos = useMemo(
    () => gastos.filter((gasto) => !gasto.anulado),
    [gastos],
  );

  const metodoAplicaEfectivo =
    metodoPago === "" || metodoPago === "Efectivo";
  const filtrosEfectivoActivos =
    Boolean(marcaEfectiva) || Boolean(vendedorId);
  const mostrarEfectivoEnCaja =
    metodoAplicaEfectivo && !filtrosEfectivoActivos;

  const hayErrorEfectivo =
    Boolean(errorGastos) || Boolean(errorResumenEfectivo);
  const bloqueaExportacion =
    hayErrorEfectivo || gastosCargando || resumenCargando;
  const sinDatosCorte =
    reporte.porDia.length === 0 && gastosActivos.length === 0;

  const textoGastos = gastosCargando
    ? "…"
    : errorGastos
      ? "—"
      : formatoMoneda.format(totalGastos);

  const textoEfectivoNeto =
    resumenCargando || gastosCargando
      ? "…"
      : errorResumenEfectivo
        ? "—"
        : formatoMoneda.format(resumenEfectivoTotales.neto);

  const textoNetoCobradoGastos = gastosCargando
    ? "…"
    : errorGastos
      ? "—"
      : formatoMoneda.format(reporte.totalCobrado - totalGastos);

  const efectivoNetoNegativo = resumenEfectivoTotales.neto < 0;

  const nombresSucursalesPorId = useMemo(
    () => new Map(sucursales.map((sucursal) => [sucursal.id, sucursal.nombre])),
    [sucursales],
  );
  const nombresMarcasPorId = useMemo(
    () => new Map(marcas.map((marca) => [marca.id, marca.nombre])),
    [marcas],
  );

  const desgloseEfectivo = useMemo(
    () =>
      [
        ["Efectivo cobrado", resumenEfectivoTotales.efectivo_cobrado],
        ["Ingresos", resumenEfectivoTotales.ingresos],
        ["Gastos", -resumenEfectivoTotales.gastos],
        ["Retiros", -resumenEfectivoTotales.retiros],
        ["Reembolsos efectivo", -resumenEfectivoTotales.reembolsos_efectivo],
      ] as [string, number][],
    [resumenEfectivoTotales],
  );

  const efectivoVigente =
    Math.round(
      (resumenEfectivoTotales.efectivo_cobrado -
        resumenEfectivoTotales.efectivo_cancelados) *
        100,
    ) / 100;

  const resumenPorSucursal = useMemo(() => {
    const mapa = new Map<string, ResumenSucursal & { gastos: number }>();

    for (const sucursal of reporte.porSucursal) {
      const clave = sucursal.sucursalId ?? "sin_sucursal";
      mapa.set(clave, {
        ...sucursal,
        gastos: gastosPorSucursal.get(sucursal.sucursalId ?? "") ?? 0,
      });
    }

    for (const [sucursalId, gastos] of gastosPorSucursal) {
      if (mapa.has(sucursalId)) continue;
      mapa.set(sucursalId, {
        sucursalId,
        sucursalNombre: nombresSucursalesPorId.get(sucursalId) ?? "Sin sucursal",
        pedidos: 0,
        vendido: 0,
        cobrado: 0,
        saldoPendiente: 0,
        gastos,
      });
    }

    return [...mapa.values()].sort((a, b) =>
      a.sucursalNombre.localeCompare(b.sucursalNombre),
    );
  }, [reporte.porSucursal, gastosPorSucursal, nombresSucursalesPorId]);

  const reembolsosSinMetodo = resumenEfectivoTotales.reembolsos_sin_metodo;

  const datosVentas = useMemo(
    () =>
      reporte.porDia.map((dia) => ({
        fecha_recepcion: dia.fecha,
        count: dia.pedidos,
        total: dia.vendido,
      })),
    [reporte.porDia],
  );

  const datosCobrado = useMemo(
    () =>
      reporte.porDia.map((dia) => ({
        fecha_recepcion: dia.fecha,
        count: 0,
        total: dia.cobrado,
      })),
    [reporte.porDia],
  );

  const meta = {
    desde: rango.desde,
    hasta: rango.hasta,
    metodoPago,
    sucursal: sucursalEtiqueta,
    marca: marcaEtiqueta ?? undefined,
    generadoEn: new Intl.DateTimeFormat("es-MX", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: ZONA_NEGOCIO,
    }).format(new Date()),
    generadoPor: profile?.nombre || session?.user.email || "Sistema",
    vendedor:
      vendedorId === "sin_vendedor"
        ? "Sin vendedor"
        : (() => {
            const vendedor = vendedores.find(
              (item) => item.id === vendedorId,
            );
            return vendedor ? etiquetaVendedor(vendedor) : "Todos";
          })(),
  };

  const sufijoSucursal = slug(sucursalEtiqueta) || "todas";
  const sufijoMarca = slug(marcaEtiqueta ?? "") || "todas";
  const sufijoMetodo = metodoPago ? `-${slug(metodoPago)}` : "";

  function exportarResumen() {
    if (bloqueaExportacion || sinDatosCorte) return;
    descargarCSV(
      `corte-${sufijoSucursal}-${sufijoMarca}${sufijoMetodo}-${rango.desde}-${rango.hasta}.csv`,
      filasResumenContable(
        reporte,
        meta,
        gastosActivos,
        resumenEfectivo,
        mostrarEfectivoEnCaja,
        nombresSucursalesPorId,
        nombresMarcasPorId,
      ),
    );
  }

  function exportarGastos() {
    if (bloqueaExportacion || gastos.length === 0) return;
    descargarCSV(
      `corte-gastos-${sufijoSucursal}-${sufijoMarca}-${rango.desde}-${rango.hasta}.csv`,
      filasGastosCaja(
        gastos,
        meta,
        nombresSucursalesPorId,
        nombresMarcasPorId,
      ),
    );
  }

  function exportarMovimientos() {
    descargarCSV(
      `corte-movimientos-${sufijoSucursal}-${sufijoMarca}${sufijoMetodo}-${rango.desde}-${rango.hasta}.csv`,
      filasMovimientosContables(reporte.movimientos, meta),
    );
  }

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-950">
      <header className="bg-white dark:bg-gray-900 shadow-sm border-b border-gray-200 dark:border-gray-800 px-4 py-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Logo size={32} className="shrink-0" />
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              {NOMBRE_EMPRESA} - Reportes contables
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Descarga de ventas, cobros y movimientos
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href={rutaInicio(rol)}>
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
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="font-semibold text-gray-700 dark:text-gray-300 text-sm uppercase">
                Reportes contables
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {puedeVerTodo
                  ? "Ventas, cobros y saldos del periodo seleccionado."
                  : "Ventas, cobros y saldos de tu sucursal."}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={recargar}>
              Refrescar
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
              {PERIODOS.map((opcion) => (
                <button
                  key={opcion}
                  type="button"
                  onClick={() => setPeriodo(opcion)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    periodo === opcion
                      ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm"
                      : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                  }`}
                >
                  {ETIQUETAS_PERIODO[opcion]}
                </button>
              ))}
            </div>

            {puedeVerTodo && (
              <div>
                <label
                  htmlFor="reporte-sucursal"
                  className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                >
                  Sucursal
                </label>
                <select
                  id="reporte-sucursal"
                  value={sucursalSeleccionada}
                  onChange={(e) => setSucursalSeleccionada(e.target.value)}
                  className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Todas las sucursales</option>
                  {sucursales.map((sucursal) => (
                    <option key={sucursal.id} value={sucursal.id}>
                      {sucursal.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {puedeVerTodo && (
              <div>
                <label
                  htmlFor="reporte-marca"
                  className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                >
                  Marca
                </label>
                <select
                  id="reporte-marca"
                  value={marcaSeleccionada}
                  onChange={(e) => setMarcaSeleccionada(e.target.value)}
                  className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Todas las marcas</option>
                  {marcas.map((marca) => (
                    <option key={marca.id} value={marca.id}>
                      {marca.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="reporte-metodo-pago"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Método de pago
              </label>
              <select
                id="reporte-metodo-pago"
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value)}
                className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Todos</option>
                {METODOS_PAGO.map((metodo) => (
                  <option key={metodo.value} value={metodo.value}>
                    {metodo.label}
                  </option>
                ))}
              </select>
            </div>

              {puedeVerTodo && (
                <div>
                  <label
                    htmlFor="reporte-vendedor"
                    className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                  >
                    Vendedor
                  </label>
                  <select
                    id="reporte-vendedor"
                    value={vendedorId}
                    onChange={(e) => setVendedorId(e.target.value)}
                    className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Todos</option>
                    {vendedores.map((vendedor) => (
                      <option key={vendedor.id} value={vendedor.id}>
                        {etiquetaVendedor(vendedor)}
                      </option>
                    ))}
                    <option value="sin_vendedor">Sin vendedor</option>
                  </select>
                </div>
              )}
          </div>

          {periodo === "personalizado" && (
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label
                  htmlFor="reporte-desde"
                  className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                >
                  Desde
                </label>
                <input
                  id="reporte-desde"
                  type="date"
                  value={desdeCustom}
                  onChange={(e) => setDesdeCustom(e.target.value)}
                  className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label
                  htmlFor="reporte-hasta"
                  className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
                >
                  Hasta
                </label>
                <input
                  id="reporte-hasta"
                  type="date"
                  value={hastaCustom}
                  onChange={(e) => setHastaCustom(e.target.value)}
                  className="border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              {!rangoValido && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  Elige un rango de fechas válido.
                </p>
              )}
            </div>
          )}

          <p className="text-xs text-gray-500 dark:text-gray-400">
            Periodo: {rango.desde} a {rango.hasta} · Sucursal: {sucursalEtiqueta}
            {marcaEtiqueta ? ` · Marca: ${marcaEtiqueta}` : ""}
            {metodoPago ? ` · Método: ${metodoPago}` : ""}
            {vendedorId && meta.vendedor !== "Todos"
              ? ` · Vendedor: ${meta.vendedor}`
              : ""}
          </p>

          {error && (
            <div className="bg-red-50 text-red-600 text-sm px-4 py-3 rounded-lg">
              {error}
            </div>
          )}

          {hayErrorEfectivo && (
            <div
              role="alert"
              className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm px-4 py-3 rounded-lg flex items-center justify-between gap-3"
            >
              <span>
                No se pudieron cargar los gastos o el efectivo de caja:{" "}
                {errorGastos || errorResumenEfectivo}. No exportes el corte
                hasta recargar.
              </span>
              <Button size="sm" variant="ghost" onClick={recargar}>
                Reintentar
              </Button>
            </div>
          )}

          {!rangoValido ? (
            <div className="text-gray-400 dark:text-gray-500 text-sm text-center py-8">
              Selecciona un rango de fechas válido para generar el reporte.
            </div>
          ) : cargando ? (
            <div className="text-gray-400 dark:text-gray-500 text-sm text-center py-8">
              Cargando reporte...
            </div>
          ) : (
            <>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
                    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Vendido
                      </p>
                      <p className="text-xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                        {formatoMoneda.format(reporte.totalVendido)}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Cobrado
                      </p>
                      <p className="text-xl font-bold text-emerald-600 mt-1">
                        {formatoMoneda.format(reporte.totalCobrado)}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Saldo pendiente
                      </p>
                      <p className="text-xl font-bold text-amber-600 mt-1">
                        {formatoMoneda.format(reporte.saldoPendiente)}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Pedidos
                      </p>
                      <p className="text-xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                        {reporte.totalPedidos}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Ticket promedio
                      </p>
                      <p className="text-xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                        {formatoMoneda.format(reporte.ticketPromedio)}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Gastos
                      </p>
                      <p className="text-xl font-bold text-red-600 dark:text-red-400 mt-1">
                        {textoGastos}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Neto (cobrado − gastos)
                      </p>
                      <p
                        className={`text-xl font-bold mt-1 ${
                          reporte.totalCobrado - totalGastos < 0
                            ? "text-red-600 dark:text-red-400"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {textoNetoCobradoGastos}
                      </p>
                    </div>
                    {mostrarEfectivoEnCaja && (
                      <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-3">
                        <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 uppercase">
                          Efectivo neto
                        </p>
                        <p
                          className={`text-xl font-bold mt-1 ${
                            efectivoNetoNegativo
                              ? "text-red-600 dark:text-red-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {textoEfectivoNeto}
                        </p>
                      </div>
                    )}
                  </div>

                  <ReembolsosPendientesPanel
                    reembolsos={reembolsosPendientes}
                    total={totalReembolsosPendientes}
                    cargando={reembolsosCargando}
                    error={errorReembolsos}
                    onReintentar={recargar}
                    mostrarContexto={
                      puedeVerTodo && (!sucursalEfectiva || !marcaEfectiva)
                    }
                    puedeVerPedido={esAdminRol(rol)}
                    puedeRegistrarReembolso={esAdminRol(rol)}
                    onRegistrarReembolso={async (reembolso, metodo) => {
                      await registrarReembolso(reembolso.id, null, metodo);
                      recargar();
                    }}
                  />

                  {metodoAplicaEfectivo && filtrosEfectivoActivos && (
                    <div className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-3 text-xs text-gray-600 dark:text-gray-400">
                      El efectivo es por sucursal y no se filtra por marca ni
                      vendedor.{" "}
                      {puedeVerTodo
                        ? "Quita esos filtros o consulta"
                        : "Consulta"}{" "}
                      <Link
                        href="/caja"
                        className="text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Corte de caja
                      </Link>
                      .
                    </div>
                  )}

                  {mostrarEfectivoEnCaja && (
                    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
                          Desglose de efectivo (por sucursal)
                        </p>
                        <Link
                          href="/caja"
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Ver corte de caja
                        </Link>
                      </div>
                      <p className="text-xs text-gray-600 dark:text-gray-400">
                        {desgloseEfectivo
                          .map(
                            ([etiqueta, monto]) =>
                              `${etiqueta} ${formatoMoneda.format(monto)}`,
                          )
                          .join(" · ")}
                        {" = "}
                        <span className="font-semibold text-gray-800 dark:text-gray-200">
                          Efectivo neto{" "}
                          {formatoMoneda.format(resumenEfectivoTotales.neto)}
                        </span>
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Incluye{" "}
                        {formatoMoneda.format(
                          resumenEfectivoTotales.efectivo_cancelados,
                        )}{" "}
                        de ventas canceladas (efectivo vigente{" "}
                        {formatoMoneda.format(efectivoVigente)}).
                      </p>
                      {reembolsosSinMetodo > 0 && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">
                          Reembolsos sin método:{" "}
                          {formatoMoneda.format(reembolsosSinMetodo)} (no
                          restados).
                        </p>
                      )}
                      <p className="text-[11px] text-gray-400 dark:text-gray-500">
                        Flujo neto del periodo. No incluye fondo inicial ni
                        arqueo, y no se filtra por marca ni vendedor.
                      </p>
                      {resumenEfectivo.length > 1 && (
                        <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                          <table className="min-w-full text-xs">
                            <thead className="bg-gray-50 dark:bg-gray-800">
                              <tr className="text-left uppercase text-gray-500 dark:text-gray-400">
                                <th scope="col" className="px-3 py-2 font-medium">
                                  Sucursal
                                </th>
                                <th
                                  scope="col"
                                  className="px-3 py-2 font-medium text-right"
                                >
                                  Cobrado
                                </th>
                                <th
                                  scope="col"
                                  className="px-3 py-2 font-medium text-right"
                                >
                                  Canceladas
                                </th>
                                <th
                                  scope="col"
                                  className="px-3 py-2 font-medium text-right"
                                >
                                  Gastos
                                </th>
                                <th
                                  scope="col"
                                  className="px-3 py-2 font-medium text-right"
                                >
                                  Retiros
                                </th>
                                <th
                                  scope="col"
                                  className="px-3 py-2 font-medium text-right"
                                >
                                  Sin método
                                </th>
                                <th
                                  scope="col"
                                  className="px-3 py-2 font-medium text-right"
                                >
                                  Neto
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                              {resumenEfectivo.map((fila) => (
                                <tr key={fila.sucursal_id}>
                                  <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                                    {nombresSucursalesPorId.get(
                                      fila.sucursal_id,
                                    ) ?? "Sin sucursal"}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                                    {formatoMoneda.format(
                                      fila.efectivo_cobrado,
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-500 dark:text-gray-400 whitespace-nowrap">
                                    {formatoMoneda.format(
                                      fila.efectivo_cancelados,
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                                    {formatoMoneda.format(fila.gastos)}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                                    {formatoMoneda.format(fila.retiros)}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-500 dark:text-gray-400 whitespace-nowrap">
                                    {formatoMoneda.format(
                                      fila.reembolsos_sin_metodo,
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                    {formatoMoneda.format(fila.neto)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {resumenPorSucursal.length > 0 && !gastosCargando && (
                    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-3 space-y-2">
                      <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
                        Resumen por sucursal (cobrado − gastos)
                      </p>
                      <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                        <table className="min-w-full text-sm">
                          <thead className="bg-gray-50 dark:bg-gray-800">
                            <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                              <th className="px-3 py-2 font-medium">Sucursal</th>
                              <th className="px-3 py-2 font-medium text-right">
                                Pedidos
                              </th>
                              <th className="px-3 py-2 font-medium text-right">
                                Vendido
                              </th>
                              <th className="px-3 py-2 font-medium text-right">
                                Cobrado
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
                            {resumenPorSucursal.map((sucursal) => {
                              const gastosSucursal = sucursal.gastos;
                              const neto = sucursal.cobrado - gastosSucursal;
                              return (
                                <tr key={sucursal.sucursalId ?? "sin_sucursal"}>
                                  <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                                    {sucursal.sucursalNombre}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400">
                                    {sucursal.pedidos}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                                    {formatoMoneda.format(sucursal.vendido)}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                                    {formatoMoneda.format(sucursal.cobrado)}
                                  </td>
                                  <td className="px-3 py-2 text-right text-red-600 dark:text-red-400 whitespace-nowrap">
                                    {formatoMoneda.format(gastosSucursal)}
                                  </td>
                                  <td
                                    className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${
                                      neto < 0
                                        ? "text-red-600 dark:text-red-400"
                                        : "text-gray-900 dark:text-gray-100"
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
                              <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300">
                                {resumenPorSucursal.reduce(
                                  (suma, sucursal) => suma + sucursal.pedidos,
                                  0,
                                )}
                              </td>
                              <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                {formatoMoneda.format(
                                  resumenPorSucursal.reduce(
                                    (suma, sucursal) =>
                                      suma + sucursal.vendido,
                                    0,
                                  ),
                                )}
                              </td>
                              <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                {formatoMoneda.format(
                                  resumenPorSucursal.reduce(
                                    (suma, sucursal) =>
                                      suma + sucursal.cobrado,
                                    0,
                                  ),
                                )}
                              </td>
                              <td className="px-3 py-2 text-right text-red-600 dark:text-red-400 whitespace-nowrap">
                                {formatoMoneda.format(totalGastos)}
                              </td>
                              <td
                                className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${
                                  resumenPorSucursal.reduce(
                                    (suma, sucursal) =>
                                      suma + sucursal.cobrado,
                                    0,
                                  ) -
                                    totalGastos <
                                  0
                                    ? "text-red-600 dark:text-red-400"
                                    : "text-gray-900 dark:text-gray-100"
                                }`}
                              >
                                {formatoMoneda.format(
                                  resumenPorSucursal.reduce(
                                    (suma, sucursal) =>
                                      suma + sucursal.cobrado,
                                    0,
                                  ) - totalGastos,
                                )}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {reporte.totalReembolsado > 0 && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Cobrado bruto:{" "}
                      {formatoMoneda.format(
                        reporte.totalCobrado + reporte.totalReembolsado,
                      )}{" "}
                      · Reembolsos:{" "}
                      {formatoMoneda.format(reporte.totalReembolsado)} · Cobrado
                      neto: {formatoMoneda.format(reporte.totalCobrado)}
                    </p>
                  )}

                  <GastosCajaPanel
                    gastos={gastos}
                    totalGastos={totalGastos}
                    cargando={gastosCargando}
                    error={errorGastos}
                    puedeCrear={puedeCrearGasto}
                    puedeAnular={puedeAnularGasto}
                    sucursalFijaId={sucursalEfectiva}
                    sucursales={sucursales}
                    marcaFijaId={marcaEfectiva}
                    marcas={marcas}
                    rango={rango}
                    onReintentar={recargar}
                    onCrear={crearGasto}
                    onAnular={anularGasto}
                  />

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    <VentasChart
                      data={datosVentas}
                      titulo="Vendido por día"
                      serieNombre="Vendido"
                    />
                    <VentasChart
                      data={datosCobrado}
                      titulo="Cobrado por día"
                      serieNombre="Cobrado"
                    />
                    <div className="xl:col-span-2">
                      <MetodoPagoChart
                        data={reporte.cobradoPorMetodo}
                        titulo="Cobrado por método"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                        Cobrado por método
                      </h3>
                      {reporte.cobradoPorMetodo.length === 0 ? (
                        <div className="text-gray-400 dark:text-gray-500 text-sm text-center py-6">
                          No hay cobros por método en este periodo.
                        </div>
                      ) : (
                        <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                          <table className="min-w-full text-sm">
                            <thead className="bg-gray-50 dark:bg-gray-800">
                              <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                                <th className="px-3 py-2 font-medium">Método</th>
                                <th className="px-3 py-2 font-medium text-right">
                                  Movimientos
                                </th>
                                <th className="px-3 py-2 font-medium text-right">
                                  Cobrado
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                              {reporte.cobradoPorMetodo.map((metodo) => (
                                <tr key={metodo.metodo_pago}>
                                  <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                                    {metodo.metodo_pago}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400">
                                    {metodo.count}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                    {formatoMoneda.format(metodo.total)}
                                  </td>
                                </tr>
                              ))}
                              <tr className="bg-gray-50 dark:bg-gray-800 font-semibold">
                                <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                                  Totales
                                </td>
                                <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300">
                                  {reporte.cobradoPorMetodo.reduce(
                                    (suma, metodo) => suma + metodo.count,
                                    0,
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                  {formatoMoneda.format(
                                    reporte.cobradoPorMetodo.reduce(
                                      (suma, metodo) => suma + metodo.total,
                                      0,
                                    ),
                                  )}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                        Cobrado por cobrador
                      </h3>
                      {reporte.porCobrador.length === 0 ? (
                        <div className="text-gray-400 dark:text-gray-500 text-sm text-center py-6">
                          No hay cobros registrados en este periodo.
                        </div>
                      ) : (
                        <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                          <table className="min-w-full text-sm">
                            <thead className="bg-gray-50 dark:bg-gray-800">
                              <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                                <th className="px-3 py-2 font-medium">Cobrador</th>
                                <th className="px-3 py-2 font-medium text-right">
                                  Movimientos
                                </th>
                                <th className="px-3 py-2 font-medium text-right">
                                  Cobrado
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                              {reporte.porCobrador.map((cobrador) => (
                                <tr key={cobrador.cobradorId ?? "sin_cobrador"}>
                                  <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                                    {cobrador.cobradorNombre}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400">
                                    {cobrador.movimientos}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                    {formatoMoneda.format(cobrador.cobrado)}
                                  </td>
                                </tr>
                              ))}
                              <tr className="bg-gray-50 dark:bg-gray-800 font-semibold">
                                <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                                  Totales
                                </td>
                                <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-300">
                                  {reporte.porCobrador.reduce(
                                    (suma, cobrador) =>
                                      suma + cobrador.movimientos,
                                    0,
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                  {formatoMoneda.format(
                                    reporte.porCobrador.reduce(
                                      (suma, cobrador) =>
                                        suma + cobrador.cobrado,
                                      0,
                                    ),
                                  )}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                      Ventas por vendedor
                    </h3>
                    {reporte.porVendedor.length === 0 ? (
                      <div className="text-gray-400 dark:text-gray-500 text-sm text-center py-8">
                        No hay ventas en este periodo.
                      </div>
                    ) : (
                      <div className="overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                        <table className="min-w-full text-sm">
                          <thead className="bg-gray-50 dark:bg-gray-800">
                            <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                              <th className="px-3 py-2 font-medium">Vendedor</th>
                              <th className="px-3 py-2 font-medium text-right">
                                Pedidos
                              </th>
                              <th className="px-3 py-2 font-medium text-right">
                                Vendido
                              </th>
                              <th className="px-3 py-2 font-medium text-right">
                                Cobrado
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                            {reporte.porVendedor.map((vendedor) => (
                              <tr key={vendedor.vendedorId ?? "sin_vendedor"}>
                                <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                                  {vendedor.vendedorNombre}
                                </td>
                                <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400">
                                  {vendedor.pedidos}
                                </td>
                                <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100 whitespace-nowrap">
                                  {formatoMoneda.format(vendedor.vendido)}
                                </td>
                                <td className="px-3 py-2 text-right text-emerald-600 whitespace-nowrap">
                                  {formatoMoneda.format(vendedor.cobrado)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                      Movimientos del periodo
                    </h3>
                    <MovimientosPeriodoTable
                      key={`${rango.desde}|${rango.hasta}|${metodoPago}|${vendedorId}|${sucursalEfectiva ?? ""}|${marcaEfectiva ?? ""}`}
                      movimientos={reporte.movimientos}
                    />
                  </div>
                </div>


              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 dark:border-gray-700 pt-4">
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {`${reporte.movimientos.length} movimiento${
                    reporte.movimientos.length === 1 ? "" : "s"
                  } · ${reporte.totalPedidos} pedido${
                    reporte.totalPedidos === 1 ? "" : "s"
                  }${
                    reporte.totalReembolsado > 0
                      ? ` · Reembolsos: ${formatoMoneda.format(
                          reporte.totalReembolsado,
                        )}`
                      : ""
                  }`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={exportarResumen}
                    disabled={bloqueaExportacion || sinDatosCorte}
                  >
                    <i className="fas fa-file-csv mr-1" />
                    Descargar corte CSV
                  </Button>
                  <Button
                    size="sm"
                    onClick={exportarMovimientos}
                    disabled={reporte.movimientos.length === 0}
                  >
                    <i className="fas fa-file-csv mr-1" />
                    Descargar movimientos CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={exportarGastos}
                    disabled={bloqueaExportacion || gastos.length === 0}
                  >
                    <i className="fas fa-file-csv mr-1" />
                    Descargar gastos CSV
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
