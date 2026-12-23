/** QR en SVG (se carga solo al tocar "Mostrar mi QR"). */
import qrcode from "qrcode-generator";

const NS = "http://www.w3.org/2000/svg";

export function svgQr(texto: string): SVGSVGElement {
  const qr = qrcode(0, "M");
  qr.addData(texto, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let f = 0; f < n; f++) for (let c = 0; c < n; c++) if (qr.isDark(f, c)) d += `M${c + 4} ${f + 4}h1v1h-1z`;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${n + 8} ${n + 8}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Código QR de tu invitación");
  svg.setAttribute("shape-rendering", "crispEdges");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", d);
  p.setAttribute("fill", "#2e1f16");
  svg.append(p);
  return svg;
}
