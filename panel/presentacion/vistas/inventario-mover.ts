/**
 * Pestaña "Alta · Baja · Cambio" de Precios e inventario: un solo
 * formulario con tres botones arriba para elegir qué haces.
 *   Alta: entran piezas · Baja: salen piezas · Cambio: contaste y no cuadra.
 * Un paso a la vez: 1) qué perfume, 2) cuántas, 3) por qué. Abajo siempre
 * se ve con cuántas piezas vas a quedar antes de guardar. El perfume
 * elegido se conserva al cambiar entre Alta, Baja y Cambio.
 *
 * También vive aquí el editor para corregir una alta o baja, que se abre
 * desde el Historial.
 */
import type { MovimientoExistencia, NuevoMovimientoExistencia } from "../../../compartido/tipos";
import type { ModoMovimiento } from "../../negocio/navegacion";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { esDeSesion, mensajeDe, ErrorDeValidacion } from "../../negocio/errores";
import {
  RAZONES_ALTA,
  RAZONES_BAJA,
  fmtCambio,
  piezasDespues,
  piezasEfectivas,
  type MovimientoConPerfume,
} from "../../negocio/inventario-movimientos";
import { crearBuscador } from "../buscador";
import { estado, recargar, servicios } from "../estado";
import { avisar, conBotonOcupado, h, marcarErrores, vaciar } from "../ui";
import { miniatura } from "./catalogo";

const piezasTxt = (n: number) => `${n} ${n === 1 ? "pieza" : "piezas"}`;
const tengoTxt = (n: number | null) => (n === null ? "Sobre pedido (no llevas inventario)" : piezasTxt(n));

/** La presentación con lo que tiene HOY (el catálogo se recarga tras cada movimiento). */
function presentacion(id: number): PresentacionElegible | null {
  return opcionesDePerfume(estado.perfumes).find((o) => o.dato.presentacionId === id)?.dato ?? null;
}

function paso(numero: number, titulo: string, ...hijos: (HTMLElement | null)[]): HTMLElement {
  return h("section", { clase: "inv-paso" }, h("h2", { clase: "inv-paso-titulo" }, h("span", { clase: "inv-paso-numero" }, String(numero)), titulo), ...hijos);
}

function errorDe(e: unknown, alSesionVencida: () => void, raiz?: HTMLElement) {
  if (e instanceof ErrorDeValidacion && raiz) {
    marcarErrores(raiz, e.problemas);
    avisar(e.problemas[0]?.mensaje ?? "Revisa los datos.", "error");
    return;
  }
  avisar(mensajeDe(e), "error");
  if (esDeSesion(e)) alSesionVencida();
}

/** Buscador de perfume + tarjeta "Ahora tienes". */
function elegirPerfume(opciones: {
  placeholder: string;
  soloConPiezas?: boolean;
  inicial: number | null;
  alCambiar: (p: PresentacionElegible | null) => void;
}) {
  const ahora = h("div", { clase: "inv-ahora", hidden: true });
  const busca = crearBuscador<PresentacionElegible>({
    placeholder: opciones.placeholder,
    fuente: () => opcionesDePerfume(estado.perfumes).filter((o) => !opciones.soloConPiezas || (o.dato.existencia ?? 0) > 0),
    foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
    sinResultados: opciones.soloConPiezas ? "No hay piezas de ese perfume. Solo salen los que tienen piezas." : "No está en el catálogo.",
    limite: 60,
    alElegir: (o) => pintar(o?.dato ?? null),
  });
  function pintar(p: PresentacionElegible | null) {
    ahora.hidden = !p;
    if (p) {
      vaciar(
        ahora,
        h("span", { clase: "inv-ahora-texto" }, "Ahora tienes"),
        h("strong", { clase: `inv-ahora-valor${p.existencia === null ? " tenue" : ""}` }, tengoTxt(p.existencia)),
      );
    }
    opciones.alCambiar(p);
  }
  function elegirId(id: number | null) {
    const o = id === null ? null : opcionesDePerfume(estado.perfumes).find((x) => x.dato.presentacionId === id) ?? null;
    busca.elegir(o);
    if (!o) busca.entrada.value = "";
  }
  const elemento = h("div", { clase: "campo", dataset: { campo: "perfume" } }, busca.elemento, h("p", { clase: "campo-error" }), ahora);
  if (opciones.inicial !== null) setTimeout(() => elegirId(opciones.inicial), 0);
  return { elemento, elegirId, enfocar: () => busca.enfocar(), refrescar: () => pintar(busca.elegido() ? presentacion(busca.elegido()!.dato.presentacionId) : null) };
}

/** − [ 1 ] + y atajos 1 · 2 · 3 · 5 · 10. */
function selectorCantidad(alCambiar: () => void) {
  let tope: number | null = null;
  const entrada = h("input", { type: "text", inputmode: "numeric", value: "1", clase: "inv-cantidad-entrada", "aria-label": "Cuántas piezas" });
  const leer = () => {
    const v = entrada.value.trim();
    return /^\d+$/.test(v) ? Number(v) : null;
  };
  const poner = (n: number) => {
    const max = tope ?? 10_000;
    entrada.value = String(Math.max(1, Math.min(max, n)));
    alCambiar();
  };
  entrada.addEventListener("input", alCambiar);
  entrada.addEventListener("focus", () => entrada.select());
  const elemento = h(
    "div",
    { clase: "campo", dataset: { campo: "piezas" } },
    h(
      "div",
      { clase: "inv-cantidad" },
      h("button", { type: "button", clase: "inv-cantidad-boton", "aria-label": "Una menos", al: { click: () => poner((leer() ?? 1) - 1) } }, "−"),
      entrada,
      h("button", { type: "button", clase: "inv-cantidad-boton", "aria-label": "Una más", al: { click: () => poner((leer() ?? 0) + 1) } }, "+"),
      h("div", { clase: "chips-pago inv-atajos" }, ...[1, 2, 3, 5, 10].map((n) => h("button", { type: "button", clase: "chip-pago", al: { click: () => poner(n) } }, String(n)))),
    ),
    h("p", { clase: "campo-error" }),
  );
  return { elemento, leer, poner, ponerTope: (t: number | null) => (tope = t) };
}

function selectorRazon(razones: { clave: string; texto: string }[], alCambiar: () => void) {
  let elegida: string | null = null;
  const chips = h("div", { clase: "chips-forma inv-razones", role: "radiogroup" });
  const pintar = () =>
    vaciar(
      chips,
      ...razones.map((r) =>
        h(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": String(elegida === r.clave),
            clase: `chip-forma${elegida === r.clave ? " elegida" : ""}`,
            al: { click: () => { elegida = r.clave; pintar(); alCambiar(); } },
          },
          r.texto,
        ),
      ),
    );
  pintar();
  return { elemento: h("div", { clase: "campo", dataset: { campo: "razon" } }, chips, h("p", { clase: "campo-error" })), valor: () => elegida };
}

function campoNota(placeholder: string) {
  const entrada = h("input", { type: "text", maxlength: 300, placeholder, "aria-label": "Nota (opcional)" });
  return { elemento: h("div", { clase: "campo", dataset: { campo: "nota" } }, h("label", null, "Nota (opcional)"), entrada, h("p", { clase: "campo-error" })), entrada };
}

/** Recuadro de "Listo" con Deshacer (solo si se guardó con la 032). */
function resultado(caja: HTMLElement, texto: string, deshacer: (() => Promise<void>) | null) {
  const boton = deshacer
    ? h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "Deshacer")
    : null;
  boton?.addEventListener("click", () =>
    void conBotonOcupado(boton, "Deshaciendo…", deshacer!).then(() => vaciar(caja), () => {}),
  );
  vaciar(caja, h("div", { clase: "inv-listo", role: "status" }, h("p", null, "✓ ", texto), boton));
}

// ------------------------------------------------------------ Alta y Baja
function formularioAltaBaja(tipo: "alta" | "baja", inicial: number | null, alSesionVencida: () => void, alElegir: (id: number | null) => void): HTMLElement {
  const alta = tipo === "alta";
  let elegido: PresentacionElegible | null = null;
  const listo = h("div", { clase: "inv-listo-caja" });
  const vistaPrevia = h("p", { clase: "inv-previa" });
  const guardar = h("button", { type: "submit", clase: `boton ${alta ? "boton-primario" : "boton-peligro"} inv-guardar` });

  const cantidad = selectorCantidad(() => actualizar());
  const razon = selectorRazon(alta ? RAZONES_ALTA : RAZONES_BAJA, () => actualizar());
  const nota = campoNota(alta ? "Ej.: me lo cambió un cliente por otro" : "Ej.: se cayó en el tianguis");
  const perfume = elegirPerfume({
    placeholder: alta ? "¿Qué perfume entra? khamrah, asad, 9pm…" : "¿Qué perfume sale? Solo salen los que tienes",
    soloConPiezas: !alta,
    inicial,
    alCambiar: (p) => {
      elegido = p;
      alElegir(p?.presentacionId ?? null);
      cantidad.ponerTope(!alta && p ? Math.max(1, p.existencia ?? 1) : null);
      actualizar();
    },
  });

  function actualizar() {
    const n = cantidad.leer();
    guardar.textContent = n ? `${alta ? "Dar de alta" : "Dar de baja"} ${piezasTxt(n)}` : alta ? "Dar de alta" : "Dar de baja";
    if (!elegido) {
      vistaPrevia.textContent = "Elige un perfume para ver con cuántas piezas quedas.";
      vistaPrevia.className = "inv-previa";
      return;
    }
    const queda = piezasDespues(elegido.existencia, tipo, n);
    const mal = queda !== null && queda < 0;
    vistaPrevia.className = `inv-previa${mal ? " mal" : ""}`;
    vistaPrevia.textContent = mal
      ? `Solo tienes ${piezasTxt(elegido.existencia ?? 0)}.`
      : `${elegido.marca} ${elegido.nombre} ${elegido.ml} ml: ${tengoTxt(elegido.existencia)} → quedas con ${piezasTxt(queda ?? 0)}`;
  }

  const form: HTMLFormElement = h(
    "form",
    {
      clase: "inv-formulario",
      novalidate: true,
      al: {
        submit: (e) => {
          e.preventDefault();
          void enviar();
        },
      },
    },
    h(
      "p",
      { clase: "panel-ayuda" },
      alta
        ? "Para sumar piezas que entran sin ser una compra. ¿Lo compraste? Mejor regístralo en Compras, así se guarda lo que te costó."
        : "Para restar piezas que salen sin venderse. Las ventas ya se descuentan solas: no las des de baja aquí.",
      alta ? h("a", { href: "#/compras/mercancia", clase: "inv-enlace" }, " Ir a Compras →") : null,
    ),
    listo,
    paso(1, alta ? "¿Qué perfume entra?" : "¿Qué perfume sale?", perfume.elemento),
    paso(2, "¿Cuántas piezas?", cantidad.elemento),
    paso(3, alta ? "¿Por qué entra?" : "¿Por qué sale?", razon.elemento, nota.elemento),
    h("div", { clase: "inv-pie" }, vistaPrevia, guardar),
  );

  async function enviar() {
    marcarErrores(form, []);
    const m: NuevoMovimientoExistencia = {
      presentacionId: elegido?.presentacionId ?? 0,
      tipo,
      piezas: cantidad.leer(),
      razon: razon.valor(),
      nota: nota.entrada.value,
    };
    const antes = elegido;
    try {
      const r = await conBotonOcupado(guardar, "Guardando…", async () => {
        const r = await servicios.inventario.mover(m, antes?.existencia ?? null);
        await recargar();
        return r;
      });
      const nombre = `${antes!.marca} ${antes!.nombre} ${antes!.ml} ml`;
      avisar(r.conMotivo ? "Guardado." : "Guardado. El motivo se guardará cuando pegues la actualización 032 en Supabase.", "exito");
      resultado(
        listo,
        `${alta ? "Alta" : "Baja"} de ${piezasTxt(m.piezas!)}: ${nombre} ahora tiene ${piezasTxt(r.queda ?? 0)}.`,
        r.id !== null
          ? async () => {
              try {
                await servicios.inventario.corregir(r.id!, 0, "Deshecho al momento");
                await recargar();
                avisar("Deshecho. Queda en el historial como corrección.", "exito");
                perfume.refrescar();
              } catch (e) {
                errorDe(e, alSesionVencida);
                throw e;
              }
            }
          : null,
      );
      // listo para el siguiente
      perfume.elegirId(null);
      nota.entrada.value = "";
      cantidad.poner(1);
      perfume.enfocar();
    } catch (e) {
      errorDe(e, alSesionVencida, form);
    }
  }

  actualizar();
  return form;
}

// ------------------------------------------------------------ un solo formulario
/** el último perfume elegido, para no volver a buscarlo al cambiar de Alta a Baja o Cambio */
let ultimoPerfume: number | null = null;

const MODOS: [ModoMovimiento, string, string, string][] = [
  ["alta", "＋", "Alta", "Entran piezas"],
  ["baja", "−", "Baja", "Salen piezas"],
  ["cambio", "=", "Cambio", "Contaste y no cuadra"],
];

export function seccionMover(modo: ModoMovimiento, inicial: number | null, alSesionVencida: () => void): HTMLElement {
  const desde = inicial ?? ultimoPerfume;
  const selector = h(
    "div",
    { clase: "inv-modos", role: "tablist", "aria-label": "Qué quieres hacer" },
    ...MODOS.map(([m, signo, titulo, ayuda]) =>
      h(
        "a",
        {
          href: `#/inventario/${m}${desde ? `/${desde}` : ""}`,
          role: "tab",
          clase: `inv-modo inv-modo-${m}${modo === m ? " activo" : ""}`,
          "aria-selected": String(modo === m),
        },
        h("span", { clase: "inv-modo-signo", "aria-hidden": "true" }, signo),
        h("span", { clase: "inv-modo-texto" }, h("strong", null, titulo), h("small", null, ayuda)),
      ),
    ),
  );
  // los enlaces llevan el perfume elegido en ese momento
  const alElegir = (id: number | null) => {
    ultimoPerfume = id;
    selector.querySelectorAll<HTMLAnchorElement>("a.inv-modo").forEach((a, i) => (a.href = `#/inventario/${MODOS[i]![0]}${id ? `/${id}` : ""}`));
  };
  const formulario = modo === "cambio" ? formularioFijar(desde, alSesionVencida, alElegir) : formularioAltaBaja(modo, desde, alSesionVencida, alElegir);
  return h("div", { clase: "inv-mover" }, selector, formulario);
}

function formularioFijar(inicial: number | null, alSesionVencida: () => void, alElegir: (id: number | null) => void): HTMLElement {
  let elegido: PresentacionElegible | null = null;
  const listo = h("div", { clase: "inv-listo-caja" });
  const vistaPrevia = h("p", { clase: "inv-previa" });
  const guardar = h("button", { type: "submit", clase: "boton boton-primario inv-guardar" }, "Guardar cantidad");
  const entrada = h("input", { type: "text", inputmode: "numeric", clase: "inv-cantidad-entrada inv-cantidad-sola", placeholder: "0", "aria-label": "Cuántas tienes de verdad" });
  const sobrePedido = h("input", { type: "checkbox" });
  const nota = campoNota("Ej.: conteo del domingo");
  const perfume = elegirPerfume({
    placeholder: "¿De qué perfume? khamrah, asad, 9pm…",
    inicial,
    alCambiar: (p) => {
      elegido = p;
      alElegir(p?.presentacionId ?? null);
      if (p) {
        entrada.value = p.existencia === null ? "" : String(p.existencia);
        sobrePedido.checked = false;
      }
      actualizar();
    },
  });
  entrada.addEventListener("input", () => { sobrePedido.checked = false; actualizar(); });
  entrada.addEventListener("focus", () => entrada.select());
  sobrePedido.addEventListener("change", actualizar);

  const leer = (): number | null | "mal" => {
    if (sobrePedido.checked) return null;
    const v = entrada.value.trim();
    return /^\d+$/.test(v) ? Number(v) : "mal";
  };

  function actualizar() {
    entrada.disabled = sobrePedido.checked;
    if (!elegido) {
      vistaPrevia.className = "inv-previa";
      vistaPrevia.textContent = "Elige un perfume para ver cuántas tiene ahora.";
      return;
    }
    const nuevo = leer();
    if (nuevo === "mal") {
      vistaPrevia.className = "inv-previa";
      vistaPrevia.textContent = "Escribe cuántas piezas tienes de verdad (0 si no te queda ninguna).";
      return;
    }
    const antes = elegido.existencia;
    const diferencia = (nuevo ?? 0) - (antes ?? 0);
    vistaPrevia.className = "inv-previa";
    vistaPrevia.textContent =
      nuevo === antes
        ? "Es lo mismo que ya tienes: no hay nada que cambiar."
        : nuevo === null
        ? `Dejas de llevar inventario de este perfume (se vende sobre pedido). Antes: ${tengoTxt(antes)}.`
        : `Antes: ${tengoTxt(antes)} → ahora ${piezasTxt(nuevo)} (${fmtCambio(diferencia)})`;
  }

  const form: HTMLFormElement = h(
    "form",
    { clase: "inv-formulario", novalidate: true, al: { submit: (e) => { e.preventDefault(); void enviar(); } } },
    h("p", { clase: "panel-ayuda" }, "Contaste y el número del panel no cuadra: escribe cuántas tienes de verdad. La diferencia queda en el historial."),
    paso(1, "¿De qué perfume?", perfume.elemento),
    paso(
      2,
      "¿Cuántas tienes de verdad?",
      h("div", { clase: "campo", dataset: { campo: "piezas" } }, entrada, h("p", { clase: "campo-error" })),
      h("label", { clase: "inv-casilla" }, sobrePedido, " No llevo inventario de este perfume (se vende sobre pedido)"),
      nota.elemento,
    ),
    h("div", { clase: "inv-pie" }, vistaPrevia, guardar),
  );
  form.insertBefore(listo, form.children[1] ?? null);

  async function enviar() {
    marcarErrores(form, []);
    const nuevo = leer();
    if (nuevo === "mal") {
      marcarErrores(form, [{ campo: "piezas", mensaje: "Escribe cuántas piezas tienes (0 o más)." }]);
      return;
    }
    if (elegido && nuevo === elegido.existencia) {
      avisar("Es lo mismo que ya tienes.", "info");
      return;
    }
    const antes = elegido;
    try {
      const r = await conBotonOcupado(guardar, "Guardando…", async () => {
        const r = await servicios.inventario.mover({ presentacionId: antes?.presentacionId ?? 0, tipo: "ajuste", piezas: nuevo, razon: null, nota: nota.entrada.value }, antes?.existencia ?? null);
        await recargar();
        return r;
      });
      avisar("Cantidad guardada.", "exito");
      resultado(listo, `${antes!.marca} ${antes!.nombre} ${antes!.ml} ml: ${r.queda === null ? "ahora es sobre pedido" : `ahora tiene ${piezasTxt(r.queda)}`}.`, null);
      perfume.elegirId(null);
      entrada.value = "";
      nota.entrada.value = "";
      perfume.enfocar();
    } catch (e) {
      errorDe(e, alSesionVencida, form);
    }
  }

  actualizar();
  return form;
}

/**
 * Corregir una alta o baja: ¿cuántas eran en realidad? (0 = no debió
 * registrarse). Queda un movimiento de corrección; el original se queda.
 */
export function editorCorreccion(m: MovimientoConPerfume, todos: MovimientoExistencia[], alTerminar: (guardado: boolean) => void, alSesionVencida: () => void): HTMLElement {
  const actuales = piezasEfectivas(m, todos);
  const entrada = h("input", { type: "text", inputmode: "numeric", value: String(actuales), clase: "inv-cantidad-entrada inv-cantidad-sola", "aria-label": "Cuántas eran en realidad" });
  const nota = h("input", { type: "text", maxlength: 300, placeholder: "¿Qué pasó? (opcional)", "aria-label": "Nota" });
  const guardar = h("button", { type: "submit", clase: "boton boton-primario boton-chico" }, "Guardar corrección");
  const error = h("p", { clase: "campo-error" });
  const form: HTMLFormElement = h(
    "form",
    {
      clase: "inv-corregir",
      novalidate: true,
      al: {
        submit: (e) => {
          e.preventDefault();
          const v = entrada.value.trim();
          if (!/^\d+$/.test(v)) {
            error.textContent = "Escribe un número (0 si no debió registrarse).";
            return;
          }
          void conBotonOcupado(guardar, "Guardando…", async () => {
            try {
              await servicios.inventario.corregir(m.id, Number(v), nota.value);
              await recargar();
              avisar("Corregido. El movimiento de antes se queda en el historial.", "exito");
              alTerminar(true);
            } catch (e) {
              errorDe(e, alSesionVencida);
            }
          });
        },
      },
    },
    h("label", null, `¿Cuántas piezas ${m.motivo === "alta" ? "entraron" : "salieron"} en realidad? Pon 0 si no debió registrarse.`),
    h("div", { clase: "inv-corregir-fila" }, entrada, nota),
    error,
    h(
      "div",
      { clase: "inv-corregir-acciones" },
      h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => alTerminar(false) } }, "Cancelar"),
      guardar,
    ),
  );
  setTimeout(() => entrada.focus(), 0);
  return form;
}
