/**
 * Movimiento del sitio público:
 * - una "onda" que nace donde tocas un botón,
 * - las tarjetas de perfume entran escalonadas al filtrar o "ver más",
 * - las secciones de abajo aparecen suavemente al llegar a ellas,
 * - al abrir un perfume, su foto "vuela" de la tarjeta al detalle.
 *
 * Todo usa solo transform y opacity (lo que el teléfono anima sin
 * esfuerzo) y se apaga si la persona pidió menos movimiento en su
 * sistema (prefers-reduced-motion).
 */

const menosMovimiento = matchMedia("(prefers-reduced-motion: reduce)");
export const sinMovimiento = (): boolean => menosMovimiento.matches;

/** Botones que dejan una onda al tocarlos. */
const CON_ONDA = [
  ".boton",
  ".cuenta-boton",
  ".panel-boton",
  ".panel-desplegar",
  ".circulo",
  ".barra-fija-boton",
  ".det-tamano",
  ".det-compartir",
  ".chip-activo",
  ".marcas-todas",
  ".solo-disponibles",
  ".panel-listo",
].join(",");

export function activarOndas(): void {
  // en iPhone/iPad, :active (el botón que se hunde) solo funciona si hay
  // quien escuche los toques
  document.addEventListener("touchstart", () => {}, { passive: true });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (sinMovimiento() || e.button !== 0) return;
      const boton = (e.target as Element | null)?.closest<HTMLElement>(CON_ONDA);
      if (!boton || (boton as HTMLButtonElement).disabled) return;
      const caja = boton.getBoundingClientRect();
      const d = Math.max(caja.width, caja.height) * 2.2;
      const onda = document.createElement("span");
      onda.className = "onda";
      onda.setAttribute("aria-hidden", "true");
      onda.style.width = onda.style.height = `${d}px`;
      onda.style.left = `${e.clientX - caja.left - d / 2}px`;
      onda.style.top = `${e.clientY - caja.top - d / 2}px`;
      boton.append(onda);
      const quitar = () => onda.remove();
      onda.addEventListener("animationend", quitar, { once: true });
      window.setTimeout(quitar, 900); // por si la animación no corre
    },
    { passive: true },
  );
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
// Mientras la foto viaja entre la tarjeta y el detalle se ve solo el
// frasco, sin el cuadro blanco. Se recorta en el momento: se "pinta" el
// blanco desde las orillas hacia dentro y se vuelve transparente (igual
// que el script de las historias). Al llegar, la foto normal con su
// fondo blanco ocupa su lugar sin que se note el cambio.

const LADO_RECORTE = 720;
const recortes = new Map<string, Promise<string | null>>();

function recortar(img: HTMLImageElement): Promise<string | null> {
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
      const ctx = lienzo.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, hh);
      const datos = ctx.getImageData(0, 0, w, hh); // falla si la foto es de otro dominio sin permiso
      quitarBlancoDeLasOrillas(datos.data, w, hh);
      ctx.putImageData(datos, 0, 0);
      const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/png"));
      return blob ? URL.createObjectURL(blob) : null;
    } catch {
      return null;
    }
  })();
  recortes.set(src, trabajo);
  return trabajo;
}

/** Relleno desde las orillas: el blanco conectado al borde se vuelve transparente. */
export function quitarBlancoDeLasOrillas(px: Uint8ClampedArray, w: number, h: number): void {
  const blanco = (i: number) => px[i * 4]! > 232 && px[i * 4 + 1]! > 232 && px[i * 4 + 2]! > 232;
  const visto = new Uint8Array(w * h);
  const cola = new Int32Array(w * h);
  let fin = 0;
  const meter = (i: number) => {
    if (!visto[i] && blanco(i)) {
      visto[i] = 1;
      cola[fin++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    meter(x);
    meter((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    meter(y * w);
    meter(y * w + w - 1);
  }
  for (let k = 0; k < fin; k++) {
    const i = cola[k]!;
    px[i * 4 + 3] = 0;
    const x = i % w;
    if (x > 0) meter(i - 1);
    if (x < w - 1) meter(i + 1);
    if (i >= w) meter(i - w);
    if (i < w * (h - 1)) meter(i + w);
  }
  // orilla suave: los pixeles claros que tocan lo transparente quedan a medias
  for (let i = 0; i < w * h; i++) {
    if (visto[i]) continue;
    const x = i % w;
    const vecino = (x > 0 && visto[i - 1]) || (x < w - 1 && visto[i + 1]) || (i >= w && visto[i - w]) || (i < w * (h - 1) && visto[i + w]);
    if (!vecino) continue;
    const claro = (px[i * 4]! + px[i * 4 + 1]! + px[i * 4 + 2]!) / 3;
    if (claro > 200) px[i * 4 + 3] = Math.round(255 * (1 - (claro - 200) / 55) * 0.9 + 25);
  }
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
