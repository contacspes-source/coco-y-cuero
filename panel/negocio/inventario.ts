/**
 * Inventario para ir a surtir: qué tienes (piezas y frascos abiertos para
 * decants), qué vendiste en los últimos días y qué conviene volver a
 * comprar. Todo sale de lo que ya está en el panel (catálogo, frascos y
 * pedidos); no guarda nada nuevo.
 *
 * Reglas de "conviene surtir":
 *   - botella: se acabó (0 piezas) y la vendiste en el periodo, o te
 *     quedan menos piezas de las que vendiste en el periodo;
 *   - frasco para decants: le queda menos del 20 % (si está medido).
 * Los perfumes sobre pedido (sin inventario) no se piden por adelantado.
 * Pruebas en pruebas/inventario.test.ts.
 */
import type { EstadoPedido, FrascoDecant, PedidoAdmin, Perfume } from "../../compartido/tipos";
import { capacidadFrasco } from "./decants";

export const DIAS_PERIODO = [30, 60, 90] as const;
/** Abajo de esto, el frasco abierto ya se está acabando. */
export const FRASCO_CASI_VACIO = 0.2;

/** Estados que cuentan como venta (ya hay dinero o compromiso). */
const VENDIDO: EstadoPedido[] = ["apartado", "comprado", "entregado"];

export interface FrascoEnInventario {
  mlRestante: number;
  capacidad: number;
  sinMedir: boolean;
  mlVendido: number;
}

export interface FilaInventario {
  perfumeId: number;
  presentacionId: number;
  marca: string;
  nombre: string;
  ml: number;
  publicado: boolean;
  imagenUrl: string | null;
  /** null = sobre pedido (no llevas inventario) */
  piezas: number | null;
  costo: number | null;
  precio: number;
  frasco: FrascoEnInventario | null;
  /** botellas vendidas en el periodo */
  botellas: number;
  /** decants vendidos en el periodo y sus ml */
  decants: number;
  mlDecants: number;
  ultimaVenta: string | null;
  surtir: boolean;
  /** por qué conviene surtir ("Se acabó · vendiste 3") */
  motivo: string | null;
}

export interface ResumenInventario {
  piezas: number;
  /** piezas × costo (solo las que tienen costo) */
  valorCosto: number;
  /** piezas × precio de venta: lo que entraría si se vende todo */
  valorVenta: number;
  /** renglones con piezas que no vendieron nada (ni botella ni decant) en el periodo */
  sinMovimiento: number;
  /** lo que esas piezas paradas valen a costo */
  valorParado: number;
  perfumesConPiezas: number;
  frascosAbiertos: number;
  porSurtir: number;
  /** botellas + decants vendidos en el periodo */
  vendidos: number;
  /** renglones (presentaciones) en la lista */
  perfumes: number;
}

/** `todos`: incluye también los que nunca has tenido ni vendido (para buscar en todo el catálogo). */
export function armarInventario(perfumes: Perfume[], frascos: FrascoDecant[], pedidos: PedidoAdmin[], desde: Date, todos = false): FilaInventario[] {
  const desdeMs = desde.getTime();
  const ventas = new Map<number, { botellas: number; decants: number; mlDecants: number; ultima: string | null }>();
  for (const p of pedidos) {
    if (!VENDIDO.includes(p.estado)) continue;
    const v = ventas.get(p.presentacionId) ?? { botellas: 0, decants: 0, mlDecants: 0, ultima: null };
    if (!v.ultima || p.creadoEn > v.ultima) v.ultima = p.creadoEn;
    if (new Date(p.creadoEn).getTime() >= desdeMs) {
      if (p.decantMl) {
        v.decants += 1;
        v.mlDecants += p.decantMl;
      } else v.botellas += 1;
    }
    ventas.set(p.presentacionId, v);
  }
  const abiertos = new Map(frascos.map((f) => [f.presentacionId, f]));

  const filas: FilaInventario[] = [];
  for (const p of perfumes) {
    for (const pr of p.presentaciones) {
      const piezas = pr.existencia ?? null;
      const f = abiertos.get(pr.id) ?? null;
      const v = ventas.get(pr.id);
      // solo lo que tienes, lo abierto o lo que se vendió alguna vez
      if (!todos && !(piezas !== null && piezas > 0) && !f && !v) continue;
      const frasco: FrascoEnInventario | null = f
        ? { mlRestante: f.mlRestante, capacidad: capacidadFrasco(f, pr.ml), sinMedir: f.sinMedir, mlVendido: f.mlVendido }
        : null;
      const botellas = v?.botellas ?? 0;
      const motivo = motivoSurtir(piezas, botellas, frasco);
      filas.push({
        perfumeId: p.id,
        presentacionId: pr.id,
        marca: p.marca,
        nombre: p.nombre,
        ml: pr.ml,
        publicado: p.publicado,
        imagenUrl: p.imagenUrl,
        piezas,
        costo: pr.costo,
        precio: pr.precioVenta,
        frasco,
        botellas,
        decants: v?.decants ?? 0,
        mlDecants: v?.mlDecants ?? 0,
        ultimaVenta: v?.ultima ?? null,
        surtir: motivo !== null,
        motivo,
      });
    }
  }
  return filas.sort(
    (a, b) =>
      Number(b.surtir) - Number(a.surtir) ||
      b.botellas + b.decants - (a.botellas + a.decants) ||
      `${a.marca} ${a.nombre}`.localeCompare(`${b.marca} ${b.nombre}`, "es"),
  );
}

export function motivoSurtir(piezas: number | null, botellas: number, frasco: FrascoEnInventario | null): string | null {
  const razones: string[] = [];
  const vendiste = `vendiste ${botellas} ${botellas === 1 ? "botella" : "botellas"}`;
  if (piezas !== null && piezas <= 0 && botellas > 0) razones.push(`Se acabó · ${vendiste}`);
  else if (piezas !== null && piezas > 0 && botellas > piezas) razones.push(`Te ${piezas === 1 ? "queda 1" : `quedan ${piezas}`} · ${vendiste}`);
  if (frasco && !frasco.sinMedir && frasco.capacidad > 0 && frasco.mlRestante / frasco.capacidad < FRASCO_CASI_VACIO) {
    razones.push(`Frasco para decants casi vacío (${Math.round(frasco.mlRestante * 10) / 10} ml)`);
  }
  return razones.length ? razones.join(" · ") : null;
}

/** Tiene piezas y no se vendió nada de él (ni botella ni decant) en el periodo. */
export const estaParado = (f: FilaInventario): boolean => f.piezas !== null && f.piezas > 0 && f.botellas + f.decants === 0;

export function resumirInventario(filas: FilaInventario[]): ResumenInventario {
  let piezas = 0;
  let valorCosto = 0;
  let perfumesConPiezas = 0;
  let valorVenta = 0;
  let sinMovimiento = 0;
  let valorParado = 0;
  for (const f of filas) {
    if (f.piezas && f.piezas > 0) {
      piezas += f.piezas;
      perfumesConPiezas++;
      valorVenta += f.piezas * f.precio;
      if (f.costo) valorCosto += f.piezas * f.costo;
      if (estaParado(f)) {
        sinMovimiento++;
        if (f.costo) valorParado += f.piezas * f.costo;
      }
    }
  }
  return {
    piezas,
    valorCosto: Math.round(valorCosto * 100) / 100,
    valorVenta: Math.round(valorVenta * 100) / 100,
    sinMovimiento,
    valorParado: Math.round(valorParado * 100) / 100,
    perfumesConPiezas,
    frascosAbiertos: filas.filter((f) => f.frasco).length,
    porSurtir: filas.filter((f) => f.surtir).length,
    vendidos: filas.reduce((s, f) => s + f.botellas + f.decants, 0),
    perfumes: filas.length,
  };
}

export type VistaInventario = "surtir" | "tengo" | "abiertos" | "vendido" | "parado" | "todos";

export function filtrarInventario(filas: FilaInventario[], vista: VistaInventario, texto = ""): FilaInventario[] {
  const q = texto.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return filas.filter((f) => {
    if (vista === "surtir" && !f.surtir) return false;
    if (vista === "tengo" && !(f.piezas !== null && f.piezas > 0)) return false;
    if (vista === "abiertos" && !f.frasco) return false;
    if (vista === "vendido" && f.botellas + f.decants === 0) return false;
    if (vista === "parado" && !estaParado(f)) return false;
    if (!q) return true;
    return `${f.marca} ${f.nombre} ${f.ml}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q);
  });
}

/** Texto para llevar al proveedor (o mandarte por WhatsApp). */
export function listaParaSurtir(filas: FilaInventario[]): string {
  const surtir = filas.filter((f) => f.surtir);
  if (!surtir.length) return "";
  return [
    "Para surtir · Coco & Cuero",
    ...surtir.map((f) => `• ${f.marca} ${f.nombre} ${f.ml} ml — ${f.motivo}`),
  ].join("\n");
}
