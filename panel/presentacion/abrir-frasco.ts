/**
 * "Abrir frasco" para decants: uno nuevo del inventario (sale una pieza)
 * o uno de tu colección (con los ml que le quedan o sin medir).
 * Se usa en Decants → Vender y en Decants → Mi colección.
 */
import type { FrascoDecant } from "../../compartido/tipos";
import type { PresentacionElegible } from "../negocio/busqueda";
import { capacidadFrasco, nivelFrasco } from "../negocio/decants";
import { esDeSesion, mensajeDe } from "../negocio/errores";
import { servicios } from "./estado";
import { avisar, conBotonOcupado, fmtPesos, h } from "./ui";

const leer = (v: string) => (v.trim() === "" ? Number.NaN : Number(v.replace(",", ".")));

export function formularioAbrirFrasco(
  p: PresentacionElegible,
  alSesionVencida: () => void,
  alAbrir: () => Promise<void>,
  op: { deColeccion?: boolean; titulo?: string } = {},
): HTMLElement {
  // un perfume oculto en la página casi siempre es de tu colección
  let deColeccion = op.deColeccion ?? !p.publicado;
  const sinMedir = h("input", { type: "checkbox", checked: true });
  const filaSinMedir = h("label", { clase: "casilla" }, sinMedir, " No sé cuántos ml le quedan: contar lo vendido hasta que se acabe");
  const ml = h("input", { type: "number", min: 1, step: 1, inputmode: "decimal", value: String(p.ml) });
  const costo = h("input", { type: "number", min: 0, step: 10, inputmode: "decimal", value: p.costo === null ? "" : String(p.costo) });
  const ayudaCosto = h("p", { clase: "campo-ayuda" });
  const nuevo = h("button", { type: "button", clase: "chip-forma" }, "Frasco nuevo");
  const coleccion = h("button", { type: "button", clase: "chip-forma" }, "De mi colección");
  const explica = h("p", { clase: "campo-ayuda" });
  const boton = h("button", { type: "button", clase: "boton boton-primario boton-chico" }, "Abrir frasco");
  const err = h("p", { clase: "campo-error", role: "alert" });

  const pintarModo = () => {
    nuevo.classList.toggle("elegida", !deColeccion);
    coleccion.classList.toggle("elegida", deColeccion);
    filaSinMedir.hidden = !deColeccion;
    const ciego = deColeccion && sinMedir.checked;
    campos.hidden = ciego;
    explica.textContent = ciego
      ? `No sale del inventario y no frena las ventas: suma los ml que vendes hasta que lo marques "Se acabó". Cada decant carga su costo por ml del catálogo${p.costo === null ? "" : ` (${fmtPesos(Math.round((p.costo / p.ml) * 100) / 100)} por ml)`}.`
      : deColeccion
      ? "No sale del inventario. Escribe cuántos ml calculas que le quedan."
      : p.existencia == null
        ? "Frasco completo. No llevas inventario de este perfume, así que no se descuenta nada."
        : `Frasco completo: sale 1 pieza del inventario (tienes ${p.existencia}).`;
    ml.previousElementSibling!.textContent = deColeccion ? "¿Cuántos ml le quedan?" : "ml del frasco";
    if (!deColeccion) ml.value = String(p.ml);
    pintarCosto();
  };
  const pintarCosto = () => {
    // de tu colección: el costo es la parte que le queda (costo × ml que quedan ÷ ml del frasco)
    if (p.costo !== null) costo.value = String(Math.round((p.costo * (deColeccion ? (Number(ml.value) || 0) / p.ml : 1)) * 100) / 100);
    ayudaCosto.textContent = deColeccion ? "Lo que vale lo que le queda (se calcula del costo del catálogo)." : "Lo que te costó el frasco completo.";
  };
  nuevo.addEventListener("click", () => { deColeccion = false; pintarModo(); });
  coleccion.addEventListener("click", () => { deColeccion = true; ml.value = ""; pintarModo(); if (!sinMedir.checked) ml.focus(); });
  sinMedir.addEventListener("change", () => { pintarModo(); if (!sinMedir.checked) ml.focus(); });
  ml.addEventListener("input", () => { if (deColeccion) pintarCosto(); });
  boton.addEventListener("click", () =>
    void conBotonOcupado(boton, "Abriendo…", async () => {
      err.textContent = "";
      try {
        await servicios.decants.abrirFrasco(p.presentacionId, leer(ml.value), costo.value === "" ? 0 : leer(costo.value), !deColeccion, deColeccion && sinMedir.checked);
        avisar(deColeccion ? "Frasco de tu colección listo para decants." : "Frasco abierto.", "exito");
        await alAbrir();
      } catch (e) {
        err.textContent = mensajeDe(e);
        if (esDeSesion(e)) alSesionVencida();
      }
    }),
  );
  const campos = h(
    "div",
    { clase: "campos-2" },
    h("div", { clase: "campo" }, h("label", null, "ml del frasco"), ml),
    h("div", { clase: "campo" }, h("label", null, "Costo"), costo, ayudaCosto),
  );
  const caja = h(
    "div",
    { clase: "decant-abrir" },
    h("p", null, h("strong", null, op.titulo ?? "No hay frasco abierto de este perfume."), " ¿De dónde salen los decants?"),
    h("div", { clase: "chips-forma" }, nuevo, coleccion),
    filaSinMedir,
    explica,
    campos,
    err,
    boton,
  );
  if (deColeccion) ml.value = "";
  pintarModo();
  return caja;
}

/** Barra de cuánto le queda al frasco. */
export function barraFrasco(f: FrascoDecant, mlBotella?: number | null): HTMLElement {
  const nivel = nivelFrasco(f, mlBotella);
  const lleno = h("span");
  lleno.style.width = `${Math.round(nivel * 100)}%`; // CSSOM: la CSP no deja style="…"
  return h(
    "div",
    { clase: `decant-barra${nivel < 0.15 ? " poco" : ""}`, role: "meter", "aria-valuemin": "0", "aria-valuemax": String(capacidadFrasco(f, mlBotella)), "aria-valuenow": String(f.mlRestante), "aria-label": "ml que le quedan" },
    lleno,
  );
}
