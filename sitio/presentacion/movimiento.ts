/**
 * Movimiento del sitio público:
 * - las tarjetas de perfume entran escalonadas al filtrar o "ver más",
 * - las secciones de abajo aparecen suavemente al llegar a ellas,
 * - al abrir un perfume, su foto "vuela" de la tarjeta al detalle.
 *
 * Todo usa solo transform y opacity (lo que el teléfono anima sin
 * esfuerzo) y se apaga si la persona pidió menos movimiento en su
 * sistema (prefers-reduced-motion).
 */

import { rutaDeSilueta } from "../../compartido/fotos-mejoradas";
import { quitarBlancoDeLasOrillas } from "../negocio/recorte";

const menosMovimiento = matchMedia("(prefers-reduced-motion: reduce)");
export const sinMovimiento = (): boolean => menosMovimiento.matches;

/**
 * En iPhone/iPad, :active (el botón que responde al dedo) solo funciona
 * si hay quien escuche los toques.
 */
export function escucharToques(): void {
  document.addEventListener("touchstart", () => {}, { passive: true });
}

/** Tarjetas nuevas entran una tras otra (máximo ~0.3 s de espera). */
export function animarEntrada(nodos: HTMLElement[]): void {
  if (sinMovimiento()) return;
  nodos.forEach((n, i) => {
    n.style.setProperty("--i", String(Math.min(i, 9)));
    n.classList.add("entra");
    n.addEventListener("animationend", () => n.classList.remove("entra"), { once: true });
  });
}

/** Las piezas aparecen al llegar a ellas al bajar por la página. */
export function revelarAlBajar(selector: string): void {
  if (sinMovimiento() || !("IntersectionObserver" in window)) return;
  const piezas = [...document.querySelectorAll<HTMLElement>(selector)];
  if (!piezas.length) return;
  const vigia = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("revelado");
        vigia.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  piezas.forEach((p, i) => {
    p.classList.add("revelar");
    p.style.setProperty("--orden", String(i % 4));
    vigia.observe(p);
  });
}

type ConTransicion = Document & {
  startViewTransition?: (cambio: () => void | Promise<void>) => { finished: Promise<void> };
};

const NOMBRE = "foto-perfume";
const conTransiciones = () => typeof (document as ConTransicion).startViewTransition === "function";

// ------------------------------------------------------------ frasco recortado
// Mientras la foto viaja entre la tarjeta y el detalle, y en la portada, se
// ve solo el perfume, sin el cuadro blanco. Cada foto del catálogo tiene su
// silueta ya revisada (assets/img/siluetas): así no se borran las tapas ni
// las cajas blancas, que por color no se distinguen del fondo. Una foto nueva
// sin silueta se recorta por color, y solo si no se lleva parte del perfume.

const LADO_RECORTE = 1000;
const recortes = new Map<string, Promise<string | null>>();

/** La silueta de esa foto, o null si no tiene (o si es de una foto con otras proporciones). */
async function siluetaDe(src: string, ancho: number, alto: number): Promise<HTMLImageElement | null> {
  try {
    const silueta = new Image();
    silueta.src = rutaDeSilueta(src);
    await silueta.decode();
    return Math.abs(silueta.naturalWidth / silueta.naturalHeight - ancho / alto) < 0.01 ? silueta : null;
  } catch {
    return null;
  }
}

/**
 * El perfume sin su cuadro blanco (una dirección blob: de PNG con fondo
 * transparente), o null si la foto no se puede leer (otro dominio) o si
 * recortarla por color le borraría una parte. También lo usa la portada
 * para poner el frasco sólido sobre su círculo.
 */
export function recortar(img: HTMLImageElement): Promise<string | null> {
  const src = img.currentSrc || img.src;
  const guardado = recortes.get(src);
  if (guardado) return guardado;
  const trabajo = (async () => {
    try {
      if (!img.complete || !img.naturalWidth) return null;
      const escala = Math.min(1, LADO_RECORTE / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * escala));
      const hh = Math.max(1, Math.round(img.naturalHeight * escala));
      const lienzo = document.createElement("canvas");
      lienzo.width = w;
      lienzo.height = hh;
      const ctx = lienzo.getContext("2d");
      if (!ctx) return null;
      // se dibuja antes de esperar la silueta: la portada puede cambiarle la foto a img
      ctx.drawImage(img, 0, 0, w, hh);
      const silueta = await siluetaDe(src, w, hh);
      if (silueta) {
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(silueta, 0, 0, w, hh);
      } else {
        const datos = ctx.getImageData(0, 0, w, hh); // falla si la foto es de otro dominio sin permiso
        if (!quitarBlancoDeLasOrillas(datos.data, w, hh)) return null;
        ctx.putImageData(datos, 0, 0);
      }
      const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/png"));
      return blob ? URL.createObjectURL(blob) : null;
    } catch {
      return null;
    }
  })();
  recortes.set(src, trabajo);
  return trabajo;
}

/** Pone el frasco recortado justo encima de la foto (en su mismo cuadro). */
function calcar(img: HTMLImageElement, src: string): HTMLImageElement {
  const copia = document.createElement("img");
  copia.className = "foto-vuelo";
  copia.alt = "";
  copia.src = src;
  copia.style.left = `${img.offsetLeft}px`;
  copia.style.top = `${img.offsetTop}px`;
  copia.style.width = `${img.offsetWidth}px`;
  copia.style.height = `${img.offsetHeight}px`;
  // si la foto está apoyada en la orilla de su ficha, la copia también
  copia.style.translate = getComputedStyle(img).translate;
  copia.style.setProperty("view-transition-name", NOMBRE);
  img.after(copia);
  img.style.visibility = "hidden";
  return copia;
}

const esperar = (img: HTMLImageElement, ms = 300) =>
  Promise.race([img.decode().catch(() => undefined), new Promise((r) => setTimeout(r, ms))]);

let volando = false;

/**
 * La foto viaja de `desde` a la foto que `cambio` deja en pantalla
 * (`buscarDestino`), como frasco recortado. Si algo no se puede, hace el
 * cambio sin animación de foto.
 */
async function vuelo(desde: HTMLImageElement, cambio: () => void, buscarDestino: () => HTMLImageElement | null): Promise<void> {
  const doc = document as ConTransicion;
  volando = true;
  const raiz = document.documentElement;
  const recorte = await recortar(desde);
  const src = recorte ?? desde.currentSrc ?? desde.src;
  raiz.classList.add("transicion-foto");
  const salida = calcar(desde, src);
  await esperar(salida, 150);
  let llegada: HTMLImageElement | null = null;
  let destino: HTMLImageElement | null = null;
  const limpiar = () => {
    volando = false;
    raiz.classList.remove("transicion-foto");
    salida.remove();
    llegada?.remove();
    desde.style.removeProperty("visibility");
    destino?.style.removeProperty("visibility");
  };
  try {
    const t = doc.startViewTransition!(async () => {
      salida.remove();
      desde.style.removeProperty("visibility");
      cambio();
      destino = buscarDestino();
      if (!destino) return;
      await esperar(destino);
      llegada = calcar(destino, src);
      await esperar(llegada, 150);
    });
    t.finished.then(limpiar, limpiar);
  } catch {
    limpiar();
    cambio();
  }
}

/**
 * Abre el detalle con la foto viajando desde la tarjeta (View Transitions).
 * Donde el navegador no lo sabe hacer, simplemente abre como siempre.
 */
export function abrirConFoto(origen: HTMLElement | null, abrir: () => void): void {
  if (!(origen instanceof HTMLImageElement) || sinMovimiento() || !conTransiciones() || volando) {
    abrir();
    return;
  }
  void vuelo(
    origen,
    () => {
      abrir();
      // la hoja ya no hace su propia entrada: la transición se encarga.
      // (se queda así hasta que se cierre; quitarlo al final la repetiría)
      document.querySelector(".hoja[open]")?.classList.add("sin-entrada");
    },
    () => document.querySelector<HTMLImageElement>(".hoja[open] .det-foto img:not(.foto-vuelo)"),
  );
}

/**
 * Al cerrar el detalle, la foto regresa volando a su tarjeta. Devuelve
 * false si no se puede (sin soporte, menos movimiento o la tarjeta no
 * está a la vista) para que se cierre de la forma normal.
 */
export function cerrarConFoto(destino: HTMLElement | null, cerrarYa: () => void): boolean {
  const origen = document.querySelector<HTMLImageElement>(".hoja[open] .det-foto img:not(.foto-vuelo)");
  if (!origen || !(destino instanceof HTMLImageElement) || sinMovimiento() || !conTransiciones() || volando) return false;
  const caja = destino.getBoundingClientRect();
  if (caja.bottom < 0 || caja.top > innerHeight || caja.width === 0) return false;
  void vuelo(origen, cerrarYa, () => destino);
  return true;
}
