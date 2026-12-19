/**
 * Consulta de pedidos por páginas: arma el filtro que viaja a la base y
 * los contadores de arriba de la lista. Todo aquí es puro (sin red), por
 * eso se prueba en pruebas/pedidos-consulta.test.ts.
 */
import type { EstadoPedido, FiltroPedidos, PedidoLigero, PedidosPendientes } from "../../compartido/tipos";

export const PEDIDOS_POR_PAGINA = 25;

export const FILTRO_INICIAL: FiltroPedidos = {
  vista: "activos",
  palabras: [],
  desde: null,
  hasta: null,
  pago: "todos",
  forma: null,
  clienteId: null,
  orden: "recientes",
};

/**
 * Separa lo que se escribe en el buscador en palabras útiles: sin
 * símbolos que la consulta no entiende y máximo 6 (más no aportan y
 * alargan la consulta).
 */
export function palabrasDeBusqueda(texto: string): string[] {
  return texto
    .split(/\s+/)
    .map((p) => p.replace(/[\\"%*(),]/g, "").replace(/^#/, "").trim())
    .filter((p) => p.length > 0)
    .slice(0, 6);
}

const ES_DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Deja el filtro listo para la base: fechas válidas y en orden, palabras limpias. */
export function normalizarFiltro(f: FiltroPedidos): FiltroPedidos {
  let desde = f.desde && ES_DIA.test(f.desde) ? f.desde : null;
  let hasta = f.hasta && ES_DIA.test(f.hasta) ? f.hasta : null;
  if (desde && hasta && desde > hasta) [desde, hasta] = [hasta, desde];
  return { ...f, desde, hasta, palabras: f.palabras.flatMap(palabrasDeBusqueda).slice(0, 6) };
}

/** ¿Hay algún filtro además de la pestaña? (para ofrecer "Quitar filtros") */
export function hayFiltros(f: FiltroPedidos): boolean {
  return f.palabras.length > 0 || f.desde !== null || f.hasta !== null || f.pago !== "todos" || f.forma !== null || f.clienteId !== null;
}

export function totalDePaginas(total: number, porPagina = PEDIDOS_POR_PAGINA): number {
  return Math.max(1, Math.ceil(total / porPagina));
}

export interface ResumenDePendientes {
  solicitados: number;
  apartados: number;
  comprados: number;
  /** saldo de apartados y comprados (los solicitados aún no confirman) */
  porCobrar: number;
  anticiposEnCurso: number;
  /** saldo de ventas ya entregadas */
  fiado: number;
  deudores: number;
  conteo: Record<EstadoPedido, number>;
}

/**
 * Los mismos números que antes salían de recorrer TODOS los pedidos,
 * ahora con solo los abiertos (en curso + entregados con saldo) y dos
 * conteos que hace la base.
 */
export function resumenDePendientes(p: PedidosPendientes): ResumenDePendientes {
  const de = (e: EstadoPedido) => p.abiertos.filter((x) => x.estado === e);
  const activos = p.abiertos.filter((x) => x.estado !== "entregado" && x.estado !== "cancelado");
  const fiados = p.abiertos.filter((x: PedidoLigero) => x.estado === "entregado" && x.saldo > 0);
  return {
    solicitados: de("consultado").length,
    apartados: de("apartado").length,
    comprados: de("comprado").length,
    porCobrar: activos.filter((x) => x.estado !== "consultado").reduce((s, x) => s + x.saldo, 0),
    anticiposEnCurso: activos.reduce((s, x) => s + x.anticipo, 0),
    fiado: fiados.reduce((s, x) => s + x.saldo, 0),
    deudores: new Set(fiados.map((x) => x.clienteId)).size,
    conteo: {
      consultado: de("consultado").length,
      apartado: de("apartado").length,
      comprado: de("comprado").length,
      entregado: p.entregados,
      cancelado: p.cancelados,
    },
  };
}

/** Cómo va el cobro de un pedido, para el indicador de la lista. */
export type EstadoDePago = "pagado" | "abonado" | "sin-pago" | "fiado" | "no-aplica";

export function estadoDePago(p: { estado: EstadoPedido; anticipo: number; saldo: number }): EstadoDePago {
  if (p.estado === "cancelado") return "no-aplica";
  if (p.saldo <= 0) return "pagado";
  if (p.estado === "entregado") return "fiado";
  return p.anticipo > 0 ? "abonado" : "sin-pago";
}

export const NOMBRE_DE_PAGO: Record<EstadoDePago, string> = {
  pagado: "Pagado",
  abonado: "Abonado",
  "sin-pago": "Sin pago",
  fiado: "Fiado",
  "no-aplica": "—",
};

// ------------------------------------------------------------------
// Historial de cambios de un pedido: estados y pagos en una sola línea
// de tiempo (antes los pagos y los estados se veían por separado).
// ------------------------------------------------------------------
export interface CambioDePedido {
  fecha: string;
  tipo: "estado" | "pago";
  estado?: EstadoPedido;
  monto?: number;
  forma?: string;
  nota?: string | null;
}

export function historialDeCambios(p: {
  historial: { estado: EstadoPedido; fecha: string }[];
  pagos: { monto: number; forma: string; nota: string | null; fecha: string }[];
}): CambioDePedido[] {
  const cambios: CambioDePedido[] = [
    ...p.historial.map((e): CambioDePedido => ({ fecha: e.fecha, tipo: "estado", estado: e.estado })),
    ...p.pagos.map((x): CambioDePedido => ({ fecha: x.fecha, tipo: "pago", monto: x.monto, forma: x.forma, nota: x.nota })),
  ];
  // lo más nuevo arriba; a la misma hora, el estado antes que el pago
  return cambios
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.fecha === b.c.fecha ? a.i - b.i : a.c.fecha < b.c.fecha ? 1 : -1))
    .map((x) => x.c);
}

/** "1–25 de 164" */
export function rangoDePagina(pagina: number, total: number, porPagina = PEDIDOS_POR_PAGINA): string {
  if (total === 0) return "0 pedidos";
  const desde = (pagina - 1) * porPagina + 1;
  const hasta = Math.min(total, pagina * porPagina);
  return `${desde}–${hasta} de ${total}`;
}
