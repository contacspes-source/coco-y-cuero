/**
 * Conecta el historial del panel con el del navegador, para que "atrás"
 * (botón del navegador, gesto del teléfono o "← …" dentro del panel)
 * regrese a la pantalla anterior de verdad y al mismo lugar de la lista.
 *
 * Cada entrada del navegador guarda su número en history.state; el
 * número dice qué ruta y qué scroll tenía (ver negocio/navegacion.ts).
 */
import {
  guardarScroll,
  historialVacio,
  reemplazarEntrada,
  registrarEntrada,
  rutaAnterior,
  seccionDe,
  tituloDeRuta,
  type Historial,
} from "../negocio/navegacion";
import { estado } from "./estado";
import { h } from "./ui";

const LLAVE = "cyc-panel-historial";

let historial: Historial = leer();
let alReemplazar: () => void = () => {};

function leer(): Historial {
  try {
    const guardado = JSON.parse(sessionStorage.getItem(LLAVE) ?? "null") as Historial | null;
    if (guardado && Array.isArray(guardado.rutas) && Array.isArray(guardado.scroll)) return guardado;
  } catch {
    /* sin sessionStorage (modo privado viejo): se empieza vacío */
  }
  return historialVacio();
}

function guardar() {
  try {
    sessionStorage.setItem(LLAVE, JSON.stringify(historial));
  } catch {
    /* no pasa nada: solo se pierde al recargar */
  }
}

/** El número de la entrada del navegador en la que estás (null = nueva). */
export function numeroDelNavegador(): number | null {
  const n = (history.state as { n?: unknown } | null)?.n;
  return typeof n === "number" ? n : null;
}

export const numeroActual = () => historial.actual;

/**
 * Al abrir el panel: si esta entrada del navegador no es nuestra (abriste
 * el panel en una pestaña que venía de otra página), se empieza de cero
 * para que "← …" nunca te saque del panel.
 */
export function iniciar() {
  if (numeroDelNavegador() === null) {
    historial = historialVacio();
    guardar();
  }
}

/** main.ts dice cómo volver a pintar cuando se reemplaza la ruta. */
export function conectar(repintar: () => void) {
  alReemplazar = repintar;
  history.scrollRestoration = "manual";
}

/**
 * Se llama al entrar a cada ruta. Devuelve si es una entrada nueva y, si
 * regresaste (o avanzaste), el scroll que tenía para dejarte ahí.
 */
export function entrarA(ruta: string): { nueva: boolean; scroll: number } {
  const r = registrarEntrada(historial, numeroDelNavegador(), ruta);
  historial = r.historial;
  if (r.nueva) history.replaceState({ n: r.numero }, "", ruta);
  guardar();
  return { nueva: r.nueva, scroll: r.nueva ? 0 : (historial.scroll[r.numero] ?? 0) };
}

/** Antes de salir de una pantalla: recuerda hasta dónde bajaste. */
export function recordarScroll() {
  historial = guardarScroll(historial, window.scrollY);
  guardar();
}

/**
 * Va a otra ruta sin dejar la actual en el historial (después de guardar
 * una venta o un cliente nuevo: "atrás" no debe regresar al formulario).
 */
export function reemplazar(ruta: string) {
  historial = reemplazarEntrada(historial, ruta);
  history.replaceState({ n: historial.actual }, "", ruta);
  guardar();
  alReemplazar();
}

/**
 * Regresa a la pantalla anterior del panel. Si entraste directo (desde
 * un enlace o recargando), va a `siVieneDeFuera`.
 */
export function volver(siVieneDeFuera: string) {
  if (rutaAnterior(historial)) history.back();
  else reemplazar(siVieneDeFuera);
}

/**
 * Qué sección se marca en el menú. Un perfume abierto desde Inventario
 * o Precios deja marcada esa sección (no "Catálogo").
 */
export function seccionDelMenu(ruta: string): string {
  const anterior = rutaAnterior(historial);
  if (/^#\/perfume\//.test(ruta) && anterior && !/^#\/perfume\//.test(anterior)) return seccionDe(anterior);
  return seccionDe(ruta);
}

/** Texto de "← …": el nombre de la pantalla a la que vas a regresar. */
export function nombreDeRegreso(siVieneDeFuera: string): string {
  const ruta = rutaAnterior(historial) ?? siVieneDeFuera;
  const perfume = /^#\/perfume\/(\d+)$/.exec(ruta);
  if (perfume) {
    const p = estado.perfumes.find((x) => x.id === Number(perfume[1]));
    if (p) return p.nombre;
  }
  const cliente = /^#\/clientes\/(\d+)$/.exec(ruta);
  if (cliente) {
    const c = estado.clientes.find((x) => x.id === Number(cliente[1]));
    if (c) return c.nombre;
  }
  return tituloDeRuta(ruta);
}

/** Enlace "← Inventario" (o la pantalla de la que vienes). */
export function enlaceVolver(siVieneDeFuera: string, clase = "volver"): HTMLAnchorElement {
  const destino = rutaAnterior(historial) ?? siVieneDeFuera;
  return h(
    "a",
    {
      clase,
      href: destino,
      al: {
        click: (e: Event) => {
          e.preventDefault();
          volver(siVieneDeFuera);
        },
      },
    },
    `← ${nombreDeRegreso(siVieneDeFuera)}`,
  );
}

/** Botón "Cancelar" que regresa a donde venías. */
export function botonCancelar(siVieneDeFuera: string, texto = "Cancelar"): HTMLAnchorElement {
  const a = enlaceVolver(siVieneDeFuera, "boton boton-fantasma");
  a.textContent = texto;
  return a;
}

// ------------------------------------------------------------ scroll
let turno = 0;
const cancelar = () => turno++;
for (const ev of ["wheel", "touchstart", "keydown", "mousedown"]) window.addEventListener(ev, cancelar, { passive: true });

/**
 * Deja la página en `y`. Las listas se pintan cuando llegan los datos,
 * así que se reintenta un rato hasta que la página es lo bastante alta.
 * Si tú mueves la pantalla antes, se deja de intentar.
 */
export function irAlScroll(y: number) {
  const mio = ++turno;
  let intentos = 0;
  const paso = () => {
    if (mio !== turno) return;
    window.scrollTo({ top: y });
    if (Math.abs(window.scrollY - y) < 2 || ++intentos > 40) return;
    setTimeout(paso, 100);
  };
  paso();
}
