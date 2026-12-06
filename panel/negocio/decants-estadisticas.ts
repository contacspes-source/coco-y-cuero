/**
 * Números para la venta rápida y las gráficas de Decants → Ventas.
 * Todo sale de los pedidos que ya trae el panel (no hay consultas nuevas).
 * Pruebas en pruebas/decants-estadisticas.test.ts.
 */
import type { PedidoAdmin } from "../../compartido/tipos";
import { diaMexico } from "./decants";

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Ventas de decants que cuentan (no canceladas). */
export const ventasDecant = (pedidos: readonly PedidoAdmin[]) => pedidos.filter((p) => p.decantMl !== null && p.estado !== "cancelado");

/** Hora (0 a 23) en México. */
export function horaMexico(fecha: Date | string): number {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", hour: "numeric", hourCycle: "h23" }).format(new Date(fecha)));
  return h === 24 ? 0 : h;
}

export interface PorHora {
  hora: number;
  ventas: number;
  ingresos: number;
}

/**
 * Ventas por hora de ese día. Siempre va de 9 a 17 h como mínimo (la
 * mañana del tianguis) y se estira si hubo ventas antes o después.
 */
export function ventasPorHora(pedidos: readonly PedidoAdmin[], dia: string): PorHora[] {
  const del = ventasDecant(pedidos).filter((p) => diaMexico(p.creadoEn) === dia);
  const horas = del.map((p) => horaMexico(p.creadoEn));
  const desde = Math.min(9, ...horas);
  const hasta = Math.max(17, ...horas);
  const r: PorHora[] = [];
  for (let hora = desde; hora <= hasta; hora++) r.push({ hora, ventas: 0, ingresos: 0 });
  del.forEach((p, i) => {
    const x = r[horas[i]! - desde]!;
    x.ventas++;
    x.ingresos = centavos(x.ingresos + p.precioPactado);
  });
  return r;
}

export interface PorTamano {
  ml: number;
  ventas: number;
  ingresos: number;
}

/** Cuántos de 5, de 10, etc. salieron ese día (de menor a mayor). */
export function ventasPorTamano(pedidos: readonly PedidoAdmin[], dia: string): PorTamano[] {
  const m = new Map<number, PorTamano>();
  for (const p of ventasDecant(pedidos)) {
    if (diaMexico(p.creadoEn) !== dia) continue;
    const x = m.get(p.decantMl!) ?? { ml: p.decantMl!, ventas: 0, ingresos: 0 };
    x.ventas++;
    x.ingresos = centavos(x.ingresos + p.precioPactado);
    m.set(p.decantMl!, x);
  }
  return [...m.values()].sort((a, b) => a.ml - b.ml);
}

export interface DiaDeVenta {
  dia: string;
  ventas: number;
  ingresos: number;
  ganancia: number;
}

/**
 * Los últimos `cuantos` días en que vendiste decants (normalmente
 * domingos), del más viejo al más nuevo. `incluir` (p. ej. hoy) sale
 * aunque todavía no tenga ventas.
 */
export function diasConVentas(pedidos: readonly PedidoAdmin[], cuantos = 8, incluir?: string): DiaDeVenta[] {
  const m = new Map<string, DiaDeVenta>();
  if (incluir) m.set(incluir, { dia: incluir, ventas: 0, ingresos: 0, ganancia: 0 });
  for (const p of ventasDecant(pedidos)) {
    const dia = diaMexico(p.creadoEn);
    const x = m.get(dia) ?? { dia, ventas: 0, ingresos: 0, ganancia: 0 };
    x.ventas++;
    x.ingresos = centavos(x.ingresos + p.precioPactado);
    x.ganancia = centavos(x.ganancia + p.precioPactado - (p.costoReal ?? 0));
    m.set(dia, x);
  }
  return [...m.values()].sort((a, b) => a.dia.localeCompare(b.dia)).slice(-cuantos);
}

/**
 * Cuántos decants de cada presentación se vendieron en los últimos
 * `dias` días: la venta rápida pone primero los que más salen.
 */
export function masVendidos(pedidos: readonly PedidoAdmin[], hoy: Date, dias = 60): Map<number, number> {
  const limite = hoy.getTime() - dias * 86_400_000;
  const m = new Map<number, number>();
  for (const p of ventasDecant(pedidos)) {
    if (new Date(p.creadoEn).getTime() < limite) continue;
    m.set(p.presentacionId, (m.get(p.presentacionId) ?? 0) + 1);
  }
  return m;
}

/** Cuánto entró por cada forma de pago ese día (solo lo cobrado ese día). */
export function cobradoPorForma(pedidos: readonly PedidoAdmin[], dia: string): { efectivo: number; transferencia: number; otro: number; fiado: number } {
  const r = { efectivo: 0, transferencia: 0, otro: 0, fiado: 0 };
  for (const p of ventasDecant(pedidos)) {
    if (diaMexico(p.creadoEn) !== dia) continue;
    r.fiado = centavos(r.fiado + p.saldo);
    for (const x of p.pagos) {
      if (diaMexico(x.fecha) !== dia) continue;
      if (x.forma === "efectivo") r.efectivo = centavos(r.efectivo + x.monto);
      else if (x.forma === "transferencia") r.transferencia = centavos(r.transferencia + x.monto);
      else r.otro = centavos(r.otro + x.monto);
    }
  }
  return r;
}

/** "dom 29 nov" (o "Hoy"). */
export function nombreCortoDia(dia: string, hoy: string): string {
  if (dia === hoy) return "Hoy";
  const [a, m, d] = dia.split("-").map(Number);
  const f = new Date(Date.UTC(a!, m! - 1, d!, 12));
  const SEMANA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `${SEMANA[f.getUTCDay()]} ${d} ${MESES[m! - 1]}`;
}
