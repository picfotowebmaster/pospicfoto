"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  invalidarCacheReporteContable,
  obtenerPedidosReporte,
  obtenerReembolsosPendientes,
  type ReembolsoPendienteRow,
} from "@/lib/services/reportesContables";
import {
  construirReporteContable,
  diasPendientes,
  type PedidoReporteContable,
  type ReembolsoPendiente,
} from "@/lib/utils/reportesContables";
import { fechaNegocio } from "@/lib/utils/fechas";
import {
  calcularRangoPeriodo,
  type PeriodoKey,
} from "@/lib/utils/periodos";
import {
  indexarNombresVendedores,
  listarVendedores,
  obtenerNombresUsuarios,
  vendedoresParaFiltro,
  type Vendedor,
} from "@/lib/services/vendedores";
import {
  indexarSucursales,
  listarSucursales,
} from "@/lib/services/sucursales";
import {
  indexarMarcas,
  listarMarcas,
} from "@/lib/services/marcas";
import {
  anularGastoCaja,
  crearGastoCaja,
  listarGastosCaja,
  type NuevoGastoCaja,
} from "@/lib/services/gastos";
import { obtenerResumenEfectivoPeriodo } from "@/lib/services/caja";
import type {
  GastoCaja,
  Marca,
  ResumenEfectivoSucursal,
  Sucursal,
} from "@/lib/supabase/types";

interface OpcionesReportesContables {
  sucursalFijo?: string | null;
  marcaFijo?: string | null;
  restringido?: boolean;
}

export function useReportesContables(
  opciones: OpcionesReportesContables = {},
) {
  const { sucursalFijo, marcaFijo, restringido = false } = opciones;
  const sinSucursal = restringido && !sucursalFijo;
  const sinMarca = restringido && !marcaFijo;
  const sinAlcance = sinSucursal || sinMarca;
  const [periodo, setPeriodoState] = useState<PeriodoKey>("mes");
  const [desdeCustom, setDesdeCustomState] = useState("");
  const [hastaCustom, setHastaCustomState] = useState("");
  const [metodoPago, setMetodoPagoState] = useState("");
  const [vendedorId, setVendedorIdState] = useState("");
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [sucursales, setSucursales] = useState<Sucursal[]>([]);
  const [marcas, setMarcas] = useState<Marca[]>([]);
  const [sucursalSeleccionada, setSucursalSeleccionadaState] = useState("");
  const [marcaSeleccionada, setMarcaSeleccionadaState] = useState("");
  const [pedidos, setPedidos] = useState<PedidoReporteContable[]>([]);
  const [nombresExtra, setNombresExtra] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [gastos, setGastos] = useState<GastoCaja[]>([]);
  const [resumenEfectivo, setResumenEfectivo] = useState<
    ResumenEfectivoSucursal[]
  >([]);
  const [errorResumenEfectivo, setErrorResumenEfectivo] = useState<
    string | null
  >(null);
  const [cargando, setCargando] = useState(true);
  const [gastosCargando, setGastosCargando] = useState(true);
  const [resumenCargando, setResumenCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorGastos, setErrorGastos] = useState<string | null>(null);
  const [reembolsosRaw, setReembolsosRaw] = useState<ReembolsoPendienteRow[]>(
    [],
  );
  const [reembolsosCargando, setReembolsosCargando] = useState(true);
  const [errorReembolsos, setErrorReembolsos] = useState<string | null>(null);
  const [trigger, setTrigger] = useState(0);
  const [gastosTrigger, setGastosTrigger] = useState(0);
  const [reembolsosTrigger, setReembolsosTrigger] = useState(0);

  const sucursalEfectiva = restringido
    ? (sucursalFijo ?? null)
    : sucursalSeleccionada || null;
  const marcaEfectiva = restringido
    ? (marcaFijo ?? null)
    : marcaSeleccionada || null;

  useEffect(() => {
    if (sinAlcance) return;
    let ignore = false;

    listarVendedores(sucursalEfectiva ?? undefined, marcaEfectiva ?? undefined)
      .then((data) => {
        if (!ignore) setVendedores(data);
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
  }, [sucursalEfectiva, marcaEfectiva, sinAlcance]);

  useEffect(() => {
    let ignore = false;

    listarMarcas()
      .then((data) => {
        if (!ignore) setMarcas(data);
      })
      .catch(() => {});

    if (!restringido) {
      listarSucursales()
        .then((data) => {
          if (!ignore) setSucursales(data);
        })
        .catch(() => {});
    }

    return () => {
      ignore = true;
    };
  }, [restringido]);

  const rango = useMemo(
    () =>
      calcularRangoPeriodo(periodo, {
        desde: desdeCustom,
        hasta: hastaCustom,
      }),
    [periodo, desdeCustom, hastaCustom],
  );

  const rangoValido =
    periodo !== "personalizado" ||
    (desdeCustom !== "" && hastaCustom !== "" && desdeCustom <= hastaCustom);

  useEffect(() => {
    if (!rangoValido || sinAlcance) return;
    let ignore = false;

    obtenerPedidosReporte(
      { desde: rango.desde, hasta: rango.hasta },
      sucursalEfectiva ?? undefined,
      marcaEfectiva ?? undefined,
    )
      .then((data) => {
        if (ignore) return;
        setPedidos(data);
        setError(null);
        setCargando(false);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        const mensaje =
          (err instanceof Error && err.message) ||
          ((err as Record<string, unknown>)?.message as string) ||
          "Error al cargar el reporte contable.";
        setError(mensaje);
        setPedidos([]);
        setCargando(false);
      });

    return () => {
      ignore = true;
    };
  }, [
    rango.desde,
    rango.hasta,
    rangoValido,
    trigger,
    sucursalEfectiva,
    marcaEfectiva,
    sinAlcance,
  ]);

  useEffect(() => {
    const ids = new Set<string>();
    for (const pedido of pedidos) {
      for (const id of [
        pedido.cajero_id,
        pedido.saldo_cobrado_por,
        pedido.reembolso_realizado_por,
      ]) {
        if (id) ids.add(id);
      }
      for (const pago of pedido.pagos_pedido ?? []) {
        if (pago.cobrado_por) ids.add(pago.cobrado_por);
      }
    }

    let ignore = false;
    obtenerNombresUsuarios(ids.size === 0 ? [] : [...ids])
      .then((nombres) => {
        if (!ignore) setNombresExtra(nombres);
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
  }, [pedidos]);

  useEffect(() => {
    if (!rangoValido || sinAlcance) return;
    let ignore = false;

    listarGastosCaja(
      { desde: rango.desde, hasta: rango.hasta },
      sucursalEfectiva ?? undefined,
      ["gasto"],
      marcaEfectiva ?? undefined,
    )
      .then((dataGastos) => {
        if (ignore) return;
        setGastos(dataGastos);
        setErrorGastos(null);
        setGastosCargando(false);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        const mensaje =
          (err instanceof Error && err.message) ||
          ((err as Record<string, unknown>)?.message as string) ||
          "Error al cargar los gastos de caja.";
        setErrorGastos(mensaje);
        setGastos([]);
        setGastosCargando(false);
      });

    return () => {
      ignore = true;
    };
  }, [
    rango.desde,
    rango.hasta,
    rangoValido,
    sucursalEfectiva,
    marcaEfectiva,
    sinAlcance,
    gastosTrigger,
  ]);

  useEffect(() => {
    if (!rangoValido || sinAlcance) return;
    let ignore = false;

    obtenerResumenEfectivoPeriodo(
      { desde: rango.desde, hasta: rango.hasta },
      sucursalEfectiva ?? undefined,
    )
      .then((data) => {
        if (ignore) return;
        setResumenEfectivo(data);
        setErrorResumenEfectivo(null);
        setResumenCargando(false);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        const mensaje =
          (err instanceof Error && err.message) ||
          ((err as Record<string, unknown>)?.message as string) ||
          "Error al cargar el efectivo de caja.";
        setErrorResumenEfectivo(mensaje);
        setResumenEfectivo([]);
        setResumenCargando(false);
      });

    return () => {
      ignore = true;
    };
  }, [
    rango.desde,
    rango.hasta,
    rangoValido,
    sucursalEfectiva,
    sinAlcance,
    gastosTrigger,
  ]);

  useEffect(() => {
    if (sinAlcance) return;

    let ignore = false;

    obtenerReembolsosPendientes(
      sucursalEfectiva ?? undefined,
      marcaEfectiva ?? undefined,
    )
      .then((data) => {
        if (ignore) return;
        setReembolsosRaw(data);
        setErrorReembolsos(null);
        setReembolsosCargando(false);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        const mensaje =
          (err instanceof Error && err.message) ||
          ((err as Record<string, unknown>)?.message as string) ||
          "Error al cargar los reembolsos pendientes.";
        setErrorReembolsos(mensaje);
        setReembolsosRaw([]);
        setReembolsosCargando(false);
      });

    return () => {
      ignore = true;
    };
  }, [
    sucursalEfectiva,
    marcaEfectiva,
    sinAlcance,
    reembolsosTrigger,
  ]);

  const nombresVendedores = useMemo(() => {
    const base = indexarNombresVendedores(vendedores);
    if (nombresExtra.size === 0) return base;
    const combinado = new Map(nombresExtra);
    for (const [id, nombre] of base) combinado.set(id, nombre);
    return combinado;
  }, [vendedores, nombresExtra]);

  const nombresSucursales = useMemo(
    () => indexarSucursales(sucursales),
    [sucursales],
  );

  const nombresMarcas = useMemo(() => indexarMarcas(marcas), [marcas]);

  const reembolsosPendientes = useMemo<ReembolsoPendiente[]>(() => {
    const hoy = fechaNegocio();
    return reembolsosRaw.map((reembolso) => {
      const fechaCancelacion = reembolso.cancelado_en
        ? fechaNegocio(reembolso.cancelado_en)
        : fechaNegocio(reembolso.fecha_recepcion);
      return {
        id: reembolso.id,
        numeroPedido: reembolso.numero_pedido,
        clienteNombre: reembolso.cliente_nombre,
        monto: Number(reembolso.reembolso_monto ?? 0),
        fechaCancelacion,
        diasPendiente: diasPendientes(fechaCancelacion, hoy),
        sucursalNombre:
          nombresSucursales.get(reembolso.sucursal_id ?? "") ?? "Sin sucursal",
        marcaNombre: nombresMarcas.get(reembolso.marca_id ?? "") ?? "Sin marca",
        vendedorNombre:
          nombresVendedores.get(reembolso.cajero_id ?? "") ?? "Sin vendedor",
        canceladoPorNombre: reembolso.cancelado_por
          ? (nombresVendedores.get(reembolso.cancelado_por) ?? "—")
          : "—",
      };
    });
  }, [
    reembolsosRaw,
    nombresSucursales,
    nombresMarcas,
    nombresVendedores,
  ]);

  const totalReembolsosPendientes = useMemo(
    () =>
      reembolsosPendientes.reduce(
        (suma, reembolso) => suma + reembolso.monto,
        0,
      ),
    [reembolsosPendientes],
  );

  const vendedorEfectivo = restringido ? "" : vendedorId;

  const reporte = useMemo(
    () =>
      construirReporteContable(pedidos, rango, metodoPago, {
        vendedorId: vendedorEfectivo,
        nombresVendedores,
        nombresSucursales,
        nombresMarcas,
      }),
    [
      pedidos,
      rango,
      metodoPago,
      vendedorEfectivo,
      nombresVendedores,
      nombresSucursales,
      nombresMarcas,
    ],
  );

  const totalGastos = useMemo(
    () =>
      gastos
        .filter((gasto) => !gasto.anulado)
        .reduce((suma, gasto) => suma + Number(gasto.monto ?? 0), 0),
    [gastos],
  );

  const gastosPorSucursal = useMemo(() => {
    const grupos = new Map<string, number>();
    for (const gasto of gastos) {
      if (gasto.anulado) continue;
      grupos.set(
        gasto.sucursal_id,
        (grupos.get(gasto.sucursal_id) ?? 0) + Number(gasto.monto ?? 0),
      );
    }
    return grupos;
  }, [gastos]);

  const resumenEfectivoTotales = useMemo(
    () =>
      resumenEfectivo.reduce(
        (acumulado, fila) => ({
          efectivo_cobrado:
            acumulado.efectivo_cobrado + fila.efectivo_cobrado,
          efectivo_cancelados:
            acumulado.efectivo_cancelados + fila.efectivo_cancelados,
          ingresos: acumulado.ingresos + fila.ingresos,
          gastos: acumulado.gastos + fila.gastos,
          retiros: acumulado.retiros + fila.retiros,
          reembolsos_efectivo:
            acumulado.reembolsos_efectivo + fila.reembolsos_efectivo,
          reembolsos_sin_metodo:
            acumulado.reembolsos_sin_metodo + fila.reembolsos_sin_metodo,
          neto: acumulado.neto + fila.neto,
        }),
        {
          efectivo_cobrado: 0,
          efectivo_cancelados: 0,
          ingresos: 0,
          gastos: 0,
          retiros: 0,
          reembolsos_efectivo: 0,
          reembolsos_sin_metodo: 0,
          neto: 0,
        },
      ),
    [resumenEfectivo],
  );

  const crearGasto = useCallback(async (gasto: NuevoGastoCaja) => {
    await crearGastoCaja(gasto);
    setGastosCargando(true);
    setResumenCargando(true);
    setGastosTrigger((valor) => valor + 1);
  }, []);

  const anularGasto = useCallback(async (id: string) => {
    await anularGastoCaja(id);
    setGastosCargando(true);
    setResumenCargando(true);
    setGastosTrigger((valor) => valor + 1);
  }, []);

  const setPeriodo = useCallback(
    (opcion: PeriodoKey) => {
      if (opcion === periodo) return;

      setPeriodoState(opcion);
      setError(null);
      setCargando(true);
      setGastosCargando(true);
      setResumenCargando(true);

      if (
        opcion === "personalizado" &&
        (desdeCustom === "" || hastaCustom === "")
      ) {
        const inicial = calcularRangoPeriodo("mes");
        setDesdeCustomState(inicial.desde);
        setHastaCustomState(inicial.hasta);
      }
    },
    [periodo, desdeCustom, hastaCustom],
  );

  const setDesdeCustom = useCallback(
    (valor: string) => {
      setDesdeCustomState(valor);
      setError(null);
      const valido =
        valor !== "" && hastaCustom !== "" && valor <= hastaCustom;
      setCargando(valido);
      setGastosCargando(valido);
      setResumenCargando(valido);
      if (!valido) setPedidos([]);
    },
    [hastaCustom],
  );

  const setHastaCustom = useCallback(
    (valor: string) => {
      setHastaCustomState(valor);
      setError(null);
      const valido =
        valor !== "" && desdeCustom !== "" && desdeCustom <= valor;
      setCargando(valido);
      setGastosCargando(valido);
      setResumenCargando(valido);
      if (!valido) setPedidos([]);
    },
    [desdeCustom],
  );

  const setMetodoPago = useCallback((valor: string) => {
    setMetodoPagoState(valor);
  }, []);

  const setVendedorId = useCallback((valor: string) => {
    setVendedorIdState(valor);
  }, []);

  const setSucursalSeleccionada = useCallback(
    (valor: string) => {
      if (restringido) return;
      setSucursalSeleccionadaState(valor);
      setVendedorIdState("");
      setError(null);
      setCargando(rangoValido);
      setGastosCargando(rangoValido);
      setResumenCargando(rangoValido);
      setReembolsosCargando(rangoValido);
    },
    [restringido, rangoValido],
  );

  const setMarcaSeleccionada = useCallback(
    (valor: string) => {
      if (restringido) return;
      setMarcaSeleccionadaState(valor);
      setVendedorIdState("");
      setError(null);
      setCargando(rangoValido);
      setGastosCargando(rangoValido);
      setResumenCargando(rangoValido);
      setReembolsosCargando(rangoValido);
    },
    [restringido, rangoValido],
  );

  const recargar = useCallback(() => {
    if (!rangoValido || sinAlcance) return;
    invalidarCacheReporteContable();
    setCargando(true);
    setGastosCargando(true);
    setResumenCargando(true);
    setReembolsosCargando(true);
    setError(null);
    setTrigger((valor) => valor + 1);
    setGastosTrigger((valor) => valor + 1);
    setReembolsosTrigger((valor) => valor + 1);
  }, [rangoValido, sinAlcance]);

  return {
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
    vendedores: vendedoresParaFiltro(vendedores),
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
    cargando: sinAlcance ? false : cargando,
    error: sinSucursal
      ? "No tienes una sucursal asignada. Contacta al administrador."
      : sinMarca
        ? "No tienes una marca asignada. Contacta al administrador."
        : error,
    sinSucursal,
    sinMarca,
    recargar,
    gastos,
    totalGastos,
    gastosPorSucursal,
    gastosCargando: sinAlcance ? false : gastosCargando,
    errorGastos,
    crearGasto,
    anularGasto,
    resumenEfectivo: sinAlcance ? [] : resumenEfectivo,
    resumenEfectivoTotales,
    resumenCargando: sinAlcance ? false : resumenCargando,
    errorResumenEfectivo: sinAlcance ? null : errorResumenEfectivo,
    reembolsosPendientes: sinAlcance ? [] : reembolsosPendientes,
    totalReembolsosPendientes: sinAlcance ? 0 : totalReembolsosPendientes,
    reembolsosCargando: sinAlcance ? false : reembolsosCargando,
    errorReembolsos: sinAlcance ? null : errorReembolsos,
  };
}
