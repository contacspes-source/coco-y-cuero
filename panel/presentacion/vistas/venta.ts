/**
 * Registrar una venta o un pedido en una sola pantalla, pensada para el
 * teléfono:
 *
 *   1. ¿Qué se llevó?  → buscador de perfumes (escribe unas letras)
 *   2. ¿Quién?         → buscador de clientes; si no existe se crea ahí
 *                        mismo, o "Sin datos" para ventas de mostrador
 *   3. ¿Cómo pagó?     → tarjetas grandes + forma de pago con un toque
 *
 * #/venta      abre en "Pagó y se lo llevó" (venta en el momento)
 * #/pedidos/nuevo abre en "Aún no paga" (pedido para conseguir)
 */
import type { Rifa } from "../../../compartido/tipos";
import { problemasPorRifa } from "../../negocio/rifas";
import { avisoRifa, cargarRifaAbierta, casillaSinRifa, darBoletoDeVenta } from "../rifa-en-venta";
import type { ClienteAdmin, FormaPago, NuevoPedido, PagoInicial } from "../../../compartido/tipos";
import {
  clienteMostrador,
  gananciaEstimada,
  opcionesDeCliente,
  opcionesDePerfume,
  puedeCrearCliente,
  type OpcionDeBusqueda,
  type PresentacionElegible,
} from "../../negocio/busqueda";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { editar, leerNumero, perfumesEditados, renglonesDePrecio, validarPrecioCosto } from "../../negocio/precios-costos";
import { ganancia as gananciaDe } from "../../negocio/precios";
import {
  FORMAS_PAGO,
  PAGOS_SIN_DATOS,
  anticipoSugerido,
  descuentoBienvenida,
  yaCompro,
  pagoInicialDe,
  precioFinalDe,
  type ClienteDeVenta,
} from "../../negocio/ventas";
import { precioDecant, tamanosActivos } from "../../negocio/decants";
import { crearBuscador } from "../buscador";
import { estado, recargar, recargarClientes, recargarDecants, servicios } from "../estado";
import { avisar, campo, conBotonOcupado, fmtPesos, fmtPorcentaje, h, marcarErrores, vaciar } from "../ui";
import { botonCancelar, enlaceVolver } from "../navegacion";
import { miniatura } from "./catalogo";
import { controlDescuento } from "./pedidos";

export type ModoAlta = "venta" | "pedido";

const OPCIONES_PAGO: Record<ModoAlta, { valor: PagoInicial; titulo: string; ayuda: string }[]> = {
  venta: [
    { valor: "venta-directa", titulo: "Pagó y se lo llevó", ayuda: "Venta cerrada: queda Entregado." },
    { valor: "fiado", titulo: "Se lo llevó y me debe", ayuda: "Fiado: queda Entregado con saldo y lo ves en \"Me deben\"." },
    { valor: "anticipo", titulo: "Dejó anticipo", ayuda: "Queda Apartado; el resto se cobra al entregar." },
    { valor: "completo", titulo: "Pagó, falta entregar", ayuda: "Queda Apartado y pagado." },
    { valor: "nada", titulo: "Aún no paga", ayuda: "Queda como Solicitado." },
  ],
  pedido: [
    { valor: "nada", titulo: "Aún no paga", ayuda: "Queda como Solicitado." },
    { valor: "anticipo", titulo: "Dejó anticipo", ayuda: "Queda Apartado; el resto se cobra al entregar." },
    { valor: "completo", titulo: "Pagó completo", ayuda: "Queda Apartado y pagado; falta comprarlo o entregarlo." },
    { valor: "venta-directa", titulo: "Pagó y se lo llevó", ayuda: "Venta cerrada: queda Entregado." },
    { valor: "fiado", titulo: "Se lo llevó y me debe", ayuda: "Fiado: queda Entregado con saldo y lo ves en \"Me deben\"." },
  ],
};

export function vistaVenta(modo: ModoAlta, clienteInicial: number | null, navegar: (r: string) => void, alSesionVencida: () => void): HTMLElement {
  let presentacion: PresentacionElegible | null = null;
  let cliente: ClienteDeVenta = { tipo: "existente", id: clienteInicial };
  let pagoInicial: PagoInicial = OPCIONES_PAGO[modo][0]!.valor;
  /** ml del decant cuando el pedido es de un decant; null = frasco completo (solo en «+ Pedido») */
  let decantMl: number | null = null;
  let formaPago: FormaPago | null = modo === "venta" ? "efectivo" : null;

  const clienteActual = (): ClienteAdmin | null => {
    const id = cliente.tipo === "nuevo" ? null : cliente.id;
    return id ? estado.clientes.find((c) => c.id === id) ?? null : null;
  };

  // ---------------------------------------------------------- 1. perfume
  const lista = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric" });
  const precioFinal = h("strong", { clase: "venta-total-cifra" }, "—");
  const ganancia = h("p", { clase: "venta-ganancia", "aria-live": "polite" });
  const cajaDescuento = h("div", { clase: "campo", dataset: { campo: "descuento" } });
  // frasco completo o decant: solo al levantar un pedido (el decant que se
  // lleva en el momento se vende en Decants → Venta rápida)
  const tamanos = (): number[] => {
    const activos = tamanosActivos(estado.decants).map((t) => t.ml);
    return activos.length ? activos : [5, 10];
  };
  const cajaTamano = h("div", { clase: "campo", dataset: { campo: "tamano" }, hidden: modo !== "pedido" });
  const costoActual = (): number | null => {
    if (!presentacion || presentacion.costo === null) return null;
    return decantMl && presentacion.ml > 0 ? Math.round(((presentacion.costo * decantMl) / presentacion.ml) * 100) / 100 : presentacion.costo;
  };
  function elegirTamano(ml: number | null) {
    decantMl = ml;
    if (presentacion) {
      lista.value = String(ml ? precioDecant(estado.decants, { perfumeId: presentacion.perfumeId, precio: presentacion.precio, ml: presentacion.ml }, ml).precio : presentacion.precio);
    }
    // un decant aquí siempre es para entregar después
    if (ml && (pagoInicial === "venta-directa" || pagoInicial === "fiado")) pagoInicial = "nada";
    pintarTamano();
    armarDescuento();
    elegirPago(pagoInicial);
  }
  function pintarTamano() {
    const boton = (ml: number | null, texto: string) =>
      h("button", { type: "button", clase: decantMl === ml ? "activo" : "", "aria-pressed": String(decantMl === ml), al: { click: () => elegirTamano(ml) } }, texto);
    vaciar(
      cajaTamano,
      h("label", null, "¿Frasco o decant?"),
      h("div", { clase: "segmento", role: "group", "aria-label": "Frasco completo o decant" }, boton(null, presentacion ? `Frasco ${presentacion.ml} ml` : "Frasco completo"), ...tamanos().map((ml) => boton(ml, `Decant ${ml} ml`))),
      decantMl
        ? h("p", { clase: "campo-ayuda" }, "Se aparta sin tocar el frasco. Los ml se descuentan cuando pulses «Entregar decant» en el pedido. Si se lo lleva ahora, véndelo en Decants → Venta rápida.")
        : null,
      h("p", { clase: "campo-error", role: "alert" }),
    );
  }
  pintarTamano();
  // tamaños, % extra y precios fijos de decants: se piden aquí porque esta pantalla no los trae
  if (modo === "pedido") {
    void recargarDecants()
      .then(() => { if (decantMl) elegirTamano(decantMl); else pintarTamano(); })
      .catch(() => {});
  }

  const detallePrecio = h(
    "div",
    { clase: "venta-precio", hidden: true },
    cajaTamano,
    h(
      "div",
      { clase: "campos-3" },
      campo("Precio", lista, { nombre: "precio" }),
      cajaDescuento,
      h("div", { clase: "campo campo-saldo" }, h("label", null, "Precio final"), precioFinal),
    ),
    ganancia,
  );

  // ---- editar el costo y el precio del catálogo sin salir de la venta
  const catCosto = h("input", { type: "text", inputmode: "decimal", placeholder: "—", autocomplete: "off" });
  const catPrecio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off" });
  const catGanancia = h("p", { clase: "venta-ganancia" });
  const catError = h("p", { clase: "campo-error", role: "alert" });
  const catGuardar = h("button", { type: "button", clase: "boton boton-primario boton-chico", al: { click: () => void guardarCatalogo() } }, "Guardar en catálogo");
  const cajaCatalogo = h(
    "div",
    { clase: "venta-catalogo", hidden: true },
    h("p", { clase: "venta-etiqueta" }, "Precio y costo en el catálogo"),
    h(
      "div",
      { clase: "campos-2" },
      campo("Lo que te cuesta", catCosto, { nombre: "cat-costo" }),
      campo("Precio de venta (página)", catPrecio, { nombre: "cat-precio" }),
    ),
    catGanancia,
    catError,
    h(
      "div",
      { clase: "venta-catalogo-pie" },
      h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { cajaCatalogo.hidden = true; abrirCatalogo.hidden = false; } } }, "Cancelar"),
      catGuardar,
    ),
  );
  const abrirCatalogo = h(
    "button",
    {
      type: "button",
      clase: "enlace venta-catalogo-abrir",
      al: {
        click: () => {
          if (!presentacion) return;
          catCosto.value = presentacion.costo === null ? "" : String(presentacion.costo);
          catPrecio.value = String(presentacion.precio);
          cajaCatalogo.hidden = false;
          abrirCatalogo.hidden = true;
          refrescarCatalogo();
          catCosto.focus();
        },
      },
    },
    "Cambiar costo o precio de venta",
  );
  detallePrecio.append(abrirCatalogo, cajaCatalogo);

  function refrescarCatalogo() {
    const p = leerNumero(catPrecio.value);
    const c = leerNumero(catCosto.value);
    const problemas = validarPrecioCosto(p, c);
    catPrecio.classList.toggle("invalido", problemas.some((x) => x.campo === "precio"));
    catCosto.classList.toggle("invalido", problemas.some((x) => x.campo === "costo"));
    catError.textContent = problemas.map((x) => x.mensaje).join(" ");
    const g = p !== null && Number.isFinite(p) && p > 0 && c !== null && Number.isFinite(c) ? gananciaDe(p, c) : null;
    catGanancia.className = `venta-ganancia${g !== null && g < 0 ? " perdida" : ""}`;
    catGanancia.textContent = g === null || p === null ? "" : `Ganancia vendiéndolo a ${fmtPesos(p)}: ${fmtPesos(g)} (${fmtPorcentaje(g / p)})`;
    catGuardar.disabled = problemas.length > 0;
  }
  catCosto.addEventListener("input", refrescarCatalogo);
  catPrecio.addEventListener("input", refrescarCatalogo);

  async function guardarCatalogo() {
    if (!presentacion) return;
    const id = presentacion.presentacionId;
    const renglon = renglonesDePrecio(estado.perfumes).find((r) => r.presentacionId === id);
    if (!renglon) return;
    const p = leerNumero(catPrecio.value);
    const c = leerNumero(catCosto.value);
    if (validarPrecioCosto(p, c).length || p === null) return refrescarCatalogo();
    const editados = perfumesEditados(estado.perfumes, editar(new Map(), renglon, p, c));
    if (!editados.length) {
      cajaCatalogo.hidden = true;
      abrirCatalogo.hidden = false;
      return;
    }
    try {
      const r = await conBotonOcupado(catGuardar, "Guardando…", async () => {
        const r = await servicios.catalogo.guardarPreciosYCostos(editados);
        if (r.guardados) await recargar();
        return r;
      });
      if (r.fallidos.length) {
        const err = r.fallidos[0]!.error;
        catError.textContent = mensajeDe(err);
        if (esDeSesion(err)) alSesionVencida();
        return;
      }
      avisar("Precio y costo guardados en el catálogo.", "exito");
      cajaCatalogo.hidden = true;
      abrirCatalogo.hidden = false;
      // vuelve a elegir el perfume con los datos nuevos (precio y costo al día)
      const nueva = opcionesDePerfume(estado.perfumes).find((o) => o.dato.presentacionId === id);
      if (nueva) buscaPerfume.elegir(nueva);
    } catch (e) {
      catError.textContent = mensajeDe(e);
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  const buscaPerfume = crearBuscador<PresentacionElegible>({
    placeholder: "Escribe marca o nombre: khamrah, 212, sauvage…",
    fuente: () => opcionesDePerfume(estado.perfumes),
    foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
    sinResultados: "No está en el catálogo. Dalo de alta primero en Catálogo.",
    alElegir: (o) => {
      presentacion = o?.dato ?? null;
      decantMl = null;
      pintarTamano();
      if (presentacion) lista.value = String(presentacion.precio);
      cajaCatalogo.hidden = true;
      abrirCatalogo.hidden = false;
      detallePrecio.hidden = !presentacion;
      armarDescuento();
      refrescar();
      if (presentacion && !clienteListo()) setTimeout(() => buscaCliente.enfocar(), 0);
    },
  });

  // ---------------------------------------------------------- 2. cliente
  const nombreNuevo = h("input", { maxlength: 80, autocomplete: "off", autocapitalize: "words" });
  const telNuevo = h("input", { type: "tel", inputmode: "tel", maxlength: 16, placeholder: "Opcional, 10 dígitos", autocomplete: "off" });
  const cajaNuevo = h(
    "div",
    { clase: "venta-cliente-nuevo", hidden: true },
    h("p", { clase: "venta-etiqueta" }, "Cliente nuevo"),
    h(
      "div",
      { clase: "campos-2" },
      campo("Nombre", nombreNuevo, { nombre: "cliente-nombre" }),
      campo("WhatsApp", telNuevo, { nombre: "cliente-telefono", ayuda: "Para mandarle mensajes desde el panel." }),
    ),
    h("button", { type: "button", clase: "enlace", al: { click: () => usarExistente(null) } }, "Mejor buscar un cliente que ya existe"),
  );
  const cajaMostrador = h(
    "div",
    { clase: "venta-mostrador", hidden: true },
    h("span", null, h("strong", null, "Sin datos del cliente"), h("span", { clase: "ac-detalle" }, "Venta de mostrador. Debe quedar pagada.")),
    h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => usarExistente(null) } }, "Cambiar"),
  );

  const buscaCliente = crearBuscador<ClienteAdmin>({
    placeholder: "Nombre, teléfono o número de cliente…",
    fuente: () => opcionesDeCliente(estado.clientes),
    sinResultados: "Nadie con ese nombre todavía.",
    extra: (texto) =>
      puedeCrearCliente(texto, estado.clientes)
        ? { titulo: `Nuevo cliente: «${texto.trim()}»`, detalle: "Se da de alta al guardar la venta", al: () => usarNuevo(texto.trim()) }
        : null,
    alElegir: (o) => {
      if (cliente.tipo === "existente" || o) cliente = { tipo: "existente", id: o ? o.dato.id : null };
      alCambiarCliente();
    },
  });
  const botonSinDatos = h(
    "button",
    { type: "button", clase: "boton boton-fantasma boton-chico venta-sin-datos", al: { click: () => usarMostrador() } },
    "Sin datos (mostrador)",
  );
  // rifa automática de botellas: con una abierta, la venta pide los datos del cliente
  let rifaAbierta: Rifa | null = null;
  // "No entra a la rifa" (sin WhatsApp o no quiere): como si no hubiera rifa
  const sinRifa = casillaSinRifa((marcada) => {
    if (marcada && cliente.tipo === "existente" && !cliente.id) usarMostrador();
    else if (!marcada && cliente.tipo === "mostrador") usarExistente(null);
    else alCambiarCliente();
  });
  const rifaVigente = () => (sinRifa.marcada() ? null : rifaAbierta);
  const cajaRifa = h("div");
  if (modo === "venta") {
    void cargarRifaAbierta("frasco").then((a) => {
      rifaAbierta = a?.rifa ?? null;
      if (!a) return;
      vaciar(cajaRifa, avisoRifa(a), sinRifa.elemento);
      if (cliente.tipo === "mostrador") usarExistente(null);
      else alCambiarCliente();
    });
  }
  const cajaBuscaCliente = h("div", { clase: "venta-busca-cliente" }, buscaCliente.elemento, botonSinDatos);
  const campoCliente = h("div", { clase: "campo", dataset: { campo: "cliente" } }, cajaBuscaCliente, h("p", { clase: "campo-error", role: "alert" }));

  function usarExistente(c: OpcionDeBusqueda<ClienteAdmin> | null) {
    cliente = { tipo: "existente", id: c ? c.dato.id : null };
    buscaCliente.elegir(c);
    alCambiarCliente();
    if (!c) setTimeout(() => buscaCliente.enfocar(), 0);
  }
  function usarNuevo(nombre: string) {
    cliente = { tipo: "nuevo", nombre, telefono: "" };
    nombreNuevo.value = nombre;
    telNuevo.value = "";
    alCambiarCliente();
    setTimeout(() => telNuevo.focus(), 0);
  }
  function usarMostrador() {
    cliente = { tipo: "mostrador", id: clienteMostrador(estado.clientes)?.id ?? null };
    // sin datos solo tiene sentido si queda pagada
    if (!PAGOS_SIN_DATOS.includes(pagoInicial)) elegirPago("venta-directa");
    alCambiarCliente();
  }
  const clienteListo = () =>
    cliente.tipo === "mostrador" || (cliente.tipo === "existente" && !!cliente.id) || (cliente.tipo === "nuevo" && cliente.nombre.trim().length > 1);

  function alCambiarCliente() {
    campoCliente.hidden = cliente.tipo !== "existente";
    botonSinDatos.hidden = cliente.tipo !== "existente" || !!cliente.id || rifaVigente() !== null;
    cajaNuevo.hidden = cliente.tipo !== "nuevo";
    cajaMostrador.hidden = cliente.tipo !== "mostrador";
    const c = clienteActual();
    if (c?.ciudad && !ciudad.value) ciudad.value = c.ciudad;
    armarDescuento();
    refrescar();
  }
  nombreNuevo.addEventListener("input", () => { if (cliente.tipo === "nuevo") cliente.nombre = nombreNuevo.value; });
  telNuevo.addEventListener("input", () => { if (cliente.tipo === "nuevo") cliente.telefono = telNuevo.value; refrescar(); });

  // ---------------------------------------------------------- 3. pago
  const anticipo = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric" });
  const ayudaAnticipo = h("p", { clase: "campo-ayuda" });
  const etiquetaAnticipo = h("label", null, "¿Cuánto dejó?");
  const filaAnticipo = h("div", { clase: "campo", dataset: { campo: "anticipo" } }, etiquetaAnticipo, anticipo, ayudaAnticipo, h("p", { clase: "campo-error", role: "alert" }));
  const radios = new Map<PagoInicial, HTMLInputElement>();
  const tarjetasPago = OPCIONES_PAGO[modo].map((o) => {
    const radio = h("input", {
      type: "radio",
      name: "pago-inicial",
      value: o.valor,
      checked: o.valor === pagoInicial,
      al: { change: () => elegirPago(o.valor) },
    });
    radios.set(o.valor, radio);
    return h("label", { clase: "opcion-pago" }, radio, h("span", { clase: "opcion-pago-titulo" }, o.titulo), h("span", { clase: "opcion-pago-ayuda" }, o.ayuda));
  });
  function elegirPago(v: PagoInicial) {
    pagoInicial = v;
    const r = radios.get(v);
    if (r) r.checked = true;
    refrescar();
  }

  const botonesForma = new Map<FormaPago, HTMLButtonElement>();
  const filaForma = h(
    "div",
    { clase: "campo", dataset: { campo: "forma" } },
    h("label", null, "¿Cómo te pagó?"),
    h(
      "div",
      { clase: "chips-forma", role: "radiogroup", "aria-label": "Forma de pago" },
      (Object.entries(FORMAS_PAGO) as [FormaPago, string][]).map(([v, t]) => {
        const b = h(
          "button",
          { type: "button", clase: "chip-forma", role: "radio", al: { click: () => { formaPago = v; refrescar(); } } },
          t,
        );
        botonesForma.set(v, b);
        return b;
      }),
    ),
    h("p", { clase: "campo-error", role: "alert" }),
  );

  // ---------------------------------------------------------- detalles
  const ciudad = h("input", { maxlength: 60, list: "ciudades-venta" });
  const notas = h("textarea", { rows: 2, maxlength: 500 });
  const notaInterna = h("textarea", { rows: 2, maxlength: 1000 });

  // ---------------------------------------------------------- descuento
  let descuento = controlDescuento({ lista: () => Number(lista.value) || 0, inicial: 0, primeraCompra: false, alCambiar: () => refrescar() });
  function armarDescuento() {
    const c = clienteActual();
    // "mostrador" no es una persona: no tiene primera compra
    const primera = cliente.tipo === "nuevo" || (cliente.tipo === "existente" && c !== null && !yaCompro(c));
    const precio = Number(lista.value) || 0;
    descuento = controlDescuento({
      lista: () => Number(lista.value) || 0,
      // en un pedido se aplica sola (como en la página); en mostrador solo se sugiere
      inicial: modo === "pedido" && primera && precio > 0 ? descuentoBienvenida(precio) : 0,
      primeraCompra: primera,
      alCambiar: () => refrescar(),
    });
    vaciar(cajaDescuento, h("label", null, "Descuento"), descuento.elemento, h("p", { clase: "campo-error", role: "alert" }));
  }
  lista.addEventListener("input", () => { armarDescuento(); refrescar(); });
  anticipo.addEventListener("input", refrescar);

  // ---------------------------------------------------------- resumen
  const boton = h("button", { clase: "boton boton-primario", type: "submit" });
  const resumenCobro = h("p", { clase: "resumen-cobro", "aria-live": "polite" });
  const totalBarra = h("span", { clase: "venta-barra-total" });

  const datos = (): NuevoPedido => ({
    clienteId: cliente.tipo === "nuevo" ? null : cliente.id,
    presentacionId: presentacion?.presentacionId ?? null,
    precioLista: lista.value === "" ? Number.NaN : Number(lista.value),
    descuento: descuento.valor(),
    pagoInicial,
    anticipo: anticipo.value === "" ? Number.NaN : Number(anticipo.value),
    formaPago,
    ciudadEntrega: ciudad.value,
    notas: notas.value,
    notaInterna: notaInterna.value,
    ...(decantMl ? { decantMl } : {}),
  });

  function refrescar() {
    const d = datos();
    const final = precioFinalDe(d);
    const hay = Number.isFinite(final) && final > 0;
    precioFinal.textContent = hay ? fmtPesos(final) : "—";
    totalBarra.textContent = hay ? fmtPesos(final) : "";

    const costo = costoActual();
    const g = presentacion && hay ? gananciaEstimada(final, costo) : null;
    ganancia.className = `venta-ganancia${g !== null && g < 0 ? " perdida" : ""}`;
    ganancia.textContent =
      !presentacion ? "" :
      g === null ? "Este perfume no tiene costo registrado: no se puede calcular la ganancia." :
      `Costo ${decantMl ? "aproximado " : ""}${fmtPesos(costo)} · Ganancia ${fmtPesos(g)} (${fmtPorcentaje(g / final)})`;

    const fiado = pagoInicial === "fiado";
    filaAnticipo.hidden = pagoInicial !== "anticipo" && !fiado;
    etiquetaAnticipo.textContent = fiado ? "¿Dejó algo a cuenta? (opcional)" : "¿Cuánto dejó?";
    filaForma.hidden = pagoInicial === "nada" || (fiado && !(Number(anticipo.value) > 0));
    for (const [v, b] of botonesForma) {
      b.classList.toggle("elegida", v === formaPago);
      b.setAttribute("aria-checked", v === formaPago ? "true" : "false");
    }
    ayudaAnticipo.textContent = fiado ? "Si no dejó nada, déjalo vacío." : hay ? `Sugerido: ${fmtPesos(anticipoSugerido(final))}` : "";
    const sinDatos = cliente.tipo === "mostrador";
    for (const [v, r] of radios) r.disabled = (sinDatos && !PAGOS_SIN_DATOS.includes(v)) || (decantMl !== null && (v === "venta-directa" || v === "fiado"));

    const cobro = hay ? pagoInicialDe(d) : 0;
    resumenCobro.textContent =
      !hay ? "" :
      pagoInicial === "nada" ? `Total ${fmtPesos(final)}. No se registra ningún pago.` :
      pagoInicial === "anticipo" ? (cobro > 0 ? `Se registra un pago de ${fmtPesos(cobro)}; quedan ${fmtPesos(Math.max(0, final - cobro))} por cobrar.` : "") :
      fiado ? `Fiado: te queda debiendo ${fmtPesos(Math.max(0, final - cobro))}${cobro > 0 ? ` (dejó ${fmtPesos(cobro)})` : ""}.${cliente.tipo === "nuevo" && !telNuevo.value.trim() ? " Anota su WhatsApp para poder recordarle." : ""}` :
      `Se registra un pago de ${fmtPesos(final)}; no queda nada por cobrar.`;
    boton.textContent = pagoInicial === "venta-directa" || fiado ? "Registrar venta" : "Registrar pedido";
  }

  // ---------------------------------------------------------- guardar
  const form: HTMLFormElement = h(
    "form",
    {
      clase: "vista formulario vista-venta",
      novalidate: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          const conBoleto = rifaVigente() !== null;
          const porRifa = problemasPorRifa(rifaVigente(), cliente);
          if (porRifa.length) {
            marcarErrores(form, porRifa);
            return;
          }
          try {
            const r = await conBotonOcupado(boton, "Guardando…", async () => {
              const r = await servicios.ventas.registrarVenta(datos(), cliente, (id) => {
                // ya existe: si la venta falla y reintentas, no se duplica
                cliente = cliente.tipo === "mostrador" ? { tipo: "mostrador", id } : { tipo: "existente", id };
              });
              await recargarClientes();
              // se entregó: la base descontó una pieza, se refresca el catálogo
              if (pagoInicial === "venta-directa" || pagoInicial === "fiado") await recargar().catch(() => {});
              return r;
            });
            avisar(
              pagoInicial === "fiado" ? `Venta #${r.pedidoId} registrada como fiado.` :
              pagoInicial === "venta-directa" ? `Venta #${r.pedidoId} registrada.` : `Pedido #${r.pedidoId} registrado.`,
              "exito",
            );
            if (conBoleto) await darBoletoDeVenta(r.pedidoId);
            navegar(`#/pedidos/${r.pedidoId}`);
          } catch (err) {
            if (cliente.tipo !== "nuevo") await recargarClientes().catch(() => {});
            // si el cliente nuevo ya se creó, se muestra elegido
            if (cliente.tipo === "existente" && cliente.id && !buscaCliente.elegido()) {
              const id = cliente.id;
              const o = opcionesDeCliente(estado.clientes).find((x) => x.dato.id === id);
              if (o) usarExistente(o);
            }
            if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
            else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    h(
      "header",
      { clase: "vista-cabecera" },
      h(
        "div",
        null,
        enlaceVolver("#/pedidos"),
        h("h1", null, modo === "venta" ? "Registrar venta" : "Registrar pedido"),
      ),
      h(
        "div",
        { clase: "vista-acciones" },
        modo === "venta"
          ? h("a", { clase: "enlace", href: "#/pedidos/nuevo" }, "¿Es un pedido para conseguir?")
          : h("a", { clase: "enlace", href: "#/venta" }, "¿Es una venta en el momento?"),
        h("a", { clase: "enlace", href: "#/decants" }, "¿Es un decant?"),
      ),
    ),
    h(
      "section",
      { clase: "panel panel-angosto venta-paso" },
      h("h2", { clase: "venta-paso-titulo" }, h("span", { clase: "venta-num" }, "1"), "¿Qué se llevó?"),
      h("div", { clase: "campo", dataset: { campo: "presentacion" } }, buscaPerfume.elemento, h("p", { clase: "campo-error", role: "alert" })),
      detallePrecio,
    ),
    h(
      "section",
      { clase: "panel panel-angosto venta-paso" },
      h("h2", { clase: "venta-paso-titulo" }, h("span", { clase: "venta-num" }, "2"), "¿Quién lo compró?"),
      cajaRifa,
      campoCliente,
      cajaNuevo,
      cajaMostrador,
    ),
    h(
      "section",
      { clase: "panel panel-angosto venta-paso" },
      h("h2", { clase: "venta-paso-titulo" }, h("span", { clase: "venta-num" }, "3"), "¿Cómo va el pago?"),
      h("fieldset", { clase: "opciones-pago", dataset: { campo: "pago" } }, h("legend", { clase: "sr-only" }, "Pago"), ...tarjetasPago, h("p", { clase: "campo-error", role: "alert" })),
      filaForma,
      filaAnticipo,
      resumenCobro,
      h(
        "details",
        { clase: "venta-mas" },
        h("summary", null, "Más detalles (ciudad, notas)"),
        campo("Ciudad de entrega", ciudad),
        h("datalist", { id: "ciudades-venta" }, ["Guadalajara", "Zamora", "Morelia"].map((x) => h("option", { value: x }))),
        campo("Notas del cliente", notas, { ayuda: "Si tiene cuenta, las ve en la página." }),
        campo("Nota interna", notaInterna, { ayuda: "Privada, solo tú la ves." }),
      ),
    ),
    h("div", { clase: "barra-guardar" }, botonCancelar("#/pedidos"), totalBarra, boton),
  );

  // cliente que viene de su ficha (#/venta?cliente=12)
  const inicial = clienteInicial ? opcionesDeCliente(estado.clientes).find((o) => o.dato.id === clienteInicial) ?? null : null;
  if (inicial) usarExistente(inicial);
  else alCambiarCliente();
  if (estado.perfumes.length === 0) void recargar();
  // en computadora el cursor ya queda en el buscador; en el teléfono no,
  // para que el teclado no tape la pantalla al entrar
  if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => buscaPerfume.enfocar(), 0);
  return form;
}
