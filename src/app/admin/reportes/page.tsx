"use client";

import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/Toast";
import { PendientesTabla } from "./_components/PendientesTabla";
import { TiempoProduccion } from "./_components/TiempoProduccion";
import { KpisProduccion } from "./_components/KpisProduccion";
import { fetchKpisProduccion, type KpisProduccion as Kpis } from "@/lib/services/kpis";
import { construirResumenReporte, type PedidoReporte, type ResumenReporte } from "@/lib/utils/reportes";
import {
  obtenerPendientesEntrega,
  obtenerResumenReporteAdmin,
} from "@/lib/services/reportesAdmin";
import { fechaNegocio, hoyNegocio } from "@/lib/utils/fechas";
import { fetchAllPages } from "@/lib/utils/paginado";
import type { Pedido } from "@/lib/supabase/types";

const VentasChart = dynamic(
  () => import("./_components/VentasChart").then((m) => ({ default: m.VentasChart })),
  { ssr: false, loading: () => <div className="h-[300px] bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" /> },
);

const MetodoPagoChart = dynamic(
  () => import("./_components/MetodoPagoChart").then((m) => ({ default: m.MetodoPagoChart })),
  { ssr: false, loading: () => <div className="h-[300px] bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" /> },
);

const PERIODOS = [
  { key: "today", label: "Hoy", days: 1 },
  { key: "7d", label: "7 días", days: 7 },
  { key: "30d", label: "30 días", days: 30 },
  { key: "month", label: "Este mes", days: 0 },
  { key: "90d", label: "3 meses", days: 90 },
] as const;

const CAMPOS_REPORTE =
  "fecha_recepcion, total, anticipo, metodo_pago, saldo_cobrado, saldo_metodo_pago, saldo_cobrado_en, estado, reembolso_estado, reembolso_monto, reembolso_realizado_en, pagos_pedido(tipo, metodo_pago, monto, cobrado_en)";

const OFFSET_ZONA = "-06:00";

/**
 * Rango inclusivo en zona de negocio. `dias` es la cantidad de días que debe
 * abarcar el periodo (incluyendo hoy); 0 = "Este mes" (del día 1 a hoy).
 * Devuelve también `diasKpi` >= 1 para que los KPIs no consulten 0 días.
 */
function calcularRango(dias: number): {
  desde: string;
  hasta: string;
  diasKpi: number;
} {
  const hoy = hoyNegocio();
  const hasta = fechaNegocio(hoy);

  if (dias === 0) {
    const primero = new Date(hoy.getFullYear(), hoy.getMonth(), 1, 12);
    const desde = fechaNegocio(primero);
    const diasKpi = Math.max(
      1,
      Math.round((hoy.getTime() - primero.getTime()) / 86_400_000) + 1,
    );
    return { desde, hasta, diasKpi };
  }

  const inicio = new Date(hoy);
  inicio.setDate(hoy.getDate() - (dias - 1));
  return { desde: fechaNegocio(inicio), hasta, diasKpi: dias };
}

/**
 * Prefiere el RPC pre-agregado (migración 116) para no traer todos los pedidos
 * al navegador. Si aún no está aplicado, cae a la agregación local paginada.
 */
async function cargarResumenReporte(
  desde: string,
  hasta: string,
): Promise<ResumenReporte> {
  try {
    return await obtenerResumenReporteAdmin(desde, hasta);
  } catch (error) {
    console.warn(
      "RPC resumen_reporte_admin no disponible; usando agregación local.",
      error,
    );
    const pedidos = await fetchAllPages<PedidoReporte>((from, to) =>
      supabase
        .from("pedidos")
        .select(CAMPOS_REPORTE)
        .or(
          `and(fecha_recepcion.gte.${desde},fecha_recepcion.lte.${hasta}),and(saldo_cobrado_en.gte.${desde}T00:00:00${OFFSET_ZONA},saldo_cobrado_en.lte.${hasta}T23:59:59.999${OFFSET_ZONA}),and(reembolso_realizado_en.gte.${desde}T00:00:00${OFFSET_ZONA},reembolso_realizado_en.lte.${hasta}T23:59:59.999${OFFSET_ZONA})`,
        )
        .order("fecha_recepcion", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    return construirResumenReporte(pedidos, desde, hasta);
  }
}

interface VentaDia {
  fecha_recepcion: string;
  count: number;
  total: number;
}

interface MetodoPagoData {
  metodo_pago: string;
  count: number;
  total: number;
}

interface TiempoRow {
  ruta: string;
  horas_promedio: number;
}

export default function ReportesPage() {
  const { showError } = useToast();
  const [periodo, setPeriodo] = useState<string>("30d");
  const [cargando, setCargando] = useState(true);
  const [ventas, setVentas] = useState<VentaDia[]>([]);
  const [cobrado, setCobrado] = useState<VentaDia[]>([]);
  const [metodosPago, setMetodosPago] = useState<MetodoPagoData[]>([]);
  const [resumen, setResumen] = useState<{
    totalVendido: number;
    totalCobrado: number;
    saldoPendiente: number;
  } | null>(null);
  const [pendientes, setPendientes] = useState<Pedido[]>([]);
  const [pendientesTotal, setPendientesTotal] = useState(0);
  const [pendientesPagina, setPendientesPagina] = useState(1);
  const [tiempos, setTiempos] = useState<TiempoRow[]>([]);
  const [kpis, setKpis] = useState<Kpis | null>(null);

  const periodoActual = PERIODOS.find((p) => p.key === periodo) ?? PERIODOS[2];
  const dias = periodoActual.days;

  useEffect(() => {
    let ignore = false;

    obtenerPendientesEntrega(pendientesPagina)
      .then(({ pedidos, total }) => {
        if (ignore) return;
        setPendientes(pedidos);
        setPendientesTotal(total);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        console.error("Error cargando pendientes:", err);
        showError("Error al cargar pedidos pendientes.");
      });

    return () => {
      ignore = true;
    };
  }, [pendientesPagina, showError]);

  useEffect(() => {
    const { desde, hasta, diasKpi } = calcularRango(dias);
    let ignore = false;

    async function cargar() {
      setCargando(true);
      try {
        const [resumenPagos, tiemposRes, kpisData] =
          await Promise.all([
            cargarResumenReporte(desde, hasta),
            supabase.rpc("tiempo_produccion_promedio", { dias: diasKpi }),
            fetchKpisProduccion(diasKpi).catch(() => null),
          ]);

        if (ignore) return;

        setVentas(resumenPagos.ventasPorDia as VentaDia[]);
        setCobrado(resumenPagos.cobradoPorDia as VentaDia[]);
        setMetodosPago(resumenPagos.cobradoPorMetodo as MetodoPagoData[]);
        setResumen({
          totalVendido: resumenPagos.totalVendido,
          totalCobrado: resumenPagos.totalCobrado,
          saldoPendiente: resumenPagos.saldoPendiente,
        });

        if (tiemposRes.data) {
          setTiempos(tiemposRes.data as TiempoRow[]);
        } else if (tiemposRes.error) {
          setTiempos([]);
        }

        setKpis(kpisData);
      } catch (err) {
        if (ignore) return;
        console.error("Error cargando reportes:", err);
        showError("Error al cargar reportes.");
      } finally {
        if (!ignore) setCargando(false);
      }
    }

    cargar();
    return () => {
      ignore = true;
    };
  }, [periodo, dias, showError]);

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-gray-700 dark:text-gray-300 text-sm uppercase">Reportes</h2>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
            {PERIODOS.map((p) => (
              <button
                type="button"
                key={p.key}
                onClick={() => setPeriodo(p.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  periodo === p.key
                    ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm"
                    : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Link
            href="/reportes"
            className="px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            Corte por tienda
          </Link>
        </div>
      </div>

      {cargando ? (
        <div className="text-center text-gray-400 dark:text-gray-500 py-20">Cargando reportes...</div>
      ) : (
        <div className="space-y-6">
          {resumen && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white dark:bg-gray-900 rounded-xl shadow p-4">
                <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                  Vendido
                </p>
                <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                  ${resumen.totalVendido.toFixed(2)}
                </p>
              </div>
              <div className="bg-white dark:bg-gray-900 rounded-xl shadow p-4">
                <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                  Cobrado
                </p>
                <p className="text-2xl font-bold text-emerald-600 mt-1">
                  ${resumen.totalCobrado.toFixed(2)}
                </p>
              </div>
              <div className="bg-white dark:bg-gray-900 rounded-xl shadow p-4">
                <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                  Saldo pendiente
                </p>
                <p className="text-2xl font-bold text-amber-600 mt-1">
                  ${resumen.saldoPendiente.toFixed(2)}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {kpis && (
              <div className="xl:col-span-2">
                <KpisProduccion data={kpis} />
              </div>
            )}
            <VentasChart
              data={ventas}
              titulo="Vendido por día"
              serieNombre="Vendido"
            />
            <VentasChart
              data={cobrado}
              titulo="Cobrado por día"
              serieNombre="Cobrado"
            />
            <MetodoPagoChart
              data={metodosPago}
              titulo="Cobrado por método"
            />
            <div className="xl:col-span-2">
              <PendientesTabla
                pedidos={pendientes}
                total={pendientesTotal}
                pagina={pendientesPagina}
                onPaginaChange={setPendientesPagina}
              />
            </div>
            <div className="xl:col-span-2">
              <TiempoProduccion data={tiempos} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
