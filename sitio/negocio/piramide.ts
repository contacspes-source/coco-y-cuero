/**
 * Notas de salida, corazón y fondo de un perfume, listas para mostrarse.
 * Solo se muestra lo que está registrado: si falta una etapa, no se
 * rellena con nada.
 */
import { leerPiramide, type FilaPiramide } from "../datos/piramide";

export type Etapa = "salida" | "corazon" | "fondo";
export const ETAPAS: { clave: Etapa; nombre: string; explica: string }[] = [
  { clave: "salida", nombre: "Salida", explica: "Lo primero que se percibe" },
  { clave: "corazon", nombre: "Corazón", explica: "Lo que aparece después y le da personalidad" },
  { clave: "fondo", nombre: "Fondo", explica: "Lo que permanece más tiempo" },
];
export type Piramide = { etapa: Etapa; nombre: string; explica: string; notas: string[] }[];

/** Agrupa y ordena las filas; descarta etapas desconocidas, vacíos y repetidos. */
export function agruparPiramide(filas: FilaPiramide[]): Piramide {
  return ETAPAS.map((e) => {
    const notas = filas
      .filter((f) => f && f.etapa === e.clave && typeof f.nota === "string" && f.nota.trim())
      .sort((a, b) => Number(a.orden) - Number(b.orden))
      .map((f) => f.nota.trim());
    return { etapa: e.clave, nombre: e.nombre, explica: e.explica, notas: [...new Set(notas)] };
  }).filter((g) => g.notas.length > 0);
}

const memoria = new Map<number, Promise<Piramide>>();

/** Pide la pirámide una sola vez por perfume. */
export function piramideDe(perfumeId: number, pedir?: typeof fetch): Promise<Piramide> {
  let p = memoria.get(perfumeId);
  if (!p) {
    p = leerPiramide(perfumeId, pedir).then(agruparPiramide);
    memoria.set(perfumeId, p);
  }
  return p;
}
