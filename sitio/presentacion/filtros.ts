/**
 * Panel de filtros del catálogo.
 *
 * - En computadora vive a la izquierda de los perfumes y se queda a la
 *   vista al bajar.
 * - En teléfono y tableta el mismo panel se muda a una hoja que sube
 *   desde abajo (un <dialog>: foco atrapado, Esc y fondo bloqueado).
 *
 * Cada grupo se pliega. Lo elegido se aplica al instante; la hoja solo
 * se cierra con "Ver N perfumes". Qué opciones hay y qué pasa al
 * tocarlas lo decide main.ts con las reglas de ../negocio/catalogo.
 */
import { h, vaciar } from "../../compartido/dom";
import { sinAcentos } from "../../compartido/texto";
import { entradaParaAtras } from "./atras";
import { icono } from "./iconos";

export interface OpcionFiltro {
  clave: string;
  nombre: string;
  /** cuántos perfumes habría; null = no se muestra */
  n: number | null;
  activa: boolean;
  desactivada?: boolean;
  alClic: () => void;
}

export interface GrupoFiltro {
  clave: string;
  nombre: string;
  /** una línea de ayuda bajo el título, opcional */
  ayuda?: string;
  /** true = se combinan (casillas); false = una sola (círculos) */
  varias: boolean;
  /** lo elegido, en corto, para verlo con el grupo plegado */
  valor: string;
  opciones: OpcionFiltro[];
  /** con buscador (marcas) */
  buscable?: string;
  /** abierto la primera vez */
  abierto?: boolean;
}

/** A partir de este ancho el panel va al lado; debajo, en la hoja. */
export const ANCHO_LATERAL = "(min-width: 1024px)";

interface PiezasGrupo {
  raiz: HTMLElement;
  boton: HTMLButtonElement;
  valor: HTMLElement;
  lista: HTMLUListElement;
  buscar: HTMLInputElement | null;
  sin: HTMLElement | null;
}

export function iniciarFiltros(opciones: {
  panel: HTMLElement;
  grupos: HTMLElement;
  lado: HTMLElement;
  hoja: HTMLDialogElement;
  abrir: HTMLButtonElement;
  cerrar: HTMLButtonElement;
  ver: HTMLButtonElement;
}) {
  const { panel, grupos, lado, hoja, abrir, cerrar, ver } = opciones;
  const lateral = matchMedia(ANCHO_LATERAL);
  const piezas = new Map<string, PiezasGrupo>();
  let ultimos: GrupoFiltro[] = [];

  // ---------------------------------------------------------- hoja (teléfono)
  const SALIDA_MS = 220;
  let saliendo: number | undefined;

  function abrirHoja() {
    if (lateral.matches || hoja.open) return;
    hoja.append(panel);
    entradaParaAtras();
    hoja.showModal();
    document.documentElement.classList.add("con-filtros");
    abrir.setAttribute("aria-expanded", "true");
    // el foco va al panel, no al primer botón (no se abre nada sin querer)
    panel.focus({ preventScroll: true });
  }

  function cerrarYa() {
    if (saliendo !== undefined) clearTimeout(saliendo);
    saliendo = undefined;
    hoja.classList.remove("cerrando");
    if (hoja.open) hoja.close();
  }

  function cerrarHoja() {
    if (!hoja.open || saliendo !== undefined) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cerrarYa();
      return;
    }
    hoja.classList.add("cerrando");
    saliendo = window.setTimeout(cerrarYa, SALIDA_MS);
  }

  hoja.addEventListener("close", () => {
    lado.append(panel);
    document.documentElement.classList.remove("con-filtros");
    abrir.setAttribute("aria-expanded", "false");
  });
  hoja.addEventListener("cancel", (e) => {
    e.preventDefault();
    cerrarHoja();
  });
  hoja.addEventListener("click", (e) => {
    if (e.target === hoja) cerrarHoja();
  });
  abrir.addEventListener("click", abrirHoja);
  cerrar.addEventListener("click", cerrarHoja);
  ver.addEventListener("click", cerrarHoja);
  lateral.addEventListener("change", (e) => {
    if (e.matches) cerrarYa();
  });
  abrir.setAttribute("aria-expanded", "false");
  panel.tabIndex = -1;

  // ---------------------------------------------------------- grupos
  function plegar(p: PiezasGrupo, abierto: boolean) {
    p.raiz.classList.toggle("abierto", abierto);
    p.boton.setAttribute("aria-expanded", String(abierto));
    // plegado, sus opciones no reciben foco con el teclado
    p.raiz.querySelector<HTMLElement>(".fg-cuerpo")!.inert = !abierto;
  }

  // Al lado, si la lista no cabe en la pantalla se desvanece abajo hasta llegar al final.
  const marcarSiHayMas = (): void => {
    lado.classList.toggle("con-mas", lado.scrollHeight - lado.scrollTop - lado.clientHeight > 6);
  };
  lado.addEventListener("scroll", marcarSiHayMas, { passive: true });
  new ResizeObserver(marcarSiHayMas).observe(panel);
  new ResizeObserver(marcarSiHayMas).observe(lado);

  /** Recorre la lista de filtros (no la página) lo justo para ver el grupo recién abierto. */
  function traerALaVista(raiz: HTMLElement) {
    const caja = hoja.open ? grupos : lado;
    const r = raiz.getBoundingClientRect();
    const c = caja.getBoundingClientRect();
    const sobra = r.bottom - (c.bottom - 28);
    if (sobra <= 0) return;
    const suave = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    caja.scrollBy({ top: Math.min(sobra, r.top - c.top), behavior: suave ? "smooth" : "auto" });
  }

  function crearGrupo(g: GrupoFiltro): PiezasGrupo {
    const id = `fg-${g.clave}`;
    const valor = h("span", { clase: "fg-valor" });
    const boton = h(
      "button",
      { type: "button", clase: "fg-boton", "aria-controls": id },
      h("span", { clase: "fg-nombre" }, g.nombre),
      valor,
      icono("abajo"),
    );
    const lista = h("ul", { clase: `fg-lista${g.varias ? " varias" : ""}`, role: "group", "aria-label": g.nombre });
    const buscar = g.buscable
      ? h("input", { type: "search", clase: "fg-buscar", placeholder: g.buscable, "aria-label": g.buscable, autocomplete: "off", enterkeyhint: "search" })
      : null;
    const sin = g.buscable ? h("p", { clase: "fg-sin", hidden: true }, "No tenemos esa marca todavía. Escríbenos por WhatsApp y la conseguimos.") : null;
    const raiz = h(
      "section",
      { clase: "fg", dataset: { grupo: g.clave } },
      h("h4", { clase: "fg-titulo" }, boton),
      h(
        "div",
        { clase: "fg-cuerpo", id },
        h("div", { clase: "fg-dentro" }, g.ayuda ? h("p", { clase: "fg-ayuda" }, g.ayuda) : null, buscar, lista, sin),
      ),
    );
    const p: PiezasGrupo = { raiz, boton, valor, lista, buscar, sin };
    boton.addEventListener("click", () => {
      const abrir = !raiz.classList.contains("abierto");
      plegar(p, abrir);
      // ya desplegado, sus opciones quedan a la vista aunque esté hasta abajo
      if (abrir) window.setTimeout(() => traerALaVista(raiz), 340);
    });
    buscar?.addEventListener("input", () => pintar(ultimos));
    buscar?.addEventListener("keydown", (e) => {
      // Enter elige la primera marca que coincide
      if (e.key === "Enter") lista.querySelector<HTMLButtonElement>("button:not(:disabled)")?.click();
    });
    plegar(p, g.abierto ?? false);
    return p;
  }

  function opcion(g: GrupoFiltro, o: OpcionFiltro): HTMLLIElement {
    return h(
      "li",
      null,
      h(
        "button",
        {
          type: "button",
          clase: "fo",
          "aria-pressed": String(o.activa),
          disabled: Boolean(o.desactivada) && !o.activa,
          dataset: { fo: `${g.clave}:${o.clave}` },
          al: { click: o.alClic },
        },
        h("span", { clase: "fo-marca", "aria-hidden": "true" }, g.varias ? icono("paloma") : null),
        h("span", { clase: "fo-nombre" }, o.nombre),
        o.n === null ? null : h("span", { clase: "fo-n" }, String(o.n)),
      ),
    );
  }

  function pintar(lista: GrupoFiltro[]) {
    ultimos = lista;
    // al repintar las opciones, el foco se queda en la misma
    const enfocada = (document.activeElement as HTMLElement | null)?.dataset?.fo ?? null;
    for (const g of lista) {
      let p = piezas.get(g.clave);
      if (!p) {
        p = crearGrupo(g);
        piezas.set(g.clave, p);
        grupos.append(p.raiz);
      }
      p.valor.textContent = g.valor;
      p.raiz.classList.toggle("con-valor", Boolean(g.valor));
      const q = sinAcentos(p.buscar?.value.trim() ?? "");
      const visibles = q ? g.opciones.filter((o) => o.clave !== "" && sinAcentos(o.nombre).includes(q)) : g.opciones;
      vaciar(p.lista, ...visibles.map((o) => opcion(g, o)));
      if (p.sin) p.sin.hidden = visibles.length > 0;
    }
    // un grupo que ya no viene (p. ej. sin decants) se quita
    for (const [clave, p] of piezas) {
      if (lista.some((g) => g.clave === clave)) continue;
      p.raiz.remove();
      piezas.delete(clave);
    }
    if (enfocada) grupos.querySelector<HTMLElement>(`[data-fo="${CSS.escape(enfocada)}"]`)?.focus({ preventScroll: true });
  }

  return {
    pintar,
    abrir: abrirHoja,
    cerrar: cerrarHoja,
    /** Vacía los buscadores internos (al limpiar filtros). */
    limpiarBusquedas() {
      for (const p of piezas.values()) if (p.buscar) p.buscar.value = "";
    },
    /** Abre un grupo y lo deja a la vista (p. ej. desde un atajo). */
    mostrarGrupo(clave: string) {
      const p = piezas.get(clave);
      if (p) plegar(p, true);
    },
  };
}
