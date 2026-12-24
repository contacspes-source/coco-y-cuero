/**
 * Participantes de las rifas:
 *   #/rifas/participantes        lista con búsqueda y filtros
 *   #/rifas/participantes/c12    ficha: contacto, boletos, premios,
 *                                permisos e historial de mensajes
 * Las reglas viven en negocio/participantes.ts.
 */
import type { BoletoRifa, CompraDeBoleto, DatosRifas, EstadoMensaje, Mensaje, MensajesYPermisos, Rifa, TipoPermiso } from "../../../compartido/tipos";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  coincideParticipante,
  estaEnFiltro,
  FILTROS_PARTICIPANTES,
  mensajesDe,
  mensajesPosibles,
  NOMBRE_ESTADO_MENSAJE,
  NOMBRE_MENSAJE,
  NOMBRE_PERMISO,
  parecidos,
  participantes,
  permisoVigente,
  resumenDeParticipante,
  ultimoEnviado,
  volvieronTrasMensaje,
  type FiltroParticipantes,
  type Participante,
} from "../../negocio/participantes";
import { fmtNumero, participacion } from "../../negocio/rifas";
import { asegurarClientes, estado, servicios } from "../estado";
import { escribirle } from "../mensaje-rifa";
import { enlaceVolver } from "../navegacion";
import { avisar, cargando, confirmar, conBotonOcupado, estadoDeError, fmtPesos, h, iconoWhatsApp, pedirMotivo, vaciar } from "../ui";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" });
const dia = (x: string) => fecha.format(new Date(x));
const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export const rutaDeParticipante = (clave: string) => `#/rifas/participantes/${encodeURIComponent(clave)}`;

// se recuerdan mientras el panel esté abierto: al regresar de una ficha sigue tu búsqueda
let filtro: FiltroParticipantes = "todos";
let busqueda = "";

export function vistaParticipantes(clave: string | null, alSesionVencida: () => void): HTMLElement {
  const raiz = h("div", { clase: "vista vista-rifas" });
  let datos: DatosRifas = { rifas: [], boletos: [] };
  let compras: Map<number, CompraDeBoleto> | null = null;
  let registro: MensajesYPermisos | null = null;
  let todos: Participante[] = [];

  async function cargar() {
    [datos, registro] = await Promise.all([servicios.rifas.cargar(), servicios.participantes.cargarMensajes(), asegurarClientes()]);
    compras = await servicios.rifas.comprasDeBoletos(datos.boletos);
    todos = participantes(datos, compras, estado.clientes);
  }
  const fallo = (e: unknown) => {
    avisar(mensajeDe(e), "error");
    if (esDeSesion(e)) alSesionVencida();
  };
  async function refrescar() {
    try {
      await cargar();
      pintar();
    } catch (e) {
      fallo(e);
    }
  }
  function iniciar() {
    vaciar(raiz, cargando("Cargando participantes…"));
    cargar().then(pintar, (e) => {
      vaciar(raiz, estadoDeError(mensajeDe(e), iniciar));
      if (esDeSesion(e)) alSesionVencida();
    });
  }
  iniciar();

  function pintar() {
    if (clave === null) return pintarLista();
    const p = todos.find((x) => x.clave === clave);
    if (p) pintarFicha(p);
    else vaciar(raiz, h("div", { clase: "vacio" }, h("p", null, "Todavía no tiene boletos en ninguna rifa."), enlaceVolver("#/rifas/participantes", "boton boton-fantasma")));
  }

  const dato = (titulo: string, valor: string, nota: string, alerta = false) =>
    h("div", { clase: `indicador-dato${alerta ? " alerta" : ""}` }, h("span", { clase: "indicador-titulo" }, titulo), h("span", { clase: "indicador-valor" }, valor), h("span", { clase: "indicador-nota" }, nota));

  // ---------------------------------------------------------- lista
  function pintarLista() {
    const resumenes = new Map(todos.map((p) => [p.clave, resumenDeParticipante(p, datos, compras)]));
    const esta = (p: Participante, f: FiltroParticipantes) => estaEnFiltro(p, resumenes.get(p.clave)!, f);
    const caja = h("div", { clase: "lista", role: "list" });
    const chips = h("div", { clase: "chips-forma rifa-filtros", role: "group", "aria-label": "Filtrar participantes" });
    const buscador = h("input", { type: "search", clase: "buscador", placeholder: "Nombre o WhatsApp", "aria-label": "Buscar participantes", value: busqueda });

    function renglon(p: Participante): HTMLElement {
      const x = resumenes.get(p.clave)!;
      const debe = x.debeBoletos + x.debeCompras;
      const ultimo = registro ? ultimoEnviado(mensajesDe(p, registro.mensajes)) : null;
      return h(
        "a",
        { clase: "rifa-comprador participante", role: "listitem", href: rutaDeParticipante(p.clave) },
        h(
          "div",
          { clase: "rifa-comprador-texto" },
          h("p", { clase: "renglon-titulo" }, p.nombre),
          h("p", { clase: "renglon-detalle" }, [p.telefono ?? "sin WhatsApp", `${cuantos(x.boletos, "boleto", "boletos")} en ${cuantos(x.rifas, "rifa", "rifas")}`, x.premios.length ? cuantos(x.premios.length, "premio", "premios") : null].filter(Boolean).join(" · ")),
        ),
        h(
          "div",
          { clase: "participante-lado" },
          debe > 0 ? h("p", { clase: "rifa-comprador-debe debe" }, `Debe ${fmtPesos(debe)}`) : null,
          h("p", { clase: "renglon-detalle" }, ultimo ? `Le escribiste el ${dia(ultimo.enviadoEn!)}` : "Sin mensajes"),
        ),
      );
    }

    function pintarRenglones() {
      const halladas = todos.filter((p) => coincideParticipante(p, busqueda));
      vaciar(
        chips,
        ...FILTROS_PARTICIPANTES.map((f) => ({ ...f, n: halladas.filter((p) => esta(p, f.clave)).length }))
          .filter((f) => f.clave === "todos" || f.clave === filtro || f.n > 0)
          .map((f) =>
            h("button", { type: "button", clase: `chip-forma${filtro === f.clave ? " elegida" : ""}`, "aria-pressed": String(filtro === f.clave), al: { click: () => { filtro = f.clave; pintarRenglones(); } } }, `${f.nombre} (${f.n})`),
          ),
      );
      const visibles = halladas.filter((p) => esta(p, filtro));
      vaciar(caja, ...(visibles.length ? visibles.map(renglon) : [h("div", { clase: "vacio" }, h("p", null, busqueda.trim() ? `Nadie coincide con «${busqueda.trim()}».` : "No hay participantes en este grupo."))]));
    }
    buscador.addEventListener("input", () => {
      busqueda = buscador.value;
      pintarRenglones();
    });
    pintarRenglones();

    const v = registro ? volvieronTrasMensaje(todos, registro.mensajes, compras) : null;
    const repiten = todos.filter((p) => esta(p, "repiten")).length;
    vaciar(
      raiz,
      h("header", { clase: "vista-cabecera" }, h("div", null, enlaceVolver("#/rifas"), h("h1", null, "Participantes"), h("p", { clase: "vista-sub" }, "Todos los que tienen o tuvieron boletos en tus rifas."))),
      faltaMigracion(),
      h(
        "div",
        { clase: "indicadores participantes-cifras" },
        dato("Participantes", String(todos.length), `${todos.filter((p) => p.telefono).length} con WhatsApp`),
        dato("Volvieron a comprar", String(repiten), "compraron con boleto en dos días o más"),
        v ? dato("Les escribiste", String(v.escritos), v.escritos ? `${v.volvieron} compraron después de tu mensaje` : "solo cuenta lo que marcas como enviado") : null,
      ),
      h("div", { clase: "herramientas" }, buscador, chips),
      caja,
    );
  }

  const faltaMigracion = () => (registro ? null : h("p", { clase: "rifa-aviso alerta" }, "El historial de mensajes y los permisos se activan al aplicar la migración 049 en Supabase."));

  // ---------------------------------------------------------- ficha
  function pintarFicha(p: Participante) {
    const x = resumenDeParticipante(p, datos, compras);
    const mensajes = registro ? mensajesDe(p, registro.mensajes) : [];
    const ultimo = ultimoEnviado(mensajes);
    const cliente = p.clienteId === null ? null : (estado.clientes.find((c) => c.id === p.clienteId) ?? null);
    const rifas = datos.rifas.flatMap((r) => {
      const suyos = p.boletos.filter((b) => b.rifaId === r.id);
      return suyos.length ? [{ r, suyos }] : [];
    });
    vaciar(
      raiz,
      h(
        "header",
        { clase: "vista-cabecera" },
        h(
          "div",
          null,
          enlaceVolver("#/rifas/participantes"),
          h("h1", null, p.nombre),
          h("p", { clase: "vista-sub" }, [p.telefono ?? "Sin WhatsApp", cliente ? `cliente #${cliente.numeroCliente}` : "no está ligado a un cliente", ultimo ? `último mensaje: ${dia(ultimo.enviadoEn!)}` : "sin mensajes enviados"].join(" · ")),
        ),
        cliente ? h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-fantasma", href: `#/clientes/${cliente.id}` }, "Ver sus compras y datos")) : null,
      ),
      faltaMigracion(),
      seccionParecidos(p),
      h(
        "div",
        { clase: "indicadores participantes-cifras" },
        dato("Boletos", String(x.boletos), `en ${cuantos(x.rifas, "rifa", "rifas")}`),
        x.pagado + x.debeBoletos > 0 ? dato("Pagó de boletos", fmtPesos(x.pagado), "de rifas que se venden") : null,
        x.debeBoletos ? dato("Debe de boletos", fmtPesos(x.debeBoletos), "apartados sin pagar", true) : null,
        dato("Compró con boleto", fmtPesos(x.comprado), x.dias ? x.dias === 1 ? "en un solo día" : `en ${x.dias} días distintos` : "sin compras ligadas"),
        dato("Debe de esas compras", fmtPesos(x.debeCompras), x.debeCompras ? "de lo que le dio boleto" : "está al corriente", x.debeCompras > 0),
        dato("Premios", String(x.premios.length), x.premios.length ? x.premios.map((r) => r.premio).join(", ") : "todavía no gana"),
      ),
      h(
        "div",
        { clase: "formulario-rejilla" },
        h("div", { clase: "formulario-principal" }, h("section", { clase: "panel" }, h("h2", null, "Sus rifas"), h("div", { clase: "participante-rifas" }, rifas.map(({ r, suyos }) => rifaDe(p, r, suyos))))),
        h("aside", { clase: "formulario-lateral" }, registro ? seccionPermisos(p, registro) : null, registro ? seccionMensajes(mensajes) : null),
      ),
    );
  }

  function rifaDe(p: Participante, r: Rifa, suyos: BoletoRifa[]): HTMLElement {
    const compra = (b: BoletoRifa) => (b.pedidoId === null ? null : (compras?.get(b.pedidoId) ?? null));
    const gano = r.estado === "sorteada" && suyos.some((b) => b.numero === r.ganador);
    const como = (b: BoletoRifa): string => {
      if (r.ganador === b.numero) return "ganó";
      switch (participacion(b, compra(b))) {
        case "participa": return r.estado === "abierta" ? "participa" : "participó";
        case "sin_pagar": return `debe ${fmtPesos(r.precioBoleto)}`;
        case "sin_entregar": return "entra al entregarse su compra";
        case "cancelada": return "venta cancelada";
      }
    };
    const premio = !gano ? null : [r.ganadorAvisadoEn ? `avisado el ${dia(r.ganadorAvisadoEn)}` : "falta avisarle", r.premioEntregadoEn ? `entregado el ${dia(r.premioEntregadoEn)}` : "falta entregarlo"].join(" · ");
    return h(
      "article",
      { clase: "participante-rifa" },
      h(
        "div",
        { clase: "participante-rifa-cabecera" },
        h("div", null, h("a", { clase: "enlace", href: `#/rifas/${r.id}` }, r.nombre), h("p", { clase: "renglon-detalle" }, r.estado === "abierta" ? "Abierta" : r.estado === "cancelada" ? "Cancelada" : `Sorteada${r.sorteadaEn ? ` el ${dia(r.sorteadaEn)}` : ""}`)),
        p.telefono && mensajesPosibles(r, suyos, compras, p.sinCuenta).length
          ? h(
              "button",
              {
                type: "button",
                clase: "boton boton-fantasma boton-chico boton-con-icono",
                al: { click: () => void escribirle({ rifa: r, participante: p, boletos: suyos, compras, registro }).then((x) => (x.cambio ? refrescar() : undefined)) },
              },
              iconoWhatsApp(),
              "Escribirle",
            )
          : null,
      ),
      premio ? h("p", { clase: "rifa-hallados" }, `🎁 ${r.premio}: ${premio}`) : null,
      h(
        "ul",
        { clase: "rifa-comprador-compras" },
        suyos.map((b) => {
          const c = compra(b);
          const que = c ? `${[c.marca, c.perfume].filter(Boolean).join(" ")}${c.decantMl ?? c.ml ? ` ${c.decantMl ?? c.ml} ml` : ""}` : "apartado a mano";
          return h("li", null, h("span", { clase: `rifa-chip ${r.ganador === b.numero ? "ganador" : b.pagado ? "pagado" : "apartado"}` }, fmtNumero(b.numero, r.boletos)), h("span", null, `${que} · ${como(b)}`));
        }),
      ),
    );
  }

  /** Mismo WhatsApp o nombre: se avisa, y tú decides. */
  function seccionParecidos(p: Participante): HTMLElement | null {
    const lista = parecidos(p, estado.clientes);
    if (!lista.length) return null;
    return h(
      "section",
      { clase: "panel participante-parecidos" },
      h("h2", null, "¿Es la misma persona?"),
      h("p", { clase: "panel-ayuda" }, p.clienteId === null ? "Estos clientes tienen el mismo WhatsApp o el mismo nombre. Si es quien crees, liga sus boletos. No se cambia nada más." : "Hay otro cliente con el mismo WhatsApp o el mismo nombre. Revísalo antes de unirlos: unir no se puede deshacer."),
      h(
        "ul",
        { clase: "rifa-seguimiento" },
        lista.map((c) => {
          const texto = h("span", null, c.nombre, h("span", { clase: "renglon-detalle" }, ` · #${c.numeroCliente} · ${c.telefono ?? "sin WhatsApp"}`));
          if (p.clienteId !== null) return h("li", null, texto, h("a", { clase: "boton boton-fantasma boton-chico", href: `#/clientes/${p.clienteId}/unir?con=${c.id}` }, "Comparar"));
          const boton: HTMLButtonElement = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "Es este cliente");
          boton.addEventListener("click", async () => {
            const cuales = cuantos(p.boletos.length, "boleto queda ligado", "boletos quedan ligados");
            if (!(await confirmar({ titulo: `¿${p.nombre} es ${c.nombre}?`, texto: `${cuales} al cliente #${c.numeroCliente}. Los números y el resultado de las rifas no cambian.`, aceptar: "Sí, ligar" }))) return;
            await conBotonOcupado(boton, "Ligando…", async () => {
              try {
                await servicios.participantes.ligar(p, c.id);
                avisar("Boletos ligados a su cliente.", "exito");
                clave = `c${c.id}`;
                history.replaceState(history.state, "", rutaDeParticipante(clave));
              } catch (e) {
                fallo(e);
              }
              await refrescar();
            });
          });
          return h("li", null, texto, boton);
        }),
      ),
    );
  }

  function seccionPermisos(p: Participante, reg: MensajesYPermisos): HTMLElement {
    const renglon = (tipo: TipoPermiso) => {
      const v = permisoVigente(reg.permisos, p.clienteId, tipo);
      const boton = (acepta: boolean) =>
        h(
          "button",
          {
            type: "button",
            clase: `chip-forma${v?.acepta === acepta ? " elegida" : ""}`,
            "aria-pressed": String(v?.acepta === acepta),
            al: {
              click: async () => {
                const como = await pedirMotivo({
                  titulo: acepta ? "Sí quiere recibirlos" : "No quiere recibirlos",
                  texto: `${NOMBRE_PERMISO[tipo].nombre}: ${acepta ? "anota cómo te lo dijo, por si algún día hay duda." : "ya no se le podrán preparar esos mensajes. Al ganador siempre se le avisa."}`,
                  aceptar: "Guardar",
                  ejemplo: "Me lo dijo por WhatsApp",
                  etiqueta: "¿Cómo te lo dijo?",
                  peligro: false,
                });
                if (como === null) return;
                try {
                  await servicios.participantes.anotarPermiso(p.clienteId!, tipo, acepta, como);
                  avisar("Anotado.", "exito");
                  await refrescar();
                } catch (e) {
                  fallo(e);
                }
              },
            },
          },
          acepta ? "Sí quiere" : "No quiere",
        );
      return h(
        "li",
        null,
        h("span", null, NOMBRE_PERMISO[tipo].nombre, h("span", { clase: "renglon-detalle participante-permiso" }, v ? `${v.como} · ${dia(v.creadoEn)}` : `Sin preguntar. ${NOMBRE_PERMISO[tipo].ayuda}`)),
        h("span", { clase: "chips-forma", role: "group", "aria-label": NOMBRE_PERMISO[tipo].nombre }, boton(true), boton(false)),
      );
    };
    return h(
      "section",
      { clase: "panel" },
      h("h2", null, "Qué mensajes quiere"),
      p.clienteId === null ? h("p", { clase: "panel-ayuda" }, "Para anotarlo, primero liga sus boletos a un cliente.") : h("ul", { clase: "rifa-seguimiento" }, renglon("avisos"), renglon("promociones")),
    );
  }

  function seccionMensajes(mensajes: Mensaje[]): HTMLElement {
    const nombreDe = new Map(datos.rifas.map((r) => [r.id, r.nombre]));
    const marcar = (m: Mensaje, aEstado: EstadoMensaje, texto: string, clase: string) => {
      const b: HTMLButtonElement = h("button", { type: "button", clase: `boton boton-chico ${clase}` }, texto);
      b.addEventListener("click", () =>
        void conBotonOcupado(b, "Guardando…", async () => {
          try {
            await servicios.participantes.marcar(m.id, aEstado);
            await refrescar();
          } catch (e) {
            fallo(e);
          }
        }),
      );
      return b;
    };
    return h(
      "section",
      { clase: "panel" },
      h("h2", null, "Mensajes"),
      mensajes.length
        ? h(
            "ul",
            { clase: "participante-mensajes" },
            mensajes.map((m) =>
              h(
                "li",
                { clase: m.estado },
                h("p", null, h("strong", null, NOMBRE_MENSAJE[m.tipo]), h("span", { clase: "renglon-detalle" }, ` · ${m.clave !== null ? "seguimiento" : m.rifaId === null ? "rifa borrada" : (nombreDe.get(m.rifaId) ?? "")}`)),
                h("p", { clase: "renglon-detalle" }, `${NOMBRE_ESTADO_MENSAJE[m.estado]} · ${dia(m.enviadoEn ?? m.preparadoEn)}`),
                h("details", null, h("summary", null, "Ver mensaje"), h("p", { clase: "participante-texto" }, m.texto)),
                m.estado === "preparado"
                  ? h("div", { clase: "participante-botones" }, marcar(m, "enviado", "Ya lo envié", "boton-primario"), marcar(m, "descartado", "No lo envié", "boton-fantasma"))
                  : m.estado === "enviado"
                    ? h("div", { clase: "participante-botones" }, marcar(m, "preparado", "Quitar marca", "boton-fantasma"))
                    : null,
              ),
            ),
          )
        : h("p", { clase: "panel-ayuda" }, "Aquí queda lo que le escribas desde sus rifas."),
    );
  }

  return raiz;
}
