/**
 * Una nota olfativa con su imagen: la foto del ingrediente (la misma en
 * todos los perfumes) o, si todavía no tiene, una inicial discreta marcada
 * como pendiente. Al pasar el cursor (o enfocar) se ve la foto en grande.
 */
import { h } from "../../compartido/dom";
import { imagenDeNota } from "../negocio/ingredientes";

export type FormaNota = "circulo" | "cuadro";

function foto(nota: string, clase: string, tam: string): HTMLElement {
  const img = imagenDeNota(nota);
  if (!img) return h("span", { clase: `${clase} nota-pendiente`, "aria-hidden": "true", title: "Foto pendiente", dataset: { pendiente: nota } }, nota.trim().charAt(0).toUpperCase());
  return h("img", { clase, src: img.src, srcset: img.srcset, sizes: tam, alt: "", loading: "lazy", decoding: "async", "aria-hidden": "true" });
}

/** Miniatura + nombre. `conVista` agrega la vista grande al pasar el cursor (solo si hay foto). */
export function notaConImagen(nota: string, forma: FormaNota = "circulo", conVista = true): HTMLElement {
  const tieneFoto = imagenDeNota(nota) !== null;
  return h(
    "span",
    { clase: `nota-chip nota-${forma}`, tabindex: conVista && tieneFoto ? "0" : null },
    foto(nota, "nota-mini", "64px"),
    h("span", { clase: "nota-nombre" }, nota),
    conVista && tieneFoto ? h("span", { clase: "nota-vista", "aria-hidden": "true" }, foto(nota, "nota-vista-foto", "160px")) : null,
  );
}

/** Galería breve: las notas principales, en miniaturas editoriales con su nombre abajo. */
export function galeriaDeNotas(notas: readonly string[]): HTMLElement | null {
  if (!notas.length) return null;
  return h(
    "div",
    { clase: "galeria-notas", role: "list", "aria-label": "Notas principales" },
    notas.map((n) => h("figure", { clase: "galeria-nota", role: "listitem" }, foto(n, "galeria-foto", "96px"), h("figcaption", null, n))),
  );
}
