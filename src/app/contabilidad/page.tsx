import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { facturacionHabilitada } from "@/lib/config/features";
import { puedeOperarFacturacion } from "@/lib/utils/roles";

export default async function ContabilidadPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("rol")
    .eq("id", user.id)
    .maybeSingle();

  const puedeFacturacion =
    facturacionHabilitada() &&
    puedeOperarFacturacion((profile?.rol as string | null) ?? null);

  redirect(
    puedeFacturacion ? "/contabilidad/pedidos" : "/contabilidad/reportes",
  );
}
