import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchKpisProduccion, type KpisProduccion } from "./kpis";
import { supabase } from "@/lib/supabase/client";

describe("fetchKpisProduccion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("usa el RPC pre-agregado cuando está disponible", async () => {
    const datos: KpisProduccion = {
      tiempoPorEtapa: [{ area: "diseno", horas: 2.5, muestras: 4 }],
      total: 10,
      vencidos: 2,
      porcentajeVencidos: 20,
      reTrabajos: 1,
      accionesPorOperario: [
        { operadorId: "op-1", nombre: "Ana", acciones: 5 },
      ],
    };
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: datos,
      error: null,
    } as never);

    const resultado = await fetchKpisProduccion(30);

    expect(supabase.rpc).toHaveBeenCalledWith("kpis_produccion_admin", {
      p_dias: 30,
    });
    expect(resultado).toEqual(datos);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("normaliza días menores a 1 al llamar al RPC", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        tiempoPorEtapa: [],
        total: 0,
        vencidos: 0,
        porcentajeVencidos: 0,
        reTrabajos: 0,
        accionesPorOperario: [],
      },
      error: null,
    } as never);

    await fetchKpisProduccion(0);

    expect(supabase.rpc).toHaveBeenCalledWith("kpis_produccion_admin", {
      p_dias: 1,
    });
  });
});
