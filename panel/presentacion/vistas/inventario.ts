/**
 * Precios e inventario, en una sola sección con pestañas para no ver
 * todo a la vez:
 *
 *   Consulta · Alta · Baja · Cambio · Precios
 *
 * Consulta: lo que tienes (piezas y frascos abiertos para decants), su
 * precio y ganancia, lo que vendiste en los últimos 30/60/90 días, lo
 * que conviene volver a comprar y el historial de movimientos. Tocar un
 * perfume abre su ficha con su historial y atajos a Alta/Baja/Cambio.
 * Alta, Baja y Cambio viven en inventario-mover.ts; Precios es la tabla
 * de precios y costos (precios-costos.ts).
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
  filtrarMovimientos,
  fmtCambio,
  tituloMovimiento,
  type FiltroMovimiento,
  type MovimientoConPerfume,
} from "../../negocio/inventario-movimientos";
import { ganancia } from "../../negocio/precios";
import type { MovimientoExistencia } from "../../../compartido/tipos";
import { estado, recargarDecants, servicios } from "../estado";
import { avisar, cargando, fmtPesos, h, vaciar } from "../ui";
import { chipMargen, miniatura } from "./catalogo";
import { formularioAltaBaja, seccionCambio } from "./inventario-mover";
import { vistaPreciosCostos } from "./precios-costos";
import "../../inventario.css";
import type { PestanaInventario } from "../../negocio/navegacion";

const PESTANAS: [PestanaInventario, string, string][] = [
  ["consulta", "#/inventario", "Consulta"],
  ["alta", "#/inventario/alta", "＋ Alta"],
  ["baja", "#/inventario/baja", "− Baja"],
  ["cambio", "#/inventario/cambio", "Cambio"],
  ["precios", "#/inventario/precios", "Precios"],
];

export function vistaInventario(pestana: PestanaInventario, presentacionId: number | null, alSesionVencida: () => void): HTMLElement {
  const cuerpo =
    pestana === "consulta"
      ? consulta(alSesionVencida)
      : pestana === "alta" || pestana === "baja"
      ? formularioAltaBaja(pestana, presentacionId, alSesionVencida)
      : pestana === "cambio"
      ? seccionCambio(presentacionId, alSesionVencida)
      : vistaPreciosCostos(alSesionVencida, true);
  return h(
    "section",
    { clase: `vista vista-inventario inv-${pestana}` },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Negocio"), h("h1", null, "Precios e inventario")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-fantasma", href: "#/compras/mercancia" }, "+ Registrar compra")),
    ),
    h(
      "nav",
      { clase: "pestanas inv-pestanas", role: "tablist", "aria-label": "Qué quieres hacer" },
      ...PESTANAS.map(([p, ruta, texto]) =>
        h("a", { href: ruta, role: "tab", clase: `pestana${pestana === p ? " activa" : ""}`, "aria-selected": String(pestana === p) }, texto),
      ),
    ),
    cuerpo,
  );
}


// se recuerdan mientras el panel esté abierto
type VistaConsulta = VistaInventario | "historial";
let vista: VistaConsulta = "tengo";
let dias: (typeof DIAS_PERIODO)[number] = 30;
let busqueda = "";
let filtroMovs: FiltroMovimiento = "todos";
/** perfume con la ficha abierta (presentación) */
let fichaAbierta: number | null = null;
const POR_PAGINA = 60;
const fechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function renglonMovimiento(m: MovimientoConPerfume, conPerfume_: boolean): HTMLElement {
  return h(
    "article",
    { clase: "inv-mov", role: "listitem" },
    conPerfume_ ? miniatura(m.imagenUrl, "", "mini inv-mov-foto") : null,
    h(
      "div",
      { clase: "inv-mov-texto" },
      conPerfume_ ? h("p", { clase: "inv-mov-perfume" }, `${m.marca} ${m.nombre}${m.ml ? ` · ${m.ml} ml` : ""}`) : null,
      h("p", { clase: conPerfume_ ? "inv-mov-detalle" : "inv-mov-perfume" }, tituloMovimiento(m)),
      h("p", { clase: "inv-mov-detalle" }, `${fechaHora.format(new Date(m.creadoEn))} · quedaron ${m.queda}${m.pedidoId ? ` · pedido #${m.pedidoId}` : ""}`),
      m.nota ? h("p", { clase: "inv-mov-nota" }, `“${m.nota}”`) : null,
    ),
    h("span", { clase: `inv-mov-cambio ${m.cambio > 0 ? "sube" : m.cambio < 0 ? "baja" : ""}` }, fmtCambio(m.cambio)),
  );
}

function consulta(alSesionVencida: () => void): HTMLElement {
  let mostrar = POR_PAGINA;
  /** historial de todos (se pide al abrir la pestaña Historial) */
  let movimientos: MovimientoExistencia[] | null = null;
  const resumen = h("div", { clase: "tarjetas-resumen" });
  const pestanas = h("div", { clase: "pestanas pestanas-chicas", role: "tablist" });
  const periodo = h("div", { clase: "chips-pago", role: "group", "aria-label": "Periodo de ventas" });
  const filtrosMovs = h("div", { clase: "chips-pago", role: "group", "aria-label": "Qué movimientos" });
  const acciones = h("div", { clase: "inventario-acciones" });
  const lista = h("div", { clase: "lista", role: "list" });
  const contador = h("p", { clase: "contador" });
  let filas: FilaInventario[] = [];

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar perfume…",
    "aria-label": "Buscar",
    value: busqueda,
    al: { input: () => { busqueda = buscador.value; mostrar = POR_PAGINA; pintarLista(); } },
  });

  function calcular() {
    const desde = new Date(Date.now() - dias * 86_400_000);
    filas = armarInventario(estado.perfumes, estado.decants.frascos, estado.pedidos, desde, true);
  }

  /** Ficha de un perfume: atajos y su historial. */
  function ficha(f: FilaInventario): HTMLElement {
    const historial = h("div", { clase: "inv-movs", role: "list" }, cargando("Cargando historial…"));
    const atajo = (ruta: string, texto: string, clase = "boton-fantasma") => h("a", { clase: `boton ${clase} boton-chico`, href: ruta }, texto);
    servicios.inventario
      .movimientos(f.presentacionId, 30)
      .then((movs) =>
        vaciar(
          historial,
          ...(movs.length
            ? conPerfume(movs, estado.perfumes).map((m) => renglonMovimiento(m, false))
            : [h("p", { clase: "inv-vacio-chico" }, "Todavía no hay movimientos de este perfume.")]),
        ),
      )
      .catch((e) => {
        vaciar(historial, h("p", { clase: "campo-error" }, mensajeDe(e)));
        if (esDeSesion(e)) alSesionVencida();
      });
    return h(
      "div",
      { clase: "inv-ficha" },
      h(
        "div",
        { clase: "inv-ficha-acciones" },
        atajo(`#/inventario/alta/${f.presentacionId}`, "＋ Alta"),
        f.piezas && f.piezas > 0 ? atajo(`#/inventario/baja/${f.presentacionId}`, "− Baja") : null,
        atajo(`#/inventario/cambio/${f.presentacionId}`, "Fijar cantidad"),
        atajo(`#/perfume/${f.perfumeId}`, "Editar perfume y precio"),
      ),
      h("h3", { clase: "inv-ficha-titulo" }, "Historial"),
      historial,
    );
  }

  function renglon(f: FilaInventario): HTMLElement {
    const tengo =
      f.piezas === null && f.frasco
        ? null
        : f.piezas === null
        ? h("span", { clase: "chip-estado inv-sobre-pedido" }, "Sobre pedido")
        : h("span", { clase: `chip-estado ${f.piezas > 0 ? "e-entregado" : "e-fiado"}` }, f.piezas > 0 ? `${f.piezas} ${f.piezas === 1 ? "pieza" : "piezas"}` : "Agotado");
    const abierto = f.frasco
      ? h(
          "span",
          { clase: "chip-estado e-comprado" },
          f.frasco.sinMedir ? `Abierto · ${fmtMl(f.frasco.mlVendido)} vendidos` : `Abierto · quedan ${fmtMl(f.frasco.mlRestante)} de ${fmtMl(f.frasco.capacidad)}`,
        )
      : null;
    const vendido = [
      f.botellas ? `${f.botellas} ${f.botellas === 1 ? "botella" : "botellas"}` : null,
      f.decants ? `${f.decants} ${f.decants === 1 ? "decant" : "decants"} (${fmtMl(f.mlDecants)})` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const g = ganancia(f.precio, f.costo);
    const abiertaFicha = fichaAbierta === f.presentacionId;
    const fila = h(
      "article",
      { clase: `renglon renglon-inventario${f.surtir ? " inv-surtir" : ""}${abiertaFicha ? " inv-con-ficha" : ""}`, role: "listitem" },
      h("span", { clase: "renglon-foto", "aria-hidden": "true" }, miniatura(f.imagenUrl, "")),
      h(
        "div",
        { clase: "renglon-nombre" },
        h("p", { clase: "renglon-marca" }, `${f.marca}${f.publicado ? "" : " · de tu colección / oculto"}`),
        h(
          "button",
          { type: "button", clase: "renglon-titulo inv-abrir", "aria-expanded": String(abiertaFicha), al: { click: () => { fichaAbierta = abiertaFicha ? null : f.presentacionId; pintarLista(); } } },
          `${f.nombre} · ${f.ml} ml`,
          h("span", { clase: "inv-flecha", "aria-hidden": "true" }, abiertaFicha ? " ▴" : " ▾"),
        ),
        f.motivo ? h("p", { clase: "renglon-detalle inv-motivo" }, `Surtir: ${f.motivo}`) : null,
      ),
      h("div", { clase: "renglon-etiquetas" }, tengo, abierto),
      h(
        "dl",
        { clase: "renglon-cifras" },
        h("div", null, h("dt", null, "Precio"), h("dd", null, fmtPesos(f.precio))),
        h("div", null, h("dt", null, "Costo"), h("dd", null, fmtPesos(f.costo))),
        h("div", null, h("dt", null, "Ganas"), h("dd", { clase: "inv-ganas" }, g === null ? "—" : fmtPesos(g), " ", chipMargen(f.precio, f.costo))),
        h("div", null, h("dt", null, `Vendido ${dias} días`), h("dd", null, vendido || "—")),
      ),
      abiertaFicha ? ficha(f) : null,
    );
    // tocar la foto o el renglón (no un botón/enlace) también abre la ficha
    fila.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a, button, .inv-ficha")) return;
      fichaAbierta = abiertaFicha ? null : f.presentacionId;
      pintarLista();
    });
    return fila;
  }

  function pintarHistorial() {
    if (movimientos === null) {
      vaciar(lista, cargando("Cargando historial…"));
      contador.textContent = "";
      servicios.inventario
        .movimientos(null, 300)
        .then((m) => {
          movimientos = m;
          if (vista === "historial") pintarHistorial();
        })
        .catch((e) => {
          vaciar(lista, h("p", { clase: "campo-error" }, mensajeDe(e)));
          if (esDeSesion(e)) alSesionVencida();
        });
      return;
    }
    const visibles = filtrarMovimientos(conPerfume(movimientos, estado.perfumes), filtroMovs, busqueda);
    contador.textContent = `${visibles.length} ${visibles.length === 1 ? "movimiento" : "movimientos"} (los 300 más recientes)`;
    const pagina = visibles.slice(0, mostrar);
    vaciar(
      lista,
      ...(pagina.length
        ? pagina.map((m) => renglonMovimiento(m, true))
        : [h("div", { clase: "vacio" }, h("p", null, busqueda ? "Ningún movimiento coincide." : "Todavía no hay movimientos. Cada venta, compra, alta o baja aparece aquí."))]),
      ...(visibles.length > mostrar ? [botonMas(visibles.length)] : []),
    );
  }

  function botonMas(total: number) {
    return h("button", { type: "button", clase: "boton boton-fantasma inv-mas", al: { click: () => { mostrar += POR_PAGINA; pintarLista(); } } }, `Ver ${Math.min(POR_PAGINA, total - mostrar)} más`);
  }

  function pintarLista() {
    if (vista === "historial") return pintarHistorial();
    const visibles = filtrarInventario(filas, vista, busqueda);
    contador.textContent = `${visibles.length} ${visibles.length === 1 ? "perfume" : "perfumes"}`;
    const vacio: Record<VistaInventario, string> = {
      surtir: "Nada urgente por surtir. Aquí salen los que se acabaron, los que se están acabando y los frascos de decants casi vacíos.",
      tengo: "No hay perfumes con piezas. Dales de alta en la pestaña Alta o registra tu mercancía en Compras.",
      abiertos: "No tienes frascos abiertos para decants.",
      vendido: `No hay ventas en los últimos ${dias} días.`,
      todos: "No hay perfumes en el catálogo.",
    };
    const pagina = visibles.slice(0, mostrar);
    vaciar(
      lista,
      ...(pagina.length ? pagina.map(renglon) : [h("div", { clase: "vacio" }, h("p", null, busqueda ? "Ningún perfume coincide. Prueba en «Todo el catálogo»." : vacio[vista]))]),
      ...(visibles.length > mostrar ? [botonMas(visibles.length)] : []),
    );
  }

  function pintarAcciones() {
    const texto = listaParaSurtir(filas);
    vaciar(
      acciones,
      ...(vista === "surtir" && texto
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
              "Copiar lista para surtir",
            ),
            h("a", { clase: "boton boton-fantasma boton-chico", href: `https://wa.me/?text=${encodeURIComponent(texto)}`, target: "_blank", rel: "noopener" }, "Mandármela por WhatsApp"),
          ]
        : []),
    );
  }

  function elegirVista(v: VistaConsulta) {
    vista = v;
    mostrar = POR_PAGINA;
    pintar();
  }

  function pintar() {
    calcular();
    const r = resumirInventario(filas);
    const tarjeta = (titulo: string, valor: string, nota: string, v: VistaInventario, alerta = false) =>
      h(
        "button",
        { type: "button", clase: `tarjeta-resumen${alerta ? " alerta" : ""}`, al: { click: () => elegirVista(v) } },
        h("p", { clase: "tarjeta-titulo" }, titulo),
        h("p", { clase: "tarjeta-valor" }, valor),
        h("p", { clase: "tarjeta-nota" }, nota),
      );
    vaciar(
      resumen,
      tarjeta("Piezas", String(r.piezas), `${r.perfumesConPiezas} ${r.perfumesConPiezas === 1 ? "perfume" : "perfumes"}`, "tengo"),
      tarjeta("Vale (a costo)", fmtPesos(r.valorCosto), "lo que tienes en piezas", "tengo"),
      tarjeta("Por surtir", String(r.porSurtir), "se acabaron o se están acabando", "surtir", r.porSurtir > 0),
      tarjeta("Frascos abiertos", String(r.frascosAbiertos), "para decants", "abiertos"),
    );
    const opciones: [VistaConsulta, string][] = [
      ["tengo", `Lo que tengo (${r.perfumesConPiezas})`],
      ["surtir", `Para surtir (${r.porSurtir})`],
      ["abiertos", `Abiertos (${r.frascosAbiertos})`],
      ["vendido", "Lo que se vende"],
      ["todos", "Todo el catálogo"],
      ["historial", "Historial"],
    ];
    vaciar(
      pestanas,
      ...opciones.map(([v, t]) =>
        h("button", { type: "button", role: "tab", clase: `pestana${vista === v ? " activa" : ""}`, "aria-selected": String(vista === v), al: { click: () => elegirVista(v) } }, t),
      ),
    );
    periodo.hidden = vista === "historial" || vista === "abiertos";
    vaciar(
      periodo,
      h("span", { clase: "inv-periodo-texto" }, "Ventas de los últimos"),
      ...DIAS_PERIODO.map((d) =>
        h(
          "button",
          { type: "button", clase: `chip-pago${dias === d ? " activa" : ""}`, "aria-pressed": String(dias === d), al: { click: () => { dias = d; pintar(); } } },
          `${d} días`,
        ),
      ),
    );
    filtrosMovs.hidden = vista !== "historial";
    vaciar(
      filtrosMovs,
      ...(Object.entries(FILTROS_MOVIMIENTO) as [FiltroMovimiento, string][]).map(([f, t]) =>
        h(
          "button",
          { type: "button", clase: `chip-pago${filtroMovs === f ? " activa" : ""}`, "aria-pressed": String(filtroMovs === f), al: { click: () => { filtroMovs = f; mostrar = POR_PAGINA; pintar(); } } },
          t,
        ),
      ),
    );
    buscador.placeholder = vista === "historial" ? "Buscar en el historial: perfume, motivo o nota…" : "Buscar perfume…";
    pintarAcciones();
    pintarLista();
  }

  const cuerpo = h("div", null, cargando());
  recargarDecants()
    .then(() => {
      vaciar(
        cuerpo,
        h("p", { clase: "panel-ayuda" }, "Toca un perfume para ver su historial y darle alta, baja o cambiar la cantidad."),
        resumen,
        pestanas,
        periodo,
        filtrosMovs,
        h("div", { clase: "barra barra-sola" }, buscador),
        acciones,
        contador,
        lista,
      );
      pintar();
    })
    .catch((e) => {
      vaciar(cuerpo, h("p", { clase: "campo-error" }, mensajeDe(e)));
      if (esDeSesion(e)) alSesionVencida();
    });
  return cuerpo;
}
