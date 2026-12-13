import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fechaNegocio } from "../src/lib/utils/fechas";
import { fetchAllPages } from "../src/lib/utils/paginado";

const OFFSET = "-06:00";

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

function round2(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function money(valor: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(valor);
}

function diasEntre(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  const inicio = new Date(`${desde}T12:00:00${OFFSET}`);
  const fin = new Date(`${hasta}T12:00:00${OFFSET}`);
  for (
    let actual = inicio;
    actual <= fin;
    actual = new Date(actual.getTime() + 86_400_000)
  ) {
    dias.push(fechaNegocio(actual));
  }
  return dias;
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

  const hoy = fechaNegocio();
  const desde = arg("desde") ?? hoy;
  const hasta = arg("hasta") ?? desde;
  const filtroSucursal = arg("sucursal");

  const { data: sucursales, error: errorSucursales } = await supabase
    .from("sucursales")
    .select("id, nombre")
    .order("nombre");

  if (errorSucursales) {
    console.error("No se pudieron leer las sucursales:", errorSucursales.message);
    process.exit(1);
  }

  const seleccionadas = filtroSucursal
    ? (sucursales ?? []).filter(
        (sucursal) =>
          sucursal.id === filtroSucursal ||
          sucursal.nombre.toLowerCase() === filtroSucursal.toLowerCase(),
      )
    : (sucursales ?? []);

  if (seleccionadas.length === 0) {
    console.error("No se encontró la sucursal indicada.");
    process.exit(1);
  }

  console.log(`Verificación de caja · ${desde} → ${hasta}`);
  console.log("Solo lectura. Requiere migraciones 092–095 aplicadas.\n");

  let totalCobrado = 0;
  let totalEsperado = 0;

  for (const dia of diasEntre(desde, hasta)) {
    for (const sucursal of seleccionadas) {
      type PagoCaja = {
        monto: number;
        pedidos:
          | { sucursal_id?: string }
          | { sucursal_id?: string }[]
          | null;
      };
      let pagos: PagoCaja[];
      try {
        pagos = await fetchAllPages((from, to) =>
          supabase
            .from("pagos_pedido")
            .select("monto, pedidos(sucursal_id)")
            .eq("metodo_pago", "Efectivo")
            .gte("cobrado_en", `${dia}T00:00:00${OFFSET}`)
            .lte("cobrado_en", `${dia}T23:59:59.999${OFFSET}`)
            .order("id", { ascending: true })
            .range(from, to),
        );
      } catch (error) {
        console.error(
          "Error al leer pagos:",
          error instanceof Error ? error.message : error,
        );
        process.exit(1);
      }

      const cobrado = round2(
        (pagos ?? [])
          .filter((pago) => {
            const relacion = pago.pedidos as
              | { sucursal_id?: string }
              | { sucursal_id?: string }[]
              | null;
            const pedido = Array.isArray(relacion) ? relacion[0] : relacion;
            return pedido?.sucursal_id === sucursal.id;
          })
          .reduce((suma, pago) => suma + Number(pago.monto ?? 0), 0),
      );

      const { data: movimientos, error: errorMovimientos } = await supabase
        .from("gastos_caja")
        .select("tipo, monto, anulado")
        .eq("sucursal_id", sucursal.id)
        .eq("fecha", dia);

      if (errorMovimientos) {
        console.error(
          "Error al leer gastos_caja (¿falta la migración 092?):",
          errorMovimientos.message,
        );
        process.exit(1);
      }

      const activos = (movimientos ?? []).filter(
        (movimiento) => !movimiento.anulado,
      );
      const gastos = round2(
        activos
          .filter((movimiento) => movimiento.tipo === "gasto")
          .reduce((suma, movimiento) => suma + Number(movimiento.monto ?? 0), 0),
      );
      const retiros = round2(
        activos
          .filter((movimiento) => movimiento.tipo === "retiro")
          .reduce((suma, movimiento) => suma + Number(movimiento.monto ?? 0), 0),
      );
      const ingresos = round2(
        activos
          .filter((movimiento) => movimiento.tipo === "ingreso")
          .reduce((suma, movimiento) => suma + Number(movimiento.monto ?? 0), 0),
      );

      const { data: reembolsos, error: errorReembolsos } = await supabase
        .from("pedidos")
        .select("reembolso_monto")
        .eq("sucursal_id", sucursal.id)
        .eq("reembolso_estado", "realizado")
        .eq("reembolso_metodo", "Efectivo")
        .gte("reembolso_realizado_en", `${dia}T00:00:00${OFFSET}`)
        .lte("reembolso_realizado_en", `${dia}T23:59:59.999${OFFSET}`);

      if (errorReembolsos) {
        console.error(
          "Error al leer reembolsos (¿falta la migración 094?):",
          errorReembolsos.message,
        );
        process.exit(1);
      }

      const reembolsosEfectivo = round2(
        (reembolsos ?? []).reduce(
          (suma, pedido) => suma + Number(pedido.reembolso_monto ?? 0),
          0,
        ),
      );

      const { data: sesion, error: errorSesion } = await supabase
        .from("caja_sesiones")
        .select("fondo_inicial, efectivo_contado, estado")
        .eq("sucursal_id", sucursal.id)
        .eq("fecha", dia)
        .maybeSingle();

      if (errorSesion) {
        console.error(
          "Error al leer caja_sesiones (¿falta la migración 093?):",
          errorSesion.message,
        );
        process.exit(1);
      }

      const fondo = round2(Number(sesion?.fondo_inicial ?? 0));
      const esperado = round2(
        fondo + cobrado + ingresos - gastos - retiros - reembolsosEfectivo,
      );
      const contado =
        sesion?.efectivo_contado === null ||
        sesion?.efectivo_contado === undefined
          ? null
          : round2(Number(sesion.efectivo_contado));
      const diferencia =
        contado === null ? null : round2(contado - esperado);

      totalCobrado = round2(totalCobrado + cobrado);
      totalEsperado = round2(totalEsperado + esperado);

      console.log(
        [
          dia,
          sucursal.nombre,
          `cobrado ${money(cobrado)}`,
          `gastos ${money(gastos)}`,
          `retiros ${money(retiros)}`,
          `ingresos ${money(ingresos)}`,
          `reembolsos ${money(reembolsosEfectivo)}`,
          `fondo ${money(fondo)}`,
          `esperado ${money(esperado)}`,
          `contado ${contado === null ? "—" : money(contado)}`,
          `diferencia ${diferencia === null ? "—" : money(diferencia)}`,
          `estado ${sesion?.estado ?? "sin_abrir"}`,
        ].join(" · "),
      );
    }
  }

  console.log(
    `\nTotales del rango: cobrado ${money(totalCobrado)} · esperado ${money(totalEsperado)}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
