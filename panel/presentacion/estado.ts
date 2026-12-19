/**
 * Estado de la aplicación en memoria. Un solo objeto, fácil de seguir:
 * las vistas lo leen y, tras cada operación, se recarga desde la base
 * (la base es la fuente de verdad, no esta copia).
 */
import type { Catalogos, ClienteAdmin, DatosDecants, FiltroPedidos, PedidoAdmin, Perfume } from "../../compartido/tipos";
import { FILTROS_INICIALES, type FiltrosCatalogo } from "../negocio/catalogo";
import { crearServicios } from "../negocio/servicios";
import { conAvisoDeCambios, crearFrescura } from "../negocio/frescura";


/**
 * Cada vez que algo se guarda (una venta, un pago, un cliente…), lo que
 * hay en memoria de clientes y pedidos deja de ser de fiar: se marca
 * como viejo y la siguiente pantalla que lo necesite lo vuelve a pedir.
 */
export const servicios = conAvisoDeCambios(crearServicios(), () => frescura.caducar());

export const estado: {
  correo: string | null;
  catalogos: Catalogos | null;
  perfumes: Perfume[];
  filtros: FiltrosCatalogo;
  clientes: ClienteAdmin[];
  pedidos: PedidoAdmin[];
  /** false = estado.pedidos trae solo una parte (un cliente, los fiados…) */
  pedidosCompletos: boolean;
  canales: { id: number; nombre: string }[];
  /** tamaños, precios fijos y frascos abiertos de decants */
  decants: DatosDecants;
  /** hay un formulario con cambios sin guardar */
  sucio: boolean;
  /** dónde estabas en la lista del catálogo, para regresar ahí */
  posicionCatalogo: number;
  /** perfume a resaltar al volver a la lista (el que acabas de guardar) */
  resaltar: number | null;
} = {
  correo: null,
  catalogos: null,
  perfumes: [],
  filtros: { ...FILTROS_INICIALES },
  clientes: [],
  pedidos: [],
  pedidosCompletos: false,
  canales: [],
  decants: { tamanos: [], precios: [], frascos: [] },
  sucio: false,
  posicionCatalogo: 0,
  resaltar: null,
};

export async function recargar(): Promise<void> {
  const { catalogos, perfumes } = await servicios.catalogo.cargar();
  estado.catalogos = catalogos;
  estado.perfumes = perfumes;
}

export function nombreDe(lista: { id: number; nombre: string }[] | undefined, id: number): string {
  return lista?.find((x) => x.id === id)?.nombre ?? "—";
}

// ------------------------------------------------------------------
// Clientes y pedidos
//
// Antes, entrar a cualquier sección de ventas bajaba TODOS los clientes
// y TODOS los pedidos (con historial y pagos). Ahora cada pantalla pide
// lo que usa:
//   - asegurarClientes(): la lista de clientes, si la que hay ya es vieja;
//   - asegurarVentas(): clientes + todos los pedidos, solo para lo que
//     de verdad recorre el historial (decants, inventario);
//   - cargarPedido / cargarCliente / cargarFiados: consultas chicas.
// Si dos pantallas piden lo mismo a la vez, comparten la misma solicitud.
// ------------------------------------------------------------------
const frescura = crearFrescura();

async function pedirClientes(): Promise<void> {
  const [clientes, canales] = await Promise.all([
    servicios.ventas.listarClientes(),
    estado.canales.length ? Promise.resolve(estado.canales) : servicios.ventas.canales(),
  ]);
  estado.clientes = clientes;
  estado.canales = canales;
}

async function pedirPedidos(): Promise<void> {
  estado.pedidos = await servicios.ventas.listarPedidos();
  estado.pedidosCompletos = true;
}

/** La lista de clientes; no la vuelve a pedir si se acaba de cargar y nada ha cambiado. */
export const asegurarClientes = (): Promise<void> => frescura.usar("clientes", pedirClientes);
/** Vuelve a pedir los clientes pase lo que pase (después de guardar uno). */
export const recargarClientes = (): Promise<void> => frescura.usar("clientes", pedirClientes, true);

/** Clientes y TODOS los pedidos, reusando lo que siga vigente. */
export async function asegurarVentas(): Promise<void> {
  await Promise.all([asegurarClientes(), frescura.usar("pedidos", pedirPedidos, !estado.pedidosCompletos)]);
}

/** Clientes y TODOS los pedidos, recién traídos de la base. */
export async function recargarVentas(): Promise<void> {
  await Promise.all([recargarClientes(), frescura.usar("pedidos", pedirPedidos, true)]);
}

/** Deja en estado.pedidos solo una parte; la próxima pantalla que necesite todo lo vuelve a pedir. */
function ponerPedidosParciales(pedidos: PedidoAdmin[]): void {
  estado.pedidos = pedidos;
  estado.pedidosCompletos = false;
  frescura.olvidar("pedidos");
}

const TODOS_LOS_DE: FiltroPedidos = { vista: "todos", palabras: [], desde: null, hasta: null, pago: "todos", forma: null, clienteId: null, orden: "recientes" };
/** Tope de una consulta parcial (un cliente o los fiados). */
const TOPE_PARCIAL = 1000;

/** Ficha de un pedido: ese pedido, los demás de su cliente (para la bienvenida) y los clientes. */
export async function cargarPedido(id: number): Promise<void> {
  const [p] = await Promise.all([servicios.ventas.pedido(id), asegurarClientes()]);
  if (!p) return ponerPedidosParciales([]);
  const suyos = await servicios.ventas.buscarPedidos({ ...TODOS_LOS_DE, clienteId: p.clienteId }, 1, TOPE_PARCIAL);
  ponerPedidosParciales([p, ...suyos.filas.filter((x) => x.id !== p.id)]);
}

/** Ficha de un cliente: la lista de clientes y solo los pedidos de él. */
export async function cargarCliente(id: number): Promise<void> {
  const [suyos] = await Promise.all([servicios.ventas.buscarPedidos({ ...TODOS_LOS_DE, clienteId: id }, 1, TOPE_PARCIAL), asegurarClientes()]);
  ponerPedidosParciales(suyos.filas);
}

/** Me deben: solo las ventas entregadas que todavía tienen saldo. */
export async function cargarFiados(): Promise<void> {
  const [fiados] = await Promise.all([
    servicios.ventas.buscarPedidos({ ...TODOS_LOS_DE, vista: "entregado", pago: "con-saldo" }, 1, TOPE_PARCIAL),
    asegurarClientes(),
  ]);
  ponerPedidosParciales(fiados.filas);
}

export async function recargarDecants(): Promise<void> {
  estado.decants = await servicios.decants.cargar();
}
