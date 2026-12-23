/**
 * Registrar una venta o un pedido en una sola pantalla, pensada para el
 * teléfono:
 *
 *   1. ¿Qué se llevó?  → buscador de perfumes (escribe unas letras),
 *                        frasco completo o decant, y "+ Agregar otro"
 *                        para llevar varios en el mismo cobro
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
import type { ClienteAdmin, FormaPago, PagoInicial } from "../../../compartido/tipos";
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
  type ClienteDeVenta,
} from "../../negocio/ventas";
import { costoDecant, fmtMl, frascoAbierto, precioDecant, tamanoDe, tamanosActivos } from "../../negocio/decants";
import {
  guardarVentaDeVarios,
  precioDeArticulo,
  seLoLleva,
  totalDeArticulos,
  validarArticulo,
  validarCobroDeVarios,
  type Articulo,
  type ArticuloGuardado,
  type VentaDeVarios,
} from "../../negocio/venta-varios";
import { formularioAbrirFrasco } from "../abrir-frasco";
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
  /** ml si el artículo que se está eligiendo es un decant; null = frasco completo */
  let decantMl: number | null = null;
  let formaPago: FormaPago | null = modo === "venta" ? "efectivo" : null;

  /** lo que ya se agregó con "+ Agregar otro"; lo que está en el buscador se suma al guardar */
  const carrito: { p: PresentacionElegible; a: Articulo }[] = [];
  const frascoDe = (id: number) => frascoAbierto(estado.decants, id);
  let decantsListos = false;

  const clienteActual = (): ClienteAdmin | null => {
    const id = cliente.tipo === "nuevo" ? null : cliente.id;
    return id ? estado.clientes.find((c) => c.id === id) ?? null : null;
  };

  // ---------------------------------------------------------- 1. perfume
  const lista = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric" });
  const precioFinal = h("strong", { clase: "venta-total-cifra" }, "—");
  const ganancia = h("p", { clase: "venta-ganancia", "aria-live": "polite" });
  const cajaDescuento = h("div", { clase: "campo", dataset: { campo: "descuento" } });
  const tamanos = (): number[] => {
    const activos = tamanosActivos(estado.decants).map((t) => t.ml);
    return activos.length ? activos : [5, 10];
  };
  const cajaTamano = h("div", { clase: "campo", dataset: { campo: "tamano" } });
  const costoActual = (): number | null => {
    if (!presentacion) return null;
    if (!decantMl) return presentacion.costo;
    const envase = tamanoDe(estado.decants, decantMl)?.costoEnvase ?? 0;
    const frasco = frascoDe(presentacion.presentacionId);
    if (frasco) return costoDecant(frasco, decantMl, envase);
    return presentacion.costo === null || !(presentacion.ml > 0) ? null : costoDecant({ costo: presentacion.costo, mlInicial: presentacion.ml }, decantMl, envase);
  };
  /** En «+ Pedido» un decant siempre es para entregar después. */
  const soloParaDespues = () => modo === "pedido" && (decantMl !== null || carrito.some((r) => r.a.decantMl !== null));
  function elegirTamano(ml: number | null) {
    decantMl = ml;
    if (presentacion) {
      lista.value = String(ml ? precioDecant(estado.decants, { perfumeId: presentacion.perfumeId, precio: presentacion.precio, ml: presentacion.ml }, ml).precio : presentacion.precio);
    }
    if (soloParaDespues() && seLoLleva(pagoInicial)) pagoInicial = "nada";
    armarDescuento();
    elegirPago(pagoInicial);
    revisarRifa();
  }
  /** De dónde sale el decant: cuánto le queda al frasco, o abrir uno ahí mismo. */
  function notaDeDecant(): HTMLElement | null {
    if (!decantMl || !presentacion) return null;
    if (!seLoLleva(pagoInicial)) {
      return h("p", { clase: "campo-ayuda" }, `Se aparta sin tocar el frasco. Los ml se descuentan cuando pulses «Entregar decant» en el pedido.${modo === "pedido" ? " Si se lo lleva ahora, regístralo en + Venta." : ""}`);
    }
    if (!decantsListos) return h("p", { clase: "campo-ayuda" }, "Revisando el frasco abierto…");
    const p = presentacion;
    const f = frascoDe(p.presentacionId);
    if (!f) {
      return formularioAbrirFrasco(p, alSesionVencida, async () => {
        await recargarDecants();
        await recargar().catch(() => {}); // si salió del inventario, cambió la existencia
        pintarTamano();
        refrescar();
      });
    }
    const enVenta = carrito.reduce((t, r) => t + (r.a.presentacionId === p.presentacionId ? r.a.decantMl ?? 0 : 0), 0);
    return h("p", { clase: "campo-ayuda" }, f.sinMedir ? "Sale de tu frasco abierto (sin medir)." : `Sale del frasco abierto: le quedan ${fmtMl(Math.max(0, f.mlRestante - enVenta))}${enVenta ? " contando los de esta venta" : ""}.`);
  }
  function pintarTamano() {
    const boton = (ml: number | null, texto: string) =>
      h("button", { type: "button", clase: decantMl === ml ? "activo" : "", "aria-pressed": String(decantMl === ml), al: { click: () => elegirTamano(ml) } }, texto);
    vaciar(
      cajaTamano,
      h("label", null, "¿Frasco o decant?"),
      h("div", { clase: "segmento", role: "group", "aria-label": "Frasco completo o decant" }, boton(null, presentacion ? `Frasco ${presentacion.ml} ml` : "Frasco completo"), ...tamanos().map((ml) => boton(ml, `Decant ${ml} ml`))),
      notaDeDecant(),
      h("p", { clase: "campo-error", role: "alert" }),
    );
  }
  pintarTamano();
  // tamaños, precios fijos y frascos abiertos: se piden aquí porque esta pantalla no los trae
  void recargarDecants()
    .catch((e) => { if (esDeSesion(e)) alSesionVencida(); })
    .finally(() => {
      decantsListos = true;
      if (decantMl) elegirTamano(decantMl);
      else pintarTamano();
    });

  // ---------------------------------------------------------- varios artículos
  const listaCarrito = h("ul", { clase: "venta-articulos" });
  const cajaCarrito = h(
    "div",
    { clase: "venta-carrito", hidden: true, dataset: { campo: "articulos" } },
    h("p", { clase: "venta-etiqueta" }, "En esta venta"),
    listaCarrito,
    h("p", { clase: "campo-error", role: "alert" }),
  );
  const agregarOtro = h("button", { type: "button", clase: "boton boton-fantasma decant-agregar", al: { click: () => agregarAlCarrito() } }, "＋ Agregar otro artículo");
  const queEs = (r: { p: PresentacionElegible; a: Articulo }) => (r.a.decantMl ? `Decant ${r.a.decantMl} ml` : `Frasco ${r.p.ml} ml`);

  /** Lo que está en el buscador, todavía sin agregar. */
  const articuloActual = (): Articulo | null =>
    presentacion ? { presentacionId: presentacion.presentacionId, decantMl, precioLista: lista.value === "" ? Number.NaN : Number(lista.value), descuento: descuento.valor() } : null;
  const articulos = (): Articulo[] => {
    const actual = articuloActual();
    return [...carrito.map((r) => r.a), ...(actual ? [actual] : [])];
  };

  function agregarAlCarrito() {
    const a = articuloActual();
    if (!a || !presentacion) return;
    marcarErrores(form, []);
    const problemas = validarArticulo(a, seLoLleva(pagoInicial), frascoDe, carrito.map((r) => r.a));
    if (problemas.length) {
      marcarErrores(form, problemas);
      return;
    }
    carrito.push({ p: presentacion, a });
    buscaPerfume.elegir(null);
    buscaPerfume.entrada.value = "";
    pintarCarrito();
    refrescar();
    buscaPerfume.enfocar();
  }
  function cambioElCarrito() {
    pintarCarrito();
    pintarTamano();
    revisarRifa();
    refrescar();
  }
  function pintarCarrito() {
    cajaCarrito.hidden = carrito.length === 0;
    vaciar(
      listaCarrito,
      ...carrito.map((r, i) => {
        const nombre = `${r.p.marca} ${r.p.nombre}`;
        const precio = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric", value: String(precioDeArticulo(r.a)), "aria-label": `Precio final de ${nombre}, ${queEs(r)}` });
        precio.addEventListener("input", () => {
          r.a = { ...r.a, precioLista: precio.value === "" ? Number.NaN : Number(precio.value), descuento: 0 };
          refrescar();
        });
        return h(
          "li",
          null,
          miniatura(r.p.imagenUrl, "", "ac-foto"),
          h("span", { clase: "venta-articulo-nombre" }, h("strong", null, nombre), h("span", { clase: "ac-detalle" }, `${queEs(r)}${r.a.descuento ? ` · ya con ${fmtPesos(r.a.descuento)} de descuento` : ""}`)),
          precio,
          h("button", { type: "button", clase: "venta-articulo-quitar", "aria-label": `Quitar ${nombre}, ${queEs(r)}`, al: { click: () => { carrito.splice(i, 1); cambioElCarrito(); } } }, "×"),
        );
      }),
    );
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
  detallePrecio.append(abrirCatalogo, cajaCatalogo, agregarOtro);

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
      revisarRifa();
      refrescar();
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
  // rifas automáticas (botellas y decants): con una abierta, la venta pide los datos del cliente
  type RifaAbierta = { rifa: Rifa; libres: number };
  const rifas: { frasco: RifaAbierta | null; decant: RifaAbierta | null } = { frasco: null, decant: null };
  // "No entra a la rifa" (sin WhatsApp o no quiere): como si no hubiera rifa
  const sinRifa = casillaSinRifa((marcada) => {
    if (marcada && cliente.tipo === "existente" && !cliente.id) usarMostrador();
    else if (!marcada && cliente.tipo === "mostrador") usarExistente(null);
    else alCambiarCliente();
  });
  /** Las que aplican a lo que lleva; sin nada elegido, la de botellas. */
  const rifasDeLaVenta = (): RifaAbierta[] => {
    const lleva = articulos();
    return [
      rifas.frasco && (!lleva.length || lleva.some((x) => x.decantMl === null)) ? rifas.frasco : null,
      rifas.decant && lleva.some((x) => x.decantMl !== null) ? rifas.decant : null,
    ].filter((x): x is RifaAbierta => x !== null);
  };
  const rifasVigentes = () => (sinRifa.marcada() ? [] : rifasDeLaVenta());
  const cajaRifa = h("div");
  function revisarRifa() {
    const abiertas = rifasDeLaVenta();
    vaciar(cajaRifa, ...abiertas.map(avisoRifa), ...(abiertas.length ? [sinRifa.elemento] : []));
    if (rifasVigentes().length && cliente.tipo === "mostrador") cliente = { tipo: "existente", id: null };
    pintarCliente();
  }
  if (modo === "venta") {
    for (const tipo of ["frasco", "decant"] as const) {
      void cargarRifaAbierta(tipo).then((a) => {
        rifas[tipo] = a;
        if (a) revisarRifa();
      });
    }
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
  function pintarCliente() {
    campoCliente.hidden = cliente.tipo !== "existente";
    botonSinDatos.hidden = cliente.tipo !== "existente" || !!cliente.id || rifasVigentes().length > 0;
    cajaNuevo.hidden = cliente.tipo !== "nuevo";
    cajaMostrador.hidden = cliente.tipo !== "mostrador";
    refrescar();
  }
  function alCambiarCliente() {
    pintarCliente();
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
    pintarTamano(); // el decant sale del frasco solo si se lo lleva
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
    // y la bienvenida es para un solo artículo: el primero de la venta
    const primera = carrito.length === 0 && (cliente.tipo === "nuevo" || (cliente.tipo === "existente" && c !== null && !yaCompro(c)));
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

  const datos = (): VentaDeVarios => ({
    articulos: articulos(),
    pagoInicial,
    anticipo: anticipo.value === "" ? Number.NaN : Number(anticipo.value),
    formaPago,
    ciudadEntrega: ciudad.value,
    notas: notas.value,
    notaInterna: notaInterna.value,
  });

  function refrescar() {
    // el artículo que se está eligiendo
    const actual = articuloActual();
    const precio = actual ? precioDeArticulo(actual) : Number.NaN;
    const hayPrecio = Number.isFinite(precio) && precio > 0;
    precioFinal.textContent = hayPrecio ? fmtPesos(precio) : "—";
    const costo = costoActual();
    const g = presentacion && hayPrecio ? gananciaEstimada(precio, costo) : null;
    ganancia.className = `venta-ganancia${g !== null && g < 0 ? " perdida" : ""}`;
    ganancia.textContent =
      !presentacion ? "" :
      g === null ? "Este perfume no tiene costo registrado: no se puede calcular la ganancia." :
      `Costo ${decantMl ? "aproximado " : ""}${fmtPesos(costo)} · Ganancia ${fmtPesos(g)} (${fmtPorcentaje(g / precio)})`;

    // la venta completa
    const lleva = articulos();
    const total = totalDeArticulos(lleva);
    const hay = lleva.length > 0 && Number.isFinite(total) && total > 0;
    totalBarra.textContent = hay ? fmtPesos(total) : "";

    const fiado = pagoInicial === "fiado";
    filaAnticipo.hidden = pagoInicial !== "anticipo" && !fiado;
    etiquetaAnticipo.textContent = fiado ? "¿Dejó algo a cuenta? (opcional)" : "¿Cuánto dejó?";
    filaForma.hidden = pagoInicial === "nada" || (fiado && !(Number(anticipo.value) > 0));
    for (const [v, b] of botonesForma) {
      b.classList.toggle("elegida", v === formaPago);
      b.setAttribute("aria-checked", v === formaPago ? "true" : "false");
    }
    ayudaAnticipo.textContent = fiado ? "Si no dejó nada, déjalo vacío." : hay ? `Sugerido: ${fmtPesos(anticipoSugerido(total))}` : "";
    const sinDatos = cliente.tipo === "mostrador";
    const despues = soloParaDespues();
    for (const [v, r] of radios) r.disabled = (sinDatos && !PAGOS_SIN_DATOS.includes(v)) || (despues && seLoLleva(v));

    const cobro = !hay ? 0 : pagoInicial === "venta-directa" || pagoInicial === "completo" ? total : pagoInicial === "nada" ? 0 : Math.max(0, Number(anticipo.value) || 0);
    const cuantos = lleva.length > 1 ? `${lleva.length} artículos, total ${fmtPesos(total)}. ` : "";
    resumenCobro.textContent =
      !hay ? "" :
      cuantos + (
        pagoInicial === "nada" ? `${cuantos ? "" : `Total ${fmtPesos(total)}. `}No se registra ningún pago.` :
        pagoInicial === "anticipo" ? (cobro > 0 ? `Se registra un pago de ${fmtPesos(cobro)}${cuantos ? ", repartido entre todos" : ""}; quedan ${fmtPesos(Math.max(0, total - cobro))} por cobrar.` : "") :
        fiado ? `Fiado: te queda debiendo ${fmtPesos(Math.max(0, total - cobro))}${cobro > 0 ? ` (dejó ${fmtPesos(cobro)})` : ""}.${cliente.tipo === "nuevo" && !telNuevo.value.trim() ? " Anota su WhatsApp para poder recordarle." : ""}` :
        `Se registra un pago de ${fmtPesos(total)}; no queda nada por cobrar.`
      );
    boton.textContent = `${seLoLleva(pagoInicial) ? "Registrar venta" : "Registrar pedido"}${lleva.length > 1 ? ` (${lleva.length})` : ""}`;
  }

  // ---------------------------------------------------------- guardar
  /** Revisa todo antes de guardar nada. */
  function revisar(d: VentaDeVarios): { campo: string; mensaje: string }[] {
    const lleva = seLoLleva(d.pagoInicial);
    const p = d.articulos.flatMap((a, i) => {
      const suyos = validarArticulo(a, lleva, frascoDe, d.articulos.slice(0, i));
      const r = carrito[i];
      // los ya agregados se marcan en la lista; el del buscador, en sus campos
      return r ? suyos.map((x) => ({ campo: "articulos", mensaje: `${r.p.nombre} (${queEs(r)}): ${x.mensaje}` })) : suyos;
    });
    p.push(...validarCobroDeVarios(d, cliente), ...rifasVigentes().flatMap((r) => problemasPorRifa(r.rifa, cliente)));
    return p.filter((x, i) => p.findIndex((y) => y.campo === x.campo) === i);
  }

  async function guardar() {
    marcarErrores(form, []);
    const d = datos();
    const problemas = revisar(d);
    if (problemas.length) {
      marcarErrores(form, problemas);
      return;
    }
    // todo en la lista: si algo falla a medias, ahí queda solo lo que falta
    if (carrito.length && presentacion) {
      carrito.push({ p: presentacion, a: d.articulos.at(-1)! });
      buscaPerfume.elegir(null);
      buscaPerfume.entrada.value = "";
      pintarCarrito();
    }
    const conBoleto = { frasco: !sinRifa.marcada() && rifas.frasco !== null, decant: !sinRifa.marcada() && rifas.decant !== null };
    const guardados: ArticuloGuardado[] = [];
    let cobrado = 0;
    const darBoletos = async () => {
      // cada rifa por su lado: que una esté llena no le quita su boleto a la otra
      for (const esDecant of [false, true]) {
        const ids = guardados.filter((g) => g.esDecant === esDecant).map((g) => g.pedidoId);
        if (ids.length && conBoleto[esDecant ? "decant" : "frasco"]) await darBoletoDeVenta(ids);
      }
    };
    const refrescarDatos = async () => {
      await recargarClientes().catch(() => {});
      // se entregó: la base descontó piezas y ml
      if (seLoLleva(d.pagoInicial)) await Promise.all([recargar().catch(() => {}), recargarDecants().catch(() => {})]);
    };
    try {
      const clienteId = await conBotonOcupado(boton, "Guardando…", async () => {
        const id = await guardarVentaDeVarios(d, cliente, servicios, frascoDe, {
          // ya existe: si la venta falla y reintentas, no se duplica
          alCrearCliente: (nuevo) => { cliente = cliente.tipo === "mostrador" ? { tipo: "mostrador", id: nuevo } : { tipo: "existente", id: nuevo }; },
          alGuardar: (paso, g) => { guardados.push(...g); cobrado += paso.cobro; },
        });
        await refrescarDatos();
        return id;
      });
      const uno = guardados.length === 1 ? guardados[0]!.pedidoId : null;
      const que = seLoLleva(pagoInicial) ? "Venta" : "Pedido";
      const fiado = pagoInicial === "fiado" ? " como fiado" : "";
      avisar(uno ? `${que} #${uno} ${que === "Venta" ? "registrada" : "registrado"}${fiado}.` : `${guardados.length} artículos registrados${fiado} (${fmtPesos(totalDeArticulos(d.articulos))}).`, "exito");
      await darBoletos();
      navegar(uno ? `#/pedidos/${uno}` : cliente.tipo === "mostrador" ? "#/pedidos" : `#/clientes/${clienteId}`);
    } catch (err) {
      await refrescarDatos();
      // si el cliente nuevo ya se creó, se muestra elegido
      if (cliente.tipo === "existente" && cliente.id && !buscaCliente.elegido()) {
        const id = cliente.id;
        const o = opcionesDeCliente(estado.clientes).find((x) => x.dato.id === id);
        if (o) usarExistente(o);
      }
      if (guardados.length) {
        // una parte sí quedó: se quita de la lista y del pago, y lo que falta se puede volver a guardar
        const ya = new Set(guardados.map((g) => g.indice));
        carrito.splice(0, carrito.length, ...carrito.filter((_, i) => !ya.has(i)));
        if (pagoInicial === "anticipo" || pagoInicial === "fiado") {
          const queda = Math.round(((Number(anticipo.value) || 0) - cobrado) * 100) / 100;
          anticipo.value = queda > 0 ? String(queda) : "";
        }
        notas.value = "";
        notaInterna.value = "";
        cambioElCarrito();
        const mensaje = `Se ${guardados.length === 1 ? "guardó 1 artículo" : `guardaron ${guardados.length} artículos`}, pero falló lo que sigue en la lista: ${mensajeDe(err).replace(/[.\s]*$/, "")}. Vuelve a guardar solo lo que falta.`;
        marcarErrores(form, [{ campo: "articulos", mensaje }]);
        avisar(mensaje, "error");
        await darBoletos();
      } else if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
      else avisar(mensajeDe(err), "error");
      if (esDeSesion(err)) alSesionVencida();
    }
  }

  const form: HTMLFormElement = h(
    "form",
    {
      clase: "vista formulario vista-venta",
      novalidate: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          await guardar();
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
      ),
    ),
    h(
      "section",
      { clase: "panel panel-angosto venta-paso" },
      h("h2", { clase: "venta-paso-titulo" }, h("span", { clase: "venta-num" }, "1"), "¿Qué se llevó?"),
      cajaCarrito,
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
