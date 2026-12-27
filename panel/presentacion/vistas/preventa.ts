/**
 * Cotizaciones y preventa: precios de varios perfumes para una persona.
 *
 *   #/preventa                    → lista: resumen, filtros y búsqueda
 *   #/preventa/nueva(?cliente=3)  → cotizar (busca perfumes, pon su precio)
 *   #/preventa/nueva?desde=12     → la misma lista para otra persona
 *   #/preventa/12                 → WhatsApp, anticipo, pasos y entrega
 *   #/preventa/12/editar          → cambiar perfumes o precios (antes del anticipo)
 *
 * Las cuentas y reglas viven en negocio/preventa.ts; aquí solo se pinta.
 */
import "../../preventa.css";
import type { ClienteAdmin, DatosRifas } from "../../../compartido/tipos";
import type { Cotizacion, CotizacionEditable, EstadoCotizacion, FormaPagoPreventa, ProductoCotizado } from "../../../compartido/preventa";
import { opcionesDeCliente, opcionesDePerfume, puedeCrearCliente, type PresentacionElegible } from "../../negocio/busqueda";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  ACCION_PARA,
  ESTADOS,
  FILTROS,
  FLUJO,
  VALORES_INICIALES,
  aEditable,
  anticipoDe,
  anticipoPendiente,
  bajoCosto,
  copiaDe,
  cotizacionNueva,
  enlaceWhatsApp,
  esEditable,
  filtrar,
  fmtDia,
  hojaCotizacion,
  hoyMx,
  mensajeDeEstado,
  pagado,
  precioConDescuento,
  puedeEntregar,
  renglonDe,
  resumen,
  saldo,
  siguienteEstado,
  totalDe,
  totales,
  validarCotizacion,
  vencida,
  ventasDeEntrega,
  type FiltroPreventa,
} from "../../negocio/preventa";
import { SIN_RIFAS_ABIERTAS, boletosDeCompra, fmtNumero, rifaQueToca, rifasAbiertas, rifasQueTocan, ventasPorRifa } from "../../negocio/rifas";
import { formularioAltaPerfume } from "../alta-perfume";
import { casillaSinRifa, esPresentacionBodyMist, recordarSinRifa } from "../rifa-en-venta";
import { abrirImagenCotizacion } from "../imagen-cotizacion";
import { crearBuscador } from "../buscador";
import { estado, recargar, recargarClientes, servicios } from "../estado";
import { botonCancelar, enlaceVolver } from "../navegacion";
import { avisar, campo, cargando, confirmar, conBotonOcupado, fmtPesos, h, iconoWhatsApp, marcarErrores, selector, vaciar } from "../ui";
import { miniatura } from "./catalogo";

export type PantallaPreventa =
  | { tipo: "lista" }
  | { tipo: "nueva"; desde: number | null; cliente: number | null }
  | { tipo: "ver"; id: number }
  | { tipo: "editar"; id: number };

const FORMAS: Record<FormaPagoPreventa, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  deposito: "Depósito",
  otro: "Otro",
};

const fechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Mexico_City" });
const leer = (v: string) => (v.trim() === "" ? Number.NaN : Number(v.replace(/[$,\s]/g, "")));
const leerO = (v: string, siVacio: number) => (v.trim() === "" ? siVacio : leer(v));

// el último descuento y anticipo que usaste se recuerdan en el aparato
const LLAVE_ULTIMOS = "cyc-cotizacion-ultimos";
function ultimos(): Partial<typeof VALORES_INICIALES> {
  try {
    return JSON.parse(localStorage.getItem(LLAVE_ULTIMOS) ?? "{}") as Partial<typeof VALORES_INICIALES>;
  } catch {
    return {};
  }
}
function recordar(c: CotizacionEditable) {
  try {
    localStorage.setItem(LLAVE_ULTIMOS, JSON.stringify({ anticipoPct: c.anticipoPct }));
  } catch {
    /* modo privado: no pasa nada */
  }
}

// filtro y búsqueda de la lista: se recuerdan al abrir una y regresar
let filtro: FiltroPreventa = "activas";
let busqueda = "";

const clienteDe = (id: number | null): ClienteAdmin | undefined => (id === null ? undefined : estado.clientes.find((c) => c.id === id));
const nombreDe = (id: number) => clienteDe(id)?.nombre ?? `Cliente ${id}`;

/** Perfume del catálogo de una presentación (foto y existencia). */
function perfumeDe(presentacionId: number | null) {
  if (presentacionId === null) return null;
  for (const p of estado.perfumes) {
    const pr = p.presentaciones.find((x) => x.id === presentacionId);
    if (pr) return { perfume: p, presentacion: pr };
  }
  return null;
}

/** "3 en existencia" / "sin piezas: hay que pedirlo" / "" si no llevas inventario. */
function textoPiezas(presentacionId: number | null, quiere: number): { texto: string; falta: boolean } {
  const pr = perfumeDe(presentacionId)?.presentacion;
  if (!pr || pr.existencia === null || pr.existencia === undefined) return { texto: "", falta: false };
  if (pr.existencia <= 0) return { texto: "Sin piezas: hay que pedirlo", falta: true };
  if (pr.existencia < quiere) return { texto: `Solo hay ${pr.existencia}: pide ${quiere - pr.existencia}`, falta: true };
  return { texto: `${pr.existencia} en existencia`, falta: false };
}

function chipEstado(c: Pick<Cotizacion, "estado" | "vigencia">, hoy: string): HTMLElement {
  if (vencida(c, hoy)) return h("span", { clase: "chip-estado pv-e-vencida" }, "Vencida");
  return h("span", { clase: `chip-estado pv-e-${c.estado}` }, ESTADOS[c.estado].corto);
}

function resumenProductos(p: ProductoCotizado[]): string {
  if (p.length === 0) return "Sin perfumes";
  const piezas = p.reduce((s, x) => s + x.cantidad, 0);
  const primero = p[0]!.descripcion;
  return p.length === 1 ? `${p[0]!.cantidad > 1 ? `${p[0]!.cantidad} × ` : ""}${primero}` : `${primero} y ${p.length - 1} más · ${piezas} piezas`;
}

const nodos = (...x: (Node | null)[]) => x.filter((n): n is Node => n !== null);

async function copiar(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
    avisar("Mensaje copiado. Pégalo en WhatsApp o Instagram.", "exito");
  } catch {
    avisar("No se pudo copiar en este navegador.", "error");
  }
}

export function vistaPreventa(pantalla: PantallaPreventa, navegar: (ruta: string) => void, alSesionVencida: () => void): HTMLElement {
  const raiz = h("div", { clase: "vista vista-preventa" });
  let lista: Cotizacion[] = [];
  // para los boletos de las rifas (botellas y body mist) al entregar (null si no se pudo cargar)
  let rifas: DatosRifas | null = null;
  // ventas que no dan boleto (no quiso participar)
  let sinParticipar: ReadonlySet<number> = new Set();
  const hoy = hoyMx();

  const fallo = (e: unknown) => {
    avisar(mensajeDe(e), "error");
    if (esDeSesion(e)) alSesionVencida();
  };

  async function cargar() {
    const [l, r, x] = await Promise.all([servicios.preventa.listar(), servicios.rifas.cargar().catch(() => null), servicios.rifas.ventasQueNoParticipan().catch(() => null)]);
    sinParticipar = x?.noQuiso ?? new Set();
    lista = l;
    rifas = r;
  }

  vaciar(raiz, cargando("Cargando cotizaciones…"));
  Promise.all([cargar(), estado.perfumes.length ? Promise.resolve() : recargar()])
    .then(pintar)
    .catch((e) => {
      vaciar(raiz, h("header", { clase: "vista-cabecera" }, h("div", null, h("h1", null, "Cotizaciones"))), h("div", { clase: "vacio" }, h("p", null, mensajeDe(e))));
      if (esDeSesion(e)) alSesionVencida();
    });

  async function refrescar() {
    try {
      await Promise.all([cargar(), recargarClientes()]);
    } catch (e) {
      fallo(e);
    }
    pintar();
  }

  function pintar() {
    estado.sucio = false;
    if (pantalla.tipo === "lista") return pintarLista();
    if (pantalla.tipo === "nueva") {
      const { desde, cliente } = pantalla;
      const base = desde ? lista.find((c) => c.id === desde) : undefined;
      return pintarFormulario(base ? copiaDe(base, hoy, null) : cotizacionNueva(hoy, cliente, ultimos()), null);
    }
    const id = pantalla.id;
    const c = lista.find((x) => x.id === id);
    if (!c) {
      vaciar(raiz, enlaceVolver("#/preventa"), h("div", { clase: "vacio" }, h("p", null, "Esa cotización ya no existe.")));
      return;
    }
    if (pantalla.tipo === "editar" && esEditable(c)) return pintarFormulario(aEditable(c), c);
    pintarDetalle(c);
  }

  // ================================================================ lista
  function pintarLista() {
    const r = resumen(lista, hoy);
    const contenedor = h("div", { clase: "pv-lista", role: "list" });
    const buscador = h("input", {
      type: "search",
      clase: "buscador",
      placeholder: "Buscar persona, perfume o #…",
      "aria-label": "Buscar cotización",
      value: busqueda,
      al: { input: () => { busqueda = buscador.value; pintarRenglones(); } },
    });
    const pestanas = h(
      "div",
      { clase: "pestanas", role: "tablist", "aria-label": "Filtrar" },
      FILTROS.map((f) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana${filtro === f.clave ? " activa" : ""}`,
            "aria-selected": String(filtro === f.clave),
            al: {
              click: () => {
                filtro = f.clave;
                pestanas.querySelectorAll(".pestana").forEach((b, i) => {
                  b.classList.toggle("activa", FILTROS[i]!.clave === filtro);
                  b.setAttribute("aria-selected", String(FILTROS[i]!.clave === filtro));
                });
                pintarRenglones();
              },
            },
          },
          f.nombre,
        ),
      ),
    );

    function pintarRenglones() {
      if (lista.length === 0) {
        vaciar(
          contenedor,
          h(
            "div",
            { clase: "vacio" },
            h("p", null, "Aún no tienes cotizaciones."),
            h("p", { clase: "panel-ayuda" }, "Elige a la persona, busca los perfumes y ponle a cada uno el precio que le das. El panel te arma el mensaje para WhatsApp."),
            h("a", { clase: "boton boton-primario", href: "#/preventa/nueva" }, "＋ Hacer mi primera cotización"),
          ),
        );
        return;
      }
      const vistas = filtrar(lista, filtro, busqueda, nombreDe);
      vaciar(contenedor, ...(vistas.length ? vistas.map(renglon) : [h("p", { clase: "vacio" }, busqueda ? "Nada coincide con tu búsqueda." : "No hay nada en esta pestaña.")]));
    }

    function renglon(c: Cotizacion): HTMLElement {
      const falta = saldo(c);
      const orden = ESTADOS[c.estado].orden;
      const detalle =
        c.estado === "cotizada"
          ? c.vigencia ? `${vencida(c, hoy) ? "Venció" : "Vale hasta"} el ${fmtDia(c.vigencia)}` : "Sin vigencia"
          : c.estado === "aceptada"
            ? anticipoPendiente(c) > 0 ? `Falta anticipo de ${fmtPesos(anticipoPendiente(c))}` : "Lista para apartar"
            : orden >= 2 && orden <= 4
              ? [falta > 0 ? `Debe ${fmtPesos(falta)}` : "Pagado", c.entregaEstimada ? `entrega ${fmtDia(c.entregaEstimada)}` : null].filter(Boolean).join(" · ")
              : c.estado === "entregada" ? `Entregada · ${c.pedidos.length} ${c.pedidos.length === 1 ? "venta" : "ventas"}` : "Cancelada";
      return h(
        "a",
        { clase: `pv-renglon${c.estado === "cancelada" ? " pv-cancelada" : ""}`, href: `#/preventa/${c.id}`, role: "listitem" },
        h(
          "div",
          { clase: "pv-renglon-texto" },
          h("p", { clase: "renglon-marca" }, `#${c.id} · ${fmtDia(c.creadaEn)}`),
          h("p", { clase: "renglon-titulo" }, nombreDe(c.clienteId)),
          h("p", { clase: "renglon-detalle" }, resumenProductos(c.productos)),
          h("p", { clase: "renglon-detalle pv-renglon-estado" }, detalle),
        ),
        h("div", { clase: "pv-renglon-cifras" }, h("strong", null, fmtPesos(totalDe(c))), chipEstado(c, hoy)),
      );
    }

    const tarjeta = (titulo: string, valor: string, nota: string, alerta = false) =>
      h("div", { clase: `tarjeta-resumen${alerta ? " alerta" : ""}` }, h("p", { clase: "tarjeta-titulo" }, titulo), h("p", { clase: "tarjeta-valor" }, valor), h("p", { clase: "tarjeta-nota" }, nota));

    vaciar(
      raiz,
      h(
        "header",
        { clase: "vista-cabecera" },
        h("div", null, h("h1", null, "Cotizaciones"), h("p", { clase: "vista-sub" }, "Precios especiales de varios perfumes para una persona. Si acepta, se vuelve preventa con anticipo.")),
        h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-primario", href: "#/preventa/nueva" }, "＋ Nueva cotización")),
      ),
      h(
        "div",
        { clase: "tarjetas-resumen" },
        tarjeta("Esperan respuesta", String(r.porResponder), r.porResponder === 1 ? "cotización" : "cotizaciones"),
        tarjeta("Anticipos por cobrar", fmtPesos(r.anticiposPorCobrar), "de las ya aceptadas", r.anticiposPorCobrar > 0),
        tarjeta("Por pedir · por entregar", `${r.porPedir} · ${r.porEntregar}`, "preventas"),
        tarjeta("Saldo por cobrar", fmtPesos(r.saldoPorCobrar), `ya tienes ${fmtPesos(r.anticiposEnMano)} de anticipos`),
      ),
      h("div", { clase: "pv-barra" }, pestanas, buscador),
      contenedor,
    );
    pintarRenglones();
  }

  // ================================================================ cotizar
  function pintarFormulario(base: CotizacionEditable, original: Cotizacion | null) {
    const productos: ProductoCotizado[] = base.productos.map((p) => ({ ...p }));
    let clienteId = base.clienteId;
    let nuevoCliente: { nombre: string; telefono: string } | null = null;
    const marcarSucio = () => { estado.sucio = true; };

    // ------------------------------------------------ ¿para quién?
    const tarjetaCliente = h("div", { clase: "pv-cliente" });
    const nombreNuevo = h("input", { type: "text", maxlength: 80, placeholder: "Nombre", autocomplete: "off" });
    const telNuevo = h("input", { type: "tel", inputmode: "tel", maxlength: 20, placeholder: "10 dígitos" });
    nombreNuevo.addEventListener("input", () => { if (nuevoCliente) nuevoCliente.nombre = nombreNuevo.value; marcarSucio(); });
    telNuevo.addEventListener("input", () => { if (nuevoCliente) nuevoCliente.telefono = telNuevo.value; marcarSucio(); });
    const cajaNuevo = h(
      "div",
      { clase: "pv-cliente-nuevo", hidden: true },
      h("div", { clase: "campos-2" }, campo("Nombre", nombreNuevo, { nombre: "cliente-nombre", obligatorio: true }), campo("WhatsApp", telNuevo, { nombre: "cliente-telefono", ayuda: "Para mandarle la cotización." })),
      h("p", { clase: "panel-ayuda" }, "Se da de alta como cliente al guardar: así queda su cuenta con sus cotizaciones y compras."),
      h("button", { type: "button", clase: "enlace", al: { click: () => usarCliente(null) } }, "Mejor buscar un cliente que ya existe"),
    );
    const buscaCliente = crearBuscador<ClienteAdmin>({
      placeholder: "Nombre o teléfono del cliente…",
      fuente: () => opcionesDeCliente(estado.clientes),
      extra: (texto) =>
        puedeCrearCliente(texto, estado.clientes) ? { titulo: `＋ Nuevo cliente: «${texto.trim()}»`, detalle: "Se da de alta al guardar", al: () => usarNuevo(texto.trim()) } : null,
      alElegir: (o) => usarCliente(o ? o.dato.id : null),
    });
    const campoCliente = h("div", { clase: "campo", dataset: { campo: "cliente" } }, buscaCliente.elemento, h("p", { clase: "campo-error", role: "alert" }));

    function usarCliente(id: number | null) {
      clienteId = id;
      nuevoCliente = null;
      marcarSucio();
      pintarCliente();
      if (id === null) setTimeout(() => buscaCliente.enfocar(), 0);
      else if (productos.length === 0) setTimeout(() => buscaPerfume.enfocar(), 0);
    }
    function usarNuevo(nombre: string) {
      clienteId = null;
      nuevoCliente = { nombre, telefono: "" };
      nombreNuevo.value = nombre;
      telNuevo.value = "";
      marcarSucio();
      pintarCliente();
      setTimeout(() => telNuevo.focus(), 0);
    }
    function pintarCliente() {
      const c = clienteDe(clienteId);
      campoCliente.hidden = !!c || !!nuevoCliente;
      cajaNuevo.hidden = !nuevoCliente;
      tarjetaCliente.hidden = !c;
      if (c) {
        const otras = lista.filter((x) => x.clienteId === c.id && x.id !== base.id).length;
        vaciar(
          tarjetaCliente,
          h("div", null, h("p", { clase: "renglon-titulo" }, c.nombre), h("p", { clase: "renglon-detalle" }, [c.telefono ?? "sin WhatsApp", `cliente #${c.numeroCliente}`, otras ? `${otras} ${otras === 1 ? "cotización más" : "cotizaciones más"}` : null].filter(Boolean).join(" · "))),
          h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => usarCliente(null) } }, "Cambiar"),
        );
      }
    }

    // ------------------------------------------------ perfumes
    const descuento = h("input", { type: "number", inputmode: "decimal", min: 0, max: 90, step: "1", value: base.descuentoPct ? String(base.descuentoPct) : "", placeholder: "0" });
    const aplicarDescuento = h(
      "button",
      {
        type: "button",
        clase: "boton boton-fantasma boton-chico",
        al: {
          click: () => {
            const d = leerO(descuento.value, 0);
            for (const p of productos) p.precio = precioConDescuento(p.precioLista, d);
            marcarSucio();
            pintarProductos();
          },
        },
      },
      "Aplicar a todos",
    );
    descuento.addEventListener("input", marcarSucio);

    function agregarPerfume(d: PresentacionElegible) {
      const ya = productos.find((p) => p.presentacionId === d.presentacionId);
      if (ya) ya.cantidad = Math.min(99, ya.cantidad + 1);
      else productos.push(renglonDe(d, leerO(descuento.value, 0)));
      marcarSucio();
      pintarProductos();
    }

    // perfume que no está en el catálogo: se da de alta aquí mismo y entra a la cotización
    const alta = h("div", { clase: "compra-alta pv-alta", hidden: true });
    const cerrarAlta = () => { alta.hidden = true; vaciar(alta); };
    function abrirAlta(texto: string) {
      vaciar(
        alta,
        formularioAltaPerfume(texto, {
          ayuda: "Se guarda en el catálogo y se agrega a esta cotización. Las notas y otros tamaños se los pones después en Catálogo.",
          boton: "Dar de alta y agregar",
          alGuardar: (d) => { cerrarAlta(); agregarPerfume(d); },
          alCancelar: cerrarAlta,
          alSesionVencida,
        }),
      );
      alta.hidden = false;
      buscaPerfume.elegir(null);
      buscaPerfume.entrada.value = "";
      setTimeout(() => alta.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
    }

    const buscaPerfume = crearBuscador<PresentacionElegible>({
      placeholder: "Busca un perfume para agregarlo…",
      fuente: () => opcionesDePerfume(estado.perfumes),
      foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
      limite: 60,
      sinResultados: "No está en el catálogo.",
      extra: (texto) =>
        texto.trim().length >= 2 ? { titulo: `Dar de alta «${texto.trim()}»`, detalle: "¿No está en el catálogo? Agrégalo aquí mismo", al: () => abrirAlta(texto) } : null,
      alElegir: (o) => {
        if (!o) return;
        agregarPerfume(o.dato);
        buscaPerfume.elegir(null);
        buscaPerfume.entrada.value = "";
        setTimeout(() => buscaPerfume.enfocar(), 0);
      },
    });
    const botonAlta = h("button", { type: "button", clase: "boton boton-fantasma pv-boton-alta", al: { click: () => abrirAlta(buscaPerfume.entrada.value) } }, "＋ Perfume nuevo");
    const productosCaja = h("div", { clase: "pv-productos" });
    const campoProductos = h(
      "div",
      { clase: "campo", dataset: { campo: "productos" } },
      h("div", { clase: "pv-busca-perfume" }, buscaPerfume.elemento, botonAlta),
      h("p", { clase: "campo-error", role: "alert" }),
    );

    function pintarProductos() {
      const bajos = new Set(bajoCosto(productos));
      vaciar(
        productosCaja,
        ...(productos.length === 0
          ? [h("p", { clase: "pv-productos-vacio" }, "Todavía no agregas perfumes. Búscalos arriba (o da de alta uno nuevo): cada uno entra con el precio de la página y lo puedes cambiar.")]
          : productos.map((p, i) => {
              const precio = h("input", { type: "number", inputmode: "decimal", min: 0, step: "10", value: String(p.precio), "aria-label": `Precio de ${p.descripcion}` });
              const cantidad = h("span", { clase: "pv-cantidad-num" }, String(p.cantidad));
              const piezas = textoPiezas(p.presentacionId, p.cantidad);
              const ganancia = h("span", { clase: "pv-producto-ganancia" });
              const pintarGanancia = () => {
                if (p.costo === null || !Number.isFinite(p.precio)) {
                  ganancia.textContent = p.costo === null ? "sin costo registrado" : "";
                  ganancia.className = "pv-producto-ganancia";
                  return;
                }
                const g = p.precio - p.costo;
                ganancia.textContent = g >= 0 ? `ganas ${fmtPesos(g)}${p.cantidad > 1 ? " c/u" : ""}` : `pierdes ${fmtPesos(-g)}`;
                ganancia.className = `pv-producto-ganancia ${g < 0 ? "pv-pierdes" : "pv-ganas"}`;
              };
              pintarGanancia();
              precio.addEventListener("input", () => {
                p.precio = leer(precio.value);
                marcarSucio();
                pintarGanancia();
                renglonEl.classList.toggle("pv-bajo-costo", p.costo !== null && p.precio < p.costo);
                pintarCuenta();
              });
              const cambiar = (d: number) => {
                p.cantidad = Math.max(1, Math.min(99, p.cantidad + d));
                cantidad.textContent = String(p.cantidad);
                marcarSucio();
                pintarProductos();
              };
              const foto = perfumeDe(p.presentacionId)?.perfume.imagenUrl ?? null;
              const renglonEl = h(
                "div",
                { clase: `pv-producto${bajos.has(i) ? " pv-bajo-costo" : ""}`, dataset: { campo: `producto-${i}` } },
                miniatura(foto, "", "mini pv-producto-foto"),
                h(
                  "div",
                  { clase: "pv-producto-texto" },
                  h("p", { clase: "pv-producto-nombre" }, p.descripcion),
                  h(
                    "p",
                    { clase: "pv-producto-datos" },
                    `Página ${fmtPesos(p.precioLista)}${p.costo !== null ? ` · costo ${fmtPesos(p.costo)}` : ""}`,
                    piezas.texto ? h("span", { clase: piezas.falta ? "pv-falta" : "pv-hay" }, ` · ${piezas.texto}`) : null,
                  ),
                  ganancia,
                  h("p", { clase: "campo-error", role: "alert" }),
                ),
                h("label", { clase: "pv-producto-precio" }, h("span", null, "Le das a"), precio),
                h(
                  "div",
                  { clase: "pv-cantidad", role: "group", "aria-label": "Piezas" },
                  h("button", { type: "button", "aria-label": "Una menos", disabled: p.cantidad <= 1, al: { click: () => cambiar(-1) } }, "−"),
                  cantidad,
                  h("button", { type: "button", "aria-label": "Una más", al: { click: () => cambiar(1) } }, "+"),
                ),
                h(
                  "button",
                  { type: "button", clase: "pv-quitar", "aria-label": `Quitar ${p.descripcion}`, title: "Quitar", al: { click: () => { productos.splice(i, 1); marcarSucio(); pintarProductos(); } } },
                  "×",
                ),
              );
              return renglonEl;
            })),
      );
      pintarCuenta();
    }

    // ------------------------------------------------ la cuenta
    const anticipoPct = h("input", { type: "number", inputmode: "decimal", min: 0, max: 100, step: "5", value: String(base.anticipoPct) });
    const vigencia = h("input", { type: "date", value: base.vigencia ?? "" });
    const entrega = h("input", { type: "date", value: base.entregaEstimada ?? "" });
    const notas = h("textarea", { rows: 2, maxlength: 500, placeholder: "Solo para ti (no se le manda)" });
    notas.value = base.notas ?? "";
    [vigencia, entrega, notas].forEach((x) => x.addEventListener("input", marcarSucio));
    anticipoPct.addEventListener("input", () => { marcarSucio(); pintarCuenta(); });
    const cifras = h("dl", { clase: "pv-cuenta" });
    const anticipoTexto = h("p", { clase: "campo-ayuda" });

    function pintarCuenta() {
      const t = totales(productos);
      const fila = (k: string, v: string, clase = "") => h("div", { clase }, h("dt", null, k), h("dd", null, v));
      vaciar(
        cifras,
        ...nodos(
        fila("Perfumes", `${t.piezas} ${t.piezas === 1 ? "pieza" : "piezas"}`),
        t.ahorro > 0 ? fila("En la página", fmtPesos(t.lista), "pv-tachado") : null,
        t.ahorro > 0 ? fila("Se ahorra", fmtPesos(t.ahorro)) : null,
        fila("Le cobras", fmtPesos(t.total), "pv-cuenta-total"),
        t.ganancia !== null ? fila(t.sinCosto ? "Ganas (de los que tienen costo)" : "Ganas", fmtPesos(t.ganancia), t.ganancia < 0 ? "pv-pierdes" : "pv-ganas") : null,
        ),
      );
      const a = anticipoDe(t.total, leerO(anticipoPct.value, 0));
      anticipoTexto.textContent = a > 0 ? `Anticipo ${fmtPesos(a)} · al entregar ${fmtPesos(Math.max(0, t.total - a))}` : "Sin anticipo";
    }

    const nuevo = original === null;
    const botonGuardar = h("button", { type: "submit", clase: "boton boton-primario boton-grande" }, nuevo ? "Guardar cotización" : "Guardar cambios");

    const form: HTMLFormElement = h(
      "form",
      { clase: "pv-form", novalidate: true },
      h(
        "div",
        { clase: "pv-form-datos" },
        h("section", { clase: "panel" }, h("h2", { clase: "panel-titulo" }, "¿Para quién?"), tarjetaCliente, campoCliente, cajaNuevo),
        h(
          "section",
          { clase: "panel" },
          h("div", { clase: "pv-titulo-con-accion" }, h("h2", { clase: "panel-titulo" }, "Perfumes y precios"), h("div", { clase: "pv-descuento", dataset: { campo: "descuentoPct" } }, h("label", null, "Descuento %", descuento), aplicarDescuento)),
          campoProductos,
          alta,
          productosCaja,
        ),
      ),
      h(
        "aside",
        { clase: "panel pv-form-cuenta" },
        h("h2", { clase: "panel-titulo" }, "La cuenta"),
        cifras,
        h(
          "div",
          { clase: "campos-2" },
          h("div", { clase: "campo", dataset: { campo: "anticipoPct" } }, h("label", { for: "pv-anticipo" }, "Anticipo %"), anticipoPct, anticipoTexto, h("p", { clase: "campo-error", role: "alert" })),
          campo("Precios válidos hasta", vigencia, { nombre: "vigencia" }),
        ),
        campo("Entrega aprox.", entrega, { nombre: "entregaEstimada", ayuda: "Si hay que pedirlos al proveedor" }),
        campo("Notas", notas, { nombre: "notas" }),
        h("div", { clase: "pv-form-pie" }, botonCancelar(nuevo ? "#/preventa" : `#/preventa/${original.id}`), botonGuardar),
      ),
    );
    anticipoPct.id = "pv-anticipo";

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const datos: CotizacionEditable = {
        id: base.id,
        clienteId: clienteId ?? (nuevoCliente ? -1 : null),
        descuentoPct: leerO(descuento.value, 0),
        anticipoPct: leerO(anticipoPct.value, 0),
        vigencia: vigencia.value || null,
        entregaEstimada: entrega.value || null,
        notas: notas.value,
        productos,
      };
      const problemas = validarCotizacion(datos);
      if (nuevoCliente && nuevoCliente.nombre.trim().length < 2) problemas.unshift({ campo: "cliente-nombre", mensaje: "Escribe su nombre." });
      marcarErrores(form, problemas);
      if (problemas.length) return;
      void conBotonOcupado(botonGuardar, "Guardando…", async () => {
        try {
          // cliente nuevo: se da de alta primero (así queda su cuenta)
          if (nuevoCliente) {
            const id = await servicios.ventas.guardarCliente({ nombre: nuevoCliente.nombre, telefono: nuevoCliente.telefono, direccion: "", ciudad: "", canalId: null });
            clienteId = id;
            nuevoCliente = null;
            await recargarClientes().catch(() => {});
            pintarCliente();
          }
          const id = await servicios.preventa.guardar({ ...datos, clienteId });
          recordar(datos);
          estado.sucio = false;
          avisar(nuevo ? `Cotización #${id} guardada. Ahora mándasela.` : "Cambios guardados.", "exito");
          navegar(`#/preventa/${id}`);
        } catch (err) {
          if (err instanceof ErrorDeValidacion) {
            // los errores del alta de cliente usan nombre/telefono
            marcarErrores(form, err.problemas.map((p) => (p.campo === "nombre" ? { ...p, campo: "cliente-nombre" } : p.campo === "telefono" ? { ...p, campo: "cliente-telefono" } : p)));
          } else fallo(err);
        }
      });
    });

    pintarCliente();
    pintarProductos();
    vaciar(
      raiz,
      enlaceVolver(nuevo ? "#/preventa" : `#/preventa/${original.id}`),
      h(
        "header",
        { clase: "vista-cabecera" },
        h("div", null, h("h1", null, nuevo ? "Nueva cotización" : `Editar cotización #${original.id}`), h("p", { clase: "vista-sub" }, "Tu costo y tu ganancia no se le mandan al cliente.")),
      ),
      form,
    );
    if (nuevo && clienteId === null) setTimeout(() => buscaCliente.enfocar(), 0);
  }

  // ================================================================ detalle
  function pintarDetalle(c: Cotizacion) {
    const cliente = clienteDe(c.clienteId);
    const nombre = cliente?.nombre ?? nombreDe(c.clienteId);
    const t = totales(c.productos);
    const siguiente = siguienteEstado(c.estado);
    const falta = saldo(c);
    const yaPagado = pagado(c);
    const anticipo = anticipoDe(t.total, c.anticipoPct);
    const terminado = c.estado === "entregada" || c.estado === "cancelada";
    const cajaPaso = h("section", { clase: "panel pv-paso-caja" });

    // ------------------------------------------------ rifas de botellas y de body mist: un boleto por pieza
    const abiertas = rifas ? rifasAbiertas(rifas) : SIN_RIFAS_ABIERTAS;
    /** Las piezas en el mismo orden en que se registran sus ventas (c.pedidos). */
    const piezas = ventasDeEntrega(c, null).map((v) => ({ esDecant: false, esBodyMist: v.presentacionId !== null && esPresentacionBodyMist(v.presentacionId) }));
    const rifasDeLaCompra = rifasQueTocan(abiertas, piezas);
    const deCompra = rifas ? boletosDeCompra(rifas, c.pedidos) : { boletos: [], sinBoleto: [] as number[] };
    const sinRifa = casillaSinRifa(() => {});
    const boletosTexto = (n: number) => (n === 1 ? "1 boleto" : `${n} boletos`);
    const avisosRifaEntrega = () => rifasDeLaCompra.map(({ rifa: rifaAbierta, libres, libresEnTotal, siguiente }) => {
      if (libres === 0) return h("p", { clase: "rifa-aviso alerta" }, `🎟️ La ${rifaAbierta.nombre} ya está llena: sortéala en Rifas y abre la siguiente.`);
      const n = piezas.filter((p) => rifaQueToca(abiertas, p)?.rifa === rifaAbierta).length;
      return h(
        "p",
        { clase: `rifa-aviso${n > libresEnTotal ? " alerta" : ""}` },
        `🎟️ ${rifaAbierta.nombre} abierta (${rifaAbierta.premio}): al entregar, ${nombre} entra con ${boletosTexto(n)}` +
          (n > 1 ? ` (uno por ${rifaAbierta.automatica === "body_mist" ? "body mist" : "perfume"})` : "") +
          `. Quedan ${libres} de ${rifaAbierta.boletos}.` +
          (n > libresEnTotal ? ` Solo alcanzan ${libresEnTotal}: sortéala y abre la siguiente para darle los demás.` : n > libres && siguiente ? ` Los demás entran a la ${siguiente.nombre}.` : "") +
          (cliente && !cliente.telefono ? " No tiene WhatsApp guardado: agrégalo en Clientes para avisarle si gana." : ""),
      );
    });
    const conPieza = (pedidoIds: number[], todos: number[]) =>
      pedidoIds.flatMap((pedidoId) => {
        const pieza = piezas[todos.indexOf(pedidoId)];
        return pieza ? [{ ...pieza, pedidoId }] : [];
      });
    /** Un boleto por cada venta (pieza) que todavía no tiene, cada una en su rifa. `todos`: las ventas de la cotización, en orden. */
    async function darBoletos(pedidoIds: number[], todos: number[]) {
      try {
        const ventas = conPieza(pedidoIds, todos);
        for (const ids of ventasPorRifa(abiertas, ventas)) {
          const rifa = rifaQueToca(abiertas, ventas.find((v) => v.pedidoId === ids[0])!)!.rifa;
          const r = await servicios.rifas.boletosPorVentasAnteriores(ids);
          if (r.dados > 0) avisar(`🎟️ ${nombre} entró a la ${r.rifas.join(" y a la ")} con ${boletosTexto(r.dados)}.`, "exito");
          if (r.sinLugar > 0) avisar(`La ${rifa.nombre} se llenó: ${r.sinLugar === 1 ? "faltó 1 boleto" : `faltaron ${r.sinLugar} boletos`}. Sortéala, abre la siguiente y dáselos desde aquí.`, "error");
        }
      } catch (e) {
        avisar(`Las ventas quedaron, pero no se dieron los boletos: ${mensajeDe(e)}. Vuelve a abrir la cotización para dárselos.`, "error");
      }
    }

    // ------------------------------------------------ pasos
    const pasos = FLUJO.map((e: EstadoCotizacion) => {
      const cuando = [...c.eventos].reverse().find((x) => x.estado === e);
      // si lo entregaste directo, "Pedida" y "Llegó" no se marcan
      const hecho = c.estado !== "cancelada" && ESTADOS[e].orden <= ESTADOS[c.estado].orden && (e === c.estado || e === "cotizada" || !!cuando);
      return h(
        "li",
        { clase: `pv-paso${hecho ? " hecho" : ""}${e === c.estado ? " actual" : ""}` },
        h("span", { clase: "pv-paso-punto", "aria-hidden": "true" }),
        h("span", { clase: "pv-paso-nombre" }, ESTADOS[e].corto),
        cuando && hecho ? h("span", { clase: "pv-paso-fecha" }, fmtDia(cuando.creadoEn)) : null,
      );
    });

    async function mover(nuevoEstado: EstadoCotizacion, boton: HTMLButtonElement, extra: { entregaEstimada?: string | null } = {}) {
      try {
        await conBotonOcupado(boton, "Guardando…", () => servicios.preventa.cambiarEstado(c, { estado: nuevoEstado, ...extra }));
        avisar(nuevoEstado === c.estado ? "Guardado." : `Ahora: ${ESTADOS[nuevoEstado].nombre}.`, "exito");
        await refrescar();
      } catch (e) {
        if (e instanceof ErrorDeValidacion) avisar(e.problemas[0]?.mensaje ?? "Revisa los datos.", "error");
        else fallo(e);
      }
    }

    async function entregar(boton: HTMLButtonElement) {
      const ventas = ventasDeEntrega(c, c.pagos.at(-1)?.forma ?? null);
      const fiadas = ventas.filter((v) => v.pagoInicial === "fiado").length;
      const ok = await confirmar({
        titulo: `¿Entregar a ${nombre}?`,
        texto:
          `Se registran ${ventas.length} ${ventas.length === 1 ? "venta" : "ventas"} en Pedidos (y se descuentan del inventario).` +
          (falta > 0 ? ` Queda debiendo ${fmtPesos(falta)}: ${fiadas === 1 ? "1 perfume pasa" : `${fiadas} perfumes pasan`} a «Me deben».` : " Ya está pagado completo."),
        aceptar: falta > 0 ? "Entregar fiado" : "Entregar",
      });
      if (!ok) return;
      try {
        const conBoleto = rifasDeLaCompra.length > 0 && !sinRifa.marcada();
        const ids = await conBotonOcupado(boton, "Registrando ventas…", () => servicios.preventa.entregar(c));
        const n = ids.length;
        avisar(`Entregada. ${n} ${n === 1 ? "venta registrada" : "ventas registradas"} en Pedidos.`, "exito");
        // un boleto por cada perfume
        if (conBoleto) await darBoletos(ids, ids);
        else if (sinRifa.marcada()) await recordarSinRifa(ids);
      } catch (e) {
        if (e instanceof ErrorDeValidacion) avisar(e.problemas[0]?.mensaje ?? "Revisa los datos.", "error");
        else fallo(e);
        avisar("Si se registraron algunas ventas, quedaron guardadas: vuelve a tocar «Entregar» para seguir con las que faltan.", "info");
      }
      await refrescar();
    }

    /** Ya entregada: sus boletos (uno por perfume) y, si le faltan, el botón para dárselos. */
    function rifaDeEntregada(): HTMLElement | null {
      const tiene = deCompra.boletos;
      // solo las piezas que tienen una rifa abierta con lugar
      const faltan = conPieza(deCompra.sinBoleto.filter((id) => !sinParticipar.has(id)), c.pedidos).filter((v) => (rifaQueToca(abiertas, v)?.libres ?? 0) > 0);
      if (tiene.length === 0 && faltan.length === 0) return null;
      const lineas: (Node | null)[] = [];
      if (tiene.length) {
        for (const r of new Set(tiene.map((x) => x.rifa))) {
          const suyos = tiene.filter((x) => x.rifa === r);
          const numeros = suyos.map((x) => fmtNumero(x.boleto.numero, r?.boletos ?? 100)).join(", ");
          lineas.push(
            h("p", { clase: "rifa-aviso" }, `🎟️ Tiene ${boletosTexto(suyos.length)} en la ${r?.nombre ?? "rifa"}: ${numeros}${r && r.estado !== "abierta" ? " (ya se sorteó)" : ""}.`),
          );
        }
      }
      if (faltan.length) {
        lineas.push(
          tiene.length ? null : h("p", { clase: "rifa-aviso" }, `🎟️ Hay ${[...new Set(faltan.map((v) => rifaQueToca(abiertas, v)!.rifa.nombre))].join(" y ")} abierta y ${nombre} todavía no tiene boletos por esta compra.`),
          h(
            "div",
            { clase: "pv-acciones" },
            h(
              "button",
              {
                type: "button",
                clase: "boton boton-primario",
                al: {
                  click: async (e) => {
                    await conBotonOcupado(e.currentTarget as HTMLButtonElement, "Dando boletos…", () => darBoletos(faltan.map((v) => v.pedidoId), c.pedidos));
                    await refrescar();
                  },
                },
              },
              tiene.length
                ? `Darle ${faltan.length === 1 ? "el boleto que falta" : `los ${faltan.length} boletos que faltan`}`
                : `Darle sus boletos (${faltan.length}, uno por perfume)`,
            ),
          ),
        );
      }
      return h("div", { clase: "pv-rifa-entregada" }, ...nodos(...lineas));
    }

    // ------------------------------------------------ siguiente paso
    if (!terminado && siguiente) {
      const boton = h("button", { type: "button", clase: "boton boton-primario boton-grande" }, ACCION_PARA[siguiente] ?? ESTADOS[siguiente].nombre);
      const ayuda = h("p", { clase: "panel-ayuda" });
      const entrega = h("input", { type: "date", value: c.entregaEstimada ?? "" });
      let conFecha = false;
      if (siguiente === "anticipo" && anticipoPendiente(c) > 0) {
        ayuda.textContent = `Registra abajo el anticipo de ${fmtPesos(anticipoPendiente(c))}: al guardarlo pasa solo a «Anticipo».`;
        boton.addEventListener("click", () => {
          const m = raiz.querySelector<HTMLInputElement>(".pv-pago-monto");
          m?.scrollIntoView({ block: "center", behavior: "smooth" });
          m?.focus();
        });
      } else if (siguiente === "entregada") {
        ayuda.textContent = falta > 0 ? `Todavía debe ${fmtPesos(falta)}. Regístralo abajo antes, o entrégalo fiado.` : "Ya está pagado completo.";
        boton.addEventListener("click", () => void entregar(boton));
      } else {
        conFecha = siguiente === "pedida";
        if (siguiente === "aceptada") ayuda.textContent = anticipo > 0 ? `Después le pides el anticipo de ${fmtPesos(anticipo)}.` : "Sin anticipo.";
        if (siguiente === "pedida") ayuda.textContent = "Cuando se los pidas a tu proveedor (Sublime, Cazanova, Magna…). Si ya los tienes, entrégalos directo.";
        if (siguiente === "recibida") ayuda.textContent = "Cuando ya los tengas en tus manos.";
        boton.addEventListener("click", () => void mover(siguiente, boton, conFecha ? { entregaEstimada: entrega.value || null } : {}));
      }
      const directo =
        puedeEntregar(c) && siguiente !== "entregada"
          ? h("button", { type: "button", clase: "boton boton-fantasma", al: { click: (e) => void entregar(e.currentTarget as HTMLButtonElement) } }, "Ya los tengo: entregar")
          : null;
      vaciar(
        cajaPaso,
        ...nodos(
          h("h2", { clase: "panel-titulo" }, "Siguiente paso"),
          conFecha ? campo("Llegan aprox.", entrega, { nombre: "entregaEstimada" }) : null,
          h("div", { clase: "pv-acciones" }, boton, directo),
          ayuda,
          ...(puedeEntregar(c) ? avisosRifaEntrega() : []),
          puedeEntregar(c) && rifasDeLaCompra.length ? sinRifa.elemento : null,
        ),
      );
    } else {
      vaciar(
        cajaPaso,
        ...nodos(
        h("h2", { clase: "panel-titulo" }, c.estado === "entregada" ? "Entregada ✓" : "Cancelada"),
        c.estado === "entregada"
          ? h(
              "p",
              { clase: "panel-ayuda" },
              `Se registró como ${c.pedidos.length} ${c.pedidos.length === 1 ? "venta" : "ventas"}: `,
              ...c.pedidos.flatMap((id, i) => [i ? ", " : "", h("a", { href: `#/pedidos/${id}` }, `#${id}`)]),
              ". Si quedó saldo, lo cobras desde «Me deben».",
            )
          : h("p", { clase: "panel-ayuda" }, yaPagado > 0 ? `Te dio ${fmtPesos(yaPagado)} de anticipo: decide si se lo regresas o queda a cuenta.` : "Sin pagos."),
        c.estado === "entregada" ? rifaDeEntregada() : null,
        c.estado === "cancelada"
          ? h("div", { clase: "pv-acciones" }, h("button", { type: "button", clase: "boton boton-fantasma", al: { click: (e) => void mover("cotizada", e.currentTarget as HTMLButtonElement) } }, "Reabrir"))
          : null,
        ),
      );
    }

    // ------------------------------------------------ imagen para el cliente (sin costos ni ganancias)
    const botonImagen = (clase: string) =>
      h(
        "button",
        {
          type: "button",
          clase,
          al: {
            click: (e) =>
              void conBotonOcupado(e.currentTarget as HTMLButtonElement, "Preparando…", () =>
                abrirImagenCotizacion(
                  hojaCotizacion(c, nombre),
                  c.productos.map((p) => perfumeDe(p.presentacionId)?.perfume.imagenUrl ?? null),
                  `cotizacion-${c.id}-${nombre.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
                ),
              ),
          },
        },
        "Imagen para el cliente",
      );

    // ------------------------------------------------ mensaje para el cliente
    const mensaje = mensajeDeEstado(c, nombre);
    const wa = mensaje ? enlaceWhatsApp(cliente?.telefono ?? null, mensaje) : null;
    const cajaMensaje = mensaje
      ? h(
          "section",
          { clase: "panel pv-mensaje" },
          h("h2", { clase: "panel-titulo" }, c.estado === "cotizada" ? "Mándale la cotización" : "Avísale"),
          h("pre", { clase: "pv-mensaje-texto" }, mensaje),
          h(
            "div",
            { clase: "pv-acciones" },
            wa
              ? h("a", { clase: "boton boton-primario boton-con-icono", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Mandar por WhatsApp")
              : h("a", { clase: "boton boton-fantasma", href: `#/clientes/${c.clienteId}` }, "Agregar su WhatsApp"),
            h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void copiar(mensaje) } }, "Copiar texto"),
            c.estado === "cotizada" ? botonImagen("boton boton-fantasma") : null,
          ),
        )
      : null;

    // ------------------------------------------------ pagos
    const monto = h("input", { type: "number", inputmode: "decimal", min: 0, step: "10", clase: "pv-pago-monto", value: String(anticipoPendiente(c) || falta || "") });
    const forma = selector(Object.entries(FORMAS).map(([valor, texto]) => ({ valor, texto })), c.pagos.at(-1)?.forma ?? "efectivo", () => {});
    const nota = h("input", { type: "text", maxlength: 200, placeholder: "Opcional" });
    const botonPago = h("button", { type: "submit", clase: "boton boton-primario" }, "Registrar pago");
    const formPago: HTMLFormElement = h(
      "form",
      { clase: "pv-pago-form", novalidate: true },
      h("div", { clase: "campos-3" }, campo(anticipoPendiente(c) > 0 ? "Anticipo" : "Abono", monto, { nombre: "monto" }), campo("Forma", forma), campo("Nota", nota, { nombre: "nota" })),
      h("div", { clase: "pv-acciones" }, botonPago),
    );
    formPago.addEventListener("submit", (e) => {
      e.preventDefault();
      marcarErrores(formPago, []);
      void conBotonOcupado(botonPago, "Guardando…", async () => {
        try {
          const quedo = await servicios.preventa.registrarPago(c, leer(monto.value), forma.value as FormaPagoPreventa, nota.value);
          avisar(quedo !== c.estado ? `Pago registrado. Ahora: ${ESTADOS[quedo].nombre}.` : "Pago registrado.", "exito");
          await refrescar();
        } catch (err) {
          if (err instanceof ErrorDeValidacion) marcarErrores(formPago, err.problemas);
          else fallo(err);
        }
      });
    });

    const cajaDinero = h(
      "section",
      { clase: "panel pv-dinero" },
      h("h2", { clase: "panel-titulo" }, "Pagos"),
      h(
        "dl",
        { clase: "pv-cifras" },
        h("div", null, h("dt", null, "Total"), h("dd", null, fmtPesos(t.total))),
        h("div", null, h("dt", null, `Anticipo ${c.anticipoPct} %`), h("dd", null, fmtPesos(anticipo))),
        h("div", null, h("dt", null, "Pagado"), h("dd", null, fmtPesos(yaPagado))),
        h("div", { clase: falta > 0 ? "pv-debe" : "pv-al-corriente" }, h("dt", null, c.estado === "entregada" && falta > 0 ? "En «Me deben»" : "Falta"), h("dd", null, fmtPesos(falta))),
      ),
      c.pagos.length
        ? h(
            "ul",
            { clase: "pv-pagos" },
            c.pagos.map((p) =>
              h(
                "li",
                null,
                h("span", null, h("strong", null, fmtPesos(p.monto)), ` · ${FORMAS[p.forma] ?? p.forma}${p.nota ? ` · ${p.nota}` : ""}`),
                h("span", { clase: "pv-pago-fecha" }, fechaHora.format(new Date(p.creadoEn))),
                terminado
                  ? null
                  : h(
                      "button",
                      {
                        type: "button",
                        clase: "pv-quitar",
                        title: "Borrar pago",
                        "aria-label": `Borrar pago de ${fmtPesos(p.monto)}`,
                        al: {
                          click: async () => {
                            if (!(await confirmar({ titulo: "¿Borrar este pago?", texto: `${fmtPesos(p.monto)} del ${fechaHora.format(new Date(p.creadoEn))}.`, aceptar: "Borrar", peligro: true }))) return;
                            try {
                              await servicios.preventa.borrarPago(p.id);
                              avisar("Pago borrado.", "exito");
                              await refrescar();
                            } catch (err) {
                              fallo(err);
                            }
                          },
                        },
                      },
                      "×",
                    ),
              ),
            ),
          )
        : null,
      !terminado && falta > 0 ? formPago : null,
    );

    // ------------------------------------------------ perfumes
    const cajaProductos = h(
      "section",
      { clase: "panel" },
      h("h2", { clase: "panel-titulo" }, `Perfumes (${t.piezas})`),
      h(
        "ul",
        { clase: "pv-productos-lista" },
        c.productos.map((p) => {
          const piezas = terminado ? { texto: "", falta: false } : textoPiezas(p.presentacionId, p.cantidad);
          return h(
            "li",
            null,
            miniatura(perfumeDe(p.presentacionId)?.perfume.imagenUrl ?? null, "", "mini pv-producto-foto"),
            h(
              "span",
              { clase: "pv-producto-texto" },
              h("span", { clase: "pv-producto-nombre" }, `${p.cantidad > 1 ? `${p.cantidad} × ` : ""}${p.descripcion}`),
              h(
                "span",
                { clase: "pv-producto-datos" },
                p.precioLista > p.precio ? `página ${fmtPesos(p.precioLista)}` : "precio de página",
                p.costo !== null ? ` · ganas ${fmtPesos((p.precio - p.costo) * p.cantidad)}` : "",
                piezas.texto ? h("span", { clase: piezas.falta ? "pv-falta" : "pv-hay" }, ` · ${piezas.texto}`) : null,
              ),
            ),
            h("span", { clase: "pv-producto-precio-fijo" }, fmtPesos(p.precio * p.cantidad)),
          );
        }),
      ),
      h(
        "dl",
        { clase: "pv-cuenta" },
        t.ahorro > 0 ? h("div", { clase: "pv-tachado" }, h("dt", null, "En la página"), h("dd", null, fmtPesos(t.lista))) : null,
        h("div", { clase: "pv-cuenta-total" }, h("dt", null, "Le cobras"), h("dd", null, fmtPesos(t.total))),
        t.ganancia !== null ? h("div", { clase: t.ganancia < 0 ? "pv-pierdes" : "pv-ganas" }, h("dt", null, "Ganas"), h("dd", null, fmtPesos(t.ganancia))) : null,
      ),
      c.notas ? h("p", { clase: "pv-notas" }, c.notas) : null,
    );

    // ------------------------------------------------ más acciones
    const mas = h(
      "div",
      { clase: "pv-mas" },
      esEditable(c) ? h("a", { clase: "boton boton-fantasma boton-chico", href: `#/preventa/${c.id}/editar` }, "Editar precios") : null,
      c.estado !== "cotizada" || !mensaje ? botonImagen("boton boton-fantasma boton-chico") : null,
      h("a", { clase: "boton boton-fantasma boton-chico", href: `#/preventa/nueva?desde=${c.id}` }, "Misma lista a otra persona"),
      !terminado
        ? h(
            "button",
            {
              type: "button",
              clase: "boton boton-fantasma boton-chico",
              al: {
                click: async (e) => {
                  const b = e.currentTarget as HTMLButtonElement;
                  if (!(await confirmar({ titulo: "¿Cancelar?", texto: yaPagado > 0 ? `Ya te dio ${fmtPesos(yaPagado)}. Los pagos se quedan anotados.` : "La puedes reabrir después.", aceptar: "Cancelar cotización", peligro: true }))) return;
                  void mover("cancelada", b);
                },
              },
            },
            "Cancelar",
          )
        : null,
      c.pagos.length === 0 && c.pedidos.length === 0
        ? h(
            "button",
            {
              type: "button",
              clase: "boton boton-fantasma boton-chico pv-borrar",
              al: {
                click: async () => {
                  if (!(await confirmar({ titulo: `¿Borrar la cotización #${c.id}?`, texto: "Se borra para siempre.", aceptar: "Borrar", peligro: true }))) return;
                  try {
                    await servicios.preventa.borrar(c.id);
                    avisar("Cotización borrada.", "exito");
                    navegar("#/preventa");
                  } catch (err) {
                    fallo(err);
                  }
                },
              },
            },
            "Borrar",
          )
        : null,
    );

    vaciar(
      raiz,
      enlaceVolver("#/preventa"),
      h(
        "header",
        { clase: "vista-cabecera pv-cabecera" },
        h(
          "div",
          null,
          h("p", { clase: "renglon-marca" }, `Cotización #${c.id} · ${fechaHora.format(new Date(c.creadaEn))}`),
          h("h1", null, h("a", { href: `#/clientes/${c.clienteId}`, clase: "pv-nombre" }, nombre), " ", chipEstado(c, hoy)),
          h(
            "p",
            { clase: "vista-sub" },
            [cliente?.telefono ?? "sin WhatsApp", c.estado === "cotizada" && c.vigencia ? `${vencida(c, hoy) ? "venció" : "vale hasta"} el ${fmtDia(c.vigencia)}` : null, c.entregaEstimada && !terminado ? `entrega aprox. ${fmtDia(c.entregaEstimada)}` : null]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
        h("p", { clase: "pv-cabecera-total" }, h("span", null, "Total"), fmtPesos(t.total)),
      ),
      h("ol", { clase: `pv-pasos${c.estado === "cancelada" ? " pv-pasos-cancelada" : ""}`, "aria-label": "Avance" }, pasos),
      h("div", { clase: "pv-detalle" }, h("div", { clase: "pv-detalle-principal" }, cajaPaso, cajaMensaje, cajaDinero), h("div", { clase: "pv-detalle-lado" }, cajaProductos, mas)),
    );
  }

  return raiz;
}

/** De la ruta a la pantalla (null si no es de cotizaciones). */
export function pantallaDePreventa(ruta: string): PantallaPreventa | null {
  if (ruta === "#/preventa") return { tipo: "lista" };
  const nueva = /^#\/preventa\/nueva(?:\?(desde|cliente)=(\d+))?$/.exec(ruta);
  if (nueva) return { tipo: "nueva", desde: nueva[1] === "desde" ? Number(nueva[2]) : null, cliente: nueva[1] === "cliente" ? Number(nueva[2]) : null };
  const ver = /^#\/preventa\/(\d+)(\/editar)?$/.exec(ruta);
  if (ver) return ver[2] ? { tipo: "editar", id: Number(ver[1]) } : { tipo: "ver", id: Number(ver[1]) };
  return null;
}
