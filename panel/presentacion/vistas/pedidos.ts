/** Pedidos: lista por estado, ficha con historial y alta manual. */
import type { EstadoPedido, FiltroPedidos, FormaPago, OrdenDePedidos, PagoDePedidos, PedidoAdmin, VistaDePedidos } from "../../../compartido/tipos";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  esDecantPorEntregar,
  ESTADOS,
  advertenciaAlAvanzar,
  enlaceWhatsApp,
  esActivo,
  mensajeParaCliente,
  siguienteEstado,
  transicionesDe,
  gananciaDe,
  FORMAS_PAGO,
  descuentoBienvenida,
  esPrimeraCompra,
  puedeCambiarPrecio,
  cambioDePrecio,
} from "../../negocio/ventas";
import {
  FILTRO_INICIAL,
  NOMBRE_DE_PAGO,
  PEDIDOS_POR_PAGINA,
  estadoDePago,
  hayFiltros,
  historialDeCambios,
  palabrasDeBusqueda,
  rangoDePagina,
  totalDePaginas,
  type ResumenDePendientes,
} from "../../negocio/pedidos-consulta";
import { cargarPedido, estado, servicios } from "../estado";
import { avisar, campo, cargando, estadoDeError, icono, iconoWhatsApp, confirmar, conBotonOcupado, fmtPesos, h, marcarErrores, selector, vaciar } from "../ui";
import { darBoletoAlEntregar } from "../rifa-en-venta";
import { enlaceVolver } from "../navegacion";
import { formularioCambiarCliente } from "../cambiar-cliente";
import { panelDevolucion } from "../devolucion";
import { cargarLogosDeMarca, logoDeMarca, nombreDeEtiqueta, preferencias, tarjetaEtiqueta } from "../etiqueta";
import { armarEtiqueta } from "../../negocio/etiquetas";
import { miniatura } from "./catalogo";
import { avisoQrCuenta, botonQrCuenta } from "../qr-cuenta";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" });
const fechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function chipEstado(e: EstadoPedido): HTMLElement {
  return h("span", { clase: `chip-estado e-${e}` }, ESTADOS[e].nombre);
}

function nombrePerfume(p: PedidoAdmin): string {
  return p.perfume ? `${p.marca ?? ""} ${p.perfume}`.trim() : "Perfume no disponible";
}

/** Botón "Avanzar" con confirmación y aviso de anticipo/saldo. */
/** Pedido de decant: un solo paso, que descuenta los ml del frasco y da su boleto de la rifa. */
function botonEntregarDecant(p: PedidoAdmin, alTerminar: () => void, alSesionVencida: () => void): HTMLElement {
  const b = h(
    "button",
    {
      type: "button",
      clase: "boton boton-primario boton-chico",
      al: {
        click: async () => {
          const fiado = p.saldo > 0;
          if (
            fiado &&
            !(await confirmar({
              titulo: "¿Entregarlo como fiado?",
              texto: `Le faltan ${fmtPesos(p.saldo)} por pagar. Si se lo lleva así, queda en «Me deben». Si te va a pagar ahora, cancela y registra primero el pago.`,
              aceptar: "Sí, entregar fiado",
            }))
          ) return;
          try {
            await conBotonOcupado(b, "…", () => servicios.ventas.entregarDecant(p, fiado));
            avisar(`Pedido #${p.id}: decant entregado. Se descontaron ${p.decantMl} ml del frasco.`, "exito");
            await darBoletoAlEntregar(p.id);
            alTerminar();
          } catch (e) {
            avisar(e instanceof ErrorDeValidacion ? (e.problemas[0]?.mensaje ?? mensajeDe(e)) : mensajeDe(e), "error");
            if (esDeSesion(e)) alSesionVencida();
          }
        },
      },
    },
    "Entregar decant",
  );
  return b;
}

export function botonAvanzar(p: PedidoAdmin, alTerminar: () => void, alSesionVencida: () => void): HTMLElement | null {
  if (esDecantPorEntregar(p)) return botonEntregarDecant(p, alTerminar, alSesionVencida);
  const sig = siguienteEstado(p.estado);
  if (!sig) return null;
  const b = h(
    "button",
    {
      type: "button",
      clase: "boton boton-primario boton-chico",
      al: {
        click: async () => {
          const aviso = advertenciaAlAvanzar(p, sig);
          if (aviso && !(await confirmar({ titulo: `¿${ESTADOS[sig].accion}?`, texto: aviso, aceptar: "Sí, continuar" }))) return;
          try {
            await conBotonOcupado(b, "…", () => servicios.ventas.cambiarEstado(p, sig));
            avisar(`Pedido #${p.id}: ${ESTADOS[sig].nombre}.`, "exito");
            if (sig === "entregado") await darBoletoAlEntregar(p.id);
            alTerminar();
          } catch (e) {
            avisar(mensajeDe(e), "error");
            if (esDeSesion(e)) alSesionVencida();
          }
        },
      },
    },
    ESTADOS[sig].accion,
  );
  return b;
}

// ------------------------------------------------------------ lista
// Lo que se recuerda mientras el panel esté abierto (al volver de una
// ficha quedas en la misma pestaña, página y filtros).
let filtro: FiltroPedidos = { ...FILTRO_INICIAL };
let textoBuscado = "";
let pagina = 1;
let modo: "lista" | "tablero" = "lista";

const OPCIONES_DE_VISTA: [VistaDePedidos, string][] = [
  ["activos", "En curso"],
  ["consultado", "Solicitados"],
  ["apartado", "Apartados"],
  ["comprado", "Comprados"],
  ["entregado", "Entregados"],
  ["cancelado", "Cancelados"],
  ["todos", "Todos"],
];

/** Indicador de cobro: pagado, abonado, sin pago o fiado. */
export function chipPago(p: Pick<PedidoAdmin, "estado" | "anticipo" | "saldo">): HTMLElement | null {
  const e = estadoDePago(p);
  return e === "no-aplica" ? null : h("span", { clase: `indicador pago-${e}` }, NOMBRE_DE_PAGO[e]);
}

/**
 * Pedidos: la lista se filtra, ordena y pagina EN LA BASE. Cada cambio
 * de pestaña, filtro o página pide solo esos 25 renglones; los
 * contadores de arriba salen de una consulta ligera aparte.
 */
export function vistaPedidos(alSesionVencida: () => void): HTMLElement {
  const indicadores = h("div", { clase: "indicadores" });
  const pestanas = h("div", { clase: "pestanas-linea", role: "tablist" });
  const cuerpo = h("div", { clase: "pedidos-cuerpo" });
  const pie = h("div", { clase: "paginacion" });
  let conteos: ResumenDePendientes | null = null;
  let turno = 0;

  const fallo = (e: unknown) => {
    if (esDeSesion(e)) {
      avisar(mensajeDe(e), "error");
      alSesionVencida();
      return true;
    }
    return false;
  };

  // ---------------------------------------------------- contadores
  async function cargarResumen() {
    try {
      conteos = await servicios.ventas.resumenDePendientes();
      pintarIndicadores();
      pintarPestanas();
    } catch (e) {
      if (fallo(e)) return;
      vaciar(indicadores, h("p", { clase: "indicadores-error" }, `No se pudieron cargar los totales: ${mensajeDe(e)} `, h("button", { type: "button", clase: "enlace", al: { click: () => void cargarResumen() } }, "Reintentar")));
    }
  }

  function pintarIndicadores() {
    const r = conteos;
    if (!r) return vaciar(indicadores, cargando("Sumando…"));
    const ir = (v: VistaDePedidos) => () => { filtro = { ...filtro, vista: v }; pagina = 1; pintarPestanas(); void cargar(); };
    const uno = (titulo: string, valor: string, nota: string, al?: () => void, alerta = false) =>
      h(
        al ? "button" : "div",
        { clase: `indicador-dato${alerta ? " alerta" : ""}`, type: al ? "button" : undefined, al: al ? { click: al } : undefined },
        h("span", { clase: "indicador-titulo" }, titulo),
        h("span", { clase: "indicador-valor" }, valor),
        h("span", { clase: "indicador-nota" }, nota),
      );
    vaciar(
      indicadores,
      uno("Por confirmar", String(r.solicitados), "solicitudes nuevas", ir("consultado"), r.solicitados > 0),
      uno("Por comprar", String(r.apartados), "ya dieron anticipo", ir("apartado")),
      uno("Por entregar", String(r.comprados), "ya los tienes", ir("comprado")),
      uno("Por cobrar", fmtPesos(r.porCobrar), `${fmtPesos(r.anticiposEnCurso)} en anticipos`),
      h(
        "a",
        { clase: `indicador-dato${r.fiado > 0 ? " alerta" : ""}`, href: "#/deudores" },
        h("span", { clase: "indicador-titulo" }, "Te deben (fiado)"),
        h("span", { clase: "indicador-valor" }, fmtPesos(r.fiado)),
        h("span", { clase: "indicador-nota" }, r.fiado > 0 ? `${r.deudores} ${r.deudores === 1 ? "persona" : "personas"} · ver quién →` : "nadie te debe"),
      ),
    );
  }

  function pintarPestanas() {
    const cuenta = (v: VistaDePedidos): number | null => {
      if (!conteos) return null;
      const c = conteos.conteo;
      if (v === "activos") return c.consultado + c.apartado + c.comprado;
      if (v === "todos") return c.consultado + c.apartado + c.comprado + c.entregado + c.cancelado;
      return c[v];
    };
    vaciar(
      pestanas,
      ...OPCIONES_DE_VISTA.map(([v, t]) => {
        const n = cuenta(v);
        return h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana-linea${filtro.vista === v ? " activa" : ""}`,
            "aria-selected": String(filtro.vista === v),
            al: { click: () => { filtro = { ...filtro, vista: v }; pagina = 1; pintarPestanas(); pintarHerramientas(); void cargar(); } },
          },
          t,
          n === null ? null : h("span", { clase: "pestana-cuenta" }, String(n)),
        );
      }),
    );
  }

  // ---------------------------------------------------- filtros
  let espera = 0;
  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar #pedido, cliente, teléfono o perfume…",
    "aria-label": "Buscar pedidos",
    value: textoBuscado,
    al: {
      input: () => {
        textoBuscado = buscador.value;
        // se espera a que dejes de escribir para no lanzar una consulta por letra
        window.clearTimeout(espera);
        espera = window.setTimeout(() => { filtro = { ...filtro, palabras: palabrasDeBusqueda(textoBuscado) }; pagina = 1; pintarHerramientas(); void cargar(); }, 320);
      },
    },
  });
  const cambiar = (cambios: Partial<FiltroPedidos>) => { filtro = { ...filtro, ...cambios }; pagina = 1; pintarHerramientas(); void cargar(); };
  const fechaDe = (valor: string | null, al: (v: string | null) => void, etiqueta: string) =>
    h("input", { type: "date", clase: "filtro-fecha", value: valor ?? "", "aria-label": etiqueta, title: etiqueta, al: { change: (e: Event) => al((e.target as HTMLInputElement).value || null) } });
  const herramientas = h("div", { clase: "herramientas", role: "search" });

  function pintarHerramientas() {
    const pago = selector(
      [{ valor: "todos", texto: "Pago: todos" }, { valor: "pagados", texto: "Pagados" }, { valor: "con-saldo", texto: "Con saldo" }],
      filtro.pago,
      (v) => cambiar({ pago: v as PagoDePedidos }),
      { "aria-label": "Filtrar por pago", clase: "filtro-select" },
    );
    const forma = selector(
      [{ valor: "", texto: "Forma de pago: todas" }, ...(Object.entries(FORMAS_PAGO) as [FormaPago, string][]).map(([v, t]) => ({ valor: v, texto: t }))],
      filtro.forma ?? "",
      (v) => cambiar({ forma: (v || null) as FormaPago | null }),
      { "aria-label": "Filtrar por forma de pago", clase: "filtro-select" },
    );
    const orden = selector(
      [{ valor: "recientes", texto: "Más recientes" }, { valor: "antiguos", texto: "Más antiguos" }, { valor: "precio", texto: "Mayor precio" }, { valor: "saldo", texto: "Mayor saldo" }],
      filtro.orden,
      (v) => cambiar({ orden: v as OrdenDePedidos }),
      { "aria-label": "Ordenar", clase: "filtro-select" },
    );
    const cambiarModo = (m: "lista" | "tablero") => () => { modo = m; pintarHerramientas(); void cargar(); };
    const piezas: (HTMLElement | null)[] = [
      buscador,
      h("div", { clase: "filtro-rango" }, fechaDe(filtro.desde, (v) => cambiar({ desde: v }), "Desde"), h("span", { "aria-hidden": "true" }, "–"), fechaDe(filtro.hasta, (v) => cambiar({ hasta: v }), "Hasta")),
      pago,
      forma,
      orden,
      hayFiltros(filtro)
        ? h("button", { type: "button", clase: "enlace", al: { click: () => { textoBuscado = ""; buscador.value = ""; filtro = { ...FILTRO_INICIAL, vista: filtro.vista, orden: filtro.orden }; pagina = 1; pintarHerramientas(); void cargar(); } } }, "Quitar filtros")
        : null,
      // el tablero solo tiene sentido para lo que está en curso (3 pasos)
      filtro.vista === "activos"
        ? h(
            "div",
            { clase: "segmento", role: "group", "aria-label": "Cómo ver los pedidos" },
            h("button", { type: "button", clase: modo === "lista" ? "activo" : "", "aria-pressed": String(modo === "lista"), al: { click: cambiarModo("lista") } }, icono("lista"), "Lista"),
            h("button", { type: "button", clase: modo === "tablero" ? "activo" : "", "aria-pressed": String(modo === "tablero"), al: { click: cambiarModo("tablero") } }, icono("tablero"), "Tablero"),
          )
        : null,
    ];
    vaciar(herramientas, ...piezas.filter((x): x is HTMLElement => x !== null));
  }

  // ---------------------------------------------------- renglones
  const recargarTodo = () => { void cargarResumen(); void cargar(); };

  function abrir(p: PedidoAdmin) {
    abrirVistaRapida(p, { alCambiar: recargarTodo, alSesionVencida });
  }

  function renglon(p: PedidoAdmin): HTMLElement {
    const wa = enlaceWhatsApp(p.clienteTelefono, mensajeParaCliente(p));
    const tr = h(
      "tr",
      { clase: esActivo(p.estado) ? "" : "atenuado", tabindex: 0, al: { click: () => abrir(p), keydown: (e: Event) => { if ((e as KeyboardEvent).key === "Enter" && e.target === tr) abrir(p); } } },
      h("td", { clase: "col-pedido" }, h("span", { clase: "pedido-numero" }, `#${p.id}`), h("span", { clase: "pedido-fecha" }, fecha.format(new Date(p.creadoEn)))),
      h(
        "td",
        { clase: "col-producto" },
        h(
          "div",
          { clase: "celda-producto" },
          miniatura(p.imagenUrl, "", "mini mini-tabla"),
          h("div", null, h("span", { clase: "producto-nombre" }, nombrePerfume(p)), h("span", { clase: "producto-detalle" }, p.ml ? `${p.decantMl ? "Decant " : ""}${p.ml} ml` : "")),
        ),
      ),
      h("td", { clase: "col-cliente" }, h("div", { clase: "celda-cliente" }, h("span", null, p.clienteNombre ?? "Cliente"), p.ciudadEntrega ? h("span", { clase: "producto-detalle" }, p.ciudadEntrega) : null)),
      h("td", { clase: "col-estado" }, h("div", { clase: "celda-estado" }, h("span", { clase: `indicador estado-${p.estado}` }, ESTADOS[p.estado].nombre), chipPago(p))),
      h("td", { clase: "num", dataset: { titulo: "Total" } }, fmtPesos(p.precioPactado)),
      h("td", { clase: `num${p.saldo > 0 && p.estado !== "cancelado" ? " con-saldo" : ""}`, dataset: { titulo: "Saldo" } }, p.estado === "cancelado" ? "—" : fmtPesos(p.saldo)),
      h(
        "td",
        { clase: "col-acciones", al: { click: (e: Event) => e.stopPropagation() } },
        h(
          "div",
          { clase: "celda-acciones" },
          wa ? h("a", { clase: "boton-wa", href: wa, target: "_blank", rel: "noopener", title: "Mandar mensaje por WhatsApp", "aria-label": "WhatsApp" }, iconoWhatsApp()) : null,
          botonAvanzar(p, recargarTodo, alSesionVencida),
        ),
      ),
    );
    return tr;
  }

  function tabla(filas: PedidoAdmin[]): HTMLElement {
    return h(
      "table",
      { clase: "tabla tabla-pedidos" },
      h("thead", null, h("tr", null, h("th", null, "Pedido"), h("th", null, "Producto"), h("th", null, "Cliente"), h("th", null, "Estado"), h("th", { clase: "num" }, "Total"), h("th", { clase: "num" }, "Saldo"), h("th", null, h("span", { clase: "solo-lectores" }, "Acciones")))),
      h("tbody", null, filas.map(renglon)),
    );
  }

  /** Tablero de lo que está en curso: una columna por paso. */
  function tablero(filas: PedidoAdmin[]): HTMLElement {
    const columnas: EstadoPedido[] = ["consultado", "apartado", "comprado"];
    return h(
      "div",
      { clase: "tablero-pedidos" },
      columnas.map((e) => {
        const suyos = filas.filter((p) => p.estado === e);
        return h(
          "section",
          { clase: "tablero-columna", "aria-label": ESTADOS[e].nombre },
          h("header", null, h("span", { clase: `indicador estado-${e}` }, ESTADOS[e].nombre), h("span", { clase: "pestana-cuenta" }, String(suyos.length))),
          suyos.length
            ? suyos.map((p) =>
                h(
                  "article",
                  { clase: "tablero-tarjeta", tabindex: 0, al: { click: () => abrir(p) } },
                  h("div", { clase: "tablero-tarjeta-arriba" }, miniatura(p.imagenUrl, "", "mini mini-tabla"), h("div", null, h("span", { clase: "producto-nombre" }, nombrePerfume(p)), h("span", { clase: "producto-detalle" }, `#${p.id} · ${p.clienteNombre ?? "Cliente"}`))),
                  h("div", { clase: "tablero-tarjeta-abajo", al: { click: (ev: Event) => ev.stopPropagation() } }, h("span", { clase: p.saldo > 0 ? "con-saldo" : "" }, p.saldo > 0 ? `Falta ${fmtPesos(p.saldo)}` : "Pagado"), botonAvanzar(p, recargarTodo, alSesionVencida)),
                ),
              )
            : h("p", { clase: "tablero-vacio" }, "Nada aquí"),
        );
      }),
    );
  }

  // ---------------------------------------------------- carga
  async function cargar() {
    const mio = ++turno;
    const enTablero = modo === "tablero" && filtro.vista === "activos";
    // lo anterior se queda a la vista, atenuado, mientras llega lo nuevo
    cuerpo.classList.add("cargando-encima");
    cuerpo.setAttribute("aria-busy", "true");
    if (!cuerpo.firstChild) vaciar(cuerpo, cargando("Cargando pedidos…"));
    try {
      const r = await servicios.ventas.buscarPedidos(filtro, enTablero ? 1 : pagina, enTablero ? 200 : PEDIDOS_POR_PAGINA);
      if (mio !== turno) return; // llegó tarde: ya se pidió otra cosa
      // la última página se quedó vacía (borraste o avanzaste el último): una atrás
      if (!enTablero && r.filas.length === 0 && r.total > 0 && pagina > 1) {
        pagina = totalDePaginas(r.total);
        return void cargar();
      }
      const aviso = r.parcial ? h("p", { clase: "nota-filtro" }, "El filtro por forma de pago revisa los 500 pagos más recientes de esa forma.") : null;
      if (r.filas.length === 0) {
        vaciar(
          cuerpo,
          h(
            "div",
            { clase: "vacio" },
            h("p", null, hayFiltros(filtro) ? "Ningún pedido cumple con esos filtros." : filtro.vista === "activos" ? "No hay pedidos en curso. Cuando un cliente aparte en la página, aparece aquí." : "No hay pedidos en esta vista."),
            hayFiltros(filtro) ? null : h("a", { clase: "boton boton-fantasma", href: "#/pedidos/nuevo" }, "Registrar un pedido"),
          ),
        );
      } else {
        vaciar(cuerpo, ...(aviso ? [aviso] : []), enTablero ? tablero(r.filas) : tabla(r.filas));
      }
      pintarPie(r.total, enTablero);
    } catch (e) {
      if (mio !== turno || fallo(e)) return;
      // un error NO es una lista vacía: se dice y se puede reintentar
      vaciar(cuerpo, estadoDeError(mensajeDe(e), () => void cargar()));
      vaciar(pie);
    } finally {
      if (mio === turno) {
        cuerpo.classList.remove("cargando-encima");
        cuerpo.removeAttribute("aria-busy");
      }
    }
  }

  function pintarPie(total: number, enTablero: boolean) {
    if (enTablero) return vaciar(pie, h("span", { clase: "paginacion-rango" }, `${total} en curso`));
    const paginas = totalDePaginas(total);
    const ir = (n: number) => () => { pagina = n; void cargar(); window.scrollTo({ top: 0 }); };
    vaciar(
      pie,
      h("span", { clase: "paginacion-rango" }, rangoDePagina(pagina, total)),
      h(
        "div",
        { clase: "paginacion-botones" },
        h("button", { type: "button", clase: "boton boton-fantasma boton-chico", disabled: pagina <= 1, al: { click: ir(pagina - 1) } }, "← Anterior"),
        h("span", { clase: "paginacion-pagina" }, `Página ${pagina} de ${paginas}`),
        h("button", { type: "button", clase: "boton boton-fantasma boton-chico", disabled: pagina >= paginas, al: { click: ir(pagina + 1) } }, "Siguiente →"),
      ),
    );
  }

  const vista = h(
    "section",
    { clase: "vista vista-pedidos" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Ventas"), h("h1", null, "Pedidos")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-fantasma", href: "#/pedidos/nuevo" }, "+ Pedido"), h("a", { clase: "boton boton-primario", href: "#/venta" }, "+ Venta")),
    ),
    indicadores,
    pestanas,
    herramientas,
    cuerpo,
    pie,
  );
  pintarIndicadores();
  pintarPestanas();
  pintarHerramientas();
  void cargarResumen();
  void cargar();
  return vista;
}

// ------------------------------------------------------------ vista rápida
/**
 * Cajón lateral con lo que más se hace sobre un pedido (avanzar, cobrar,
 * escribirle al cliente, ver su historial) sin salir de la lista.
 */
export function abrirVistaRapida(inicial: PedidoAdmin, opciones: { alCambiar: () => void; alSesionVencida: () => void }): void {
  const cajon = h("dialog", { clase: "cajon", "aria-label": `Pedido #${inicial.id}` });
  let cambio = false;
  let cambiandoCliente = false;

  async function refrescar() {
    cambio = true;
    const nuevo = await servicios.ventas.pedido(inicial.id);
    if (nuevo) pintar(nuevo);
    else cajon.close();
  }

  function pintar(p: PedidoAdmin) {
    const wa = enlaceWhatsApp(p.clienteTelefono, mensajeParaCliente(p));
    const cambios = historialDeCambios(p);
    const cancelar = transicionesDe(p.estado).includes("cancelado")
      ? h(
          "button",
          {
            type: "button",
            clase: "boton boton-fantasma boton-chico boton-texto-peligro",
            al: {
              click: async () => {
                if (!(await confirmar({ titulo: `¿Cancelar el pedido #${p.id}?`, texto: "Ya no se podrá reactivar. Si hubo anticipo, recuerda acordar con el cliente su devolución o cambio. Si tiene boleto en una rifa abierta, queda libre.", aceptar: "Cancelar pedido", peligro: true }))) return;
                try {
                  await servicios.ventas.cambiarEstado(p, "cancelado");
                  avisar(`Pedido #${p.id} cancelado.`, "info");
                  await refrescar();
                } catch (e) {
                  avisar(mensajeDe(e), "error");
                  if (esDeSesion(e)) opciones.alSesionVencida();
                }
              },
            },
          },
          "Cancelar pedido",
        )
      : null;
    vaciar(
      cajon,
      h(
        "header",
        { clase: "cajon-cabecera" },
        h("div", null, h("p", { clase: "rotulo" }, fechaHora.format(new Date(p.creadoEn))), h("h2", null, `Pedido #${p.id}`), h("div", { clase: "cajon-chips" }, h("span", { clase: `indicador estado-${p.estado}` }, ESTADOS[p.estado].nombre), chipPago(p))),
        h("button", { type: "button", clase: "boton-icono", "aria-label": "Cerrar", al: { click: () => cajon.close() } }, "×"),
      ),
      h(
        "div",
        { clase: "cajon-cuerpo" },
        h(
          "section",
          { clase: "cajon-producto" },
          miniatura(p.imagenUrl, "", "mini mini-grande"),
          h("div", null, h("p", { clase: "renglon-marca" }, p.marca ?? ""), h("p", { clase: "cajon-titulo" }, p.perfume ?? "Perfume no disponible"), h("p", { clase: "producto-detalle" }, `${p.decantMl ? "Decant de " : ""}${p.ml ? `${p.ml} ml · ` : ""}${fmtPesos(p.precioPactado)}${p.descuento > 0 ? ` (descuento ${fmtPesos(p.descuento)})` : ""}`)),
        ),
        puedeCambiarPrecio(p) ? cambiarPrecio(p, refrescar, opciones.alSesionVencida) : null,
        h("p", { clase: "cajon-ayuda" }, ESTADOS[p.estado].ayuda),
        h("div", { clase: "cajon-acciones" }, botonAvanzar(p, () => void refrescar(), opciones.alSesionVencida), cancelar),
        panelDevolucion(p, refrescar, opciones.alSesionVencida),
        h(
          "section",
          { clase: "cajon-seccion" },
          h("h3", null, "Cliente"),
          h("p", { clase: "cliente-nombre" }, p.clienteNombre ?? "—"),
          h("p", { clase: "producto-detalle" }, `Cliente #${p.numeroCliente ?? "—"}${p.clienteTelefono ? ` · ${p.clienteTelefono}` : ""}${p.ciudadEntrega ? ` · ${p.ciudadEntrega}` : ""}`),
          h(
            "div",
            { clase: "cajon-acciones" },
            wa ? h("a", { clase: "boton boton-fantasma boton-chico", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "WhatsApp") : h("span", { clase: "producto-detalle" }, "Sin teléfono"),
            h("a", { clase: "boton boton-fantasma boton-chico", href: `#/clientes/${p.clienteId}`, al: { click: () => cajon.close() } }, "Ver cliente"),
            p.estado === "cancelado" ? null : h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { cambiandoCliente = true; pintar(p); } } }, "Cambiar cliente"),
          ),
          cambiandoCliente
            ? formularioCambiarCliente({
                pedidos: [p],
                alTerminar: async () => { cambiandoCliente = false; await refrescar(); },
                alCancelar: () => { cambiandoCliente = false; pintar(p); },
                alSesionVencida: opciones.alSesionVencida,
              })
            : null,
        ),
        panelPagos(p, refrescar, opciones.alSesionVencida),
        p.notaInterna ? h("section", { clase: "cajon-seccion" }, h("h3", null, "Nota interna"), h("p", { clase: "cajon-nota" }, p.notaInterna)) : null,
        h(
          "section",
          { clase: "cajon-seccion" },
          h("h3", null, "Historial de cambios"),
          h(
            "ol",
            { clase: "linea-tiempo" },
            cambios.map((c) =>
              h(
                "li",
                { clase: c.tipo === "pago" ? "es-pago" : `es-estado${c.estado === "cancelado" ? " cancelado" : ""}` },
                h("span", { clase: "linea-tiempo-texto" }, c.tipo === "pago" ? `Pago de ${fmtPesos(c.monto ?? 0)} · ${FORMAS_PAGO[c.forma as FormaPago] ?? c.forma}${c.nota ? ` · ${c.nota}` : ""}` : ESTADOS[c.estado!].nombre),
                h("span", { clase: "linea-tiempo-fecha" }, fechaHora.format(new Date(c.fecha))),
              ),
            ),
          ),
        ),
      ),
      h("footer", { clase: "cajon-pie" }, h("a", { clase: "boton boton-primario boton-ancho", href: `#/pedidos/${p.id}`, al: { click: () => cajon.close() } }, "Abrir ficha completa")),
    );
  }

  // clic fuera del cajón lo cierra
  cajon.addEventListener("click", (e) => { if (e.target === cajon) cajon.close(); });
  cajon.addEventListener("close", () => {
    cajon.remove();
    if (cambio) opciones.alCambiar();
  });
  pintar(inicial);
  document.body.append(cajon);
  cajon.showModal();
}

// ------------------------------------------------------------ piezas
/** Descuento: ninguno, 10 % de bienvenida u otra cantidad. */
export function controlDescuento(opciones: { lista: () => number; inicial: number; primeraCompra: boolean; desactivado?: boolean; alCambiar: () => void }) {
  const { lista, inicial, primeraCompra, desactivado, alCambiar } = opciones;
  const modoInicial = inicial <= 0 ? "ninguno" : inicial === descuentoBienvenida(lista()) ? "bienvenida" : "otro";
  const monto = h("input", { type: "number", min: 0, step: 10, value: modoInicial === "otro" ? inicial : "", placeholder: "Pesos", disabled: desactivado, "aria-label": "Descuento en pesos" });
  const modo = selector(
    [
      { valor: "ninguno", texto: "Sin descuento" },
      { valor: "bienvenida", texto: `10 % de bienvenida${primeraCompra ? " (primera compra)" : ""}` },
      { valor: "otro", texto: "Otra cantidad" },
    ],
    modoInicial,
    () => {
      monto.hidden = modo.value !== "otro";
      if (modo.value === "otro") monto.focus();
      alCambiar();
    },
    { disabled: desactivado },
  );
  monto.hidden = modoInicial !== "otro";
  monto.addEventListener("input", alCambiar);
  const valor = () => {
    if (modo.value === "bienvenida") return descuentoBienvenida(lista());
    if (modo.value === "otro") return monto.value.trim() === "" ? 0 : Number(monto.value);
    return 0;
  };
  const elemento = h("div", { clase: "control-descuento" }, modo, monto);
  return { elemento, valor };
}

export function selectorForma(valor: FormaPago | "" = ""): HTMLSelectElement {
  return selector(
    [{ valor: "", texto: "¿Cómo te pagó?" }, ...(Object.entries(FORMAS_PAGO) as [FormaPago, string][]).map(([v, t]) => ({ valor: v, texto: t }))],
    valor,
    () => {},
  );
}

/** "Cambiar precio" dentro del cajón: se escribe en cuánto se lo dejaste y lo que debe se recalcula. */
function cambiarPrecio(p: PedidoAdmin, alCambiar: () => Promise<void>, alSesionVencida: () => void): HTMLElement {
  const precio = h("input", { type: "number", inputmode: "decimal", min: 0, step: 10, value: p.precioPactado });
  const resumen = h("p", { clase: "panel-ayuda", "aria-live": "polite" });
  const guardar = h("button", { type: "submit", clase: "boton boton-primario boton-chico" }, "Guardar precio");
  const nuevo = () => (precio.value.trim() === "" ? Number.NaN : Number(precio.value));
  const calcular = () => {
    const n = nuevo();
    if (!(n > 0) || n < p.anticipo) {
      resumen.textContent = p.anticipo > 0 ? `Ya te pagó ${fmtPesos(p.anticipo)}: el precio no puede quedar por debajo.` : "Escribe el precio que le diste.";
      return;
    }
    const c = cambioDePrecio(p, n);
    const falta = n - p.anticipo;
    resumen.textContent = `${c.descuento > 0 ? `Descuento de ${fmtPesos(c.descuento)}. ` : ""}${falta > 0 ? `Queda debiendo ${fmtPesos(falta)}.` : "Queda pagado."}`;
  };
  precio.addEventListener("input", () => { marcarErrores(form, []); calcular(); });
  calcular();

  const abrir = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => mostrar(true) } }, "Cambiar precio");
  const form: HTMLFormElement = h(
    "form",
    {
      clase: "cajon-precio",
      novalidate: true,
      hidden: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          try {
            await conBotonOcupado(guardar, "Guardando…", async () => {
              await servicios.ventas.guardarCambios(p, cambioDePrecio(p, nuevo()));
              await alCambiar();
            });
            avisar(`Pedido #${p.id}: el precio quedó en ${fmtPesos(nuevo())}.`, "exito");
          } catch (err) {
            if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
            else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    campo("¿En cuánto se lo dejaste?", precio, { nombre: "precio" }),
    resumen,
    h("div", { clase: "cajon-acciones" }, guardar, h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => mostrar(false) } }, "Cancelar")),
  );
  function mostrar(si: boolean) {
    form.hidden = !si;
    abrir.hidden = si;
    if (si) precio.select();
    else {
      precio.value = String(p.precioPactado);
      marcarErrores(form, []);
      calcular();
      abrir.focus();
    }
  }
  return h("div", { clase: "cajon-cambiar-precio" }, abrir, form);
}

/** Cobros del pedido: lista, "Pagó todo" y registrar un abono. */
function panelPagos(p: PedidoAdmin, alCambiar: () => Promise<void>, alSesionVencida: () => void): HTMLElement {
  const cancelado = p.estado === "cancelado";
  const quedaSaldo = p.saldo > 0 && !cancelado;
  const forma = selectorForma(p.pagos.at(-1)?.forma ?? "");
  const monto = h("input", { type: "number", min: 0, step: 10, value: quedaSaldo ? p.saldo : "", disabled: !quedaSaldo });
  const nota = h("input", { maxlength: 200, placeholder: "Opcional: referencia, quién recibió…", disabled: !quedaSaldo });
  const registrar = h("button", { clase: "boton boton-primario", type: "submit", disabled: !quedaSaldo }, "Registrar pago");
  const todo = h("button", { clase: "boton boton-fantasma", type: "button", disabled: !quedaSaldo }, `Pagó todo (${fmtPesos(p.saldo)})`);

  const ejecutar = async (b: HTMLButtonElement, tarea: () => Promise<void>, exito: string) => {
    marcarErrores(form, []);
    try {
      await conBotonOcupado(b, "Guardando…", async () => {
        await tarea();
        await alCambiar();
      });
      avisar(exito, "exito");
    } catch (err) {
      if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
      else avisar(mensajeDe(err), "error");
      if (esDeSesion(err)) alSesionVencida();
    }
  };
  todo.addEventListener("click", () =>
    void ejecutar(todo, () => servicios.ventas.liquidar(p, (forma.value || null) as FormaPago | null), `Pedido #${p.id} pagado completo.`),
  );

  const lista = p.pagos.length
    ? h(
        "ul",
        { clase: "pagos-lista" },
        p.pagos.map((x) =>
          h(
            "li",
            null,
            h("span", { clase: "pago-fecha" }, fechaHora.format(new Date(x.fecha))),
            h("span", { clase: "pago-forma" }, FORMAS_PAGO[x.forma] ?? x.forma, x.nota ? h("small", null, ` · ${x.nota}`) : null),
            h("strong", { clase: "pago-monto" }, fmtPesos(x.monto)),
            h(
              "button",
              {
                type: "button",
                clase: "boton-icono",
                title: "Borrar este pago",
                "aria-label": `Borrar pago de ${fmtPesos(x.monto)}`,
                al: {
                  click: async (e) => {
                    const boton = e.currentTarget as HTMLButtonElement; // después del await ya es null
                    if (!(await confirmar({ titulo: "¿Borrar este pago?", texto: `${fmtPesos(x.monto)} en ${FORMAS_PAGO[x.forma]?.toLowerCase() ?? x.forma}. El saldo del pedido vuelve a subir.`, aceptar: "Borrar", peligro: true }))) return;
                    await ejecutar(boton, () => servicios.ventas.eliminarPago(x.id), "Pago borrado.");
                  },
                },
              },
              "×",
            ),
          ),
        ),
      )
    : h("p", { clase: "panel-ayuda" }, cancelado ? "Sin pagos." : "Todavía no hay pagos registrados.");

  const form: HTMLFormElement = h(
    "form",
    {
      clase: "panel panel-pagos",
      novalidate: true,
      al: {
        submit: (e) => {
          e.preventDefault();
          void ejecutar(
            registrar,
            () => servicios.ventas.registrarPago(p, monto.value.trim() === "" ? Number.NaN : Number(monto.value), (forma.value || null) as FormaPago | null, nota.value),
            "Pago registrado.",
          );
        },
      },
    },
    h(
      "div",
      { clase: "pagos-cabecera" },
      h("h2", null, "Pagos"),
      h(
        "dl",
        { clase: "pagos-totales" },
        h("div", null, h("dt", null, "Pagado"), h("dd", null, fmtPesos(p.anticipo))),
        h("div", null, h("dt", null, "Falta"), h("dd", { clase: quedaSaldo ? "saldo" : "saldo-cero" }, quedaSaldo ? fmtPesos(p.saldo) : "Nada ✓")),
      ),
    ),
    lista,
    quedaSaldo
      ? h(
          "div",
          { clase: "pagos-nuevo" },
          h("div", { clase: "campos-3" }, campo("Monto", monto, { nombre: "monto" }), campo("Forma de pago", forma, { nombre: "forma" }), campo("Nota", nota)),
          h("div", { clase: "panel-pie" }, todo, registrar),
        )
      : null,
  );
  return form;
}

// ------------------------------------------------------------ ficha
export function vistaPedido(id: number, navegar: (r: string) => void, alSesionVencida: () => void): HTMLElement {
  if (preferencias().campos.logoMarca) void cargarLogosDeMarca();
  const p = estado.pedidos.find((x) => x.id === id);
  if (!p) {
    return h("section", { clase: "vista" }, h("div", { clase: "vacio" }, h("p", null, "Ese pedido no existe."), enlaceVolver("#/pedidos", "boton boton-fantasma")));
  }
  const cerrado = !esActivo(p.estado);
  // un fiado ya se entregó pero todavía debe: su precio y descuento sí se pueden corregir
  const precioFijo = !puedeCambiarPrecio(p);
  const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));

  // precio de lista = lo que pagó el pedido + lo que se le descontó
  const lista = h("input", { type: "number", min: 0, step: 10, value: p.precioPactado + p.descuento, disabled: precioFijo });
  const precioFinal = h("strong", null, fmtPesos(p.precioPactado));
  const descuento = controlDescuento({
    lista: () => num(lista.value) || 0,
    inicial: p.descuento,
    primeraCompra: esPrimeraCompra(p.clienteId, estado.pedidos, p.id),
    desactivado: precioFijo,
    alCambiar: () => actualizarPrecio(),
  });
  const final = () => (num(lista.value) || 0) - descuento.valor();
  const ciudad = h("input", { value: p.ciudadEntrega ?? "", maxlength: 60, disabled: cerrado });
  const notas = h("textarea", { rows: 2, maxlength: 500 }, p.notas ?? "");
  const notaInterna = h("textarea", { rows: 3, maxlength: 1000, placeholder: "Solo la ves tú: proveedor, acuerdos, recordatorios…" }, p.notaInterna ?? "");
  const costo = h("input", {
    type: "number",
    min: 0,
    step: 10,
    value: p.costoReal ?? "",
    placeholder: p.estado === "consultado" || p.estado === "apartado" ? "Se llena al marcar comprado" : "",
    disabled: p.estado === "cancelado",
  });
  const ganancia = h("strong", null, fmtPesos(gananciaDe(p)));
  const actualizarGanancia = () => {
    const c = num(costo.value);
    ganancia.textContent = Number.isFinite(c) ? fmtPesos(final() - c) : "—";
    ganancia.classList.toggle("negativa", Number.isFinite(c) && final() - c < 0);
  };
  const actualizarPrecio = () => {
    precioFinal.textContent = fmtPesos(final());
    actualizarGanancia();
  };
  costo.addEventListener("input", actualizarGanancia);
  lista.addEventListener("input", actualizarPrecio);

  const botonGuardar = h("button", { clase: "boton boton-primario", type: "submit" }, "Guardar cambios");
  const form: HTMLFormElement = h(
    "form",
    {
      clase: "panel",
      novalidate: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          const cambios = precioFijo
            ? { notas: notas.value.trim() || null }
            : cerrado
            ? { precioPactado: final(), descuento: descuento.valor(), notas: notas.value.trim() || null }
            : {
                precioPactado: final(),
                descuento: descuento.valor(),
                ciudadEntrega: ciudad.value.trim() || null,
                notas: notas.value.trim() || null,
              };
          try {
            await conBotonOcupado(botonGuardar, "Guardando…", async () => {
              await servicios.ventas.guardarCambios(p, cambios, notaInterna.value.trim() || null);
              if (p.estado !== "cancelado") await servicios.ventas.guardarCostoReal(p, costo.value);
              await cargarPedido(p.id);
            });
            avisar("Pedido actualizado.", "exito");
            navegar(`#/pedidos/${p.id}`);
          } catch (err) {
            if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
            else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    h("h2", null, "Precio y entrega"),
    h(
      "div",
      { clase: "campos-3" },
      campo("Precio de lista", lista, { nombre: "precio" }),
      h("div", { clase: "campo", dataset: { campo: "descuento" } }, h("label", null, "Descuento"), descuento.elemento, h("p", { clase: "campo-error", role: "alert" })),
      h("div", { clase: "campo campo-saldo" }, h("label", null, "Precio final"), precioFinal),
    ),
    cerrado && !precioFijo
      ? h("p", { clase: "panel-ayuda" }, `Es un fiado: todavía puedes corregir el precio o el descuento y lo que debe se recalcula solo. Ya te pagó ${fmtPesos(p.anticipo)}, así que el precio final no puede quedar por debajo de eso.`)
      : null,
    h(
      "div",
      { clase: "campos-3 fila-costo" },
      campo("Costo real", costo, {
        nombre: "costo",
        ayuda:
          p.costoOrigen === "catalogo"
            ? "Tomado del catálogo al comprarlo. Corrígelo si pagaste otra cantidad."
            : p.costoOrigen === "manual"
              ? "Capturado por ti. Solo tú lo ves."
              : "Lo que pagaste por el perfume. Solo tú lo ves.",
      }),
      h("div", { clase: "campo campo-saldo" }, h("label", null, "Ganancia"), ganancia),
      h("div"),
    ),
    h(
      "div",
      { clase: "campos-2" },
      campo("Ciudad de entrega", ciudad),
      p.direccionEnvio
        ? h("div", { clase: "campo dato-envio" }, h("label", null, "Dirección de envío"), h("p", null, p.direccionEnvio))
        : h("div"),
    ),
    campo("Notas del cliente", notas, { ayuda: "El cliente las ve en su cuenta." }),
    campo("Nota interna", notaInterna, { ayuda: "Privada. El cliente nunca la ve." }),
    h("div", { clase: "panel-pie" }, botonGuardar),
  );

  const wa = enlaceWhatsApp(p.clienteTelefono, mensajeParaCliente(p));
  const recargarFicha = async () => {
    await cargarPedido(p.id);
    navegar(`#/pedidos/${p.id}`);
  };

  const acciones = h(
    "div",
    { clase: "acciones-estado" },
    botonAvanzar(p, () => void recargarFicha(), alSesionVencida),
    transicionesDe(p.estado).includes("cancelado")
      ? h(
          "button",
          {
            type: "button",
            clase: "boton boton-fantasma boton-chico boton-texto-peligro",
            al: {
              click: async () => {
                if (!(await confirmar({ titulo: `¿Cancelar el pedido #${p.id}?`, texto: "Ya no se podrá reactivar. Si hubo anticipo, recuerda acordar con el cliente su devolución o cambio. Si tiene boleto en una rifa abierta, queda libre.", aceptar: "Cancelar pedido", peligro: true }))) return;
                try {
                  await servicios.ventas.cambiarEstado(p, "cancelado");
                  avisar(`Pedido #${p.id} cancelado.`, "info");
                  await recargarFicha();
                } catch (e) {
                  avisar(mensajeDe(e), "error");
                }
              },
            },
          },
          "Cancelar pedido",
        )
      : null,
  );

  const pasos: EstadoPedido[] = ["consultado", "apartado", "comprado", "entregado"];
  const cuando = (e: EstadoPedido) => p.historial.find((x) => x.estado === e)?.fecha;
  const clienteDelPedido = estado.clientes.find((x) => x.id === p.clienteId);
  const recienVendido = Date.now() - new Date(p.creadoEn).getTime() < 60 * 60 * 1000;
  const historial = h(
    "ol",
    { clase: "historial" },
    [...pasos, ...(p.estado === "cancelado" ? (["cancelado"] as EstadoPedido[]) : [])].map((e) => {
      const f = cuando(e);
      return h(
        "li",
        { clase: `${f ? "hecho" : ""}${p.estado === e ? " actual" : ""}${e === "cancelado" ? " cancelado" : ""}` },
        h("span", { clase: "historial-punto", "aria-hidden": "true" }),
        h("span", { clase: "historial-estado" }, ESTADOS[e].nombre),
        h("span", { clase: "historial-fecha" }, f ? fechaHora.format(new Date(f)) : "—"),
      );
    }),
  );

  return h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h(
        "div",
        null,
        enlaceVolver("#/pedidos"),
        h("h1", null, `Pedido #${p.id}`),
        h("p", { clase: "vista-sub" }, chipEstado(p.estado), ` ${ESTADOS[p.estado].ayuda}`),
      ),
      acciones,
    ),
    // venta recién hecha a un cliente sin cuenta: el QR a la mano
    recienVendido ? avisoQrCuenta(clienteDelPedido, { alSesionVencida, alCerrar: () => navegar(`#/pedidos/${p.id}`) }) : null,
    h(
      "div",
      { clase: "formulario-rejilla" },
      h(
        "div",
        { clase: "formulario-principal" },
        h(
          "section",
          { clase: "panel panel-pedido" },
          miniatura(p.imagenUrl, "", "mini mini-grande"),
          h(
            "div",
            null,
            h("p", { clase: "renglon-marca" }, p.marca ?? ""),
            h("h2", null, p.perfume ?? "Perfume no disponible"),
            h("p", { clase: "renglon-detalle" }, `${p.decantMl ? "Decant de " : ""}${p.ml ? `${p.ml} ml · ` : ""}${p.decantMl ? "vendido" : "solicitado"} el ${fechaHora.format(new Date(p.creadoEn))}`),
            p.perfumeId ? h("a", { clase: "enlace", href: `#/perfume/${p.perfumeId}` }, "Ver perfume en el catálogo") : null,
          ),
        ),
        p.decantMl && p.perfume
          ? h("section", { clase: "panel" }, h("h2", null, "Etiqueta del decant"), tarjetaEtiqueta(
                armarEtiqueta(
                  { nombre: p.perfumeId ? nombreDeEtiqueta(p.perfumeId, p.perfume ?? "") : p.perfume, marca: p.marca, tipo: estado.perfumes.find((x) => x.id === p.perfumeId)?.tipo, ml: p.decantMl, precio: p.precioPactado, logoMarca: logoDeMarca(p.marca) },
                  preferencias().campos,
                  new Date(p.creadoEn),
                ),
              ))
          : null,
        panelPagos(p, recargarFicha, alSesionVencida),
        panelDevolucion(p, recargarFicha, alSesionVencida),
        form,
      ),
      h(
        "aside",
        { clase: "formulario-lateral" },
        h(
          "section",
          { clase: "panel" },
          h("h2", null, "Cliente"),
          h("p", { clase: "cliente-nombre" }, p.clienteNombre ?? "—"),
          h("p", { clase: "renglon-detalle" }, `Cliente #${p.numeroCliente ?? "—"}${p.clienteTelefono ? ` · ${p.clienteTelefono}` : ""}`),
          h(
            "div",
            { clase: "foto-acciones" },
            h("a", { clase: "boton boton-fantasma boton-chico", href: `#/clientes/${p.clienteId}` }, "Ver ficha"),
            wa ? h("a", { clase: "boton boton-primario boton-chico", href: wa, target: "_blank", rel: "noopener" }, "Mensaje por WhatsApp") : h("span", { clase: "renglon-detalle" }, "Sin teléfono"),
          ),
          wa ? h("p", { clase: "panel-ayuda mensaje-previo" }, mensajeParaCliente(p)) : null,
          botonQrCuenta(clienteDelPedido, { clase: "boton boton-fantasma boton-chico qrc-en-ficha", alSesionVencida, alCerrar: () => navegar(`#/pedidos/${p.id}`) }),
        ),
        h("section", { clase: "panel" }, h("h2", null, "Historial"), historial),
      ),
    ),
  );
}

