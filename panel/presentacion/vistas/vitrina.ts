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
import { sinAcentos } from "../../../compartido/texto";
import {
  SEGUNDOS_VITRINA,
  candidatosVitrina,
  datosQr,
  filtrarVitrina,
  leerPreferenciasVitrina,
  ordenVitrina,
  SITIO,
  type DestinoQr,
  type DiapositivaVitrina,
  type FiltroVitrina,
  type PreferenciasVitrina,
} from "../../negocio/vitrina";
import { estado, recargarDecants } from "../estado";
import { avisar, cargando, fmtPesos, h, urlDeFoto, vaciar } from "../ui";
import { dibujarQr, svgQr } from "../qr";
import { miniatura } from "./catalogo";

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

let destinoQr: DestinoQr = "sitio";

export function vistaVitrina(pestana: "pantalla" | "qr", alSesionVencida: () => void): HTMLElement {
  const cuerpo = h("div", null, cargando());
  const pestanas = h(
    "div",
    { clase: "pestanas pestanas-decants", role: "tablist" },
    h("a", { clase: `pestana${pestana === "pantalla" ? " activa" : ""}`, href: "#/vitrina", role: "tab", "aria-selected": String(pestana === "pantalla") }, "Pantalla de perfumes"),
    h("a", { clase: `pestana${pestana === "qr" ? " activa" : ""}`, href: "#/vitrina/qr", role: "tab", "aria-selected": String(pestana === "qr") }, "Código QR"),
  );
  const raiz = h(
    "section",
    { clase: "vista vista-vitrina" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Tianguis"), h("h1", null, pestana === "qr" ? "Código QR" : "Vitrina")),
    ),
    pestanas,
    cuerpo,
  );

  if (pestana === "qr") {
    vaciar(cuerpo, panelQr());
    return raiz;
  }
  recargarDecants()
    .then(() => vaciar(cuerpo, panelVitrina()))
    .catch((e) => {
      // sin decants igual se puede mostrar la vitrina con precios de botella
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
      else vaciar(cuerpo, panelVitrina());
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
    { clase: "vt-diapositiva" },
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
function capaCompleta(clase: string, alCerrar: () => void): { capa: HTMLElement; cerrar: () => void; barra: HTMLElement } {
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

  function mostrar() {
    clearTimeout(reloj);
    const d = lista[i]!;
    const nueva = diapositiva(d, pref);
    nueva.classList.add("entrando");
    const img = nueva.querySelector("img");
    img?.addEventListener("error", () => {
      // foto rota: se brinca sin dejar la pantalla vacía
      if (++fallidos < lista.length) ir(1);
    });
    img?.addEventListener("load", () => { fallidos = 0; });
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
    if (capa.isConnected) mostrar();
  }

  function ir(paso: number) {
    i = (i + paso + lista.length) % lista.length;
    mostrar();
  }

  function alternarPausa() {
    pausa = !pausa;
    botonPausa.textContent = pausa ? "▶" : "❚❚";
    botonPausa.setAttribute("aria-label", pausa ? "Seguir" : "Pausa");
    capa.classList.toggle("en-pausa", pausa);
    mostrar();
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
  mostrar();
}

// ------------------------------------------------------------ QR
function panelQr(): HTMLElement {
  const chips = h("div", { clase: "chips-pago vitrina-chips", role: "radiogroup", "aria-label": "A dónde lleva el QR" });
  const tarjeta = h("div", { clase: "qr-tarjeta" });
  const enlace = h("p", { clase: "qr-enlace" });

  function pintar() {
    const opciones: [DestinoQr, string][] = [
      ["sitio", "Sitio web"],
      ["whatsapp", "WhatsApp"],
      ["instagram", "Instagram"],
    ];
    vaciar(
      chips,
      ...opciones.map(([v, t]) =>
        h("button", { type: "button", clase: `chip-forma${destinoQr === v ? " elegida" : ""}`, role: "radio", "aria-checked": String(destinoQr === v), al: { click: () => { destinoQr = v; pintar(); } } }, t),
      ),
    );
    vaciar(tarjeta, ...contenidoQr(destinoQr));
    enlace.textContent = datosQr(destinoQr).url;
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
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void descargarQr(destinoQr) } }, "⬇ Descargar imagen"),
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

function pantallaQr(destino: DestinoQr) {
  const { capa, cerrar, barra } = capaCompleta("vt-qr-completo", () => {});
  vaciar(barra, h("button", { type: "button", clase: "vt-boton vt-salir", al: { click: () => cerrar() } }, "✕ Salir"));
  capa.append(h("div", { clase: "qr-tarjeta qr-tarjeta-grande" }, ...contenidoQr(destino)));
}

function imprimirQr() {
  document.documentElement.classList.add("imprimiendo-qr");
  const quitar = () => {
    document.documentElement.classList.remove("imprimiendo-qr");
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
