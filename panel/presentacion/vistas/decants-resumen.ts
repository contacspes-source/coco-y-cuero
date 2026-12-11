/**
 * Decants → Ventas: el resumen del día con gráficas, a lo ancho.
 *
 *   - Días: un toque en "Hoy" o en un domingo anterior (o en su barra
 *     de la gráfica "Últimos días") y todo se cambia a ese día.
 *   - Tarjetas: vendido, ganancia, promedio por decant, caja y fiado.
 *   - Gráficas: por hora, últimos días, lo que más se vendió, cómo te
 *     pagaron y qué tamaños.
 *   - Abajo, las ventas de ese día para consultarlas o borrarlas.
 */
import type { PedidoAdmin } from "../../../compartido/tipos";
import { diaMexico, fmtMl, resumenDecants } from "../../negocio/decants";
import { cobradoPorForma, diasConVentas, nombreCortoDia, ventasDecant, ventasPorHora, ventasPorTamano } from "../../negocio/decants-estadisticas";
import { FORMAS_PAGO } from "../../negocio/ventas";
import { estado, recargar, recargarDecants, recargarVentas, servicios } from "../estado";
import { avisar, confirmar, conBotonOcupado, fmtPesos, h, vaciar } from "../ui";
import "../../decants-rapida.css";

const horaMx = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", hour: "numeric", minute: "2-digit" });
const enteros = new Intl.NumberFormat("es-MX");

// se recuerda mientras el panel esté abierto
let diaElegido: string | null = null;

export interface Barra {
  etiqueta: string;
  valor: number;
  /** texto encima de la barra (vacío = nada) */
  arriba?: string;
  /** lo que dice al pasar el dedo o el mouse */
  detalle: string;
  activa?: boolean;
  al?: () => void;
}

/** Columnas verticales (HTML: se acomodan solas a lo ancho). */
export function columnas(barras: Barra[], nombre: string): HTMLElement {
  const max = Math.max(0, ...barras.map((b) => b.valor));
  return h(
    "div",
    { clase: "grafica-columnas", role: "list", "aria-label": nombre },
    ...barras.map((b) => {
      const relleno = h("span", { clase: "gc-relleno" });
      relleno.style.height = `${max > 0 ? Math.max(b.valor > 0 ? 3 : 0, (b.valor / max) * 100) : 0}%`; // CSSOM: la CSP no deja style="…"
      const cuerpo = [h("span", { clase: "gc-valor" }, b.arriba ?? ""), h("span", { clase: "gc-pista" }, relleno), h("span", { clase: "gc-etiqueta" }, b.etiqueta)];
      const clase = `gc-col${b.activa ? " activa" : ""}${b.valor === 0 ? " cero" : ""}`;
      return b.al
        ? h("button", { type: "button", clase, role: "listitem", title: b.detalle, "aria-label": b.detalle, "aria-pressed": b.activa ? "true" : "false", al: { click: b.al } }, ...cuerpo)
        : h("div", { clase, role: "listitem", title: b.detalle, "aria-label": b.detalle }, ...cuerpo);
    }),
  );
}

/** Barras horizontales: nombre, barra y valor. */
export function renglones(datos: { nombre: string; valor: number; texto: string; nota?: string }[], nombre: string): HTMLElement {
  const max = Math.max(0, ...datos.map((d) => d.valor));
  return h(
    "ul",
    { clase: "grafica-renglones", "aria-label": nombre },
    ...datos.map((d) => {
      const relleno = h("span", { clase: "gr-relleno" });
      relleno.style.width = `${max > 0 ? Math.max(d.valor > 0 ? 2 : 0, (d.valor / max) * 100) : 0}%`;
      return h(
        "li",
        { title: `${d.nombre}: ${d.texto}${d.nota ? ` · ${d.nota}` : ""}` },
        h("span", { clase: "gr-nombre" }, d.nombre),
        h("span", { clase: "gr-pista" }, relleno),
        h("span", { clase: "gr-valor" }, d.texto, d.nota ? h("span", { clase: "gr-nota" }, d.nota) : null),
      );
    }),
  );
}

function tarjetaGrafica(titulo: string, sub: string, contenido: HTMLElement, clase = ""): HTMLElement {
  return h("section", { clase: `panel resumen-grafica ${clase}` }, h("div", { clase: "resumen-grafica-cabeza" }, h("h3", null, titulo), sub ? h("p", { clase: "campo-ayuda" }, sub) : null), contenido);
}

export function seccionResumenDecants(op: { alCambiarFrascos: () => void; fallo: (e: unknown) => void }): HTMLElement {
  const hoy = diaMexico(new Date());
  diaElegido ??= hoy;
  const raiz = h("div", { clase: "resumen-decants" });
  const fecha = h("input", { type: "date", max: hoy, "aria-label": "Otro día" });
  fecha.addEventListener("change", () => {
    if (fecha.value) elegir(fecha.value);
  });

  function elegir(dia: string) {
    diaElegido = dia;
    pintar();
  }

  function pintar() {
    const dia = diaElegido ?? hoy;
    fecha.value = dia;
    const r = resumenDecants(estado.pedidos, dia);
    const caja = cobradoPorForma(estado.pedidos, dia);
    const dias = diasConVentas(estado.pedidos, 8, hoy);
    if (!dias.some((d) => d.dia === dia)) {
      dias.push({ dia, ventas: r.ventas, ingresos: r.ingresos, ganancia: r.ganancia });
      dias.sort((a, b) => a.dia.localeCompare(b.dia));
    }
    const horas = ventasPorHora(estado.pedidos, dia);
    const tamanos = ventasPorTamano(estado.pedidos, dia);

    // ---- días (un toque)
    const chips = h(
      "div",
      { clase: "pestanas pestanas-chicas resumen-dias", role: "tablist", "aria-label": "Día" },
      ...[...dias].reverse().slice(0, 6).map((d) =>
        h("button", { type: "button", role: "tab", clase: `pestana${d.dia === dia ? " activa" : ""}`, "aria-selected": String(d.dia === dia), al: { click: () => elegir(d.dia) } }, nombreCortoDia(d.dia, hoy)),
      ),
    );

    const tarjeta = (t: string, v: string, n = "", clase = "") => h("div", { clase: `tarjeta-resumen ${clase}` }, h("p", { clase: "tarjeta-titulo" }, t), h("p", { clase: "tarjeta-valor" }, v), h("p", { clase: "tarjeta-nota" }, n));
    const anterior = [...dias].reverse().find((d) => d.dia < dia && d.ventas > 0);
    const vsAnterior = anterior ? `${nombreCortoDia(anterior.dia, hoy)}: ${fmtPesos(anterior.ingresos)}` : "";

    vaciar(
      raiz,
      h("div", { clase: "resumen-barra" }, h("h2", null, dia === hoy ? "Hoy" : `Ventas del ${nombreCortoDia(dia, hoy)}`), chips, fecha),
      h(
        "div",
        { clase: "tarjetas-resumen resumen-kpis" },
        tarjeta("Vendido", fmtPesos(r.ingresos), `${r.ventas} ${r.ventas === 1 ? "decant" : "decants"} · ${fmtMl(r.ml)}${vsAnterior ? ` · ${vsAnterior}` : ""}`, "principal"),
        tarjeta("Ganancia", fmtPesos(r.ganancia), r.ingresos > 0 ? `${Math.round((r.ganancia / r.ingresos) * 100)} % de lo vendido · costo ${fmtPesos(r.costo)}` : "—"),
        tarjeta("Promedio por decant", r.ventas ? fmtPesos(Math.round(r.ingresos / r.ventas)) : "—", r.ventas ? `${fmtMl(Math.round((r.ml / r.ventas) * 10) / 10)} en promedio` : ""),
        tarjeta("En caja", fmtPesos(caja.efectivo + caja.transferencia + caja.otro), `efectivo ${fmtPesos(caja.efectivo)} · transferencia ${fmtPesos(caja.transferencia)}`),
        tarjeta("Fiado", fmtPesos(caja.fiado), "pendiente de cobrar", caja.fiado > 0 ? "alerta" : ""),
      ),
      h(
        "div",
        { clase: "resumen-graficas" },
        tarjetaGrafica(
          "Por hora",
          r.ventas ? "Cuánto vendiste en cada hora (encima, cuántos decants)." : "Sin ventas ese día todavía.",
          columnas(
            horas.map((x) => ({
              etiqueta: `${x.hora}`,
              valor: x.ingresos,
              arriba: x.ventas ? String(x.ventas) : "",
              detalle: `${x.hora}:00 a ${x.hora + 1}:00 · ${x.ventas} ${x.ventas === 1 ? "decant" : "decants"} · ${fmtPesos(x.ingresos)}`,
            })),
            "Ventas por hora",
          ),
        ),
        tarjetaGrafica(
          "Últimos días de venta",
          "Toca una barra para ver ese día.",
          columnas(
            dias.map((d) => ({
              etiqueta: nombreCortoDia(d.dia, hoy).replace(/^\S+ /, ""),
              valor: d.ingresos,
              arriba: d.ingresos ? `$${enteros.format(Math.round(d.ingresos))}` : "",
              detalle: `${nombreCortoDia(d.dia, hoy)} · ${d.ventas} decants · ${fmtPesos(d.ingresos)} · ganancia ${fmtPesos(d.ganancia)}`,
              activa: d.dia === dia,
              al: () => elegir(d.dia),
            })),
            "Ventas de los últimos días",
          ),
        ),
        tarjetaGrafica(
          "Lo que más se vendió",
          "",
          r.porPerfume.length
            ? renglones(r.porPerfume.slice(0, 8).map((x) => ({ nombre: x.nombre, valor: x.ingresos, texto: fmtPesos(x.ingresos), nota: `${x.ventas} · ${fmtMl(x.ml)}` })), "Perfumes más vendidos")
            : h("p", { clase: "campo-ayuda" }, "Aún nada."),
        ),
        tarjetaGrafica(
          "Cómo te pagaron y qué tamaños",
          "",
          h(
            "div",
            { clase: "resumen-dos" },
            renglones(
              [
                { nombre: "Efectivo", valor: caja.efectivo, texto: fmtPesos(caja.efectivo) },
                { nombre: "Transferencia", valor: caja.transferencia, texto: fmtPesos(caja.transferencia) },
                ...(caja.otro ? [{ nombre: "Otro", valor: caja.otro, texto: fmtPesos(caja.otro) }] : []),
                { nombre: "Fiado", valor: caja.fiado, texto: fmtPesos(caja.fiado) },
              ],
              "Formas de pago",
            ),
            tamanos.length
              ? renglones(tamanos.map((t) => ({ nombre: `${t.ml} ml`, valor: t.ventas, texto: `${t.ventas}`, nota: fmtPesos(t.ingresos) })), "Tamaños vendidos")
              : h("p", { clase: "campo-ayuda" }, "Sin tamaños todavía."),
          ),
        ),
      ),
      h(
        "section",
        { clase: "panel resumen-ventas" },
        h("h3", null, `Ventas de ese día (${r.ventas})`),
        ...listaVentas(dia),
      ),
    );
  }

  // ---- consultar y dar de baja las ventas de ese día
  function listaVentas(dia: string): HTMLElement[] {
    const ventas = ventasDecant(estado.pedidos)
      .filter((p) => diaMexico(p.creadoEn) === dia)
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
    if (!ventas.length) return [h("p", { clase: "campo-ayuda" }, "No hay ventas ese día.")];
    return [
      h(
        "ul",
        { clase: "decant-lista decant-ventas" },
        ventas.map((p) =>
          h(
            "li",
            null,
            h(
              "div",
              { clase: "decant-venta-info" },
              h("strong", null, `${p.marca} ${p.perfume} · ${fmtMl(p.decantMl!)}`),
              h("span", { clase: "ac-detalle" }, `${horaMx.format(new Date(p.creadoEn))} · ${comoPago(p)} · ${p.clienteNombre}`),
            ),
            h("span", { clase: "decant-venta-precio" }, fmtPesos(p.precioPactado)),
            h(
              "div",
              { clase: "decant-venta-acciones" },
              h("a", { clase: "boton boton-fantasma boton-chico", href: `#/pedidos/${p.id}` }, "Ver"),
              h("button", { type: "button", clase: "boton boton-peligro boton-chico", al: { click: (e) => void borrarVenta(p, e.currentTarget as HTMLButtonElement) } }, "Borrar"),
            ),
          ),
        ),
      ),
    ];
  }

  async function borrarVenta(p: PedidoAdmin, boton: HTMLButtonElement) {
    const ml = fmtMl(p.decantMl!);
    const ok = await confirmar({
      titulo: "¿Borrar esta venta?",
      texto: `${p.marca} ${p.perfume} · ${ml} · ${fmtPesos(p.precioPactado)}. Se borra junto con su pago, deja de contar en los reportes y los ${ml} regresan al frasco. No se puede deshacer.`,
      aceptar: "Borrar venta",
      peligro: true,
    });
    if (!ok) return;
    try {
      await conBotonOcupado(boton, "…", () => servicios.decants.borrarVenta(p.id));
      await Promise.all([recargarDecants(), recargarVentas(), recargar()]).catch(() => {});
      avisar("Venta borrada.", "exito");
      op.alCambiarFrascos();
      pintar();
    } catch (e) {
      op.fallo(e);
    }
  }

  pintar();
  return raiz;
}

function comoPago(p: PedidoAdmin): string {
  if (p.saldo > 0) return p.pagos.length ? "fiado (dejó algo)" : "fiado";
  const formas = [...new Set(p.pagos.map((x) => FORMAS_PAGO[x.forma]?.toLowerCase() ?? x.forma))];
  return formas.join(" + ") || "pagado";
}
