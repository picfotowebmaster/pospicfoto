import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  puedeVerReportesCompletos,
  rutaInicioPorRol,
} from "@/lib/utils/roles";
import { CajaClient } from "./_components/CajaClient";

export default async function CajaPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("rol, nombre, sucursal_id, marca_id")
    .eq("id", user.id)
    .single();

  const rol = (profile?.rol as string | null) ?? "mostrador";
  const sucursalId = (profile?.sucursal_id as string | null) ?? null;
  const marcaId = (profile?.marca_id as string | null) ?? null;
  const puedeVerTodo = puedeVerReportesCompletos(rol);
  const puedeOperar = puedeVerTodo || rol === "mostrador";

  if (!puedeOperar) {
    redirect(rutaInicioPorRol(rol));
  }

  let sucursales: { id: string; nombre: string }[] = [];

  if (puedeVerTodo) {
    const { data } = await supabase
      .from("sucursales")
      .select("id, nombre")
      .order("nombre", { ascending: true });
    sucursales = (data ?? []) as { id: string; nombre: string }[];
  } else if (sucursalId) {
    const { data } = await supabase
      .from("sucursales")
      .select("id, nombre")
      .eq("id", sucursalId)
      .maybeSingle();
    if (data) {
      sucursales = [data as { id: string; nombre: string }];
    }
  }

  if (sucursales.length === 0) {
    redirect(rutaInicioPorRol(rol));
  }

  let marcas: { id: string; nombre: string }[] = [];

  if (!puedeVerTodo && marcaId) {
    const { data } = await supabase
      .from("marcas")
      .select("id, nombre")
      .eq("id", marcaId)
      .maybeSingle();
    if (data) marcas = [data as { id: string; nombre: string }];
  } else {
    const { data } = await supabase
      .from("marcas")
      .select("id, nombre")
      .order("nombre", { ascending: true });
    marcas = (data ?? []) as { id: string; nombre: string }[];
  }

  return (
    <CajaClient
      rol={rol}
      puedeVerTodo={puedeVerTodo}
      puedeAnular={puedeVerTodo}
      sucursalFijaId={puedeVerTodo ? null : sucursalId}
      sucursalInicialId={sucursalId}
      sucursales={sucursales}
      marcaFijaId={puedeVerTodo ? null : marcaId}
      marcaInicialId={marcaId ?? marcas[0]?.id ?? null}
      marcas={marcas}
    />
  );
}
