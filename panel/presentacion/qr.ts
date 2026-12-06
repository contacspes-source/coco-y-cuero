/**
 * Códigos QR (librería qrcode-generator, sin dependencias). Se dibujan
 * como SVG en pantalla (nítidos a cualquier tamaño) y en un canvas para
 * descargarlos como imagen.
 */
import qrcode from "qrcode-generator";

const SVG_NS = "http://www.w3.org/2000/svg";

/** true = cuadrito oscuro. Corrección "M": aguanta que se raye o doble un poco. */
export function matrizQr(texto: string): boolean[][] {
  const qr = qrcode(0, "M");
  qr.addData(texto, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, f) => Array.from({ length: n }, (_, c) => qr.isDark(f, c)));
}

/** QR en SVG con 4 módulos de margen blanco (lo que piden los lectores). */
export function svgQr(texto: string, clase = "qr", color = "#2e1f16"): SVGSVGElement {
  const m = matrizQr(texto);
  const n = m.length;
  const margen = 4;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${n + margen * 2} ${n + margen * 2}`);
  svg.setAttribute("class", clase);
  svg.setAttribute("role", "img");
  svg.setAttribute("shape-rendering", "crispEdges");
  const fondo = document.createElementNS(SVG_NS, "rect");
  fondo.setAttribute("width", "100%");
  fondo.setAttribute("height", "100%");
  fondo.setAttribute("fill", "#fff");
  svg.append(fondo);
  let d = "";
  m.forEach((fila, f) => fila.forEach((oscuro, c) => { if (oscuro) d += `M${c + margen} ${f + margen}h1v1h-1z`; }));
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", d);
  p.setAttribute("fill", color);
  svg.append(p);
  return svg;
}

/** Dibuja el QR (con su margen blanco) en un cuadrado de `tam` px. */
export function dibujarQr(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, tam: number, color = "#2e1f16"): void {
  const m = matrizQr(texto);
  const total = m.length + 8;
  const celda = tam / total;
  ctx.fillStyle = "#fff";
  ctx.fillRect(x, y, tam, tam);
  ctx.fillStyle = color;
  m.forEach((fila, f) =>
    fila.forEach((oscuro, c) => {
      // +0.5 px para que no queden rayitas entre cuadros
      if (oscuro) ctx.fillRect(Math.floor(x + (c + 4) * celda), Math.floor(y + (f + 4) * celda), Math.ceil(celda + 0.5), Math.ceil(celda + 0.5));
    }),
  );
}
