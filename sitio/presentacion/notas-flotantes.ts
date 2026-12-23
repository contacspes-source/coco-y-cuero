/**
 * Los ingredientes que flotan alrededor del frasco de la portada. Qué sale
 * lo decide negocio/ingredientes.ts y dónde, negocio/composicion.ts; aquí
 * solo se ponen en pantalla.
 *
 * Todo el movimiento es de `transform`/`opacity` en CSS: cada ingrediente
 * aparece alejándose apenas del frasco y luego se mece muy despacio. Las
 * fotos se piden al tamaño en que se van a ver y solo las del perfume en
 * turno (y las del que sigue). El frasco nunca las espera.
 */
import { h } from "../../compartido/dom";
import type { Pieza, Rect } from "../negocio/composicion";
import { fuentesDeIngrediente } from "../negocio/ingredientes";
import { sinMovimiento } from "./movimiento";

/** Lo que tarda en irse un ingrediente (igual que en estilos.css). */
const SALIDA = 450;
/** Cuánto se aleja del frasco al aparecer (px). */
const IMPULSO = 22;

export function crearNotasFlotantes() {
  const capa = h("div", { clase: "escena-notas", "aria-hidden": "true" });

  function recoger() {
    for (const el of capa.querySelectorAll<HTMLElement>(".nota:not(.sale)")) {
      if (sinMovimiento()) {
        el.remove();
        continue;
      }
      el.classList.add("sale");
      setTimeout(() => el.remove(), SALIDA);
    }
  }

  function crear(p: Pieza, i: number, frasco: Rect, quieta: boolean): HTMLElement {
    const f = fuentesDeIngrediente(p.clave);
    const img = h("img", { alt: "", decoding: "async", draggable: "false", width: Math.round(p.ancho), height: Math.round(p.alto) });
    img.sizes = `${Math.ceil(Math.max(p.ancho, p.alto))}px`;
    img.srcset = f.srcset;
    img.src = f.src;
    const el = h("span", { clase: `nota nota-${p.plano}` }, img);
    const dx = p.x + p.ancho / 2 - (frasco.x + frasco.ancho / 2);
    const dy = p.y + p.alto / 2 - (frasco.y + frasco.alto / 2);
    const largo = Math.hypot(dx, dy) || 1;
    el.style.cssText =
      `left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;width:${p.ancho.toFixed(1)}px;height:${p.alto.toFixed(1)}px;rotate:${p.giro}deg;` +
      `--dx:${((-dx / largo) * IMPULSO).toFixed(1)}px;--dy:${((-dy / largo) * IMPULSO).toFixed(1)}px;--i:${i};--mece:${8 + i * 1.4}s`;
    if (quieta) el.classList.add("lista");
    // aparece cuando su foto ya se puede pintar; si no llega, no deja hueco
    else img.decode().then(() => el.classList.add("lista"), () => el.remove());
    return el;
  }

  return {
    capa,
    /** Cambian los ingredientes: se van los de antes y aparecen los del perfume nuevo. */
    mostrar(piezas: readonly Pieza[], frasco: Rect) {
      recoger();
      capa.append(...piezas.map((p, i) => crear(p, i, frasco, false)));
    },
    /** Mismo perfume en otro tamaño de pantalla: solo cambian de lugar, sin volver a entrar. */
    recolocar(piezas: readonly Pieza[], frasco: Rect) {
      capa.replaceChildren(...piezas.map((p, i) => crear(p, i, frasco, true)));
    },
    /** Deja pedidas las fotos del perfume que sigue, al tamaño en que se van a usar. */
    precargar(claves: readonly string[], lado: number) {
      for (const clave of claves) {
        const f = fuentesDeIngrediente(clave);
        const previa = new Image();
        previa.sizes = `${Math.ceil(lado)}px`;
        previa.srcset = f.srcset;
        previa.src = f.src;
      }
    },
  };
}
