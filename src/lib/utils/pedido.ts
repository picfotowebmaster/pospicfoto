export type SlaLevel = "ok" | "warning" | "danger";

export const RUTA_LABELS: Record<string, string> = {
  R1: "Impresión",
  R2: "Marcos",
  R3: "Books",
  R4: "Laminado",
};

export const SLA_LABELS: Record<SlaLevel, string> = {
  ok: "En tiempo",
  warning: "Próximo a vencer",
  danger: "Vencido",
};

const HORA_EN_MS = 24 * 60 * 60 * 1000;

export function getSlaLevel(fechaEntrega: string, horaEntrega: string): SlaLevel {
  const due = new Date(`${fechaEntrega}T${horaEntrega}`).getTime();
  const diffMs = due - Date.now();
  if (diffMs < 0) return "danger";
  if (diffMs < HORA_EN_MS) return "warning";
  return "ok";
}

export function getAgingLevel(time: string): SlaLevel {
  const diffMs = Date.now() - new Date(time).getTime();
  if (diffMs > 3 * HORA_EN_MS) return "danger";
  if (diffMs > HORA_EN_MS) return "warning";
  return "ok";
}

export function formatRelativeDue(
  fechaEntrega: string,
  horaEntrega: string,
): string {
  const due = new Date(`${fechaEntrega}T${horaEntrega}`).getTime();
  const diffMs = due - Date.now();
  const absMins = Math.floor(Math.abs(diffMs) / 60000);
  let txt: string;
  if (absMins < 60) txt = `${absMins} min`;
  else if (absMins < 1440) txt = `${Math.floor(absMins / 60)} h`;
  else txt = `${Math.floor(absMins / 1440)} d`;
  return diffMs < 0 ? `venció hace ${txt}` : `vence en ${txt}`;
}

export function redondearA30Min(hhmm: string): string {
  if (!hhmm) return "";
  const [hStr, mStr] = hhmm.split(":");
  const horas = Number(hStr);
  const minutos = Number(mStr);
  if (Number.isNaN(horas) || Number.isNaN(minutos)) return hhmm;
  const redondeados = Math.round(minutos / 30) * 30;
  const totalHoras = (horas + Math.floor(redondeados / 60)) % 24;
  const minutosFinales = redondeados % 60;
  return `${String(totalHoras).padStart(2, "0")}:${String(minutosFinales).padStart(2, "0")}`;
}

export function getRutaLabel(ruta?: string | null): string {
  if (!ruta) return "";
  return RUTA_LABELS[ruta] || ruta;
}

export function elapsedFromTime(time: string): string {
  const diffMs = Date.now() - new Date(time).getTime();
  if (diffMs < 0) return "recién";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} h`;
  const days = Math.floor(hrs / 24);
  return `${days} d`;
}

export function formatAttrs(attrs: Record<string, string>): string {
  return Object.entries(attrs)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");
}

export function formatFechaEntrega(
  fechaEntrega: string,
  horaEntrega: string,
  opciones?: Intl.DateTimeFormatOptions,
): string {
  return new Date(`${fechaEntrega}T${horaEntrega}`).toLocaleDateString(
    "es-MX",
    opciones ?? {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    },
  );
}

export interface PedidoPendienteVenta {
  id: string;
  numeroPedido: string | null;
  total: number;
  anticipo: number;
  saldo: number;
}

export interface ResumenSaldoVenta {
  facturaNumero: string;
  clienteNombre: string;
  pedidosPendientes: PedidoPendienteVenta[];
  totalTicketsVenta: number;
  saldoTotal: number;
}

type PedidoSaldoLike = {
  id: string;
  numero_pedido?: string | null;
  factura_numero?: string | null;
  cliente_nombre?: string | null;
  estado?: string | null;
  total?: number | null;
  anticipo?: number | null;
  saldo_cobrado?: boolean | null;
};

function redondearSaldo(valor: number): number {
  return Math.round((Number(valor) || 0) * 100) / 100;
}

export function calcularResumenSaldoVenta(
  pedidos: PedidoSaldoLike[],
  opciones: { clienteNombre?: string; facturaNumero?: string } = {},
): ResumenSaldoVenta {
  const activos = pedidos.filter((pedido) => pedido.estado !== "cancelado");
  const pedidosPendientes = activos
    .filter((pedido) => !pedido.saldo_cobrado)
    .map((pedido) => {
      const total = redondearSaldo(Number(pedido.total ?? 0));
      const anticipo = redondearSaldo(Number(pedido.anticipo ?? 0));
      return {
        id: pedido.id,
        numeroPedido: pedido.numero_pedido ?? null,
        total,
        anticipo,
        saldo: Math.max(0, redondearSaldo(total - anticipo)),
      };
    })
    .filter((pedido) => pedido.saldo > 0.01);

  return {
    facturaNumero:
      opciones.facturaNumero ||
      pedidos.find((pedido) => pedido.factura_numero)?.factura_numero ||
      "",
    clienteNombre:
      opciones.clienteNombre ||
      pedidos.find((pedido) => pedido.cliente_nombre)?.cliente_nombre ||
      "",
    pedidosPendientes,
    totalTicketsVenta: activos.length,
    saldoTotal: redondearSaldo(
      pedidosPendientes.reduce((suma, pedido) => suma + pedido.saldo, 0),
    ),
  };
}
