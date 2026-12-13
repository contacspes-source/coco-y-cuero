/**
 * Ganancia cobrada vs. por cobrar, y el reporte por día.
 *
 * El problema (Jorge, 2026-12-13): la "ganancia" del reporte cuenta toda
 * la venta en cuanto se entrega, aunque sea fiada o solo haya dado un
 * abono. Así el número no cuadra con el dinero que de verdad le entró.
 *
 * Regla (la más sencilla, igual para todos los pedidos):
 *   cada peso que te pagan trae su parte de ganancia, en la misma
 *   proporción que la venta. Si un perfume de $1 000 te deja $400 de
 *   ganancia (40 %) y te abonan $500, ya cobraste $200 de ganancia y te
 *   faltan $200.
 *
 * Dos preguntas distintas, cada una con su número:
 *   1. "De lo que VENDÍ en el periodo, ¿cuánto ya me pagaron?"
 *        → ventas entregadas en el periodo (el día que se entregó), y de
 *          ellas lo cobrado hasta hoy y lo que falta.
 *   2. "¿Cuánto dinero me ENTRÓ en el periodo?"
 *        → los pagos con fecha en el periodo, aunque sean abonos de una
 *          venta de antes. Esto es lo que debe cuadrar con tu caja/banco.
 *          Por día, es la columna "Te pagaron".
 *
 * No hay consultas nuevas en la base: usa la misma lista de pedidos de la
 * pantalla Pedidos (pedido_detalle trae historial, pagos y costo real).
 * Todo lo de aquí es puro y se prueba en pruebas/cobrado.test.ts.
 */
import type { PedidoAdmin, Perfume, TipoReporte } from "../../compartido/tipos";
import type { Rango } from "./reportes";

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Fecha de México ("AAAA-MM-DD") de un timestamp de la base. */
const formatoMx = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" });
export function diaMx(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
  return formatoMx.format(d);
}

/** El día que se entregó (el último "entregado" del historial, como reporte_ventas). */
export function diaDeEntrega(p: Pick<PedidoAdmin, "estado" | "historial">): string | null {
  if (p.estado !== "entregado") return null;
  let ultimo: string | null = null;
  for (const e of p.historial) if (e.estado === "entregado" && (ultimo === null || e.fecha > ultimo)) ultimo = e.fecha;
  return ultimo ? diaMx(ultimo) : null;
}

const esDelTipo = (p: Pick<PedidoAdmin, "decantMl">, tipo: TipoReporte) =>
  tipo === "todo" ? true : tipo === "decants" ? p.decantMl !== null : p.decantMl === null;

/** Costo de catálogo por presentación (para ventas sin costo real registrado). */
export function costosDeCatalogo(perfumes: readonly Perfume[]): Map<number, { costo: number | null; ml: number }> {
  const m = new Map<number, { costo: number | null; ml: number }>();
  for (const p of perfumes) for (const pr of p.presentaciones) m.set(pr.id, { costo: pr.costo, ml: pr.ml });
  return m;
}

/**
 * Lo que te costó esa venta: el costo real si lo hay; si no, el del
 * catálogo (en decants, la parte del frasco). null = no hay cómo saberlo.
 */
export function costoDe(p: Pick<PedidoAdmin, "costoReal" | "presentacionId" | "decantMl">, catalogo: Map<number, { costo: number | null; ml: number }>): number | null {
  if (p.costoReal !== null) return p.costoReal;
  const c = catalogo.get(p.presentacionId);
  if (!c || c.costo === null) return null;
  if (p.decantMl !== null && c.ml > 0) return centavos((c.costo * p.decantMl) / c.ml);
  return c.costo;
}

/** De cada peso que te pagan, cuánto es ganancia (0.4 = 40 %). Sin costo conocido = todo cuenta como venta, 0 % de ganancia. */
export function proporcionGanancia(precio: number, costo: number | null): number {
  if (!(precio > 0) || costo === null) return 0;
  return (precio - costo) / precio;
}

export interface DiaCobro {
  fecha: string;
  /** piezas entregadas ese día */
  ventas: number;
  /** lo que vendiste (entregado) ese día */
  vendido: number;
  /** ganancia de lo vendido ese día */
  ganancia: number;
  /** dinero que te pagaron ese día (cualquier venta, también abonos y anticipos) */
  cobrado: number;
  /** la parte de ese dinero que es ganancia */
  gananciaCobrada: number;
  /** de lo vendido ese día, cuánto te siguen debiendo hoy */
  fiado: number;
}

export interface ResumenCobrado {
  // ---- 1. lo que vendiste en el periodo
  ventas: number;
  vendido: number;
  ganancia: number;
  /** de esas ventas, cuánto ya te pagaron (en cualquier fecha) */
  vendidoCobrado: number;
  /** de esas ventas, cuánto te deben todavía */
  vendidoPorCobrar: number;
  gananciaYaCobrada: number;
  gananciaPorCobrar: number;
  // ---- 2. el dinero que te entró en el periodo
  pagos: number;
  cobrado: number;
  gananciaCobrada: number;
  /** de lo cobrado, cuánto fue de ventas de antes del periodo (abonos de fiados viejos) */
  cobradoDeAntes: number;
  /** de lo cobrado, anticipos de pedidos que aún no entregas */
  cobradoAnticipos: number;
  // ---- por día (más reciente primero), solo días con algo
  porDia: DiaCobro[];
  /** ventas del periodo sin costo real (se usó el del catálogo o ninguno) */
  sinCostoReal: number;
}

/**
 * Junta todo. `pedidos` es la lista completa (la de la pantalla Pedidos).
 * Los cancelados no cuentan (si te pagaron algo, se supone que lo
 * regresaste).
 */
export function resumenCobrado(
  pedidos: readonly PedidoAdmin[],
  rango: Rango,
  tipo: TipoReporte,
  catalogo: Map<number, { costo: number | null; ml: number }>,
): ResumenCobrado {
  const dentro = (d: string | null): d is string => d !== null && d >= rango.desde && d <= rango.hasta;
  const r: ResumenCobrado = {
    ventas: 0,
    vendido: 0,
    ganancia: 0,
    vendidoCobrado: 0,
    vendidoPorCobrar: 0,
    gananciaYaCobrada: 0,
    gananciaPorCobrar: 0,
    pagos: 0,
    cobrado: 0,
    gananciaCobrada: 0,
    cobradoDeAntes: 0,
    cobradoAnticipos: 0,
    porDia: [],
    sinCostoReal: 0,
  };
  const dias = new Map<string, DiaCobro>();
  const dia = (fecha: string) => {
    let x = dias.get(fecha);
    if (!x) dias.set(fecha, (x = { fecha, ventas: 0, vendido: 0, ganancia: 0, cobrado: 0, gananciaCobrada: 0, fiado: 0 }));
    return x;
  };

  for (const p of pedidos) {
    if (p.estado === "cancelado" || !esDelTipo(p, tipo)) continue;
    const precio = p.precioPactado;
    const costo = costoDe(p, catalogo);
    const prop = proporcionGanancia(precio, costo);
    const entrega = diaDeEntrega(p);

    // 1. vendido en el periodo
    if (dentro(entrega)) {
      const ganancia = costo === null ? 0 : precio - costo;
      const pagado = Math.min(Math.max(p.anticipo, 0), precio);
      const debe = precio - pagado;
      r.ventas++;
      r.vendido += precio;
      r.ganancia += ganancia;
      r.vendidoCobrado += pagado;
      r.vendidoPorCobrar += debe;
      r.gananciaYaCobrada += pagado * prop;
      r.gananciaPorCobrar += debe * prop;
      if (p.costoReal === null) r.sinCostoReal++;
      const d = dia(entrega);
      d.ventas++;
      d.vendido += precio;
      d.ganancia += ganancia;
      d.fiado += debe;
    }

    // 2. dinero que entró en el periodo (cada pago en su día)
    for (const pago of p.pagos) {
      const f = diaMx(pago.fecha);
      if (!dentro(f)) continue;
      r.pagos++;
      r.cobrado += pago.monto;
      r.gananciaCobrada += pago.monto * prop;
      if (entrega === null) r.cobradoAnticipos += pago.monto;
      else if (entrega < rango.desde) r.cobradoDeAntes += pago.monto;
      const d = dia(f);
      d.cobrado += pago.monto;
      d.gananciaCobrada += pago.monto * prop;
    }
  }

  for (const k of ["vendido", "ganancia", "vendidoCobrado", "vendidoPorCobrar", "gananciaYaCobrada", "gananciaPorCobrar", "cobrado", "gananciaCobrada", "cobradoDeAntes", "cobradoAnticipos"] as const) {
    r[k] = centavos(r[k]);
  }
  r.porDia = [...dias.values()]
    .map((d) => ({ ...d, vendido: centavos(d.vendido), ganancia: centavos(d.ganancia), cobrado: centavos(d.cobrado), gananciaCobrada: centavos(d.gananciaCobrada), fiado: centavos(d.fiado) }))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  return r;
}

/** Totales de la tabla por día (para el renglón de abajo). */
export function totalDias(dias: readonly DiaCobro[]): Omit<DiaCobro, "fecha"> {
  const t = { ventas: 0, vendido: 0, ganancia: 0, cobrado: 0, gananciaCobrada: 0, fiado: 0 };
  for (const d of dias) {
    t.ventas += d.ventas;
    t.vendido += d.vendido;
    t.ganancia += d.ganancia;
    t.cobrado += d.cobrado;
    t.gananciaCobrada += d.gananciaCobrada;
    t.fiado += d.fiado;
  }
  return { ventas: t.ventas, vendido: centavos(t.vendido), ganancia: centavos(t.ganancia), cobrado: centavos(t.cobrado), gananciaCobrada: centavos(t.gananciaCobrada), fiado: centavos(t.fiado) };
}
