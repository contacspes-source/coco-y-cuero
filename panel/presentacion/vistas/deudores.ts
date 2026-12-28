/**
 * "Me deben": quién se llevó algo fiado, cuánto debe, desde cuándo y su
 * último abono. Desde aquí se registra un abono (se reparte del fiado más
 * viejo al más nuevo) o se le manda un recordatorio por WhatsApp. Y se
 * corrige: "Modificar" abre el pedido (precio, abonos) y "Cambiar quién
 * debe" lo pasa a otra persona.
 *
 * No necesita datos nuevos: sale de los pedidos entregados con saldo.
 */
import type { FormaPago } from "../../../compartido/tipos";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { deudores, diasDesde, enlaceWhatsApp, mensajeRecordatorio, type Deudor } from "../../negocio/ventas";
import { sinAcentos } from "../../../compartido/texto";
import { cargarFiados, estado, servicios } from "../estado";
import { avisar, campo, conBotonOcupado, fmtPesos, h, iconoWhatsApp, marcarErrores, vaciar } from "../ui";
import { formularioCambiarCliente } from "../cambiar-cliente";
import { abrirVistaRapida, selectorForma } from "./pedidos";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" });

function textoDias(d: number): string {
  return d === 0 ? "desde hoy" : d === 1 ? "desde ayer" : `hace ${d} días`;
}

// se recuerda al ir a un cliente o pedido y regresar
let busqueda = "";

export function vistaDeudores(alSesionVencida: () => void): HTMLElement {
  const resumen = h("div", { clase: "tarjetas-resumen tarjetas-2" });
  const lista = h("div", { clase: "lista", role: "list" });
  let abierto: number | null = null;
  let cambiando: number | null = null;

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar por nombre o teléfono…",
    "aria-label": "Buscar deudor",
    value: busqueda,
    al: { input: () => { busqueda = buscador.value; pintar(); } },
  });

  async function recargarYpintar() {
    try {
      await cargarFiados();
      pintar();
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  /** Formulario de abono, dentro de la tarjeta del deudor. */
  function formAbono(d: Deudor): HTMLElement {
    const monto = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric", value: d.debe });
    const forma = selectorForma(d.pedidos.flatMap((p) => p.pagos).at(-1)?.forma ?? "efectivo");
    const nota = h("input", { maxlength: 200, placeholder: "Opcional" });
    const boton = h("button", { clase: "boton boton-primario", type: "submit" }, "Registrar abono");
    const form: HTMLFormElement = h(
      "form",
      {
        clase: "deudor-abono",
        novalidate: true,
        al: {
          submit: async (e) => {
            e.preventDefault();
            marcarErrores(form, []);
            const m = monto.value === "" ? Number.NaN : Number(monto.value);
            try {
              const saldados = await conBotonOcupado(boton, "Guardando…", async () => {
                const n = await servicios.ventas.abonar(d, m, (forma.value || null) as FormaPago | null, nota.value);
                return n;
              });
              avisar(m >= d.debe ? `${d.nombre} quedó al corriente.` : `Abono de ${fmtPesos(m)} registrado${saldados ? ` (${saldados} ${saldados === 1 ? "perfume saldado" : "perfumes saldados"})` : ""}.`, "exito");
              abierto = null;
            } catch (err) {
              if (err instanceof ErrorDeValidacion) {
                // no se guardó nada: se queda lo escrito para corregirlo
                marcarErrores(form, err.problemas);
                return;
              }
              avisar(mensajeDe(err), "error");
              if (esDeSesion(err)) alSesionVencida();
            }
            // aunque falle a medias (varios pagos), se recarga para ver lo que sí quedó
            await recargarYpintar();
          },
        },
      },
      h(
        "div",
        { clase: "campos-3" },
        campo("¿Cuánto te pagó?", monto, { nombre: "monto", ayuda: `Debe ${fmtPesos(d.debe)}` }),
        campo("Forma de pago", forma, { nombre: "forma" }),
        campo("Nota", nota),
      ),
      h(
        "div",
        { clase: "deudor-abono-pie" },
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => { abierto = null; pintar(); } } }, "Cancelar"),
        boton,
      ),
    );
    setTimeout(() => monto.select(), 0);
    return form;
  }

  function tarjeta(d: Deudor): HTMLElement {
    const dias = diasDesde(d.desde);
    const wa = enlaceWhatsApp(d.telefono, mensajeRecordatorio(d));
    return h(
      "article",
      { clase: `deudor${dias > 30 ? " deudor-viejo" : ""}`, role: "listitem" },
      h(
        "div",
        { clase: "deudor-cabeza" },
        h(
          "div",
          { clase: "deudor-quien" },
          h("a", { clase: "renglon-titulo", href: `#/clientes/${d.clienteId}` }, d.nombre),
          h(
            "p",
            { clase: "renglon-detalle" },
            [`Fiado ${textoDias(dias)}`, d.ultimoAbono ? `último abono ${fmtPesos(d.ultimoAbono.monto)} el ${fecha.format(new Date(d.ultimoAbono.fecha))}` : "sin abonos", d.telefono ?? "sin WhatsApp"].join(" · "),
          ),
        ),
        h("p", { clase: "deudor-debe" }, h("span", null, "Debe"), fmtPesos(d.debe)),
      ),
      h(
        "ul",
        { clase: "deudor-pedidos" },
        d.pedidos.map((p) =>
          h(
            "li",
            null,
            h("a", { href: `#/pedidos/${p.id}` }, `${p.marca ?? ""} ${p.perfume ?? "Perfume"}${p.ml ? ` ${p.ml} ml` : ""}`.trim()),
            h("span", null, `${fmtPesos(p.saldo)} de ${fmtPesos(p.precioPactado)}`),
            h(
              "button",
              {
                type: "button",
                clase: "boton boton-fantasma boton-chico",
                "aria-label": `Modificar el precio o los abonos de ${p.perfume ?? "este perfume"}`,
                al: { click: () => abrirVistaRapida(p, { alCambiar: () => void recargarYpintar(), alSesionVencida }) },
              },
              "Modificar",
            ),
          ),
        ),
      ),
      abierto === d.clienteId
        ? formAbono(d)
        : cambiando === d.clienteId
        ? formularioCambiarCliente({
            pedidos: d.pedidos,
            alTerminar: async () => { cambiando = null; await recargarYpintar(); },
            alCancelar: () => { cambiando = null; pintar(); },
            alSesionVencida,
          })
        : h(
            "div",
            { clase: "deudor-acciones" },
            wa
              ? h("a", { clase: "boton boton-fantasma boton-chico boton-con-icono", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Recordarle")
              : h("a", { clase: "boton boton-fantasma boton-chico", href: `#/clientes/${d.clienteId}`, title: "Agrega su WhatsApp para poder recordarle" }, "Agregar WhatsApp"),
            h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { cambiando = d.clienteId; abierto = null; pintar(); } } }, "Cambiar quién debe"),
            h("button", { type: "button", clase: "boton boton-primario boton-chico", al: { click: () => { abierto = d.clienteId; cambiando = null; pintar(); } } }, "Registrar abono"),
          ),
    );
  }

  function pintar() {
    const todos = deudores(estado.pedidos);
    const total = todos.reduce((s, d) => s + d.debe, 0);
    const viejos = todos.filter((d) => diasDesde(d.desde) > 30);
    vaciar(
      resumen,
      h("div", { clase: `tarjeta-resumen${total > 0 ? " alerta" : ""}` }, h("p", { clase: "tarjeta-titulo" }, "Te deben"), h("p", { clase: "tarjeta-valor" }, fmtPesos(total)), h("p", { clase: "tarjeta-nota" }, `${todos.length} ${todos.length === 1 ? "persona" : "personas"}`)),
      h("div", { clase: "tarjeta-resumen" }, h("p", { clase: "tarjeta-titulo" }, "Más de 30 días"), h("p", { clase: "tarjeta-valor" }, fmtPesos(viejos.reduce((s, d) => s + d.debe, 0))), h("p", { clase: "tarjeta-nota" }, `${viejos.length} ${viejos.length === 1 ? "persona" : "personas"}`)),
    );
    const palabras = sinAcentos(busqueda).split(/\s+/).filter(Boolean);
    const visibles = todos.filter((d) => palabras.every((w) => sinAcentos(`${d.nombre} ${d.telefono ?? ""} ${d.numeroCliente ?? ""}`).includes(w)));
    vaciar(
      lista,
      ...(visibles.length
        ? visibles.map(tarjeta)
        : [
            h(
              "div",
              { clase: "vacio" },
              h("p", null, todos.length ? "Nadie con ese nombre te debe." : "Nadie te debe nada. 🎉"),
              h("p", { clase: "panel-ayuda" }, "Cuando registres una venta con \"Se lo llevó y me debe\", aparece aquí."),
            ),
          ]),
    );
  }

  const vista = h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Ventas"), h("h1", null, "Me deben")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-primario", href: "#/venta" }, "+ Venta")),
    ),
    resumen,
    h("div", { clase: "barra barra-sola" }, buscador),
    lista,
  );
  pintar();
  return vista;
}
