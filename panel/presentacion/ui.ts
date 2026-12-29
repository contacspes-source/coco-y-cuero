/**
 * Utilitarios de interfaz. Todo el texto entra con textContent, nunca
 * con innerHTML, así que un nombre de perfume como "<script>" se ve
 * como texto y no se ejecuta.
 */

import { campo, h, marcarErrores, type Props } from "../../compartido/dom";

export { avisar, campo, conBotonOcupado, h, marcarErrores, vaciar } from "../../compartido/dom";

// ------------------------------------------------------------ formato
const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
const porcentaje = new Intl.NumberFormat("es-MX", { style: "percent", maximumFractionDigits: 0 });

export const fmtPesos = (n: number | null) => (n === null ? "—" : pesos.format(n));
export const fmtPorcentaje = (n: number | null) => (n === null ? "—" : porcentaje.format(n));

export { urlDeFoto } from "../../compartido/texto";

// ------------------------------------------------------------ diálogo
/**
 * Confirmación con <dialog> en lugar de window.confirm, que se ve fuera
 * de lugar y en algunos navegadores bloquea la pestaña.
 */
export function confirmar(opciones: {
  titulo: string;
  texto: string;
  aceptar: string;
  peligro?: boolean;
}): Promise<boolean> {
  return new Promise((resolver) => {
    const dialogo = h(
      "dialog",
      { clase: "dialogo" },
      h(
        "form",
        { method: "dialog" },
        h("h2", null, opciones.titulo),
        h("p", null, opciones.texto),
        h(
          "div",
          { clase: "dialogo-acciones" },
          h("button", { clase: "boton boton-fantasma", value: "no" }, "Cancelar"),
          h("button", { clase: `boton ${opciones.peligro ? "boton-peligro" : "boton-primario"}`, value: "si" }, opciones.aceptar),
        ),
      ),
    );
    dialogo.addEventListener("close", () => {
      resolver(dialogo.returnValue === "si");
      dialogo.remove();
    });
    document.body.append(dialogo);
    dialogo.showModal();
  });
}

/** Como `confirmar`, pero pide el motivo (u otra cosa, con `etiqueta`). null = se arrepintió. */
export function pedirMotivo(opciones: { titulo: string; texto: string; aceptar: string; ejemplo: string; etiqueta?: string; peligro?: boolean }): Promise<string | null> {
  return new Promise((resolver) => {
    const motivo = h("input", { type: "text", maxlength: 300, autocomplete: "off", placeholder: opciones.ejemplo });
    const formulario = h(
      "form",
      { method: "dialog", novalidate: true },
      h("h2", null, opciones.titulo),
      h("p", null, opciones.texto),
      campo(opciones.etiqueta ?? "Motivo", motivo, { nombre: "motivo", obligatorio: true }),
      h(
        "div",
        { clase: "dialogo-acciones" },
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => dialogo.close("no") } }, "Cancelar"),
        h("button", { type: "submit", clase: `boton ${opciones.peligro === false ? "boton-primario" : "boton-peligro"}`, value: "si" }, opciones.aceptar),
      ),
    );
    formulario.addEventListener("submit", (e) => {
      if (motivo.value.trim().length >= 3) return;
      e.preventDefault();
      marcarErrores(formulario, [{ campo: "motivo", mensaje: opciones.etiqueta ? "Escríbelo aquí." : "Escribe el motivo." }]);
    });
    const dialogo = h("dialog", { clase: "dialogo" }, formulario);
    dialogo.addEventListener("close", () => {
      resolver(dialogo.returnValue === "si" ? motivo.value.trim() : null);
      dialogo.remove();
    });
    document.body.append(dialogo);
    dialogo.showModal();
    motivo.focus();
  });
}

// ------------------------------------------------------------ controles
export function selector(
  opciones: { valor: string; texto: string }[],
  valor: string,
  alCambiar: (v: string) => void,
  atributos: Props = {},
): HTMLSelectElement {
  const s = h(
    "select",
    { ...atributos, al: { change: () => alCambiar(s.value) } },
    opciones.map((o) => h("option", { value: o.valor }, o.texto)),
  );
  s.value = valor;
  return s;
}

export function cargando(texto = "Cargando…"): HTMLElement {
  return h("div", { clase: "cargando" }, h("span", { clase: "giro", "aria-hidden": "true" }), texto);
}

/**
 * No se pudo cargar: el mensaje y un botón para volver a intentar.
 * Es distinto de "no hay datos" a propósito: un error de consulta nunca
 * debe verse como una lista vacía.
 */
export function estadoDeError(mensaje: string, reintentar: () => void): HTMLElement {
  return h(
    "div",
    { clase: "estado-error", role: "alert" },
    h("p", { clase: "estado-error-titulo" }, "No se pudo cargar"),
    h("p", { clase: "estado-error-texto" }, mensaje),
    h("button", { type: "button", clase: "boton boton-fantasma", al: { click: reintentar } }, "Reintentar"),
  );
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Ícono de WhatsApp (constante, no viene de datos). */
/** Íconos de línea del menú (24×24, trazo). */
const ICONOS: Record<string, string> = {
  pedidos: "M6 8h12l-1 12H7L6 8z M9 8V7a3 3 0 0 1 6 0v1",
  deudores: "M3 8h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8z M3 8l11-4v4 M16.5 14h.01",
  clientes: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4.5 20.5c.8-3.6 3.8-6 7.5-6s6.7 2.4 7.5 6",
  catalogo: "M9.5 3h5v3.5h-5z M8 9h8a2.5 2.5 0 0 1 2.5 2.5V19a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-7.5A2.5 2.5 0 0 1 8 9z M8.5 6.5h7",
  precios: "M3.5 12.5V4h8.5l9 9-8.5 8.5-9-9z M8 8.5h.01",
  etiquetas: "M3.5 12.5V4h8.5l9 9-8.5 8.5-9-9z M8 8.5h.01 M11 13l3-3 M13 15l3-3",
  compras: "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z M3.5 7.5 12 12l8.5-4.5 M12 12v9",
  decants: "M10 2.5h4v3h-4z M9 5.5h6v2.5H9z M8.5 8h7a1.5 1.5 0 0 1 1.5 1.5V20a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 20V9.5A1.5 1.5 0 0 1 8.5 8z M7 13.5h10",
  rifas: "M3.5 8.5V6A1.5 1.5 0 0 1 5 4.5h14A1.5 1.5 0 0 1 20.5 6v2.5a2.5 2.5 0 0 0 0 5V16a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16v-2.5a2.5 2.5 0 0 0 0-5z M14.5 4.5v13",
  surtir: "M4.5 8h15l-1.2 12H5.7z M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8 M12 11.5v5 M9.5 14h5",
  inventario: "M4 4.5h16v4H4z M5.5 8.5V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5 M10 12.5h4",
  vitrina: "M3.5 5h17v11h-17z M9 20h6 M12 16v4 M10 8.5v4l3.5-2z",
  cotizaciones: "M9 3.5h6v3H9z M7.5 5H6a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 18 5h-1.5 M8 11h5 M8 15h3 M16 11h.01 M16 15h.01",
  reportes: "M5 20v-7 M10.5 20V5 M16 20v-10 M21 20H3",
  inicio: "M4 11.5 12 4l8 7.5 M6 10v9.5h12V10 M10 19.5v-5h4v5",
  mas: "M5 12h.01 M12 12h.01 M19 12h.01",
  lista: "M8 6.5h12 M8 12h12 M8 17.5h12 M4 6.5h.01 M4 12h.01 M4 17.5h.01",
  tablero: "M4 4.5h4.5v15H4z M9.75 4.5h4.5v10h-4.5z M15.5 4.5H20v6.5h-4.5z",
  cerrar: "M6 6l12 12 M18 6 6 18",
  salir: "M10 4.5H6A1.5 1.5 0 0 0 4.5 6v12A1.5 1.5 0 0 0 6 19.5h4 M15 8l4 4-4 4 M19 12H9.5",
  externo: "M14 4.5h5.5V10 M19.5 4.5 11 13 M17 13.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8.5A1.5 1.5 0 0 1 6 7h4.5",
  sube: "M6 15l6-6 6 6",
  baja: "M6 9l6 6 6-6",
  alerta: "M12 4 3 19.5h18z M12 10v4.5 M12 17h.01",
  descargar: "M12 4v11 M7.5 10.5 12 15l4.5-4.5 M5 19.5h14",
  venta: "M12 5v14 M5 12h14",
};

export function icono(nombre: string): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("fill", "none");
  el.setAttribute("stroke", "currentColor");
  el.setAttribute("stroke-width", "1.7");
  el.setAttribute("stroke-linecap", "round");
  el.setAttribute("stroke-linejoin", "round");
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", ICONOS[nombre] ?? "");
  el.append(p);
  return el;
}

export function iconoWhatsApp(): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", "M12 2a10 10 0 0 0-8.7 15l-1.2 4.4 4.5-1.2A10 10 0 1 0 12 2zm5.1 13.8c-.2.6-1.2 1.2-1.7 1.2-.4 0-1 .1-3.2-.8-2.7-1.1-4.4-3.8-4.5-4-.1-.2-1.1-1.4-1.1-2.7s.7-1.9.9-2.1c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.3.3c-.1.1-.3.3-.1.6.1.3.6 1.1 1.4 1.8 1 .9 1.8 1.1 2.1 1.3.2.1.4.1.6-.1l.8-.9c.2-.2.3-.2.6-.1l1.9.9c.2.1.4.2.5.3.1.2.1.7-.2 1.3z");
  el.append(p);
  return el;
}
