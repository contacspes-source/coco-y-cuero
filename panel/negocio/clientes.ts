/**
 * Clientes: cifras por cliente (ticket promedio, última compra) y los
 * grupos de la lista (frecuentes, inactivos…). Sin red ni pantalla.
 *
 * "Compra" = pedido ENTREGADO; su fecha es el día en que se entregó,
 * igual que en Reportes.
 */
import type { ClienteAdmin, PedidoAdmin } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";

/** Desde cuántas compras entregadas un cliente cuenta como frecuente. */
export const COMPRAS_PARA_FRECUENTE = 3;
/** Días sin comprar para considerarlo inactivo. */
export const DIAS_PARA_INACTIVO = 90;
export const CLIENTES_POR_PAGINA = 50;

const MS_DIA = 86_400_000;

/** Días completos entre una fecha y hoy; null si no hay fecha. */
export function diasDesde(fecha: string | null, hoy: Date): number | null {
  if (!fecha) return null;
  const t = new Date(fecha).getTime();
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((hoy.getTime() - t) / MS_DIA));
}

/** Lo vendido entre el número de compras; null si no ha comprado o no se sabe. */
export function ticketPromedio(c: Pick<ClienteAdmin, "totalEntregado" | "entregados">): number | null {
  return c.entregados ? c.totalEntregado / c.entregados : null;
}

export type GrupoDeClientes = "todos" | "en-curso" | "frecuentes" | "inactivos" | "con-saldo" | "sin-compras" | "bajas";

export const GRUPOS_DE_CLIENTES: { id: GrupoDeClientes; nombre: string; ayuda: string; pideDetalle: boolean }[] = [
  { id: "todos", nombre: "Todos", ayuda: "Clientes activos", pideDetalle: false },
  { id: "en-curso", nombre: "Con pedidos en curso", ayuda: "Esperan algo de ti", pideDetalle: false },
  { id: "frecuentes", nombre: "Frecuentes", ayuda: `${COMPRAS_PARA_FRECUENTE} compras o más`, pideDetalle: true },
  { id: "inactivos", nombre: "Inactivos", ayuda: `Compraron, pero no en los últimos ${DIAS_PARA_INACTIVO} días`, pideDetalle: true },
  { id: "con-saldo", nombre: "Con saldo", ayuda: "Les falta pagar algo", pideDetalle: true },
  { id: "sin-compras", nombre: "Sin compras", ayuda: "Todavía no se les entrega nada", pideDetalle: false },
  { id: "bajas", nombre: "De baja", ayuda: "Dados de baja", pideDetalle: false },
];

/** ¿La base ya manda última compra, número de compras y saldo? (migración 035) */
export const traeDetalle = (clientes: readonly ClienteAdmin[]): boolean => clientes.some((c) => c.entregados !== null);

export function esFrecuente(c: ClienteAdmin): boolean {
  return (c.entregados ?? 0) >= COMPRAS_PARA_FRECUENTE;
}

export function esInactivo(c: ClienteAdmin, hoy: Date): boolean {
  const dias = diasDesde(c.ultimaCompra, hoy);
  return dias !== null && dias > DIAS_PARA_INACTIVO && c.pedidosActivos === 0;
}

export function estaEnGrupo(c: ClienteAdmin, grupo: GrupoDeClientes, hoy: Date): boolean {
  if (grupo === "bajas") return !c.activo;
  if (!c.activo) return false;
  switch (grupo) {
    case "todos": return true;
    case "en-curso": return c.pedidosActivos > 0;
    case "frecuentes": return esFrecuente(c);
    case "inactivos": return esInactivo(c, hoy);
    case "con-saldo": return (c.saldo ?? 0) > 0;
    case "sin-compras": return c.totalEntregado === 0 && (c.entregados ?? 0) === 0;
  }
}

export function cuentasPorGrupo(clientes: readonly ClienteAdmin[], hoy: Date): Record<GrupoDeClientes, number> {
  const cuentas = { todos: 0, "en-curso": 0, frecuentes: 0, inactivos: 0, "con-saldo": 0, "sin-compras": 0, bajas: 0 };
  for (const c of clientes) for (const g of GRUPOS_DE_CLIENTES) if (estaEnGrupo(c, g.id, hoy)) cuentas[g.id]++;
  return cuentas;
}

export type OrdenDeClientes = "recientes" | "mas-compran" | "ultima-compra" | "nombre" | "saldo";

export const ORDENES_DE_CLIENTES: { id: OrdenDeClientes; nombre: string; pideDetalle: boolean }[] = [
  { id: "recientes", nombre: "Más nuevos", pideDetalle: false },
  { id: "mas-compran", nombre: "Los que más compran", pideDetalle: false },
  { id: "ultima-compra", nombre: "Última compra", pideDetalle: true },
  { id: "saldo", nombre: "Mayor saldo", pideDetalle: true },
  { id: "nombre", nombre: "Nombre (A–Z)", pideDetalle: false },
];

export function ordenarClientes(lista: readonly ClienteAdmin[], orden: OrdenDeClientes): ClienteAdmin[] {
  const copia = [...lista];
  const porNumero = (a: ClienteAdmin, b: ClienteAdmin) => b.numeroCliente - a.numeroCliente;
  switch (orden) {
    case "recientes": return copia.sort(porNumero);
    case "mas-compran": return copia.sort((a, b) => b.totalEntregado - a.totalEntregado || porNumero(a, b));
    case "ultima-compra": return copia.sort((a, b) => (b.ultimaCompra ?? "").localeCompare(a.ultimaCompra ?? "") || porNumero(a, b));
    case "saldo": return copia.sort((a, b) => (b.saldo ?? 0) - (a.saldo ?? 0) || porNumero(a, b));
    case "nombre": return copia.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }
}

/** Cifras de la ficha, calculadas con los pedidos del cliente (no dependen de la migración). */
export interface ResumenDeCliente {
  pedidos: number;
  enCurso: number;
  compras: number;
  totalComprado: number;
  ticketPromedio: number | null;
  primeraCompra: string | null;
  ultimaCompra: string | null;
  /** Lo que falta pagar de pedidos apartados, comprados o entregados. */
  saldo: number;
  /** Días promedio entre una compra y la siguiente; null con menos de 2 compras. */
  diasEntreCompras: number | null;
}

/** Día en que se entregó; si el historial no lo trae, la última vez que cambió. */
export function fechaDeEntrega(p: Pick<PedidoAdmin, "historial" | "actualizadoEn">): string {
  const entregas = p.historial.filter((e) => e.estado === "entregado").map((e) => e.fecha).sort();
  return entregas.at(-1) ?? p.actualizadoEn;
}

export function resumenDeCliente(pedidos: readonly PedidoAdmin[]): ResumenDeCliente {
  const entregados = pedidos.filter((p) => p.estado === "entregado");
  const fechas = entregados.map(fechaDeEntrega).sort();
  const totalComprado = entregados.reduce((s, p) => s + p.precioPactado, 0);
  const primera = fechas[0] ?? null;
  const ultima = fechas.at(-1) ?? null;
  // compras del mismo día cuentan como una visita
  const dias = [...new Set(fechas.map((f) => f.slice(0, 10)))];
  const diasEntreCompras =
    dias.length >= 2 ? Math.round((new Date(dias.at(-1)!).getTime() - new Date(dias[0]!).getTime()) / MS_DIA / (dias.length - 1)) : null;
  return {
    pedidos: pedidos.length,
    enCurso: pedidos.filter((p) => p.estado === "consultado" || p.estado === "apartado" || p.estado === "comprado").length,
    compras: entregados.length,
    totalComprado,
    ticketPromedio: entregados.length ? totalComprado / entregados.length : null,
    primeraCompra: primera,
    ultimaCompra: ultima,
    saldo: pedidos.filter((p) => p.estado !== "cancelado" && p.estado !== "consultado").reduce((s, p) => s + Math.max(0, p.saldo), 0),
    diasEntreCompras,
  };
}

export const LARGO_DE_NOTA_DE_CLIENTE = 1000;

// ------------------------------------------------------------ unir duplicados
type ParaUnir = Pick<ClienteAdmin, "id" | "nombre" | "rol" | "conCuenta" | "pedidos" | "creadoEn">;
const esDeMostrador = (c: Pick<ClienteAdmin, "nombre">) => c.nombre.trim().toLowerCase() === "venta de mostrador";

/** ¿Se puede unir a este cliente con otro? (ni administradores ni «Venta de mostrador») */
export const sePuedeUnir = (c: Pick<ClienteAdmin, "nombre" | "rol">): boolean => c.rol !== "admin" && !esDeMostrador(c);

/**
 * Por qué NO se pueden unir estos dos, o null si sí. Son las mismas
 * reglas que revisa la base (unir_clientes, migración 037): aquí solo
 * se adelanta el aviso para no hacer el viaje en balde.
 */
export function problemaAlUnir(sobra: ParaUnir, queda: ParaUnir): string | null {
  if (sobra.id === queda.id) return "Elige dos clientes distintos.";
  if (sobra.rol === "admin" || queda.rol === "admin") return "No se puede unir a un administrador.";
  if (esDeMostrador(sobra) || esDeMostrador(queda)) return "«Venta de mostrador» junta las ventas sin datos: no se une con nadie.";
  if (sobra.conCuenta && queda.conCuenta) return "Los dos tienen cuenta en la página: no se unen para no borrarle su acceso a nadie.";
  return null;
}

/**
 * Aviso antes de unir a alguien con cuenta en la página. El teléfono y el
 * nombre de una cuenta los escribe quien se registra y nadie los revisa:
 * otra persona pudo poner los de tu cliente, y al unirlos vería sus
 * pedidos y su dirección. Da igual cuál de los dos expedientes se queda.
 */
export function avisoAlUnir(sobra: Pick<ParaUnir, "conCuenta">, queda: Pick<ParaUnir, "conCuenta">): string | null {
  if (!sobra.conCuenta && !queda.conCuenta) return null;
  return "Uno de los dos tiene cuenta en la página, y su nombre y teléfono pueden no estar comprobados. Quien use esa cuenta verá todos los pedidos y la dirección. Antes de unir, confírmalo por WhatsApp con tu cliente, al número que ya tenías.";
}

/**
 * Cuál conviene conservar: el que tiene cuenta en la página; si no, el
 * que tiene más pedidos; si empatan, el más antiguo. Solo es la
 * sugerencia inicial: la pantalla deja cambiarlo.
 */
export function sugerirElQueQueda<T extends ParaUnir>(a: T, b: T): T {
  if (a.conCuenta !== b.conCuenta) return a.conCuenta ? a : b;
  if (a.pedidos !== b.pedidos) return a.pedidos > b.pedidos ? a : b;
  return a.creadoEn <= b.creadoEn ? a : b;
}

/**
 * Clientes que podrían ser la misma persona que `c`: mismo WhatsApp, o
 * mismo primer nombre y primer apellido (sin acentos ni mayúsculas).
 * Solo es una pista para no tener que buscarlo: nada se une solo.
 */
export function posiblesDuplicados<T extends Pick<ClienteAdmin, "id" | "nombre" | "telefono" | "rol">>(c: T, clientes: readonly T[]): T[] {
  const clave = (x: Pick<ClienteAdmin, "nombre">) => sinAcentos(x.nombre).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 2).join(" ");
  const tel = (x: Pick<ClienteAdmin, "telefono">) => (x.telefono ?? "").replace(/\D/g, "").slice(-10);
  const miClave = clave(c);
  const miTel = tel(c);
  return clientes.filter(
    (o) => o.id !== c.id && sePuedeUnir(o) && ((miTel.length === 10 && tel(o) === miTel) || (miClave.includes(" ") && clave(o) === miClave)),
  );
}
