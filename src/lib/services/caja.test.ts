import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/lib/supabase/client";
import {
  abrirCaja,
  cerrarCaja,
  obtenerCobradoEfectivoCaja,
  obtenerCorteCaja,
  obtenerResumenEfectivoPeriodo,
} from "./caja";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("obtenerCobradoEfectivoCaja", () => {
  it("consulta el RPC con rango y sucursal y normaliza el total", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: "123.45",
      error: null,
    } as never);

    const total = await obtenerCobradoEfectivoCaja(
      { desde: "2026-11-01", hasta: "2026-11-30" },
      "s1",
    );

    expect(supabase.rpc).toHaveBeenCalledWith("cobrado_efectivo_caja", {
      p_desde: "2026-11-01",
      p_hasta: "2026-11-30",
      p_sucursal_id: "s1",
    });
    expect(total).toBe(123.45);
  });

  it("propaga el error del RPC", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: null,
      error: new Error("boom"),
    } as never);

    await expect(
      obtenerCobradoEfectivoCaja(
        { desde: "2026-11-01", hasta: "2026-11-30" },
        null,
      ),
    ).rejects.toThrow("boom");
  });
});

describe("obtenerCorteCaja", () => {
  it("normaliza la primera fila del RPC", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: [
        {
          sucursal_id: "s1",
          fecha: "2026-11-27",
          fondo_inicial: "500",
          efectivo_cobrado: "1000",
          efectivo_cancelados: "100",
          ingresos: "0",
          gastos: "200",
          retiros: "2000",
          reembolsos_efectivo: "50",
          reembolsos_sin_metodo: "25",
          efectivo_esperado: "-750",
          efectivo_contado: null,
          diferencia: null,
          estado: "abierta",
          abierta_por_nombre: "Adriana",
          cerrada_por_nombre: null,
          abierta_en: "2026-11-27T18:00:00.000Z",
          cerrada_en: null,
        },
      ],
      error: null,
    } as never);

    const corte = await obtenerCorteCaja("s1", "2026-11-27");

    expect(supabase.rpc).toHaveBeenCalledWith("corte_caja", {
      p_sucursal_id: "s1",
      p_fecha: "2026-11-27",
    });
    expect(corte.fondo_inicial).toBe(500);
    expect(corte.efectivo_cancelados).toBe(100);
    expect(corte.reembolsos_sin_metodo).toBe(25);
    expect(corte.efectivo_esperado).toBe(-750);
    expect(corte.efectivo_contado).toBeNull();
    expect(corte.diferencia).toBeNull();
    expect(corte.abierta_por_nombre).toBe("Adriana");
  });

  it("falla si el RPC no devuelve filas", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: [],
      error: null,
    } as never);

    await expect(obtenerCorteCaja("s1", "2026-11-27")).rejects.toThrow(
      /No se pudo calcular/,
    );
  });
});

describe("obtenerResumenEfectivoPeriodo", () => {
  it("mapea los totales por sucursal", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: [
        {
          sucursal_id: "s1",
          efectivo_cobrado: "100",
          efectivo_cancelados: "5",
          ingresos: "0",
          gastos: "30",
          retiros: "20",
          reembolsos_efectivo: "10",
          reembolsos_sin_metodo: "2",
          neto: "40",
        },
      ],
      error: null,
    } as never);

    const resumen = await obtenerResumenEfectivoPeriodo(
      { desde: "2026-11-01", hasta: "2026-11-30" },
      "s1",
    );

    expect(resumen).toEqual([
      {
        sucursal_id: "s1",
        efectivo_cobrado: 100,
        efectivo_cancelados: 5,
        ingresos: 0,
        gastos: 30,
        retiros: 20,
        reembolsos_efectivo: 10,
        reembolsos_sin_metodo: 2,
        neto: 40,
      },
    ]);
  });
});

describe("abrir y cerrar caja", () => {
  it("llama los RPC de apertura y cierre", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: null });

    await abrirCaja("s1", "2026-11-27", 500);
    expect(supabase.rpc).toHaveBeenCalledWith("abrir_caja", {
      p_sucursal_id: "s1",
      p_fecha: "2026-11-27",
      p_fondo: 500,
    });

    await cerrarCaja("s1", "2026-11-27", 1200, "Cierre del día");
    expect(supabase.rpc).toHaveBeenCalledWith("cerrar_caja", {
      p_sucursal_id: "s1",
      p_fecha: "2026-11-27",
      p_contado: 1200,
      p_notas: "Cierre del día",
    });
  });
});
