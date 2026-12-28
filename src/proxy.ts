import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { facturacionHabilitada } from "@/lib/config/features";
import {
  puedeOperarFacturacion,
  rutaInicioPorRol,
} from "@/lib/utils/roles";

const ROLES_PRODUCCION = [
  "diseno", "impresion", "laminado", "montaje", "books", "bastidores", "marcos",
  "taller", "corte", "admin", "superadmin",
];

const ROLES_CONTABILIDAD = ["contador", "admin", "superadmin"];

function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || url === "your_supabase_url_here") return null;
  return { url, key };
}

function getAdminConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key };
}

let _adminClient: ReturnType<typeof createClient> | null = null;
function getAdminClient() {
  if (_adminClient) return _adminClient;
  const config = getAdminConfig();
  if (!config) throw new Error("SUPABASE_SERVICE_ROLE_KEY requerida");
  _adminClient = createClient(config.url, config.key);
  return _adminClient;
}

async function getUserRol(
  user: User,
  supabase: ReturnType<typeof createServerClient>,
): Promise<string | null> {
  const client = getAdminConfig() ? getAdminClient() : supabase;
  const { data: profile } = await client
    .from("profiles")
    .select("rol")
    .eq("id", user.id)
    .maybeSingle() as { data: { rol: string } | null };

  return profile?.rol ?? null;
}

export async function proxy(request: NextRequest) {
  const config = getSupabaseConfig();
  if (!config) {
    return NextResponse.next();
  }

  if (process.env.NEXT_PUBLIC_E2E_TEST === "true") {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  const rutaPublica =
    pathname === "/auth/login" ||
    pathname === "/auth/reset-password" ||
    pathname.startsWith("/t/") ||
    pathname.startsWith("/api/webhooks/");

  if (!user && !rutaPublica) {
    return NextResponse.redirect(new URL("/auth/login", request.url));
  }

  if (user && pathname === "/auth/login") {
    const rol = await getUserRol(user, supabase);
    return NextResponse.redirect(new URL(rutaInicioPorRol(rol), request.url));
  }

  if (user && pathname === "/") {
    const rol = await getUserRol(user, supabase);

    if (rol === "mostrador") {
      return NextResponse.redirect(new URL("/mostrador", request.url));
    }
  }

  if (user && (pathname.startsWith("/produccion/taller") || pathname.startsWith("/produccion/corte") || pathname.startsWith("/produccion/kanban"))) {
    const rol = await getUserRol(user, supabase);

    if (!rol) {
      return NextResponse.redirect(new URL("/mostrador?mensaje=perfil_no_encontrado", request.url));
    }

    if (!ROLES_PRODUCCION.includes(rol)) {
      return NextResponse.redirect(new URL("/mostrador?mensaje=acceso_denegado", request.url));
    }
  }

  if (user && pathname.startsWith("/contabilidad")) {
    const rol = await getUserRol(user, supabase);

    if (!rol) {
      return NextResponse.redirect(new URL("/mostrador?mensaje=perfil_no_encontrado", request.url));
    }

    if (!ROLES_CONTABILIDAD.includes(rol)) {
      return NextResponse.redirect(new URL("/mostrador?mensaje=acceso_denegado", request.url));
    }

    if (
      pathname.startsWith("/contabilidad/pedidos") &&
      (!facturacionHabilitada() || !puedeOperarFacturacion(rol))
    ) {
      return NextResponse.redirect(new URL("/contabilidad/reportes", request.url));
    }
  }

  if (user && pathname.startsWith("/mostrador") && !pathname.startsWith("/mostrador/ticket")) {
    const rol = await getUserRol(user, supabase);

    if (rol === "contador") {
      return NextResponse.redirect(new URL("/contabilidad", request.url));
    }
  }

  if (user && pathname.startsWith("/admin")) {
    const rol = await getUserRol(user, supabase);

    if (!rol) {
      return NextResponse.redirect(new URL("/mostrador?mensaje=perfil_no_encontrado", request.url));
    }

    if (pathname.startsWith("/admin/usuarios")) {
      if (rol !== "superadmin") {
        return NextResponse.redirect(new URL("/mostrador?mensaje=acceso_denegado", request.url));
      }
    } else if (!["admin", "superadmin"].includes(rol)) {
      return NextResponse.redirect(new URL("/mostrador?mensaje=acceso_denegado", request.url));
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|json|js)$).*)",
  ],
};
