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
  TAMANOS_ETIQUETA,
  medidasEtiqueta,
  tamanoEtiqueta,
  type CamposEtiqueta,
  type TamanoEtiqueta,
  type TextoEtiqueta,
} from "../negocio/etiquetas";
import { mensajeDe } from "../negocio/errores";
import { servicios } from "./estado";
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
}

const CLAVE = "cyc-etiqueta";
const POR_OMISION: PreferenciasEtiqueta = { tamano: "40x12", densidad: 3, voltear: false, alVender: true, campos: CAMPOS_POR_OMISION };

export function preferencias(): PreferenciasEtiqueta {
  try {
    const guardadas = JSON.parse(localStorage.getItem(CLAVE) ?? "{}") as Partial<PreferenciasEtiqueta>;
    return { ...POR_OMISION, ...guardadas, campos: { ...CAMPOS_POR_OMISION, ...guardadas.campos } };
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

// ------------------------------------------------------------ dibujo
const FUENTE = "-apple-system, system-ui, 'Helvetica Neue', Helvetica, Arial, sans-serif";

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
  const util = ancho - margen * 2;
  const detalle = texto.detalle ? Math.max(12, Math.round(alto * 0.22)) : 0;
  const chico = Math.max(10, Math.round(alto * 0.15));
  const arriba = texto.arriba ? chico + 2 : 0;
  const abajo = texto.abajo ? chico + 2 : 0;
  const espacioNombre = alto - detalle - arriba - abajo - margen * 2 - (detalle ? 2 : 0);

  if (texto.arriba) {
    ctx.font = `600 ${chico}px ${FUENTE}`;
    ctx.fillText(texto.arriba, ancho / 2, margen + chico * 0.85, util);
  }

  // nombre: una línea lo más grande posible; si no cabe, dos líneas
  let tam = Math.round(espacioNombre * 0.95);
  const ajusta = (s: number, txt: string) => {
    ctx.font = `700 ${s}px ${FUENTE}`;
    return ctx.measureText(txt).width <= util;
  };
  let lineas = [texto.nombre];
  while (tam > 14 && !ajusta(tam, texto.nombre)) tam--;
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
    tam = Math.round(espacioNombre / (lineas.length * 1.05));
    while (tam > 8 && !lineas.every((l) => ajusta(tam, l))) tam--;
  }
  ctx.font = `700 ${tam}px ${FUENTE}`;
  const altoBloque = tam * lineas.length * 1.05;
  let y = margen + arriba + (espacioNombre - altoBloque) / 2 + tam * 0.85;
  for (const l of lineas) {
    ctx.fillText(l, ancho / 2, y, util);
    y += tam * 1.05;
  }

  if (texto.detalle) {
    ctx.font = `500 ${detalle}px ${FUENTE}`;
    ctx.fillText(texto.detalle, ancho / 2, alto - margen - abajo, util);
  }
  if (texto.abajo) {
    ctx.font = `italic 500 ${chico}px ${FUENTE}`;
    ctx.fillText(texto.abajo, ancho / 2, alto - margen, util);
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
export function imprimirLote(textos: TextoEtiqueta[], t: TamanoEtiqueta): Promise<void> {
  if (textos.length === 0) return Promise.resolve();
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
  return Promise.all(imagenes.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(null); })))).then(() => {
    ventana!.focus();
    ventana!.print();
    // el marco se quita después: algunos navegadores imprimen en segundo plano
    setTimeout(() => marco.remove(), 60_000);
  });
}

/** Imprime por Bluetooth con las preferencias guardadas. */
export async function imprimirEtiqueta(texto: TextoEtiqueta, copias = 1): Promise<void> {
  const p = preferencias();
  const bitmap = aBitmap(dibujarEtiqueta(texto, tamanoEtiqueta(p.tamano)));
  await servicios.etiquetas.imprimir(bitmap, { densidad: p.densidad, voltear: p.voltear, copias });
}

// ------------------------------------------------------------ tarjeta
/** Vista previa + botones "Imprimir" y "Guardar imagen". */
export function tarjetaEtiqueta(texto: TextoEtiqueta): HTMLElement {
  const t = tamanoEtiqueta(preferencias().tamano);
  const previa = h("div", { clase: `etiqueta-previa${t.tienda ? " etiqueta-previa-tienda" : ""}` });
  previa.replaceChildren(dibujarEtiqueta(texto, t, 3));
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
