/**
 * Imagen de la cotización para mandarle al cliente por WhatsApp:
 * perfumes con foto, precio y total. Sin costos, ganancias ni existencias.
 */
import { NOMBRE_TIENDA, type HojaCotizacion } from "../negocio/preventa";
import { WHATSAPP } from "../negocio/vitrina";
import { avisar, h } from "./ui";

const ANCHO = 1080;
const MARGEN = 64;
const COLORES = {
  fondo: "#f8f1e8",
  papel: "#fffdfa",
  linea: "#e8dccd",
  tinta: "#2e1f16",
  suave: "#6d5b4d",
  tenue: "#9a8676",
  cuero: "#7a4e32",
  verde: "#3f5732",
};
const DISPLAY = '"Cormorant Garamond", Georgia, serif';
const UTIL = '"Jost", system-ui, -apple-system, "Segoe UI", sans-serif';
const RUTA_LOGO = "/assets/img/logo-marca.png";

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-MX")}`;
const telefonoBonito = (w: string) => w.replace(/^52/, "").replace(/^(\d{2})(\d{4})(\d{4})$/, "$1 $2 $3");

function cargarImagen(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((listo) => {
    const img = new Image();
    // las fotos de Supabase Storage vienen de otro dominio: sin esto el lienzo no se puede exportar
    if (/^https?:/.test(src) && !src.startsWith(location.origin)) img.crossOrigin = "anonymous";
    img.onload = () => listo(img);
    img.onerror = () => listo(null);
    img.src = src.startsWith("http") || src.startsWith("/") ? src : `/${src}`;
  });
}

async function fuentesListas() {
  try {
    await Promise.all([
      document.fonts.load(`500 60px ${DISPLAY}`),
      document.fonts.load(`600 60px ${DISPLAY}`),
      document.fonts.load(`400 30px ${UTIL}`),
      document.fonts.load(`500 30px ${UTIL}`),
    ]);
  } catch {
    /* sin fuentes de Google sale con las del sistema */
  }
}

/** Parte el texto en renglones que quepan en `ancho` (máximo `max`, con «…»). */
function partir(ctx: CanvasRenderingContext2D, texto: string, ancho: number, max: number): string[] {
  const palabras = texto.split(" ");
  const renglones: string[] = [];
  let actual = "";
  for (const p of palabras) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (ctx.measureText(prueba).width <= ancho || !actual) actual = prueba;
    else {
      renglones.push(actual);
      actual = p;
    }
  }
  if (actual) renglones.push(actual);
  if (renglones.length > max) {
    const cortados = renglones.slice(0, max);
    let ultimo = cortados[max - 1]!;
    while (ctx.measureText(`${ultimo}…`).width > ancho && ultimo.length > 1) ultimo = ultimo.slice(0, -1);
    cortados[max - 1] = `${ultimo.trimEnd()}…`;
    return cortados;
  }
  return renglones;
}

function rectRedondo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, alto: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + alto, r);
  ctx.arcTo(x + w, y + alto, x, y + alto, r);
  ctx.arcTo(x, y + alto, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Dibuja la hoja. `fotos` va en el mismo orden que los renglones. */
export async function dibujarCotizacion(hoja: HojaCotizacion, fotos: (string | null)[]): Promise<HTMLCanvasElement> {
  await fuentesListas();
  const [logo, ...imgs] = await Promise.all([cargarImagen(RUTA_LOGO), ...fotos.map((f) => cargarImagen(f))]);

  const lienzo = document.createElement("canvas");
  const ctx = lienzo.getContext("2d")!;
  const interior = ANCHO - MARGEN * 2;
  const FOTO = 132;
  const xTexto = MARGEN + 32 + FOTO + 28;
  const anchoPrecio = 210;
  const anchoNombre = ANCHO - MARGEN - 32 - anchoPrecio - xTexto;

  // medir cada renglón antes de dibujar, para saber el alto
  ctx.font = `500 31px ${UTIL}`;
  const nombres = hoja.renglones.map((r) => partir(ctx, r.nombre, anchoNombre, 3));
  const altos = nombres.map((n) => Math.max(FOTO, n.length * 40 + 46) + 36);
  ctx.font = `400 26px ${UTIL}`;
  const condiciones = hoja.condiciones.flatMap((t) => partir(ctx, t, interior - 64, 3));

  const altoCabecera = 300;
  const altoLista = altos.reduce((a, b) => a + b, 0);
  const altoTotal = 150 + (hoja.ahorro > 0 ? 44 : 0) + (condiciones.length ? condiciones.length * 38 + 30 : 0);
  const altoPie = 120;
  const ALTO = MARGEN + altoCabecera + altoLista + altoTotal + 40 + altoPie;

  lienzo.width = ANCHO;
  lienzo.height = ALTO;
  ctx.fillStyle = COLORES.fondo;
  ctx.fillRect(0, 0, ANCHO, ALTO);

  // tarjeta
  ctx.fillStyle = COLORES.papel;
  ctx.shadowColor = "rgba(46,31,22,0.08)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  rectRedondo(ctx, MARGEN, MARGEN, interior, ALTO - MARGEN - altoPie - 20, 28);
  ctx.fill();
  ctx.shadowColor = "transparent";

  // cabecera
  let y = MARGEN + 56;
  if (logo) ctx.drawImage(logo, MARGEN + 40, y - 8, 96, 96);
  const xMarca = MARGEN + 40 + (logo ? 120 : 0);
  ctx.fillStyle = COLORES.tinta;
  ctx.textBaseline = "alphabetic";
  ctx.font = `500 56px ${DISPLAY}`;
  ctx.fillText(NOMBRE_TIENDA, xMarca, y + 50);
  ctx.font = `500 22px ${UTIL}`;
  ctx.fillStyle = COLORES.cuero;
  ctx.letterSpacing = "4px";
  ctx.fillText(hoja.titulo.toUpperCase(), xMarca + 2, y + 86);
  ctx.letterSpacing = "0px";

  y = MARGEN + 210;
  ctx.fillStyle = COLORES.suave;
  ctx.font = `400 28px ${UTIL}`;
  ctx.fillText("Para", MARGEN + 40, y);
  ctx.fillStyle = COLORES.tinta;
  ctx.font = `600 46px ${DISPLAY}`;
  const para = partir(ctx, hoja.para || "ti", interior - 160, 1)[0] ?? "";
  ctx.fillText(para, MARGEN + 40 + 70, y + 2);
  ctx.fillStyle = COLORES.tenue;
  ctx.font = `400 24px ${UTIL}`;
  ctx.textAlign = "right";
  ctx.fillText(`${hoja.piezas} ${hoja.piezas === 1 ? "pieza" : "piezas"}`, ANCHO - MARGEN - 40, y);
  ctx.textAlign = "left";

  y = MARGEN + altoCabecera - 30;
  ctx.fillStyle = COLORES.linea;
  ctx.fillRect(MARGEN + 32, y, interior - 64, 2);
  y += 30;

  // perfumes
  hoja.renglones.forEach((r, i) => {
    const alto = altos[i]!;
    const xFoto = MARGEN + 32;
    // foto en cuadro blanco
    ctx.fillStyle = "#ffffff";
    rectRedondo(ctx, xFoto, y, FOTO, FOTO, 18);
    ctx.fill();
    ctx.strokeStyle = COLORES.linea;
    ctx.lineWidth = 2;
    ctx.stroke();
    const img = imgs[i];
    if (img) {
      const pad = 10;
      const escala = Math.min((FOTO - pad * 2) / img.naturalWidth, (FOTO - pad * 2) / img.naturalHeight);
      const w = img.naturalWidth * escala;
      const alt = img.naturalHeight * escala;
      ctx.save();
      rectRedondo(ctx, xFoto, y, FOTO, FOTO, 18);
      ctx.clip();
      ctx.drawImage(img, xFoto + (FOTO - w) / 2, y + (FOTO - alt) / 2, w, alt);
      ctx.restore();
    }

    // nombre y detalle
    ctx.fillStyle = COLORES.tinta;
    ctx.font = `500 31px ${UTIL}`;
    const lineas = nombres[i]!;
    lineas.forEach((l, j) => ctx.fillText(l, xTexto, y + 36 + j * 40));
    const yDet = y + 36 + lineas.length * 40 + 2;
    ctx.font = `400 24px ${UTIL}`;
    let xDet = xTexto;
    if (r.cantidad > 1) {
      ctx.fillStyle = COLORES.suave;
      const t = `${r.cantidad} × ${pesos(r.precio)}`;
      ctx.fillText(t, xDet, yDet);
      xDet += ctx.measureText(t).width + 18;
    }
    if (r.antes !== null) {
      ctx.fillStyle = COLORES.tenue;
      const t = pesos(r.antes);
      ctx.fillText(t, xDet, yDet);
      const w = ctx.measureText(t).width;
      ctx.fillRect(xDet, yDet - 8, w, 2);
      xDet += w + 14;
      ctx.fillStyle = COLORES.verde;
      ctx.fillText("precio especial", xDet, yDet);
    }

    // precio
    ctx.fillStyle = COLORES.tinta;
    ctx.font = `600 42px ${DISPLAY}`;
    ctx.textAlign = "right";
    ctx.fillText(pesos(r.importe), ANCHO - MARGEN - 40, y + 40);
    ctx.textAlign = "left";

    y += alto;
    if (i < hoja.renglones.length - 1) {
      ctx.fillStyle = COLORES.linea;
      ctx.fillRect(xTexto, y - 18, ANCHO - MARGEN - 40 - xTexto, 1);
    }
  });

  // total
  ctx.fillStyle = COLORES.linea;
  ctx.fillRect(MARGEN + 32, y, interior - 64, 2);
  y += 80;
  ctx.fillStyle = COLORES.tinta;
  ctx.font = `500 34px ${UTIL}`;
  ctx.fillText("Total", MARGEN + 40, y);
  ctx.font = `600 76px ${DISPLAY}`;
  ctx.textAlign = "right";
  ctx.fillText(pesos(hoja.total), ANCHO - MARGEN - 40, y + 8);
  ctx.textAlign = "left";
  y += 20;
  if (hoja.ahorro > 0) {
    y += 40;
    ctx.fillStyle = COLORES.verde;
    ctx.font = `500 28px ${UTIL}`;
    ctx.textAlign = "right";
    ctx.fillText(`Te ahorras ${pesos(hoja.ahorro)}`, ANCHO - MARGEN - 40, y);
    ctx.textAlign = "left";
  }
  if (condiciones.length) {
    y += 56;
    ctx.fillStyle = COLORES.suave;
    ctx.font = `400 26px ${UTIL}`;
    condiciones.forEach((l, j) => ctx.fillText(l, MARGEN + 40, y + j * 38));
  }

  // pie con contacto
  const yPie = ALTO - altoPie + 10;
  ctx.fillStyle = COLORES.cuero;
  ctx.font = `500 26px ${UTIL}`;
  ctx.textAlign = "center";
  ctx.fillText("cocoycuero.com", ANCHO / 2, yPie + 20);
  ctx.fillStyle = COLORES.suave;
  ctx.font = `400 24px ${UTIL}`;
  ctx.fillText(`WhatsApp ${telefonoBonito(WHATSAPP)}  ·  Instagram @cocoycuero`, ANCHO / 2, yPie + 60);
  ctx.textAlign = "left";
  return lienzo;
}

function aBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((r, x) => {
    try {
      c.toBlob((b) => (b ? r(b) : x(new Error("No se pudo crear la imagen."))), "image/png");
    } catch (e) {
      x(e);
    }
  });
}

/**
 * Ventana con la imagen lista: Compartir (iPad/iPhone abre el menú para
 * mandarla por WhatsApp o guardarla en Fotos) o Descargar.
 */
export async function abrirImagenCotizacion(hoja: HojaCotizacion, fotos: (string | null)[], nombreArchivo: string): Promise<void> {
  let blob: Blob;
  try {
    blob = await aBlob(await dibujarCotizacion(hoja, fotos));
  } catch {
    // si una foto de otro dominio no dejó exportar, se hace sin fotos
    try {
      blob = await aBlob(await dibujarCotizacion(hoja, fotos.map(() => null)));
    } catch {
      avisar("No se pudo crear la imagen.", "error");
      return;
    }
  }
  const archivo = new File([blob], `${nombreArchivo}.png`, { type: "image/png" });
  const url = URL.createObjectURL(blob);
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  const puedeCompartir = !!nav.canShare?.({ files: [archivo] });

  function descargar() {
    const a = h("a", { href: url, download: archivo.name });
    document.body.append(a);
    a.click();
    a.remove();
  }

  const dialogo = h(
    "dialog",
    { clase: "dialogo pv-imagen-dialogo" },
    h("h2", null, "Imagen para el cliente"),
    h("p", { clase: "panel-ayuda" }, "Sin tu costo ni tu ganancia. Mándasela por WhatsApp junto con el mensaje."),
    h("div", { clase: "pv-imagen-vista" }, h("img", { src: url, alt: `Cotización para ${hoja.para}` })),
    h(
      "div",
      { clase: "dialogo-acciones" },
      h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => dialogo.close() } }, "Cerrar"),
      h("button", { type: "button", clase: `boton ${puedeCompartir ? "boton-fantasma" : "boton-primario"}`, al: { click: descargar } }, "Descargar"),
      puedeCompartir
        ? h(
            "button",
            {
              type: "button",
              clase: "boton boton-primario",
              al: {
                click: async () => {
                  try {
                    await nav.share({ files: [archivo], title: hoja.titulo });
                  } catch (e) {
                    if ((e as { name?: string }).name !== "AbortError") descargar();
                  }
                },
              },
            },
            "Compartir",
          )
        : null,
    ),
  );
  dialogo.addEventListener("close", () => {
    dialogo.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  document.body.append(dialogo);
  dialogo.showModal();
}
