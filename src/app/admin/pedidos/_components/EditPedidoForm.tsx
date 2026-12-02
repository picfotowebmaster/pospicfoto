"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { TablaLineas } from "@/app/mostrador/_components/TablaLineas";
import { LineaPedido } from "@/app/mostrador/_components/LineaPedido";
import { RUTAS_PRODUCCION, METODOS_PAGO } from "@/lib/utils/constantes";
import { generarIdLocal } from "@/lib/utils/calculos";
import { redondearA30Min } from "@/lib/utils/pedido";
import { fetchCatalogo, type Catalogo } from "@/lib/services/catalogo";
import type {
  Pedido,
  LineaPedidoDraft,
  Atributo,
  AtributoValor,
  MetodoPago,
  RutaProduccion,
} from "@/lib/supabase/types";

type AtributoConValores = Atributo & { valores: AtributoValor[] };

interface EditPedidoFormProps {
  pedido: Pedido;
  atributosPool: AtributoConValores[];
  onSave: (data: {
    cliente_nombre: string;
    cliente_telefono: string;
    cliente_email: string;
    fecha_entrega: string;
    hora_entrega: string;
    requiere_correccion: boolean;
    subtotal: number;
    anticipo: number;
    total: number;
    metodo_pago: MetodoPago;
    ruta: RutaProduccion;
    lineas: LineaPedidoDraft[];
  }) => Promise<void>;
  onCancel: () => void;
}

function detalleALinea(
  d: Pedido["detalle_pedidos"],
  rutaDefault: RutaProduccion,
): LineaPedidoDraft[] {
  return (d ?? []).map((item) => ({
    id: item.id,
    producto_nombre: item.producto_nombre,
    cantidad: item.cantidad,
    precio_unitario: item.precio_unitario,
    precio_lista: item.precio_lista ?? null,
    descuento_id: item.descuento_id ?? null,
    descuento_nombre: item.descuento_nombre ?? null,
    descuento_tipo: item.descuento_tipo ?? null,
    descuento_valor: item.descuento_valor ?? null,
    descuento_monto: item.descuento_monto ?? null,
    atributos: item.atributos,
    ruta: rutaDefault,
    categoria_id: item.categoria_id ?? null,
    producto_id: item.producto_id ?? null,
  }));
}

export function EditPedidoForm({
  pedido,
  atributosPool,
  onSave,
  onCancel,
}: EditPedidoFormProps) {
  const [nombre, setNombre] = useState(pedido.cliente_nombre);
  const [telefono, setTelefono] = useState(pedido.cliente_telefono || "");
  const [email, setEmail] = useState(pedido.cliente_email || "");
  const [fechaEntrega, setFechaEntrega] = useState(pedido.fecha_entrega);
  const [horaEntrega, setHoraEntrega] = useState(pedido.hora_entrega);
  const [requiereCorreccion, setRequiereCorreccion] = useState(pedido.requiere_correccion);
  const [ruta, setRuta] = useState<RutaProduccion>((pedido.ruta as RutaProduccion) || "R1");
  const [subtotal, setSubtotal] = useState(pedido.subtotal);
  const [anticipo, setAnticipo] = useState(pedido.anticipo);
  const [total, setTotal] = useState(pedido.total);
  const [metodoPago, setMetodoPago] = useState<MetodoPago>(pedido.metodo_pago);
  const { showError } = useToast();
  const [lineas, setLineas] = useState<LineaPedidoDraft[]>(
    detalleALinea(pedido.detalle_pedidos, (pedido.ruta as RutaProduccion) || "R1"),
  );
  const [mostrandoFormLinea, setMostrandoFormLinea] = useState(false);
  const [editandoLinea, setEditandoLinea] = useState<LineaPedidoDraft | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null);

  useEffect(() => {
    fetchCatalogo()
      .then(setCatalogo)
      .catch(() => {});
  }, []);

  function handleAgregarLinea() {
    setEditandoLinea(null);
    setMostrandoFormLinea(true);
  }

  function handleEditarLinea(linea: LineaPedidoDraft) {
    setEditandoLinea(linea);
    setMostrandoFormLinea(true);
  }

  function handleEliminarLinea(id: string) {
    setLineas((prev) => prev.filter((l) => l.id !== id));
  }

  function handleSaveLinea(linea: LineaPedidoDraft) {
    if (editandoLinea) {
      setLineas((prev) => prev.map((l) => (l.id === editandoLinea.id ? linea : l)));
    } else {
      setLineas((prev) => [...prev, { ...linea, id: linea.id || generarIdLocal() }]);
    }
    setMostrandoFormLinea(false);
    setEditandoLinea(null);
  }

  async function handleGuardar() {
    if (mostrandoFormLinea) {
      showError(
        "Confirma la línea con «Actualizar Línea» o cancélala antes de guardar.",
      );
      return;
    }

    setGuardando(true);
    try {
      await onSave({
        cliente_nombre: nombre,
        cliente_telefono: telefono,
        cliente_email: email,
        fecha_entrega: fechaEntrega,
        hora_entrega: horaEntrega,
        requiere_correccion: requiereCorreccion,
        subtotal,
        anticipo,
        total,
        metodo_pago: metodoPago,
        ruta,
        lineas,
      });
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar el pedido. Intenta de nuevo.",
      );
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="px-6 py-3 space-y-4">
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3">
        {pedido.numero_pedido && (
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <span className="font-semibold uppercase">Pedido:</span>
            <span className="font-mono text-gray-700 dark:text-gray-300">{pedido.numero_pedido}</span>
          </div>
        )}
        <h4 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
          Datos del Cliente
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Nombre *
            </label>
            <input
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Teléfono
            </label>
            <input
              type="text"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Correo (para factura)
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Fecha de Entrega *
            </label>
            <input
              type="date"
              value={fechaEntrega}
              onChange={(e) => setFechaEntrega(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Hora de Entrega *
            </label>
            <input
              type="time"
              step={1800}
              value={horaEntrega}
              onChange={(e) => setHoraEntrega(redondearA30Min(e.target.value))}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={requiereCorreccion}
            onChange={(e) => setRequiereCorreccion(e.target.checked)}
            className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
          />
          <span className="text-sm text-gray-700">Requiere Corrección de Color</span>
        </label>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3">
        <h4 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
          Ruta y Pago
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Ruta
            </label>
            <select
              value={ruta}
              onChange={(e) => setRuta(e.target.value as RutaProduccion)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            >
              {RUTAS_PRODUCCION.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Método de Pago
            </label>
            <select
              value={metodoPago}
              onChange={(e) => setMetodoPago(e.target.value as MetodoPago)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            >
              {METODOS_PAGO.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Subtotal ($)
            </label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={subtotal || ""}
              onChange={(e) => setSubtotal(Number(e.target.value))}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Anticipo ($)
            </label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={anticipo || ""}
              onChange={(e) => setAnticipo(Number(e.target.value))}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Total ($)
            </label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={total || ""}
              onChange={(e) => setTotal(Number(e.target.value))}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Productos ({lineas.length})
          </h4>
          <Button
            size="sm"
            onClick={handleAgregarLinea}
            disabled={mostrandoFormLinea}
          >
            + Agregar
          </Button>
        </div>

        <TablaLineas
          lineas={lineas}
          onEditar={handleEditarLinea}
          onEliminar={handleEliminarLinea}
        />

        {mostrandoFormLinea && (
          <div className="mt-3">
            <LineaPedido
              key={editandoLinea?.id ?? "nueva"}
              id={editandoLinea?.id || ""}
              atributosPool={atributosPool}
              onSave={handleSaveLinea}
              onCancel={() => {
                setMostrandoFormLinea(false);
                setEditandoLinea(null);
              }}
              editData={editandoLinea || undefined}
              rutaDefault={(pedido.ruta as RutaProduccion) || "R1"}
              catalogo={catalogo ?? undefined}
            />
          </div>
        )}
      </div>

      <div className="flex gap-2 justify-end">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
        <Button size="sm" onClick={handleGuardar} disabled={guardando}>
          {guardando ? "Guardando..." : "Guardar Cambios"}
        </Button>
      </div>
    </div>
  );
}
