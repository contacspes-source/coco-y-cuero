/**
 * Lo que la capa de datos promete a la de negocio. La capa de negocio
 * depende de estas interfaces, no de Supabase; por eso en las pruebas
 * se le puede pasar un repositorio falso en memoria.
 */
import type {
  ComparacionDeLibro,
  Devolucion,
  TarjetaDeCliente,
  UsoDeRegalo,
  NotaDeCliente,
  UnionDeClientes,
  CambioDeExistencia,
  CambioDePrecio,
  CambiosDePedido,
  Catalogos,
  Compra,
  Gasto,
  NuevaCompra,
  NuevoGasto,
  ResumenGastos,
  DatosDecants,
  DatosRifas,
  RifaEditable,
  FormaPago,
  ClienteAdmin,
  ClienteEditable,
  NuevaVentaDecant,
  NuevaVentaDecants,
  NuevoPedido,
  PedidoAdmin,
  Perfume,
  PerfumeEditable,
  Reporte,
  Rol,
  TipoReporte,
  TamanoDecant,
  Usuario,
  ActaSorteo,
  BoletoDeVenta,
  EventoRifa,
  EstadoMensaje,
  MensajesYPermisos,
  SeguimientoPendiente,
  TipoMensajeRifa,
  TipoPermiso,
  CompraDeBoleto,
  MovimientoExistencia,
  NuevoMovimientoExistencia,
  FiltroPedidos,
  PaginaDePedidos,
  PedidosPendientes,
  VentaLigera,
} from "../../compartido/tipos";
import type { CambioDeEstado, Cotizacion, CotizacionEditable, FormaPagoPreventa } from "../../compartido/preventa";

export interface RepositorioCatalogo {
  cargarCatalogos(): Promise<Catalogos>;
  listarPerfumes(): Promise<Perfume[]>;
  /** Guarda todo el perfume en una transacción. Devuelve su id. */
  guardarPerfume(datos: PerfumeEditable): Promise<number>;
  cambiarPublicado(perfumeId: number, publicado: boolean): Promise<void>;
  /** Borra de verdad; la base lo rechaza si el perfume tiene pedidos. */
  eliminarPerfume(perfumeId: number): Promise<void>;
  /** Cambia solo la foto (para reencuadrar sin tocar lo demás). */
  cambiarFoto(perfumeId: number, url: string): Promise<void>;
  /** Todos o ninguno. Devuelve cuántos precios cambiaron. */
  actualizarPrecios(cambios: CambioDePrecio[]): Promise<number>;
  /** Fija las piezas en existencia. Devuelve cuántas cambiaron. */
  ajustarExistencias(cambios: CambioDeExistencia[]): Promise<number>;
}

export interface RepositorioInventario {
  /** Los más nuevos primero. presentacionId null = de todos los perfumes. */
  listarMovimientos(presentacionId: number | null, limite: number): Promise<MovimientoExistencia[]>;
  /** Alta, baja o ajuste con motivo (migración 032). Devuelve el id del movimiento, o null si no cambió nada. */
  moverExistencia(m: NuevoMovimientoExistencia): Promise<number | null>;
  /** piezas = cuántas eran en realidad (migración 032). */
  corregirMovimiento(movimientoId: number, piezas: number, nota: string | null): Promise<number | null>;
}

export interface RepositorioFotos {
  /** Sube la foto y devuelve su URL pública. */
  subir(archivo: Blob, ruta: string): Promise<string>;
}

/** Logos de marca para las etiquetas: clave de la marca → URL pública. */
export interface RepositorioLogosMarca {
  listar(): Promise<Record<string, string>>;
  /** Sube (o reemplaza) el logo ya en blanco y negro. Devuelve su URL. */
  subir(clave: string, png: Blob): Promise<string>;
  borrar(clave: string): Promise<void>;
}

export type EventoDeSesion = "entro" | "salio" | "recuperar-contrasena";

export interface RepositorioSesion {
  usuarioActual(): Promise<Usuario | null>;
  rolDe(usuario: Usuario): Promise<Rol | null>;
  /** `captcha`: token de Turnstile; Supabase rechaza la llamada sin él. */
  iniciarSesion(correo: string, contrasena: string, captcha: string): Promise<Usuario>;
  cerrarSesion(): Promise<void>;
  enviarCorreoDeRecuperacion(correo: string, volverA: string, captcha: string): Promise<void>;
  cambiarContrasena(nueva: string): Promise<void>;
  alCambiar(escucha: (evento: EventoDeSesion) => void): void;
}

export interface RepositorioVentas {
  listarClientes(): Promise<ClienteAdmin[]>;
  guardarCliente(c: ClienteEditable): Promise<number>;
  canales(): Promise<{ id: number; nombre: string }[]>;
  /** Baja lógica: la base cancela sus solicitudes y lo marca inactivo. */
  darDeBajaCliente(clienteId: number): Promise<void>;
  reactivarCliente(clienteId: number): Promise<void>;
  /** Para siempre, con su cuenta de acceso. Solo dados de baja y sin pedidos. */
  borrarCliente(clienteId: number): Promise<void>;
  /** Une dos expedientes de la misma persona: lo de `sobra` pasa a `queda` y `sobra` se borra (migración 037). */
  unirClientes(sobraId: number, quedaId: number): Promise<UnionDeClientes>;
  /** Nota interna (solo admin). Si la tabla no existe, `disponible` va en false. */
  notaDeCliente(clienteId: number): Promise<NotaDeCliente>;
  guardarNotaDeCliente(clienteId: number, nota: string): Promise<void>;
  /** Código de un solo uso (7 días) para el QR con que el cliente crea o enlaza su cuenta. */
  crearEnlaceCuenta(clienteId: number): Promise<{ codigo: string; venceEn: string }>;
  /** TODOS los pedidos con historial y pagos. Pesado: solo para lo que de verdad necesita todo. */
  listarPedidos(): Promise<PedidoAdmin[]>;
  /** Una página de pedidos ya filtrada y ordenada en la base. `desde` empieza en 0. */
  buscarPedidos(filtro: FiltroPedidos, desde: number, cuantos: number): Promise<PaginaDePedidos>;
  /** Un pedido con historial y pagos. null si no existe. */
  pedido(id: number): Promise<PedidoAdmin | null>;
  /** Los contadores de Pedidos sin bajar la lista: solo lo que sigue abierto. */
  pedidosPendientes(): Promise<PedidosPendientes>;
  /** `anticipo` ya trae lo que se cobra al registrar (0, anticipo o el total). */
  crearPedido(p: NuevoPedido): Promise<number>;
  /** Entrega un pedido de decant: descuenta los ml del frasco abierto y fija su costo (migración 036). */
  entregarDecant(pedidoId: number, fiado: boolean): Promise<void>;
  registrarPago(pedidoId: number, monto: number, forma: FormaPago, nota: string): Promise<void>;
  eliminarPago(pagoId: number): Promise<void>;
  actualizarPedido(id: number, cambios: CambiosDePedido): Promise<void>;
  /** Deshace una venta entregada (migración 042). Devuelve cuánto dinero hay que regresar. */
  devolverVenta(pedidoId: number, motivo: string, reingreso: boolean): Promise<number>;
  /** Por qué se devolvió, o null si no fue una devolución. */
  buscarDevolucion(pedidoId: number): Promise<Devolucion | null>;
  /** Pasa pedidos a otro cliente, todos o ninguno. */
  cambiarClienteDePedidos(ids: number[], clienteId: number): Promise<void>;
  /** Boletos de esas ventas en rifas abiertas, a nombre del cliente nuevo. Las sorteadas no cambian. */
  renombrarBoletosDePedidos(ids: number[], nombre: string, telefono: string | null): Promise<void>;
  guardarNotaInterna(pedidoId: number, nota: string | null): Promise<void>;
  /** null borra el costo registrado. */
  guardarCostoReal(pedidoId: number, costo: number | null): Promise<void>;
}

export interface RepositorioReportes {
  /** Fechas "AAAA-MM-DD", hora de México. Solo admin. */
  /** tipo: todo, solo frascos (perfumes completos) o solo decants. */
  reporte(desde: string, hasta: string, tipo?: TipoReporte): Promise<Reporte>;
  /** Las ventas entregadas en esos días, una por renglón y con lo mínimo. Solo admin. */
  ventasEntregadas(desde: string, hasta: string): Promise<VentaLigera[]>;
}

export interface RepositorioGastos {
  /** Compras con fecha entre desde y hasta ("AAAA-MM-DD"), la más nueva primero. */
  listarCompras(desde: string, hasta: string): Promise<Compra[]>;
  /** Suma las piezas a la existencia. Devuelve el id de la compra. */
  registrarCompra(c: NuevaCompra): Promise<number>;
  /** Resta sus piezas del inventario (sin bajar de 0) y la borra. */
  borrarCompra(id: number): Promise<void>;
  proveedores(): Promise<string[]>;
  listarGastos(desde: string, hasta: string): Promise<Gasto[]>;
  registrarGasto(g: NuevoGasto): Promise<number>;
  borrarGasto(id: number): Promise<void>;
  resumen(desde: string, hasta: string): Promise<ResumenGastos>;
}

export interface RepositorioDecants {
  /** Tamaños, precios fijos y frascos abiertos. Solo admin. */
  cargar(): Promise<DatosDecants>;
  guardarTamano(t: TamanoDecant): Promise<void>;
  borrarTamano(ml: number): Promise<void>;
  borrarPrecio(perfumeId: number, ml: number): Promise<void>;
  /** Precio fijo de decant de un perfume en un tamaño. */
  guardarPrecio(perfumeId: number, ml: number, precio: number): Promise<void>;
  /** Marca o desmarca un perfume como de tu colección (migración 028). */
  marcarColeccion(perfumeId: number, deColeccion: boolean): Promise<void>;
  /** Nombre que sale en la etiqueta; null = el del catálogo (migración 028). */
  guardarNombreEtiqueta(perfumeId: number, nombre: string | null): Promise<void>;
  /** Devuelve el id del frasco. `descontar` saca una pieza del inventario. `sinMedir`: se vende sin tope de ml. */
  abrirFrasco(presentacionId: number, ml: number, costo: number, descontar: boolean, sinMedir: boolean): Promise<number>;
  /** mlRestante null = no cambiarlo. */
  ajustarFrasco(frascoId: number, mlRestante: number | null, cerrar: boolean): Promise<void>;
  /** Corrige lo que costó el frasco y recalcula el costo de sus ventas (migración 038). Devuelve cuántas ventas recalculó. */
  corregirCostoDeFrasco(frascoId: number, costo: number): Promise<number>;
  /** `abono` ya trae lo que se cobra al registrar. Devuelve el id del pedido. */
  venderDecant(v: NuevaVentaDecant): Promise<number>;
  /** Varios decants en una sola transacción. `abono` ya trae lo que se cobra. Devuelve los ids, en orden. */
  venderDecants(v: NuevaVentaDecants): Promise<number[]>;
  /** Borra una venta de decant (con pagos y costo) y regresa los ml al frasco. */
  borrarVenta(pedidoId: number): Promise<void>;
}

/** Tarjeta de sellos (migración 040). */
export interface RepositorioLealtad {
  /** La de un cliente, o todas con null. null = falta la migración. */
  cargar(clienteId: number | null): Promise<TarjetaDeCliente[] | null>;
  /** padrinoId null = quitarlo. La base revisa que sea un amigo nuevo. */
  guardarPadrino(clienteId: number, padrinoId: number | null): Promise<void>;
  /** Registra la entrega del regalo; devuelve el número de pedido. */
  usarRegalo(u: UsoDeRegalo): Promise<number>;
  /** Libro del Círculo contra la tarjeta, por cliente. null si falta la migración 042. */
  compararLibro(): Promise<ComparacionDeLibro[] | null>;
  /** Para quien entra con su teléfono y olvidó su contraseña. */
  crearEnlaceContrasena(clienteId: number): Promise<{ codigo: string; venceEn: string }>;
}

export type PasoDelGanador = "avisado" | "entregado";

export interface RepositorioRifas {
  /** Todas las rifas (la más nueva primero) con sus boletos apartados. Solo admin. */
  cargar(): Promise<DatosRifas>;
  /** Qué se compró en esas ventas (sin historial ni pagos: solo lo que se enseña en el boleto). */
  comprasDeBoletos(pedidoIds: number[]): Promise<CompraDeBoleto[]>;
  /** Crea o edita (solo si sigue abierta). Devuelve su id. */
  guardar(rifa: RifaEditable): Promise<number>;
  /** Solo una abierta y sin boletos. */
  borrar(rifaId: number): Promise<void>;
  /** La abierta se cierra sin ganador; conserva sus boletos y el motivo. */
  cancelar(rifaId: number, motivo: string): Promise<void>;
  /** Saca de la lista (o regresa) una sorteada o cancelada. */
  archivar(rifaId: number, archivar: boolean): Promise<void>;
  /** Anota (o quita) que ya le avisaste al ganador o que ya tiene su premio. */
  marcarGanador(rifaId: number, paso: PasoDelGanador, hecho: boolean): Promise<void>;
  /** null = se sorteó antes de que hubiera actas, o falta la migración 045. */
  acta(rifaId: number): Promise<ActaSorteo | null>;
  /** Lo último que pasó en la rifa, lo más nuevo primero. */
  historial(rifaId: number): Promise<EventoRifa[]>;
  /** Ventas entregadas que se quedaron sin boleto, por rifa automática abierta. */
  ventasSinBoleto(): Promise<Map<number, number>>;
  /** Aparta números libres a nombre de alguien. Todos o ninguno. */
  apartar(rifaId: number, numeros: number[], nombre: string, telefono: string | null, pagado: boolean): Promise<void>;
  /** Quitar el pago pide motivo. */
  cambiarPagado(rifaId: number, numeros: number[], pagado: boolean, motivo: string | null): Promise<void>;
  /** Los deja libres otra vez. La base no libera los pagados de una rifa que se vende. */
  liberar(rifaId: number, numeros: number[], motivo: string): Promise<void>;
  /** El cliente de esa venta entra a la rifa automática abierta de su tipo. null = falta la migración 026. */
  boletoPorVenta(pedidoId: number): Promise<BoletoDeVenta | null>;
  /** Recuerda si esas ventas no entran a la rifa; si tenían boleto en una abierta, lo libera. false = falta la migración 044. */
  marcarSinRifa(pedidoIds: number[], sinRifa: boolean): Promise<boolean>;
  /** Ventas que nunca dan boleto: el cliente no quiso, o fue un decant de regalo. */
  ventasQueNoParticipan(): Promise<{ noQuiso: number[]; regalo: number[] }>;
  /** numero null = al azar entre los que participan (pagados y con su compra entregada). Devuelve el ganador, cierra la rifa y levanta el acta. `evidencia`: de dónde salió el número, si fue por fuera. */
  sortear(rifaId: number, numero: number | null, evidencia: string | null): Promise<number>;
}

export interface RepositorioParticipantes {
  /** Mensajes y permisos de todos. null = falta la migración 049. Solo admin. */
  cargarMensajes(): Promise<MensajesYPermisos | null>;
  /** Guarda (o reemplaza) el mensaje sin confirmar de ese tipo. Devuelve su id. */
  preparar(rifaId: number, tipo: TipoMensajeRifa, telefono: string, texto: string): Promise<number>;
  marcar(mensajeId: number, estado: EstadoMensaje): Promise<void>;
  anotarPermiso(clienteId: number, tipo: TipoPermiso, acepta: boolean, como: string): Promise<void>;
  /** De qué cliente son esos boletos apartados a mano. */
  ligar(rifaId: number, numeros: number[], clienteId: number): Promise<void>;
}

export interface RepositorioSeguimiento {
  /** A quién conviene escribirle hoy, un motivo por cliente. null = falta la migración 050. Solo admin. */
  cargarPendientes(): Promise<SeguimientoPendiente[] | null>;
  /** Guarda (o reemplaza) ese aviso sin confirmar. Falla si ya no le toca. Devuelve su id. */
  preparar(clienteId: number, clave: string, texto: string): Promise<number>;
}

export interface RepositorioPreventa {
  /** Todas las cotizaciones (la más nueva primero) con productos, pagos e historial. Solo admin. */
  listar(): Promise<Cotizacion[]>;
  /** Crea o edita con sus productos (todo o nada). Solo cotizada o aceptada. Devuelve su id. */
  guardar(c: CotizacionEditable): Promise<number>;
  cambiarEstado(id: number, cambio: CambioDeEstado): Promise<void>;
  registrarPago(id: number, monto: number, forma: FormaPagoPreventa, nota: string | null): Promise<void>;
  borrarPago(pagoId: number): Promise<void>;
  /** Para siempre, con productos, pagos e historial. */
  borrar(id: number): Promise<void>;
}

/** Bitmap de 1 bit: 1 = punto negro. `filas` × `ancho` pixeles, renglón por renglón. */
export interface Bitmap {
  ancho: number;
  alto: number;
  pixeles: Uint8Array;
}

/** Un paso del trabajo de impresión: un paquete y, si aplica, la respuesta a esperar. */
export interface PasoDeImpresion {
  paquete: Uint8Array;
  /** tipo de paquete que contesta la impresora; null = no contesta */
  respuesta: number | null;
  /** repetir hasta que el primer byte de la respuesta sea 1 (máx. intentos) */
  repetirHastaOk?: number;
}

export interface ImpresoraEtiquetas {
  /** ¿Este navegador puede hablar con impresoras Bluetooth? (Safari en iPhone/iPad no) */
  disponible(): boolean;
  /** Abre el selector del navegador. Devuelve el nombre de la impresora. */
  conectar(): Promise<string>;
  conectada(): string | null;
  enviar(pasos: PasoDeImpresion[]): Promise<void>;
  desconectar(): void;
}
