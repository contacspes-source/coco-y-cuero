/**
 * Perfumes normales y tester.
 *
 * Un tester es un perfume aparte en el catálogo (tiene su propio precio,
 * costo y piezas) y se reconoce por su NOMBRE: "Bad Boy Cobalt Tester".
 * Así no hace falta nada nuevo en la base y en pedidos, reportes e
 * inventario se ve solo que lo que se vendió fue el tester. También se
 * reconocen los que Jorge ya tenía: "… Probador" y "… T".
 * Pruebas en pruebas/tester.test.ts.
 */
import { sinAcentos } from "../../compartido/texto";
import type { Perfume, PerfumeEditable, TipoPerfume } from "../../compartido/tipos";
import { aEditable } from "./catalogo";

export type ClasePerfume = "todos" | "normales" | "tester";

export const CLASES: Record<ClasePerfume, string> = { todos: "Todos", normales: "Normales", tester: "Tester" };

const PALABRA = /[\s\-–·(]*(?<![\p{L}\p{N}])(?:testers?|probador)(?![\p{L}\p{N}])\)?/giu;
/** una T suelta al final (mayúscula): "Versace Eros Parfum T" */
const T_FINAL = /\s+T\s*$/u;

/** "Bad Boy Cobalt Tester" → "Bad Boy Cobalt". Si solo dice "Tester", se deja igual. */
export function nombreSinTester(nombre: string): string {
  const limpio = nombre.replace(PALABRA, " ").replace(T_FINAL, "").replace(/\s+/g, " ").trim();
  return limpio || nombre.trim();
}

export function esTester(nombre: string): boolean {
  return nombre.search(PALABRA) >= 0 || T_FINAL.test(nombre);
}

/** Pone o quita la marca de tester en el nombre. */
export function marcarTester(nombre: string, si: boolean): string {
  if (si === esTester(nombre)) return nombre;
  return si ? `${nombre.trim()} Tester`.trim() : nombreSinTester(nombre);
}

export function esDeClase(nombre: string, clase: ClasePerfume): boolean {
  return clase === "todos" || esTester(nombre) === (clase === "tester");
}

export function contarClases(nombres: string[]): Record<ClasePerfume, number> {
  const tester = nombres.filter(esTester).length;
  return { todos: nombres.length, normales: nombres.length - tester, tester };
}

// ------------------------------------------------------------------
// El tester y su perfume normal
// ------------------------------------------------------------------

interface Emparejable {
  presentacionId: number;
  marca: string;
  nombre: string;
  tipo: TipoPerfume;
  ml: number;
}

/** Mismo perfume y tamaño; no importa si el nombre repite la marca ("Versace Eros" de Versace). */
function clave(x: Emparejable): string {
  const marca = sinAcentos(x.marca.trim());
  const nombre = sinAcentos(nombreSinTester(x.nombre));
  return `${marca}|${nombre.startsWith(`${marca} `) ? nombre.slice(marca.length + 1) : nombre}|${x.ml}`;
}

/**
 * presentación → su pareja (del tester a su normal y al revés). Manda la
 * misma concentración (EDP, EDT…); si no coincide, solo se empareja
 * cuando no hay duda de cuál es.
 */
export function parejas<T extends Emparejable>(renglones: T[]): Map<number, T> {
  const normales = new Map<string, T[]>();
  for (const r of renglones) if (!esTester(r.nombre)) normales.set(clave(r), [...(normales.get(clave(r)) ?? []), r]);
  const r = new Map<number, T>();
  for (const t of renglones) {
    if (!esTester(t.nombre)) continue;
    const iguales = normales.get(clave(t)) ?? [];
    const normal = iguales.find((n) => n.tipo === t.tipo) ?? (iguales.length === 1 ? iguales[0] : undefined);
    if (!normal) continue;
    r.set(t.presentacionId, normal);
    if (!r.has(normal.presentacionId) || t.tipo === normal.tipo) r.set(normal.presentacionId, t);
  }
  return r;
}

/**
 * El tester de un perfume, listo para guardar: copia marca, tipo, género,
 * categoría, notas y foto; solo cambian precio y costo. Nace oculto en la
 * página. Si ese perfume ya tiene tester en otro tamaño, se le agrega este.
 */
export function testerDe(perfumes: Perfume[], normal: Perfume, d: { ml: number; precio: number; costo: number | null }): PerfumeEditable {
  const presentacion = { ml: d.ml, precioVenta: d.precio, costo: d.costo };
  const mismo = (p: Perfume) =>
    p.marca === normal.marca && p.tipo === normal.tipo && esTester(p.nombre) && sinAcentos(nombreSinTester(p.nombre)) === sinAcentos(normal.nombre.trim());
  const ya = perfumes.find(mismo);
  if (ya) {
    const e = aEditable(ya);
    return { ...e, presentaciones: [...e.presentaciones, presentacion] };
  }
  const { id: _id, ...copia } = aEditable(normal);
  return { ...copia, nombre: marcarTester(normal.nombre, true), publicado: false, presentaciones: [presentacion] };
}
