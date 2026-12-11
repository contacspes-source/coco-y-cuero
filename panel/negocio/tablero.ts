/**
 * Compras → Resumen: el tablero de "cómo va el negocio" en un solo lugar.
 *
 * Junta lo que ya existía (reporte de ventas, gastos operativos, compras
 * de mercancía, inventario y fiados) y le agrega el punto de equilibrio:
 * cuánto hay que vender en el mes para que la ganancia de lo vendido
 * alcance a pagar los gastos operativos.
 *
 * Palabras que usa la pantalla (y por qué):
 *   - Vendiste           = ingresos de ventas entregadas.
 *   - Costo de lo vendido = lo que te costaron ESOS perfumes/decants.
 *   - Ganancia de ventas  = vendiste − costo de lo vendido (ganancia bruta).
 *   - Gastos operativos   = Uber, jeringas, bolsas, publicidad…
 *   - Te quedó            = ganancia de ventas − gastos (ganancia neta).
 *   - Lo que compras de mercancía NO se resta: ya se resta como "costo de
 *     lo vendido" cuando sale cada pieza (si no, contaría dos veces).
 *
 * Todo lo de aquí es puro y se prueba en pruebas/tablero.test.ts.
 */
import type { Compra, Gasto } from "../../compartido/tipos";
import { diasDe, fechaISO, rangoDe, type Rango } from "./reportes";

export type PeriodoTablero = "mes" | "mes-pasado" | "anio";

export const PERIODOS_TABLERO: { clave: PeriodoTablero; nombre: string }[] = [
  { clave: "mes", nombre: "Este mes" },
  { clave: "mes-pasado", nombre: "Mes pasado" },
  { clave: "anio", nombre: "Este año" },
];

const dos = (x: number) => String(x).padStart(2, "0");
const centavos = (n: number) => Math.round(n * 100) / 100;

export const rangoTablero = (p: PeriodoTablero, hoy: Date): Rango => rangoDe(p, hoy);

/** El periodo de la misma duración justo antes (igual que reporte_ventas). */
export function rangoAnterior(r: Rango): Rango {
  const [a, m, d] = r.desde.split("-").map(Number);
  const dias = diasDe(r);
  return { desde: fechaISO(new Date(a!, m! - 1, d! - dias)), hasta: fechaISO(new Date(a!, m! - 1, d! - 1)) };
}

/** Los últimos `n` meses que terminan en el mes de `hasta`: ["2026-07", …, "2026-12"]. */
export function ultimosMeses(hasta: string, n: number): string[] {
  const [a, m] = hasta.split("-").map(Number);
  const r: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const f = new Date(a!, m! - 1 - i, 1);
    r.push(`${f.getFullYear()}-${dos(f.getMonth() + 1)}`);
  }
  return r;
}

/** Primer día del primero de esos meses (para pedir los gastos de una vez). */
export const inicioDeMeses = (meses: string[]) => `${meses[0]}-01`;

/** Suma por mes ("AAAA-MM") de lo que traiga fecha y monto. */
export function sumaPorMes<T extends { fecha: string }>(filas: readonly T[], monto: (f: T) => number, meses: string[]): number[] {
  const m = new Map(meses.map((x) => [x, 0]));
  for (const f of filas) {
    const clave = f.fecha.slice(0, 7);
    if (m.has(clave)) m.set(clave, centavos(m.get(clave)! + monto(f)));
  }
  return meses.map((x) => m.get(x)!);
}

export const gastosPorMes = (gastos: readonly Gasto[], meses: string[]) => sumaPorMes(gastos, (g) => g.monto, meses);
export const comprasPorMes = (compras: readonly Compra[], meses: string[]) => sumaPorMes(compras, (c) => c.total, meses);

// ------------------------------------------------------------------
// Gastos de un mes (la base del punto de equilibrio)
// ------------------------------------------------------------------

export interface GastoMensual {
  monto: number;
  /**
   * de dónde salió el número:
   *  - "tuyo":     Jorge lo escribió (renta, internet… lo que sea fijo)
   *  - "promedio": promedio de los meses completos anteriores con gastos
   *  - "este-mes": aún no hay meses anteriores; se usa lo de este mes
   *  - "nada":     no hay gastos registrados
   */
  origen: "tuyo" | "promedio" | "este-mes" | "nada";
  /** meses usados para el promedio (para explicarlo en pantalla) */
  meses: string[];
}

/**
 * Cuánto gastas en operar en un mes normal. Si Jorge escribió su número,
 * manda ese. Si no, el promedio de hasta 3 meses completos anteriores
 * con gastos registrados (los meses en 0 no cuentan: casi siempre es que
 * todavía no registraba). Si no hay, lo de este mes.
 */
export function gastoMensual(meses: string[], porMes: number[], mesActual: string, propio: number | null): GastoMensual {
  if (propio !== null && Number.isFinite(propio) && propio > 0) return { monto: centavos(propio), origen: "tuyo", meses: [] };
  const anteriores = meses
    .map((mes, i) => ({ mes, total: porMes[i] ?? 0 }))
    .filter((x) => x.mes < mesActual && x.total > 0)
    .slice(-3);
  if (anteriores.length) {
    return { monto: centavos(anteriores.reduce((s, x) => s + x.total, 0) / anteriores.length), origen: "promedio", meses: anteriores.map((x) => x.mes) };
  }
  const i = meses.indexOf(mesActual);
  const este = i >= 0 ? porMes[i] ?? 0 : 0;
  return este > 0 ? { monto: este, origen: "este-mes", meses: [mesActual] } : { monto: 0, origen: "nada", meses: [] };
}

/** Meses que abarca el rango (para el año: ene → hoy = 12 si es diciembre). */
export function mesesDelRango(r: Rango): number {
  const [a1, m1] = r.desde.split("-").map(Number);
  const [a2, m2] = r.hasta.split("-").map(Number);
  return (a2! - a1!) * 12 + (m2! - m1!) + 1;
}

// ------------------------------------------------------------------
// Punto de equilibrio
// ------------------------------------------------------------------

export interface Equilibrio {
  /** gastos que hay que cubrir en el periodo */
  meta: number;
  /** de cada $100 que vendes, cuánto es ganancia (0.35 = 35 %) */
  margen: number;
  /** ganancia promedio que deja cada venta */
  gananciaPorVenta: number;
  /** cuánto hay que vender en el periodo para no perder */
  ventasNecesarias: number;
  /** cuántas ventas (piezas) son eso, redondeado hacia arriba */
  piezasNecesarias: number;
  /** 0 a 1+: qué tanto de los gastos ya cubre la ganancia de lo vendido */
  avance: number;
  /** si falta: ganancia que falta, y en ventas y piezas */
  falta: { ganancia: number; ventas: number; piezas: number } | null;
  /** si ya se cubrió: lo que sobra (ganancia neta) */
  sobra: number | null;
}

export type SinEquilibrio = { motivo: "sin-gastos" | "sin-ventas" | "sin-margen" };

/**
 * Con la ganancia de lo vendido (margen) hay que pagar los gastos. Si de
 * cada $100 que vendes te quedan $35, para cubrir $3 500 de gastos
 * necesitas vender $10 000. El margen y la ganancia por venta salen de lo
 * que vendiste en el periodo (o de `base`, p. ej. los últimos 12 meses,
 * si en el periodo aún no hay ventas).
 */
export function puntoDeEquilibrio(
  meta: number,
  periodo: { ingresos: number; margen: number; ventas: number },
  base?: { ingresos: number; margen: number; ventas: number },
): Equilibrio | SinEquilibrio {
  if (!(meta > 0)) return { motivo: "sin-gastos" };
  const ref = periodo.ingresos > 0 && periodo.ventas > 0 ? periodo : base && base.ingresos > 0 && base.ventas > 0 ? base : null;
  if (!ref) return { motivo: "sin-ventas" };
  if (ref.margen <= 0) return { motivo: "sin-margen" };
  const margen = ref.margen / ref.ingresos;
  const gananciaPorVenta = ref.margen / ref.ventas;
  const ventasNecesarias = centavos(meta / margen);
  const piezasNecesarias = Math.ceil(meta / gananciaPorVenta - 1e-9);
  const avance = periodo.margen / meta;
  const faltaGanancia = centavos(meta - periodo.margen);
  return {
    meta: centavos(meta),
    margen,
    gananciaPorVenta: centavos(gananciaPorVenta),
    ventasNecesarias,
    piezasNecesarias,
    avance: Math.max(0, avance),
    falta:
      faltaGanancia > 0
        ? { ganancia: faltaGanancia, ventas: centavos(faltaGanancia / margen), piezas: Math.ceil(faltaGanancia / gananciaPorVenta - 1e-9) }
        : null,
    sobra: faltaGanancia > 0 ? null : centavos(-faltaGanancia),
  };
}

export const hayEquilibrio = (e: Equilibrio | SinEquilibrio): e is Equilibrio => !("motivo" in e);

// ------------------------------------------------------------------
// Proyección del mes en curso
// ------------------------------------------------------------------

/**
 * "Si sigues al mismo ritmo": lo vendido hasta hoy, estirado al mes
 * completo. Solo tiene sentido para el mes en curso y después de unos
 * días (antes del día 5 el ritmo engaña).
 */
export function proyeccionDelMes(ingresos: number, margen: number, hoy: Date): { ingresos: number; margen: number; dia: number; diasDelMes: number } | null {
  const dia = hoy.getDate();
  const diasDelMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
  if (dia < 5 || ingresos <= 0) return null;
  const f = diasDelMes / dia;
  return { ingresos: centavos(ingresos * f), margen: centavos(margen * f), dia, diasDelMes };
}

// ------------------------------------------------------------------
// Gastos fijos que escribe Jorge (se guardan en el aparato)
// ------------------------------------------------------------------

/** Lee el número guardado; cualquier cosa rara = no hay. */
export function leerGastoPropio(crudo: string | null): number | null {
  if (crudo === null || crudo.trim() === "") return null;
  const n = Number(crudo);
  return Number.isFinite(n) && n > 0 && n <= 10_000_000 ? centavos(n) : null;
}
