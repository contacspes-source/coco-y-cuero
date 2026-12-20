/**
 * Análisis de ventas a partir de una lista ligera de ventas entregadas
 * (una por renglón) y del catálogo que ya está en memoria. Lo usan
 * Inicio y Reportes, para que un mismo número se calcule de una sola
 * forma en todo el panel.
 *
 * Reglas (las mismas que reporte_ventas en la base):
 *  - venta = pedido entregado; cuenta en el día en que se entregó;
 *  - ganancia = precio − costo; el costo es el real del pedido y, si no
 *    lo hay, el del catálogo (en decants, la parte del frasco);
 *  - una venta sin ningún costo conocido cuenta con costo 0 y se avisa
 *    cuántas son ("estimadas"), para no presentar ventas como ganancia.
 *
 * Todo es puro: pruebas en pruebas/analisis.test.ts.
 */
import type { Perfume, VentaLigera } from "../../compartido/tipos";
import { costoDe, costosDeCatalogo } from "./cobrado";
import { diasDe, fechaISO, type Rango } from "./reportes";

export interface ResumenDeVentas {
  ventas: number;
  ingresos: number;
  costo: number;
  ganancia: number;
  /** ventas cuyo costo salió del catálogo o no se conoce */
  estimadas: number;
}

type Costos = ReturnType<typeof costosDeCatalogo>;

const enRango = (v: VentaLigera, r: Rango) => v.fecha >= r.desde && v.fecha <= r.hasta;

export function resumirVentas(ventas: readonly VentaLigera[], costos: Costos, rango?: Rango): ResumenDeVentas {
  const r: ResumenDeVentas = { ventas: 0, ingresos: 0, costo: 0, ganancia: 0, estimadas: 0 };
  for (const v of ventas) {
    if (rango && !enRango(v, rango)) continue;
    const costo = costoDe(v, costos);
    r.ventas++;
    r.ingresos += v.precio;
    r.costo += costo ?? 0;
    r.ganancia += v.precio - (costo ?? 0);
    if (v.costoReal === null) r.estimadas++;
  }
  return r;
}

const desdeISO = (s: string): Date => {
  const [a, m, d] = s.split("-").map(Number);
  return new Date(a!, m! - 1, d!);
};

export function sumarDias(dia: string, n: number): string {
  const d = desdeISO(dia);
  d.setDate(d.getDate() + n);
  return fechaISO(d);
}

/** El periodo del mismo largo justo antes (para comparar). */
export function periodoAnterior(r: Rango): Rango {
  const dias = diasDe(r);
  return { desde: sumarDias(r.desde, -dias), hasta: sumarDias(r.desde, -1) };
}

export interface PuntoDeSerie {
  /** "AAAA-MM-DD" (por día) o "AAAA-MM" (por mes) */
  clave: string;
  ventas: number;
  ingresos: number;
  ganancia: number;
}

/**
 * Evolución de ventas del rango. Hasta 62 días va por día (con los días
 * sin venta en cero, para que la gráfica no mienta); más largo, por mes.
 */
export function serieDeVentas(ventas: readonly VentaLigera[], costos: Costos, rango: Rango): { porMes: boolean; puntos: PuntoDeSerie[] } {
  const porMes = diasDe(rango) > 62;
  const mapa = new Map<string, PuntoDeSerie>();
  const punto = (clave: string) => {
    let p = mapa.get(clave);
    if (!p) mapa.set(clave, (p = { clave, ventas: 0, ingresos: 0, ganancia: 0 }));
    return p;
  };
  if (porMes) {
    for (let d = desdeISO(`${rango.desde.slice(0, 7)}-01`); fechaISO(d) <= rango.hasta; d.setMonth(d.getMonth() + 1)) punto(fechaISO(d).slice(0, 7));
  } else {
    for (let dia = rango.desde; dia <= rango.hasta; dia = sumarDias(dia, 1)) punto(dia);
  }
  for (const v of ventas) {
    if (!enRango(v, rango)) continue;
    const p = punto(porMes ? v.fecha.slice(0, 7) : v.fecha);
    p.ventas++;
    p.ingresos += v.precio;
    p.ganancia += v.precio - (costoDe(v, costos) ?? 0);
  }
  return { porMes, puntos: [...mapa.values()].sort((a, b) => (a.clave < b.clave ? -1 : 1)) };
}

// ------------------------------------------------------------------
// Por producto y por marca
// ------------------------------------------------------------------
export interface VentasDeProducto {
  perfumeId: number;
  marca: string;
  nombre: string;
  imagenUrl: string | null;
  ventas: number;
  /** de esas, cuántas fueron decants */
  decants: number;
  ingresos: number;
  ganancia: number;
}

export interface VentasDeMarca {
  marca: string;
  ventas: number;
  ingresos: number;
  ganancia: number;
}

function perfumeDeCadaPresentacion(perfumes: readonly Perfume[]): Map<number, Perfume> {
  const m = new Map<number, Perfume>();
  for (const p of perfumes) for (const pr of p.presentaciones) m.set(pr.id, p);
  return m;
}

/** Ventas por perfume en el rango, de mayor a menor ingreso. */
export function ventasPorProducto(ventas: readonly VentaLigera[], perfumes: readonly Perfume[], rango: Rango): VentasDeProducto[] {
  const costos = costosDeCatalogo(perfumes);
  const dePresentacion = perfumeDeCadaPresentacion(perfumes);
  const mapa = new Map<number, VentasDeProducto>();
  for (const v of ventas) {
    if (!enRango(v, rango)) continue;
    const p = dePresentacion.get(v.presentacionId);
    const id = p?.id ?? -v.presentacionId; // perfume borrado del catálogo: se agrupa aparte
    let f = mapa.get(id);
    if (!f) mapa.set(id, (f = { perfumeId: id, marca: p?.marca ?? "", nombre: p?.nombre ?? "Perfume que ya no está en el catálogo", imagenUrl: p?.imagenUrl ?? null, ventas: 0, decants: 0, ingresos: 0, ganancia: 0 }));
    f.ventas++;
    if (v.decantMl !== null) f.decants++;
    f.ingresos += v.precio;
    f.ganancia += v.precio - (costoDe(v, costos) ?? 0);
  }
  return [...mapa.values()].sort((a, b) => b.ingresos - a.ingresos || b.ventas - a.ventas || a.nombre.localeCompare(b.nombre));
}

export function ventasPorMarca(productos: readonly VentasDeProducto[]): VentasDeMarca[] {
  const mapa = new Map<string, VentasDeMarca>();
  for (const p of productos) {
    const marca = p.marca || "Sin marca";
    let f = mapa.get(marca);
    if (!f) mapa.set(marca, (f = { marca, ventas: 0, ingresos: 0, ganancia: 0 }));
    f.ventas += p.ventas;
    f.ingresos += p.ingresos;
    f.ganancia += p.ganancia;
  }
  return [...mapa.values()].sort((a, b) => b.ingresos - a.ingresos || a.marca.localeCompare(b.marca));
}

// ------------------------------------------------------------------
// Inventario: bajo, inmovilizado y valor
// ------------------------------------------------------------------
export interface PiezaEnInventario {
  perfumeId: number;
  presentacionId: number;
  marca: string;
  nombre: string;
  ml: number;
  imagenUrl: string | null;
  piezas: number;
  costo: number | null;
  precio: number;
}

/** Una fila por presentación con inventario llevado (existencia no nula). */
export function piezasEnInventario(perfumes: readonly Perfume[]): PiezaEnInventario[] {
  const filas: PiezaEnInventario[] = [];
  for (const p of perfumes) {
    for (const pr of p.presentaciones) {
      if (pr.existencia === null || pr.existencia === undefined) continue;
      filas.push({ perfumeId: p.id, presentacionId: pr.id, marca: p.marca, nombre: p.nombre, ml: pr.ml, imagenUrl: p.imagenUrl, piezas: pr.existencia, costo: pr.costo, precio: pr.precioVenta });
    }
  }
  return filas;
}

/** Con cuántas piezas o menos se considera inventario bajo. */
export const UMBRAL_BAJO = 1;

/**
 * Lo que se está acabando: 0 piezas (agotado) o hasta el umbral. Primero
 * lo agotado que sí se vendió en el periodo (lo que más urge).
 */
export function inventarioBajo(perfumes: readonly Perfume[], ventas: readonly VentaLigera[] = [], umbral = UMBRAL_BAJO): (PiezaEnInventario & { vendidas: number })[] {
  const vendidas = new Map<number, number>();
  for (const v of ventas) if (v.decantMl === null) vendidas.set(v.presentacionId, (vendidas.get(v.presentacionId) ?? 0) + 1);
  return piezasEnInventario(perfumes)
    .filter((f) => f.piezas <= umbral)
    .map((f) => ({ ...f, vendidas: vendidas.get(f.presentacionId) ?? 0 }))
    .sort((a, b) => b.vendidas - a.vendidas || a.piezas - b.piezas || a.nombre.localeCompare(b.nombre));
}

export interface ValorDeInventario {
  piezas: number;
  /** a costo: lo que tienes invertido (solo piezas con costo) */
  aCosto: number;
  /** a precio de venta: lo que entraría si se vende todo */
  aVenta: number;
  /** ganancia esperada de las piezas con costo */
  margenEsperado: number;
  /** piezas sin costo capturado (no entran en "a costo") */
  piezasSinCosto: number;
}

export function valorDeInventario(perfumes: readonly Perfume[]): ValorDeInventario {
  const v: ValorDeInventario = { piezas: 0, aCosto: 0, aVenta: 0, margenEsperado: 0, piezasSinCosto: 0 };
  for (const f of piezasEnInventario(perfumes)) {
    if (f.piezas <= 0) continue;
    v.piezas += f.piezas;
    v.aVenta += f.piezas * f.precio;
    if (f.costo === null) v.piezasSinCosto += f.piezas;
    else {
      v.aCosto += f.piezas * f.costo;
      v.margenEsperado += f.piezas * (f.precio - f.costo);
    }
  }
  return v;
}

export interface PiezaInmovilizada extends PiezaEnInventario {
  /** piezas × costo (0 si no hay costo) */
  valor: number;
  /** null = no se vendió en todo el periodo revisado */
  ultimaVenta: string | null;
  diasSinVenta: number | null;
}

/**
 * Inventario inmovilizado: piezas que tienes y que no se han vendido en
 * `dias` días (ni frasco ni decant). `ventas` debe cubrir al menos ese
 * periodo. Primero lo que más dinero tiene parado.
 */
export function inventarioInmovilizado(perfumes: readonly Perfume[], ventas: readonly VentaLigera[], hoy: string, dias: number): PiezaInmovilizada[] {
  const ultima = new Map<number, string>();
  for (const v of ventas) {
    const previa = ultima.get(v.presentacionId);
    if (!previa || previa < v.fecha) ultima.set(v.presentacionId, v.fecha);
  }
  const corte = sumarDias(hoy, -dias);
  return piezasEnInventario(perfumes)
    .filter((f) => f.piezas > 0)
    .map((f): PiezaInmovilizada => {
      const u = ultima.get(f.presentacionId) ?? null;
      return { ...f, valor: f.piezas * (f.costo ?? 0), ultimaVenta: u, diasSinVenta: u ? diasDe({ desde: u, hasta: hoy }) - 1 : null };
    })
    .filter((f) => f.ultimaVenta === null || f.ultimaVenta < corte)
    .sort((a, b) => b.valor - a.valor || a.nombre.localeCompare(b.nombre));
}

/**
 * Lo que menos se vende de lo que SÍ tienes en inventario: productos con
 * piezas y con las menos ventas del rango (los de cero primero).
 */
export function menosVendidos(perfumes: readonly Perfume[], productos: readonly VentasDeProducto[], cuantos = 10): { perfumeId: number; marca: string; nombre: string; piezas: number; ventas: number; ingresos: number }[] {
  const vendidos = new Map(productos.map((p) => [p.perfumeId, p]));
  const piezas = new Map<number, { marca: string; nombre: string; piezas: number }>();
  for (const f of piezasEnInventario(perfumes)) {
    if (f.piezas <= 0) continue;
    const x = piezas.get(f.perfumeId);
    if (x) x.piezas += f.piezas;
    else piezas.set(f.perfumeId, { marca: f.marca, nombre: f.nombre, piezas: f.piezas });
  }
  return [...piezas.entries()]
    .map(([perfumeId, x]) => ({ perfumeId, ...x, ventas: vendidos.get(perfumeId)?.ventas ?? 0, ingresos: vendidos.get(perfumeId)?.ingresos ?? 0 }))
    .sort((a, b) => a.ventas - b.ventas || b.piezas - a.piezas || a.nombre.localeCompare(b.nombre))
    .slice(0, cuantos);
}

// ------------------------------------------------------------------
// Periodos de Inicio
// ------------------------------------------------------------------
export type PeriodoInicio = "7-dias" | "30-dias" | "mes" | "mes-pasado" | "anio";

export const PERIODOS_INICIO: { clave: PeriodoInicio; nombre: string }[] = [
  { clave: "7-dias", nombre: "7 días" },
  { clave: "30-dias", nombre: "30 días" },
  { clave: "mes", nombre: "Este mes" },
  { clave: "mes-pasado", nombre: "Mes pasado" },
  { clave: "anio", nombre: "Este año" },
];

export function rangoDeInicio(p: PeriodoInicio, hoy: Date): Rango {
  const a = hoy.getFullYear();
  const m = hoy.getMonth();
  const dia = fechaISO(hoy);
  switch (p) {
    case "7-dias":
      return { desde: sumarDias(dia, -6), hasta: dia };
    case "30-dias":
      return { desde: sumarDias(dia, -29), hasta: dia };
    case "mes":
      return { desde: fechaISO(new Date(a, m, 1)), hasta: dia };
    case "mes-pasado":
      return { desde: fechaISO(new Date(a, m - 1, 1)), hasta: fechaISO(new Date(a, m, 0)) };
    case "anio":
      return { desde: fechaISO(new Date(a, 0, 1)), hasta: dia };
  }
}

/**
 * Un solo rango que cubre todo lo que Inicio enseña: el periodo elegido,
 * su periodo anterior, el mes en curso y hoy. Así basta una consulta.
 */
export function rangoQueCubre(periodo: Rango, hoy: Date): Rango {
  const dia = fechaISO(hoy);
  const inicioDeMes = fechaISO(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
  const anterior = periodoAnterior(periodo);
  return { desde: [anterior.desde, inicioDeMes].sort()[0]!, hasta: [periodo.hasta, dia].sort()[1]! };
}
