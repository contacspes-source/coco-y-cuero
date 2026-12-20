/**
 * Piezas de pantalla para "ganancia cobrada vs. por cobrar" y el reporte
 * por día. Las usan Reportes y Compras → Resumen. Los números salen de
 * negocio/cobrado.ts (puro, con pruebas).
 */
import type { PedidoAdmin, TipoReporte } from "../../../compartido/tipos";
import { costosDeCatalogo, resumenCobrado, totalDias, type DiaCobro, type ResumenCobrado } from "../../negocio/cobrado";
import type { Rango } from "../../negocio/reportes";
import { estado, recargar, servicios } from "../estado";
import { fmtPesos, fmtPorcentaje, h } from "../ui";
import "../../cobrado.css";

const enteros = new Intl.NumberFormat("es-MX");
const fechaDia = new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short" });
const plural = (n: number, uno: string, varios: string) => `${enteros.format(n)} ${n === 1 ? uno : varios}`;

function nombreDia(fecha: string): string {
  const [a, m, d] = fecha.split("-").map(Number);
  const t = fechaDia.format(new Date(a!, m! - 1, d!)).replace(/\./g, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Pide los pedidos (con pagos) y el catálogo si aún no se tiene (para el
 * costo de ventas sin costo real). Se guarda en estado.pedidos para que
 * Pedidos no tenga que volver a pedirlos.
 */
export async function cargarPedidosParaCobros(): Promise<PedidoAdmin[]> {
  const [pedidos] = await Promise.all([servicios.ventas.listarPedidos(), estado.perfumes.length ? Promise.resolve() : recargar().catch(() => undefined)]);
  estado.pedidos = pedidos;
  estado.pedidosCompletos = true;
  return pedidos;
}

export const calcularCobrado = (pedidos: readonly PedidoAdmin[], rango: Rango, tipo: TipoReporte): ResumenCobrado =>
  resumenCobrado(pedidos, rango, tipo, costosDeCatalogo(estado.perfumes));

/** Barra partida: verde lo cobrado, rayada lo que falta. */
function barraPartida(cobrado: number, total: number): HTMLElement {
  const p = total > 0 ? Math.min(1, Math.max(0, cobrado / total)) : 0;
  const barra = h("div", { clase: "cb-barra", role: "img", "aria-label": `${fmtPorcentaje(p)} ya cobrado` });
  const lleno = h("span", { clase: "cb-barra-cobrado" });
  lleno.style.width = `${p * 100}%`; // CSSOM: la CSP no deja style="…"
  barra.append(lleno);
  return barra;
}

/** "¿Cuánto ya te pagaron?": la ganancia partida en cobrada y por cobrar + el dinero que entró. */
export function panelCobrado(c: ResumenCobrado, opciones: { gastos?: number | null } = {}): HTMLElement {
  const gastos = opciones.gastos ?? null;
  const netoCobrado = gastos === null ? null : c.gananciaCobrada - gastos;
  const cifra = (titulo: string, valor: number, nota: string, clase = "") =>
    h("div", { clase: `cb-cifra ${clase}`.trim() }, h("p", { clase: "tarjeta-titulo" }, titulo), h("p", { clase: "cb-valor" }, fmtPesos(valor)), h("p", { clase: "tarjeta-nota" }, nota));

  return h(
    "section",
    { clase: "panel cb-panel" },
    h("h2", null, "Lo que ya te pagaron"),
    h("p", { clase: "panel-ayuda" }, "La ganancia de arriba cuenta la venta completa aunque te la deban. Aquí se separa lo que ya cobraste de lo que te falta cobrar."),

    // 1. de lo vendido
    h("h3", { clase: "cb-subtitulo" }, `De lo que vendiste (${fmtPesos(c.vendido)})`),
    barraPartida(c.vendidoCobrado, c.vendido),
    h(
      "div",
      { clase: "cb-cifras" },
      cifra("Ganancia ya cobrada", c.gananciaYaCobrada, `Te pagaron ${fmtPesos(c.vendidoCobrado)} de esas ventas`, "cobrada"),
      cifra("Ganancia por cobrar", c.gananciaPorCobrar, c.vendidoPorCobrar > 0 ? `Te deben ${fmtPesos(c.vendidoPorCobrar)} de esas ventas` : "Nadie te debe de este periodo", c.gananciaPorCobrar > 0 ? "pendiente" : ""),
    ),

    // 2. el dinero que entró
    h("h3", { clase: "cb-subtitulo" }, "Dinero que te entró en el periodo"),
    h(
      "div",
      { clase: "cb-cifras" },
      cifra("Te pagaron", c.cobrado, plural(c.pagos, "pago", "pagos") + " (ventas, abonos y anticipos)"),
      cifra("De eso es ganancia", c.gananciaCobrada, "Lo demás regresa lo que te costó la mercancía", "cobrada"),
      ...(netoCobrado !== null
        ? [cifra("Te quedó, con lo cobrado", netoCobrado, `Ganancia cobrada − ${fmtPesos(gastos)} de gastos`, netoCobrado < 0 ? "perdida" : "cobrada")]
        : []),
    ),
    c.cobradoDeAntes > 0 || c.cobradoAnticipos > 0
      ? h(
          "p",
          { clase: "tarjeta-nota cb-nota" },
          [
            c.cobradoDeAntes > 0 ? `${fmtPesos(c.cobradoDeAntes)} fueron abonos de ventas de antes de este periodo` : "",
            c.cobradoAnticipos > 0 ? `${fmtPesos(c.cobradoAnticipos)} son anticipos de pedidos que aún no entregas` : "",
          ]
            .filter(Boolean)
            .join(" y ") + ".",
        )
      : null,
    h(
      "details",
      { clase: "tb-como" },
      h("summary", null, "¿Cómo lo calculé?"),
      h("p", null, "Cada peso que te pagan trae su parte de ganancia, en la misma proporción que la venta. Ejemplo: un perfume de $1,000 que te costó $600 te deja $400 (40 %). Si te abonan $500, ya cobraste $200 de ganancia y te faltan $200."),
      h("p", null, "“Te pagaron” suma los pagos por la fecha en que los registraste, aunque la venta sea de otro mes. Es el número que debe cuadrar con tu caja y tu banco."),
      c.sinCostoReal > 0 ? h("p", null, `${plural(c.sinCostoReal, "venta no tiene", "ventas no tienen")} costo real registrado: usé el costo del catálogo.`) : null,
    ),
  );
}

/** Tabla por día: lo vendido, la ganancia, lo que te pagaron y lo que quedó fiado. */
export function panelPorDia(c: ResumenCobrado, titulo = "Por día"): HTMLElement {
  const dias = c.porDia;
  const t = totalDias(dias);
  const fila = (d: DiaCobro | (Omit<DiaCobro, "fecha"> & { fecha: null })) =>
    h(
      "tr",
      { clase: d.fecha === null ? "cb-total" : undefined },
      h("th", { scope: "row", clase: "cb-dia" }, d.fecha === null ? "Total" : nombreDia(d.fecha)),
      h("td", { clase: "num", "data-col": "Ventas" }, d.ventas ? enteros.format(d.ventas) : "—"),
      h("td", { clase: "num", "data-col": "Vendiste" }, d.vendido ? fmtPesos(d.vendido) : "—"),
      h("td", { clase: "num", "data-col": "Ganancia" }, d.ventas ? fmtPesos(d.ganancia) : "—"),
      h("td", { clase: "num cb-col-cobro", "data-col": "Te pagaron" }, d.cobrado ? fmtPesos(d.cobrado) : "—"),
      h("td", { clase: "num cb-col-cobro", "data-col": "Ganancia cobrada" }, d.cobrado ? fmtPesos(d.gananciaCobrada) : "—"),
      h("td", { clase: `num${d.fiado > 0 ? " cb-debe" : ""}`, "data-col": "Te deben" }, d.fiado ? fmtPesos(d.fiado) : "—"),
    );
  return h(
    "section",
    { clase: "panel cb-dias-panel" },
    h("h2", null, titulo),
    h("p", { clase: "panel-ayuda" }, "Cada día que vendiste o te pagaron. “Te deben” es lo que, de lo vendido ese día, todavía no te pagan."),
    dias.length
      ? h(
          "div",
          { clase: "cb-dias-caja" },
          h(
            "table",
            { clase: "tabla-reporte cb-dias" },
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                ...["Día", "Ventas", "Vendiste", "Ganancia", "Te pagaron", "Ganancia cobrada", "Te deben"].map((x, i) =>
                  h("th", { scope: "col", clase: i === 0 ? undefined : `num${i === 4 || i === 5 ? " cb-col-cobro" : ""}` }, x),
                ),
              ),
            ),
            h("tbody", null, ...dias.map(fila)),
            h("tfoot", null, fila({ ...t, fecha: null })),
          ),
        )
      : h("p", { clase: "reporte-vacio" }, "Sin ventas ni pagos en este periodo."),
  );
}
