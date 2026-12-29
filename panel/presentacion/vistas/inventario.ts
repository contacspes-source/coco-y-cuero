/**
 * Precios e inventario, en una sola sección con cuatro pestañas:
 *
 *   Consulta · Ajustes (Recepción · Ajustar existencia) · Historial · Precios
 *
 * - Consulta: una fila de tarjetas que son a la vez el resumen y el
 *   filtro (Lo que tengo, Para surtir, Abiertos, Lo que se vende, Todo),
 *   un buscador y la lista. Tocar un perfume abre su ficha: atajos y sus
 *   últimos movimientos.
 * - Ajustes: Recepción de productos y Ajustar existencia (inventario-mover.ts).
 * - Historial: todos los movimientos; las altas y bajas se corrigen ahí
 *   mismo con "Corregir".
 * - Precios: la tabla de precios y costos (precios-costos.ts).
 */
import {
  DIAS_PERIODO,
  armarInventario,
  filtrarInventario,
  listaParaSurtir,
  resumirInventario,
  type FilaInventario,
  type VistaInventario,
} from "../../negocio/inventario";
import { fmtMl } from "../../negocio/decants";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  FILTROS_MOVIMIENTO,
  conPerfume,
  correccionesDe,
  filtrarMovimientos,
  fmtCambio,
  piezasEfectivas,
  sePuedeCorregir,
  tituloMovimiento,
  type FiltroMovimiento,
  type MovimientoConPerfume,
} from "../../negocio/inventario-movimientos";
import { ganancia } from "../../negocio/precios";
import { rutaAjuste, type ModoAjuste, type PestanaInventario } from "../../negocio/navegacion";
import type { MovimientoExistencia } from "../../../compartido/tipos";
import { estado, recargarDecants, servicios } from "../estado";
import { avisar, cargando, fmtPesos, h, vaciar } from "../ui";
import { chipMargen, miniatura } from "./catalogo";
import { editorCorreccion, seccionAjustes } from "./inventario-mover";
import { vistaPreciosCostos } from "./precios-costos";
import "../../inventario.css";

const PESTANAS: [PestanaInventario, string, string, string][] = [
  ["consulta", "#/inventario", "Consulta", "Consulta"],
  ["ajustes", "#/inventario/ajustes/recepcion", "Ajustes", "Ajustes"],
  ["historial", "#/inventario/historial", "Historial", "Historial"],
  ["precios", "#/inventario/precios", "Precios", "Precios"],
];

export function vistaInventario(pestana: PestanaInventario, modo: ModoAjuste, presentacionId: number | null, alSesionVencida: () => void): HTMLElement {
  const cuerpo =
    pestana === "consulta"
      ? consulta(alSesionVencida)
      : pestana === "ajustes"
      ? seccionAjustes(modo, presentacionId, alSesionVencida)
      : pestana === "historial"
      ? historial(alSesionVencida)
      : vistaPreciosCostos(alSesionVencida, true);
  return h(
    "section",
    { clase: `vista vista-inventario inv-${pestana}` },
    h("header", { clase: "vista-cabecera" }, h("div", null, h("p", { clase: "rotulo" }, "Negocio"), h("h1", null, "Precios e inventario"))),
    h(
      "nav",
      { clase: "pestanas inv-pestanas", role: "tablist", "aria-label": "Secciones de inventario" },
      ...PESTANAS.map(([p, ruta, texto, corto]) =>
        h(
          "a",
          { href: ruta, role: "tab", clase: `pestana${pestana === p ? " activa" : ""}`, "aria-selected": String(pestana === p) },
          h("span", { clase: "inv-pestana-largo" }, texto),
          h("span", { clase: "inv-pestana-corto", "aria-hidden": "true" }, corto),
        ),
      ),
    ),
    cuerpo,
  );
}

// se recuerdan mientras el panel esté abierto
let vista: VistaInventario = "tengo";
let dias: (typeof DIAS_PERIODO)[number] = 30;
let busqueda = "";
let textoHistorial = "";
let filtroMovs: FiltroMovimiento = "todos";
/** perfume con la ficha abierta (presentación) */
let fichaAbierta: number | null = null;
const POR_PAGINA = 60;
const fechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Un movimiento del historial. `alCorregir` agrega el botón Corregir (altas y bajas). */
function renglonMovimiento(m: MovimientoConPerfume, opciones: { conPerfume: boolean; todos?: MovimientoExistencia[]; alCorregir?: () => void; editor?: HTMLElement | null }): HTMLElement {
  const todos = opciones.todos ?? [];
  const corregido = sePuedeCorregir(m) && correccionesDe(m, todos).length > 0;
  const signo = m.cambio >= 0 ? 1 : -1;
  const cuenta = corregido ? signo * piezasEfectivas(m, todos) : m.cambio;
  return h(
    "article",
    { clase: `inv-mov${opciones.editor ? " abierto" : ""}`, role: "listitem" },
    opciones.conPerfume ? miniatura(m.imagenUrl, "", "mini inv-mov-foto") : null,
    h(
      "div",
      { clase: "inv-mov-texto" },
      opciones.conPerfume ? h("p", { clase: "inv-mov-perfume" }, `${m.marca} ${m.nombre}${m.ml ? ` · ${m.ml} ml` : ""}`) : null,
      h("p", { clase: opciones.conPerfume ? "inv-mov-que" : "inv-mov-perfume" }, tituloMovimiento(m)),
      h("p", { clase: "inv-mov-detalle" }, `${fechaHora.format(new Date(m.creadoEn))} · quedaron ${m.queda}${m.pedidoId ? ` · pedido #${m.pedidoId}` : ""}`),
      m.nota ? h("p", { clase: "inv-mov-nota" }, `“${m.nota}”`) : null,
      corregido ? h("p", { clase: "inv-mov-corregido" }, `Corregido: era ${fmtCambio(m.cambio)}, ahora cuenta ${fmtCambio(cuenta)}`) : null,
    ),
    h(
      "div",
      { clase: "inv-mov-lado" },
      h("span", { clase: `inv-mov-cambio ${cuenta > 0 ? "sube" : cuenta < 0 ? "baja" : ""}` }, fmtCambio(cuenta)),
      opciones.alCorregir && !opciones.editor ? h("button", { type: "button", clase: "inv-mov-boton", al: { click: opciones.alCorregir } }, "Corregir") : null,
    ),
    opciones.editor ?? null,
  );
}

// ------------------------------------------------------------ Consulta
function consulta(alSesionVencida: () => void): HTMLElement {
  let mostrar = POR_PAGINA;
  const filtros = h("div", { clase: "inv-filtros", role: "tablist", "aria-label": "Qué perfumes ver" });
  const herramientas = h("div", { clase: "inv-herramientas" });
  const periodo = h("div", { clase: "inv-periodo", role: "group", "aria-label": "Ventas de los últimos" });
  const acciones = h("div", { clase: "inv-acciones" });
  const lista = h("div", { clase: "inv-lista", role: "list" });
  const contador = h("p", { clase: "contador" });
  let filas: FilaInventario[] = [];

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar perfume… (tócalo para ver su historial)",
    "aria-label": "Buscar perfume",
    value: busqueda,
    al: { input: () => { busqueda = buscador.value; mostrar = POR_PAGINA; pintarLista(); } },
  });

  function calcular() {
    const desde = new Date(Date.now() - dias * 86_400_000);
    filas = armarInventario(estado.perfumes, estado.decants.frascos, estado.pedidos, desde, true);
  }

  /** Ficha de un perfume: atajos y sus últimos movimientos. */
  function ficha(f: FilaInventario): HTMLElement {
    const movs = h("div", { clase: "inv-movs", role: "list" }, cargando("Cargando historial…"));
    const atajo = (ruta: string, texto: string) => h("a", { clase: "boton boton-fantasma boton-chico", href: ruta }, texto);
    servicios.inventario
      .movimientos(f.presentacionId, 5)
      .then((m) =>
        vaciar(
          movs,
          ...(m.length
            ? conPerfume(m, estado.perfumes).map((x) => renglonMovimiento(x, { conPerfume: false }))
            : [h("p", { clase: "inv-vacio-chico" }, "Todavía no hay movimientos de este perfume.")]),
        ),
      )
      .catch((e) => {
        vaciar(movs, h("p", { clase: "campo-error" }, mensajeDe(e)));
        if (esDeSesion(e)) alSesionVencida();
      });
    const nombre = `${f.marca} ${f.nombre}`;
    return h(
      "div",
      { clase: "inv-ficha" },
      h(
        "div",
        { clase: "inv-ficha-acciones" },
        atajo(rutaAjuste("recepcion", f.presentacionId), "＋ Recibir mercancía"),
        atajo(rutaAjuste("existencia", f.presentacionId), "= Ajustar existencia"),
        atajo(`#/perfume/${f.perfumeId}`, "Editar perfume y precio"),
      ),
      h(
        "div",
        { clase: "inv-ficha-cabeza" },
        h("h3", { clase: "inv-ficha-titulo" }, "Últimos movimientos"),
        h("a", { clase: "inv-enlace", href: "#/inventario/historial", al: { click: () => { textoHistorial = nombre; } } }, "Ver todo →"),
      ),
      movs,
    );
  }

  function renglon(f: FilaInventario): HTMLElement {
    const tengo =
      f.piezas === null && f.frasco
        ? null
        : f.piezas === null
        ? h("span", { clase: "chip-estado inv-sobre-pedido" }, "Sobre pedido")
        : h("span", { clase: `chip-estado inv-piezas ${f.piezas > 0 ? "e-entregado" : "e-fiado"}` }, f.piezas > 0 ? plural(f.piezas, "pieza", "piezas") : "Agotado");
    const abierto = f.frasco
      ? h("span", { clase: "chip-estado e-comprado" }, f.frasco.sinMedir ? `Frasco abierto · ${fmtMl(f.frasco.mlVendido)} vendidos` : `Frasco abierto · quedan ${fmtMl(f.frasco.mlRestante)}`)
      : null;
    const vendido = [f.botellas ? plural(f.botellas, "botella", "botellas") : null, f.decants ? plural(f.decants, "decant", "decants") : null].filter(Boolean).join(" y ");
    const g = ganancia(f.precio, f.costo);
    const abiertaFicha = fichaAbierta === f.presentacionId;
    const alternar = () => {
      fichaAbierta = abiertaFicha ? null : f.presentacionId;
      pintarLista();
    };
    const fila = h(
      "article",
      { clase: `inv-renglon${f.surtir ? " inv-surtir" : ""}${abiertaFicha ? " abierto" : ""}`, role: "listitem" },
      h("span", { clase: "inv-renglon-foto", "aria-hidden": "true" }, miniatura(f.imagenUrl, "")),
      h(
        "div",
        { clase: "inv-renglon-nombre" },
        h("p", { clase: "renglon-marca" }, `${f.marca}${f.publicado ? "" : " · oculto"}`),
        h(
          "button",
          { type: "button", clase: "inv-abrir", "aria-expanded": String(abiertaFicha), al: { click: alternar } },
          `${f.nombre} · ${f.ml} ml`,
          h("span", { clase: "inv-flecha", "aria-hidden": "true" }, abiertaFicha ? " ▴" : " ▾"),
        ),
        h(
          "p",
          { clase: `inv-renglon-nota${f.motivo ? " inv-motivo" : ""}` },
          f.motivo ? `Surtir: ${f.motivo}` : vendido ? `Vendiste ${vendido} en ${dias} días` : `Sin ventas en ${dias} días`,
        ),
      ),
      h("div", { clase: "inv-renglon-estado" }, tengo, abierto),
      h(
        "div",
        { clase: "inv-renglon-precio" },
        h("p", { clase: "inv-precio" }, fmtPesos(f.precio)),
        h(
          "p",
          { clase: "inv-precio-detalle" },
          f.costo === null ? "sin costo" : `costo ${fmtPesos(f.costo)} · ganas ${g === null ? "—" : fmtPesos(g)} `,
          f.costo === null ? null : chipMargen(f.precio, f.costo),
        ),
      ),
      abiertaFicha ? ficha(f) : null,
    );
    // tocar en cualquier parte del renglón (menos botones, enlaces o la ficha) abre/cierra
    fila.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a, button, .inv-ficha")) return;
      alternar();
    });
    return fila;
  }

  function pintarLista() {
    const visibles = filtrarInventario(filas, vista, busqueda);
    contador.textContent = plural(visibles.length, "perfume", "perfumes");
    const vacio: Record<VistaInventario, string> = {
      surtir: "Nada urgente por surtir. Aquí salen los que se acabaron, los que se están acabando y los frascos de decants casi vacíos.",
      tengo: "No hay perfumes con piezas. Registra lo que te llegó en «Ajustes → Recepción de productos».",
      abiertos: "No tienes frascos abiertos para decants.",
      vendido: `No hay ventas en los últimos ${dias} días.`,
      parado: `Todo lo que tienes se vendió al menos una vez en los últimos ${dias} días.`,
      todos: "No hay perfumes en el catálogo.",
    };
    const pagina = visibles.slice(0, mostrar);
    vaciar(
      lista,
      ...(pagina.length ? pagina.map(renglon) : [h("div", { clase: "vacio" }, h("p", null, busqueda ? "Ningún perfume coincide. Prueba en «Todo»." : vacio[vista]))]),
      ...(visibles.length > mostrar
        ? [h("button", { type: "button", clase: "boton boton-fantasma inv-mas", al: { click: () => { mostrar += POR_PAGINA; pintarLista(); } } }, `Ver ${Math.min(POR_PAGINA, visibles.length - mostrar)} más`)]
        : []),
    );
  }

  function elegirVista(v: VistaInventario) {
    vista = v;
    mostrar = POR_PAGINA;
    pintar();
  }

  function pintar() {
    calcular();
    const r = resumirInventario(filas);
    // las tarjetas son el resumen Y el filtro (antes eran dos filas que decían lo mismo)
    const tarjeta = (v: VistaInventario, titulo: string, valor: string, nota: string, alerta = false) =>
      h(
        "button",
        { type: "button", role: "tab", "aria-selected": String(vista === v), clase: `inv-filtro${vista === v ? " activo" : ""}${alerta ? " alerta" : ""}`, al: { click: () => elegirVista(v) } },
        h("span", { clase: "inv-filtro-titulo" }, titulo),
        h("span", { clase: "inv-filtro-valor" }, valor),
        h("span", { clase: "inv-filtro-nota" }, nota),
      );
    vaciar(
      filtros,
      tarjeta("tengo", "Lo que tengo", plural(r.piezas, "pieza", "piezas"), `${fmtPesos(r.valorCosto)} a costo · ${fmtPesos(r.valorVenta)} a la venta`),
      tarjeta("surtir", "Para surtir", String(r.porSurtir), "se acabaron o casi", r.porSurtir > 0),
      tarjeta("abiertos", "Frascos abiertos", String(r.frascosAbiertos), "para decants"),
      tarjeta("vendido", "Lo que se vende", String(r.vendidos), `vendidos en ${dias} días`),
      tarjeta("parado", "Sin movimiento", String(r.sinMovimiento), r.sinMovimiento ? `${fmtPesos(r.valorParado)} parados · ${dias} días sin venta` : `todo se movió en ${dias} días`),
      tarjeta("todos", "Todo", String(r.perfumes), "el catálogo completo"),
    );
    const conPeriodo = vista !== "abiertos" && vista !== "todos";
    vaciar(
      periodo,
      ...(conPeriodo
        ? [
            h("span", { clase: "inv-periodo-texto" }, "Ventas de"),
            ...DIAS_PERIODO.map((d) =>
              h("button", { type: "button", clase: `inv-periodo-chip${dias === d ? " activo" : ""}`, "aria-pressed": String(dias === d), al: { click: () => { dias = d; pintar(); } } }, `${d} días`),
            ),
          ]
        : []),
    );
    const texto = vista === "surtir" ? listaParaSurtir(filas) : "";
    vaciar(
      acciones,
      ...(texto
        ? [
            h(
              "button",
              {
                type: "button",
                clase: "boton boton-fantasma boton-chico",
                al: {
                  click: () =>
                    void navigator.clipboard
                      .writeText(texto)
                      .then(() => avisar("Lista copiada.", "exito"))
                      .catch(() => avisar("No se pudo copiar. Usa el botón de WhatsApp.", "error")),
                },
              },
              "Copiar lista",
            ),
            h("a", { clase: "boton boton-primario boton-chico", href: "#/surtir" }, "Ver cuántas comprar"),
            h("a", { clase: "boton boton-fantasma boton-chico", href: `https://wa.me/?text=${encodeURIComponent(texto)}`, target: "_blank", rel: "noopener" }, "Mandármela por WhatsApp"),
          ]
        : []),
    );
    pintarLista();
  }

  const cuerpo = h("div", null, cargando());
  recargarDecants()
    .then(() => {
      vaciar(herramientas, buscador, periodo);
      vaciar(cuerpo, filtros, herramientas, acciones, contador, lista);
      pintar();
    })
    .catch((e) => {
      vaciar(cuerpo, h("p", { clase: "campo-error" }, mensajeDe(e)));
      if (esDeSesion(e)) alSesionVencida();
    });
  return cuerpo;
}

// ------------------------------------------------------------ Historial
function historial(alSesionVencida: () => void): HTMLElement {
  let mostrar = POR_PAGINA;
  let todos: MovimientoExistencia[] = [];
  let corrigiendo: number | null = null;
  const filtros = h("div", { clase: "inv-periodo", role: "group", "aria-label": "Qué movimientos" });
  const lista = h("div", { clase: "inv-movs", role: "list" }, cargando("Cargando historial…"));
  const contador = h("p", { clase: "contador" });
  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar: perfume, motivo o nota…",
    "aria-label": "Buscar en el historial",
    value: textoHistorial,
    al: { input: () => { textoHistorial = buscador.value; mostrar = POR_PAGINA; pintar(); } },
  });

  function pintarFiltros() {
    vaciar(
      filtros,
      ...(Object.entries(FILTROS_MOVIMIENTO) as [FiltroMovimiento, string][]).map(([f, t]) =>
        h(
          "button",
          { type: "button", clase: `inv-periodo-chip${filtroMovs === f ? " activo" : ""}`, "aria-pressed": String(filtroMovs === f), al: { click: () => { filtroMovs = f; mostrar = POR_PAGINA; pintarFiltros(); pintar(); } } },
          t,
        ),
      ),
    );
  }

  function pintar() {
    const visibles = filtrarMovimientos(conPerfume(todos, estado.perfumes), filtroMovs, textoHistorial);
    contador.textContent = `${plural(visibles.length, "movimiento", "movimientos")} · las altas y bajas viejas se corrigen aquí; una recepción mal capturada se borra en Ajustes → Recepción`;
    const pagina = visibles.slice(0, mostrar);
    vaciar(
      lista,
      ...(pagina.length
        ? pagina.map((m) =>
            renglonMovimiento(m, {
              conPerfume: true,
              todos,
              alCorregir: sePuedeCorregir(m) ? () => { corrigiendo = m.id; pintar(); } : undefined,
              editor:
                corrigiendo === m.id
                  ? editorCorreccion(m, todos, (guardado) => { corrigiendo = null; if (guardado) void cargar(); else pintar(); }, alSesionVencida)
                  : null,
            }),
          )
        : [h("div", { clase: "vacio" }, h("p", null, textoHistorial ? "Ningún movimiento coincide." : "Todavía no hay movimientos. Cada venta, recepción o ajuste aparece aquí."))]),
      ...(visibles.length > mostrar
        ? [h("button", { type: "button", clase: "boton boton-fantasma inv-mas", al: { click: () => { mostrar += POR_PAGINA; pintar(); } } }, `Ver ${Math.min(POR_PAGINA, visibles.length - mostrar)} más`)]
        : []),
    );
  }

  async function cargar() {
    try {
      todos = await servicios.inventario.movimientos(null, 300);
      pintar();
    } catch (e) {
      vaciar(lista, h("p", { clase: "campo-error" }, mensajeDe(e)));
      if (esDeSesion(e)) alSesionVencida();
    }
  }
  pintarFiltros();
  void cargar();
  return h("div", null, h("div", { clase: "inv-herramientas" }, buscador, filtros), contador, lista);
}
