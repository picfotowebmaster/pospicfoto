"use client";

import React, { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { TicketTemplate } from "@/components/ui/TicketTemplate";
import {
  cancelarVenta,
  fetchPedido,
  liquidarSaldoConPagos,
} from "@/lib/services/pedidos";
import { supabase } from "@/lib/supabase/client";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/hooks/useAuth";
import { useOffline } from "@/lib/offline/useOffline";
import { LiquidarSaldoModal } from "@/app/mostrador/_components/LiquidarSaldoModal";
import { ModalCompartirTicket } from "@/app/mostrador/_components/ModalCompartirTicket";
import { ModalCancelarPedido } from "@/components/pedidos/ModalCancelarPedido";
import {
  puedeCancelarPedido,
  puedeIntentarCancelar,
} from "@/lib/utils/cancelacion";
import { pedidoPagado } from "@/lib/utils/fiscal";
import { fetchEntidadesPorIds } from "@/lib/services/entidadesEmisoras";
import { calcularResumenSaldoVenta } from "@/lib/utils/pedido";
import { facturacionDisponibleParaRol } from "@/lib/config/features";
import {
  idsVendedoresUnicos,
  resolverNombresVendedor,
  type PerfilVendedor,
} from "@/lib/utils/vendedorTicket";
import type {
  EntidadEmisora,
  PagoDraft,
  Pedido,
} from "@/lib/supabase/types";

export default function TicketPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { session, profile } = useAuth();
  const { isOnline } = useOffline();
  const { showError, showSuccess } = useToast();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [emisores, setEmisores] = useState<Map<string, EntidadEmisora>>(
    new Map(),
  );
  const [cargando, setCargando] = useState(true);
  const [facturando, setFacturando] = useState(false);
  const [enviandoTicket, setEnviandoTicket] = useState(false);
  const [compartiendo, setCompartiendo] = useState(false);
  const [liquidando, setLiquidando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [facturaInfo, setFacturaInfo] = useState<{
    uuid: string;
    pdfUrl: string | null;
    xmlUrl: string | null;
  } | null>(null);
  const vendedoresConsultadosRef = useRef("");

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const principal = await fetchPedido(id);
        if (principal.factura_numero && principal.factura_numero !== principal.numero_pedido) {
          const { data } = await supabase
            .from("pedidos")
            .select("*, detalle_pedidos(*), pagos_pedido(*)")
            .eq("factura_numero", principal.factura_numero)
            .order("created_at", { ascending: true });
          setPedidos((data ?? []) as Pedido[]);
        } else {
          setPedidos([principal]);
        }
      } catch {
        try {
          const { data } = await supabase
            .from("pedidos")
            .select("*, detalle_pedidos(*), pagos_pedido(*)")
            .eq("factura_numero", id)
            .order("created_at", { ascending: true });
          if (data && data.length > 0) {
            setPedidos(data as Pedido[]);
          } else {
            setPedidos([]);
          }
        } catch {
          setPedidos([]);
        }
      } finally {
        setCargando(false);
      }
    })();
  }, [id]);

  useEffect(() => {
    const idsVendedores = idsVendedoresUnicos(pedidos);
    if (idsVendedores.length === 0) return;

    const clave = [...idsVendedores].sort().join(",");
    if (vendedoresConsultadosRef.current === clave) return;

    let activo = true;

    resolverNombresVendedor(pedidos, async (ids) => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, nombre")
        .in("id", ids);
      if (error) throw error;
      return (data ?? []) as PerfilVendedor[];
    })
      .then((actualizados) => {
        if (!activo) return;
        vendedoresConsultadosRef.current = clave;
        setPedidos(actualizados);
      })
      .catch(() => {});

    return () => {
      activo = false;
    };
  }, [pedidos]);

  useEffect(() => {
    const ids = pedidos
      .map((pedido) => pedido.entidad_emisora_id)
      .filter((id): id is string => Boolean(id));

    if (ids.length === 0) return;

    fetchEntidadesPorIds(ids)
      .then(setEmisores)
      .catch(() => {});
  }, [pedidos]);

  async function handleEnviarTicket() {
    const pedido = pedidos[0];
    if (!pedido) return;
    if (!pedido.cliente_email) {
      showError("El pedido no tiene correo del cliente.");
      return;
    }
    setEnviandoTicket(true);
    try {
      const res = await fetch("/api/ticket/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pedido.numero_pedido || pedido.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError(data.error || "Error al enviar el ticket");
      } else {
        showSuccess(`Ticket enviado a ${pedido.cliente_email}`);
      }
    } catch {
      showError("Error de conexión al enviar el ticket");
    } finally {
      setEnviandoTicket(false);
    }
  }

  async function handleFacturar() {
    setFacturando(true);
    try {
      const res = await fetch("/api/facturacion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError(data.error || "Error al emitir la factura");
      } else {
        setFacturaInfo({
          uuid: data.uuid,
          pdfUrl: data.pdfUrl ?? null,
          xmlUrl: data.xmlUrl ?? null,
        });
        showSuccess("Factura emitida correctamente");
      }
    } catch {
      showError("Error de conexión al emitir la factura");
    } finally {
      setFacturando(false);
    }
  }

  const pedidoPrincipal = pedidos[0];
  const facturaCancelada = pedidoPrincipal?.factura_estado === "cancelada";
  const uuidActual = facturaCancelada
    ? null
    : pedidoPrincipal?.factura_uuid || facturaInfo?.uuid || null;
  const pdfUrlActual = uuidActual
    ? facturaInfo?.pdfUrl ||
      (pedidoPrincipal?.factura_pdf_url && pedidoPrincipal?.id
        ? `/api/facturacion/archivo?pedidoId=${encodeURIComponent(pedidoPrincipal.id)}&tipo=pdf`
        : null)
    : null;
  const xmlUrlActual = uuidActual
    ? facturaInfo?.xmlUrl ||
      (pedidoPrincipal?.factura_xml_url && pedidoPrincipal?.id
        ? `/api/facturacion/archivo?pedidoId=${encodeURIComponent(pedidoPrincipal.id)}&tipo=xml`
        : null)
    : null;

  const resumenVenta = calcularResumenSaldoVenta(pedidos, {
    clienteNombre: pedidoPrincipal?.cliente_nombre ?? "",
    facturaNumero:
      pedidoPrincipal?.factura_numero || pedidoPrincipal?.numero_pedido || "",
  });
  const saldoPendiente = resumenVenta.saldoTotal;
  const pagado =
    pedidos.length > 0 &&
    saldoPendiente <= 0.01 &&
    pedidos.every(
      (pedido) => pedido.estado === "cancelado" || pedidoPagado(pedido),
    );
  const requiereFactura = Boolean(pedidoPrincipal?.requiere_factura);
  const tieneRfc = Boolean(pedidoPrincipal?.cliente_rfc);
  const enGlobal = Boolean(pedidoPrincipal?.factura_global_id);
  const perfilCancelacion = {
    rol: profile?.rol ?? null,
    sucursal_id: profile?.sucursal_id ?? null,
  };
  const validacionesCancelacion = pedidos.map((p) =>
    puedeCancelarPedido(p, perfilCancelacion),
  );
  const puedeCancelarVenta =
    pedidos.length > 0 &&
    validacionesCancelacion.every(puedeIntentarCancelar);
  const razonNoCancelable = validacionesCancelacion.find(
    (validacion) => !puedeIntentarCancelar(validacion),
  )?.razon;

  const puedeLiquidar =
    Boolean(pedidoPrincipal) && saldoPendiente > 0.01;

  async function handleLiquidar(pagos: PagoDraft[]) {
    if (!pedidoPrincipal) return;
    const cobradoPorId = session?.user.id ?? null;
    await liquidarSaldoConPagos(pedidoPrincipal.id, pagos, cobradoPorId);

    const facturaNumero = pedidoPrincipal.factura_numero;
    if (facturaNumero) {
      const { data } = await supabase
        .from("pedidos")
        .select("*, detalle_pedidos(*), pagos_pedido(*)")
        .eq("factura_numero", facturaNumero)
        .order("created_at", { ascending: true });
      if (data && data.length > 0) {
        setPedidos(data as Pedido[]);
        setLiquidando(false);
        showSuccess("Venta liquidada. Tickets actualizados.");
        return;
      }
    }

    const pendientes = new Set(
      resumenVenta.pedidosPendientes.map((pedido) => pedido.id),
    );
    setPedidos((prev) =>
      prev.map((pedido) =>
        pendientes.has(pedido.id)
          ? {
              ...pedido,
              saldo_cobrado: true,
              saldo_metodo_pago: pagos[0]?.metodo ?? null,
              saldo_cobrado_en: new Date().toISOString(),
              saldo_cobrado_por: cobradoPorId,
              fecha_pago_total: new Date().toISOString(),
            }
          : pedido,
      ),
    );
    setLiquidando(false);
    showSuccess("Venta liquidada. Tickets actualizados.");
  }

  if (cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-gray-400">Cargando ticket...</p>
      </div>
    );
  }

  if (pedidos.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-gray-400">Ticket no encontrado.</p>
      </div>
    );
  }

  return (
    <div className="ticket-page min-h-screen bg-gray-50 p-4 flex flex-col items-center">
      <div className="mb-4 flex flex-wrap gap-2 no-print">
        <Button
          size="sm"
          variant="primary"
          onClick={() => window.print()}
        >
          <i className="fas fa-print mr-1" />
          Imprimir
        </Button>
        {puedeLiquidar && (
          <Button
            size="sm"
            variant="success"
            onClick={() => setLiquidando(true)}
          >
            <i className="fas fa-hand-holding-dollar mr-1" />
            Liquidar
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={handleEnviarTicket}
          disabled={enviandoTicket}
        >
          {enviandoTicket ? "Enviando..." : "Enviar Ticket"}
        </Button>
        {pedidoPrincipal && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setCompartiendo(true)}
          >
            <i className="fas fa-share-nodes mr-1" />
            Compartir
          </Button>
        )}
        {puedeCancelarVenta && (
          <Button
            size="sm"
            variant="danger"
            onClick={() => setCancelando(true)}
            disabled={!isOnline}
            title={
              isOnline
                ? "Cancelar venta"
                : "Sin conexión: no se pueden cancelar ventas"
            }
          >
            <i className="fas fa-times-circle mr-1" />
            Cancelar venta
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => router.push("/mostrador")}
        >
          <i className="fas fa-arrow-left mr-1" />
          Regresar
        </Button>
      </div>

      {(!isOnline || (!puedeCancelarVenta && razonNoCancelable)) && (
        <div className="mb-4 w-full max-w-[72mm] no-print text-xs rounded-lg px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-300">
          <i className="fas fa-circle-info mr-1.5" />
          {!isOnline
            ? "Sin conexión: no se pueden cancelar ventas. Pide al administrador cancelar cuando vuelva la red."
            : `No se puede cancelar: ${razonNoCancelable}`}
        </div>
      )}

      {pedidos.length > 0 && resumenVenta.totalTicketsVenta > 0 && (
        <div className="mb-4 w-full max-w-[72mm] no-print">
          {saldoPendiente > 0.01 ? (
            <p className="text-center text-sm font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
              Pendiente
              {resumenVenta.pedidosPendientes.length > 1
                ? ` de ${resumenVenta.pedidosPendientes.length} tickets`
                : ""}
              : ${saldoPendiente.toFixed(2)}
            </p>
          ) : (
            <p className="text-center text-sm font-semibold text-green-700 bg-green-50 border border-green-200 rounded-lg p-3">
              <i className="fas fa-check-circle mr-1" />
              Pagado. Puedes imprimir el ticket actualizado.
            </p>
          )}
        </div>
      )}

      {facturacionDisponibleParaRol(profile?.rol) && (
      <div className="mb-4 w-full max-w-[72mm] no-print flex flex-col gap-2">
        {uuidActual ? (
          <div className="bg-green-50 border border-green-300 rounded-lg p-3 text-center text-sm">
            <p className="font-semibold text-green-800">
              <i className="fas fa-check-circle mr-1" />
              Factura emitida
            </p>
            <p className="font-mono text-xs text-green-700 break-all mt-1">
              UUID: {uuidActual}
            </p>
            <div className="flex justify-center gap-2 mt-2">
              {pdfUrlActual && (
                <a
                  href={pdfUrlActual}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline text-xs font-medium"
                >
                  Descargar PDF
                </a>
              )}
              {xmlUrlActual && (
                <a
                  href={xmlUrlActual}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline text-xs font-medium"
                >
                  Ver XML
                </a>
              )}
            </div>
          </div>
        ) : enGlobal ? (
          <p className="text-center text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg p-3">
            Este pedido ya está incluido en la factura global mensual.
          </p>
        ) : !requiereFactura ? (
          <p className="text-center text-xs text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 rounded-lg p-3">
            Sin factura individual. El pedido se incluirá en la factura global mensual.
          </p>
        ) : !pagado ? (
          <p className="text-center text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
            Factura pendiente: se podrá emitir cuando el pedido esté pagado en su totalidad.
          </p>
        ) : !tieneRfc ? (
          <p className="text-center text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
            Falta el RFC del comprador para emitir la factura individual.
          </p>
        ) : pedidoPrincipal?.factura_estado === "revision" ? (
          <p className="text-center text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            {pedidoPrincipal.factura_error ||
              "La factura requiere revisión manual en FacturemosYa."}
          </p>
        ) : pedidoPrincipal?.factura_estado === "procesando" ? (
          <p className="text-center text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-lg p-3">
            La factura está en proceso de emisión.
          </p>
        ) : (
          <>
            {pedidoPrincipal?.factura_error && (
              <p className="text-center text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
                {pedidoPrincipal.factura_error}
              </p>
            )}
            <Button
              size="md"
              variant="success"
              onClick={handleFacturar}
              disabled={facturando}
            >
              {facturando
                ? "Emitiendo factura..."
                : facturaCancelada
                  ? "Facturar de nuevo (CFDI)"
                  : pedidoPrincipal?.factura_estado === "error"
                    ? "Reintentar factura (CFDI)"
                    : "Facturar (CFDI)"}
            </Button>
          </>
        )}
      </div>
      )}
      <div className="ticket-print-area">
        {pedidos.length === 1 ? (
          <div className="ticket-print-item">
            <TicketTemplate
              pedido={pedidos[0]}
              emisor={
                pedidos[0].entidad_emisora_id
                  ? emisores.get(pedidos[0].entidad_emisora_id) ?? null
                  : null
              }
            />
          </div>
        ) : (
          <div>
            <div className="ticket-container max-w-[72mm] mx-auto font-mono text-[10px] leading-tight text-black bg-white mb-4 no-print">
              <div className="text-center p-2 border border-dashed border-gray-400 rounded">
                <div className="font-bold text-xs">FACTURA: {id}</div>
                <div className="text-[8px] text-gray-500 mt-1">
                  Esta factura contiene {pedidos.length} pedidos con rutas de producción distintas.
                </div>
              </div>
            </div>
            {pedidos.map((p, i) => (
              <div key={p.id} className="ticket-print-item">
                {i > 0 && <div className="border-t-4 border-dashed border-gray-300 my-4 max-w-[72mm] mx-auto no-print" />}
                <TicketTemplate
                  pedido={p}
                  emisor={
                    p.entidad_emisora_id
                      ? emisores.get(p.entidad_emisora_id) ?? null
                      : null
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {compartiendo && pedidoPrincipal && (
        <ModalCompartirTicket
          pedidoId={pedidoPrincipal.id}
          numeroPedido={pedidoPrincipal.numero_pedido}
          clienteEmail={pedidoPrincipal.cliente_email}
          onClose={() => setCompartiendo(false)}
        />
      )}

      {cancelando && pedidoPrincipal && (
        <ModalCancelarPedido
          pedido={pedidoPrincipal}
          perfil={perfilCancelacion}
          enLinea={isOnline}
          onClose={() => setCancelando(false)}
          onConfirm={async ({ motivo, notas, autorizacion }) => {
            const resultado = await cancelarVenta(pedidoPrincipal.id, {
              motivo,
              notas,
              autorizacion,
            });
            setPedidos((prev) =>
              prev.map((pedido) => ({ ...pedido, estado: "cancelado" as const })),
            );
            setCancelando(false);
            showSuccess(
              resultado.autorizadoPor
                ? `Venta cancelada. Autorizó: ${resultado.autorizadoPor}`
                : "Venta cancelada.",
            );
          }}
        />
      )}

      {liquidando && pedidoPrincipal && (
        <LiquidarSaldoModal
          numeroPedido={pedidoPrincipal.numero_pedido}
          clienteNombre={
            resumenVenta.clienteNombre || pedidoPrincipal.cliente_nombre
          }
          saldo={saldoPendiente}
          pedidosPendientes={resumenVenta.pedidosPendientes}
          onConfirm={handleLiquidar}
          onClose={() => setLiquidando(false)}
        />
      )}
    </div>
  );
}
