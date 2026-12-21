import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { DashboardCard } from "./_components/DashboardCard";
import { SignOutButton } from "./_components/SignOutButton";
import RoleSwitcher from "./_components/RoleSwitcher";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { AREAS_PRODUCCION_DATA, ESTADOS_PEDIDO, NOMBRE_EMPRESA } from "@/lib/utils/constantes";
import { esAdminRol, esRolProduccion, puedeVerIngresos } from "@/lib/utils/roles";
import { fechaNegocio } from "@/lib/utils/fechas";
import Link from "next/link";

const formatearMoneda = (monto: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(monto);

const formatearFecha = (fecha: Date) =>
  fecha.toLocaleDateString("es-MX", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("rol")
    .eq("id", user.id)
    .single();

  const rol = (profile as { rol?: string } | null)?.rol ?? null;
  const esAdmin = esAdminRol(rol);
  const esProduccion = esAdmin || esRolProduccion(rol);
  const verIngresos = puedeVerIngresos(rol);

  if (rol === "mostrador") {
    redirect("/mostrador");
  }

  if (rol === "contador") {
    redirect("/contabilidad");
  }

  const today = fechaNegocio();
  const areasPendientes = AREAS_PRODUCCION_DATA.filter((a) => a.id !== "entregado");

  const [pedidosHoyRes, ingresosRes, areasRes, estadosRes] = await Promise.all([
    supabase
      .from("pedidos")
      .select("id", { count: "exact", head: true })
      .eq("fecha_recepcion", today),
    verIngresos
      ? supabase.from("pedidos").select("total").eq("fecha_recepcion", today)
      : Promise.resolve({ data: null }),
    Promise.all(
      areasPendientes.map((area) =>
        supabase
          .from("pedidos")
          .select("id", { count: "exact", head: true })
          .eq("area_actual", area.id)
          .neq("estado", "entregado"),
      ),
    ),
    Promise.all(
      ESTADOS_PEDIDO.map((estado) =>
        supabase
          .from("pedidos")
          .select("id", { count: "exact", head: true })
          .eq("estado", estado.value),
      ),
    ),
  ]);

  const pedidosHoy = pedidosHoyRes.count ?? 0;
  const ingresosHoy = ((ingresosRes.data ?? []) as { total: number | null }[]).reduce(
    (sum, row) => sum + (row.total ?? 0),
    0,
  );

  const pendientesPorArea: Record<string, number> = {};
  areasPendientes.forEach((area, index) => {
    pendientesPorArea[area.id] = areasRes[index]?.count ?? 0;
  });

  const estadoPorEstado: Record<string, number> = {};
  ESTADOS_PEDIDO.forEach((estado, index) => {
    estadoPorEstado[estado.value] = estadosRes[index]?.count ?? 0;
  });

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-950">
      <header className="bg-white dark:bg-gray-900 shadow-sm border-b border-gray-200 dark:border-gray-800 px-4 py-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Logo size={32} className="shrink-0" />
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">{NOMBRE_EMPRESA} &mdash; Dashboard</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400 capitalize">{formatearFecha(new Date())}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600 dark:text-gray-300">{user.email}</span>
          <RoleSwitcher />
          <ThemeToggle />
          <SignOutButton />
        </div>
      </header>

      <nav className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
        <div className="max-w-5xl mx-auto flex gap-1 px-4">
          <Link
            href="/mostrador"
            className="px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            Nuevo Pedido
          </Link>
          {esProduccion && (
            <Link
              href="/produccion/kanban"
              className="px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              Kanban Producci&oacute;n
            </Link>
          )}
          {esAdmin && (
            <Link
              href="/admin"
              className="px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              Administraci&oacute;n
            </Link>
          )}
        </div>
      </nav>

      <div className="max-w-5xl mx-auto p-4 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <DashboardCard titulo="Pedidos de hoy" valor={pedidosHoy} color="bg-blue-500" />
          {verIngresos && (
            <DashboardCard titulo="Ingresos de hoy" valor={formatearMoneda(ingresosHoy)} color="bg-green-500" />
          )}
        </div>

        <section>
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
            Pendientes por &aacute;rea
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {areasPendientes.map((area) => {
              const count = pendientesPorArea[area.id] ?? 0;
              return (
                <DashboardCard
                  key={area.id}
                  titulo={area.nombre}
                  valor={count}
                  color={area.color}
                  href={count > 0 ? "/produccion/kanban" : undefined}
                />
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
            Estado de producci&oacute;n
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {ESTADOS_PEDIDO.map((estado) => {
              const count = estadoPorEstado[estado.value] ?? 0;
              return (
                <DashboardCard
                  key={estado.value}
                  titulo={estado.label}
                  valor={count}
                  color={estado.color}
                />
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
