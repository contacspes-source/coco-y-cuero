// Todos los perfumes descansan en la misma línea de piso de su ficha.
//
// Las fotos de proveedor vienen centradas en un cuadro blanco, y muchas
// cortadas en línea recta por abajo (les falta la base). Centradas, ese
// corte queda flotando a media ficha y el perfume se ve "recortado".
// Al cargar la foto se mide dónde se apoya el producto, se baja hasta
// la línea de piso y se le pone una sombra de contacto: el corte se lee
// como la base del producto. Si la foto no se puede medir (otro
// dominio, foto a sangre) se queda centrada, como antes.

import { apoyoDelProducto, colocarEnCuadro, type ApoyoDeFoto } from "../negocio/foto";

const LADO = 240;
const medidas = new Map<string, ApoyoDeFoto | null>();
let lienzo: HTMLCanvasElement | null = null;

function medir(img: HTMLImageElement): ApoyoDeFoto | null {
  const src = img.currentSrc || img.src;
  const guardada = medidas.get(src);
  if (guardada !== undefined) return guardada;
  let apoyo: ApoyoDeFoto | null = null;
  try {
    const escala = Math.min(1, LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * escala));
    const hh = Math.max(1, Math.round(img.naturalHeight * escala));
    lienzo ??= document.createElement("canvas");
    lienzo.width = w;
    lienzo.height = hh;
    const ctx = lienzo.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, hh);
      // falla si la foto es de otro dominio sin permiso: se queda centrada
      apoyo = apoyoDelProducto(ctx.getImageData(0, 0, w, hh).data, w, hh);
    }
  } catch {
    apoyo = null;
  }
  medidas.set(src, apoyo);
  return apoyo;
}

const apoyos = new WeakMap<HTMLImageElement, ApoyoDeFoto>();

/** Coloca la foto y su sombra según el tamaño que tiene ahora en pantalla. */
function colocar(img: HTMLImageElement): void {
  const apoyo = apoyos.get(img);
  const ficha = img.parentElement;
  // todavía sin tamaño (ficha oculta o sin montar): el vigía avisa cuando lo tenga
  if (!apoyo || !ficha || !img.clientWidth || !img.clientHeight) return;
  const lugar = colocarEnCuadro(apoyo, img.naturalWidth, img.naturalHeight, img.clientWidth, img.clientHeight);
  if (!lugar) return;
  img.style.setProperty("--baja", `${(lugar.baja * 100).toFixed(2)}%`);
  img.classList.add("al-piso");
  ficha.style.setProperty("--sombra-desde", lugar.sombraDesde.toFixed(4));
  ficha.style.setProperty("--sombra-ancho", lugar.sombraAncho.toFixed(4));
  ficha.classList.add("con-piso");
}

// si el cuadro de la foto cambia de forma (girar el teléfono, abrir el detalle) se recoloca
const vigia = new ResizeObserver((cambios) => {
  for (const c of cambios) colocar(c.target as HTMLImageElement);
});

function posar(img: HTMLImageElement): void {
  if (!img.naturalWidth || !img.naturalHeight) return;
  const apoyo = medir(img);
  if (!apoyo) return;
  apoyos.set(img, apoyo);
  colocar(img);
  vigia.observe(img);
}

/** Deja la foto apoyada en el piso de su ficha en cuanto carga. Devuelve la misma foto. */
export function conPiso(img: HTMLImageElement): HTMLImageElement {
  // ya cargada (venía en caché): se espera a que quede montada en su ficha
  if (img.complete && img.naturalWidth) queueMicrotask(() => posar(img));
  else img.addEventListener("load", () => posar(img), { once: true });
  return img;
}
