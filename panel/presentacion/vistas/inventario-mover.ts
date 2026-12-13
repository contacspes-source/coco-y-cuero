/**
 * Pestañas Alta, Baja y Cambio de Precios e inventario. Un paso a la
 * vez: 1) qué perfume, 2) cuántas, 3) por qué. Abajo siempre se ve con
 * cuántas piezas vas a quedar antes de guardar.
 *
 * Cambio tiene dos partes: "Fijar cantidad" (contaste y pones el número
 * exacto) y "Corregir un movimiento" (una alta o baja mal capturada).
 */
import type { MovimientoExistencia, NuevoMovimientoExistencia } from "../../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { esDeSesion, mensajeDe, ErrorDeValidacion } from "../../negocio/errores";
import {
  RAZONES_ALTA,
  RAZONES_BAJA,
  conPerfume,
  correccionesDe,
  fmtCambio,
  piezasDespues,
  piezasEfectivas,
  sePuedeCorregir,
  tituloMovimiento,
  type MovimientoConPerfume,
} from "../../negocio/inventario-movimientos";
import { crearBuscador } from "../buscador";
import { estado, recargar, servicios } from "../estado";
import { avisar, cargando, conBotonOcupado, h, marcarErrores, vaciar } from "../ui";
import { miniatura } from "./catalogo";

const fechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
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
export function formularioAltaBaja(tipo: "alta" | "baja", inicial: number | null, alSesionVencida: () => void): HTMLElement {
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

// ------------------------------------------------------------ Cambio
type ParteCambio = "fijar" | "corregir";
let parteCambio: ParteCambio = "fijar";

export function seccionCambio(inicial: number | null, alSesionVencida: () => void): HTMLElement {
  if (inicial !== null) parteCambio = "fijar";
  const partes = h("div", { clase: "pestanas pestanas-chicas", role: "tablist" });
  const cuerpo = h("div");
  function pintar() {
    vaciar(
      partes,
      ...([
        ["fijar", "Fijar cantidad exacta"],
        ["corregir", "Corregir un movimiento"],
      ] as [ParteCambio, string][]).map(([p, t]) =>
        h(
          "button",
          { type: "button", role: "tab", clase: `pestana${parteCambio === p ? " activa" : ""}`, "aria-selected": String(parteCambio === p), al: { click: () => { parteCambio = p; pintar(); } } },
          t,
        ),
      ),
    );
    vaciar(cuerpo, parteCambio === "fijar" ? formularioFijar(inicial, alSesionVencida) : corregirMovimientos(alSesionVencida));
  }
  pintar();
  return h("div", null, partes, cuerpo);
}

function formularioFijar(inicial: number | null, alSesionVencida: () => void): HTMLElement {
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

let textoCorregir = "";

function corregirMovimientos(alSesionVencida: () => void): HTMLElement {
  const lista = h("div", { clase: "inv-movs", role: "list" });
  let todos: MovimientoExistencia[] = [];
  let abierto: number | null = null;
  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar perfume…",
    "aria-label": "Buscar",
    value: textoCorregir,
    al: { input: () => { textoCorregir = buscador.value; pintar(); } },
  });

  function editor(m: MovimientoConPerfume): HTMLElement {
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
                abierto = null;
                await cargar();
              } catch (e) {
                errorDe(e, alSesionVencida);
              }
            });
          },
        },
      },
      h("label", null, `¿Cuántas piezas ${m.motivo === "alta" ? "entraron" : "salieron"} en realidad? (0 = no debió registrarse)`),
      h("div", { clase: "inv-corregir-fila" }, entrada, nota),
      error,
      h(
        "div",
        { clase: "inv-corregir-acciones" },
        h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { abierto = null; pintar(); } } }, "Cancelar"),
        guardar,
      ),
    );
    setTimeout(() => entrada.focus(), 0);
    return form;
  }

  function renglon(m: MovimientoConPerfume): HTMLElement {
    const correcciones = correccionesDe(m, todos);
    const ahora = piezasEfectivas(m, todos);
    const signo = m.motivo === "alta" ? 1 : -1;
    return h(
      "article",
      { clase: `inv-mov${abierto === m.id ? " abierto" : ""}`, role: "listitem" },
      miniatura(m.imagenUrl, "", "mini inv-mov-foto"),
      h(
        "div",
        { clase: "inv-mov-texto" },
        h("p", { clase: "inv-mov-perfume" }, `${m.marca} ${m.nombre}${m.ml ? ` · ${m.ml} ml` : ""}`),
        h("p", { clase: "inv-mov-detalle" }, `${tituloMovimiento(m)} · ${fechaHora.format(new Date(m.creadoEn))}`),
        m.nota ? h("p", { clase: "inv-mov-nota" }, `“${m.nota}”`) : null,
        correcciones.length ? h("p", { clase: "inv-mov-corregido" }, `Corregido: era ${fmtCambio(m.cambio)}, ahora cuenta ${fmtCambio(signo * ahora)}`) : null,
      ),
      h("span", { clase: `inv-mov-cambio ${signo * ahora > 0 ? "sube" : signo * ahora < 0 ? "baja" : ""}` }, fmtCambio(signo * ahora)),
      abierto === m.id
        ? editor(m)
        : h("button", { type: "button", clase: "boton boton-fantasma boton-chico inv-mov-boton", al: { click: () => { abierto = m.id; pintar(); } } }, "Corregir"),
    );
  }

  function pintar() {
    const q = textoCorregir.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const corregibles = conPerfume(todos.filter(sePuedeCorregir), estado.perfumes).filter(
      (m) => !q || `${m.marca} ${m.nombre} ${m.ml ?? ""}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q),
    );
    vaciar(
      lista,
      ...(corregibles.length
        ? corregibles.map(renglon)
        : [
            h(
              "div",
              { clase: "vacio" },
              h("p", null, q ? "Ningún movimiento coincide." : "Aquí salen las altas y bajas que hagas en las pestañas Alta y Baja, para corregirlas si te equivocaste."),
            ),
          ]),
    );
  }

  async function cargar() {
    vaciar(lista, cargando());
    try {
      todos = await servicios.inventario.movimientos(null, 300);
      pintar();
    } catch (e) {
      vaciar(lista, h("p", { clase: "campo-error" }, mensajeDe(e)));
      if (esDeSesion(e)) alSesionVencida();
    }
  }
  void cargar();

  return h(
    "div",
    { clase: "inv-formulario" },
    h(
      "p",
      { clase: "panel-ayuda" },
      "¿Diste de alta o de baja de más o de menos? Corrígelo aquí. No se borra nada: queda un movimiento de corrección. Las ventas, compras y decants se corrigen en su propia pantalla.",
    ),
    h("div", { clase: "barra barra-sola" }, buscador),
    lista,
  );
}
