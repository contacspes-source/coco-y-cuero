/**
 * Arranque del panel y enrutador por hash (#/, #/perfume/12, #/precios).
 * Con hash no hace falta configurar nada en el servidor: siempre se
 * sirve el mismo panel/index.html.
 */
import "../estilos.css";
import "../movimiento.css";
import { esDeSesion, mensajeDe } from "../negocio/errores";
import { asegurarClientes, asegurarVentas, cargarCliente, cargarFiados, cargarPedido, estado, recargar, servicios } from "./estado";
import { avisar, cargando, confirmar, estadoDeError, h, icono, vaciar } from "./ui";
import { vistaLogin, vistaNuevaContrasena } from "./vistas/acceso";
import { vistaCatalogo } from "./vistas/catalogo";
import { vistaInicio } from "./vistas/inicio";
import { vistaFormulario } from "./vistas/formulario";
import { vistaPrecios } from "./vistas/precios";
import { vistaCliente, vistaClientes } from "./vistas/clientes";
import { vistaSeguimiento } from "./vistas/seguimiento";
import { vistaSellos } from "./vistas/sellos";
import { vistaUnirClientes } from "./vistas/unir-clientes";
import { vistaPedido, vistaPedidos } from "./vistas/pedidos";
import { vistaVenta } from "./vistas/venta";
import { vistaDeudores } from "./vistas/deudores";
import { vistaReportes } from "./vistas/reportes";
import { vistaCompras } from "./vistas/compras";
import { vistaInventario } from "./vistas/inventario";
import { vistaSurtir } from "./vistas/surtir";
import { MENU, MENU_MOVIL, estaEnBarraMovil, rutaAjuste, rutaDeInventario, type EnlaceDeMenu } from "../negocio/navegacion";
import { vistaDecants } from "./vistas/decants";
import { pestanaDeEtiquetas, vistaEtiquetas } from "./vistas/etiquetas";
import { vistaRifas } from "./vistas/rifas";
import { vistaParticipantes } from "./vistas/participantes";
import { vistaVitrina } from "./vistas/vitrina";
import { pantallaDePreventa, vistaPreventa } from "./vistas/preventa";
import { tituloDeRuta } from "../negocio/navegacion";
import "../sistema.css";
import { conectar, entrarA, iniciar, irAlScroll, numeroActual, numeroDelNavegador, recordarScroll, reemplazar, seccionDelMenu } from "./navegacion";

const raiz = document.getElementById("app")!;

// Supabase deja los datos de recuperación en el hash del enlace del
// correo. Se lee antes de que la librería lo limpie.
let enRecuperacion = /type=recovery/.test(location.hash);
// Enlace del correo vencido o ya usado: Supabase regresa con
// #error=…&error_code=otp_expired. Antes el panel mostraba el login sin
// decir nada y la persona no sabía por qué no le cambiaba la contraseña.
let enlaceVencido = /error_code=|error_description=/.test(location.hash);
if (enlaceVencido) history.replaceState(history.state, "", location.pathname + location.search);

// ------------------------------------------------------------ sesión
function mostrarLogin() {
  estado.correo = null;
  estado.sucio = false;
  raiz.classList.remove("con-marco");
  vaciar(raiz, vistaLogin((correo) => void entrar(correo)));
  if (enlaceVencido) {
    enlaceVencido = false;
    avisar("Ese enlace ya venció o ya se usó. Escribe tu correo y toca «¿Olvidaste tu contraseña?» para pedir otro.", "error");
  }
}

function sesionVencida() {
  avisar("Tu sesión terminó. Vuelve a entrar.", "error");
  void servicios.sesion.salir().finally(mostrarLogin);
}

async function entrar(correo: string) {
  estado.correo = correo;
  vaciar(raiz, cargando("Cargando catálogo…"));
  try {
    await recargar();
  } catch (e) {
    vaciar(
      raiz,
      h(
        "div",
        { clase: "vacio vacio-pantalla" },
        h("p", null, mensajeDe(e)),
        h("button", { clase: "boton boton-primario", al: { click: () => void entrar(correo) } }, "Reintentar"),
      ),
    );
    return;
  }
  // el panel abre en Inicio (antes abría en el Catálogo)
  if (!/^#\//.test(location.hash)) history.replaceState(history.state, "", "#/inicio");
  iniciar();
  pintarMarco();
  enrutar();
}

// ------------------------------------------------------------ marco
const contenido = h("main", { id: "contenido", clase: "contenido", tabindex: -1 });

/**
 * Marco del panel. En computadora: barra lateral con el menú por grupos.
 * En tableta vertical y teléfono: barra de abajo con lo de todos los
 * días y "Más", que abre el menú completo.
 */
function pintarMarco() {
  const enlace = (e: EnlaceDeMenu, clase: string, alTocar?: () => void) =>
    h("a", { href: e.ruta, clase, dataset: { ruta: e.ruta }, al: alTocar ? { click: alTocar } : undefined }, h("span", { clase: "menu-icono", "aria-hidden": "true" }, icono(e.icono)), h("span", { clase: "menu-texto" }, e.texto));
  const grupos = (alTocar?: () => void) =>
    MENU.flatMap((g): HTMLElement[] => [...(g.titulo ? [h("p", { clase: "menu-grupo" }, g.titulo)] : []), ...g.enlaces.map((e) => enlace(e, "menu-enlace", alTocar))]);

  const salir = async () => {
    if (estado.sucio && !(await confirmar({ titulo: "¿Salir sin guardar?", texto: "Tienes cambios sin guardar en este perfume.", aceptar: "Salir", peligro: true }))) return;
    await servicios.sesion.salir();
    mostrarLogin();
  };
  const marca = () =>
    h(
      "a",
      { clase: "lateral-marca", href: "#/inicio" },
      h("img", { src: "/assets/img/logo-marca.png", alt: "", width: 34, height: 34 }),
      h("span", null, "Coco & Cuero", h("small", null, "Panel")),
    );

  // menú completo para pantallas chicas (lo abre "Más")
  const hoja = h("dialog", { clase: "hoja-menu", "aria-label": "Menú" });
  const cerrarHoja = () => hoja.close();
  hoja.addEventListener("click", (e) => { if (e.target === hoja) hoja.close(); });
  vaciar(
    hoja,
    h("header", { clase: "hoja-menu-cabecera" }, h("h2", null, "Menú"), h("button", { type: "button", clase: "boton-icono", "aria-label": "Cerrar menú", al: { click: cerrarHoja } }, "×")),
    h("nav", { clase: "menu menu-hoja", "aria-label": "Todas las secciones" }, grupos(cerrarHoja)),
    h(
      "footer",
      { clase: "hoja-menu-pie" },
      h("span", { clase: "lateral-correo" }, estado.correo ?? ""),
      h("a", { href: "/", target: "_blank", rel: "noopener", clase: "boton boton-fantasma boton-chico" }, "Ver sitio"),
      h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { cerrarHoja(); void salir(); } } }, "Salir"),
    ),
  );

  raiz.classList.add("con-marco");
  vaciar(
    raiz,
    h(
      "aside",
      { clase: "lateral" },
      marca(),
      // la acción más usada, siempre a la mano
      h("a", { clase: "boton lateral-venta", href: "#/venta", dataset: { ruta: "#/venta" } }, icono("venta"), "Nueva venta"),
      h("nav", { clase: "menu", "aria-label": "Secciones" }, grupos()),
      h(
        "div",
        { clase: "lateral-pie" },
        h("a", { href: "/", target: "_blank", rel: "noopener", clase: "lateral-sitio" }, "Ver sitio", icono("externo")),
        h("span", { clase: "lateral-correo", title: estado.correo ?? "" }, estado.correo ?? ""),
        h("button", { type: "button", clase: "lateral-salir", al: { click: () => void salir() } }, icono("salir"), "Salir"),
      ),
    ),
    h("header", { clase: "cabecera-movil" }, marca()),
    contenido,
    h(
      "nav",
      { clase: "barra-movil", "aria-label": "Secciones principales" },
      enlace(MENU_MOVIL[0]!, "barra-movil-enlace"),
      enlace(MENU_MOVIL[1]!, "barra-movil-enlace"),
      h("a", { href: "#/venta", clase: "barra-movil-venta", dataset: { ruta: "#/venta" }, "aria-label": "Nueva venta" }, icono("venta")),
      enlace(MENU_MOVIL[2]!, "barra-movil-enlace"),
      h("button", { type: "button", clase: "barra-movil-enlace barra-movil-mas", al: { click: () => hoja.showModal() } }, h("span", { clase: "menu-icono", "aria-hidden": "true" }, icono("mas")), h("span", { clase: "menu-texto" }, "Más")),
    ),
    hoja,
  );
}

/**
 * Si el menú lateral tiene scroll propio (pantalla bajita) y la sección
 * activa quedó fuera de vista, lo recorre hasta mostrarla. Solo mueve el
 * menú, nunca la página.
 */
function mostrarEnlaceActivo() {
  const nav = document.querySelector<HTMLElement>(".lateral .menu");
  const activo = nav?.querySelector<HTMLElement>("a.activo");
  if (!nav || !activo || nav.scrollHeight <= nav.clientHeight + 1) return;
  const caja = nav.getBoundingClientRect();
  const a = activo.getBoundingClientRect();
  if (a.top < caja.top) nav.scrollTop -= caja.top - a.top + 12;
  else if (a.bottom > caja.bottom) nav.scrollTop += a.bottom - caja.bottom + 12;
}

// ------------------------------------------------------------ rutas
let rutaActual = "";

/**
 * Después de guardar algo: muestra el resultado en lugar de la pantalla
 * actual (no se agrega otra entrada, así "atrás" no regresa al
 * formulario ya guardado).
 */
function navegar(ruta: string) {
  estado.sucio = false;
  reemplazar(ruta);
}
conectar(() => enrutar(true));

function enrutar(forzar = false) {
  if (!estado.correo) return;
  // Precios se unió con Inventario: el enlace viejo lleva a su pestaña
  if (location.hash === "#/precios") history.replaceState(history.state, "", "#/inventario/precios");
  // Mercancía (Compras) y Alta/Baja/Cambio ahora son Ajustes de inventario
  if (/^#\/(compras\/mercancia|inventario\/(alta|baja|cambio|ajustes)(\/\d+)?)$/.test(location.hash)) {
    const r = rutaDeInventario(location.hash);
    if (r) history.replaceState(history.state, "", rutaAjuste(r.modo, r.presentacionId));
  }
  const ruta = location.hash || "#/";
  if (ruta === rutaActual && !forzar) return;
  // al salir de una pantalla se guarda hasta dónde bajaste, para volver ahí
  if (rutaActual && ruta !== rutaActual) recordarScroll();
  if (rutaActual === "#/" && ruta !== "#/") estado.posicionCatalogo = window.scrollY;
  rutaActual = ruta;
  const { nueva, scroll } = entrarA(ruta);

  const seccion = seccionDelMenu(ruta);
  document.querySelectorAll<HTMLElement>("[data-ruta]").forEach((a) => {
    const activo = a.dataset.ruta === seccion;
    a.classList.toggle("activo", activo);
    if (activo) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  document.querySelector(".barra-movil-mas")?.classList.toggle("activo", !estaEnBarraMovil(seccion));
  mostrarEnlaceActivo();

  // cada pantalla pide solo lo que usa (antes todas bajaban todos los pedidos y clientes)
  const preparar = loQueNecesita(ruta);
  if (preparar) {
    vaciar(contenido, cargando());
    preparar()
      .then(() => {
        if (rutaActual === ruta) pintarRuta(ruta, nueva, scroll);
      })
      .catch((e) => {
        if (esDeSesion(e)) {
          avisar(mensajeDe(e), "error");
          sesionVencida();
          return;
        }
        // antes la pantalla se quedaba en "Cargando…" para siempre
        if (rutaActual === ruta) vaciar(contenido, estadoDeError(mensajeDe(e), () => enrutar(true)));
      });
    return;
  }
  pintarRuta(ruta, nueva, scroll);
}

/**
 * Qué hay que traer de la base antes de pintar una ruta. null = nada
 * (la pantalla pide lo suyo o usa el catálogo que ya está cargado).
 */
function loQueNecesita(ruta: string): (() => Promise<void>) | null {
  const pedido = /^#\/pedidos\/(\d+)$/.exec(ruta);
  if (pedido) return () => cargarPedido(Number(pedido[1]));
  // la lista de pedidos se pagina en la base: no necesita nada en memoria
  if (/^#\/pedidos$/.test(ruta)) return null;
  const cliente = /^#\/clientes\/(\d+)$/.exec(ruta);
  if (cliente) return () => cargarCliente(Number(cliente[1]));
  if (ruta === "#/deudores") return cargarFiados;
  if (/^#\/(clientes|venta|pedidos\/nuevo|preventa)/.test(ruta)) return asegurarClientes;
  // estas sí recorren el historial completo (ventas por perfume, por día…)
  if (/^#\/(decants|inventario|surtir)/.test(ruta)) return asegurarVentas;
  return null;
}

function pintarRuta(ruta: string, nueva: boolean, scroll: number) {
  let vista: HTMLElement;
  const perfume = ruta.match(/^#\/perfume\/(nuevo|\d+)$/);
  const pedido = ruta.match(/^#\/pedidos\/(\d+)$/);
  const nuevoPedido = ruta.match(/^#\/pedidos\/nuevo(?:\?cliente=(\d+))?$/);
  const venta = ruta.match(/^#\/venta(?:\?cliente=(\d+))?$/);
  const cliente = ruta.match(/^#\/clientes\/(nuevo|\d+)$/);
  const unir = ruta.match(/^#\/clientes\/(\d+)\/unir(?:\?con=(\d+))?$/);
  const rifa = ruta.match(/^#\/rifas(?:\/(nueva|\d+))?$/);
  const participante = ruta.match(/^#\/rifas\/participantes(?:\/(.+))?$/);
  const preventa = pantallaDePreventa(ruta);
  const inventario = rutaDeInventario(ruta);
  const etiquetas = pestanaDeEtiquetas(ruta);
  if (ruta === "#/inicio") {
    vista = vistaInicio(sesionVencida);
  } else if (perfume) {
    vista = vistaFormulario(perfume[1]!, sesionVencida);
  } else if (ruta === "#/reportes") {
    vista = vistaReportes(sesionVencida);
  } else if (ruta === "#/compras" || ruta === "#/compras/gastos") {
    vista = vistaCompras(ruta === "#/compras" ? "resumen" : "gastos", sesionVencida);
  } else if (ruta === "#/precios/masivo") {
    vista = vistaPrecios(sesionVencida);
  } else if (inventario) {
    vista = vistaInventario(inventario.pestana, inventario.modo, inventario.presentacionId, sesionVencida);
  } else if (ruta === "#/surtir") {
    vista = vistaSurtir(sesionVencida);
  } else if (ruta === "#/decants") {
    vista = vistaDecants(sesionVencida);
  } else if (etiquetas) {
    vista = vistaEtiquetas(etiquetas, sesionVencida);
  } else if (preventa) {
    vista = vistaPreventa(preventa, navegar, sesionVencida);
  } else if (participante) {
    vista = vistaParticipantes(participante[1] ? decodeURIComponent(participante[1]) : null, sesionVencida);
  } else if (rifa) {
    vista = vistaRifas(rifa[1] === "nueva" ? "nueva" : rifa[1] ? Number(rifa[1]) : null, navegar, sesionVencida);
  } else if (/^#\/vitrina(\/(qr|precios|conteo|transferencia))?$/.test(ruta)) {
    const p = ruta.split("/")[2];
    vista = vistaVitrina(p === "qr" || p === "precios" || p === "conteo" || p === "transferencia" ? p : "pantalla", sesionVencida);
  } else if (ruta === "#/deudores") {
    vista = vistaDeudores(sesionVencida);
  } else if (venta) {
    vista = vistaVenta("venta", venta[1] ? Number(venta[1]) : null, navegar, sesionVencida);
  } else if (nuevoPedido) {
    vista = vistaVenta("pedido", nuevoPedido[1] ? Number(nuevoPedido[1]) : null, navegar, sesionVencida);
  } else if (pedido) {
    vista = vistaPedido(Number(pedido[1]), navegar, sesionVencida);
  } else if (ruta.startsWith("#/pedidos")) {
    vista = vistaPedidos(sesionVencida);
  } else if (unir) {
    vista = vistaUnirClientes(unir[1]!, unir[2], navegar, sesionVencida);
  } else if (cliente) {
    vista = vistaCliente(cliente[1]!, navegar, sesionVencida);
  } else if (ruta === "#/clientes/sellos") {
    vista = vistaSellos(sesionVencida);
  } else if (ruta === "#/clientes/seguimiento") {
    vista = vistaSeguimiento(sesionVencida);
  } else if (ruta.startsWith("#/clientes")) {
    vista = vistaClientes();
  } else {
    vista = vistaCatalogo(sesionVencida);
  }
  document.title = `${tituloDeRuta(ruta)} · Panel Coco & Cuero`;
  vaciar(contenido, vista);
  if (ruta === "#/") volverALaLista(nueva, scroll);
  else {
    estado.resaltar = null;
    // regresaste: quedas donde ibas; pantalla nueva: arriba
    irAlScroll(nueva ? 0 : scroll);
  }
}

/**
 * De regreso a la lista: si acabas de guardar un perfume, se centra en
 * él y parpadea; si no, vuelves a donde ibas.
 */
function volverALaLista(nueva: boolean, scroll: number) {
  const id = estado.resaltar;
  estado.resaltar = null;
  const renglon = id === null ? null : contenido.querySelector<HTMLElement>(`[data-perfume="${id}"]`);
  if (renglon) {
    renglon.scrollIntoView({ block: "center" });
    renglon.classList.add("recien-guardado");
    setTimeout(() => renglon.classList.remove("recien-guardado"), 2400);
  } else {
    irAlScroll(nueva ? estado.posicionCatalogo : scroll);
  }
}

/** true mientras se deshace un "atrás" para preguntar si sales sin guardar */
let deshaciendo = false;

window.addEventListener("hashchange", async () => {
  if (!/^#\//.test(location.hash)) return; // hash de Supabase, no es una ruta
  if (deshaciendo) {
    deshaciendo = false;
    return;
  }
  if (estado.sucio && location.hash !== rutaActual) {
    const destino = location.hash;
    const n = numeroDelNavegador();
    const desde = numeroActual();
    // regresa a la pantalla con cambios mientras decides
    if (n === null) {
      deshaciendo = true;
      history.back();
    } else if (n !== desde) {
      deshaciendo = true;
      history.go(desde - n);
    } else {
      history.replaceState({ n: desde }, "", rutaActual);
    }
    const salir = await confirmar({
      titulo: "¿Salir sin guardar?",
      texto: "Tienes cambios sin guardar en este perfume. Si sales, se pierden.",
      aceptar: "Salir sin guardar",
      peligro: true,
    });
    if (!salir) return;
    estado.sucio = false;
    if (n !== null && n !== desde) history.go(n - desde);
    else location.hash = destino;
    return;
  }
  enrutar();
});

window.addEventListener("beforeunload", (e) => {
  if (estado.sucio) e.preventDefault();
});

// ------------------------------------------------------------ arranque
servicios.sesion.alCambiar((evento) => {
  if (evento === "recuperar-contrasena") {
    enRecuperacion = true;
    vaciar(raiz, vistaNuevaContrasena(() => { enRecuperacion = false; void arrancar(); }));
  }
});

async function arrancar() {
  vaciar(raiz, cargando());
  try {
    // Primero la contraseña nueva: adminActual() cierra la sesión de
    // quien no es admin, y entonces ya no se podía guardar la contraseña
    // ("Auth session missing"). Al terminar, arrancar() revisa el rol.
    if (enRecuperacion && (await servicios.sesion.haySesion())) {
      vaciar(raiz, vistaNuevaContrasena(() => { enRecuperacion = false; void arrancar(); }));
      return;
    }
    enRecuperacion = false;
    const correo = await servicios.sesion.adminActual();
    if (correo) await entrar(correo);
    else mostrarLogin();
  } catch (e) {
    avisar(mensajeDe(e), "error");
    mostrarLogin();
  }
}

void arrancar();
