/**
 * Vitrina (#/vitrina) y Código QR (#/vitrina/qr), para el puesto del
 * tianguis.
 *
 * - Vitrina: una pantalla completa que va pasando los perfumes (foto
 *   grande sin fondo blanco, nombre, precio de decants y de botella).
 *   No se duerme (Wake Lock), no muestra controles hasta que tocas.
 * - QR: código grande del sitio, WhatsApp o Instagram para mostrar en
 *   pantalla, descargar como imagen o imprimir.
 *
 * Lo puro (qué perfumes y en qué orden) vive en negocio/vitrina.ts.
 */
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { fmtMl } from "../../negocio/decants";
import { sinAcentos } from "../../../compartido/texto";
import {
  SEGUNDOS_VITRINA,
  candidatosVitrina,
  datosQr,
  DESTINOS_TARJETA,
  urlTarjeta,
  filtrarVitrina,
  leerPreferenciasVitrina,
  listaPreciosDecants,
  ordenVitrina,
  SITIO,
  type DestinoQr,
  type DiapositivaVitrina,
  type FiltroVitrina,
  type PreferenciasVitrina,
} from "../../negocio/vitrina";
import { estado, recargar, recargarDecants, recargarVentas } from "../estado";
import { panelConteo } from "./conteo";
import { avisar, cargando, fmtPesos, h, urlDeFoto, vaciar } from "../ui";
import { dibujarQr, svgQr } from "../qr";
import { miniatura } from "./catalogo";
import { panelTransferencia } from "./transferencia";

const CLAVE = "cyc-vitrina";
const LOGO = "/assets/img/logo-marca.png";

function preferencias(): PreferenciasVitrina {
  try {
    return leerPreferenciasVitrina(JSON.parse(localStorage.getItem(CLAVE) ?? "null"));
  } catch {
    return leerPreferenciasVitrina(null);
  }
}
function guardar(p: PreferenciasVitrina) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(p));
  } catch {
    /* modo privado: solo dura mientras esté abierto */
  }
}

/** "todos" = la tarjeta con los 4 códigos juntos (sitio, WhatsApp, Instagram y Facebook). */
type OpcionQr = DestinoQr | "todos";
let destinoQr: OpcionQr = "todos";

export type PestanaTianguis = "pantalla" | "precios" | "conteo" | "qr" | "transferencia";

export function vistaVitrina(pestana: PestanaTianguis, alSesionVencida: () => void): HTMLElement {
  const cuerpo = h("div", null, cargando());
  const pestanas = h(
    "div",
    { clase: "pestanas pestanas-decants", role: "tablist" },
    ...([
      ["pantalla", "#/vitrina", "Vitrina"],
      ["precios", "#/vitrina/precios", "Precios de decants"],
      ["conteo", "#/vitrina/conteo", "Conteo"],
      ["qr", "#/vitrina/qr", "Código QR"],
      ["transferencia", "#/vitrina/transferencia", "Transferencia"],
    ] as const).map(([v, ruta, texto]) =>
      h("a", { clase: `pestana${pestana === v ? " activa" : ""}`, href: ruta, role: "tab", "aria-selected": String(pestana === v) }, texto),
    ),
  );
  const raiz = h(
    "section",
    { clase: "vista vista-vitrina" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Tianguis"), h("h1", null, { qr: "Código QR", precios: "Precios de decants", conteo: "Conteo de inventario", pantalla: "Vitrina", transferencia: "Pago por transferencia" }[pestana])),
    ),
    pestanas,
    cuerpo,
  );

  if (pestana === "qr") {
    vaciar(cuerpo, panelQr());
    return raiz;
  }
  if (pestana === "transferencia") {
    vaciar(cuerpo, panelTransferencia());
    return raiz;
  }
  if (pestana === "conteo") {
    // piezas, frascos y ventas al día: el regreso resta lo vendido
    Promise.all([recargar(), recargarDecants(), recargarVentas()])
      .then(() => vaciar(cuerpo, panelConteo()))
      .catch((e) => {
        vaciar(cuerpo, h("p", { clase: "campo-error" }, mensajeDe(e)));
        if (esDeSesion(e)) alSesionVencida();
      });
    return raiz;
  }
  const pintar = () => vaciar(cuerpo, pestana === "precios" ? panelPrecios() : panelVitrina());
  recargarDecants()
    .then(pintar)
    .catch((e) => {
      // sin decants igual se puede mostrar la vitrina con precios de botella
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
      else if (pestana === "precios") vaciar(cuerpo, h("p", { clase: "campo-error" }, mensajeDe(e)));
      else pintar();
    });
  return raiz;
}

// ------------------------------------------------------------ ajustes de la vitrina
function panelVitrina(): HTMLElement {
  const pref = preferencias();
  let busqueda = "";
  const candidatos = () => candidatosVitrina(estado.perfumes, estado.decants, estado.catalogos?.categorias ?? []);
  let todos = candidatos();

  const empezar = h("button", { type: "button", clase: "boton boton-primario vitrina-empezar", al: { click: () => abrirPantalla() } });
  const filtros = h("div", { clase: "chips-pago vitrina-chips", role: "radiogroup", "aria-label": "Qué perfumes pasan" });
  const segundos = h("div", { clase: "chips-pago vitrina-chips", role: "radiogroup", "aria-label": "Segundos por perfume" });
  const eleccion = h("div", { clase: "vitrina-eleccion" });
  const muestra = h("div", { clase: "vitrina-muestra" });

  const cambiar = (c: Partial<PreferenciasVitrina>) => {
    Object.assign(pref, c);
    guardar(pref);
    pintar();
  };

  const interruptor = (texto: string, clave: "precios" | "revolver" | "qr") => {
    const entrada = h("input", { type: "checkbox", checked: pref[clave], al: { change: () => cambiar({ [clave]: entrada.checked }) } });
    return h("label", { clase: "interruptor" }, entrada, h("span", { clase: "interruptor-pista", "aria-hidden": "true" }), h("span", { clase: "interruptor-texto" }, texto));
  };

  function chip(texto: string, elegido: boolean, al: () => void) {
    return h("button", { type: "button", clase: `chip-forma${elegido ? " elegida" : ""}`, role: "radio", "aria-checked": String(elegido), al: { click: al } }, texto);
  }

  function pintar() {
    const conDecants = todos.filter((c) => c.decants.length).length;
    const lista = filtrarVitrina(todos, pref);
    empezar.textContent = `▶ Empezar vitrina · ${lista.length} perfumes`;
    empezar.disabled = lista.length === 0;
    const opciones: [FiltroVitrina, string][] = [
      ["todos", `Todos (${todos.length})`],
      ["decants", `Con decants hoy (${conDecants})`],
      ["elegidos", `Elegir cuáles (${pref.elegidos.length})`],
    ];
    vaciar(filtros, ...opciones.map(([v, t]) => chip(t, pref.filtro === v, () => cambiar({ filtro: v }))));
    vaciar(segundos, ...SEGUNDOS_VITRINA.map((s) => chip(`${s} s`, pref.segundos === s, () => cambiar({ segundos: s }))));
    eleccion.hidden = pref.filtro !== "elegidos";
    if (!eleccion.hidden) pintarEleccion();
    const primero = lista[0];
    vaciar(muestra, primero ? diapositiva(primero, pref) : h("p", { clase: "vacio" }, "No hay perfumes con foto para mostrar."));
  }

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar perfume o marca…",
    "aria-label": "Buscar",
    al: { input: () => { busqueda = buscador.value; pintarEleccion(); } },
  });
  const listaEleccion = h("div", { clase: "vitrina-lista" });
  const contadorEleccion = h("span", { clase: "contador" });

  function pintarEleccion() {
    const set = new Set(pref.elegidos);
    const q = sinAcentos(busqueda.trim());
    const visibles = todos.filter((c) => !q || sinAcentos(`${c.marca} ${c.nombre}`).includes(q));
    contadorEleccion.textContent = `${set.size} elegidos`;
    vaciar(
      listaEleccion,
      ...visibles.map((c) => {
        const caja = h("input", {
          type: "checkbox",
          checked: set.has(c.perfumeId),
          al: {
            change: () => {
              const s = new Set(pref.elegidos);
              if (caja.checked) s.add(c.perfumeId);
              else s.delete(c.perfumeId);
              Object.assign(pref, { elegidos: [...s] });
              guardar(pref);
              contadorEleccion.textContent = `${s.size} elegidos`;
              filtros.querySelector<HTMLElement>('[aria-checked="true"]')!.textContent = `Elegir cuáles (${s.size})`;
              const n = filtrarVitrina(todos, pref).length;
              empezar.textContent = `▶ Empezar vitrina · ${n} perfumes`;
            },
          },
        });
        return h(
          "label",
          { clase: "vitrina-opcion" },
          caja,
          miniatura(c.imagenUrl, "", "mini"),
          h("span", null, h("small", null, c.marca), h("strong", null, c.nombre)),
          c.decants.length ? h("span", { clase: "chip-estado" }, "Decants") : null,
        );
      }),
    );
  }

  vaciar(
    eleccion,
    h(
      "div",
      { clase: "vitrina-eleccion-barra" },
      buscador,
      contadorEleccion,
      h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => cambiar({ elegidos: todos.map((c) => c.perfumeId) }) } }, "Todos"),
      h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => cambiar({ elegidos: [] }) } }, "Ninguno"),
    ),
    listaEleccion,
  );

  function abrirPantalla() {
    todos = candidatos();
    pantallaVitrina(pref, async () => {
      // al terminar cada vuelta se vuelve a leer qué frascos siguen abiertos
      try {
        await recargarDecants();
      } catch {
        /* sin internet: sigue con lo que tenía */
      }
      todos = candidatos();
      return todos;
    }, todos);
  }

  pintar();
  return h(
    "div",
    { clase: "vitrina-ajustes" },
    h(
      "div",
      { clase: "panel vitrina-opciones" },
      h("p", { clase: "vitrina-ayuda" }, "Pon el iPad o una pantalla en el puesto: va pasando tus perfumes en pantalla completa y no se apaga. Toca la pantalla para pausar o salir."),
      empezar,
      h("h2", { clase: "vitrina-subtitulo" }, "Qué perfumes"),
      filtros,
      eleccion,
      h("h2", { clase: "vitrina-subtitulo" }, "Tiempo por perfume"),
      segundos,
      h("div", { clase: "vitrina-interruptores" }, interruptor("Mostrar precios", "precios"), interruptor("Orden al azar", "revolver"), interruptor("QR del sitio en la esquina", "qr")),
    ),
    h("div", { clase: "vitrina-vista-previa" }, h("p", { clase: "rotulo" }, "Así se ve"), muestra),
  );
}

// ------------------------------------------------------------ una diapositiva
function diapositiva(d: DiapositivaVitrina, pref: PreferenciasVitrina): HTMLElement {
  const src = urlDeFoto(d.imagenUrl);
  const precios =
    pref.precios && (d.decants.length || d.frasco)
      ? h(
          "div",
          { clase: "vt-precios" },
          ...d.decants.map((x) => h("div", { clase: "vt-precio vt-precio-decant" }, h("span", null, `Decant ${x.ml} ml`), h("strong", null, fmtPesos(x.precio)))),
          d.frasco ? h("div", { clase: "vt-precio" }, h("span", null, `Botella ${mlTexto(d.frasco.ml)} ml`), h("strong", null, fmtPesos(d.frasco.precio))) : null,
        )
      : null;
  return h(
    "article",
    { clase: "vt-diapositiva vt-fondo" },
    h("div", { clase: "vt-foto" }, src ? h("img", { src, alt: `${d.marca} ${d.nombre}`, decoding: "async" }) : null),
    h(
      "div",
      { clase: "vt-texto" },
      h("p", { clase: "vt-marca" }, d.marca),
      h("h2", { clase: "vt-nombre" }, d.nombre),
      h("p", { clase: "vt-detalle" }, [d.tipo, d.categoria].filter(Boolean).join(" · ")),
      precios,
    ),
  );
}
const mlTexto = (ml: number) => (Number.isInteger(ml) ? String(ml) : ml.toFixed(1));

// ------------------------------------------------------------ pantalla completa
type ConCompleta = HTMLElement & { webkitRequestFullscreen?: () => void };
type DocCompleto = Document & { webkitExitFullscreen?: () => void; webkitFullscreenElement?: Element | null };

function pedirCompleta(el: HTMLElement) {
  const e = el as ConCompleta;
  try {
    if (e.requestFullscreen) void e.requestFullscreen().catch(() => {});
    else e.webkitRequestFullscreen?.();
  } catch {
    /* iPhone no deja: igual se ve a toda la ventana */
  }
}
function salirCompleta() {
  const d = document as DocCompleto;
  try {
    if (d.fullscreenElement) void d.exitFullscreen().catch(() => {});
    else if (d.webkitFullscreenElement) d.webkitExitFullscreen?.();
  } catch {
    /* nada */
  }
}
const enCompleta = () => !!(document.fullscreenElement || (document as DocCompleto).webkitFullscreenElement);

/** Mantiene la pantalla encendida mientras la vitrina esté abierta. */
function mantenerEncendida(): () => void {
  let candado: WakeLockSentinel | null = null;
  let activo = true;
  const pedir = async () => {
    if (!activo || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
    try {
      candado = await navigator.wakeLock.request("screen");
    } catch {
      /* batería baja o el navegador no deja */
    }
  };
  const alVolver = () => void pedir();
  document.addEventListener("visibilitychange", alVolver);
  void pedir();
  return () => {
    activo = false;
    document.removeEventListener("visibilitychange", alVolver);
    void candado?.release().catch(() => {});
  };
}

/** Capa de pantalla completa con botón de salir que aparece al tocar. */
export function capaCompleta(clase: string, alCerrar: () => void): { capa: HTMLElement; cerrar: () => void; barra: HTMLElement } {
  const soltar = mantenerEncendida();
  const barra = h("div", { clase: "vt-barra", hidden: true });
  const capa = h("div", { clase: `vt-capa ${clase}`, role: "dialog", "aria-label": "Pantalla completa" }, barra);
  let reloj = 0;
  const mostrarBarra = () => {
    barra.hidden = false;
    capa.classList.remove("sin-cursor");
    clearTimeout(reloj);
    reloj = window.setTimeout(() => {
      barra.hidden = true;
      capa.classList.add("sin-cursor");
    }, 3500);
  };
  capa.addEventListener("pointerdown", (e) => {
    if (barra.hidden && !(e.target as Element).closest(".vt-barra")) {
      e.preventDefault();
      mostrarBarra();
    }
  });
  capa.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") mostrarBarra();
  });
  const alSalirDeCompleta = () => {
    if (!enCompleta()) cerrar();
  };
  let cerrado = false;
  function cerrar() {
    if (cerrado) return;
    cerrado = true;
    clearTimeout(reloj);
    soltar();
    document.removeEventListener("fullscreenchange", alSalirDeCompleta);
    document.removeEventListener("webkitfullscreenchange", alSalirDeCompleta);
    window.removeEventListener("hashchange", cerrar);
    salirCompleta();
    capa.remove();
    document.documentElement.classList.remove("con-vitrina");
    alCerrar();
  }
  document.body.append(capa);
  document.documentElement.classList.add("con-vitrina");
  pedirCompleta(capa);
  // Esc en la compu sale de pantalla completa: también cierra la vitrina
  setTimeout(() => {
    document.addEventListener("fullscreenchange", alSalirDeCompleta);
    document.addEventListener("webkitfullscreenchange", alSalirDeCompleta);
  }, 600);
  window.addEventListener("hashchange", cerrar);
  capa.classList.add("sin-cursor");
  return { capa, cerrar, barra };
}

function pantallaVitrina(pref: PreferenciasVitrina, recargarLista: () => Promise<DiapositivaVitrina[]>, inicial: DiapositivaVitrina[]) {
  let semilla = Date.now() % 100000;
  let lista = ordenVitrina(inicial, pref, semilla);
  if (!lista.length) return;
  let i = 0;
  let pausa = false;
  let reloj = 0;
  let fallidos = 0;

  const escenario = h("div", { clase: "vt-escenario" });
  const avance = h("div", { clase: "vt-avance" });
  const contador = h("span", { clase: "vt-contador" });
  const botonPausa = h("button", { type: "button", clase: "vt-boton", "aria-label": "Pausa", al: { click: () => alternarPausa() } }, "❚❚");

  const { capa, cerrar, barra } = capaCompleta("vt-vitrina", () => {
    clearTimeout(reloj);
    document.removeEventListener("keydown", teclas);
  });
  vaciar(
    barra,
    h("button", { type: "button", clase: "vt-boton", "aria-label": "Anterior", al: { click: () => ir(-1) } }, "‹"),
    botonPausa,
    h("button", { type: "button", clase: "vt-boton", "aria-label": "Siguiente", al: { click: () => ir(1) } }, "›"),
    contador,
    h("button", { type: "button", clase: "vt-boton vt-salir", al: { click: () => cerrar() } }, "✕ Salir"),
  );
  capa.append(
    h("img", { clase: "vt-logo", src: LOGO, alt: "Coco & Cuero" }),
    escenario,
    avance,
  );
  capa.classList.toggle("con-qr", pref.qr);
  if (pref.qr) capa.append(h("div", { clase: "vt-qr" }, svgQr(SITIO, "vt-qr-codigo"), h("span", null, "Compra en", h("strong", null, "cocoycuero.com"))));

  function precargar(n: number) {
    const d = lista[n % lista.length];
    const src = d && urlDeFoto(d.imagenUrl);
    if (src) new Image().src = src;
  }

  let turno = 0;
  /** Espera a que la foto esté lista antes de mostrarla: así nunca se ve a medias. */
  async function mostrar() {
    clearTimeout(reloj);
    const mio = ++turno;
    const d = lista[i]!;
    const nueva = diapositiva(d, pref);
    nueva.classList.add("entrando");
    const img = nueva.querySelector("img");
    if (img) {
      const cargo = await Promise.race([
        img.decode().then(() => true, () => false),
        new Promise<boolean>((ok) => setTimeout(() => ok(true), 4000)),
      ]);
      if (mio !== turno || !capa.isConnected) return;
      if (!cargo) {
        // foto rota: se brinca sin dejar la pantalla vacía
        if (++fallidos < 20) ir(1);
        return;
      }
      fallidos = 0;
    }
    const vieja = escenario.querySelector(".vt-diapositiva:not(.saliendo)");
    vieja?.classList.add("saliendo");
    setTimeout(() => vieja?.remove(), 1200);
    escenario.append(nueva);
    requestAnimationFrame(() => requestAnimationFrame(() => nueva.classList.remove("entrando")));
    contador.textContent = `${i + 1} / ${lista.length}`;
    precargar(i + 1);
    reiniciarAvance();
    if (!pausa) reloj = window.setTimeout(() => void siguiente(), pref.segundos * 1000);
  }

  function reiniciarAvance() {
    avance.classList.remove("corriendo");
    avance.style.animationDuration = `${pref.segundos}s`;
    void avance.offsetWidth;
    if (!pausa) avance.classList.add("corriendo");
  }

  async function siguiente() {
    if (i + 1 >= lista.length) {
      // terminó la vuelta: se refrescan frascos y se revuelve otra vez
      const nuevos = await recargarLista();
      semilla += 1;
      const otra = ordenVitrina(nuevos, pref, semilla);
      if (otra.length) lista = otra;
      i = 0;
    } else i += 1;
    if (capa.isConnected) void mostrar();
  }

  function ir(paso: number) {
    i = (i + paso + lista.length) % lista.length;
    void mostrar();
  }

  function alternarPausa() {
    pausa = !pausa;
    botonPausa.textContent = pausa ? "▶" : "❚❚";
    botonPausa.setAttribute("aria-label", pausa ? "Seguir" : "Pausa");
    capa.classList.toggle("en-pausa", pausa);
    void mostrar();
  }

  function teclas(e: KeyboardEvent) {
    if (e.key === "ArrowRight") ir(1);
    else if (e.key === "ArrowLeft") ir(-1);
    else if (e.key === " ") {
      e.preventDefault();
      alternarPausa();
    } else if (e.key === "Escape") cerrar();
  }
  document.addEventListener("keydown", teclas);
  void mostrar();
}

// ------------------------------------------------------------ precios de decants
let busquedaPrecios = "";

/** Lista grande y fácil de leer: qué hay en decants hoy y cuánto cuesta. */
function panelPrecios(): HTMLElement {
  const lista = h("div", { clase: "precios-decants" });
  const contador = h("p", { clase: "contador" });
  const buscador = h("input", {
    type: "search",
    clase: "buscador buscador-grande",
    placeholder: "Buscar perfume o marca…",
    "aria-label": "Buscar perfume",
    value: busquedaPrecios,
    al: { input: () => { busquedaPrecios = buscador.value; pintar(); } },
  });
  const total = listaPreciosDecants(estado.perfumes, estado.decants).length;

  function pintar() {
    const filas = listaPreciosDecants(estado.perfumes, estado.decants, busquedaPrecios);
    contador.textContent = busquedaPrecios.trim() ? `${filas.length} de ${total} perfumes` : `${total} perfumes en decants hoy`;
    if (!filas.length) {
      vaciar(
        lista,
        h(
          "p",
          { clase: "vacio" },
          total ? "No hay decant de ese perfume hoy. Busca otro o revisa cómo se escribe." : "Todavía no hay frascos abiertos para decants. Ábrelos en Decants → Frascos o Mi colección.",
        ),
      );
      return;
    }
    vaciar(
      lista,
      ...filas.map((f) =>
        h(
          "article",
          { clase: "precio-decant" },
          miniatura(f.imagenUrl, "", "mini precio-decant-foto"),
          h(
            "div",
            { clase: "precio-decant-nombre" },
            h("small", null, f.marca),
            h("strong", null, f.nombre),
            h("span", { clase: "precio-decant-quedan" }, f.quedan === null ? "Frasco de colección" : `Quedan ${fmtMl(f.quedan)}`),
          ),
          h(
            "div",
            { clase: "precio-decant-precios" },
            ...f.decants.map((d) => h("div", { clase: "precio-decant-tamano" }, h("span", null, `${d.ml} ml`), h("strong", null, fmtPesos(d.precio)))),
          ),
        ),
      ),
    );
  }
  pintar();
  return h(
    "div",
    { clase: "precios-decants-vista" },
    h(
      "div",
      { clase: "precios-decants-barra" },
      buscador,
      h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => imprimirCon("imprimiendo-precios") } }, "🖨 Imprimir lista"),
    ),
    h("p", { clase: "vitrina-ayuda" }, "Precio por tamaño de lo que hay hoy en frascos abiertos. Ya incluye el precio fijo si guardaste uno. Para cobrar, usa Decants → Vender."),
    contador,
    lista,
  );
}

// ------------------------------------------------------------ QR
function panelQr(): HTMLElement {
  const chips = h("div", { clase: "chips-pago vitrina-chips", role: "radiogroup", "aria-label": "A dónde lleva el QR" });
  const tarjeta = h("div", { clase: "qr-tarjeta" });
  const enlace = h("p", { clase: "qr-enlace" });

  function pintar() {
    const opciones: [OpcionQr, string][] = [
      ["todos", "Los 4 juntos"],
      ["sitio", "Sitio web"],
      ["whatsapp", "WhatsApp"],
      ["instagram", "Instagram"],
      ["facebook", "Facebook"],
    ];
    vaciar(
      chips,
      ...opciones.map(([v, t]) =>
        h("button", { type: "button", clase: `chip-forma${destinoQr === v ? " elegida" : ""}`, role: "radio", "aria-checked": String(destinoQr === v), al: { click: () => { destinoQr = v; pintar(); } } }, t),
      ),
    );
    tarjeta.classList.toggle("qr-tarjeta-todos", destinoQr === "todos");
    vaciar(tarjeta, ...(destinoQr === "todos" ? contenidoTodos() : contenidoQr(destinoQr)));
    enlace.textContent = destinoQr === "todos" ? "Sitio, WhatsApp 565 445 4067, Instagram y Facebook en una sola hoja." : datosQr(destinoQr).url;
  }
  pintar();

  return h(
    "div",
    { clase: "qr-ajustes" },
    h(
      "div",
      { clase: "panel qr-opciones" },
      h("p", { clase: "vitrina-ayuda" }, "Muéstralo en pantalla para que lo escaneen con la cámara, o descárgalo para imprimirlo y pegarlo en el puesto."),
      h("h2", { clase: "vitrina-subtitulo" }, "A dónde lleva"),
      chips,
      h(
        "div",
        { clase: "qr-acciones" },
        h("button", { type: "button", clase: "boton boton-primario", al: { click: () => pantallaQr(destinoQr) } }, "⛶ Mostrar en pantalla completa"),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void (destinoQr === "todos" ? descargarTodos() : descargarQr(destinoQr)) } }, "⬇ Descargar imagen"),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => imprimirQr() } }, "🖨 Imprimir"),
      ),
      enlace,
    ),
    tarjeta,
  );
}

function contenidoQr(destino: DestinoQr): Node[] {
  const d = datosQr(destino);
  return [
    h("img", { clase: "qr-logo", src: LOGO, alt: "" }),
    h("p", { clase: "qr-marca" }, "Coco & Cuero"),
    h("h2", { clase: "qr-titulo" }, d.titulo),
    svgQr(d.url, "qr-codigo"),
    h("p", { clase: "qr-texto" }, d.texto),
    h("p", { clase: "qr-pie" }, "Escanea con la cámara de tu celular"),
  ];
}

function contenidoTodos(): Node[] {
  return [
    h(
      "div",
      { clase: "qrt-cabecera" },
      h("img", { clase: "qrt-logo", src: LOGO, alt: "" }),
      h("div", null, h("p", { clase: "qrt-nombre" }, "Coco & Cuero"), h("p", { clase: "qrt-lema" }, "Perfumes árabes · nicho · diseñador")),
    ),
    h("p", { clase: "qrt-escanea" }, "Escanea con la cámara de tu celular"),
    h(
      "div",
      { clase: "qrt-rejilla" },
      ...DESTINOS_TARJETA.map((destino) => {
        const d = datosQr(destino);
        return h(
          "div",
          { clase: "qrt-celda" },
          svgQr(urlTarjeta(destino), "qrt-codigo"),
          h("p", { clase: "qrt-titulo" }, d.corto),
          h("p", { clase: "qrt-texto" }, d.texto),
        );
      }),
    ),
    h("div", { clase: "qrt-banda" }, h("span", null, "Pedidos y dudas por WhatsApp"), h("strong", null, "565 445 4067")),
  ];
}

function pantallaQr(destino: OpcionQr) {
  const { capa, cerrar, barra } = capaCompleta("vt-qr-completo", () => {});
  vaciar(barra, h("button", { type: "button", clase: "vt-boton vt-salir", al: { click: () => cerrar() } }, "✕ Salir"));
  if (destino === "todos") capa.append(h("div", { clase: "qr-tarjeta qr-tarjeta-todos qr-tarjeta-grande" }, ...contenidoTodos()));
  else capa.append(h("div", { clase: "qr-tarjeta qr-tarjeta-grande" }, ...contenidoQr(destino)));
}

function imprimirQr() {
  imprimirCon("imprimiendo-qr");
}

function imprimirCon(clase: string) {
  document.documentElement.classList.add(clase);
  const quitar = () => {
    document.documentElement.classList.remove(clase);
    window.removeEventListener("afterprint", quitar);
  };
  window.addEventListener("afterprint", quitar);
  window.print();
  setTimeout(quitar, 60_000);
}

function cargarImagen(src: string): Promise<HTMLImageElement | null> {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });
}

/** Imagen de 1080×1350 (formato de Instagram) lista para imprimir o compartir. */
async function descargarQr(destino: DestinoQr) {
  const d = datosQr(destino);
  const W = 1080;
  const H = 1350;
  const lienzo = document.createElement("canvas");
  lienzo.width = W;
  lienzo.height = H;
  const ctx = lienzo.getContext("2d")!;
  ctx.fillStyle = "#f8f1e8";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#c9a888";
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, W - 80, H - 80);
  const logo = await cargarImagen(LOGO);
  if (logo) ctx.drawImage(logo, W / 2 - 70, 90, 140, 140);
  ctx.textAlign = "center";
  ctx.fillStyle = "#7a4e32";
  ctx.font = "500 34px Jost, system-ui, sans-serif";
  ctx.fillText("COCO & CUERO", W / 2, 285);
  ctx.fillStyle = "#2e1f16";
  ctx.font = "500 76px 'Cormorant Garamond', Georgia, serif";
  ctx.fillText(d.titulo, W / 2, 385);
  const tam = 640;
  dibujarQr(ctx, d.url, (W - tam) / 2, 440, tam);
  ctx.font = "600 58px Jost, system-ui, sans-serif";
  ctx.fillText(d.texto, W / 2, 1160);
  ctx.fillStyle = "#6d5b4d";
  ctx.font = "400 32px Jost, system-ui, sans-serif";
  ctx.fillText("Escanea con la cámara de tu celular", W / 2, 1225);
  const a = h("a", { href: lienzo.toDataURL("image/png"), download: `qr-cocoycuero-${destino}.png` });
  document.body.append(a);
  a.click();
  a.remove();
  avisar("Imagen descargada.", "exito");
}

/** Iconos sencillos dibujados a mano (no son los logos oficiales). */
function iconoQr(ctx: CanvasRenderingContext2D, tipo: DestinoQr, cx: number, cy: number, r: number, grosor: number) {
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = "#7a4e32";
  ctx.lineWidth = grosor;
  const circulo = (x: number, y: number, rr: number, relleno = false) => {
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    if (relleno) ctx.fill();
    else ctx.stroke();
  };
  if (tipo === "instagram") {
    ctx.beginPath();
    ctx.roundRect(cx - r, cy - r, 2 * r, 2 * r, r * 0.55);
    ctx.stroke();
    circulo(cx, cy, r * 0.45);
    circulo(cx + r * 0.55, cy - r * 0.55, r * 0.12, true);
  } else if (tipo === "facebook") {
    circulo(cx, cy, r, true);
    ctx.fillStyle = "#fffcf7";
    ctx.font = `700 ${Math.round(r * 1.7)}px Jost, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("f", cx + r * 0.08, cy + r * 0.12);
  } else if (tipo === "whatsapp") {
    circulo(cx, cy, r);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.7, cy + r * 0.5);
    ctx.lineTo(cx - r * 1.05, cy + r * 1.05);
    ctx.lineTo(cx - r * 0.3, cy + r * 0.85);
    ctx.fill();
    for (const k of [-1, 0, 1]) circulo(cx + k * r * 0.42, cy, r * 0.14, true);
  } else {
    circulo(cx, cy, r);
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.45, r, 0, 0, Math.PI * 2);
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();
  }
  ctx.restore();
}

/** Texto con letras separadas, centrado en cx. */
function textoEspaciado(ctx: CanvasRenderingContext2D, texto: string, cx: number, y: number, separacion: number) {
  const letras = [...texto];
  const ancho = letras.reduce((t, c) => t + ctx.measureText(c).width, 0) + separacion * (letras.length - 1);
  let x = cx - ancho / 2;
  ctx.textAlign = "left";
  for (const c of letras) {
    ctx.fillText(c, x, y);
    x += ctx.measureText(c).width + separacion;
  }
  ctx.textAlign = "center";
}

/**
 * Hoja tamaño carta (2550×3300 px = 300 dpi) con los 4 códigos y el número
 * de WhatsApp en grande: para el mostrador, el puesto o meter en las bolsas.
 */
async function descargarTodos() {
  const W = 2550;
  const H = 3300;
  const u = W / 1000;
  const lienzo = document.createElement("canvas");
  lienzo.width = W;
  lienzo.height = H;
  const ctx = lienzo.getContext("2d")!;
  try {
    await Promise.all([
      document.fonts.load("600 80px 'Cormorant Garamond'"),
      document.fonts.load("italic 500 40px 'Cormorant Garamond'"),
      document.fonts.load("500 30px Jost"),
      document.fonts.load("400 20px Jost"),
    ]);
  } catch {
    /* sin internet: usa letras del sistema */
  }
  const serif = "'Cormorant Garamond', Georgia, serif";
  const sans = "Jost, system-ui, sans-serif";
  ctx.fillStyle = "#f8f1e8";
  ctx.fillRect(0, 0, W, H);
  const borde = 75;
  ctx.strokeStyle = "#c9a888";
  ctx.lineWidth = 6;
  ctx.strokeRect(borde, borde, W - 2 * borde, H - 2 * borde);

  // Cabecera: logo a la izquierda, nombre y lema a la derecha
  const logo = await cargarImagen(LOGO);
  const logoTam = 150 * u;
  ctx.font = `600 ${82 * u}px ${serif}`;
  const anchoNombre = ctx.measureText("Coco & Cuero").width;
  const lema = "PERFUMES ÁRABES · NICHO · DISEÑADOR";
  ctx.font = `400 ${19 * u}px ${sans}`;
  const sep = 4.5 * u;
  const anchoLema = [...lema].reduce((t, c) => t + ctx.measureText(c).width, 0) + sep * (lema.length - 1);
  const anchoTexto = Math.max(anchoNombre, anchoLema);
  const total = logoTam + 30 * u + anchoTexto;
  let y = borde + 50 * u;
  const x0 = (W - total) / 2;
  if (logo) ctx.drawImage(logo, x0, y, logoTam, logoTam);
  const tx = x0 + logoTam + 30 * u;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#2e1f16";
  ctx.font = `600 ${82 * u}px ${serif}`;
  ctx.fillText("Coco & Cuero", tx, y + logoTam / 2 + 8 * u);
  ctx.fillStyle = "#7a4e32";
  ctx.font = `400 ${19 * u}px ${sans}`;
  let lx = tx;
  for (const c of lema) {
    ctx.fillText(c, lx, y + logoTam / 2 + 48 * u);
    lx += ctx.measureText(c).width + sep;
  }
  ctx.textAlign = "center";
  y += logoTam + 55 * u;
  ctx.font = `italic 500 ${40 * u}px ${serif}`;
  ctx.fillText("Escanea con la cámara de tu celular", W / 2, y);
  y += 40 * u;

  // Rejilla 2×2
  const banda = 150 * u;
  const pad = 24 * u;
  const textoAlto = 120 * u;
  const hueco = 32 * u;
  // el QR toma todo lo que quepa entre la cabecera y la banda
  const qr = Math.min(300 * u, (H - borde - banda - y - 40 * u - hueco - 2 * (pad + textoAlto)) / 2);
  const cw = qr + 2 * pad;
  const ch = pad + qr + textoAlto;
  const libre = H - borde - banda - y - (2 * ch + hueco);
  y += libre / 2;
  DESTINOS_TARJETA.forEach((destino, i) => {
    const d = datosQr(destino);
    const cx0 = W / 2 - cw - hueco / 2 + (i % 2) * (cw + hueco);
    const cy0 = y + Math.floor(i / 2) * (ch + hueco);
    ctx.fillStyle = "#fffcf7";
    ctx.strokeStyle = "#e6d5c4";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(cx0, cy0, cw, ch, 24 * u);
    ctx.fill();
    ctx.stroke();
    dibujarQr(ctx, urlTarjeta(destino), cx0 + pad, cy0 + pad, qr);
    const ty = cy0 + pad + qr + 38 * u;
    ctx.font = `500 ${30 * u}px ${sans}`;
    const anchoT = ctx.measureText(d.corto).width;
    const r = 17 * u;
    const ix = cx0 + cw / 2 - (2 * r + 12 * u + anchoT) / 2;
    iconoQr(ctx, destino, ix + r, ty - 10 * u, r, 3.2 * u);
    ctx.fillStyle = "#2e1f16";
    ctx.textAlign = "left";
    ctx.fillText(d.corto, ix + 2 * r + 12 * u, ty);
    ctx.textAlign = "center";
    ctx.fillStyle = "#7a4e32";
    ctx.font = `600 ${38 * u}px ${serif}`;
    ctx.fillText(d.texto, cx0 + cw / 2, ty + 54 * u);
  });

  // Banda con el número de WhatsApp
  const by = H - borde - banda;
  ctx.fillStyle = "#2e1f16";
  ctx.fillRect(borde, by, W - 2 * borde, banda);
  ctx.fillStyle = "#c9a888";
  ctx.font = `500 ${20 * u}px ${sans}`;
  textoEspaciado(ctx, "PEDIDOS Y DUDAS POR WHATSAPP", W / 2, by + 46 * u, 6 * u);
  ctx.fillStyle = "#f8f1e8";
  ctx.font = `600 ${74 * u}px ${serif}`;
  ctx.fillText("565 445 4067", W / 2, by + 118 * u);

  const a = h("a", { href: lienzo.toDataURL("image/png"), download: "qr-cocoycuero-redes-y-whatsapp.png" });
  document.body.append(a);
  a.click();
  a.remove();
  avisar("Imagen descargada. Es tamaño carta: imprímela al 100 %.", "exito");
}
