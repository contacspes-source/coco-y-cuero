/** Clientes: lista con búsqueda, ficha con sus pedidos, alta manual. */
import type { ClienteAdmin, ClienteEditable } from "../../../compartido/tipos";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { clienteConTelefono, duplicadosPorTelefono, enlaceWhatsApp, esActivo, filtrarClientes } from "../../negocio/ventas";
import {
  CLIENTES_POR_PAGINA,
  GRUPOS_DE_CLIENTES,
  LARGO_DE_NOTA_DE_CLIENTE,
  ORDENES_DE_CLIENTES,
  cuentasPorGrupo,
  diasDesde,
  esFrecuente,
  esInactivo,
  estaEnGrupo,
  ordenarClientes,
  resumenDeCliente,
  sePuedeUnir,
  ticketPromedio,
  traeDetalle,
  type GrupoDeClientes,
  type OrdenDeClientes,
} from "../../negocio/clientes";
import { estado, recargarClientes, servicios } from "../estado";
import { avisar, campo, confirmar, iconoWhatsApp, conBotonOcupado, fmtPesos, h, marcarErrores, selector, vaciar } from "../ui";
import { enlaceVolver } from "../navegacion";
import { chipEstado } from "./pedidos";
import { avisoQrCuenta } from "../qr-cuenta";
import { panelDeSellos } from "../sellos";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" });
let busqueda = "";
let grupo: GrupoDeClientes = "todos";
let orden: OrdenDeClientes = "recientes";
let pagina = 1;

// ------------------------------------------------------------ lista
const fechaCorta = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "2-digit" });

/** "hace 3 días", "hace 2 meses": qué tan reciente fue la última compra. */
function haceCuanto(dias: number): string {
  if (dias === 0) return "hoy";
  if (dias === 1) return "ayer";
  if (dias < 60) return `hace ${dias} días`;
  if (dias < 730) return `hace ${Math.round(dias / 30)} meses`;
  return `hace ${Math.round(dias / 365)} años`;
}

export function vistaClientes(): HTMLElement {
  const hoy = new Date();
  const conDetalle = traeDetalle(estado.clientes);
  const cuerpo = h("tbody");
  const pie = h("div", { clase: "paginacion" });
  const pestanas = h("div", { clase: "pestanas-linea", role: "tablist", "aria-label": "Grupos de clientes" });
  const aviso = h("div");
  if (!conDetalle && (GRUPOS_DE_CLIENTES.find((g) => g.id === grupo)?.pideDetalle || ORDENES_DE_CLIENTES.find((o) => o.id === orden)?.pideDetalle)) {
    grupo = "todos";
    orden = "recientes";
  }

  const duplicados = duplicadosPorTelefono(estado.clientes);
  const cuentas = cuentasPorGrupo(estado.clientes, hoy);

  function renglon(c: ClienteAdmin): HTMLElement {
    const choca = duplicados.get(c.id);
    const wa = enlaceWhatsApp(c.telefono, `Hola ${c.nombre.split(" ")[0]}, te escribo de Coco & Cuero.`);
    const dias = diasDesde(c.ultimaCompra, hoy);
    const ticket = ticketPromedio(c);
    const ir = () => (location.hash = `#/clientes/${c.id}`);
    return h(
      "tr",
      { clase: c.activo ? "" : "atenuado", al: { click: (e) => { if (!(e.target as HTMLElement).closest("a, button")) ir(); } } },
      h(
        "td",
        { clase: "col-principal" },
        h(
          "div",
          { clase: "celda-cliente" },
          h("a", { clase: "producto-nombre", href: `#/clientes/${c.id}` }, c.nombre),
          h("span", { clase: "producto-detalle" }, [`#${c.numeroCliente}`, c.telefono, c.ciudad].filter(Boolean).join(" · ")),
          h(
            "span",
            { clase: "celda-marcas" },
            c.activo ? null : h("span", { clase: "indicador nivel-neutro" }, "De baja"),
            c.rol === "admin" ? h("span", { clase: "indicador nivel-neutro" }, "Admin") : null,
            conDetalle && c.activo && esFrecuente(c) ? h("span", { clase: "indicador nivel-sano" }, "Frecuente") : null,
            conDetalle && c.activo && esInactivo(c, hoy) ? h("span", { clase: "indicador nivel-bajo" }, "Inactivo") : null,
            choca ? h("span", { clase: "indicador nivel-agotado", title: "Mismo WhatsApp: puede ser la misma persona. Abre su ficha y usa «Unir con otro»." }, `Posible duplicado de ${choca.join(", ")}`) : null,
          ),
        ),
      ),
      h("td", { clase: "num", "data-titulo": "Pedidos" }, String(c.pedidos), c.pedidosActivos ? h("span", { clase: "producto-detalle" }, ` · ${c.pedidosActivos} en curso`) : null),
      h(
        "td",
        { "data-titulo": "Última compra" },
        c.ultimaCompra && dias !== null
          ? h("span", { title: haceCuanto(dias) }, fechaCorta.format(new Date(c.ultimaCompra)), h("span", { clase: "producto-detalle" }, ` · ${haceCuanto(dias)}`))
          : h("span", { clase: "producto-detalle" }, conDetalle ? "Sin compras" : "—"),
      ),
      h("td", { clase: "num", "data-titulo": "Ticket promedio" }, ticket === null ? h("span", { clase: "producto-detalle" }, "—") : fmtPesos(Math.round(ticket))),
      h("td", { clase: "num", "data-titulo": "Total comprado" }, fmtPesos(c.totalEntregado)),
      h("td", { clase: `num${(c.saldo ?? 0) > 0 ? " con-saldo" : ""}`, "data-titulo": "Debe" }, c.saldo === null ? h("span", { clase: "producto-detalle" }, "—") : c.saldo > 0 ? fmtPesos(c.saldo) : h("span", { clase: "producto-detalle" }, "Nada")),
      h(
        "td",
        { clase: "col-acciones" },
        h(
          "div",
          { clase: "celda-acciones" },
          wa ? h("a", { clase: "boton-wa", href: wa, target: "_blank", rel: "noopener", title: "WhatsApp", "aria-label": `WhatsApp de ${c.nombre}` }, iconoWhatsApp()) : null,
          c.activo ? h("a", { clase: "boton boton-fantasma boton-chico", href: `#/venta?cliente=${c.id}` }, "Vender") : null,
        ),
      ),
    );
  }

  function pintarPestanas() {
    vaciar(
      pestanas,
      ...GRUPOS_DE_CLIENTES.filter((g) => conDetalle || !g.pideDetalle).map((g) =>
        h(
          "button",
          { type: "button", role: "tab", clase: `pestana-linea${g.id === grupo ? " activa" : ""}`, "aria-selected": String(g.id === grupo), title: g.ayuda, al: { click: () => { grupo = g.id; pagina = 1; pintar(); } } },
          g.nombre,
          h("span", { clase: "pestana-cuenta" }, String(cuentas[g.id])),
        ),
      ),
    );
  }

  function pintar() {
    pintarPestanas();
    const delGrupo = estado.clientes.filter((c) => estaEnGrupo(c, grupo, hoy));
    const visibles = ordenarClientes(filtrarClientes(delGrupo, busqueda), orden);
    const paginas = Math.max(1, Math.ceil(visibles.length / CLIENTES_POR_PAGINA));
    pagina = Math.min(pagina, paginas);
    const desde = (pagina - 1) * CLIENTES_POR_PAGINA;
    const enPagina = visibles.slice(desde, desde + CLIENTES_POR_PAGINA);
    vaciar(
      cuerpo,
      ...(enPagina.length
        ? enPagina.map(renglon)
        : [h("tr", { clase: "sin-accion" }, h("td", { clase: "tabla-vacia", colspan: 7 }, busqueda ? "Ningún cliente coincide con la búsqueda." : "No hay clientes en este grupo."))]),
    );
    vaciar(
      pie,
      h("span", { clase: "paginacion-rango" }, visibles.length ? `${desde + 1}–${desde + enPagina.length} de ${visibles.length} ${visibles.length === 1 ? "cliente" : "clientes"}` : "0 clientes"),
      paginas > 1
        ? h(
            "div",
            { clase: "paginacion-botones" },
            h("button", { type: "button", clase: "boton boton-fantasma boton-chico", disabled: pagina <= 1, al: { click: () => { pagina--; pintar(); tabla.scrollIntoView({ block: "start" }); } } }, "← Anterior"),
            h("span", { clase: "paginacion-pagina" }, `Página ${pagina} de ${paginas}`),
            h("button", { type: "button", clase: "boton boton-fantasma boton-chico", disabled: pagina >= paginas, al: { click: () => { pagina++; pintar(); tabla.scrollIntoView({ block: "start" }); } } }, "Siguiente →"),
          )
        : null,
    );
  }

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar por nombre, número, teléfono, correo o ciudad",
    "aria-label": "Buscar cliente",
    value: busqueda,
    al: { input: () => { busqueda = buscador.value; pagina = 1; pintar(); } },
  });
  const ordenar = selector(
    ORDENES_DE_CLIENTES.filter((o) => conDetalle || !o.pideDetalle).map((o) => ({ valor: o.id, texto: o.nombre })),
    orden,
    (v) => { orden = v as OrdenDeClientes; pagina = 1; pintar(); },
  );
  ordenar.setAttribute("aria-label", "Ordenar");
  ordenar.classList.add("filtro-select");

  const tabla = h(
    "table",
    { clase: "tabla tabla-clientes" },
    h(
      "thead",
      null,
      h(
        "tr",
        null,
        h("th", null, "Cliente"),
        h("th", { clase: "num" }, "Pedidos"),
        h("th", null, "Última compra"),
        h("th", { clase: "num" }, "Ticket promedio"),
        h("th", { clase: "num" }, "Total comprado"),
        h("th", { clase: "num" }, "Debe"),
        h("th", null, h("span", { clase: "solo-lectores" }, "Acciones")),
      ),
    ),
    cuerpo,
  );

  const activos = estado.clientes.filter((c) => c.activo);
  const vendido = estado.clientes.reduce((s, c) => s + c.totalEntregado, 0);
  const compradores = activos.filter((c) => c.totalEntregado > 0).length;
  const dato = (titulo: string, valor: string, nota: string, alerta = false) =>
    h("div", { clase: `indicador-dato${alerta ? " alerta" : ""}` }, h("span", { clase: "indicador-titulo" }, titulo), h("span", { clase: "indicador-valor" }, valor), h("span", { clase: "indicador-nota" }, nota));
  const saldoTotal = estado.clientes.reduce((s, c) => s + Math.max(0, c.saldo ?? 0), 0);

  if (!conDetalle && estado.clientes.length) {
    vaciar(
      aviso,
      h("p", { clase: "nota-suave" }, "Última compra, ticket promedio, saldo y los grupos de frecuentes e inactivos aparecen aquí al aplicar la migración 035 en Supabase. Mientras tanto, esas cifras sí salen dentro de la ficha de cada cliente."),
    );
  }

  const vista = h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Clientes"), h("h1", null, "Clientes")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-fantasma", href: "#/clientes/seguimiento" }, "Seguimiento"), h("a", { clase: "boton boton-fantasma", href: "#/clientes/sellos" }, "Tarjetas de sellos"), h("a", { clase: "boton boton-primario", href: "#/clientes/nuevo" }, "+ Nuevo cliente")),
    ),
    h(
      "div",
      { clase: "indicadores" },
      dato("Clientes", String(activos.length), `${activos.filter((c) => c.conCuenta).length} con cuenta en la página`),
      dato("Han comprado", String(compradores), compradores ? `${fmtPesos(Math.round(vendido / compradores))} por cliente en promedio` : "todavía nadie"),
      dato("Vendido", fmtPesos(vendido), "en pedidos entregados"),
      conDetalle ? dato("Les falta pagar", fmtPesos(saldoTotal), `${cuentas["con-saldo"]} ${cuentas["con-saldo"] === 1 ? "cliente" : "clientes"}`, saldoTotal > 0) : null,
    ),
    aviso,
    pestanas,
    h("div", { clase: "herramientas" }, buscador, ordenar),
    tabla,
    pie,
  );
  pintar();
  return vista;
}

// ------------------------------------------------------------ ficha y alta
export function vistaCliente(idTexto: string, navegar: (r: string) => void, alSesionVencida: () => void): HTMLElement {
  const esNuevo = idTexto === "nuevo";
  const c = esNuevo ? null : estado.clientes.find((x) => x.id === Number(idTexto));
  if (!esNuevo && !c) {
    return h("section", { clase: "vista" }, h("div", { clase: "vacio" }, h("p", null, "Ese cliente no existe."), enlaceVolver("#/clientes", "boton boton-fantasma")));
  }

  const nombre = h("input", { value: c?.nombre ?? "", maxlength: 80, autocomplete: "off" });
  const telefono = h("input", { type: "tel", value: c?.telefono ?? "", placeholder: "10 dígitos", autocomplete: "off" });
  const ciudad = h("input", { value: c?.ciudad ?? "", maxlength: 60, list: "ciudades" });
  const direccion = h("input", { value: c?.direccion ?? "", maxlength: 200 });
  const canalActual = estado.canales.find((x) => x.nombre === c?.canal)?.id ?? null;
  let canalId: number | null = canalActual;
  const canal = selector(
    [{ valor: "", texto: "—" }, ...estado.canales.map((x) => ({ valor: String(x.id), texto: x.nombre }))],
    canalActual ? String(canalActual) : "",
    (v) => (canalId = v ? Number(v) : null),
  );
  const boton = h("button", { clase: "boton boton-primario", type: "submit" }, esNuevo ? "Dar de alta" : "Guardar cambios");

  const form: HTMLFormElement = h(
    "form",
    {
      clase: "panel",
      novalidate: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          const datos: ClienteEditable = {
            id: c?.id,
            nombre: nombre.value,
            telefono: telefono.value,
            ciudad: ciudad.value,
            direccion: direccion.value,
            canalId,
          };
          // mismo WhatsApp que otro cliente: casi siempre es la misma persona
          const mismo = esNuevo ? clienteConTelefono(estado.clientes, datos.telefono) : undefined;
          if (
            mismo &&
            !(await confirmar({
              titulo: "Ese WhatsApp ya lo tiene otro cliente",
              texto: `Es de ${mismo.nombre} (#${mismo.numeroCliente}). Si es la misma persona, cancela y usa su ficha para no tenerla dos veces.`,
              aceptar: "Dar de alta de todos modos",
            }))
          )
            return;
          try {
            const id = await conBotonOcupado(boton, "Guardando…", async () => {
              const id = await servicios.ventas.guardarCliente(datos);
              await recargarClientes();
              return id;
            });
            avisar(esNuevo ? "Cliente dado de alta." : "Datos guardados.", "exito");
            navegar(`#/clientes/${id}`);
          } catch (err) {
            if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
            else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    h("h2", null, "Datos"),
    h("div", { clase: "campos-2" }, campo("Nombre completo", nombre, { nombre: "nombre" }), campo("WhatsApp", telefono, { nombre: "telefono" })),
    h("div", { clase: "campos-2" }, campo("Ciudad", ciudad), campo("¿Cómo nos conoció?", canal)),
    campo("Dirección", direccion, { nombre: "direccion" }),
    h("datalist", { id: "ciudades" }, ["Guadalajara", "Zamora", "Morelia"].map((x) => h("option", { value: x }))),
    c?.conCuenta ? h("p", { clase: "panel-ayuda" }, `Tiene cuenta en la página (${c.correo ?? "entra con su teléfono"}). Si cambias sus datos, también los verá.`) : null,
    h("div", { clase: "panel-pie" }, boton),
  );

  const pedidos = c ? estado.pedidos.filter((p) => p.clienteId === c.id) : [];
  const wa = c ? enlaceWhatsApp(c.telefono, `Hola ${c.nombre.split(" ")[0]}, te escribo de Coco & Cuero.`) : null;

  // baja lógica: desaparece de la lista y no puede apartar, pero sus
  // pedidos e historial se quedan para los reportes
  async function cambiarActivo() {
    if (!c) return;
    if (c.activo) {
      const ok = await confirmar({
        titulo: `¿Dar de baja a ${c.nombre}?`,
        texto: "Ya no podrá apartar desde la página y sus solicitudes pendientes se cancelan. Sus pedidos anteriores se conservan. Lo puedes reactivar cuando quieras.",
        aceptar: "Dar de baja",
        peligro: true,
      });
      if (!ok) return;
    }
    try {
      if (c.activo) await servicios.ventas.darDeBajaCliente(c.id);
      else await servicios.ventas.reactivarCliente(c.id);
      await recargarClientes();
      avisar(c.activo ? `${c.nombre} quedó dado de baja.` : `${c.nombre} vuelve a estar activo.`, "exito");
      navegar(c.activo ? "#/clientes" : `#/clientes/${c.id}`);
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  // borrar para siempre: solo dados de baja y sin pedidos (lo revisa la base)
  async function borrar() {
    if (!c) return;
    const ok = await confirmar({
      titulo: `¿Borrar a ${c.nombre} para siempre?`,
      texto: `Se borra el cliente #${c.numeroCliente} y su cuenta de acceso${c.correo ? ` (${c.correo})` : ""}. Ese correo podrá registrarse de nuevo. No se puede deshacer.`,
      aceptar: "Borrar para siempre",
      peligro: true,
    });
    if (!ok) return;
    try {
      await servicios.ventas.borrarCliente(c.id);
      await recargarClientes();
      avisar(`${c.nombre} se borró.`, "exito");
      navegar("#/clientes");
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }
  const sePuedeBorrar = Boolean(c && !c.activo && c.rol !== "admin" && pedidos.length === 0);

  // cifras del cliente: salen de sus pedidos, así que no dependen de ninguna migración
  function cifras(): HTMLElement | null {
    if (!c) return null;
    const r = resumenDeCliente(pedidos);
    const dias = diasDesde(r.ultimaCompra, new Date());
    const dato = (titulo: string, valor: string, nota: string, alerta = false) =>
      h("div", { clase: `indicador-dato${alerta ? " alerta" : ""}` }, h("span", { clase: "indicador-titulo" }, titulo), h("span", { clase: "indicador-valor" }, valor), h("span", { clase: "indicador-nota" }, nota));
    return h(
      "div",
      { clase: "indicadores" },
      dato("Total comprado", fmtPesos(r.totalComprado), `${r.compras} ${r.compras === 1 ? "compra entregada" : "compras entregadas"}`),
      dato("Ticket promedio", r.ticketPromedio === null ? "—" : fmtPesos(Math.round(r.ticketPromedio)), "por compra entregada"),
      dato("Última compra", r.ultimaCompra ? fecha.format(new Date(r.ultimaCompra)) : "—", dias === null ? "todavía no compra" : haceCuanto(dias)),
      dato("Cada cuánto compra", r.diasEntreCompras === null ? "—" : `${r.diasEntreCompras} días`, r.diasEntreCompras === null ? "hacen falta 2 compras en días distintos" : `cliente desde ${fecha.format(new Date(r.primeraCompra!))}`),
      dato("Pedidos", String(r.pedidos), r.enCurso ? `${r.enCurso} en curso` : "ninguno en curso"),
      dato("Debe", fmtPesos(r.saldo), r.saldo > 0 ? "de lo apartado o entregado" : "está al corriente", r.saldo > 0),
    );
  }

  // nota interna: solo la ve el admin (el cliente nunca la lee)
  function panelDeNota(): HTMLElement | null {
    if (!c) return null;
    const cuerpo = h("div", null, h("p", { clase: "panel-ayuda" }, "Cargando…"));
    const panel = h("section", { clase: "panel" }, h("h2", null, "Nota interna"), cuerpo);
    const cargar = async () => {
      try {
        const n = await servicios.ventas.notaDeCliente(c.id);
        if (!n.disponible) {
          vaciar(cuerpo, h("p", { clase: "panel-ayuda" }, "Las notas internas de clientes se activan al aplicar la migración 035 en Supabase."));
          return;
        }
        const texto = h("textarea", { rows: 4, maxlength: LARGO_DE_NOTA_DE_CLIENTE, placeholder: "Gustos, tallas de decant, a quién le regala, cómo prefiere pagar…", "aria-label": "Nota interna" });
        texto.value = n.nota;
        let guardada = n.nota;
        const boton = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", disabled: true }, "Guardar nota");
        const cuando = h("span", { clase: "panel-ayuda" }, n.actualizadoEn ? `Guardada el ${fecha.format(new Date(n.actualizadoEn))}` : "Solo la ves tú.");
        texto.addEventListener("input", () => (boton.disabled = texto.value.trim() === guardada.trim()));
        boton.addEventListener("click", async () => {
          try {
            await conBotonOcupado(boton, "Guardando…", () => servicios.ventas.guardarNotaDeCliente(c.id, texto.value));
            guardada = texto.value;
            boton.disabled = true;
            cuando.textContent = "Guardada ahora.";
            avisar("Nota guardada.", "exito");
          } catch (e) {
            avisar(mensajeDe(e), "error");
            if (esDeSesion(e)) alSesionVencida();
          }
        });
        vaciar(cuerpo, texto, h("div", { clase: "nota-pie" }, cuando, boton));
      } catch (e) {
        vaciar(cuerpo, h("p", { clase: "panel-ayuda" }, `No se pudo cargar la nota: ${mensajeDe(e)} `, h("button", { type: "button", clase: "enlace", al: { click: () => void cargar() } }, "Reintentar")));
        if (esDeSesion(e)) alSesionVencida();
      }
    };
    void cargar();
    return panel;
  }

  return h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h(
        "div",
        null,
        enlaceVolver("#/clientes"),
        h("h1", null, esNuevo ? "Nuevo cliente" : c!.nombre),
        c
          ? h(
              "p",
              { clase: "vista-sub" },
              `Cliente #${c.numeroCliente} · desde ${fecha.format(new Date(c.creadoEn))}`,
              c.canalDetalle ? ` · nos conoció por: ${c.canalDetalle}` : "",
              c.activo ? "" : ` · DE BAJA${c.bajaEn ? ` desde ${fecha.format(new Date(c.bajaEn))}` : ""}`,
            )
          : null,
      ),
      c
        ? h(
            "div",
            { clase: "vista-acciones" },
            wa ? h("a", { clase: "boton boton-fantasma", href: wa, target: "_blank", rel: "noopener" }, "WhatsApp") : null,
            c.rol === "admin"
              ? null
              : h("button", { type: "button", clase: c.activo ? "boton boton-peligro" : "boton boton-fantasma", al: { click: () => void cambiarActivo() } }, c.activo ? "Dar de baja" : "Reactivar"),
            sePuedeUnir(c) ? h("a", { clase: "boton boton-fantasma", href: `#/rifas/participantes/c${c.id}` }, "Sus rifas") : null,
            sePuedeUnir(c) ? h("a", { clase: "boton boton-fantasma", href: `#/clientes/${c.id}/unir` }, "Unir con otro") : null,
            sePuedeBorrar ? h("button", { type: "button", clase: "boton boton-peligro", al: { click: () => void borrar() } }, "Borrar para siempre") : null,
            c.activo ? h("a", { clase: "boton boton-fantasma", href: `#/preventa/nueva?cliente=${c.id}` }, "+ Cotización") : null,
            c.activo ? h("a", { clase: "boton boton-primario", href: `#/venta?cliente=${c.id}` }, "+ Venta para este cliente") : null,
          )
        : null,
    ),
    // sin cuenta en la página: el QR para que la cree (arriba, a la mano en el teléfono)
    avisoQrCuenta(c, { texto: "Enséñale el QR (o mándaselo por WhatsApp): crea su cuenta, conserva su número y ve sus compras.", alSesionVencida, alCerrar: () => c && navegar(`#/clientes/${c.id}`) }),
    cifras(),
    h(
      "div",
      { clase: esNuevo ? "" : "formulario-rejilla" },
      h("div", { clase: "formulario-principal" }, form),
      c
        ? h(
            "aside",
            { clase: "formulario-lateral" },
            panelDeSellos(c, { alSesionVencida }),
            panelDeNota(),
            h(
              "section",
              { clase: "panel" },
              h("h2", null, `Pedidos (${pedidos.length})`),
              pedidos.length
                ? h(
                    "ul",
                    { clase: "mini-pedidos" },
                    pedidos.map((p) =>
                      h(
                        "li",
                        { clase: esActivo(p.estado) ? "" : "inactivo" },
                        h("a", { href: `#/pedidos/${p.id}` }, h("strong", null, `#${p.id} ${p.perfume ?? ""}`), h("span", null, `${fmtPesos(p.precioPactado)}${p.saldo > 0 && esActivo(p.estado) ? ` · debe ${fmtPesos(p.saldo)}` : ""}`)),
                        chipEstado(p.estado),
                      ),
                    ),
                  )
                : h("p", { clase: "panel-ayuda" }, "Todavía no tiene pedidos."),
            ),
          )
        : null,
    ),
  );
}
