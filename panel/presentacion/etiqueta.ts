/**
 * Dibujo de la etiqueta del decant y la tarjeta de impresión.
 *
 * - Impresora de la tienda (térmica 2×1", 51 × 25 mm): "Imprimir" abre
 *   la ventana normal de imprimir con una página del tamaño exacto de la
 *   etiqueta. Sirve en la computadora donde está instalada la impresora.
 * - Con Bluetooth (Chrome o Bluefy): "Imprimir" manda la etiqueta
 *   directo a la Niimbot.
 * - En Safari (sin Bluetooth): "Guardar imagen" la comparte; eliges
 *   "Guardar imagen" en Fotos y la imprimes desde la app de Niimbot
 *   (insertar → imagen).
 *
 * Las preferencias (tamaño del rollo, densidad…) se guardan en este
 * dispositivo.
 */
import type { Bitmap } from "../negocio/etiquetas";
import {
  CAMPOS_POR_OMISION,
  claveMarca,
  cambiarNombreEtiqueta,
  nombreEnEtiqueta,
  TAMANOS_ETIQUETA,
  medidasEtiqueta,
  tamanoEtiqueta,
  type CamposEtiqueta,
  type NombresEtiqueta,
  type TamanoEtiqueta,
  type TextoEtiqueta,
} from "../negocio/etiquetas";
import { mensajeDe } from "../negocio/errores";
import { estado, recargarDecants, servicios } from "./estado";
import { avisar, conBotonOcupado, h } from "./ui";

// ------------------------------------------------------------ preferencias
export interface PreferenciasEtiqueta {
  tamano: string;
  densidad: number;
  voltear: boolean;
  /** imprimir solo en cuanto registras la venta (si la impresora está conectada) */
  alVender: boolean;
  /** qué lleva la etiqueta (nombre siempre) */
  campos: CamposEtiqueta;
  /** perfumeId → nombre que quieres en la etiqueta (si no, el del catálogo) */
  nombres: NombresEtiqueta;
}

const CLAVE = "cyc-etiqueta";
const POR_OMISION: PreferenciasEtiqueta = { tamano: "40x12", densidad: 3, voltear: false, alVender: true, campos: CAMPOS_POR_OMISION, nombres: {} };

export function preferencias(): PreferenciasEtiqueta {
  try {
    const guardadas = JSON.parse(localStorage.getItem(CLAVE) ?? "{}") as Partial<PreferenciasEtiqueta>;
    const nombres = guardadas.nombres && typeof guardadas.nombres === "object" ? guardadas.nombres : {};
    return { ...POR_OMISION, ...guardadas, campos: { ...CAMPOS_POR_OMISION, ...guardadas.campos }, nombres };
  } catch {
    return { ...POR_OMISION };
  }
}

export function guardarPreferencias(p: Partial<PreferenciasEtiqueta>) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ ...preferencias(), ...p }));
  } catch {
    /* modo privado: no se recuerdan */
  }
}

// ------------------------------------------------------------ nombre en la etiqueta
/**
 * Nombres propios de etiqueta. Con la migración 028 viven en la base
 * (los comparten el iPad y la compu de la tienda); los que guardaste
 * antes en este aparato siguen valiendo si la base no tiene uno.
 */
export function nombresDeEtiqueta(): NombresEtiqueta {
  return { ...preferencias().nombres, ...(estado.decants.nombresEtiqueta ?? {}) };
}

/** El nombre que va impreso para ese perfume. */
export const nombreDeEtiqueta = (perfumeId: number, nombreCatalogo: string) => nombreEnEtiqueta(perfumeId, nombreCatalogo, nombresDeEtiqueta());

/** Guarda el nombre propio (vacío o igual al del catálogo = el del catálogo). */
export async function guardarNombreDeEtiqueta(perfumeId: number, nombreCatalogo: string, nuevo: string): Promise<void> {
  const local = cambiarNombreEtiqueta(preferencias().nombres, perfumeId, nombreCatalogo, nuevo);
  if (!estado.decants.conColeccion) {
    guardarPreferencias({ nombres: local });
    return;
  }
  const limpio = cambiarNombreEtiqueta({}, perfumeId, nombreCatalogo, nuevo)[String(perfumeId)] ?? "";
  await servicios.decants.guardarNombreEtiqueta(perfumeId, limpio);
  // ya está en la base: se quita la copia de este aparato
  const sinLocal = { ...preferencias().nombres };
  delete sinLocal[String(perfumeId)];
  guardarPreferencias({ nombres: sinLocal });
  const nombres = { ...(estado.decants.nombresEtiqueta ?? {}) };
  if (limpio) nombres[String(perfumeId)] = limpio;
  else delete nombres[String(perfumeId)];
  estado.decants = { ...estado.decants, nombresEtiqueta: nombres };
}

/**
 * Una sola vez por aparato: los nombres que guardaste aquí antes de la
 * migración 028 se suben a la base para que los vea el otro aparato.
 */
export async function subirNombresDeEsteAparato(): Promise<void> {
  if (!estado.decants.conColeccion) return;
  const locales = Object.entries(preferencias().nombres);
  if (!locales.length) return;
  const enBase = estado.decants.nombresEtiqueta ?? {};
  const existe = new Set(estado.perfumes.map((p) => p.id));
  let subidos = 0;
  for (const [id, nombre] of locales) {
    if (enBase[id] || !existe.has(Number(id))) continue;
    try {
      await servicios.decants.guardarNombreEtiqueta(Number(id), nombre);
      subidos++;
    } catch {
      return; // sin red o sin permiso: se intenta la próxima vez
    }
  }
  guardarPreferencias({ nombres: {} });
  if (subidos) await recargarDecants().catch(() => {});
}

// ------------------------------------------------------------ logo
/** Monograma de Coco & Cuero ya en blanco y negro (para térmicas), servido junto al sitio. */
const RUTA_LOGO = "/assets/img/logo-etiqueta.png";
let logo: HTMLImageElement | null = null;
let cargaLogo: Promise<void> | null = null;

/** Carga el logo una vez. Si falla, la etiqueta sale sin logo. */
export function logoListo(): Promise<void> {
  if (!cargaLogo) {
    cargaLogo = new Promise((listo) => {
      const img = new Image();
      img.onload = () => {
        logo = img;
        listo();
      };
      img.onerror = () => listo();
      img.src = RUTA_LOGO;
    });
  }
  return cargaLogo;
}

// ------------------------------------------------------------ logos de marca
/**
 * Logos de marca (opcional): los subes una vez por marca y se guardan
 * en Supabase Storage (marcas/<marca>.png), así los ve el iPad y la
 * compu de la tienda. No se bajan de internet: los logos tienen dueño.
 */
let logosMarca: Record<string, string> | null = null;
let cargaLogosMarca: Promise<Record<string, string>> | null = null;
const imagenesMarca = new Map<string, Promise<HTMLImageElement | null>>();

/** Lista de logos subidos (una vez por sesión; `otraVez` la vuelve a pedir). */
export function cargarLogosDeMarca(otraVez = false): Promise<Record<string, string>> {
  if (!cargaLogosMarca || otraVez) {
    cargaLogosMarca = servicios.etiquetas.logosDeMarca().then(
      (r) => (logosMarca = r),
      () => (logosMarca = logosMarca ?? {}),
    );
  }
  return cargaLogosMarca;
}

/** URL del logo de esa marca, si ya lo subiste (y ya se cargó la lista). */
/**
 * Logos que ya usa la tienda en el filtro de marcas (los mismos archivos
 * del sitio, en una sola tinta con fondo transparente). Si una marca no
 * tiene archivo, la imagen no carga y la etiqueta lleva el nombre en letras.
 */
export const RUTA_LOGOS_SITIO = "/assets/img/marcas/";
export const logoDelSitio = (marca: string) => `${RUTA_LOGOS_SITIO}${claveMarca(marca)}.webp`;

/** URL del logo de esa marca: el que subiste (si hay) o el del filtro de la tienda. */
export const logoDeMarca = (marca: string | null | undefined): string | null =>
  !marca?.trim() ? null : logosMarca?.[claveMarca(marca)] ?? logoDelSitio(marca);

/** ¿Lo subiste tú (y no es el de la tienda)? */
export const logoSubido = (marca: string) => !!logosMarca?.[claveMarca(marca)];

/**
 * Los logos del sitio vienen en color crema sobre transparente (se pintan
 * con CSS en la tienda): aquí se pasan a negro sólido para la térmica.
 */
function enNegro(img: HTMLImageElement): HTMLCanvasElement {
  const c = h("canvas", { width: img.naturalWidth, height: img.naturalHeight });
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Carga el logo (ya en negro) para dibujarlo; null si esa marca no tiene. */
export async function logoListoParaDibujar(url: string): Promise<HTMLCanvasElement | HTMLImageElement | null> {
  const img = await imagenDeMarca(url);
  if (!img) return null;
  return url.startsWith(RUTA_LOGOS_SITIO) ? enNegro(img) : img;
}

function imagenDeMarca(url: string): Promise<HTMLImageElement | null> {
  if (!imagenesMarca.has(url)) {
    imagenesMarca.set(
      url,
      new Promise((listo) => {
        const img = new Image();
        // sin esto el lienzo queda "manchado" y no se puede imprimir
        img.crossOrigin = "anonymous";
        img.onload = () => listo(img);
        img.onerror = () => listo(null);
        img.src = url;
      }),
    );
  }
  return imagenesMarca.get(url)!;
}
const imagenLista = new Map<string, HTMLCanvasElement | HTMLImageElement>();

/** Deja listas las imágenes (logo de la tienda y de las marcas) antes de dibujar. */
export async function imagenesListas(textos: TextoEtiqueta[]): Promise<void> {
  const esperas: Promise<unknown>[] = [];
  if (textos.some((x) => x.logo)) esperas.push(logoListo());
  for (const url of new Set(textos.map((x) => x.logoMarca).filter((u): u is string => !!u))) {
    if (imagenLista.has(url)) continue;
    esperas.push(logoListoParaDibujar(url).then((img) => { if (img) imagenLista.set(url, img); }));
  }
  await Promise.all(esperas);
}

/**
 * Prepara el logo que subes: lo recorta al dibujo (quita el blanco o lo
 * transparente de alrededor), lo achica y lo pasa a blanco y negro, que
 * es lo que imprime la térmica. Regresa un PNG.
 */
export async function prepararLogoDeMarca(archivo: Blob): Promise<{ png: Blob; vista: string }> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error("No se pudo abrir la imagen. Usa PNG o JPG."));
      i.src = url;
    });
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    const base = h("canvas", { width: w0, height: h0 });
    const b = base.getContext("2d", { willReadFrequently: true })!;
    b.fillStyle = "#fff";
    b.fillRect(0, 0, w0, h0);
    b.drawImage(img, 0, 0);
    const d = b.getImageData(0, 0, w0, h0).data;
    const oscuro = (i: number) => 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]! < 170;
    let x1 = w0, y1 = h0, x2 = -1, y2 = -1;
    for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) if (oscuro((y * w0 + x) * 4)) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
    if (x2 < 0) throw new Error("La imagen está en blanco. Usa el logo en negro sobre fondo blanco o transparente.");
    const rw = x2 - x1 + 1;
    const rh = y2 - y1 + 1;
    // 480 × 160 puntos sobra para 51 × 25 mm (8 puntos por mm)
    const k = Math.min(1, 480 / rw, 160 / rh);
    const w = Math.max(1, Math.round(rw * k));
    const hh = Math.max(1, Math.round(rh * k));
    const c = h("canvas", { width: w, height: hh });
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, hh);
    ctx.drawImage(base, x1, y1, rw, rh, 0, 0, w, hh);
    const px = ctx.getImageData(0, 0, w, hh);
    for (let i = 0; i < px.data.length; i += 4) {
      const v = 0.299 * px.data[i]! + 0.587 * px.data[i + 1]! + 0.114 * px.data[i + 2]! < 170 ? 0 : 255;
      px.data[i] = px.data[i + 1] = px.data[i + 2] = v;
      px.data[i + 3] = 255;
    }
    ctx.putImageData(px, 0, 0);
    const png = await new Promise<Blob>((ok, mal) => c.toBlob((x) => (x ? ok(x) : mal(new Error("No se pudo preparar el logo."))), "image/png"));
    return { png, vista: c.toDataURL("image/png") };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Sube el logo de la marca y actualiza la lista. */
export async function guardarLogoDeMarca(marca: string, png: Blob): Promise<void> {
  const url = await servicios.etiquetas.subirLogoDeMarca(marca, png);
  logosMarca = { ...(logosMarca ?? {}), [claveMarca(marca)]: url };
}

export async function quitarLogoDeMarca(marca: string): Promise<void> {
  await servicios.etiquetas.quitarLogoDeMarca(marca);
  const r = { ...(logosMarca ?? {}) };
  delete r[claveMarca(marca)];
  logosMarca = r;
}

// ------------------------------------------------------------ dibujo
const FUENTE = "-apple-system, system-ui, 'Helvetica Neue', Helvetica, Arial, sans-serif";

/**
 * Tamaño fijo del nombre, en puntos: el que deja caber dos renglones en el
 * espacio libre (sin pasar de ~24 % del alto de la etiqueta).
 */
export function tamanoNombre(alto: number, espacioNombre: number): number {
  return Math.max(10, Math.min(Math.round(alto * 0.24), Math.floor(espacioNombre / 2.1)));
}

/** Dibuja la etiqueta acostada. `escala` 1 = puntos reales de la impresora. */
export function dibujarEtiqueta(texto: TextoEtiqueta, t: TamanoEtiqueta, escala = 1): HTMLCanvasElement {
  const { ancho, alto } = medidasEtiqueta(t);
  const c = h("canvas", { width: ancho * escala, height: alto * escala });
  const ctx = c.getContext("2d")!;
  ctx.scale(escala, escala);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, ancho, alto);
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // las térmicas 2×1 se comen 1-2 mm de la orilla: ahí se deja más aire
  const margen = t.tienda ? 18 : 6;
  // logo a la izquierda: un cuadro del alto de la etiqueta; el texto se centra en lo que sobra
  const conLogo = texto.logo === true && logo !== null;
  const ladoLogo = conLogo ? Math.round(Math.min(alto - margen * 2, ancho * 0.34)) : 0;
  const izq = conLogo ? margen + ladoLogo + Math.round(margen / 2) : margen;
  const util = ancho - izq - margen;
  const cx = izq + util / 2;
  if (conLogo) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(logo!, margen, (alto - ladoLogo) / 2, ladoLogo, ladoLogo);
  }
  // los renglones chicos se achican hasta caber a lo ancho (sin aplastar las letras)
  const cabe = (fuente: string, txt: string | undefined) => {
    if (!txt) return true;
    ctx.font = fuente;
    return ctx.measureText(txt).width <= util;
  };
  let detalle = texto.detalle ? Math.max(12, Math.round(alto * 0.16)) : 0;
  while (detalle > 10 && !cabe(`500 ${detalle}px ${FUENTE}`, texto.detalle)) detalle--;
  // en la de precios la marca va más chica: el nombre y los precios mandan
  let chico = Math.max(10, Math.round(alto * (texto.precios?.length ? 0.12 : 0.15)));
  while (chico > 9 && !(cabe(`600 ${chico}px ${FUENTE}`, texto.arriba) && cabe(`italic 500 ${chico}px ${FUENTE}`, texto.abajo))) chico--;
  // logo de la marca arriba: una franja de ~28 % del alto, centrado en el espacio del texto
  const imgMarca = texto.logoMarca ? imagenLista.get(texto.logoMarca) ?? null : null;
  const franjaMarca = imgMarca ? Math.round(alto * (texto.precios?.length ? 0.2 : t.tienda ? 0.27 : 0.26)) : 0;
  const arriba = imgMarca ? franjaMarca + 3 : texto.arriba ? chico + 2 : 0;
  const abajo = texto.abajo ? chico + 2 : 0;
  // etiqueta de precios: una fila de columnas (tamaño arriba, precio grande abajo)
  const precios = texto.precios?.length ? texto.precios : null;
  const filaPrecios = precios ? Math.round(alto * 0.34) : 0;
  const espacioNombre = alto - detalle - arriba - abajo - filaPrecios - margen * 2 - (detalle ? 2 : 0) - (precios ? 3 : 0);

  if (imgMarca) {
    const k = Math.min(franjaMarca / imgMarca.height, util / imgMarca.width);
    const w = imgMarca.width * k;
    const hh = imgMarca.height * k;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(imgMarca, cx - w / 2, margen + (franjaMarca - hh) / 2, w, hh);
  } else if (texto.arriba) {
    ctx.font = `600 ${chico}px ${FUENTE}`;
    ctx.fillText(texto.arriba, cx, margen + chico * 0.85, util);
  }

  // nombre: SIEMPRE del mismo tamaño en todas las etiquetas (lo pidió Jorge:
  // unos salían enormes y otros chiquitos). El tamaño fijo es el que deja
  // caber dos renglones; si el nombre no cabe en uno, se parte en dos. Solo
  // un nombre larguísimo que no cabe ni en dos renglones se achica.
  const ajusta = (s: number, txt: string) => {
    ctx.font = `700 ${s}px ${FUENTE}`;
    return ctx.measureText(txt).width <= util;
  };
  let tam = tamanoNombre(alto, espacioNombre);
  let lineas = [texto.nombre];
  if (!ajusta(tam, texto.nombre)) {
    const palabras = texto.nombre.split(" ");
    let mejor = 1;
    let menor = Infinity;
    for (let i = 1; i < palabras.length; i++) {
      ctx.font = `700 20px ${FUENTE}`;
      const a = ctx.measureText(palabras.slice(0, i).join(" ")).width;
      const b = ctx.measureText(palabras.slice(i).join(" ")).width;
      if (Math.max(a, b) < menor) {
        menor = Math.max(a, b);
        mejor = i;
      }
    }
    lineas = palabras.length > 1 ? [palabras.slice(0, mejor).join(" "), palabras.slice(mejor).join(" ")] : [texto.nombre];
    while (tam > 8 && !lineas.every((l) => ajusta(tam, l))) tam--;
  }
  ctx.font = `700 ${tam}px ${FUENTE}`;
  const altoBloque = tam * lineas.length * 1.05;
  let y = margen + arriba + (espacioNombre - altoBloque) / 2 + tam * 0.85;
  for (const l of lineas) {
    ctx.fillText(l, cx, y, util);
    y += tam * 1.05;
  }

  if (precios) {
    const n = precios.length;
    const col = util / n;
    const base = alto - margen - abajo;
    const tope = base - filaPrecios;
    let tit = Math.max(9, Math.round(filaPrecios * 0.3));
    let pre = Math.max(11, Math.round(filaPrecios * 0.5));
    // todas las columnas con el mismo tamaño de letra: se achica hasta que quepan todas
    const cabeCol = (f: string, txt: string) => {
      ctx.font = f;
      return ctx.measureText(txt).width <= col - 14;
    };
    while (tit > 8 && !precios.every((p) => cabeCol(`500 ${tit}px ${FUENTE}`, p.titulo))) tit--;
    while (pre > 9 && !precios.every((p) => cabeCol(`800 ${pre}px ${FUENTE}`, p.precio))) pre--;
    ctx.fillRect(izq, tope, util, Math.max(1, Math.round(alto / 120)));
    precios.forEach((p, i) => {
      const x = izq + col * i + col / 2;
      if (i > 0) ctx.fillRect(Math.round(izq + col * i), tope + 3, Math.max(1, Math.round(alto / 120)), filaPrecios - 3);
      ctx.font = `500 ${tit}px ${FUENTE}`;
      ctx.fillText(p.titulo, x, tope + 3 + tit * 0.95, col - 4);
      ctx.font = `800 ${pre}px ${FUENTE}`;
      ctx.fillText(p.precio, x, base - 1, col - 4);
    });
  }
  if (texto.detalle) {
    ctx.font = `500 ${detalle}px ${FUENTE}`;
    ctx.fillText(texto.detalle, cx, alto - margen - abajo, util);
  }
  if (texto.abajo) {
    ctx.font = `italic 500 ${chico}px ${FUENTE}`;
    ctx.fillText(texto.abajo, cx, alto - margen, util);
  }
  return c;
}

/** Pasa el dibujo a puntos blanco y negro para la impresora. */
export function aBitmap(c: HTMLCanvasElement): Bitmap {
  const datos = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  const pixeles = new Uint8Array(c.width * c.height);
  for (let i = 0; i < pixeles.length; i++) {
    const lum = 0.299 * datos[i * 4]! + 0.587 * datos[i * 4 + 1]! + 0.114 * datos[i * 4 + 2]!;
    pixeles[i] = lum < 140 ? 1 : 0;
  }
  return { ancho: c.width, alto: c.height, pixeles };
}

/** Comparte la imagen (iPad: "Guardar imagen" → Fotos) o la descarga. */
export async function compartirEtiqueta(texto: TextoEtiqueta, t: TamanoEtiqueta): Promise<void> {
  await imagenesListas([texto]);
  const c = dibujarEtiqueta(texto, t, 4);
  const blob = await new Promise<Blob>((r, x) => c.toBlob((b) => (b ? r(b) : x(new Error("No se pudo crear la imagen."))), "image/png"));
  const nombre = `etiqueta-${texto.nombre.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "decant"}.png`;
  const archivo = new File([blob], nombre, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [archivo] })) {
    try {
      await nav.share({ files: [archivo], title: texto.nombre });
      return;
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
    }
  }
  const a = h("a", { href: URL.createObjectURL(blob), download: nombre });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

/**
 * Impresora de la tienda: una página por etiqueta, del tamaño exacto,
 * sin márgenes, y se abre la ventana de imprimir del navegador.
 */
export function imprimirEnTienda(texto: TextoEtiqueta, t: TamanoEtiqueta, copias = 1): Promise<void> {
  return imprimirLote(Array.from({ length: Math.max(1, Math.min(10, copias)) }, () => texto), t);
}

/** Varias etiquetas (distintas o repetidas) en una sola impresión: una página cada una. */
export async function imprimirLote(textos: TextoEtiqueta[], t: TamanoEtiqueta): Promise<void> {
  if (textos.length === 0) return;
  await imagenesListas(textos);
  // la misma etiqueta repetida se dibuja una vez
  const urls = new Map<string, string>();
  const urlDe = (x: TextoEtiqueta) => {
    const clave = JSON.stringify(x);
    if (!urls.has(clave)) urls.set(clave, dibujarEtiqueta(x, t, 3).toDataURL("image/png"));
    return urls.get(clave)!;
  };
  // Ojo con la CSP del panel (style-src sin 'unsafe-inline'): un <style> o un
  // style="…" se ignoran en silencio. Todo el estilo va por CSSOM, que sí se permite.
  const marco = h("iframe", { title: "Etiquetas", "aria-hidden": "true", tabindex: -1 });
  Object.assign(marco.style, { position: "fixed", right: "0", bottom: "0", width: "1px", height: "1px", border: "0", opacity: "0", pointerEvents: "none" });
  document.body.append(marco);
  const ventana = marco.contentWindow as (Window & typeof globalThis) | null;
  const doc = marco.contentDocument!;
  const reglas = [
    `@page { size: ${t.largoMm}mm ${t.altoMm}mm; margin: 0; }`,
    "html, body { margin: 0; padding: 0; background: #fff; }",
    `img { display: block; width: ${t.largoMm}mm; height: ${t.altoMm}mm; break-after: page; page-break-after: always; }`,
    "img:last-child { break-after: auto; page-break-after: auto; }",
  ];
  try {
    const hoja = new ventana!.CSSStyleSheet();
    reglas.forEach((r) => hoja.insertRule(r, hoja.cssRules.length));
    doc.adoptedStyleSheets = [hoja];
  } catch {
    /* navegador viejo: abajo se pone al menos el tamaño de la imagen */
  }
  doc.title = textos.length === 1 ? `Etiqueta ${textos[0]!.nombre}` : `${textos.length} etiquetas`;
  const imagenes = textos.map((x) => {
    const img = doc.createElement("img");
    img.src = urlDe(x);
    img.alt = "";
    Object.assign(img.style, { display: "block", width: `${t.largoMm}mm`, height: `${t.altoMm}mm` });
    doc.body.append(img);
    return img;
  });
  Object.assign(doc.body.style, { margin: "0" });
  await Promise.all(imagenes.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(null); })))).then(() => {
    ventana!.focus();
    ventana!.print();
    // el marco se quita después: algunos navegadores imprimen en segundo plano
    setTimeout(() => marco.remove(), 60_000);
  });
}

/**
 * Varias etiquetas de una vez con lo que tengas: la impresora de la
 * tienda (una sola ventana de imprimir) o la Niimbot por Bluetooth.
 */
export async function imprimirVarias(textos: TextoEtiqueta[]): Promise<void> {
  if (!textos.length) return;
  const t = tamanoEtiqueta(preferencias().tamano);
  try {
    if (t.tienda) return await imprimirLote(textos, t);
    if (!servicios.etiquetas.disponible()) {
      avisar('Para imprimir aquí elige "51 × 25 mm · impresora de la tienda" en Etiquetas → Ajustes de impresora.', "error");
      return;
    }
    if (!servicios.etiquetas.conectada()) await servicios.etiquetas.conectar();
    for (const x of textos) await imprimirEtiqueta(x);
    avisar(textos.length === 1 ? "Etiqueta enviada." : `${textos.length} etiquetas enviadas.`, "exito");
  } catch (e) {
    if ((e as { name?: string }).name !== "NotFoundError") avisar(`No se imprimió: ${mensajeDe(e)}`, "error");
  }
}

/** Imprime por Bluetooth con las preferencias guardadas. */
export async function imprimirEtiqueta(texto: TextoEtiqueta, copias = 1): Promise<void> {
  const p = preferencias();
  await imagenesListas([texto]);
  const bitmap = aBitmap(dibujarEtiqueta(texto, tamanoEtiqueta(p.tamano)));
  await servicios.etiquetas.imprimir(bitmap, { densidad: p.densidad, voltear: p.voltear, copias });
}

// ------------------------------------------------------------ tarjeta
/** Vista previa + botones "Imprimir" y "Guardar imagen". */
export function tarjetaEtiqueta(texto: TextoEtiqueta): HTMLElement {
  const t = tamanoEtiqueta(preferencias().tamano);
  const previa = h("div", { clase: `etiqueta-previa${t.tienda ? " etiqueta-previa-tienda" : ""}` });
  previa.replaceChildren(dibujarEtiqueta(texto, t, 3));
  if (texto.logo || texto.logoMarca) void imagenesListas([texto]).then(() => previa.replaceChildren(dibujarEtiqueta(texto, t, 3)));
  const copias = h("input", { type: "number", min: 1, max: 10, value: 1, inputmode: "numeric", clase: "etiqueta-copias", "aria-label": "Copias" });
  const nCopias = () => Math.max(1, Math.min(10, Number(copias.value) || 1));
  const imprimir = h("button", { type: "button", clase: "boton boton-primario" }, "Imprimir etiqueta");
  imprimir.addEventListener("click", () =>
    void conBotonOcupado(imprimir, t.tienda ? "Abriendo…" : "Imprimiendo…", async () => {
      try {
        if (t.tienda) {
          await imprimirEnTienda(texto, t, nCopias());
          return;
        }
        if (!servicios.etiquetas.conectada()) await servicios.etiquetas.conectar();
        await imprimirEtiqueta(texto, nCopias());
        avisar("Etiqueta enviada a la impresora.", "exito");
      } catch (e) {
        if ((e as { name?: string }).name !== "NotFoundError") avisar(mensajeDe(e), "error");
      }
    }),
  );
  const guardar = h(
    "button",
    { type: "button", clase: "boton boton-fantasma", al: { click: () => void compartirEtiqueta(texto, t).catch((e) => avisar(mensajeDe(e), "error")) } },
    "Guardar imagen",
  );
  const directo = t.tienda || servicios.etiquetas.disponible();
  return h(
    "div",
    { clase: "etiqueta-tarjeta" },
    previa,
    h("div", { clase: "etiqueta-acciones" }, directo ? h("label", { clase: "etiqueta-copias-campo" }, "Copias", copias) : null, directo ? imprimir : null, guardar),
    t.tienda
      ? h("p", { clase: "campo-ayuda" }, AYUDA_TIENDA)
      : directo
        ? null
        : h(
            "p",
            { clase: "campo-ayuda" },
            "Este navegador no puede usar Bluetooth (Safari no lo tiene). Guarda la imagen y en la app de Niimbot elige Insertar → Imagen. Para imprimir directo, abre el panel en Bluefy.",
          ),
  );
}

const AYUDA_TIENDA =
  "Se abre la ventana de imprimir: elige la impresora de etiquetas, papel 2×1 (51 × 25 mm), márgenes: ninguno y escala 100 %. La primera vez revisa que el tamaño esté bien; después se recuerda.";

/** Ajustes de la impresora: conectar, tamaño del rollo, densidad, etiqueta de prueba. */
export function ajustesImpresora(): HTMLElement {
  const p = preferencias();
  const estadoTxt = h("p", { clase: "impresora-estado" });
  const conectar = h("button", { type: "button", clase: "boton boton-primario boton-chico" });
  const pintarEstado = () => {
    const nombre = servicios.etiquetas.conectada();
    estadoTxt.textContent = !servicios.etiquetas.disponible()
      ? "Sin Bluetooth en este navegador: usa \"Guardar imagen\" y la app de Niimbot, o abre el panel en Bluefy."
      : nombre
        ? `Conectada: ${nombre}`
        : "Sin conectar. Prende la impresora y toca Conectar.";
    conectar.textContent = nombre ? "Desconectar" : "Conectar";
    conectar.hidden = !servicios.etiquetas.disponible();
  };
  conectar.addEventListener("click", () =>
    void conBotonOcupado(conectar, "Buscando…", async () => {
      try {
        if (servicios.etiquetas.conectada()) servicios.etiquetas.desconectar();
        else await servicios.etiquetas.conectar();
      } catch (e) {
        if ((e as { name?: string }).name !== "NotFoundError") avisar(mensajeDe(e), "error");
      }
      pintarEstado();
    }),
  );
  pintarEstado();

  const tamano = h(
    "select",
    { al: { change: () => { guardarPreferencias({ tamano: tamano.value }); pintarTipo(); pintarPrueba(); } } },
    TAMANOS_ETIQUETA.map((t) => h("option", { value: t.clave }, t.nombre)),
  );
  tamano.value = p.tamano;
  const densidad = h("input", { type: "range", min: 1, max: 5, step: 1, value: p.densidad, al: { change: () => guardarPreferencias({ densidad: Number(densidad.value) }) } });
  const voltear = h("input", { type: "checkbox", checked: p.voltear, al: { change: () => guardarPreferencias({ voltear: voltear.checked }) } });
  const alVender = h("input", { type: "checkbox", checked: p.alVender, al: { change: () => guardarPreferencias({ alVender: alVender.checked }) } });

  const campoDensidad = h("div", { clase: "campo" }, h("label", null, "Oscuridad"), densidad);
  const casillaVoltear = h("label", { clase: "casilla" }, voltear, " Sale de cabeza: voltear la etiqueta");
  const casillaAlVender = h("label", { clase: "casilla" }, alVender, " Imprimir sola al registrar la venta (si está conectada)");
  const cabecera = h("div", { clase: "impresora-cabecera" }, estadoTxt, conectar);
  /** con la impresora de la tienda no aplica nada de Bluetooth */
  const pintarTipo = () => {
    const tienda = tamanoEtiqueta(tamano.value).tienda === true;
    for (const el of [campoDensidad, casillaVoltear, casillaAlVender, cabecera]) el.hidden = tienda;
  };
  pintarTipo();

  const prueba = h("div");
  const pintarPrueba = () => prueba.replaceChildren(tarjetaEtiqueta({ nombre: "Khamrah", detalle: "5 ml · 01/12/2026" }));
  pintarPrueba();

  return h(
    "div",
    { clase: "impresora" },
    cabecera,
    h("div", { clase: "campos-2" }, h("div", { clase: "campo" }, h("label", null, "Impresora y tamaño de etiqueta"), tamano), campoDensidad),
    casillaVoltear,
    casillaAlVender,
    h("p", { clase: "venta-etiqueta" }, "Etiqueta de prueba"),
    prueba,
  );
}
