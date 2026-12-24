/**
 * Inicio: cómo va el negocio de un vistazo. Todos los números salen de
 * la base (ventas entregadas, pedidos abiertos, existencias y sus
 * movimientos); no hay cifras de ejemplo.
 *
 * Cada bloque pide lo suyo y tiene su propio "cargando" y su propio
 * error con Reintentar: si falla uno, los demás se ven igual. Cambiar
 * de periodo solo vuelve a pedir las ventas, no recarga el panel.
 */
import type { PedidoAdmin, VentaLigera } from "../../../compartido/tipos";
import {
  PERIODOS_INICIO,
  inventarioBajo,
  periodoAnterior,
  rangoDeInicio,
  rangoQueCubre,
  resumirVentas,
  serieDeVentas,
  ventasPorProducto,
  type PeriodoInicio,
  type ResumenDeVentas,
} from "../../negocio/analisis";
import { costosDeCatalogo } from "../../negocio/cobrado";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { conPerfume, fmtCambio, tituloMovimiento } from "../../negocio/inventario-movimientos";
import { FILTRO_INICIAL, NOMBRE_DE_PAGO, estadoDePago } from "../../negocio/pedidos-consulta";
import { etiquetaRango, fechaISO, nombreMes, variacion, type Rango } from "../../negocio/reportes";
import { MOTIVOS } from "../../negocio/seguimiento";
import { ESTADOS } from "../../negocio/ventas";
import { estado, servicios } from "../estado";
import { graficaDeBarras } from "../grafica";
import { cargando, estadoDeError, fmtPesos, fmtPorcentaje, h, icono, vaciar } from "../ui";
import { miniatura } from "./catalogo";
import { abrirVistaRapida } from "./pedidos";

// se recuerda mientras el panel esté abierto
let periodo: PeriodoInicio = "30-dias";

const diaLargo = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long" });
const diaCorto = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" });
const fechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const enteros = new Intl.NumberFormat("es-MX");
const aFecha = (dia: string) => {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(a!, m! - 1, d!);
};
const plural = (n: number, uno: string, varios: string) => `${enteros.format(n)} ${n === 1 ? uno : varios}`;

/** ▲ 12 % vs. periodo anterior. Verde si sube, rojo si baja, gris si no hay con qué comparar. */
function comparacion(actual: number, anterior: number): HTMLElement {
  const v = variacion(actual, anterior);
  if (v === null) return h("span", { clase: "delta neutro" }, anterior === 0 && actual > 0 ? "Sin ventas en el periodo anterior" : "Sin periodo anterior para comparar");
  const sube = v > 0.0005;
  const baja = v < -0.0005;
  return h("span", { clase: `delta ${sube ? "sube" : baja ? "baja" : "neutro"}` }, sube ? icono("sube") : baja ? icono("baja") : null, `${fmtPorcentaje(Math.abs(v))} vs. periodo anterior`.replace("periodo ", ""));
}

function dato(titulo: string, valor: string, nota: string | HTMLElement, opciones: { href?: string; alerta?: boolean } = {}): HTMLElement {
  return h(
    opciones.href ? "a" : "div",
    { clase: `indicador-dato${opciones.alerta ? " alerta" : ""}`, href: opciones.href },
    h("span", { clase: "indicador-titulo" }, titulo),
    h("span", { clase: "indicador-valor" }, valor),
    typeof nota === "string" ? h("span", { clase: "indicador-nota" }, nota) : nota,
  );
}

export function vistaInicio(alSesionVencida: () => void): HTMLElement {
  const hoy = new Date();
  const dia = fechaISO(hoy);
  const costos = costosDeCatalogo(estado.perfumes);

  /** Corre una carga con su estado de "cargando" y de error dentro de `caja`. */
  function bloque<T>(caja: HTMLElement, pedir: () => Promise<T>, pintar: (datos: T) => void, textoCargando = "Cargando…"): () => Promise<void> {
    let turno = 0;
    const cargar = async () => {
      const mio = ++turno;
      if (!caja.firstChild) vaciar(caja, cargando(textoCargando));
      caja.classList.add("cargando-encima");
      try {
        const datos = await pedir();
        if (mio === turno) pintar(datos);
      } catch (e) {
        if (mio !== turno) return;
        if (esDeSesion(e)) return alSesionVencida();
        vaciar(caja, estadoDeError(mensajeDe(e), () => void cargar()));
      } finally {
        if (mio === turno) caja.classList.remove("cargando-encima");
      }
    };
    return cargar;
  }

  // ---------------------------------------------------- ventas (hoy, mes y periodo)
  const cajaHoy = h("div", { clase: "indicadores indicadores-inicio" });
  const cajaPeriodo = h("div", { clase: "inicio-periodo" });
  const cajaTop = h("div", { clase: "inicio-top" });
  const cajaBajo = h("div", { clase: "inicio-bajo" });
  const etiqueta = h("p", { clase: "vista-sub" });
  const selector = h("div", { clase: "segmento", role: "group", "aria-label": "Periodo" });
  let pendientes: Awaited<ReturnType<typeof servicios.ventas.resumenDePendientes>> | null = null;
  let ventas: VentaLigera[] | null = null;
  let errorPendientes: string | null = null;

  function pintarSelector() {
    vaciar(
      selector,
      ...PERIODOS_INICIO.map((p) =>
        h("button", { type: "button", clase: periodo === p.clave ? "activo" : "", "aria-pressed": String(periodo === p.clave), al: { click: () => { if (periodo === p.clave) return; periodo = p.clave; pintarSelector(); void cargarVentas(); } } }, p.nombre),
      ),
    );
  }

  function pintarHoy() {
    const mes: Rango = { desde: `${dia.slice(0, 7)}-01`, hasta: dia };
    const deHoy = ventas ? resumirVentas(ventas, costos, { desde: dia, hasta: dia }) : null;
    const delMes = ventas ? resumirVentas(ventas, costos, mes) : null;
    const p = pendientes;
    const estimada = (r: ResumenDeVentas) => (r.ventas === 0 ? "sin ventas todavía" : `${fmtPorcentaje(r.ingresos > 0 ? r.ganancia / r.ingresos : 0)} de lo vendido${r.estimadas ? " · estimada" : ""}`);
    vaciar(
      cajaHoy,
      dato("Ventas de hoy", deHoy ? fmtPesos(deHoy.ingresos) : "…", deHoy ? plural(deHoy.ventas, "pieza entregada", "piezas entregadas") : ""),
      dato("Ventas del mes", delMes ? fmtPesos(delMes.ingresos) : "…", delMes ? plural(delMes.ventas, "pieza", "piezas") : "", { href: "#/reportes" }),
      dato("Ganancia del mes", delMes ? fmtPesos(delMes.ganancia) : "…", delMes ? estimada(delMes) : "", { href: "#/compras" }),
      dato("Pedidos pendientes", p ? String(p.solicitados + p.apartados) : errorPendientes ? "—" : "…", p ? `${p.solicitados} por confirmar · ${p.apartados} por comprar` : (errorPendientes ?? ""), { href: "#/pedidos", alerta: Boolean(p && p.solicitados > 0) }),
      dato("Por entregar", p ? String(p.comprados) : errorPendientes ? "—" : "…", p ? "ya los tienes contigo" : "", { href: "#/pedidos" }),
      dato("Por cobrar", p ? fmtPesos(p.porCobrar + p.fiado) : errorPendientes ? "—" : "…", p ? (p.fiado > 0 ? `${fmtPesos(p.fiado)} es fiado de ${plural(p.deudores, "persona", "personas")}` : "de pedidos en curso") : "", { href: "#/deudores", alerta: Boolean(p && p.fiado > 0) }),
    );
  }

  function pintarPeriodo() {
    if (!ventas) return;
    const rango = rangoDeInicio(periodo, hoy);
    const actual = resumirVentas(ventas, costos, rango);
    const anterior = resumirVentas(ventas, costos, periodoAnterior(rango));
    const serie = serieDeVentas(ventas, costos, rango);
    etiqueta.textContent = etiquetaRango(rango);
    const barras = serie.puntos.map((pt) => ({
      etiqueta: serie.porMes ? nombreMes(pt.clave) : diaCorto.format(aFecha(pt.clave)),
      valor: pt.ingresos,
      detalle: `${serie.porMes ? nombreMes(pt.clave) : diaCorto.format(aFecha(pt.clave))}: ${fmtPesos(pt.ingresos)} en ${plural(pt.ventas, "venta", "ventas")}, ${fmtPesos(pt.ganancia)} de ganancia`,
      parcial: serie.porMes ? pt.clave === dia.slice(0, 7) : pt.clave === dia,
    }));
    const ticket = actual.ventas ? actual.ingresos / actual.ventas : null;
    const ticketAntes = anterior.ventas ? anterior.ingresos / anterior.ventas : 0;
    vaciar(
      cajaPeriodo,
      h(
        "div",
        { clase: "cifras-periodo" },
        h("div", null, h("span", { clase: "indicador-titulo" }, "Ventas"), h("span", { clase: "cifra" }, fmtPesos(actual.ingresos)), comparacion(actual.ingresos, anterior.ingresos)),
        h(
          "div",
          null,
          h("span", { clase: "indicador-titulo" }, actual.estimadas ? "Ganancia estimada" : "Ganancia"),
          h("span", { clase: "cifra" }, fmtPesos(actual.ganancia)),
          comparacion(actual.ganancia, anterior.ganancia),
        ),
        h("div", null, h("span", { clase: "indicador-titulo" }, "Costo de lo vendido"), h("span", { clase: "cifra cifra-suave" }, fmtPesos(actual.costo)), h("span", { clase: "delta neutro" }, plural(actual.ventas, "pieza", "piezas"))),
        h("div", null, h("span", { clase: "indicador-titulo" }, "Ticket promedio"), h("span", { clase: "cifra cifra-suave" }, fmtPesos(ticket)), ticket === null ? h("span", { clase: "delta neutro" }, "por pieza") : comparacion(ticket, ticketAntes)),
      ),
      actual.ventas === 0
        ? h("p", { clase: "reporte-vacio" }, "No hay ventas entregadas en este periodo.")
        : graficaDeBarras(barras, `Ventas por ${serie.porMes ? "mes" : "día"}: ${fmtPesos(actual.ingresos)} en ${plural(actual.ventas, "venta", "ventas")}`),
      actual.estimadas
        ? h("p", { clase: "nota-filtro" }, `${plural(actual.estimadas, "venta usa", "ventas usan")} el costo del catálogo porque no tienen costo real registrado. Las ventas no incluyen gastos: la ganancia neta está en Compras y gastos.`)
        : h("p", { clase: "nota-filtro" }, "Ganancia = ventas menos costo de la mercancía. No descuenta gastos; la ganancia neta está en Compras y gastos."),
    );

    const top = ventasPorProducto(ventas, estado.perfumes, rango).slice(0, 6);
    vaciar(
      cajaTop,
      top.length
        ? h(
            "table",
            { clase: "tabla tabla-compacta" },
            h("thead", null, h("tr", null, h("th", null, "Producto"), h("th", { clase: "num" }, "Piezas"), h("th", { clase: "num" }, "Ventas"), h("th", { clase: "num" }, "Ganancia"))),
            h(
              "tbody",
              null,
              top.map((t) =>
                h(
                  "tr",
                  { clase: "sin-accion" },
                  h(
                    "td",
                    null,
                    h(
                      "div",
                      { clase: "celda-producto" },
                      miniatura(t.imagenUrl, "", "mini mini-tabla"),
                      h("div", null, t.perfumeId > 0 ? h("a", { clase: "producto-nombre", href: `#/perfume/${t.perfumeId}` }, `${t.marca} ${t.nombre}`.trim()) : h("span", { clase: "producto-nombre" }, t.nombre), t.decants ? h("span", { clase: "producto-detalle" }, `${plural(t.decants, "decant", "decants")}`) : null),
                    ),
                  ),
                  h("td", { clase: "num", dataset: { titulo: "Piezas" } }, String(t.ventas)),
                  h("td", { clase: "num", dataset: { titulo: "Ventas" } }, fmtPesos(t.ingresos)),
                  h("td", { clase: "num", dataset: { titulo: "Ganancia" } }, fmtPesos(t.ganancia)),
                ),
              ),
            ),
          )
        : h("p", { clase: "reporte-vacio" }, "Todavía no hay ventas en este periodo."),
    );

    // inventario bajo: lo agotado que SÍ se vendió en el periodo va primero
    const bajo = inventarioBajo(estado.perfumes, ventas.filter((v) => v.fecha >= rango.desde && v.fecha <= rango.hasta));
    vaciar(
      cajaBajo,
      bajo.length
        ? h(
            "ul",
            { clase: "lista-simple" },
            bajo.slice(0, 7).map((f) =>
              h(
                "li",
                null,
                h("a", { href: `#/inventario/ajustes/recepcion/${f.presentacionId}`, title: "Registrar que llegó mercancía" }, h("span", { clase: "lista-simple-titulo" }, `${f.marca} ${f.nombre}`), h("span", { clase: "lista-simple-detalle" }, `${f.ml} ml${f.vendidas ? ` · vendiste ${f.vendidas} en el periodo` : ""}`)),
                h("span", { clase: `indicador ${f.piezas === 0 ? "nivel-agotado" : "nivel-bajo"}` }, f.piezas === 0 ? "Agotado" : plural(f.piezas, "pieza", "piezas")),
              ),
            ),
          )
        : h("p", { clase: "reporte-vacio" }, estado.perfumes.some((p) => p.presentaciones.some((x) => x.existencia !== null && x.existencia !== undefined)) ? "Nada se está acabando." : "Todavía no llevas inventario de ningún perfume."),
      bajo.length > 7 ? h("a", { clase: "enlace", href: "#/inventario" }, `Ver los ${bajo.length} en Inventario`) : null,
    );
  }

  const cargarVentas = bloque(
    cajaPeriodo,
    () => servicios.reportes.ventas(rangoQueCubre(rangoDeInicio(periodo, hoy), hoy)),
    (v) => {
      ventas = v;
      pintarHoy();
      pintarPeriodo();
    },
    "Sumando ventas…",
  );

  async function cargarPendientes() {
    try {
      pendientes = await servicios.ventas.resumenDePendientes();
      errorPendientes = null;
    } catch (e) {
      if (esDeSesion(e)) return alSesionVencida();
      errorPendientes = "No se pudo cargar";
    }
    pintarHoy();
  }

  // ---------------------------------------------------- últimos pedidos
  const cajaPedidos = h("div", { clase: "inicio-pedidos" });
  const cargarPedidos = bloque(
    cajaPedidos,
    () => servicios.ventas.buscarPedidos({ ...FILTRO_INICIAL, vista: "todos" }, 1, 6),
    (r) => {
      const fila = (p: PedidoAdmin) =>
        h(
          "li",
          null,
          h(
            "button",
            { type: "button", al: { click: () => abrirVistaRapida(p, { alCambiar: () => { void cargarPedidos(); void cargarPendientes(); void cargarVentas(); }, alSesionVencida }) } },
            h("span", { clase: "lista-simple-titulo" }, `${p.marca ?? ""} ${p.perfume ?? "Perfume no disponible"}`.trim()),
            h("span", { clase: "lista-simple-detalle" }, `#${p.id} · ${p.clienteNombre ?? "Cliente"} · ${fechaHora.format(new Date(p.creadoEn))}`),
          ),
          h("span", { clase: "lista-simple-lado" }, h("span", { clase: "lista-simple-monto" }, fmtPesos(p.precioPactado)), h("span", { clase: `indicador estado-${p.estado}` }, p.estado === "entregado" ? NOMBRE_DE_PAGO[estadoDePago(p)] : ESTADOS[p.estado].nombre)),
        );
      vaciar(cajaPedidos, r.filas.length ? h("ul", { clase: "lista-simple" }, r.filas.map(fila)) : h("p", { clase: "reporte-vacio" }, "Todavía no hay pedidos."));
    },
  );

  // ---------------------------------------------------- movimientos de inventario
  const cajaMovimientos = h("div", { clase: "inicio-movimientos" });
  const cargarMovimientos = bloque(
    cajaMovimientos,
    () => servicios.inventario.movimientos(null, 8),
    (movs) => {
      const filas = conPerfume(movs, estado.perfumes);
      vaciar(
        cajaMovimientos,
        filas.length
          ? h(
              "ul",
              { clase: "lista-simple" },
              filas.map((m) =>
                h(
                  "li",
                  null,
                  h("div", null, h("span", { clase: "lista-simple-titulo" }, `${m.marca} ${m.nombre}`.trim()), h("span", { clase: "lista-simple-detalle" }, `${tituloMovimiento(m)} · ${fechaHora.format(new Date(m.creadoEn))}`)),
                  h("span", { clase: "lista-simple-lado" }, h("span", { clase: `lista-simple-monto ${m.cambio > 0 ? "entra" : m.cambio < 0 ? "sale" : ""}` }, fmtCambio(m.cambio)), h("span", { clase: "lista-simple-detalle" }, `quedan ${m.queda}`)),
                ),
              ),
            )
          : h("p", { clase: "reporte-vacio" }, "Sin movimientos todavía."),
      );
    },
  );

  // ---------------------------------------------------- a quién escribirle hoy
  // es un recordatorio: si falla o falta la migración 050, Inicio se ve igual que antes
  const cajaSeguimiento = h("section", { clase: "bloque", hidden: true });
  async function cargarSeguimiento() {
    const lista = await servicios.seguimiento.cargarPendientes().catch(() => null);
    if (!lista?.length) return;
    vaciar(
      cajaSeguimiento,
      h("header", { clase: "bloque-cabecera" }, h("h2", null, "Escribirles hoy"), h("a", { clase: "enlace", href: "#/clientes/seguimiento" }, "Abrir")),
      h("ul", { clase: "lista-simple" }, MOTIVOS.flatMap((m) => {
        const n = lista.filter((s) => s.tipo === m.tipo).length;
        return n ? [h("li", null, h("a", { href: "#/clientes/seguimiento" }, h("span", { clase: "lista-simple-titulo" }, m.titulo)), h("span", { clase: "lista-simple-monto" }, String(n)))] : [];
      })),
    );
    cajaSeguimiento.hidden = false;
  }

  const panel = (titulo: string, enlace: { href: string; texto: string } | null, ...hijos: (HTMLElement | null)[]) =>
    h("section", { clase: "bloque" }, h("header", { clase: "bloque-cabecera" }, h("h2", null, titulo), enlace ? h("a", { clase: "enlace", href: enlace.href }, enlace.texto) : null), ...hijos);

  const vista = h(
    "section",
    { clase: "vista vista-inicio" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, diaLargo.format(hoy)), h("h1", null, "Inicio")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-fantasma", href: "#/preventa/nueva" }, "Cotizar"), h("a", { clase: "boton boton-primario", href: "#/venta" }, "Nueva venta")),
    ),
    cajaHoy,
    h(
      "div",
      { clase: "inicio-rejilla" },
      h(
        "div",
        { clase: "inicio-principal" },
        h("section", { clase: "bloque" }, h("header", { clase: "bloque-cabecera bloque-cabecera-periodo" }, h("div", null, h("h2", null, "Evolución de ventas"), etiqueta), selector), cajaPeriodo),
        panel("Más vendidos del periodo", { href: "#/reportes", texto: "Ver reportes" }, cajaTop),
      ),
      h(
        "aside",
        { clase: "inicio-lateral" },
        cajaSeguimiento,
        panel("Últimos pedidos", { href: "#/pedidos", texto: "Ver todos" }, cajaPedidos),
        panel("Inventario bajo", { href: "#/inventario", texto: "Inventario" }, cajaBajo),
        panel("Movimientos de inventario", { href: "#/inventario/historial", texto: "Historial" }, cajaMovimientos),
      ),
    ),
  );

  pintarSelector();
  pintarHoy();
  vaciar(cajaTop, cargando());
  vaciar(cajaBajo, cargando());
  void cargarVentas();
  void cargarPendientes();
  void cargarPedidos();
  void cargarMovimientos();
  void cargarSeguimiento();
  return vista;
}
