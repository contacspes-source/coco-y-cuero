/**
 * Arranque del panel y enrutador por hash (#/, #/perfume/12, #/precios).
 * Con hash no hace falta configurar nada en el servidor: siempre se
 * sirve el mismo panel/index.html.
 */
import "../estilos.css";
import "../movimiento.css";
import { esDeSesion, mensajeDe } from "../negocio/errores";
import { estado, recargar, recargarVentas, servicios } from "./estado";
import { avisar, cargando, confirmar, h, icono, vaciar } from "./ui";
import { vistaLogin, vistaNuevaContrasena } from "./vistas/acceso";
import { vistaCatalogo } from "./vistas/catalogo";
import { vistaFormulario } from "./vistas/formulario";
import { vistaPrecios } from "./vistas/precios";
import { vistaCliente, vistaClientes } from "./vistas/clientes";
import { vistaPedido, vistaPedidos } from "./vistas/pedidos";
import { vistaVenta } from "./vistas/venta";
import { vistaDeudores } from "./vistas/deudores";
import { vistaReportes } from "./vistas/reportes";
import { vistaCompras } from "./vistas/compras";
import { vistaInventario } from "./vistas/inventario";
import { rutaAjuste, rutaDeInventario } from "../negocio/navegacion";
import { vistaDecants } from "./vistas/decants";
import { pestanaDeEtiquetas, vistaEtiquetas } from "./vistas/etiquetas";
import { vistaRifas } from "./vistas/rifas";
import { vistaVitrina } from "./vistas/vitrina";
import { pantallaDePreventa, vistaPreventa } from "./vistas/preventa";
import { tituloDeRuta } from "../negocio/navegacion";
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
  if (!/^#\//.test(location.hash)) history.replaceState(history.state, "", "#/");
  iniciar();
  pintarMarco();
  enrutar();
}

// ------------------------------------------------------------ marco
const contenido = h("main", { id: "contenido", clase: "contenido", tabindex: -1 });

/** Menú lateral (en teléfono se vuelve una barra arriba, ver estilos.css). */
function pintarMarco() {
  const enlace = (ruta: string, texto: string, nombreIcono: string) =>
    h("a", { href: ruta, dataset: { ruta } }, h("span", { clase: "nav-icono", "aria-hidden": "true" }, icono(nombreIcono)), h("span", { clase: "nav-texto" }, texto));
  raiz.classList.add("con-marco");
  vaciar(
    raiz,
    h(
      "aside",
      { clase: "barra-lateral" },
      h(
        "a",
        { clase: "marca", href: "#/" },
        h("img", { src: "/assets/img/logo-marca.png", alt: "", width: 38, height: 38 }),
        h("span", null, "Coco & Cuero", h("small", null, "Panel")),
      ),
      // la acción más usada, siempre a la mano (en el teléfono queda arriba)
      h("a", { clase: "boton boton-primario boton-venta", href: "#/venta", dataset: { ruta: "#/venta" } }, "＋ Venta"),
      h(
        "nav",
        { clase: "navegacion", "aria-label": "Secciones" },
        // grupos solo en la barra lateral (en tableta vertical y teléfono se ocultan)
        h("p", { clase: "nav-grupo" }, "Vender"),
        enlace("#/pedidos", "Pedidos", "pedidos"),
        enlace("#/decants", "Decants", "decants"),
        enlace("#/etiquetas", "Etiquetas", "etiquetas"),
        enlace("#/deudores", "Me deben", "deudores"),
        enlace("#/preventa", "Cotizaciones", "cotizaciones"),
        enlace("#/rifas", "Rifas", "rifas"),
        enlace("#/clientes", "Clientes", "clientes"),
        h("p", { clase: "nav-grupo" }, "Tianguis"),
        enlace("#/vitrina", "Tianguis", "vitrina"),
        h("p", { clase: "nav-grupo" }, "Negocio"),
        enlace("#/", "Catálogo", "catalogo"),
        // Precios e inventario van juntos (Precios es una pestaña de Inventario)
        enlace("#/inventario", "Inventario", "inventario"),
        enlace("#/compras", "Compras", "compras"),
        enlace("#/reportes", "Reportes", "reportes"),
      ),
      h(
        "div",
        { clase: "usuario" },
        h("a", { href: "/", target: "_blank", rel: "noopener", clase: "ver-sitio" }, "Ver sitio ↗"),
        // en el teléfono el menú de abajo ya no tiene lugar: la vitrina va arriba
        h("a", { href: "#/preventa", clase: "atajo-vitrina atajo-arriba", dataset: { ruta: "#/preventa" } }, icono("cotizaciones"), "Cotizar"),
        h("a", { href: "#/vitrina", clase: "atajo-vitrina", dataset: { ruta: "#/vitrina" } }, icono("vitrina"), "Tianguis"),
        h("a", { href: "#/etiquetas", clase: "atajo-vitrina", dataset: { ruta: "#/etiquetas" } }, icono("etiquetas"), "Etiquetas"),
        h("span", { clase: "usuario-correo", title: estado.correo ?? "" }, estado.correo ?? ""),
        h(
          "button",
          {
            clase: "boton boton-fantasma boton-chico",
            al: {
              click: async () => {
                if (estado.sucio && !(await confirmar({ titulo: "¿Salir sin guardar?", texto: "Tienes cambios sin guardar en este perfume.", aceptar: "Salir", peligro: true }))) return;
                await servicios.sesion.salir();
                mostrarLogin();
              },
            },
          },
          "Salir",
        ),
      ),
    ),
    contenido,
  );
}

/**
 * Si el menú tiene su propio scroll (barra lateral en pantalla bajita o
 * barra de arriba en iPad vertical) y la sección
 * activa quedó fuera de vista, lo desplaza hasta mostrarla. Solo mueve el
 * menú, nunca la página.
 */
function mostrarEnlaceActivo() {
  const nav = document.querySelector<HTMLElement>(".navegacion");
  const activo = nav?.querySelector<HTMLElement>("a.activo");
  if (!nav || !activo) return;
  const caja = nav.getBoundingClientRect();
  const a = activo.getBoundingClientRect();
  // barra lateral (computadora): scroll vertical
  if (nav.scrollHeight > nav.clientHeight + 1) {
    if (a.top < caja.top) nav.scrollTop -= caja.top - a.top + 12;
    else if (a.bottom > caja.bottom) nav.scrollTop += a.bottom - caja.bottom + 12;
  }
  // barra arriba (iPad vertical): scroll horizontal
  if (nav.scrollWidth > nav.clientWidth + 1) {
    if (a.left < caja.left) nav.scrollLeft -= caja.left - a.left + 12;
    else if (a.right > caja.right) nav.scrollLeft += a.right - caja.right + 12;
  }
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

  document.querySelectorAll<HTMLElement>(".navegacion a, .atajo-vitrina").forEach((a) => {
    a.classList.toggle("activo", a.dataset.ruta === seccionDelMenu(ruta));
  });
  mostrarEnlaceActivo();

  // secciones de ventas: se recargan al entrar para ver siempre lo último
  const ventas = /^#\/(pedidos|clientes|venta|deudores|decants|inventario|preventa)/.test(ruta);
  if (ventas) {
    vaciar(contenido, cargando());
    recargarVentas()
      .then(() => {
        if (rutaActual === ruta) pintarRuta(ruta, nueva, scroll);
      })
      .catch((e) => {
        avisar(mensajeDe(e), "error");
        if (esDeSesion(e)) sesionVencida();
      });
    return;
  }
  pintarRuta(ruta, nueva, scroll);
}

function pintarRuta(ruta: string, nueva: boolean, scroll: number) {
  let vista: HTMLElement;
  const perfume = ruta.match(/^#\/perfume\/(nuevo|\d+)$/);
  const pedido = ruta.match(/^#\/pedidos\/(\d+)$/);
  const nuevoPedido = ruta.match(/^#\/pedidos\/nuevo(?:\?cliente=(\d+))?$/);
  const venta = ruta.match(/^#\/venta(?:\?cliente=(\d+))?$/);
  const cliente = ruta.match(/^#\/clientes\/(nuevo|\d+)$/);
  const rifa = ruta.match(/^#\/rifas(?:\/(nueva|\d+))?$/);
  const preventa = pantallaDePreventa(ruta);
  const inventario = rutaDeInventario(ruta);
  const etiquetas = pestanaDeEtiquetas(ruta);
  if (perfume) {
    vista = vistaFormulario(perfume[1]!, sesionVencida);
  } else if (ruta === "#/reportes") {
    vista = vistaReportes(sesionVencida);
  } else if (ruta === "#/compras" || ruta === "#/compras/gastos") {
    vista = vistaCompras(ruta === "#/compras" ? "resumen" : "gastos", sesionVencida);
  } else if (ruta === "#/precios/masivo") {
    vista = vistaPrecios(sesionVencida);
  } else if (inventario) {
    vista = vistaInventario(inventario.pestana, inventario.modo, inventario.presentacionId, sesionVencida);
  } else if (ruta === "#/decants") {
    vista = vistaDecants(sesionVencida);
  } else if (etiquetas) {
    vista = vistaEtiquetas(etiquetas, sesionVencida);
  } else if (preventa) {
    vista = vistaPreventa(preventa, navegar, sesionVencida);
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
  } else if (cliente) {
    vista = vistaCliente(cliente[1]!, navegar, sesionVencida);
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
