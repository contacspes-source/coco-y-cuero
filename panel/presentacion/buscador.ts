/**
 * Cuadro de búsqueda con resultados en vivo (autocompletar). Reemplaza
 * a los <select> larguísimos: escribes "khamr" y aparece Khamrah.
 *
 * - Flechas ↑ ↓ para moverte, Enter para elegir, Esc para cerrar.
 * - En el teléfono los resultados son renglones grandes, fáciles de tocar.
 * - Al elegir, el cuadro se vuelve una tarjeta con el elegido y un botón
 *   "Cambiar".
 *
 * Qué coincide y en qué orden lo decide negocio/busqueda.ts.
 */
import { buscar, type OpcionDeBusqueda } from "../negocio/busqueda";
import { h, vaciar } from "./ui";

export interface AccionExtra {
  titulo: string;
  detalle?: string;
  al: () => void;
}

export interface Buscador<T> {
  elemento: HTMLElement;
  /** el input, para enlazar la etiqueta (campo()) y marcar errores */
  entrada: HTMLInputElement;
  elegido: () => OpcionDeBusqueda<T> | null;
  elegir: (o: OpcionDeBusqueda<T> | null) => void;
  enfocar: () => void;
}

let contador = 0;

export function crearBuscador<T>(opciones: {
  placeholder: string;
  /** se llama en cada tecla, así siempre usa la lista más reciente */
  fuente: () => OpcionDeBusqueda<T>[];
  alElegir: (o: OpcionDeBusqueda<T> | null) => void;
  /** renglón adicional al final (p. ej. "＋ Crear cliente «Ana»") */
  extra?: (texto: string) => AccionExtra | null;
  /** foto del resultado, si la tiene */
  foto?: (dato: T) => HTMLElement | null;
  /** texto cuando no hay coincidencias */
  sinResultados?: string;
  limite?: number;
}): Buscador<T> {
  const id = `busca-${++contador}`;
  let elegido: OpcionDeBusqueda<T> | null = null;
  let resultados: OpcionDeBusqueda<T>[] = [];
  let extra: AccionExtra | null = null;
  let activo = -1;

  const entrada = h("input", {
    type: "search",
    clase: "autocompletar-entrada",
    placeholder: opciones.placeholder,
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: false,
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-expanded": "false",
    "aria-controls": `${id}-lista`,
  });
  const lista = h("ul", { id: `${id}-lista`, clase: "autocompletar-lista", role: "listbox", hidden: true });
  const tarjeta = h("div", { clase: "autocompletar-elegido", hidden: true });
  const elemento = h("div", { clase: "autocompletar" }, entrada, lista, tarjeta);

  const total = () => resultados.length + (extra ? 1 : 0);

  function pintar() {
    const texto = entrada.value;
    // sin texto basta con unos cuantos; al buscar se muestran todos los que
    // coinciden (la lista se desplaza): con 8, "versace" escondía perfumes
    resultados = buscar(opciones.fuente(), texto, opciones.limite ?? (texto.trim() ? 60 : 8));
    extra = opciones.extra?.(texto) ?? null;
    if (activo >= total()) activo = total() - 1;
    if (activo < 0 && total() > 0 && texto.trim()) activo = 0;

    const renglones: HTMLElement[] = resultados.map((o, i) =>
      h(
        "li",
        {
          id: `${id}-${i}`,
          role: "option",
          clase: `ac-opcion${o.tenue ? " tenue" : ""}${i === activo ? " activa" : ""}`,
          "aria-selected": i === activo ? "true" : "false",
          al: { mousedown: (e) => e.preventDefault(), click: () => elegir(o) },
        },
        opciones.foto?.(o.dato) ?? null,
        h("span", { clase: "ac-textos" }, h("span", { clase: "ac-titulo" }, o.titulo), h("span", { clase: "ac-detalle" }, o.detalle)),
      ),
    );
    if (extra) {
      const i = resultados.length;
      const accion = extra;
      renglones.push(
        h(
          "li",
          {
            id: `${id}-${i}`,
            role: "option",
            clase: `ac-opcion ac-extra${i === activo ? " activa" : ""}`,
            "aria-selected": i === activo ? "true" : "false",
            al: { mousedown: (e) => e.preventDefault(), click: () => { cerrar(); accion.al(); } },
          },
          h("span", { clase: "ac-mas", "aria-hidden": "true" }, "＋"),
          h("span", { clase: "ac-textos" }, h("span", { clase: "ac-titulo" }, accion.titulo), accion.detalle ? h("span", { clase: "ac-detalle" }, accion.detalle) : null),
        ),
      );
    }
    if (!renglones.length) {
      renglones.push(h("li", { clase: "ac-vacio" }, texto.trim() ? (opciones.sinResultados ?? "Sin coincidencias. Prueba con otra palabra.") : "Empieza a escribir…"));
    }
    vaciar(lista, ...renglones);
    lista.hidden = false;
    entrada.setAttribute("aria-expanded", "true");
    if (activo >= 0) {
      entrada.setAttribute("aria-activedescendant", `${id}-${activo}`);
      lista.querySelector(".activa")?.scrollIntoView({ block: "nearest" });
    } else entrada.removeAttribute("aria-activedescendant");
  }

  function cerrar() {
    lista.hidden = true;
    activo = -1;
    entrada.setAttribute("aria-expanded", "false");
    entrada.removeAttribute("aria-activedescendant");
  }

  function elegir(o: OpcionDeBusqueda<T> | null) {
    elegido = o;
    cerrar();
    if (o) {
      const foto = opciones.foto?.(o.dato);
      vaciar(
        tarjeta,
        ...(foto ? [foto] : []),
        h("span", { clase: "ac-textos" }, h("strong", { clase: "ac-titulo" }, o.titulo), h("span", { clase: "ac-detalle" }, o.detalle)),
        h(
          "button",
          {
            type: "button",
            clase: "boton boton-fantasma boton-chico",
            al: { click: () => { elegir(null); entrada.value = ""; entrada.focus(); } },
          },
          "Cambiar",
        ),
      );
    }
    tarjeta.hidden = !o;
    entrada.hidden = !!o;
    opciones.alElegir(o);
  }

  entrada.addEventListener("input", () => { activo = -1; if (entrada.value.trim()) pintar(); else cerrar(); });
  // con el cuadro vacío no se abre la lista: no tapa el resto de la pantalla
  entrada.addEventListener("focus", () => { if (entrada.value.trim()) pintar(); });
  // si en ese rato se volvió al cuadro, la lista recién abierta se queda
  entrada.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== entrada) cerrar(); }, 120));
  entrada.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (lista.hidden) return pintar();
      const n = total();
      if (!n) return;
      activo = e.key === "ArrowDown" ? (activo + 1) % n : (activo - 1 + n) % n;
      pintar();
    } else if (e.key === "Enter") {
      // Enter nunca manda el formulario desde el buscador
      e.preventDefault();
      if (activo >= 0 && activo < resultados.length) elegir(resultados[activo]!);
      else if (extra && activo === resultados.length) { const a = extra; cerrar(); a.al(); }
    } else if (e.key === "Escape") {
      if (!lista.hidden) { e.preventDefault(); cerrar(); }
    }
  });

  return { elemento, entrada, elegido: () => elegido, elegir, enfocar: () => entrada.focus() };
}
