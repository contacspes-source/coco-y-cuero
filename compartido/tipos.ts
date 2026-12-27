/**
 * Tipos del dominio. Los usan las tres capas, por eso viven aquí y no
 * en ninguna de ellas. No contienen lógica.
 */
import type { TarjetaSellos } from "./lealtad";

export type ClaveCategoria = "arabes" | "nicho" | "disenador";
/** "Body mist" es el agua corporal (más ligera que una colonia); se vende por botella, igual que un perfume. */
export type TipoPerfume = "EDT" | "EDP" | "Parfum" | "Extrait" | "Colonia" | "Body mist";
export const TIPOS_PERFUME: readonly TipoPerfume[] = ["EDT", "EDP", "Parfum", "Extrait", "Colonia", "Body mist"];

export interface Opcion {
  id: number;
  clave: string;
  nombre: string;
}

export interface Nota {
  id: number;
  nombre: string;
  familia: string | null;
}

export interface Catalogos {
  generos: Opcion[];
  categorias: Opcion[];
  marcas: string[];
  notas: Nota[];
}

export interface Presentacion {
  id: number;
  ml: number;
  precioVenta: number;
  /** null si todavía no se registra costo de proveedor */
  costo: number | null;
  /** piezas en existencia; null o ausente = sobre pedido (no se lleva inventario) */
  existencia?: number | null;
}

export interface Perfume {
  id: number;
  marca: string;
  nombre: string;
  tipo: TipoPerfume;
  generoId: number;
  categoriaId: number;
  imagenUrl: string | null;
  publicado: boolean;
  presentaciones: Presentacion[];
  notas: number[];
  descripcion: string | null;
  actualizadoEn: string;
}

/** Lo que edita el formulario. Sin id = perfume nuevo. */
export interface PerfumeEditable {
  id?: number;
  marca: string;
  nombre: string;
  tipo: TipoPerfume;
  generoId: number;
  categoriaId: number;
  imagenUrl: string | null;
  publicado: boolean;
  presentaciones: PresentacionEditable[];
  notas: number[];
  descripcion: string | null;
}

export interface PresentacionEditable {
  id?: number;
  ml: number;
  precioVenta: number;
  costo: number | null;
}

/** null = dejar de llevar inventario (sobre pedido). */
export interface CambioDeExistencia {
  presentacionId: number;
  piezas: number | null;
}

/** Por qué cambió el inventario (columna motivo de existencia_movimiento). */
export type MotivoMovimiento = "ajuste" | "venta" | "decant" | "compra" | "alta" | "baja" | "correccion";

/** Una entrada o salida del inventario (migraciones 020, 022 y 032). */
export interface MovimientoExistencia {
  id: number;
  presentacionId: number;
  /** +3 entraron, −1 salió */
  cambio: number;
  /** piezas que quedaron después */
  queda: number;
  motivo: MotivoMovimiento;
  /** detalle de altas, bajas y ajustes a mano (migración 032) */
  razon: string | null;
  nota: string | null;
  /** si es corrección: el movimiento que corrige */
  corrigeId: number | null;
  pedidoId: number | null;
  compraId: number | null;
  creadoEn: string;
}

/** Alta y baja: cuántas piezas entran o salen. Ajuste: el número exacto (null = sobre pedido). */
export interface NuevoMovimientoExistencia {
  presentacionId: number;
  tipo: "alta" | "baja" | "ajuste";
  piezas: number | null;
  razon: string | null;
  nota: string | null;
}

export interface CambioDePrecio {
  presentacionId: number;
  precioVenta: number;
}

export type Rol = "admin" | "cliente";

export interface Usuario {
  id: string;
  correo: string;
}

// ------------------------------------------------------------------
// Sitio público (vista catalogo_publico: sin costos)
// ------------------------------------------------------------------

export interface NotaPublica {
  nota: string;
  familia: string | null;
  /** lugar del acorde: 1 = el que más se siente; null = sin orden registrado (047) */
  fuerza?: number | null;
  /** clave de su familia y subfamilia en «Encuentra tu aroma» (047) */
  aroma?: string | null;
  subaroma?: string | null;
}

export interface PerfumePublico {
  id: number;
  marca: string;
  nombre: string;
  tipo: TipoPerfume;
  /** "caballero" | "dama" | "unisex" */
  genero: string;
  categoria: ClaveCategoria;
  imagenUrl: string | null;
  descripcion: string | null;
  /** id null solo en respaldos viejos, que no lo traían.
   *  piezas: en existencia; null = sobre pedido (no se lleva inventario). */
  presentaciones: { id: number | null; ml: number; precio: number; piezas?: number | null }[];
  notas: NotaPublica[];
  /** Tamaños de decant (ml) listos hoy: hay frasco abierto con esos ml.
   *  [] = sin frasco abierto; null/ausente = no se sabe (respaldo o
   *  base sin la migración 033). */
  decants?: number[] | null;
  /** Perfume oculto (colección, probador) con frasco abierto: en la página
   *  solo se vende en decant. No trae presentaciones (ni precio de botella). */
  soloDecant?: boolean;
  /** Precios de decant que manda la base (solo para soloDecant). */
  decantPrecios?: { ml: number; precio: number }[] | null;
  /** Familias que Jorge fijó a mano; vacío = las decide la clasificación (047). */
  familiasManuales?: { clave: string; papel: "principal" | "secundaria" }[];
}

// ------------------------------------------------------------------
// Ventas (panel): clientes y pedidos
// ------------------------------------------------------------------

export type EstadoPedido = "consultado" | "apartado" | "comprado" | "entregado" | "cancelado";

/** Lo que pasó al unir dos expedientes de la misma persona. */
export interface UnionDeClientes {
  pedidos: number;
  cotizaciones: number;
  boletos: number;
  /** la cuenta de la página pasó al expediente que queda */
  pasoCuenta: boolean;
}

export interface ClienteAdmin {
  id: number;
  numeroCliente: number;
  nombre: string;
  telefono: string | null;
  direccion: string | null;
  ciudad: string | null;
  canal: string | null;
  /** Solo con canal "Otro": dónde o con quién nos conoció. */
  canalDetalle: string | null;
  correo: string | null;
  rol: Rol;
  conCuenta: boolean;
  /** false = dado de baja (baja lógica: conserva pedidos e historial). */
  activo: boolean;
  bajaEn: string | null;
  creadoEn: string;
  pedidos: number;
  pedidosActivos: number;
  totalEntregado: number;
  /** Compras entregadas. null = la base todavía no lo manda (migración 035 sin aplicar). */
  entregados: number | null;
  /** Fecha de la primera y la última entrega. null = sin compras o sin migración 035. */
  primeraCompra: string | null;
  ultimaCompra: string | null;
  /** Lo que le falta pagar de pedidos apartados, comprados o entregados. null = sin migración 035. */
  saldo: number | null;
}

/** Nota interna de un cliente. `disponible: false` = falta la tabla (migración 035). */
export interface NotaDeCliente {
  disponible: boolean;
  nota: string;
  actualizadoEn: string | null;
}

export interface ClienteEditable {
  id?: number;
  nombre: string;
  telefono: string;
  direccion: string;
  ciudad: string;
  canalId: number | null;
}

export interface PedidoAdmin {
  id: number;
  estado: EstadoPedido;
  precioPactado: number;
  /** Lo que se descontó del precio de lista (10 % de bienvenida). */
  descuento: number;
  anticipo: number;
  saldo: number;
  ciudadEntrega: string | null;
  /** Solo en envíos por paquetería a otra ciudad. */
  direccionEnvio: string | null;
  /** Lo que realmente pagaste por él (solo admin). null = aún no se compra. */
  costoReal: number | null;
  /** "catalogo" = se tomó solo al marcar comprado; "manual" = lo corregiste tú. */
  costoOrigen: "catalogo" | "manual" | null;
  notas: string | null;
  notaInterna: string | null;
  creadoEn: string;
  actualizadoEn: string;
  clienteId: number;
  numeroCliente: number | null;
  clienteNombre: string | null;
  clienteTelefono: string | null;
  presentacionId: number;
  ml: number | null;
  perfumeId: number | null;
  perfume: string | null;
  marca: string | null;
  imagenUrl: string | null;
  historial: { estado: EstadoPedido; fecha: string }[];
  /** Cobros registrados (solo admin). Su suma es `anticipo`. */
  pagos: PagoPedido[];
  /** ml del decant; null = perfume completo. Si es decant, `ml` ya trae estos ml. */
  decantMl: number | null;
}

export type FormaPago = "efectivo" | "transferencia" | "tarjeta" | "deposito" | "otro";

export interface PagoPedido {
  id: number;
  monto: number;
  forma: FormaPago;
  nota: string | null;
  fecha: string;
}

/** Cómo llega el pedido al registrarlo en el panel. */
/** "fiado": se lo llevó y paga después (queda Entregado con saldo). */
export type PagoInicial = "nada" | "anticipo" | "completo" | "venta-directa" | "fiado";

export interface NuevoPedido {
  clienteId: number | null;
  presentacionId: number | null;
  /** Precio de catálogo antes del descuento. */
  precioLista: number;
  /** Pesos que se descuentan (p. ej. 10 % de bienvenida). */
  descuento: number;
  pagoInicial: PagoInicial;
  /** Cuenta con pagoInicial = "anticipo" o "fiado" (lo que dejó a cuenta). */
  anticipo: number;
  formaPago: FormaPago | null;
  ciudadEntrega: string;
  notas: string;
  notaInterna: string;
  /** ml del decant si el pedido es de un decant; sin definir o null = frasco completo. */
  decantMl?: number | null;
}

export interface CambiosDePedido {
  estado?: EstadoPedido;
  /** Precio final (ya con descuento). */
  precioPactado?: number;
  descuento?: number;
  ciudadEntrega?: string | null;
  notas?: string | null;
}

// ------------------------------------------------------------------
// Reportes (incremento 5). Lo calcula la base en reporte_ventas().
// ------------------------------------------------------------------

export interface ResumenVentas {
  /** pedidos entregados en el periodo */
  ventas: number;
  ingresos: number;
  costo: number;
  margen: number;
  descuentos: number;
  /** cuántas ventas usan costo de catálogo por no tener costo real */
  costoEstimado: number;
}

export interface FilaReporte {
  nombre: string;
  ventas: number;
  ingresos: number;
  margen: number | null;
}

/** todo, solo perfumes completos (frascos) o solo decants (migración 024) */
export type TipoReporte = "todo" | "frascos" | "decants";

export interface Reporte {
  desde: string;
  hasta: string;
  tipo: TipoReporte;
  /** frascos y decants por separado. null si falta la migración 024 */
  porTipo: { frascos: ResumenVentas; decants: ResumenVentas } | null;
  /** lo propio de los decants del periodo */
  decants: {
    ml: number;
    porTamano: { ml: number; ventas: number; ingresos: number; margen: number }[];
    porDia: { fecha: string; ventas: number; ml: number; ingresos: number; margen: number }[];
  } | null;
  resumen: ResumenVentas;
  /** el periodo anterior del mismo largo, para comparar */
  anterior: ResumenVentas;
  porMes: { mes: string; ventas: number; ingresos: number; margen: number }[];
  topPerfumes: (FilaReporte & { perfumeId: number; marca: string })[];
  porCategoria: FilaReporte[];
  porGenero: FilaReporte[];
  porCiudad: FilaReporte[];
  porCanal: { nombre: string; clientesNuevos: number; ventas: number; ingresos: number }[];
  clientes: { nuevos: number; compradores: number; recurrentes: number };
  embudo: { creados: number; consultado: number; apartado: number; comprado: number; entregado: number; cancelado: number };
  /** foto de hoy, sin importar el periodo */
  /** fiado: saldo de ventas ya entregadas; deudores: cuántos clientes lo deben */
  pendiente: { enCurso: number; porCobrar: number; anticipos: number; invertido: number; fiado: number; deudores: number };
}

// ------------------------------------------------------------------
// Compras de mercancía y gastos operativos (migración 022). Solo admin.
// ------------------------------------------------------------------

export type CategoriaGasto = "transporte" | "decants" | "material" | "mano_obra" | "publicidad" | "envios" | "otro";

export interface Gasto {
  id: number;
  /** "AAAA-MM-DD" */
  fecha: string;
  categoria: CategoriaGasto;
  concepto: string;
  monto: number;
  forma: FormaPago | null;
}

export interface NuevoGasto {
  fecha: string;
  categoria: CategoriaGasto | null;
  concepto: string;
  monto: number;
  forma: FormaPago | null;
}

export interface RenglonCompra {
  presentacionId: number;
  piezas: number;
  /** costo por pieza */
  costo: number;
}

export interface NuevaCompra {
  fecha: string;
  proveedor: string;
  notas: string;
  renglones: RenglonCompra[];
  /** guardar el costo de cada pieza como costo nuevo del catálogo */
  actualizarCosto: boolean;
}

export interface Compra {
  id: number;
  fecha: string;
  proveedor: string | null;
  notas: string | null;
  total: number;
  piezas: number;
  renglones: (RenglonCompra & { perfume: string; ml: number | null })[];
}

export interface ResumenGastos {
  total: number;
  porCategoria: { categoria: CategoriaGasto; total: number; gastos: number }[];
  compras: { compras: number; total: number; piezas: number };
}

// ------------------------------------------------------------------
// Decants (solo admin)
// ------------------------------------------------------------------

export interface TamanoDecant {
  ml: number;
  /** pesos que se suman al precio por ml del frasco (10 = +$10 por decant) */
  extra: number;
  /** lo que te cuesta el atomizador vacío */
  costoEnvase: number;
  activo: boolean;
}

/** Precio fijo de un perfume en un tamaño (si no, se usa el sugerido). */
export interface PrecioDecant {
  perfumeId: number;
  ml: number;
  precio: number;
}

/** Frasco abierto para sacar decants. */
export interface FrascoDecant {
  id: number;
  presentacionId: number;
  mlInicial: number;
  mlRestante: number;
  /** lo que costó el frasco completo */
  costo: number;
  abiertoEn: string;
  /** de tu colección sin saber cuántos ml tiene: se vende sin tope hasta que se acabe */
  sinMedir: boolean;
  /** ml que ya salieron en decants */
  mlVendido: number;
}

export interface DatosDecants {
  tamanos: TamanoDecant[];
  precios: PrecioDecant[];
  frascos: FrascoDecant[];
  /** ids de los perfumes de tu colección (Decants → Mi colección) */
  coleccion?: number[];
  /** perfumeId → nombre que sale en la etiqueta (compartido entre aparatos) */
  nombresEtiqueta?: Record<string, string>;
  /** false = falta aplicar la migración 028: la colección se adivina y los nombres viven en cada aparato */
  conColeccion?: boolean;
}

export interface NuevaVentaDecant {
  clienteId: number | null;
  presentacionId: number | null;
  ml: number;
  precioLista: number;
  descuento: number;
  /** "pagado" = se lo llevó y pagó; "fiado" = se lo llevó y debe */
  pago: "pagado" | "fiado";
  /** lo que dejó a cuenta si es fiado */
  abono: number;
  formaPago: FormaPago | null;
  notaInterna: string;
  /** guardar este precio para el perfume y tamaño */
  recordarPrecio: boolean;
}

/** Un decant dentro de una venta de varios. */
export interface LineaDecant {
  presentacionId: number;
  ml: number;
  precioLista: number;
  descuento: number;
  recordarPrecio: boolean;
}

/** Varios decants para el mismo cliente, con un solo cobro. */
export interface NuevaVentaDecants {
  clienteId: number | null;
  lineas: LineaDecant[];
  pago: "pagado" | "fiado";
  /** lo que dejó a cuenta si es fiado (del total) */
  abono: number;
  formaPago: FormaPago | null;
  notaInterna: string;
}

// ------------------------------------------------------------- rifas
export type EstadoRifa = "abierta" | "sorteada" | "cancelada";

export interface Rifa {
  id: number;
  nombre: string;
  premio: string;
  /** perfume del catálogo que se rifa (opcional) */
  presentacionId: number | null;
  costoPremio: number;
  precioBoleto: number;
  /** boletos del 1 al N */
  boletos: number;
  /** "AAAA-MM-DD" o null */
  fechaSorteo: string | null;
  notas: string | null;
  estado: EstadoRifa;
  ganador: number | null;
  sorteadaEn: string | null;
  creadaEn: string;
  /** "decant" / "frasco" / "body_mist": cada venta de ese tipo le da un boleto al cliente. null = boletos que se venden. */
  automatica: TipoRifaAutomatica | null;
  canceladaEn: string | null;
  cancelacionMotivo: string | null;
  /** guardada fuera de la lista (sorteada o cancelada) */
  archivadaEn: string | null;
  /** tú marcas cuándo le avisaste; abrir WhatsApp no cuenta */
  ganadorAvisadoEn: string | null;
  premioEntregadoEn: string | null;
}

/** Acta de un sorteo: la escribe la base y no se edita. */
export interface ActaSorteo {
  rifaId: number;
  modalidad: "azar" | "externo";
  numero: number;
  ganador: string;
  telefono: string | null;
  premio: string;
  rifa: string;
  boletos: number;
  participantes: { numero: number; nombre: string }[];
  fuera: { numero: number; nombre: string; motivo: "sin_pagar" | "sin_entregar" | "cancelada" }[];
  /** al azar: con esto se puede repetir la cuenta */
  semilla: string | null;
  /** por fuera: de dónde salió el número */
  evidencia: string | null;
  sorteadoEn: string;
  hechoPor: string | null;
}

/** Un renglón de la bitácora de una rifa. */
export interface EventoRifa {
  id: number;
  tipo: string;
  numero: number | null;
  nombre: string | null;
  motivo: string | null;
  creadoEn: string;
}

export type TipoRifaAutomatica = "decant" | "frasco" | "body_mist";

/** Qué pasó al pedir el boleto de una venta. */
export type BoletoDeVenta =
  | { motivo: "boleto" | "ya_tenia"; rifaId: number; rifa: string; premio: string; numero: number; boletos: number; libres: number; /** la rifa que recibe las ventas cuando esta se llena */ siguiente: string | null }
  | { motivo: "llena"; rifaId: number; rifa: string }
  /** no_participa: el cliente no quiso. ya_participo: esa venta ya dio su boleto en otra rifa. regalo: decant de la tarjeta de sellos. */
  | { motivo: "sin_rifa" | "mostrador" | "cancelada" | "no_participa" | "ya_participo" | "regalo" };

/** id null = nueva. */
export type RifaEditable = Omit<Rifa, "id" | "estado" | "ganador" | "sorteadaEn" | "creadaEn" | "canceladaEn" | "cancelacionMotivo" | "archivadaEn" | "ganadorAvisadoEn" | "premioEntregadoEn"> & { id: number | null };

export interface BoletoRifa {
  rifaId: number;
  numero: number;
  nombre: string;
  telefono: string | null;
  pagado: boolean;
  apartadoEn: string;
  pagadoEn: string | null;
  /** la venta que le dio este boleto (rifas automáticas) */
  pedidoId: number | null;
  /** solo en los apartados a mano que ligaste a un cliente; con venta, su cliente es el de la venta */
  clienteId: number | null;
}

/** Los que salen desde una rifa (049). */
export type TipoMensajeRifa = "confirmacion" | "recordatorio_pago" | "aviso_sorteo" | "ganador" | "seguimiento" | "cuenta";
/** Los de Clientes → Seguimiento (050). La invitación a la cuenta sale desde los dos lados. */
export type TipoSeguimiento = "vence" | "regalo" | "caducan" | "poco" | "cuenta" | "compra" | "volver";
export type TipoMensaje = TipoMensajeRifa | TipoSeguimiento;
/** preparado = se abrió WhatsApp; enviado = tú lo confirmaste */
export type EstadoMensaje = "preparado" | "enviado" | "descartado";

/** A quién conviene escribirle hoy. Cada motivo trae solo sus datos. */
export interface SeguimientoPendiente {
  clienteId: number;
  tipo: TipoSeguimiento;
  clave: string;
  datos: {
    valor?: number;
    venceEn?: string;
    sellos?: number;
    meta?: number;
    caducanEn?: string;
    regalos?: number;
    /** invitaciones a la cuenta que ya se le enviaron */
    veces?: number;
    perfume?: string;
    decantMl?: number;
    entregadoEn?: string;
  };
}

export interface Mensaje {
  id: number;
  clienteId: number | null;
  rifaId: number | null;
  tipo: TipoMensaje;
  /** Solo en seguimiento: a qué se refiere ("regalo:1", "compra:88"). null = de una rifa. */
  clave: string | null;
  telefono: string;
  texto: string;
  estado: EstadoMensaje;
  preparadoEn: string;
  enviadoEn: string | null;
}

export type TipoPermiso = "avisos" | "promociones";

/** Cada respuesta del cliente es un renglón; vale el último. */
export interface Permiso {
  id: number;
  clienteId: number;
  tipo: TipoPermiso;
  acepta: boolean;
  como: string;
  creadoEn: string;
}

export interface MensajesYPermisos {
  mensajes: Mensaje[];
  permisos: Permiso[];
}

/** Lo que se compró en la venta que dio un boleto: para identificarlo en la rifa. */
export type CompraDeBoleto = Pick<PedidoAdmin, "id" | "clienteId" | "estado" | "precioPactado" | "saldo" | "marca" | "perfume" | "ml" | "decantMl" | "imagenUrl" | "creadoEn">;

export interface DatosRifas {
  rifas: Rifa[];
  boletos: BoletoRifa[];
}

// ------------------------------------------------------------------
// Pedidos: consulta por páginas en el servidor (el panel ya no baja
// todos los pedidos para pintar la lista).
// ------------------------------------------------------------------

/** "activos" = solicitados, apartados y comprados. */
export type VistaDePedidos = "activos" | EstadoPedido | "todos";
export type PagoDePedidos = "todos" | "pagados" | "con-saldo";
export type OrdenDePedidos = "recientes" | "antiguos" | "precio" | "saldo";

export interface FiltroPedidos {
  vista: VistaDePedidos;
  /** palabras ya separadas; cada una debe aparecer en cliente, teléfono, marca o perfume (o ser el número) */
  palabras: string[];
  /** "AAAA-MM-DD", día de México en que se registró. null = sin límite */
  desde: string | null;
  hasta: string | null;
  pago: PagoDePedidos;
  /** solo pedidos con al menos un pago de esa forma */
  forma: FormaPago | null;
  clienteId: number | null;
  orden: OrdenDePedidos;
}

export interface PaginaDePedidos {
  filas: PedidoAdmin[];
  /** cuántos pedidos cumplen el filtro en total (no solo esta página) */
  total: number;
  /** el filtro por forma de pago solo alcanzó a revisar los pagos más recientes */
  parcial: boolean;
}

/** Lo mínimo de un pedido para los contadores de arriba de la lista. */
export interface PedidoLigero {
  id: number;
  estado: EstadoPedido;
  precioPactado: number;
  anticipo: number;
  saldo: number;
  clienteId: number;
}

export interface PedidosPendientes {
  /** en curso (solicitado, apartado, comprado) y entregados que aún deben */
  abiertos: PedidoLigero[];
  entregados: number;
  cancelados: number;
}

/**
 * Una venta entregada, con lo mínimo para analizarla (por día, por
 * producto, por marca). La fecha es el día de México en que se entregó,
 * igual que en reporte_ventas().
 */
export interface VentaLigera {
  pedidoId: number;
  /** "AAAA-MM-DD" */
  fecha: string;
  precio: number;
  descuento: number;
  presentacionId: number;
  /** null = frasco completo */
  decantMl: number | null;
  clienteId: number;
  /** costo registrado en el pedido; null = se estima con el del catálogo */
  costoReal: number | null;
}

/** La tarjeta de sellos de un cliente, como la ve el panel (migración 040). */
export interface TarjetaDeCliente {
  clienteId: number;
  tarjeta: TarjetaSellos;
  /** cómo quedaría si abriera su cuenta hoy (igual a `tarjeta` si ya la tiene) */
  alAbrir: TarjetaSellos;
  padrinoId: number | null;
  padrino: string | null;
  invitados: number;
}

export interface UsoDeRegalo {
  clienteId: number;
  presentacionId: number;
  ml: number;
  precioLista: number;
  /** cómo pagó la diferencia; null si el regalo lo cubre completo */
  forma: FormaPago | null;
}

/** Una venta entregada que se devolvió. */
export interface Devolucion {
  motivo: string;
  reembolso: number;
  /** la botella volvió al inventario */
  reingreso: boolean;
  creadoEn: string;
}

/** Libro del Círculo contra la tarjeta de sellos de un cliente. */
export interface ComparacionDeLibro {
  clienteId: number;
  sellosTarjeta: number;
  sellosLibro: number;
  regalosTarjeta: string;
  regalosLibro: string;
  coincide: boolean;
}
