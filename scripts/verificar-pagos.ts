import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fetchAllPages } from "../src/lib/utils/paginado";

function cargarEnvLocal() {
  try {
    for (const linea of readFileSync(".env.local", "utf8").split("\n")) {
      const texto = linea.trim();
      if (!texto || texto.startsWith("#")) continue;
      const separador = texto.indexOf("=");
      if (separador === -1) continue;
      const clave = texto.slice(0, separador).trim();
      let valor = texto.slice(separador + 1).trim();
      if (
        (valor.startsWith('"') && valor.endsWith('"')) ||
        (valor.startsWith("'") && valor.endsWith("'"))
      ) {
        valor = valor.slice(1, -1);
      }
      if (!process.env[clave]) process.env[clave] = valor;
    }
  } catch {
    // Sin .env.local: se usan las variables del entorno.
  }
}

function arg(nombre: string): string | undefined {
  const indice = process.argv.indexOf(`--${nombre}`);
  if (indice === -1) return undefined;
  return process.argv[indice + 1];
}

function redondear2(valor: number): number {
  return Math.round((Number(valor) || 0) * 100) / 100;
}

function fechaHoy(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(new Date());
}

function haceDias(dias: number): string {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() - dias);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(fecha);
}

interface Pago {
  tipo: string;
  metodo_pago: string;
  monto: number;
  cobrado_en: string | null;
}

interface PedidoRevision {
  numero_pedido: string | null;
  anticipo: number;
  total: number;
  metodo_pago: string;
  saldo_metodo_pago: string | null;
  saldo_cobrado: boolean | null;
  saldo_cobrado_en: string | null;
  updated_at: string | null;
  pagos_pedido: Pago[] | null;
}

function principal(pagos: Pago[]): string | null {
  const totales = new Map<string, number>();
  for (const pago of pagos) {
    totales.set(
      pago.metodo_pago,
      redondear2((totales.get(pago.metodo_pago) ?? 0) + Number(pago.monto)),
    );
  }

  let metodo: string | null = null;
  let mayor = -1;
  for (const [nombre, monto] of totales.entries()) {
    if (monto > mayor) {
      mayor = monto;
      metodo = nombre;
    }
  }
  return metodo;
}

async function main() {
  cargarEnvLocal();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY (revisa .env.local).",
    );
    process.exit(1);
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const hasta = arg("hasta") ?? fechaHoy();
  const desde = arg("desde") ?? haceDias(90);

  console.log(`Verificación de pagos · ${desde} → ${hasta}`);

  let data: unknown[];
  try {
    data = await fetchAllPages((from, to) =>
      supabase
        .from("pedidos")
        .select(
          "numero_pedido, anticipo, total, metodo_pago, saldo_metodo_pago, saldo_cobrado, saldo_cobrado_en, updated_at, pagos_pedido(tipo, metodo_pago, monto, cobrado_en)",
        )
        .gte("fecha_recepcion", desde)
        .lte("fecha_recepcion", hasta)
        .order("fecha_recepcion", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to),
    );
  } catch (error) {
    console.error(
      "Error al leer pedidos:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }

  const pedidos = (data ?? []) as unknown as PedidoRevision[];
  const errores: string[] = [];
  const candidatos: string[] = [];

  for (const pedido of pedidos) {
    const folio = pedido.numero_pedido ?? "(sin folio)";
    const pagos = pedido.pagos_pedido ?? [];
    const anticipos = pagos.filter(
      (pago) => pago.tipo === "anticipo" && redondear2(Number(pago.monto)) > 0.01,
    );
    const saldos = pagos.filter(
      (pago) => pago.tipo === "saldo" && redondear2(Number(pago.monto)) > 0.01,
    );

    const anticipo = redondear2(Number(pedido.anticipo ?? 0));
    const saldo = redondear2(
      Math.max(0, Number(pedido.total ?? 0) - anticipo),
    );

    if (anticipo > 0.01 && anticipos.length === 0) {
      errores.push(`${folio}: anticipo declarado sin fila en pagos_pedido`);
    }

    if (pedido.saldo_cobrado && saldo > 0.01 && saldos.length === 0) {
      errores.push(`${folio}: saldo cobrado sin fila en pagos_pedido`);
    }

    if (!pedido.saldo_cobrado && saldos.length > 0) {
      errores.push(`${folio}: pagos de saldo registrados sin cobro marcado`);
    }

    const saldoPrincipal = principal(saldos);

    if (
      saldoPrincipal &&
      pedido.saldo_metodo_pago &&
      saldoPrincipal !== pedido.saldo_metodo_pago
    ) {
      errores.push(
        `${folio}: saldo_metodo_pago=${pedido.saldo_metodo_pago} pero las filas dicen ${saldoPrincipal}`,
      );
    }

    // Solo se revisan pedidos sin anticipo: en un split legítimo
    // (anticipo con un método y saldo con otro) el encabezado puede
    // diferir del saldo sin que sea un error.
    if (
      anticipo <= 0.01 &&
      saldoPrincipal &&
      pedido.metodo_pago &&
      saldoPrincipal !== pedido.metodo_pago
    ) {
      const minutos =
        pedido.saldo_cobrado_en && pedido.updated_at
          ? Math.round(
              (new Date(pedido.updated_at).getTime() -
                new Date(pedido.saldo_cobrado_en).getTime()) /
                60000,
            )
          : null;

      // Solo pedidos editados después del cobro; los cambios inmediatos
      // (0 min) suelen ser parte del flujo normal de liquidación.
      if (minutos !== null && minutos >= 1) {
        candidatos.push(
          `${folio}: encabezado=${pedido.metodo_pago}` +
            ` / saldo=${saldoPrincipal}` +
            ` · editado ${minutos} min después del cobro`,
        );
      }
    }
  }

  console.log(`Pedidos revisados: ${pedidos.length}`);
  console.log(`Errores estructurales: ${errores.length}`);
  for (const error of errores) console.log(`  - ${error}`);

  console.log(`Candidatos de método (revisar): ${candidatos.length}`);
  for (const candidato of candidatos) console.log(`  - ${candidato}`);

  process.exitCode = errores.length > 0 ? 1 : 0;
}

main().catch((error) => {
  console.error("Error inesperado:", error);
  process.exit(1);
});
