/**
 * Decants → Mi colección: tus perfumes personales (no mercancía).
 *
 * Con la migración 028 la base dice cuáles son (perfume_panel.de_coleccion).
 * Sin ella se adivina: los ocultos en la página que tienen un frasco
 * abierto para decants (así quedaban los que diste de alta desde Vender).
 *
 * Todo puro (pruebas/coleccion.test.ts).
 */
import type { DatosDecants, FrascoDecant, Perfume, Presentacion } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import { frascoAbierto } from "./decants";

export type FiltroColeccion = "todos" | "abiertos" | "cerrados";

export interface PerfumeDeColeccion {
  perfume: Perfume;
  /** el tamaño que usas para decants: el que tiene frasco abierto, si no el más grande */
  presentacion: Presentacion;
  frasco: FrascoDecant | null;
}

/** ¿Qué perfumes son de tu colección? */
export function idsDeColeccion(perfumes: Perfume[], d: DatosDecants): Set<number> {
  if (d.conColeccion) return new Set(d.coleccion ?? []);
  return new Set(
    perfumes
      .filter((p) => !p.publicado && p.presentaciones.some((pr) => frascoAbierto(d, pr.id)))
      .map((p) => p.id),
  );
}

export function presentacionDeColeccion(p: Perfume, d: Pick<DatosDecants, "frascos">): Presentacion | null {
  if (!p.presentaciones.length) return null;
  return p.presentaciones.find((pr) => frascoAbierto(d, pr.id)) ?? [...p.presentaciones].sort((a, b) => b.ml - a.ml)[0]!;
}

/** Tu colección, con su frasco abierto (si hay). Los abiertos primero, luego por nombre. */
export function perfumesDeColeccion(perfumes: Perfume[], d: DatosDecants, filtro: FiltroColeccion = "todos", texto = ""): PerfumeDeColeccion[] {
  const ids = idsDeColeccion(perfumes, d);
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  return perfumes
    .filter((p) => ids.has(p.id))
    .flatMap((perfume) => {
      const presentacion = presentacionDeColeccion(perfume, d);
      if (!presentacion) return [];
      return [{ perfume, presentacion, frasco: frascoAbierto(d, presentacion.id) }];
    })
    .filter((x) => (filtro === "abiertos" ? !!x.frasco : filtro === "cerrados" ? !x.frasco : true))
    .filter((x) => {
      if (!palabras.length) return true;
      const pajar = sinAcentos(`${x.perfume.marca} ${x.perfume.nombre} ${x.perfume.tipo}`);
      return palabras.every((w) => pajar.includes(w));
    })
    .sort(
      (a, b) =>
        Number(!!b.frasco) - Number(!!a.frasco) ||
        `${a.perfume.marca} ${a.perfume.nombre}`.localeCompare(`${b.perfume.marca} ${b.perfume.nombre}`, "es"),
    );
}

/** Cuántos hay abiertos y sin abrir (para las pestañas de filtro). */
export function conteoColeccion(perfumes: Perfume[], d: DatosDecants): { todos: number; abiertos: number; cerrados: number } {
  const lista = perfumesDeColeccion(perfumes, d);
  const abiertos = lista.filter((x) => x.frasco).length;
  return { todos: lista.length, abiertos, cerrados: lista.length - abiertos };
}

/**
 * Lo que le queda a lo que acabas de agregar: "no lo he abierto",
 * "sé cuántos ml le quedan" o "no sé (sin medir)".
 */
export type AperturaColeccion = { modo: "cerrado" } | { modo: "medido"; mlRestante: number } | { modo: "sin-medir" };

/**
 * Costo de lo que le queda a un frasco de tu colección: la parte
 * proporcional de lo que te costó la botella completa.
 */
export function costoDeLoQueQueda(costoBotella: number | null, mlBotella: number, mlRestante: number): number {
  if (costoBotella === null || !(mlBotella > 0) || !(mlRestante > 0)) return 0;
  return Math.round(((costoBotella * Math.min(mlRestante, mlBotella)) / mlBotella) * 100) / 100;
}

/** Problemas de "¿cuántos ml le quedan?" al agregar o abrir. */
export function validarApertura(a: AperturaColeccion, mlBotella: number): { campo: string; mensaje: string }[] {
  if (a.modo !== "medido") return [];
  if (!Number.isFinite(a.mlRestante) || a.mlRestante <= 0) return [{ campo: "ml-restante", mensaje: "Escribe cuántos ml le quedan (más de 0)." }];
  if (mlBotella > 0 && a.mlRestante > mlBotella) return [{ campo: "ml-restante", mensaje: `No le pueden quedar más de ${mlBotella} ml.` }];
  return [];
}
