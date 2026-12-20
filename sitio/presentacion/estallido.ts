/**
 * Las notas del perfume de la portada "estallan" alrededor del frasco:
 * fotos de sus ingredientes (vainilla, rosa, madera…) salen de detrás del
 * frasco, se abren hacia su lugar y se quedan flotando suave. Al cambiar
 * de perfume regresan hacia el frasco y se desvanecen.
 *
 * Solo salen las notas que ya tienen foto (negocio: notasConFoto). Con
 * "menos movimiento" aparecen en su lugar, quietas.
 */
import { h } from "../../compartido/dom";
import { sinMovimiento } from "./movimiento";

/**
 * Lugares alrededor del frasco, en % de la escena: centro (x, y), ancho,
 * giro y si va volteada. Dejan libre la ficha (abajo a la izquierda) y las
 * flechas (arriba a la derecha).
 */
const LUGARES = [
  { x: 26, y: 15, ancho: 22, giro: -16, voltear: false },
  { x: 89, y: 34, ancho: 18, giro: 18, voltear: true },
  { x: 13, y: 38, ancho: 15, giro: 10, voltear: true },
  { x: 53, y: 4, ancho: 16, giro: 8, voltear: false },
  { x: 95, y: 71, ancho: 16, giro: -12, voltear: false },
  { x: 73, y: 97, ancho: 14, giro: 22, voltear: true },
] as const;

/** En teléfono la ficha va debajo y las flechas arriba a la derecha: otro reparto. */
const LUGARES_TELEFONO = [
  { x: 19, y: 13, ancho: 24, giro: -16, voltear: false },
  { x: 91, y: 33, ancho: 19, giro: 18, voltear: true },
  { x: 8, y: 50, ancho: 16, giro: 10, voltear: true },
  { x: 35, y: 3, ancho: 15, giro: 8, voltear: false },
  { x: 94, y: 67, ancho: 17, giro: -12, voltear: false },
  { x: 17, y: 86, ancho: 15, giro: 22, voltear: true },
] as const;
const telefono = matchMedia("(max-width: 620px)");

/** Con una sola nota bastan tres piezas, repartidas. */
const LUGARES_UNA_NOTA = [0, 1, 4];

/** De dónde salen: detrás del frasco (en % de la escena). */
const ORIGEN = { x: 62, y: 58 };

const SUAVE = "cubic-bezier(.16,1,.3,1)";

export const fotoDeNota = (clave: string) => `/assets/img/notas/${clave}.webp`;

export function crearEstallido() {
  const capa = h("div", { clase: "escena-notas", "aria-hidden": "true" });

  /** Distancia en px del lugar al origen, para que la pieza salga de ahí. */
  function desdeElOrigen(x: number, y: number) {
    const ancho = capa.clientWidth;
    const alto = capa.clientHeight;
    return { dx: ((ORIGEN.x - x) / 100) * ancho, dy: ((ORIGEN.y - y) / 100) * alto };
  }

  function recoger() {
    for (const pieza of capa.querySelectorAll<HTMLElement>(".nota:not(.se-va)")) {
      pieza.classList.add("se-va");
      const img = pieza.firstElementChild as HTMLElement | null;
      if (sinMovimiento() || !img?.animate) {
        pieza.remove();
        continue;
      }
      const { dx, dy } = desdeElOrigen(Number(pieza.dataset.x), Number(pieza.dataset.y));
      img
        .animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx * 0.45}px, ${dy * 0.45}px) scale(.5)`, opacity: 0 }], {
          duration: 480,
          easing: "cubic-bezier(.5,0,.75,0)",
          fill: "forwards",
        })
        .finished.then(
          () => pieza.remove(),
          () => pieza.remove(),
        );
    }
  }

  /** Cambia las notas: se recogen las de antes y estallan las del perfume nuevo. */
  function mostrar(claves: string[]) {
    recoger();
    if (!claves.length) return;
    const todos = telefono.matches ? LUGARES_TELEFONO : LUGARES;
    const lugares = claves.length === 1 ? LUGARES_UNA_NOTA.map((i) => todos[i]!) : todos;
    const quieto = sinMovimiento();
    lugares.forEach((l, i) => {
      const img = h("img", { src: fotoDeNota(claves[i % claves.length]!), alt: "", decoding: "async", draggable: "false" });
      const pieza = h("span", { clase: "nota", dataset: { x: String(l.x), y: String(l.y) } }, img);
      pieza.style.cssText = `left:${l.x}%;top:${l.y}%;width:${l.ancho}%;rotate:${l.giro}deg;${l.voltear ? "scale:-1 1;" : ""}--flota:${5.5 + (i % 3) * 1.3}s;--retraso:${-i * 0.9}s`;
      capa.append(pieza);
      if (quieto || !img.animate) return;
      const { dx, dy } = desdeElOrigen(l.x, l.y);
      // sale de detrás del frasco, se pasa un poco de su lugar y regresa
      img.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(.15) rotate(${-l.giro}deg)`, opacity: 0 },
          { opacity: 1, offset: 0.25 },
          { transform: `translate(${-dx * 0.07}px, ${-dy * 0.07}px) scale(1.06)`, offset: 0.7 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 1100, delay: 180 + i * 55, easing: SUAVE, fill: "backwards" },
      );
    });
  }

  return { capa, mostrar };
}
