/**
 * Decants: el punto de venta de los domingos (pensado para el iPad).
 *
 *   1. ¿Qué perfume?  → buscador; muestra si hay frasco abierto y cuánto le queda
 *   2. ¿De cuántos ml? → 5 / 10 ml (o los tamaños que tengas activos)
 *   3. Precio          → el sugerido (precio del frasco ÷ ml × ml + % extra) o el que guardaste
 *   4. ¿Quién y cómo pagó? → mostrador por omisión; efectivo o transferencia, o fiado
 *
 * Si se lleva varios, "＋ Agregar otro perfume" deja ese decant en la
 * lista "En esta venta" y se elige el siguiente. El cliente y el cobro
 * se capturan una sola vez para todos, y se guardan juntos (o ninguno).
 *
 * Antes de guardar pide confirmar. Al registrar: se descuentan los ml
 * del frasco y sale la etiqueta (nombre, ml y fecha) para imprimir o
 * guardar como imagen.
 *
 * Todo va en pestañas para no tener todo abierto a la vez:
 *   Vender · Ventas (resumen del día, consultar y borrar) · Frascos · Ajustes
 */
import type { ClienteAdmin, FormaPago, FrascoDecant, LineaDecant, NuevaVentaDecant, NuevaVentaDecants, PedidoAdmin } from "../../../compartido/tipos";
import { opcionesDeCliente, opcionesDePerfume, puedeCrearCliente, clienteMostrador, type OpcionDeBusqueda, type PresentacionElegible } from "../../negocio/busqueda";
import {
  FORMAS_DECANT,
  RECARGO_POR_OMISION,
  cobroDecants,
  costoDecant,
  decantsQueSalen,
  diaMexico,
  fmtMl,
  frascoAbierto,
  mlEnVenta,
  nivelFrasco,
  capacidadFrasco,
  precioDecant,
  precioFinalDecant,
  resumenDecants,
  tamanoDe,
  tamanosActivos,
  totalDecants,
  validarLineaDecant,
  validarVentaDecants,
} from "../../negocio/decants";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { armarEtiqueta, nombreEnEtiqueta, tamanoEtiqueta } from "../../negocio/etiquetas";
import { FORMAS_PAGO, type ClienteDeVenta } from "../../negocio/ventas";
import { crearBuscador } from "../buscador";
import { ajustesImpresora, imprimirEtiqueta, imprimirLote, preferencias, tarjetaEtiqueta } from "../etiqueta";
import { estado, recargar, recargarDecants, recargarVentas, servicios } from "../estado";
import { avisar, cargando, confirmar, conBotonOcupado, fmtPesos, fmtPorcentaje, h, marcarErrores, vaciar } from "../ui";
import { miniatura } from "./catalogo";
import { seccionEtiquetasLote } from "./etiquetas-lote";
import { formularioAltaColeccion } from "../alta-coleccion";
import { avisoRifa, cargarRifaAbierta, darBoletoDeVenta } from "../rifa-en-venta";
import { problemasPorRifa } from "../../negocio/rifas";
import type { Rifa } from "../../../compartido/tipos";

const leer = (v: string) => (v.trim() === "" ? Number.NaN : Number(v.replace(",", ".")));

type Pestana = "vender" | "ventas" | "frascos" | "etiquetas" | "ajustes";
const PESTANAS: { clave: Pestana; nombre: string }[] = [
  { clave: "vender", nombre: "Vender" },
  { clave: "ventas", nombre: "Ventas" },
  { clave: "frascos", nombre: "Frascos" },
  { clave: "etiquetas", nombre: "Etiquetas" },
  { clave: "ajustes", nombre: "Ajustes" },
];
// se recuerda mientras el panel esté abierto
let pestana: Pestana = "vender";
const horaMx = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", hour: "numeric", minute: "2-digit" });

export function vistaDecants(alSesionVencida: () => void): HTMLElement {
  const raiz = h("div", { clase: "vista vista-decants" });
  vaciar(raiz, cargando("Cargando decants…"));

  const fallo = (e: unknown) => {
    avisar(mensajeDe(e), "error");
    if (esDeSesion(e)) alSesionVencida();
  };

  Promise.all([recargarDecants(), estado.perfumes.length ? Promise.resolve() : recargar()])
    .then(() => pintar())
    .catch((e) => {
      vaciar(raiz, h("div", { clase: "vacio" }, h("p", null, mensajeDe(e))));
      if (esDeSesion(e)) alSesionVencida();
    });

  /** perfume elegido; se conserva para "otro del mismo perfume" */
  let ultimo: PresentacionElegible | null = null;

  /** la venta en curso se conserva al cambiar de pestaña */
  let zonaVenta: HTMLElement | null = null;
  const pestanas = h("div", { clase: "pestanas pestanas-decants", role: "tablist", "aria-label": "Secciones de decants" });
  const cuerpo = h("div", { clase: "decant-cuerpo" });

  function pintarPestanas() {
    vaciar(
      pestanas,
      ...PESTANAS.map((p) => {
        const extra = p.clave === "frascos" && estado.decants.frascos.length ? ` (${estado.decants.frascos.length})` : "";
        return h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana${pestana === p.clave ? " activa" : ""}`,
            "aria-selected": String(pestana === p.clave),
            al: { click: () => { pestana = p.clave; mostrar(); } },
          },
          p.nombre + extra,
        );
      }),
    );
  }

  function mostrar() {
    pintarPestanas();
    switch (pestana) {
      case "vender":
        zonaVenta ??= h("div", null, formularioVenta());
        vaciar(cuerpo, zonaVenta);
        break;
      case "ventas":
        vaciar(cuerpo, seccionResumen());
        break;
      case "frascos":
        vaciar(cuerpo, seccionFrascos());
        break;
      case "etiquetas":
        vaciar(cuerpo, seccionEtiquetasLote());
        break;
      case "ajustes":
        vaciar(cuerpo, seccionTamanos(), h("section", { clase: "panel panel-angosto" }, h("h2", null, "Impresora de etiquetas"), ajustesImpresora()));
        break;
    }
  }

  /** abriste, cerraste o regresaron ml a un frasco: la venta se arma con los datos nuevos */
  function frascosCambiaron() {
    zonaVenta = null;
    pintarPestanas();
  }

  function pintar() {
    zonaVenta = null; // cambiaron tamaños o precios: la venta se arma de nuevo
    vaciar(
      raiz,
      h(
        "header",
        { clase: "vista-cabecera" },
        h("div", null, h("h1", null, "Decants"), h("p", { clase: "vista-sub" }, "Vende por ml, descuenta del frasco e imprime la etiqueta.")),
      ),
      pestanas,
      cuerpo,
    );
    mostrar();
  }

  const refrescarTodo = async () => {
    await Promise.all([recargarDecants(), recargarVentas(), recargar()]);
  };

  // ================================================================ venta
  function formularioVenta(): HTMLElement {
    let presentacion: PresentacionElegible | null = null;
    let ml = tamanosActivos(estado.decants)[0]?.ml ?? 5;
    let cliente: ClienteDeVenta = { tipo: "mostrador", id: clienteMostrador(estado.clientes)?.id ?? null };
    let pago: NuevaVentaDecant["pago"] = "pagado";
    let forma: FormaPago | null = "efectivo";
    let precioTocado = false;
    /** los decants que ya van en esta venta (el que estás eligiendo aún no) */
    const enVenta: { linea: LineaDecant; p: PresentacionElegible }[] = [];

    const frasco = (): FrascoDecant | null => frascoAbierto(estado.decants, presentacion?.presentacionId ?? null);
    const frascoDe = (id: number) => frascoAbierto(estado.decants, id);
    const lineasEnVenta = () => enVenta.map((x) => x.linea);
    /** ml de este perfume que ya van en la venta */
    const apartados = () => mlEnVenta(lineasEnVenta(), presentacion?.presentacionId ?? null);

    // ---------------------------------------------------- 1. perfume
    const opciones = (): OpcionDeBusqueda<PresentacionElegible>[] => {
      const todas = opcionesDePerfume(estado.perfumes).map((o) => {
        const f = frascoAbierto(estado.decants, o.dato.presentacionId);
        return f ? { ...o, detalle: `${f.sinMedir ? `Frasco de tu colección: llevas ${fmtMl(f.mlVendido)} vendidos` : `Frasco abierto: quedan ${fmtMl(f.mlRestante)}`} · ${o.detalle}` } : o;
      });
      // primero los que tienen frasco abierto
      return todas.sort((a, b) => Number(!!frascoAbierto(estado.decants, b.dato.presentacionId)) - Number(!!frascoAbierto(estado.decants, a.dato.presentacionId)));
    };
    const buscaPerfume = crearBuscador<PresentacionElegible>({
      placeholder: "Perfume: khamrah, asad, 9pm…",
      fuente: opciones,
      foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
      sinResultados: "No está en el catálogo.",
      extra: (texto) =>
        texto.trim().length >= 2
          ? { titulo: `Agregar «${texto.trim()}» de mi colección`, detalle: "¿Lo tienes pero no está en el catálogo? Agrégalo aquí (no sale en la página)", al: () => abrirAltaColeccion(texto) }
          : null,
      alElegir: (o) => {
        if (o) cerrarAltaColeccion();
        presentacion = o?.dato ?? null;
        precioTocado = false;
        pintarFrasco();
        ponerPrecio();
        refrescar();
      },
    });

    // perfume de tu colección que no está en el catálogo
    const cajaAlta = h("div", { hidden: true });
    function cerrarAltaColeccion() {
      cajaAlta.hidden = true;
      vaciar(cajaAlta);
    }
    function abrirAltaColeccion(texto: string) {
      vaciar(
        cajaAlta,
        formularioAltaColeccion(texto, {
          alGuardar: (p) => {
            cerrarAltaColeccion();
            const o = opciones().find((x) => x.dato.presentacionId === p.presentacionId);
            if (o) buscaPerfume.elegir(o);
          },
          alCancelar: cerrarAltaColeccion,
          alSesionVencida,
        }),
      );
      cajaAlta.hidden = false;
      setTimeout(() => cajaAlta.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
    }

    const cajaFrasco = h("div", { clase: "decant-frasco", dataset: { campo: "frasco" } });
    function pintarFrasco() {
      cajaFrasco.hidden = !presentacion;
      if (!presentacion) return vaciar(cajaFrasco);
      const f = frasco();
      if (f?.sinMedir) {
        vaciar(
          cajaFrasco,
          h(
            "p",
            { clase: "decant-frasco-texto decant-sin-medir" },
            h("strong", null, "Frasco de tu colección, sin medir. "),
            `Llevas ${fmtMl(f.mlVendido)} vendidos. Cuando se acabe, márcalo en Frascos abiertos → Se acabó.`,
          ),
          h("p", { clase: "campo-error", role: "alert" }),
        );
      } else if (f) {
        vaciar(
          cajaFrasco,
          barraFrasco(f, presentacion.ml),
          h(
            "p",
            { clase: "decant-frasco-texto" },
            `Quedan ${fmtMl(f.mlRestante)} de ${fmtMl(capacidadFrasco(f, presentacion.ml))}${f.mlVendido ? ` (vendidos ${fmtMl(f.mlVendido)})` : ""}`,
            apartados() > 0 ? ` · ya llevas ${fmtMl(apartados())} en esta venta` : "",
            ...tamanosActivos(estado.decants).map((t) => ` · salen ${decantsQueSalen({ mlRestante: Math.max(0, f.mlRestante - apartados()) }, t.ml)} de ${t.ml} ml`),
          ),
          h("p", { clase: "campo-error", role: "alert" }),
        );
      } else {
        vaciar(cajaFrasco, abrirFrascoForm(presentacion, async () => {
          await recargarDecants();
          await recargar().catch(() => {});
          pintarFrasco();
          refrescar();
        }), h("p", { clase: "campo-error", role: "alert" }));
      }
    }

    // ---------------------------------------------------- 2. tamaño
    const otroMl = h("input", { type: "number", min: 1, max: 100, step: 1, inputmode: "numeric", placeholder: "ml", clase: "decant-otro-ml" });
    const chipsMl = h("div", { clase: "chips-forma", role: "radiogroup", "aria-label": "Tamaño" });
    function pintarChipsMl() {
      const activos = tamanosActivos(estado.decants);
      vaciar(
        chipsMl,
        ...activos.map((t) =>
          h("button", { type: "button", clase: `chip-forma chip-grande${ml === t.ml ? " elegida" : ""}`, role: "radio", "aria-checked": ml === t.ml ? "true" : "false", al: { click: () => { ml = t.ml; otroMl.value = ""; precioTocado = false; pintarChipsMl(); ponerPrecio(); refrescar(); } } }, `${t.ml} ml`),
        ),
        otroMl,
      );
      if (!activos.some((t) => t.ml === ml)) otroMl.value = String(ml);
    }
    otroMl.addEventListener("input", () => {
      const v = Number(otroMl.value);
      if (Number.isInteger(v) && v > 0) {
        ml = v;
        precioTocado = false;
        pintarChipsMl();
        otroMl.focus();
        ponerPrecio();
        refrescar();
      }
    });

    // ---------------------------------------------------- 3. precio
    const precio = h("input", { type: "number", min: 0, step: 5, inputmode: "numeric" });
    const descuento = h("input", { type: "number", min: 0, step: 5, inputmode: "numeric", value: "", placeholder: "0" });
    const recordar = h("input", { type: "checkbox" });
    const ayudaPrecio = h("p", { clase: "campo-ayuda" });
    const ganancia = h("p", { clase: "venta-ganancia", "aria-live": "polite" });
    const filaRecordar = h("label", { clase: "casilla" }, recordar, " Guardar este precio para este perfume");

    function ponerPrecio() {
      if (!presentacion) return;
      const p = precioDecant(estado.decants, { perfumeId: presentacion.perfumeId, precio: presentacion.precio, ml: presentacion.ml }, ml);
      if (!precioTocado) precio.value = p.precio > 0 ? String(p.precio) : "";
      const t = tamanoDe(estado.decants, ml);
      ayudaPrecio.textContent = p.fijo
        ? `Precio guardado para este perfume. Sugerido: ${fmtPesos(p.sugerido)}.`
        : `Sugerido: ${fmtPesos(presentacion.precio)} ÷ ${presentacion.ml} ml × ${ml} ml + ${t?.recargo ?? RECARGO_POR_OMISION} %, redondeado.`;
    }
    precio.addEventListener("input", () => {
      precioTocado = true;
      if (presentacion) {
        const p = precioDecant(estado.decants, { perfumeId: presentacion.perfumeId, precio: presentacion.precio, ml: presentacion.ml }, ml);
        recordar.checked = Number(precio.value) !== p.precio && Number(precio.value) > 0;
      }
      refrescar();
    });
    descuento.addEventListener("input", refrescar);

    // ---------------------------------------------------- varios decants
    const lineaActual = (): Pick<NuevaVentaDecant, "presentacionId" | "ml" | "precioLista" | "descuento" | "recordarPrecio"> => ({
      presentacionId: presentacion?.presentacionId ?? null,
      ml,
      precioLista: leer(precio.value),
      descuento: descuento.value === "" ? 0 : leer(descuento.value),
      recordarPrecio: recordar.checked,
    });
    const botonAgregar = h("button", { type: "button", clase: "boton boton-fantasma decant-agregar" }, "＋ Agregar otro perfume");
    const cajaVenta = h("section", { clase: "decant-en-venta", "aria-live": "polite" });
    function pintarEnVenta() {
      cajaVenta.hidden = enVenta.length === 0;
      if (!enVenta.length) return vaciar(cajaVenta);
      vaciar(
        cajaVenta,
        h("p", { clase: "venta-etiqueta" }, `En esta venta · ${enVenta.length} ${enVenta.length === 1 ? "decant" : "decants"}`),
        h(
          "ul",
          { clase: "decant-lista" },
          enVenta.map((x, i) =>
            h(
              "li",
              null,
              h("span", null, h("strong", null, `${x.p.marca} ${x.p.nombre}`), ` · ${fmtMl(x.linea.ml)}`),
              h(
                "span",
                { clase: "decant-en-venta-precio" },
                fmtPesos(precioFinalDecant(x.linea)),
                h("button", { type: "button", clase: "boton boton-fantasma boton-chico", "aria-label": `Quitar ${x.p.nombre}`, al: { click: () => { enVenta.splice(i, 1); pintarEnVenta(); pintarFrasco(); refrescar(); } } }, "Quitar"),
              ),
            ),
          ),
        ),
      );
    }
    botonAgregar.addEventListener("click", () => {
      marcarErrores(form, []);
      const l = lineaActual();
      const problemas = validarLineaDecant(l, frasco(), apartados());
      if (problemas.length) {
        marcarErrores(form, problemas);
        return;
      }
      enVenta.push({ linea: { ...l, presentacionId: l.presentacionId! }, p: presentacion! });
      ultimo = presentacion;
      precio.value = "";
      descuento.value = "";
      recordar.checked = false;
      buscaPerfume.elegir(null); // limpia el perfume (y repinta)
      pintarEnVenta();
      setTimeout(() => buscaPerfume.enfocar(), 0);
    });

    // ---------------------------------------------------- 4. cliente
    const nombreNuevo = h("input", { maxlength: 80, autocomplete: "off", autocapitalize: "words" });
    const telNuevo = h("input", { type: "tel", inputmode: "tel", maxlength: 16, placeholder: "Opcional, 10 dígitos", autocomplete: "off" });
    const buscaCliente = crearBuscador<ClienteAdmin>({
      placeholder: "Nombre o teléfono…",
      fuente: () => opcionesDeCliente(estado.clientes),
      sinResultados: "Nadie con ese nombre todavía.",
      extra: (texto) =>
        puedeCrearCliente(texto, estado.clientes)
          ? { titulo: `Nuevo cliente: «${texto.trim()}»`, detalle: "Se da de alta al registrar", al: () => { cliente = { tipo: "nuevo", nombre: texto.trim(), telefono: "" }; nombreNuevo.value = texto.trim(); telNuevo.value = ""; pintarCliente(); } }
          : null,
      alElegir: (o) => {
        if (o) cliente = { tipo: "existente", id: o.dato.id };
        else if (cliente.tipo === "existente") cliente = { tipo: "existente", id: null };
        pintarCliente();
      },
    });
    const cajaMostrador = h(
      "div",
      { clase: "venta-mostrador" },
      h("span", null, h("strong", null, "Sin datos del cliente"), h("span", { clase: "ac-detalle" }, "Venta de mostrador: queda pagada.")),
      h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { cliente = { tipo: "existente", id: null }; pintarCliente(); setTimeout(() => buscaCliente.enfocar(), 0); } } }, "Poner nombre"),
    );
    const botonSinDatos = h("button", { type: "button", clase: "boton boton-fantasma boton-chico venta-sin-datos", al: { click: () => { cliente = { tipo: "mostrador", id: clienteMostrador(estado.clientes)?.id ?? null }; buscaCliente.elegir(null); pintarCliente(); } } }, "Sin datos");
    // rifa automática de decants: si hay una abierta, se piden los datos del cliente
    let rifaAbierta: Rifa | null = null;
    const cajaRifa = h("div");
    void cargarRifaAbierta("decant").then((a) => {
      rifaAbierta = a?.rifa ?? null;
      if (!a) return;
      vaciar(cajaRifa, avisoRifa(a));
      if (cliente.tipo === "mostrador") cliente = { tipo: "existente", id: null };
      pintarCliente();
    });
    const cajaBusca = h(
      "div",
      { clase: "campo", dataset: { campo: "cliente" } },
      h(
        "div",
        { clase: "venta-busca-cliente" },
        buscaCliente.elemento,
        botonSinDatos,
      ),
      h("p", { clase: "campo-error", role: "alert" }),
    );
    const cajaNuevo = h(
      "div",
      { clase: "venta-cliente-nuevo" },
      h("p", { clase: "venta-etiqueta" }, "Cliente nuevo"),
      h(
        "div",
        { clase: "campos-2" },
        h("div", { clase: "campo", dataset: { campo: "cliente-nombre" } }, h("label", null, "Nombre"), nombreNuevo, h("p", { clase: "campo-error", role: "alert" })),
        h("div", { clase: "campo", dataset: { campo: "cliente-telefono" } }, h("label", null, "WhatsApp"), telNuevo, h("p", { clase: "campo-error", role: "alert" })),
      ),
      h("button", { type: "button", clase: "enlace", al: { click: () => { cliente = { tipo: "existente", id: null }; pintarCliente(); } } }, "Mejor buscar uno que ya existe"),
    );
    nombreNuevo.addEventListener("input", () => { if (cliente.tipo === "nuevo") cliente.nombre = nombreNuevo.value; });
    telNuevo.addEventListener("input", () => { if (cliente.tipo === "nuevo") cliente.telefono = telNuevo.value; });
    function pintarCliente() {
      botonSinDatos.hidden = rifaAbierta !== null;
      cajaMostrador.hidden = cliente.tipo !== "mostrador";
      cajaBusca.hidden = cliente.tipo !== "existente";
      cajaNuevo.hidden = cliente.tipo !== "nuevo";
      if (cliente.tipo === "mostrador" && pago === "fiado") pago = "pagado";
      refrescar();
    }

    // ---------------------------------------------------- 5. pago
    const chipsPago = h("div", { clase: "chips-forma", role: "radiogroup", "aria-label": "Pago", dataset: { campo: "pago" } });
    const chipsForma = h("div", { clase: "chips-forma", role: "radiogroup", "aria-label": "Forma de pago" });
    const abono = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric", placeholder: "0" });
    const filaAbono = h("div", { clase: "campo", dataset: { campo: "abono" } }, h("label", null, "¿Dejó algo a cuenta? (opcional)"), abono, h("p", { clase: "campo-error", role: "alert" }));
    const filaForma = h("div", { clase: "campo", dataset: { campo: "forma" } }, h("label", null, "¿Cómo pagó?"), chipsForma, h("p", { clase: "campo-error", role: "alert" }));
    abono.addEventListener("input", refrescar);
    const errorPago = h("p", { clase: "campo-error", role: "alert" });

    // ---------------------------------------------------- resumen y guardar
    const notaInterna = h("textarea", { rows: 2, maxlength: 1000 });
    const boton = h("button", { clase: "boton boton-primario boton-grande", type: "submit" }, "Registrar decant");
    const resumen = h("p", { clase: "resumen-cobro", "aria-live": "polite" });

    const datos = (): NuevaVentaDecant => ({
      clienteId: cliente.tipo === "nuevo" ? null : cliente.id,
      presentacionId: presentacion?.presentacionId ?? null,
      ml,
      precioLista: leer(precio.value),
      descuento: descuento.value === "" ? 0 : leer(descuento.value),
      pago,
      abono: abono.value === "" ? 0 : leer(abono.value),
      formaPago: forma,
      notaInterna: notaInterna.value,
      recordarPrecio: recordar.checked,
    });

    /** Todos los decants de la venta: los de la lista y el que estás eligiendo. */
    function todasLasLineas(): LineaDecant[] {
      const l = lineaActual();
      return presentacion ? [...lineasEnVenta(), { ...l, presentacionId: l.presentacionId! }] : lineasEnVenta();
    }
    const datosVarios = (): NuevaVentaDecants => {
      const d = datos();
      return { clienteId: d.clienteId, lineas: todasLasLineas(), pago: d.pago, abono: d.abono, formaPago: d.formaPago, notaInterna: d.notaInterna };
    };

    function refrescar() {
      const d = datos();
      const final = precioFinalDecant(d);
      const hay = Number.isFinite(final) && final > 0;
      const varios = datosVarios();
      const total = totalDecants(varios.lineas);
      const hayTotal = Number.isFinite(total) && total > 0;
      const n = varios.lineas.length;
      const f = frasco();
      const costo = f ? costoDecant(f, ml, tamanoDe(estado.decants, ml)?.costoEnvase ?? 0) : null;
      ganancia.className = `venta-ganancia${costo !== null && hay && final - costo < 0 ? " perdida" : ""}`;
      ganancia.textContent = !hay || costo === null ? "" : `Costo ${fmtPesos(costo)} · Ganancia ${fmtPesos(final - costo)} (${fmtPorcentaje((final - costo) / final)})`;

      vaciar(
        chipsPago,
        ...(
          [
            ["pagado", "Pagó"],
            ["fiado", "Me debe (fiado)"],
          ] as const
        ).map(([v, t]) =>
          h("button", { type: "button", clase: `chip-forma chip-grande${pago === v ? " elegida" : ""}`, role: "radio", "aria-checked": pago === v ? "true" : "false", disabled: v === "fiado" && cliente.tipo === "mostrador", al: { click: () => { pago = v; refrescar(); } } }, t),
        ),
      );
      vaciar(
        chipsForma,
        ...FORMAS_DECANT.map((v) =>
          h("button", { type: "button", clase: `chip-forma chip-grande${forma === v ? " elegida" : ""}`, role: "radio", "aria-checked": forma === v ? "true" : "false", al: { click: () => { forma = v; refrescar(); } } }, FORMAS_PAGO[v]),
        ),
      );
      filaAbono.hidden = pago !== "fiado";
      filaForma.hidden = pago === "fiado" && !(Number(abono.value) > 0);
      filaRecordar.hidden = !presentacion;
      botonAgregar.hidden = !presentacion;

      const cobro = hayTotal ? cobroDecants(varios) : 0;
      const deTodos = n > 1 ? ` por los ${n} decants` : "";
      resumen.textContent = !hayTotal ? "" : pago === "fiado" ? `Fiado: te queda debiendo ${fmtPesos(Math.max(0, total - cobro))}${deTodos}${cobro > 0 ? ` (dejó ${fmtPesos(cobro)})` : ""}.` : `Cobras ${fmtPesos(total)}${deTodos} en ${forma ? FORMAS_PAGO[forma].toLowerCase() : "—"}.`;
      boton.textContent = !hayTotal ? "Registrar decant" : n > 1 ? `Registrar ${n} decants · ${fmtPesos(total)}` : `Registrar decant · ${fmtPesos(total)}`;
    }

    const form: HTMLFormElement = h(
      "form",
      {
        clase: "panel panel-angosto decant-venta",
        novalidate: true,
        al: {
          submit: async (e) => {
            e.preventDefault();
            marcarErrores(form, []);
            const d = datos();
            const v = datosVarios();
            const vendidos = [...enVenta.map((x) => ({ ...x })), ...(presentacion ? [{ linea: v.lineas[v.lineas.length - 1]!, p: presentacion }] : [])];
            const uno = vendidos.length === 1 && enVenta.length === 0;
            // primero se revisa, luego se confirma: nada se guarda sin tu "sí".
            // Los errores del decant que estás eligiendo van primero (marcan sus campos).
            const problemas = [
              ...(presentacion ? validarLineaDecant(lineaActual(), frasco(), apartados()) : []),
              ...validarVentaDecants(v, frascoDe, cliente),
              ...problemasPorRifa(rifaAbierta, cliente),
            ].filter((x, k, todos) => todos.findIndex((y) => y.campo === x.campo) === k);
            if (problemas.length) {
              marcarErrores(form, problemas);
              return;
            }
            const total = totalDecants(v.lineas);
            const comoPaga = d.pago === "fiado" ? "fiado" : d.formaPago ? FORMAS_PAGO[d.formaPago].toLowerCase() : "";
            const ok = await confirmar({
              titulo: uno ? "¿Registrar esta venta?" : `¿Registrar estos ${vendidos.length} decants?`,
              texto: uno
                ? `${vendidos[0]!.p.marca} ${vendidos[0]!.p.nombre} · ${fmtMl(d.ml)} · ${fmtPesos(total)} · ${comoPaga}. Se descuenta del frasco.`
                : `${vendidos.map((x) => `${x.p.nombre} ${fmtMl(x.linea.ml)}`).join(", ")}. Total ${fmtPesos(total)} · ${comoPaga}. Se descuentan de sus frascos.`,
              aceptar: "Sí, registrar",
            });
            if (!ok) return;
            const alCrear = (id: number) => {
              cliente = cliente.tipo === "mostrador" ? { tipo: "mostrador", id } : { tipo: "existente", id };
            };
            try {
              // uno solo va por el camino de siempre (funciona aunque falte la migración 027)
              const ids = await conBotonOcupado(boton, "Guardando…", async () =>
                uno
                  ? [(await servicios.decants.vender(d, frasco(), cliente, alCrear)).pedidoId]
                  : (await servicios.decants.venderVarios(v, frascoDe, cliente, alCrear)).pedidoIds,
              );
              ultimo = vendidos[vendidos.length - 1]!.p;
              await refrescarTodo().catch(() => {});
              pintarExito(ids, vendidos, total);
              // un boleto por compra, aunque sean varios decants
              void darBoletoDeVenta(ids[0]!, contenedor.querySelector(".decant-exito h2"));
            } catch (err) {
              if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
              else {
                avisar(mensajeDe(err), "error");
                // la base puede decir qué falló (p. ej. "ml" si al frasco no le alcanza)
                await recargarDecants().catch(() => {});
                pintarFrasco();
              }
              if (esDeSesion(err)) alSesionVencida();
            }
          },
        },
      },
      h("h2", { clase: "venta-paso-titulo" }, h("span", { clase: "venta-num" }, "1"), "¿Qué perfume?"),
      h("div", { clase: "campo", dataset: { campo: "presentacion" } }, buscaPerfume.elemento, h("p", { clase: "campo-error", role: "alert" })),
      cajaAlta,
      cajaFrasco,
      h("h2", { clase: "venta-paso-titulo" }, h("span", { clase: "venta-num" }, "2"), "¿De cuántos ml?"),
      h("div", { clase: "campo", dataset: { campo: "ml" } }, chipsMl, h("p", { clase: "campo-error", role: "alert" })),
      h(
        "div",
        { clase: "campos-2" },
        h("div", { clase: "campo", dataset: { campo: "precio" } }, h("label", null, "Precio"), precio, ayudaPrecio, h("p", { clase: "campo-error", role: "alert" })),
        h("div", { clase: "campo", dataset: { campo: "descuento" } }, h("label", null, "Descuento"), descuento, h("p", { clase: "campo-error", role: "alert" })),
      ),
      filaRecordar,
      ganancia,
      botonAgregar,
      cajaVenta,
      h("h2", { clase: "venta-paso-titulo" }, h("span", { clase: "venta-num" }, "3"), "¿Quién y cómo pagó?"),
      cajaRifa,
      cajaMostrador,
      cajaBusca,
      cajaNuevo,
      chipsPago,
      errorPago,
      filaForma,
      filaAbono,
      h("details", { clase: "venta-mas" }, h("summary", null, "Nota interna"), notaInterna),
      resumen,
      boton,
    );

    const contenedor = h("div", { clase: "decant-venta-contenedor" }, form);

    function pintarExito(ids: number[], vendidos: { linea: LineaDecant; p: PresentacionElegible }[], total: number) {
      const textos = vendidos.map(({ linea, p }) =>
        armarEtiqueta(
          { nombre: nombreEnEtiqueta(p.perfumeId, p.nombre, preferencias().nombres), marca: p.marca, tipo: estado.perfumes.find((x) => x.id === p.perfumeId)?.tipo, ml: linea.ml, precio: precioFinalDecant(linea) },
          preferencias().campos,
        ),
      );
      const acciones = h(
        "div",
        { clase: "decant-exito-acciones" },
        h("button", { type: "button", clase: "boton boton-primario", al: { click: () => nuevaVenta(false) } }, "Nueva venta"),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => nuevaVenta(true) } }, "Otro de este perfume"),
        h("a", { clase: "enlace", href: `#/pedidos/${ids[0]}` }, ids.length > 1 ? "Ver la primera venta" : "Ver la venta"),
      );
      if (vendidos.length === 1) {
        const { linea, p } = vendidos[0]!;
        const f = frascoAbierto(estado.decants, p.presentacionId);
        vaciar(
          contenedor,
          h(
            "section",
            { clase: "panel panel-angosto decant-exito" },
            h("p", { clase: "venta-etiqueta" }, `Decant #${ids[0]} registrado`),
            h("h2", null, `${p.marca} ${p.nombre} · ${fmtMl(linea.ml)} · ${fmtPesos(total)}`),
            h(
              "p",
              { clase: "campo-ayuda" },
              !f ? "El frasco se terminó." : f.sinMedir ? `De este frasco llevas ${fmtMl(f.mlVendido)} vendidos.` : `Al frasco le quedan ${fmtMl(f.mlRestante)}.`,
            ),
            tarjetaEtiqueta(textos[0]!),
            acciones,
          ),
        );
      } else {
        const botonTodas = h("button", { type: "button", clase: "boton boton-primario" }, `Imprimir las ${textos.length} etiquetas`);
        botonTodas.addEventListener("click", () => void conBotonOcupado(botonTodas, "Imprimiendo…", () => imprimirTodas(textos)));
        vaciar(
          contenedor,
          h(
            "section",
            { clase: "panel panel-angosto decant-exito" },
            h("p", { clase: "venta-etiqueta" }, `${vendidos.length} decants registrados (#${ids.join(", #")})`),
            h("h2", null, `${vendidos.length} decants · ${fmtPesos(total)}`),
            h(
              "ul",
              { clase: "decant-lista" },
              vendidos.map(({ linea, p }) => h("li", null, h("span", null, h("strong", null, `${p.marca} ${p.nombre}`), ` · ${fmtMl(linea.ml)}`), h("span", null, fmtPesos(precioFinalDecant(linea))))),
            ),
            h("div", { clase: "decant-exito-acciones" }, botonTodas),
            h("details", { clase: "venta-mas" }, h("summary", null, "Ver las etiquetas una por una"), ...textos.map((t) => tarjetaEtiqueta(t))),
            acciones,
          ),
        );
      }
      contenedor.scrollIntoView({ block: "start", behavior: "smooth" });
      // imprime sola si así lo pediste y la impresora ya está conectada
      if (preferencias().alVender && servicios.etiquetas.conectada()) {
        (async () => { for (const t of textos) await imprimirEtiqueta(t); })().then(
          () => avisar(textos.length > 1 ? `${textos.length} etiquetas impresas.` : "Etiqueta impresa.", "exito"),
          (e) => avisar(`No se imprimió: ${mensajeDe(e)}`, "error"),
        );
      }
      pintarPestanas(); // el número de frascos abiertos puede cambiar
    }

    /** Todas las etiquetas de la venta: en la impresora de la tienda, una sola impresión. */
    async function imprimirTodas(textos: ReturnType<typeof armarEtiqueta>[]) {
      const t = tamanoEtiqueta(preferencias().tamano);
      try {
        if (t.tienda) return await imprimirLote(textos, t);
        if (!servicios.etiquetas.disponible()) {
          avisar('Para imprimir varias, elige "51 × 25 mm · impresora de la tienda" en Ajustes o conecta la impresora.', "error");
          return;
        }
        if (!servicios.etiquetas.conectada()) await servicios.etiquetas.conectar();
        for (const x of textos) await imprimirEtiqueta(x);
        avisar(`${textos.length} etiquetas enviadas.`, "exito");
      } catch (e) {
        avisar(`No se imprimió: ${mensajeDe(e)}`, "error");
      }
    }

    function nuevaVenta(mismo: boolean) {
      const nuevo = formularioVentaCon(mismo ? ultimo : null);
      contenedor.replaceWith(nuevo);
    }

    // estado inicial
    pintarEnVenta();
    pintarChipsMl();
    pintarFrasco();
    pintarCliente();
    if (ultimoInicial) {
      const o = opciones().find((x) => x.dato.presentacionId === ultimoInicial!.presentacionId);
      if (o) buscaPerfume.elegir(o);
    }
    refrescar();
    return contenedor;
  }

  let ultimoInicial: PresentacionElegible | null = null;
  function formularioVentaCon(p: PresentacionElegible | null): HTMLElement {
    ultimoInicial = p;
    const f = formularioVenta();
    ultimoInicial = null;
    return f;
  }

  // ================================================================ abrir frasco
  function abrirFrascoForm(p: PresentacionElegible, alAbrir: () => Promise<void>): HTMLElement {
    // un perfume oculto en la página casi siempre es de tu colección
    let deColeccion = !p.publicado;
    const sinMedir = h("input", { type: "checkbox", checked: true });
    const filaSinMedir = h("label", { clase: "casilla" }, sinMedir, " No sé cuántos ml le quedan: contar lo vendido hasta que se acabe");
    const ml = h("input", { type: "number", min: 1, step: 1, inputmode: "decimal", value: String(p.ml) });
    const costo = h("input", { type: "number", min: 0, step: 10, inputmode: "decimal", value: p.costo === null ? "" : String(p.costo) });
    const ayudaCosto = h("p", { clase: "campo-ayuda" });
    const nuevo = h("button", { type: "button", clase: "chip-forma" }, "Frasco nuevo");
    const coleccion = h("button", { type: "button", clase: "chip-forma" }, "De mi colección");
    const explica = h("p", { clase: "campo-ayuda" });
    const boton = h("button", { type: "button", clase: "boton boton-primario boton-chico" }, "Abrir frasco");
    const err = h("p", { clase: "campo-error", role: "alert" });

    const pintarModo = () => {
      nuevo.classList.toggle("elegida", !deColeccion);
      coleccion.classList.toggle("elegida", deColeccion);
      filaSinMedir.hidden = !deColeccion;
      const ciego = deColeccion && sinMedir.checked;
      campos.hidden = ciego;
      explica.textContent = ciego
        ? `No sale del inventario y no frena las ventas: suma los ml que vendes hasta que lo marques "Se acabó". Cada decant carga su costo por ml del catálogo${p.costo === null ? "" : ` (${fmtPesos(Math.round((p.costo / p.ml) * 100) / 100)} por ml)`}.`
        : deColeccion
        ? "No sale del inventario. Escribe cuántos ml calculas que le quedan."
        : p.existencia == null
          ? "Frasco completo. No llevas inventario de este perfume, así que no se descuenta nada."
          : `Frasco completo: sale 1 pieza del inventario (tienes ${p.existencia}).`;
      ml.previousElementSibling!.textContent = deColeccion ? "¿Cuántos ml le quedan?" : "ml del frasco";
      if (!deColeccion) ml.value = String(p.ml);
      pintarCosto();
    };
    const pintarCosto = () => {
      // de tu colección: el costo es la parte que le queda (costo × ml que quedan ÷ ml del frasco)
      if (p.costo !== null) costo.value = String(Math.round((p.costo * (deColeccion ? (Number(ml.value) || 0) / p.ml : 1)) * 100) / 100);
      ayudaCosto.textContent = deColeccion ? "Lo que vale lo que le queda (se calcula del costo del catálogo)." : "Lo que te costó el frasco completo.";
    };
    nuevo.addEventListener("click", () => { deColeccion = false; pintarModo(); });
    coleccion.addEventListener("click", () => { deColeccion = true; ml.value = ""; pintarModo(); if (!sinMedir.checked) ml.focus(); });
    sinMedir.addEventListener("change", () => { pintarModo(); if (!sinMedir.checked) ml.focus(); });
    ml.addEventListener("input", () => { if (deColeccion) pintarCosto(); });
    boton.addEventListener("click", () =>
      void conBotonOcupado(boton, "Abriendo…", async () => {
        err.textContent = "";
        try {
          await servicios.decants.abrirFrasco(p.presentacionId, leer(ml.value), costo.value === "" ? 0 : leer(costo.value), !deColeccion, deColeccion && sinMedir.checked);
          avisar(deColeccion ? "Frasco de tu colección listo para decants." : "Frasco abierto.", "exito");
          await alAbrir();
        } catch (e) {
          err.textContent = mensajeDe(e);
          if (esDeSesion(e)) alSesionVencida();
        }
      }),
    );
    const campos = h(
      "div",
      { clase: "campos-2" },
      h("div", { clase: "campo" }, h("label", null, "ml del frasco"), ml),
      h("div", { clase: "campo" }, h("label", null, "Costo"), costo, ayudaCosto),
    );
    const caja = h(
      "div",
      { clase: "decant-abrir" },
      h("p", null, h("strong", null, "No hay frasco abierto de este perfume."), " ¿De dónde salen los decants?"),
      h("div", { clase: "chips-forma" }, nuevo, coleccion),
      filaSinMedir,
      explica,
      campos,
      err,
      boton,
    );
    if (deColeccion) ml.value = "";
    pintarModo();
    return caja;
  }

  // ================================================================ resumen del día
  function seccionResumen(): HTMLElement {
    const hoy = diaMexico(new Date());
    const fecha = h("input", { type: "date", value: hoy, max: hoy });
    const cuerpo = h("div");
    const pintarResumen = () => {
      const r = resumenDecants(estado.pedidos, fecha.value || hoy);
      const tarjeta = (t: string, v: string, n = "") => h("div", { clase: "tarjeta-resumen" }, h("p", { clase: "tarjeta-titulo" }, t), h("p", { clase: "tarjeta-valor" }, v), h("p", { clase: "tarjeta-nota" }, n));
      vaciar(
        cuerpo,
        h(
          "div",
          { clase: "tarjetas-resumen decant-tarjetas" },
          tarjeta("Vendido", fmtPesos(r.ingresos), `${r.ventas} ${r.ventas === 1 ? "decant" : "decants"} · ${fmtMl(r.ml)}`),
          tarjeta("Ganancia", fmtPesos(r.ganancia), `costo ${fmtPesos(r.costo)}`),
          tarjeta("Efectivo", fmtPesos(r.efectivo), `transferencia ${fmtPesos(r.transferencia)}${r.otro ? ` · otro ${fmtPesos(r.otro)}` : ""}`),
          tarjeta("Fiado", fmtPesos(r.fiado), "pendiente de cobrar"),
        ),
        r.porPerfume.length
          ? h(
              "ul",
              { clase: "decant-lista" },
              r.porPerfume.map((x) => h("li", null, h("span", null, x.nombre), h("span", { clase: "ac-detalle" }, `${x.ventas} · ${fmtMl(x.ml)} · ${fmtPesos(x.ingresos)}`))),
            )
          : h("p", { clase: "campo-ayuda" }, "Sin decants vendidos ese día."),
      );
      vaciar(lista, ...listaVentas(fecha.value || hoy));
    };

    // ---- consultar y dar de baja las ventas de ese día
    const lista = h("div");
    function listaVentas(dia: string): HTMLElement[] {
      const ventas = estado.pedidos
        .filter((p) => p.decantMl !== null && p.estado !== "cancelado" && diaMexico(p.creadoEn) === dia)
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
        await refrescarTodo().catch(() => {});
        avisar("Venta borrada.", "exito");
        frascosCambiaron();
        pintarResumen();
      } catch (e) {
        fallo(e);
      }
    }

    fecha.addEventListener("change", pintarResumen);
    pintarResumen();
    return h(
      "section",
      { clase: "panel panel-angosto decant-resumen" },
      h("div", { clase: "decant-titulo-fila" }, h("h2", null, "Resumen del día"), fecha),
      cuerpo,
      h("h3", { clase: "decant-subtitulo" }, "Ventas de ese día"),
      lista,
    );
  }

  function comoPago(p: PedidoAdmin): string {
    if (p.saldo > 0) return p.pagos.length ? "fiado (dejó algo)" : "fiado";
    const formas = [...new Set(p.pagos.map((x) => FORMAS_PAGO[x.forma]?.toLowerCase() ?? x.forma))];
    return formas.join(" + ") || "pagado";
  }

  // ================================================================ frascos abiertos
  function seccionFrascos(): HTMLElement {
    const frascos = estado.decants.frascos;
    const mlBotella = (f: FrascoDecant) => {
      for (const p of estado.perfumes) {
        const pr = p.presentaciones.find((x) => x.id === f.presentacionId);
        if (pr) return pr.ml;
      }
      return null;
    };
    const nombreDe = (f: FrascoDecant) => {
      for (const p of estado.perfumes) {
        const pr = p.presentaciones.find((x) => x.id === f.presentacionId);
        if (pr) return `${p.marca} ${p.nombre} · ${pr.ml} ml`;
      }
      return "Perfume";
    };
    return h(
      "section",
      { clase: "panel panel-angosto decant-frascos" },
      h("h2", null, "Frascos abiertos"),
      frascos.length
        ? h(
            "ul",
            { clase: "decant-lista" },
            frascos.map((f) => {
              const ml = h("input", { type: "number", min: 0, max: f.mlInicial, step: 0.5, inputmode: "decimal", value: String(f.mlRestante), clase: "decant-ml-input", "aria-label": "ml que le quedan" });
              const guardar = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "Corregir");
              const cerrar = h("button", { type: "button", clase: `boton ${f.sinMedir ? "boton-primario" : "boton-fantasma"} boton-chico` }, f.sinMedir ? "Se acabó" : "Cerrar");
              guardar.addEventListener("click", () =>
                void conBotonOcupado(guardar, "…", async () => {
                  try {
                    await servicios.decants.ajustarFrasco(f, leer(ml.value));
                    await recargarDecants();
                    avisar("ml del frasco corregidos.", "exito");
                    raiz.querySelector(".decant-frascos")?.replaceWith(seccionFrascos());
                    frascosCambiaron();
                  } catch (e) {
                    fallo(e);
                  }
                }),
              );
              cerrar.addEventListener("click", async () => {
                if (!(await confirmar(
                  f.sinMedir
                    ? { titulo: "¿Se acabó este frasco?", texto: `${nombreDe(f)}: salieron ${fmtMl(f.mlVendido)} en decants. Ya no saldrán más de él.`, aceptar: "Sí, se acabó" }
                    : { titulo: "¿Cerrar este frasco?", texto: `${nombreDe(f)}: ya no saldrán decants de él. Si le quedan ml, se pierden de la cuenta.`, aceptar: "Cerrar frasco" },
                ))) return;
                try {
                  await servicios.decants.cerrarFrasco(f);
                  await recargarDecants();
                  raiz.querySelector(".decant-frascos")?.replaceWith(seccionFrascos());
                    frascosCambiaron();
                } catch (e) {
                  fallo(e);
                }
              });
              return h(
                "li",
                { clase: "decant-frasco-renglon" },
                f.sinMedir
                  ? h("div", { clase: "decant-frasco-info" }, h("strong", null, nombreDe(f)), h("span", { clase: "ac-detalle" }, `De tu colección, sin medir · llevas ${fmtMl(f.mlVendido)} vendidos · costo ${fmtPesos(Math.round((f.costo / f.mlInicial) * 100) / 100)} por ml`))
                  : h("div", { clase: "decant-frasco-info" }, h("strong", null, nombreDe(f)), barraFrasco(f, mlBotella(f)), h("span", { clase: "ac-detalle" }, `Quedan ${fmtMl(f.mlRestante)} de ${fmtMl(capacidadFrasco(f, mlBotella(f)))}${f.mlVendido ? ` · vendidos ${fmtMl(f.mlVendido)}` : ""} · costo ${fmtPesos(f.costo)}`)),
                h("div", { clase: "decant-frasco-acciones" }, f.sinMedir ? null : ml, f.sinMedir ? null : guardar, cerrar),
              );
            }),
          )
        : h("p", { clase: "campo-ayuda" }, "Ninguno. Se abre al elegir un perfume en la venta."),
    );
  }

  // ================================================================ tamaños y precios
  function seccionTamanos(): HTMLElement {
    const renglon = (t: { ml: number; recargo: number; costoEnvase: number; activo: boolean } | null) => {
      const ml = h("input", { type: "number", min: 1, max: 100, step: 1, inputmode: "numeric", value: t ? String(t.ml) : "", disabled: !!t, "aria-label": "ml" });
      const recargo = h("input", { type: "number", min: 0, max: 500, step: 1, inputmode: "numeric", value: t ? String(t.recargo) : String(RECARGO_POR_OMISION), "aria-label": "% extra" });
      const envase = h("input", { type: "number", min: 0, step: 1, inputmode: "decimal", value: t ? String(t.costoEnvase) : "0", "aria-label": "Costo del atomizador" });
      const activo = h("input", { type: "checkbox", checked: t ? t.activo : true, "aria-label": "Se vende" });
      const guardar = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, t ? "Guardar" : "Agregar");
      guardar.addEventListener("click", () =>
        void conBotonOcupado(guardar, "…", async () => {
          try {
            await servicios.decants.guardarTamano({ ml: leer(ml.value), recargo: leer(recargo.value), costoEnvase: envase.value === "" ? 0 : leer(envase.value), activo: activo.checked });
            await recargarDecants();
            avisar("Tamaño guardado.", "exito");
            pintar();
          } catch (e) {
            if (e instanceof ErrorDeValidacion) avisar(e.message, "error");
            else fallo(e);
          }
        }),
      );
      return h("tr", null, h("td", null, ml), h("td", null, recargo), h("td", null, envase), h("td", { clase: "centro" }, activo), h("td", null, guardar));
    };

    const precios = estado.decants.precios
      .map((x) => {
        const p = estado.perfumes.find((y) => y.id === x.perfumeId);
        return { ...x, nombre: p ? `${p.marca} ${p.nombre}` : "Perfume" };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre) || a.ml - b.ml);

    return h(
      "section",
      { clase: "panel panel-angosto decant-tamanos" },
      h("h2", null, "Tamaños y precios"),
      h("p", { clase: "campo-ayuda" }, "Precio sugerido = precio del frasco ÷ sus ml × ml del decant + el % extra, redondeado a decenas. El atomizador se suma al costo (no al precio)."),
      h(
        "div",
        { clase: "decant-tabla-envoltura" },
        h(
          "table",
          { clase: "tabla-reporte decant-tabla" },
          h("thead", null, h("tr", null, h("th", null, "ml"), h("th", null, "% extra"), h("th", null, "Atomizador $"), h("th", null, "Se vende"), h("th", null, ""))),
          h("tbody", null, ...estado.decants.tamanos.map((t) => renglon(t)), renglon(null)),
        ),
      ),
      precios.length
        ? h(
            "div",
            null,
            h("p", { clase: "venta-etiqueta" }, "Precios guardados por perfume"),
            h(
              "ul",
              { clase: "decant-lista" },
              precios.map((x) =>
                h(
                  "li",
                  null,
                  h("span", null, `${x.nombre} · ${x.ml} ml`),
                  h("span", null, fmtPesos(x.precio), " ", h("button", {
                    type: "button",
                    clase: "enlace",
                    al: {
                      click: async () => {
                        try {
                          await servicios.decants.borrarPrecio(x.perfumeId, x.ml);
                          await recargarDecants();
                          pintar();
                        } catch (e) {
                          fallo(e);
                        }
                      },
                    },
                  }, "usar el sugerido")),
                ),
              ),
            ),
          )
        : null,
    );
  }

  return raiz;
}

function barraFrasco(f: FrascoDecant, mlBotella?: number | null): HTMLElement {
  const nivel = nivelFrasco(f, mlBotella);
  const lleno = h("span");
  lleno.style.width = `${Math.round(nivel * 100)}%`; // CSSOM: la CSP no deja style="…"
  return h(
    "div",
    { clase: `decant-barra${nivel < 0.15 ? " poco" : ""}`, role: "meter", "aria-valuemin": "0", "aria-valuemax": String(capacidadFrasco(f, mlBotella)), "aria-valuenow": String(f.mlRestante), "aria-label": "ml que le quedan" },
    lleno,
  );
}
