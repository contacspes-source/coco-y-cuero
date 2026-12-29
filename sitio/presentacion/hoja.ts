/**
 * Hoja lateral (a la derecha en computadora, desde abajo en celular).
 * Usa <dialog>: el navegador se encarga de atrapar el foco, cerrar con
 * Esc y bloquear el fondo, que es lo accesible.
 */
import { h, vaciar } from "../../compartido/dom";
import { entradaParaAtras } from "./atras";
import { icono } from "./iconos";

let dialogo: HTMLDialogElement | null = null;
let alCerrarActual: (() => void) | null = null;
/** Si existe y devuelve false, la hoja no se cierra (p. ej. registro a medias). */
let antesDeCerrarActual: (() => boolean) | null = null;
/**
 * Si existe, decide cómo se cierra (p. ej. la foto regresa volando a su
 * tarjeta). Recibe la función que cierra en seco; devuelve false si no
 * pudo hacerlo y entonces se cierra con la salida suave de siempre.
 */
let cerrarConActual: ((cerrarYa: () => void) => boolean) | null = null;

let reloj: number | undefined;
const SALIDA_MS = 220;

/**
 * Cierra con una salida suave (se desliza y se desvanece). Si mientras
 * sale se abre otra hoja, abrirHoja cancela el cierre.
 */
function cerrarSuave(d: HTMLDialogElement) {
  if (!d.open || d.classList.contains("cerrando")) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    d.close();
    return;
  }
  d.classList.add("cerrando");
  reloj = window.setTimeout(() => {
    reloj = undefined;
    d.classList.remove("cerrando");
    d.close();
  }, SALIDA_MS);
}

/** Cerrar respetando la guarda (Esc, fondo, ×, botón Atrás). Devuelve false si la guarda no dejó. */
function intentarCerrar(): boolean {
  if (!dialogo?.open) return true;
  if (antesDeCerrarActual && !antesDeCerrarActual()) return false;
  const d = dialogo;
  if (cerrarConActual && !d.classList.contains("cerrando") && cerrarConActual(() => d.close())) return true;
  cerrarSuave(d);
  return true;
}

export interface Hoja {
  cuerpo: HTMLElement;
  cerrar: () => void;
  /** reemplaza el contenido sin cerrar ni volver a animar */
  pintar: (...nodos: Node[]) => void;
}

export function abrirHoja(opciones: {
  etiqueta: string;
  clase?: string;
  alCerrar?: () => void;
  /** devuelve false para no cerrar (se puede preguntar antes con un confirm) */
  antesDeCerrar?: () => boolean;
  /** cierre especial (ver cerrarConActual); false = cierre normal */
  cerrarCon?: (cerrarYa: () => void) => boolean;
  /** la pantalla ya puso su propia dirección en el historial (un perfume) */
  conDireccion?: boolean;
}): Hoja {
  if (!dialogo) {
    const nuevo = h("dialog", { clase: "hoja" });
    dialogo = nuevo;
    nuevo.addEventListener("close", () => {
      const fn = alCerrarActual;
      alCerrarActual = null;
      document.documentElement.classList.remove("con-hoja");
      fn?.();
    });
    // clic en el fondo oscuro cierra (si la guarda lo permite)
    nuevo.addEventListener("click", (e) => {
      if (e.target === nuevo) intentarCerrar();
    });
    // Esc: el navegador cerraría solo; pasa por la guarda
    nuevo.addEventListener("cancel", (e) => {
      e.preventDefault();
      intentarCerrar();
    });
    document.body.append(nuevo);
  }
  const d = dialogo;
  // si iba saliendo, se queda: la nueva hoja la reemplaza
  if (reloj !== undefined) {
    clearTimeout(reloj);
    reloj = undefined;
  }
  const yaAbierta = d.open;
  // si ya había una abierta, se avisa a su dueño que se reemplazó
  const anterior = alCerrarActual;
  alCerrarActual = null;
  antesDeCerrarActual = null;
  if (d.open) anterior?.();

  // el foco inicial va al contenido, no al botón de cerrar
  const cuerpo = h("div", { clase: "hoja-cuerpo", tabindex: -1, autofocus: true });
  // si reemplaza a otra hoja abierta (otro perfume), el contenido entra suave
  if (yaAbierta) cuerpo.classList.add("cambio");
  const cerrar = () => {
    antesDeCerrarActual = null; // cierre pedido por la propia pantalla
    if (reloj !== undefined) clearTimeout(reloj);
    reloj = undefined;
    d.close();
  };
  // si ya estaba abierta sin su animación de entrada, se queda así (si no,
  // al cambiar de clase la entrada se repetiría con la hoja ya abierta)
  const sinEntrada = yaAbierta && d.classList.contains("sin-entrada");
  d.className = `hoja ${opciones.clase ?? ""}${sinEntrada ? " sin-entrada" : ""}`.trim();
  d.setAttribute("aria-label", opciones.etiqueta);
  vaciar(
    d,
    h("button", { clase: "hoja-cerrar", type: "button", "aria-label": "Cerrar", al: { click: intentarCerrar } }, icono("cerrar")),
    cuerpo,
  );
  alCerrarActual = opciones.alCerrar ?? null;
  antesDeCerrarActual = opciones.antesDeCerrar ?? null;
  cerrarConActual = opciones.cerrarCon ?? null;
  if (!d.open) {
    if (!opciones.conDireccion) entradaParaAtras();
    d.showModal();
    document.documentElement.classList.add("con-hoja");
  }
  d.scrollTop = 0;
  // la primera pintura llega con la hoja; las siguientes (pasos dentro de
  // la misma hoja) entran con un desvanecido corto
  let primera = true;
  const pintar = (...n: Node[]) => {
    vaciar(cuerpo, ...n);
    d.scrollTop = 0;
    if (primera) {
      primera = false;
      return;
    }
    cuerpo.classList.remove("cambio");
    void cuerpo.offsetWidth; // reinicia la animación
    cuerpo.classList.add("cambio");
  };
  return { cuerpo, cerrar, pintar };
}

/** Cierra la hoja abierta; si tiene guarda (registro a medias), pregunta antes. Devuelve false si se quedó abierta. */
export function cerrarHoja(): boolean {
  return intentarCerrar();
}

/** Pone (o quita, con null) la guarda de la hoja abierta. */
export function guardaDeCierre(fn: (() => boolean) | null): void {
  antesDeCerrarActual = fn;
}

export const hojaAbierta = () => Boolean(dialogo?.open);
