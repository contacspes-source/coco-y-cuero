/** Pedidos: lista por estado, ficha con historial y alta manual. */
import type { EstadoPedido, FormaPago, PedidoAdmin } from "../../../compartido/tipos";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  ESTADOS,
  advertenciaAlAvanzar,
  enlaceWhatsApp,
  esActivo,
  esFiado,
  filtrarPedidos,
  filtrarPorPago,
  contarPorPago,
  type PagoEntregados,
  mensajeParaCliente,
  resumirPedidos,
  siguienteEstado,
  transicionesDe,
  type VistaPedidos,
  gananciaDe,
  FORMAS_PAGO,
  descuentoBienvenida,
  esPrimeraCompra,
} from "../../negocio/ventas";
import { estado, recargarVentas, servicios } from "../estado";
import { avisar, campo, iconoWhatsApp, confirmar, conBotonOcupado, fmtPesos, h, marcarErrores, selector, vaciar } from "../ui";
import { enlaceVolver } from "../navegacion";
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

let vistaActual: VistaPedidos = "activos";
let busqueda = "";

/** Botón "Avanzar" con confirmación y aviso de anticipo/saldo. */
export function botonAvanzar(p: PedidoAdmin, alTerminar: () => void, alSesionVencida: () => void): HTMLElement | null {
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
export function vistaPedidos(alSesionVencida: () => void): HTMLElement {
  const resumen = h("div", { clase: "tarjetas-resumen" });
  const pestanas = h("div", { clase: "pestanas", role: "tablist" });
  const subPago = h("div", { clase: "chips-pago", role: "group", "aria-label": "Pagados o fiados" });
  let pagoEntregados: PagoEntregados = "todos";
  const lista = h("div", { clase: "lista", role: "list" });
  const contador = h("p", { clase: "contador" });

  const recargarYpintar = async () => {
    try {
      await recargarVentas();
      pintar();
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  };

  function renglon(p: PedidoAdmin): HTMLElement {
    const wa = enlaceWhatsApp(p.clienteTelefono, mensajeParaCliente(p));
    return h(
      "article",
      { clase: `renglon renglon-pedido${esActivo(p.estado) ? "" : " de-baja"}`, role: "listitem" },
      h("a", { clase: "renglon-foto", href: `#/pedidos/${p.id}`, tabindex: -1, "aria-hidden": "true" }, miniatura(p.imagenUrl, "")),
      h(
        "div",
        { clase: "renglon-nombre" },
        h("p", { clase: "renglon-marca" }, `Pedido #${p.id} · ${fecha.format(new Date(p.creadoEn))}`),
        h("a", { clase: "renglon-titulo", href: `#/pedidos/${p.id}` }, `${nombrePerfume(p)}${p.ml ? ` · ${p.decantMl ? "decant " : ""}${p.ml} ml` : ""}`),
        h("p", { clase: "renglon-detalle" }, `#${p.numeroCliente ?? "—"} ${p.clienteNombre ?? "Cliente"}${p.ciudadEntrega ? ` · ${p.ciudadEntrega}` : ""}`),
      ),
      h("div", { clase: "renglon-etiquetas" }, chipEstado(p.estado), esFiado(p) ? h("span", { clase: "chip-estado e-fiado" }, "Fiado") : null),
      h(
        "dl",
        { clase: "renglon-cifras" },
        h("div", null, h("dt", null, "Precio"), h("dd", { clase: "precio" }, fmtPesos(p.precioPactado))),
        h("div", null, h("dt", null, "Pagado"), h("dd", null, fmtPesos(p.anticipo))),
        h("div", null, h("dt", null, "Saldo"), h("dd", { clase: p.saldo > 0 && p.estado !== "cancelado" ? "saldo" : undefined }, fmtPesos(p.saldo))),
      ),
      h(
        "div",
        { clase: "renglon-acciones" },
        wa ? h("a", { clase: "boton-wa", href: wa, target: "_blank", rel: "noopener", title: "Mandar mensaje por WhatsApp", "aria-label": "WhatsApp" }, iconoWhatsApp()) : null,
        botonAvanzar(p, () => void recargarYpintar(), alSesionVencida) ?? h("a", { clase: "boton boton-fantasma boton-chico", href: `#/pedidos/${p.id}` }, "Ver"),
      ),
    );
  }

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar #pedido, cliente o perfume…",
    "aria-label": "Buscar",
    value: busqueda,
    al: { input: () => { busqueda = buscador.value; pintarLista(); } },
  });

  function pintarLista() {
    const enVista = filtrarPedidos(estado.pedidos, vistaActual, busqueda);
    const visibles = vistaActual === "entregado" ? filtrarPorPago(enVista, pagoEntregados) : enVista;
    contador.textContent = `${visibles.length} ${visibles.length === 1 ? "pedido" : "pedidos"}`;
    vaciar(
      lista,
      ...(visibles.length
        ? visibles.map(renglon)
        : [
            h(
              "div",
              { clase: "vacio" },
              h("p", null, estado.pedidos.length ? "No hay pedidos en esta vista." : "Todavía no hay pedidos. Cuando un cliente aparte en la página, aparece aquí."),
              h("a", { clase: "boton boton-fantasma", href: "#/pedidos/nuevo" }, "Registrar un pedido"),
            ),
          ]),
    );
  }

  function pintar() {
    const r = resumirPedidos(estado.pedidos);
    const tarjeta = (titulo: string, valor: string, nota: string, vista?: VistaPedidos, alerta = false) =>
      h(
        vista ? "button" : "div",
        {
          clase: `tarjeta-resumen${alerta ? " alerta" : ""}`,
          type: vista ? "button" : undefined,
          al: vista ? { click: () => { vistaActual = vista; pintar(); } } : undefined,
        },
        h("p", { clase: "tarjeta-titulo" }, titulo),
        h("p", { clase: "tarjeta-valor" }, valor),
        h("p", { clase: "tarjeta-nota" }, nota),
      );
    vaciar(
      resumen,
      tarjeta("Por confirmar", String(r.solicitados), "solicitudes nuevas", "consultado", r.solicitados > 0),
      tarjeta("Por comprar", String(r.apartados), "ya dieron anticipo", "apartado"),
      tarjeta("Por entregar", String(r.comprados), "ya los tienes", "comprado"),
      tarjeta("Por cobrar", fmtPesos(r.porCobrar), `${fmtPesos(r.anticiposEnCurso)} en anticipos`),
    );
    if (r.fiado > 0) {
      resumen.append(
        h(
          "a",
          { clase: "tarjeta-resumen alerta tarjeta-fiado", href: "#/deudores" },
          h("p", { clase: "tarjeta-titulo" }, "Te deben (fiado)"),
          h("p", { clase: "tarjeta-valor" }, fmtPesos(r.fiado)),
          h("p", { clase: "tarjeta-nota" }, `${r.deudores} ${r.deudores === 1 ? "persona" : "personas"} · ver quién →`),
        ),
      );
    }
    const opciones: [VistaPedidos, string][] = [
      ["activos", `En curso (${r.solicitados + r.apartados + r.comprados})`],
      ["consultado", "Solicitados"],
      ["apartado", "Apartados"],
      ["comprado", "Comprados"],
      ["entregado", `Entregados (${r.conteo.entregado})`],
      ["cancelado", "Cancelados"],
      ["todos", "Todos"],
    ];
    vaciar(
      pestanas,
      ...opciones.map(([v, t]) =>
        h(
          "button",
          { type: "button", role: "tab", clase: `pestana${vistaActual === v ? " activa" : ""}`, "aria-selected": String(vistaActual === v), al: { click: () => { vistaActual = v; pintar(); } } },
          t,
        ),
      ),
    );
    pintarSubPago();
    pintarLista();
  }

  function pintarSubPago() {
    subPago.hidden = vistaActual !== "entregado";
    if (subPago.hidden) return;
    const c = contarPorPago(estado.pedidos);
    const chips: [PagoEntregados, string][] = [
      ["todos", `Todos (${c.todos})`],
      ["pagados", `Ya pagaron (${c.pagados})`],
      ["fiados", `Fiados (${c.fiados})`],
    ];
    vaciar(
      subPago,
      ...chips.map(([v, t]) =>
        h(
          "button",
          {
            type: "button",
            clase: `chip-pago${v === "fiados" ? " chip-pago-fiado" : ""}${pagoEntregados === v ? " activa" : ""}`,
            "aria-pressed": String(pagoEntregados === v),
            al: { click: () => { pagoEntregados = v; pintarSubPago(); pintarLista(); } },
          },
          t,
        ),
      ),
    );
  }

  const vista = h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Ventas"), h("h1", null, "Pedidos")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-fantasma", href: "#/pedidos/nuevo" }, "+ Pedido"), h("a", { clase: "boton boton-primario", href: "#/venta" }, "+ Venta")),
    ),
    resumen,
    pestanas,
    subPago,
    h("div", { clase: "barra barra-sola" }, buscador),
    contador,
    lista,
  );
  pintar();
  return vista;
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
                    if (!(await confirmar({ titulo: "¿Borrar este pago?", texto: `${fmtPesos(x.monto)} en ${FORMAS_PAGO[x.forma]?.toLowerCase() ?? x.forma}. El saldo del pedido vuelve a subir.`, aceptar: "Borrar", peligro: true }))) return;
                    await ejecutar(e.currentTarget as HTMLButtonElement, () => servicios.ventas.eliminarPago(x.id), "Pago borrado.");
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
  const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));

  // precio de lista = lo que pagó el pedido + lo que se le descontó
  const lista = h("input", { type: "number", min: 0, step: 10, value: p.precioPactado + p.descuento, disabled: cerrado });
  const precioFinal = h("strong", null, fmtPesos(p.precioPactado));
  const descuento = controlDescuento({
    lista: () => num(lista.value) || 0,
    inicial: p.descuento,
    primeraCompra: esPrimeraCompra(p.clienteId, estado.pedidos, p.id),
    desactivado: cerrado,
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
          const cambios = cerrado
            ? { notas: notas.value.trim() || null }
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
              await recargarVentas();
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
    await recargarVentas();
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
                if (!(await confirmar({ titulo: `¿Cancelar el pedido #${p.id}?`, texto: "Ya no se podrá reactivar. Si hubo anticipo, recuerda acordar con el cliente su devolución o cambio.", aceptar: "Cancelar pedido", peligro: true }))) return;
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

