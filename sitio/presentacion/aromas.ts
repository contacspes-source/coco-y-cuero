/**
 * «Encuentra tu aroma»: el índice de familias, la escena con sus
 * ingredientes y los atajos para afinar, combinar y elegir por sensación.
 *
 * Solo dibuja y avisa qué se tocó; los filtros viven en main.ts y las
 * cuentas en negocio. Los botones se crean una vez y luego se actualizan,
 * para que el foco y el desplazamiento no se pierdan al filtrar.
 */
import { h, vaciar } from "../../compartido/dom";
import { FAMILIAS, SENSACIONES, familiaPorClave } from "../negocio/aromas";
import type { Filtros, opcionesDeFamilia } from "../negocio/catalogo";
import { galeriaDeNotas } from "./nota-visual";

/** Cómo se ve cada familia: luz de fondo, una frase y sus ingredientes (del protagonista al detalle). */
const ESCENAS: Record<string, { luz: string; frase: string; fotos: readonly string[] }> = {
  floral: { luz: "#f0ddd6", frase: "Pétalos recién abiertos, de lo luminoso a lo envolvente.", fotos: ["peonia-1", "flor-blanca-1", "flor-blanca-2"] },
  gourmand: { luz: "#efdcc0", frase: "Postre, crema y vainilla. Calidez que se antoja.", fotos: ["vainilla-1", "caramelo-1", "cacao-1"] },
  ambar: { luz: "#ecd3b0", frase: "Resina tibia, profunda y dorada. También se le llama oriental.", fotos: ["ambar-1", "ambar-2", "miel-1"] },
  amaderado: { luz: "#e6d8c5", frase: "Maderas secas, tierra y musgo. Serenidad con carácter.", fotos: ["sandalo-1", "pachuli-1", "sandalo-2"] },
  especiado: { luz: "#ead2c0", frase: "Pimienta, canela y cardamomo. Un pulso que despierta.", fotos: ["canela-1", "anis-1", "pimienta-1"] },
  aromatico: { luz: "#e0e0d3", frase: "Lavanda, romero y hojas verdes. Limpio, clásico y fresco.", fotos: ["lavanda-1", "romero-1", "hojas-1"] },
  frutal: { luz: "#f3d9c6", frase: "Fruta madura y jugosa, del durazno al trópico.", fotos: ["durazno-1", "tropical-1", "durazno-2"] },
  citrico: { luz: "#f0e2bd", frase: "Cáscara de limón y mandarina. Energía inmediata.", fotos: ["citricos-1", "citricos-2", "menta-1"] },
  acuatico: { luz: "#d9e4e4", frase: "Brisa, sal y agua fría. Aire abierto.", fotos: ["agua-1", "hielo-1", "agua-2"] },
  atalcado: { luz: "#e6dfe6", frase: "Talco, iris y piel limpia. Suavidad que se queda cerca.", fotos: ["iris-1", "polvo-1", "algodon-1"] },
  cuero: { luz: "#dccab6", frase: "Piel curtida, hoja seca y humo. Presencia.", fotos: ["cuero-1", "tabaco-1", "ambar-2"] },
};
const INGREDIENTES = "/assets/img/ingredientes/";

type Opciones = ReturnType<typeof opcionesDeFamilia>;

export interface EstadoAromas {
  filtros: Filtros;
  /** cuántos perfumes tendría cada familia y cada sensación */
  familias: Record<string, number>;
  sensaciones: Record<string, number>;
  opciones: (familia: string) => Opciones;
  /** las notas que distinguen a la familia, de sus perfumes reales */
  notas: (familia: string) => string[];
}

export interface AccionesAromas {
  elegir: (familia: string) => void;
  afinar: (familia: string, subfamilia: string) => void;
  combinar: (familia: string, otra: string) => void;
  sentir: (sensacion: string) => void;
  verPerfumes: (familia: string) => void;
}

const perfumes = (n: number) => (n === 1 ? "1 perfume" : `${n} perfumes`);

function chip(nombre: string, clave: string, alTocar: () => void): HTMLButtonElement {
  return h("button", { type: "button", clase: "aroma-chip", "aria-pressed": "false", dataset: { clave }, al: { click: alTocar } }, nombre, h("small"));
}

function actualizarChip(b: HTMLButtonElement, n: number, activo: boolean) {
  b.setAttribute("aria-pressed", String(activo));
  b.disabled = n === 0 && !activo;
  b.querySelector("small")!.textContent = String(n);
}

export function iniciarAromas(partes: { sensaciones: HTMLElement; indice: HTMLElement; escena: HTMLElement }, acc: AccionesAromas) {
  const { sensaciones, indice, escena } = partes;

  const chipsSensacion = SENSACIONES.map((s) => chip(s.nombre, s.clave, () => acc.sentir(s.clave)));
  sensaciones.append(...chipsSensacion);

  const botones = FAMILIAS.map((f) =>
    h("button", { type: "button", "aria-pressed": "false", dataset: { familia: f.clave }, al: { click: () => acc.elegir(f.clave) } }, h("span", null, f.nombre), h("small")),
  );
  vaciar(indice, ...botones.map((b) => h("li", null, b)));

  // ---- la escena
  const fotos = h("div", { clase: "aroma-fotos", "aria-hidden": "true" });
  const titulo = h("h3");
  const frase = h("p", { clase: "aroma-frase" });
  const notas = h("div", { clase: "aroma-notas" });
  const afinar = h("div", { clase: "aroma-opciones", role: "group", "aria-label": "Afina" });
  const combinar = h("div", { clase: "aroma-opciones", role: "group", "aria-label": "Combínalo con" });
  const verTexto = document.createTextNode("");
  let vista = "";
  const ver = h("button", { type: "button", clase: "boton boton-oscuro aroma-ver", al: { click: () => acc.verPerfumes(vista) } }, verTexto);
  vaciar(escena, fotos, titulo, frase, h("div", { clase: "aroma-pie" }, notas, h("div", { clase: "aroma-dos" }, afinar, combinar), ver));

  /** Reutiliza los botones que siguen (así no se pierde el foco al tocarlos). */
  function pintarOpciones(caja: HTMLElement, rotulo: string, lista: { clave: string; nombre: string; n: number }[], activa: string | null, alTocar: (clave: string) => void) {
    caja.hidden = lista.length === 0;
    if (caja.dataset.de !== vista) {
      vaciar(caja, h("h4", null, rotulo), h("div", { clase: "aroma-fila" }));
      caja.dataset.de = vista;
    }
    const fila = caja.querySelector(".aroma-fila")!;
    const hay = new Map([...fila.children].map((b) => [(b as HTMLElement).dataset.clave, b as HTMLButtonElement]));
    lista.forEach((x, i) => {
      const b = hay.get(x.clave) ?? chip(x.nombre, x.clave, () => alTocar(x.clave));
      hay.delete(x.clave);
      actualizarChip(b, x.n, activa === x.clave);
      if (fila.children[i] !== b) fila.insertBefore(b, fila.children[i] ?? null);
    });
    for (const b of hay.values()) b.remove();
  }

  function pintar({ filtros, familias, sensaciones: nSensaciones, opciones, notas: notasDe }: EstadoAromas) {
    chipsSensacion.forEach((b, i) => {
      const clave = SENSACIONES[i]!.clave;
      actualizarChip(b, nSensaciones[clave] ?? 0, filtros.sensacion === clave);
    });
    botones.forEach((b, i) => {
      const { clave } = FAMILIAS[i]!;
      const n = familias[clave] ?? 0;
      const activa = filtros.aromas.includes(clave);
      b.setAttribute("aria-pressed", String(activa));
      b.setAttribute("aria-label", `${FAMILIAS[i]!.nombre}, ${perfumes(n)}`);
      b.classList.toggle("vacia", n === 0 && !activa);
      b.querySelector("small")!.textContent = String(n);
    });

    // la escena sigue a la última familia elegida; sin elegir, conserva la que se veía
    const actual = filtros.aromas.includes(vista) ? vista : (filtros.aromas.at(-1) ?? (vista || FAMILIAS[0]!.clave));
    const familia = familiaPorClave(actual)!;
    if (actual !== vista) {
      const e = ESCENAS[actual]!;
      vista = actual;
      escena.style.setProperty("--luz", e.luz);
      titulo.textContent = familia.nombre;
      frase.textContent = e.frase;
      const galeria = galeriaDeNotas(notasDe(actual));
      notas.hidden = !galeria;
      vaciar(notas, h("h4", null, "Notas que vas a encontrar"), galeria);
      vaciar(
        fotos,
        ...e.fotos.map((f) =>
          h("img", { src: `${INGREDIENTES}${f}-m.webp`, srcset: `${INGREDIENTES}${f}-m.webp 320w, ${INGREDIENTES}${f}.webp 560w`, sizes: "(max-width:620px) 54vw, 400px", alt: "", loading: "lazy", decoding: "async" }),
        ),
      );
    }
    const varias = filtros.aromas.length > 1;
    const o = opciones(actual);
    pintarOpciones(afinar, "Afina", o.subfamilias, varias ? null : filtros.subfamilia, (s) => acc.afinar(vista, s));
    pintarOpciones(combinar, "Combínalo con", o.combinaciones, varias ? null : filtros.con, (c) => acc.combinar(vista, c));
    verTexto.data = `Ver ${perfumes(o.n)}`;
    ver.disabled = o.n === 0;
  }

  /** En teléfono el índice se desliza: deja a la vista la familia elegida. */
  function acercar(clave: string) {
    const b = botones.find((x) => x.dataset.familia === clave);
    if (b && indice.scrollWidth > indice.clientWidth)
      indice.scrollTo({ left: b.offsetLeft - indice.offsetLeft - 18, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  return { pintar, acercar };
}
