import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { fetchAllPages } from "../src/lib/utils/paginado";

const OFFSET = "-06:00";

interface EgressFila {
  ruta: string;
  bytes: number;
  requests: number;
  creado_en: string;
}

function cargarEnvLocal() {
  try {
    for (const linea of readFileSync(".env.local", "utf8").split("\n")) {
      const t = linea.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i === -1) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!process.env[k]) process.env[k] = v;
    }
  } catch {
    // sin .env.local
  }
}

function arg(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function fechaHoy(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(new Date());
}

function fechaNegocio(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(new Date(iso));
}

function legible(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

async function main() {
  cargarEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Faltan credenciales en .env.local");
    process.exit(1);
  }
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const desde = arg("desde") ?? fechaHoy();
  const hasta = arg("hasta") ?? desde;

  const filas = await fetchAllPages<EgressFila>((from, to) =>
    supabase
      .from("egress_metricas")
      .select("ruta, bytes, requests, creado_en")
      .gte("creado_en", `${desde}T00:00:00${OFFSET}`)
      .lte("creado_en", `${hasta}T23:59:59.999${OFFSET}`)
      .order("id", { ascending: true })
      .range(from, to),
  );

  console.log(`Reporte de egress · ${desde} → ${hasta}\n`);

  if (filas.length === 0) {
    console.log(
      "Sin datos. Verifica que la migración 117 esté aplicada y navega la app para generar muestras.",
    );
    return;
  }

  let totalBytes = 0;
  let totalRequests = 0;
  const porRuta = new Map<string, { bytes: number; requests: number }>();
  const porDia = new Map<string, { bytes: number; requests: number }>();

  for (const fila of filas) {
    const bytes = Number(fila.bytes ?? 0);
    const requests = Number(fila.requests ?? 0);
    totalBytes += bytes;
    totalRequests += requests;

    const ruta = porRuta.get(fila.ruta) ?? { bytes: 0, requests: 0 };
    ruta.bytes += bytes;
    ruta.requests += requests;
    porRuta.set(fila.ruta, ruta);

    const dia = fechaNegocio(fila.creado_en);
    const d = porDia.get(dia) ?? { bytes: 0, requests: 0 };
    d.bytes += bytes;
    d.requests += requests;
    porDia.set(dia, d);
  }

  console.log(
    `Total: ${legible(totalBytes)} · ${totalRequests.toLocaleString("es-MX")} respuestas\n`,
  );

  console.log("Por pantalla (ruta):");
  for (const [ruta, datos] of [...porRuta.entries()]
    .sort((a, b) => b[1].bytes - a[1].bytes)
    .slice(0, 20)) {
    console.log(
      `  ${ruta.padEnd(42)} ${legible(datos.bytes).padStart(10)}  ${String(
        datos.requests,
      ).padStart(6)} resp.`,
    );
  }

  console.log("\nPor día:");
  for (const [dia, datos] of [...porDia.entries()].sort()) {
    console.log(
      `  ${dia}  ${legible(datos.bytes).padStart(10)}  ${String(
        datos.requests,
      ).padStart(6)} resp.`,
    );
  }

  console.log(
    "\nNota: mide el tamaño de respuestas REST/RPC ya descomprimidas; sirve para comparar pantallas entre sí.",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
