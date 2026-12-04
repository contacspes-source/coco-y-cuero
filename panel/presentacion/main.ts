/**
 * Arranque del panel y enrutador por hash (#/, #/perfume/12, #/precios).
 * Con hash no hace falta configurar nada en el servidor: siempre se
 * sirve el mismo panel/index.html.
 */
import "../estilos.css";
import { esDeSesion, mensajeDe } from "../negocio/errores";
import { estado, recargar, recargarVentas, servicios } from "./estado";
import { avisar, cargando, confirmar, h, icono, vaciar } from "./ui";
import { vistaLogin, vistaNuevaContrasena } from "./vistas/acceso";
import { vistaCatalogo } from "./vistas/catalogo";
import { vistaFormulario } from "./vistas/formulario";
import { vistaPrecios } from "./vistas/precios";
import { vistaPreciosCostos } from "./vistas/precios-costos";
import { vistaCliente, vistaClientes } from "./vistas/clientes";
import { vistaPedido, vistaPedidos } from "./vistas/pedidos";
import { vistaVenta } from "./vistas/venta";
import { vistaDeudores } from "./vistas/deudores";
import { vistaReportes } from "./vistas/reportes";
import { vistaCompras } from "./vistas/compras";
import { vistaInventario } from "./vistas/inventario";
import { vistaDecants } from "./vistas/decants";
import { vistaRifas } from "./vistas/rifas";

const raiz = document.getElementById("app")!;

// Supabase deja los datos de recuperación en el hash del enlace del
// correo. Se lee antes de que la librería lo limpie.
let enRecuperacion = /type=recovery/.test(location.hash);

// ------------------------------------------------------------ sesión
function mostrarLogin() {
  estado.correo = null;
  estado.sucio = false;
  raiz.classList.remove("con-marco");
  vaciar(raiz, vistaLogin((correo) => void entrar(correo)));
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
  if (!/^#\//.test(location.hash)) history.replaceState(null, "", "#/");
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
        enlace("#/deudores", "Me deben", "deudores"),
        enlace("#/rifas", "Rifas", "rifas"),
        enlace("#/clientes", "Clientes", "clientes"),
        h("p", { clase: "nav-grupo" }, "Negocio"),
        enlace("#/", "Catálogo", "catalogo"),
        enlace("#/precios", "Precios", "precios"),
        enlace("#/inventario", "Inventario", "inventario"),
        enlace("#/compras", "Compras", "compras"),
        enlace("#/reportes", "Reportes", "reportes"),
      ),
      h(
        "div",
        { clase: "usuario" },
        h("a", { href: "/", target: "_blank", rel: "noopener", clase: "ver-sitio" }, "Ver sitio ↗"),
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

// ------------------------------------------------------------ rutas
let rutaActual = "";

function navegar(ruta: string) {
  estado.sucio = false;
  if (location.hash === ruta) enrutar(true);
  else location.hash = ruta;
}

function enrutar(forzar = false) {
  if (!estado.correo) return;
  const ruta = location.hash || "#/";
  if (ruta === rutaActual && !forzar) return;
  // al salir de la lista se guarda dónde ibas, para volver ahí
  if (rutaActual === "#/" && ruta !== "#/") estado.posicionCatalogo = window.scrollY;
  rutaActual = ruta;

  document.querySelectorAll<HTMLElement>(".navegacion a").forEach((a) => {
    const r = a.dataset.ruta!;
    const seccion = /^#\/(pedidos|clientes|precios|compras|reportes|venta|deudores|decants|rifas|inventario)/.exec(ruta)?.[0] ?? "#/";
    a.classList.toggle("activo", r === seccion);
  });

  // secciones de ventas: se recargan al entrar para ver siempre lo último
  const ventas = /^#\/(pedidos|clientes|venta|deudores|decants|inventario)/.test(ruta);
  if (ventas) {
    vaciar(contenido, cargando());
    recargarVentas()
      .then(() => {
        if (rutaActual === ruta) pintarRuta(ruta);
      })
      .catch((e) => {
        avisar(mensajeDe(e), "error");
        if (esDeSesion(e)) sesionVencida();
      });
    return;
  }
  pintarRuta(ruta);
}

function pintarRuta(ruta: string) {
  let vista: HTMLElement;
  let titulo = "Catálogo";
  const perfume = ruta.match(/^#\/perfume\/(nuevo|\d+)$/);
  const pedido = ruta.match(/^#\/pedidos\/(\d+)$/);
  const nuevoPedido = ruta.match(/^#\/pedidos\/nuevo(?:\?cliente=(\d+))?$/);
  const venta = ruta.match(/^#\/venta(?:\?cliente=(\d+))?$/);
  const cliente = ruta.match(/^#\/clientes\/(nuevo|\d+)$/);
  if (perfume) {
    vista = vistaFormulario(perfume[1]!, navegar, sesionVencida);
    titulo = "Perfume";
  } else if (ruta === "#/reportes") {
    vista = vistaReportes(sesionVencida);
    titulo = "Reportes";
  } else if (ruta === "#/compras" || ruta === "#/compras/gastos") {
    vista = vistaCompras(ruta === "#/compras" ? "mercancia" : "gastos", sesionVencida);
    titulo = ruta === "#/compras" ? "Compras de mercancía" : "Gastos operativos";
  } else if (ruta === "#/precios") {
    vista = vistaPreciosCostos(sesionVencida);
    titulo = "Precios y costos";
  } else if (ruta === "#/precios/masivo") {
    vista = vistaPrecios(sesionVencida);
    titulo = "Ajuste masivo de precios";
  } else if (ruta === "#/inventario") {
    vista = vistaInventario(sesionVencida);
    titulo = "Inventario";
  } else if (ruta === "#/decants") {
    vista = vistaDecants(sesionVencida);
    titulo = "Decants";
  } else if (ruta === "#/rifas") {
    vista = vistaRifas(sesionVencida);
    titulo = "Rifas";
  } else if (ruta === "#/deudores") {
    vista = vistaDeudores(sesionVencida);
    titulo = "Me deben";
  } else if (venta) {
    vista = vistaVenta("venta", venta[1] ? Number(venta[1]) : null, navegar, sesionVencida);
    titulo = "Registrar venta";
  } else if (nuevoPedido) {
    vista = vistaVenta("pedido", nuevoPedido[1] ? Number(nuevoPedido[1]) : null, navegar, sesionVencida);
    titulo = "Nuevo pedido";
  } else if (pedido) {
    vista = vistaPedido(Number(pedido[1]), navegar, sesionVencida);
    titulo = `Pedido #${pedido[1]}`;
  } else if (ruta.startsWith("#/pedidos")) {
    vista = vistaPedidos(sesionVencida);
    titulo = "Pedidos";
  } else if (cliente) {
    vista = vistaCliente(cliente[1]!, navegar, sesionVencida);
    titulo = "Cliente";
  } else if (ruta.startsWith("#/clientes")) {
    vista = vistaClientes();
    titulo = "Clientes";
  } else {
    vista = vistaCatalogo(sesionVencida);
  }
  document.title = `${titulo} · Panel Coco & Cuero`;
  vaciar(contenido, vista);
  if (ruta === "#/") volverALaLista();
  else window.scrollTo({ top: 0 });
}

/**
 * De regreso a la lista: si acabas de guardar un perfume, se centra en
 * él y parpadea; si no, vuelves a donde ibas.
 */
function volverALaLista() {
  const id = estado.resaltar;
  estado.resaltar = null;
  const renglon = id === null ? null : contenido.querySelector<HTMLElement>(`[data-perfume="${id}"]`);
  if (renglon) {
    renglon.scrollIntoView({ block: "center" });
    renglon.classList.add("recien-guardado");
    setTimeout(() => renglon.classList.remove("recien-guardado"), 2400);
  } else {
    window.scrollTo({ top: estado.posicionCatalogo });
  }
}

window.addEventListener("hashchange", async () => {
  if (!/^#\//.test(location.hash)) return; // hash de Supabase, no es una ruta
  if (estado.sucio && location.hash !== rutaActual) {
    const destino = location.hash;
    history.replaceState(null, "", rutaActual); // regresa mientras decide
    const salir = await confirmar({
      titulo: "¿Salir sin guardar?",
      texto: "Tienes cambios sin guardar en este perfume. Si sales, se pierden.",
      aceptar: "Salir sin guardar",
      peligro: true,
    });
    if (!salir) return;
    estado.sucio = false;
    location.hash = destino;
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
    const correo = await servicios.sesion.adminActual();
    if (enRecuperacion) {
      vaciar(raiz, vistaNuevaContrasena(() => { enRecuperacion = false; void arrancar(); }));
      return;
    }
    if (correo) await entrar(correo);
    else mostrarLogin();
  } catch (e) {
    avisar(mensajeDe(e), "error");
    mostrarLogin();
  }
}

void arrancar();
