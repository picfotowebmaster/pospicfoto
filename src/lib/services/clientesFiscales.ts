import { supabase } from "../supabase/client";
import type { ClienteFiscal, DatosFiscalesPedido } from "../supabase/types";
import { cachedQuery, invalidateQueryCache } from "../utils/queryCache";
import {
  datosFiscalesCompletos,
  esRfcPublicoGeneral,
  normalizarRfc,
} from "../utils/fiscal";

type DatosFiscalesGuardables = DatosFiscalesPedido & {
  cliente_email?: string;
  email?: string;
  telefono?: string;
};

export async function guardarClienteFiscal(
  datos: DatosFiscalesGuardables,
): Promise<void> {
  const rfc = normalizarRfc(datos.cliente_rfc ?? "");
  if (!datos.requiere_factura || !rfc || esRfcPublicoGeneral(rfc)) return;

  const email = (datos.cliente_email ?? datos.email ?? "").trim();
  const datosCompletos = {
    cliente_rfc: rfc,
    cliente_razon_social: datos.cliente_razon_social,
    cliente_regimen_fiscal: datos.cliente_regimen_fiscal,
    cliente_uso_cfdi: datos.cliente_uso_cfdi,
    cliente_cp_fiscal: datos.cliente_cp_fiscal,
    cliente_email: email,
  };
  if (!datosFiscalesCompletos(datosCompletos)) return;

  const { error } = await supabase.from("clientes_fiscales").upsert(
    {
      rfc,
      razon_social: datos.cliente_razon_social?.trim() ?? "",
      regimen_fiscal: datos.cliente_regimen_fiscal || null,
      uso_cfdi: datos.cliente_uso_cfdi || null,
      cp_fiscal: datos.cliente_cp_fiscal || null,
      email: email || null,
      telefono: datos.telefono?.trim() || null,
    },
    { onConflict: "rfc" },
  );

  if (error) throw error;
  invalidateQueryCache("fiscal:");
}

export async function buscarClienteFiscalPorRfc(
  rfc: string,
): Promise<ClienteFiscal | null> {
  const normalizado = normalizarRfc(rfc);
  if (!normalizado || esRfcPublicoGeneral(normalizado)) return null;

  return cachedQuery(
    `fiscal:rfc:${normalizado}`,
    async () => {
      const { data, error } = await supabase
        .from("clientes_fiscales")
        .select("*")
        .eq("rfc", normalizado)
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      return (data as ClienteFiscal | null) ?? null;
    },
    120_000,
  );
}

export async function buscarClienteFiscal(
  telefono: string,
  email: string,
): Promise<ClienteFiscal | null> {
  const tel = telefono.trim();
  const correo = email.trim();
  if (!tel && !correo) return null;

  return cachedQuery(
    `fiscal:${tel}|${correo}`,
    async () => {
      if (tel) {
        const { data, error } = await supabase
          .from("clientes_fiscales")
          .select("*")
          .eq("telefono", tel)
          .limit(1)
          .maybeSingle();

        if (error) throw error;
        if (data) return data as ClienteFiscal;
      }

      if (correo) {
        const { data, error } = await supabase
          .from("clientes_fiscales")
          .select("*")
          .eq("email", correo)
          .limit(1)
          .maybeSingle();

        if (error) throw error;
        if (data) return data as ClienteFiscal;
      }

      return null;
    },
    120_000,
  );
}
