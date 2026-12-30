export type MetodoPago = "Efectivo" | "Tarjeta" | "Transferencia" | "Depósito";

export type TipoPagoPedido = "anticipo" | "saldo";

export interface PagoPedido {
  id: string;
  pedido_id: string;
  tipo: TipoPagoPedido;
  metodo_pago: MetodoPago;
  monto: number;
  cobrado_por?: string | null;
  cobrado_en?: string | null;
  created_at?: string;
}

export interface PagoDraft {
  metodo: MetodoPago;
  monto: number;
}

export interface PagoPedidoEdicion {
  id?: string;
  tipo: TipoPagoPedido;
  metodo_pago: MetodoPago;
  monto: number;
  cobrado_en?: string | null;
  cobrado_por?: string | null;
}

export type EstadoPedido =
  | "pendiente"
  | "en_taller"
  | "en_corte"
  | "listo"
  | "entregado"
  | "cancelado";

export type AreaProduccion =
  | "mostrador"
  | "diseno"
  | "impresion"
  | "laminado"
  | "montaje"
  | "books"
  | "bastidores"
  | "marcos"
  | "listo"
  | "entregado";

export type RutaProduccion = "R1" | "R2" | "R3" | "R4";

export type PrioridadPedido = "normal" | "urgente";

export type TipoDescuento = "porcentaje" | "monto_fijo";

export type AlcanceDescuento = "producto" | "categoria";

export interface Descuento {
  id: string;
  nombre: string;
  tipo: TipoDescuento;
  valor: number;
  alcance: AlcanceDescuento;
  producto_id: string | null;
  categoria_id: string | null;
  fecha_inicio: string;
  fecha_fin: string;
  activo: boolean;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type TipoComentario = "comentario" | "incidencia";

export type Rol =
  | "mostrador"
  | "diseno"
  | "impresion"
  | "laminado"
  | "montaje"
  | "books"
  | "bastidores"
  | "marcos"
  | "taller"
  | "corte"
  | "admin"
  | "superadmin"
  | "contador";

export interface Atributo {
  id: string;
  nombre: string;
  activo: boolean;
}

export interface AtributoValor {
  id: string;
  atributo_id: string;
  valor: string;
}

export interface ProductoHistorial {
  id: string;
  nombre: string;
  atributos: Record<string, string>;
  veces_usado: number;
  ultimo_uso: string;
}

export interface Categoria {
  id: string;
  nombre: string;
  orden: number;
  activo: boolean;
}

export interface Producto {
  id: string;
  categoria_id: string;
  nombre: string;
  ruta: RutaProduccion;
  orden: number;
  activo: boolean;
}

export interface ProductoAtributo {
  id: string;
  producto_id: string;
  atributo_id: string;
  orden: number;
  requerido: boolean;
  afecta_precio: boolean;
}

export interface ProductoAtributoValor {
  id: string;
  producto_atributo_id: string;
  valor_id: string;
  orden: number;
}

export interface ProductoPrecio {
  id: string;
  producto_id: string;
  valores_ids: string[];
  precio: number;
  activo: boolean;
}

export interface ProductoPrecioHistorial {
  id: string;
  producto_id: string;
  valores_ids: string[];
  precio_anterior: number | null;
  precio_nuevo: number | null;
  usuario_id: string | null;
  created_at: string;
}

export interface ProductoConAtributos extends Producto {
  atributos: (Atributo & { valores: AtributoValor[]; afecta_precio: boolean })[];
  categoria_nombre: string;
  precios: ProductoPrecio[];
}

export interface Sucursal {
  id: string;
  nombre: string;
  codigo: string;
}

export interface Marca {
  id: string;
  nombre: string;
  codigo: string;
}

export interface EntidadEmisora {
  id: string;
  codigo: string;
  nombre_comercial: string;
  razon_social: string;
  rfc: string;
  regimen_fiscal: string;
  direccion: string;
  telefonos: string | null;
  email: string | null;
  sitio_web: string | null;
  logo_url: string | null;
  marca_id: string | null;
  sucursal_id: string | null;
  cp_expedicion: string;
  serie_factura: string | null;
  facturacion_key: string;
  activo: boolean;
  orden: number;
  created_at?: string;
  updated_at?: string;
}

export interface Profile {
  id: string;
  rol: Rol;
  nombre: string;
  marca_id?: string | null;
  sucursal_id?: string | null;
  entidad_emisora_id?: string | null;
  created_at: string;
}

export interface Cliente {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  notas?: string | null;
  rfc?: string | null;
  last_order_at?: string | null;
  pedidos_count?: number;
  total_gastado?: number;
  created_at?: string;
  updated_at?: string;
}

export interface Pedido {
  id: string;
  cajero_id: string | null;
  vendedor_nombre?: string | null;
  cliente_id?: string | null;
  cliente_nombre: string;
  cliente_telefono: string | null;
  fecha_recepcion: string;
  hora_recepcion: string;
  fecha_entrega: string;
  hora_entrega: string;
  requiere_correccion: boolean;
  estado: EstadoPedido;
  area_actual: AreaProduccion;
  ruta: RutaProduccion | null;
  area_destino: AreaProduccion | null;
  subtotal: number;
  anticipo: number;
  total: number;
  iva_tasa?: number | null;
  iva_monto?: number | null;
  subtotal_neto?: number | null;
  metodo_pago: MetodoPago;
  numero_pedido?: string | null;
  cliente_email?: string | null;
  requiere_factura?: boolean | null;
  cliente_rfc?: string | null;
  cliente_razon_social?: string | null;
  cliente_regimen_fiscal?: string | null;
  cliente_uso_cfdi?: string | null;
  cliente_cp_fiscal?: string | null;
  factura_email_enviado?: string | null;
  factura_numero?: string | null;
  factura_uuid?: string | null;
  factura_xml_url?: string | null;
  factura_pdf_url?: string | null;
  factura_estado?: string | null;
  factura_error?: string | null;
  factura_fecha?: string | null;
  factura_cancelacion_motivo?: string | null;
  factura_cancelacion_fecha?: string | null;
  factura_cancelacion_acuse?: string | null;
  factura_serie?: string | null;
  factura_folio?: string | null;
  factura_procesando_desde?: string | null;
  factura_anterior_uuid?: string | null;
  factura_anterior_serie?: string | null;
  factura_anterior_folio?: string | null;
  factura_global_id?: string | null;
  factura_global_incluida_en?: string | null;
  fecha_pago_total?: string | null;
  sucursal_id?: string | null;
  marca_id?: string | null;
  entidad_emisora_id?: string | null;
  prioridad?: PrioridadPedido | null;
  asignado_a?: string | null;
  motivo_correccion?: string | null;
  notas?: string | null;
  orden_manual?: number | null;
  saldo_cobrado?: boolean | null;
  saldo_metodo_pago?: MetodoPago | null;
  saldo_cobrado_en?: string | null;
  saldo_cobrado_por?: string | null;
  motivo_cancelacion?: string | null;
  cancelacion_notas?: string | null;
  cancelado_por?: string | null;
  cancelado_en?: string | null;
  reembolso_estado?: "no_aplica" | "pendiente" | "realizado" | null;
  reembolso_monto?: number | null;
  reembolso_metodo?: MetodoPago | null;
  reembolso_realizado_por?: string | null;
  reembolso_realizado_en?: string | null;
  created_at: string;
  updated_at: string;
  detalle_pedidos?: DetallePedido[];
  pagos_pedido?: PagoPedido[];
}

export interface PedidoComentario {
  id: string;
  pedido_id: string;
  autor_id: string | null;
  tipo: TipoComentario;
  texto: string;
  foto_url: string | null;
  created_at: string;
}

export interface DetallePedido {
  id: string;
  pedido_id: string;
  producto_nombre: string;
  cantidad: number;
  precio_unitario: number;
  precio_lista?: number | null;
  descuento_id?: string | null;
  descuento_nombre?: string | null;
  descuento_tipo?: TipoDescuento | null;
  descuento_valor?: number | null;
  descuento_monto?: number | null;
  importe_linea: number;
  atributos: Record<string, string>;
  categoria_id?: string | null;
  producto_id?: string | null;
}

export interface LineaPedidoDraft {
  id: string;
  producto_nombre: string;
  cantidad: number;
  precio_unitario: number;
  precio_lista?: number | null;
  descuento_id?: string | null;
  descuento_nombre?: string | null;
  descuento_tipo?: TipoDescuento | null;
  descuento_valor?: number | null;
  descuento_monto?: number | null;
  atributos: Record<string, string>;
  valores_ids?: string[] | null;
  ruta: RutaProduccion;
  categoria_id?: string | null;
  producto_id?: string | null;
}

export interface FacturaGlobal {
  id: string;
  periodo: string;
  fecha_desde: string;
  fecha_hasta: string;
  entidad_emisora_id?: string | null;
  folio: string | null;
  serie: string | null;
  uuid: string | null;
  xml_url: string | null;
  pdf_url: string | null;
  estado: string;
  error: string | null;
  subtotal: number | null;
  iva: number | null;
  total: number | null;
  pedidos_count: number | null;
  cancelacion_motivo?: string | null;
  cancelacion_fecha?: string | null;
  cancelacion_acuse?: string | null;
  cancelacion_pendiente_desde?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ClienteFiscal {
  id: string;
  rfc: string;
  razon_social: string;
  regimen_fiscal: string | null;
  uso_cfdi: string | null;
  cp_fiscal: string | null;
  email: string | null;
  telefono: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface DatosFiscalesPedido {
  requiere_factura?: boolean;
  cliente_rfc?: string;
  cliente_razon_social?: string;
  cliente_regimen_fiscal?: string;
  cliente_uso_cfdi?: string;
  cliente_cp_fiscal?: string;
}

export interface PedidoDraft extends DatosFiscalesPedido {
  cliente_nombre: string;
  cliente_telefono: string;
  cliente_email?: string;
  fecha_recepcion?: string;
  hora_recepcion?: string;
  fecha_entrega: string;
  hora_entrega: string;
  requiere_correccion: boolean;
  lineas: LineaPedidoDraft[];
  subtotal: number;
  anticipo: number;
  total: number;
  metodo_pago: MetodoPago;
  pagos_anticipo?: PagoDraft[];
  ruta: RutaProduccion;
  sucursal_id: string;
  marca_id: string;
  entidad_emisora_id?: string;
}

export type TipoMovimientoCaja = "gasto" | "retiro" | "ingreso";

export interface GastoCaja {
  id: string;
  sucursal_id: string;
  marca_id: string | null;
  concepto: string;
  categoria: string | null;
  monto: number;
  fecha: string;
  tipo: TipoMovimientoCaja;
  registrado_por: string | null;
  registrado_por_nombre?: string | null;
  created_at: string;
  anulado: boolean;
  anulado_por?: string | null;
  anulado_en?: string | null;
}

export interface CajaSesion {
  id: string;
  sucursal_id: string;
  fecha: string;
  fondo_inicial: number;
  efectivo_contado: number | null;
  estado: "abierta" | "cerrada";
  abierta_por: string | null;
  abierta_en: string;
  cerrada_por: string | null;
  cerrada_en: string | null;
  notas: string | null;
}

export type EstadoCorteCaja = "sin_abrir" | "abierta" | "cerrada";

export interface CorteCaja {
  sucursal_id: string;
  fecha: string;
  fondo_inicial: number;
  efectivo_cobrado: number;
  efectivo_cancelados: number;
  ingresos: number;
  gastos: number;
  retiros: number;
  reembolsos_efectivo: number;
  reembolsos_sin_metodo: number;
  efectivo_esperado: number;
  efectivo_contado: number | null;
  diferencia: number | null;
  estado: EstadoCorteCaja;
  abierta_por_nombre: string | null;
  cerrada_por_nombre: string | null;
  abierta_en: string | null;
  cerrada_en: string | null;
}

export interface ResumenEfectivoSucursal {
  sucursal_id: string;
  efectivo_cobrado: number;
  efectivo_cancelados: number;
  ingresos: number;
  gastos: number;
  retiros: number;
  reembolsos_efectivo: number;
  reembolsos_sin_metodo: number;
  neto: number;
}

export interface ProductionArea {
  id: string;
  nombre: string;
  color: string;
  orden: number;
}

export interface WorkflowRoute {
  id: string;
  from_area: string;
  to_area: string;
  ruta: string;
  multiple: boolean;
}

export interface PedidoMovimiento {
  id: string;
  pedido_id: string;
  from_area: string | null;
  to_area: string;
  operador_id: string | null;
  created_at: string;
}
