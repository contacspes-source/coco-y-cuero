/**
 * Tipos de Cotizaciones y preventa: precios especiales de varios
 * perfumes para una persona, que si acepta se vuelve preventa
 * (anticipo → pedido al proveedor → llega → se entrega).
 */

export type EstadoCotizacion = "cotizada" | "aceptada" | "anticipo" | "pedida" | "recibida" | "entregada" | "cancelada";

export type FormaPagoPreventa = "efectivo" | "transferencia" | "tarjeta" | "deposito" | "otro";

export interface ProductoCotizado {
  /** presentación del catálogo (null si después se borró el perfume) */
  presentacionId: number | null;
  /** "Lattafa Khamrah 100 ml", tal como estaba al cotizar */
  descripcion: string;
  /** precio de la página al cotizar */
  precioLista: number;
  /** tu costo al cotizar (null si no lo tenías) */
  costo: number | null;
  /** precio por pieza que le das a esta persona */
  precio: number;
  cantidad: number;
}

export interface PagoPreventa {
  id: number;
  monto: number;
  forma: FormaPagoPreventa;
  nota: string | null;
  creadoEn: string;
}

export interface EventoCotizacion {
  estado: EstadoCotizacion;
  creadoEn: string;
}

export interface Cotizacion {
  id: number;
  clienteId: number;
  /** % de descuento general sobre el precio de la página */
  descuentoPct: number;
  /** % del total que se cobra para apartar/pedir */
  anticipoPct: number;
  /** "AAAA-MM-DD" */
  vigencia: string | null;
  entregaEstimada: string | null;
  estado: EstadoCotizacion;
  notas: string | null;
  /** ventas registradas al entregar (una pieza por pedido) */
  pedidos: number[];
  creadaEn: string;
  actualizadaEn: string;
  productos: ProductoCotizado[];
  pagos: PagoPreventa[];
  eventos: EventoCotizacion[];
}

/** Lo que se manda a guardar (nueva: id null). */
export interface CotizacionEditable {
  id: number | null;
  clienteId: number | null;
  descuentoPct: number;
  anticipoPct: number;
  vigencia: string | null;
  entregaEstimada: string | null;
  notas: string | null;
  productos: ProductoCotizado[];
}

/** Lo que se puede cambiar al mover la cotización de estado. */
export interface CambioDeEstado {
  estado: EstadoCotizacion;
  entregaEstimada?: string | null;
  pedidos?: number[];
}
