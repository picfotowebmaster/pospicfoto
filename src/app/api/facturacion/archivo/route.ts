import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolverUrlFactura } from "@/lib/services/facturaStorage";
import { puedeOperarFacturacion } from "@/lib/utils/roles";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { error: "Configuración de Supabase faltante" },
      { status: 500 },
    );
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll() {
        // no-op en API route
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("rol")
    .eq("id", user.id)
    .single();

  if (!profile || !puedeOperarFacturacion(profile.rol)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  const pedidoId = request.nextUrl.searchParams.get("pedidoId");
  const globalId = request.nextUrl.searchParams.get("globalId");
  const tipoParam = request.nextUrl.searchParams.get("tipo");

  if (tipoParam !== "pdf" && tipoParam !== "xml") {
    return NextResponse.json(
      { error: "tipo inválido (debe ser pdf o xml)" },
      { status: 400 },
    );
  }
  const tipo = tipoParam;

  if (!pedidoId && !globalId) {
    return NextResponse.json(
      { error: "pedidoId o globalId requerido" },
      { status: 400 },
    );
  }

  const admin = createAdminClient();

  if (pedidoId) {
    const { data: pedido, error } = await admin
      .from("pedidos")
      .select("id, factura_uuid, factura_xml_url, factura_pdf_url")
      .eq("id", pedidoId)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: "Error al consultar el pedido" },
        { status: 500 },
      );
    }
    if (!pedido) {
      return NextResponse.json(
        { error: "Pedido no encontrado" },
        { status: 404 },
      );
    }

    const url = await resolverUrlFactura(
      admin,
      tipo === "pdf" ? pedido.factura_pdf_url : pedido.factura_xml_url,
      pedido.factura_uuid,
      tipo,
    );
    if (!url) {
      return NextResponse.json(
        { error: "Archivo de factura no disponible" },
        { status: 404 },
      );
    }

    return NextResponse.redirect(url, 302);
  }

  const { data: global, error: globalError } = await admin
    .from("facturas_globales")
    .select("id, uuid, xml_url, pdf_url")
    .eq("id", globalId as string)
    .maybeSingle();

  if (globalError) {
    return NextResponse.json(
      { error: "Error al consultar la factura global" },
      { status: 500 },
    );
  }
  if (!global) {
    return NextResponse.json(
      { error: "Factura global no encontrada" },
      { status: 404 },
    );
  }

  const url = await resolverUrlFactura(
    admin,
    tipo === "pdf" ? global.pdf_url : global.xml_url,
    global.uuid,
    tipo,
    "global-",
  );
  if (!url) {
    return NextResponse.json(
      { error: "Archivo de factura no disponible" },
      { status: 404 },
    );
  }

  return NextResponse.redirect(url, 302);
}
