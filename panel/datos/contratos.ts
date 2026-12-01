/**
 * Lo que la capa de datos promete a la de negocio. La capa de negocio
 * depende de estas interfaces, no de Supabase; por eso en las pruebas
 * se le puede pasar un repositorio falso en memoria.
 */
import type {
  CambioDeExistencia,
  CambioDePrecio,
  CambiosDePedido,
  Catalogos,
  Compra,
  Gasto,
  NuevaCompra,
  NuevoGasto,
  ResumenGastos,
  FormaPago,
  ClienteAdmin,
  ClienteEditable,
  NuevoPedido,
  PedidoAdmin,
  Perfume,
  PerfumeEditable,
  Reporte,
  Rol,
  Usuario,
} from "../../compartido/tipos";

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

export interface RepositorioFotos {
  /** Sube la foto y devuelve su URL pública. */
  subir(archivo: Blob, ruta: string): Promise<string>;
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
  listarPedidos(): Promise<PedidoAdmin[]>;
  /** `anticipo` ya trae lo que se cobra al registrar (0, anticipo o el total). */
  crearPedido(p: NuevoPedido): Promise<number>;
  registrarPago(pedidoId: number, monto: number, forma: FormaPago, nota: string): Promise<void>;
  eliminarPago(pagoId: number): Promise<void>;
  actualizarPedido(id: number, cambios: CambiosDePedido): Promise<void>;
  guardarNotaInterna(pedidoId: number, nota: string | null): Promise<void>;
  /** null borra el costo registrado. */
  guardarCostoReal(pedidoId: number, costo: number | null): Promise<void>;
}

export interface RepositorioReportes {
  /** Fechas "AAAA-MM-DD", hora de México. Solo admin. */
  reporte(desde: string, hasta: string): Promise<Reporte>;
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
