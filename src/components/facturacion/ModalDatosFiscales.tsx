"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  buscarClienteFiscal,
  buscarClienteFiscalPorRfc,
} from "@/lib/services/clientesFiscales";
import {
  cpValido,
  esRfcPublicoGeneral,
  normalizarRfc,
  rfcValido,
  validarDatosFiscales,
} from "@/lib/utils/fiscal";
import {
  REGIMENES_FISCALES,
  USOS_CFDI,
} from "@/lib/utils/fiscalCatalogos";
import type { Pedido } from "@/lib/supabase/types";

export interface DatosFiscalesForm {
  cliente_rfc: string;
  cliente_razon_social: string;
  cliente_regimen_fiscal: string;
  cliente_uso_cfdi: string;
  cliente_cp_fiscal: string;
  cliente_email: string;
}

interface ModalDatosFiscalesProps {
  pedido: Pedido;
  onClose: () => void;
  onGuardar: (datos: DatosFiscalesForm) => Promise<void> | void;
  onGuardarYFacturar?: (datos: DatosFiscalesForm) => Promise<void> | void;
}

function datosIniciales(pedido: Pedido): DatosFiscalesForm {
  return {
    cliente_rfc: normalizarRfc(pedido.cliente_rfc ?? ""),
    cliente_razon_social: pedido.cliente_razon_social ?? "",
    cliente_regimen_fiscal: pedido.cliente_regimen_fiscal ?? "",
    cliente_uso_cfdi: pedido.cliente_uso_cfdi ?? "",
    cliente_cp_fiscal: (pedido.cliente_cp_fiscal ?? "").replace(/\D/g, "").slice(0, 5),
    cliente_email: pedido.cliente_email ?? "",
  };
}

export function ModalDatosFiscales({
  pedido,
  onClose,
  onGuardar,
  onGuardarYFacturar,
}: ModalDatosFiscalesProps) {
  const [form, setForm] = useState<DatosFiscalesForm>(() =>
    datosIniciales(pedido),
  );
  const [errores, setErrores] = useState<string[]>([]);
  const [errorGeneral, setErrorGeneral] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [datosCargados, setDatosCargados] = useState(false);

  const rfcPublicoGeneral = esRfcPublicoGeneral(form.cliente_rfc);

  useEffect(() => {
    let activo = true;
    const telefono = pedido.cliente_telefono ?? "";
    const email = pedido.cliente_email ?? "";
    if (!telefono && !email) return;

    buscarClienteFiscal(telefono, email)
      .then((fiscal) => {
        if (!activo || !fiscal) return;
        setForm((prev) => ({
          ...prev,
          cliente_rfc: prev.cliente_rfc || fiscal.rfc,
          cliente_razon_social:
            prev.cliente_razon_social || fiscal.razon_social || "",
          cliente_regimen_fiscal:
            prev.cliente_regimen_fiscal || fiscal.regimen_fiscal || "",
          cliente_uso_cfdi: prev.cliente_uso_cfdi || fiscal.uso_cfdi || "",
          cliente_cp_fiscal: prev.cliente_cp_fiscal || fiscal.cp_fiscal || "",
          cliente_email: prev.cliente_email || fiscal.email || "",
        }));
        setDatosCargados(true);
      })
      .catch(() => {});

    return () => {
      activo = false;
    };
  }, [pedido.id, pedido.cliente_telefono, pedido.cliente_email]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !enviando) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enviando, onClose]);

  function actualizar<K extends keyof DatosFiscalesForm>(
    campo: K,
    valor: DatosFiscalesForm[K],
  ) {
    setForm((prev) => ({ ...prev, [campo]: valor }));
    setErrorGeneral("");
  }

  async function buscarPorRfc() {
    const rfc = normalizarRfc(form.cliente_rfc);
    if (!rfcValido(rfc) || esRfcPublicoGeneral(rfc)) return;

    try {
      const fiscal = await buscarClienteFiscalPorRfc(rfc);
      if (!fiscal) return;
      setForm((prev) => ({
        ...prev,
        cliente_rfc: fiscal.rfc,
        cliente_razon_social: fiscal.razon_social || prev.cliente_razon_social,
        cliente_regimen_fiscal:
          fiscal.regimen_fiscal || prev.cliente_regimen_fiscal,
        cliente_uso_cfdi: fiscal.uso_cfdi || prev.cliente_uso_cfdi,
        cliente_cp_fiscal: fiscal.cp_fiscal || prev.cliente_cp_fiscal,
        cliente_email: fiscal.email || prev.cliente_email,
      }));
      setDatosCargados(true);
    } catch {
      // La búsqueda por RFC es una ayuda, no bloquea la captura manual.
    }
  }

  async function guardar(conFactura: boolean) {
    const datos: DatosFiscalesForm = {
      cliente_rfc: normalizarRfc(form.cliente_rfc),
      cliente_razon_social: form.cliente_razon_social.trim(),
      cliente_regimen_fiscal: form.cliente_regimen_fiscal.trim(),
      cliente_uso_cfdi: form.cliente_uso_cfdi.trim(),
      cliente_cp_fiscal: form.cliente_cp_fiscal.trim(),
      cliente_email: form.cliente_email.trim(),
    };

    const erroresValidacion = validarDatosFiscales(datos);
    if (erroresValidacion.length > 0) {
      setErrores(erroresValidacion);
      return;
    }
    setErrores([]);
    setErrorGeneral("");
    setEnviando(true);
    try {
      if (conFactura && onGuardarYFacturar) {
        await onGuardarYFacturar(datos);
      } else {
        await onGuardar(datos);
      }
    } catch (err) {
      setErrorGeneral(
        err instanceof Error
          ? err.message
          : "No se pudieron guardar los datos fiscales.",
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-datos-fiscales-titulo"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-gray-900 shadow-2xl border border-gray-200 dark:border-gray-700 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 dark:border-gray-700 px-5 py-4">
          <div>
            <h2
              id="modal-datos-fiscales-titulo"
              className="text-lg font-bold text-gray-900 dark:text-gray-100"
            >
              Datos fiscales para factura
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Pedido {pedido.numero_pedido || pedido.id} ·{" "}
              {pedido.cliente_nombre}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={enviando}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer disabled:opacity-50"
            aria-label="Cerrar"
          >
            <i className="fas fa-times text-lg" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {datosCargados && (
            <p className="text-xs text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg px-3 py-2">
              <i className="fas fa-check-circle mr-1" />
              Se cargaron datos fiscales de una compra anterior.
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="modal-cliente-rfc"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                RFC *
              </label>
              <input
                id="modal-cliente-rfc"
                type="text"
                value={form.cliente_rfc}
                onChange={(e) =>
                  actualizar("cliente_rfc", normalizarRfc(e.target.value))
                }
                onBlur={buscarPorRfc}
                maxLength={13}
                placeholder="ABC010101AB1"
                aria-invalid={
                  form.cliente_rfc !== "" && !rfcValido(form.cliente_rfc)
                }
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {form.cliente_rfc !== "" && !rfcValido(form.cliente_rfc) && (
                <p className="mt-1 text-[11px] text-red-500">
                  RFC con formato inválido.
                </p>
              )}
              {rfcPublicoGeneral && (
                <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                  Este RFC corresponde a público en general. No permite factura
                  individual; el pedido se incluye en la factura global.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="modal-cliente-email"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Correo del cliente *
              </label>
              <input
                id="modal-cliente-email"
                type="email"
                value={form.cliente_email}
                onChange={(e) => actualizar("cliente_email", e.target.value)}
                placeholder="cliente@correo.com"
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="modal-cliente-razon-social"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Razón social *
              </label>
              <input
                id="modal-cliente-razon-social"
                type="text"
                value={form.cliente_razon_social}
                onChange={(e) =>
                  actualizar("cliente_razon_social", e.target.value)
                }
                placeholder="Nombre fiscal exacto del cliente"
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label
                htmlFor="modal-cliente-regimen"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Régimen fiscal *
              </label>
              <select
                id="modal-cliente-regimen"
                value={form.cliente_regimen_fiscal}
                onChange={(e) =>
                  actualizar("cliente_regimen_fiscal", e.target.value)
                }
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Seleccionar régimen...</option>
                {REGIMENES_FISCALES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-cliente-uso"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Uso de CFDI *
              </label>
              <select
                id="modal-cliente-uso"
                value={form.cliente_uso_cfdi}
                onChange={(e) => actualizar("cliente_uso_cfdi", e.target.value)}
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Seleccionar uso...</option>
                {USOS_CFDI.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-cliente-cp"
                className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1"
              >
                Código postal fiscal *
              </label>
              <input
                id="modal-cliente-cp"
                type="text"
                inputMode="numeric"
                value={form.cliente_cp_fiscal}
                onChange={(e) =>
                  actualizar(
                    "cliente_cp_fiscal",
                    e.target.value.replace(/\D/g, "").slice(0, 5),
                  )
                }
                maxLength={5}
                placeholder="06450"
                aria-invalid={
                  form.cliente_cp_fiscal !== "" &&
                  !cpValido(form.cliente_cp_fiscal)
                }
                className="w-full border border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {form.cliente_cp_fiscal !== "" &&
                !cpValido(form.cliente_cp_fiscal) && (
                  <p className="mt-1 text-[11px] text-red-500">
                    El CP debe tener 5 dígitos.
                  </p>
                )}
            </div>
          </div>

          {errores.length > 0 && (
            <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              <p className="font-semibold">Revisa los datos fiscales:</p>
              <ul className="list-disc pl-4 mt-1 space-y-0.5">
                {errores.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          )}

          {errorGeneral && (
            <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {errorGeneral}
            </div>
          )}

          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            Revisa que el RFC, la razón social y el régimen fiscal coincidan con
            la constancia fiscal del cliente. Una factura timbrada solo puede
            corregirse mediante cancelación y refacturación.
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 dark:border-gray-700 px-5 py-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={enviando}
          >
            Cancelar
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => guardar(false)}
            disabled={enviando}
          >
            {enviando ? "Guardando..." : "Solo guardar"}
          </Button>
          {onGuardarYFacturar && (
            <Button
              variant="success"
              size="sm"
              onClick={() => guardar(true)}
              disabled={enviando || rfcPublicoGeneral}
              title={
                rfcPublicoGeneral
                  ? "Público en general no permite factura individual"
                  : "Guardar datos y emitir factura"
              }
            >
              <i className="fas fa-file-invoice mr-1" />
              {enviando ? "Guardando..." : "Guardar y facturar"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
