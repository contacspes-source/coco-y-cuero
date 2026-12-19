/**
 * Portada: el texto y las tres láminas (Árabes, Nicho, Diseñador) ya
 * vienen escritos en index.html, para que se vean al instante. Aquí
 * solo se les pone cuántos perfumes hay y se conectan al catálogo:
 * tocar una lámina lo abre ya filtrado por esa categoría.
 */
import type { ClaveCategoria } from "../../compartido/tipos";

export function iniciarPortada(raiz: HTMLElement, alElegir: (categoria: ClaveCategoria) => void) {
  const laminas = [...raiz.querySelectorAll<HTMLAnchorElement>("a.lamina[data-categoria]")];
  for (const a of laminas) {
    a.addEventListener("click", (e) => {
      // con Ctrl/⌘ o botón central se abre en otra pestaña, como cualquier enlace
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      alElegir(a.dataset.categoria as ClaveCategoria);
    });
  }
  return {
    /** Ya cargó el catálogo: cada lámina dice cuántos perfumes tiene. */
    conCuentas(cuentas: Record<string, number>) {
      for (const a of laminas) {
        const n = cuentas[a.dataset.categoria ?? ""] ?? 0;
        const texto = a.querySelector("[data-cuenta]");
        if (texto) texto.textContent = n === 1 ? "1 perfume" : `${n} perfumes`;
        // una categoría sin perfumes no se ofrece (vuelve sola cuando haya)
        const li = a.closest("li");
        if (li) li.hidden = n === 0;
      }
      raiz.dataset.laminas = String(laminas.filter((a) => !a.closest("li")?.hidden).length);
    },
  };
}
