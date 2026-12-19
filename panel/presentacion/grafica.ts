/**
 * Gráfica de barras en SVG hecho a mano (el panel no carga librerías y
 * su CSP no permite estilos en línea: los colores van por clase).
 */
import { compacto, marcasDelEje } from "../negocio/reportes";

const SVG = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, atributos: Record<string, string | number> = {}, texto?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, String(v));
  if (texto !== undefined) el.textContent = texto;
  return el;
}

export interface Barra {
  etiqueta: string;
  valor: number;
  /** lo que se lee al pasar el cursor o con lector de pantalla */
  detalle: string;
  /** se dibuja más tenue (por ejemplo, el día de hoy que aún no termina) */
  parcial?: boolean;
}

/** Barras verticales con eje en pesos. `descripcion` resume la gráfica para lectores de pantalla. */
export function graficaDeBarras(barras: Barra[], descripcion: string): SVGSVGElement {
  const ANCHO = 720;
  const ALTO = 220;
  const M = { arriba: 12, derecha: 8, abajo: 26, izquierda: 44 };
  const dibujoAncho = ANCHO - M.izquierda - M.derecha;
  const dibujoAlto = ALTO - M.arriba - M.abajo;
  const marcas = marcasDelEje(Math.max(...barras.map((b) => b.valor), 0));
  const tope = marcas[marcas.length - 1] || 1;
  const y = (v: number) => M.arriba + dibujoAlto - (v / tope) * dibujoAlto;

  const raiz = svg("svg", { viewBox: `0 0 ${ANCHO} ${ALTO}`, class: "grafica", role: "img", "aria-label": descripcion });
  for (const m of marcas) {
    raiz.append(svg("line", { x1: M.izquierda, x2: ANCHO - M.derecha, y1: y(m), y2: y(m), class: m === 0 ? "grafica-base" : "grafica-guia" }));
    raiz.append(svg("text", { x: M.izquierda - 8, y: y(m) + 4, class: "grafica-eje", "text-anchor": "end" }, m === 0 ? "0" : "$" + compacto(m)));
  }
  const paso = dibujoAncho / Math.max(1, barras.length);
  const ancho = Math.max(2, Math.min(34, paso * 0.68));
  // con muchas barras no cabe una etiqueta por barra: se salta de forma pareja
  const cada = Math.max(1, Math.ceil(barras.length / 10));
  barras.forEach((b, i) => {
    const cx = M.izquierda + paso * i + paso / 2;
    const alto = Math.max(b.valor > 0 ? 2 : 0, (b.valor / tope) * dibujoAlto);
    const g = svg("g", { class: `grafica-barra${b.parcial ? " parcial" : ""}` });
    g.append(svg("title", {}, b.detalle));
    // franja invisible a todo lo alto: así el cursor "encuentra" también las barras bajitas
    g.append(svg("rect", { x: cx - paso / 2, y: M.arriba, width: paso, height: dibujoAlto, class: "grafica-zona" }));
    g.append(svg("rect", { x: cx - ancho / 2, y: M.arriba + dibujoAlto - alto, width: ancho, height: alto, rx: Math.min(3, ancho / 2) }));
    raiz.append(g);
    if (i % cada === 0) raiz.append(svg("text", { x: cx, y: ALTO - 8, class: "grafica-eje", "text-anchor": "middle" }, b.etiqueta));
  });
  return raiz;
}
