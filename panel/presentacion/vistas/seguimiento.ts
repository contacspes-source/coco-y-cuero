/** Clientes → Seguimiento: a quién escribirle hoy, por qué, y con el mensaje listo. */
import "../../seguimiento.css";
import type { ClienteAdmin, Mensaje, SeguimientoPendiente } from "../../../compartido/tipos";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { NOMBRE_MENSAJE } from "../../negocio/participantes";
import { MOTIVOS, motivoDe, resultadosDe, sinConfirmar, textoDeSeguimiento } from "../../negocio/seguimiento";
import { estado, recargarClientes, servicios } from "../estado";
import type { ChatPorAbrir } from "../abrir-whatsapp";
import { mandarPorWhatsApp, type OpcionesDeEnvio, type ResultadoDeMensaje } from "../mensaje-whatsapp";
import { enlaceVolver } from "../navegacion";
import { avisar, cargando, conBotonOcupado, estadoDeError, h, iconoWhatsApp, vaciar } from "../ui";

export function vistaSeguimiento(alSesionVencida: () => void): HTMLElement {
  const cuerpo = h("div", { clase: "seguimiento" }, cargando());
  let omitido: { id: number; nombre: string } | null = null;

  const fallo = (e: unknown) => {
    avisar(mensajeDe(e), "error");
    if (esDeSesion(e)) alSesionVencida();
  };

  const cargar = async () => {
    try {
      // los resultados miran quién ya abrió su cuenta o volvió a comprar
      const [datos] = await Promise.all([servicios.seguimiento.cargar(), recargarClientes()]);
      if (!datos) vaciar(cuerpo, h("p", { clase: "nota-suave" }, "El seguimiento se activa al aplicar la migración 050 en Supabase."));
      else pintar(datos.pendientes, datos.mensajes);
    } catch (e) {
      vaciar(cuerpo, estadoDeError(mensajeDe(e), () => void cargar()));
      if (esDeSesion(e)) alSesionVencida();
    }
  };

  const clienteDe = (s: SeguimientoPendiente) => estado.clientes.find((c) => c.id === s.clienteId);

  const escribir = (s: SeguimientoPendiente, c: ClienteAdmin, enLista: Pick<OpcionesDeEnvio, "avance" | "haySiguiente" | "chat"> = {}) =>
    mandarPorWhatsApp({
      persona: { nombre: c.nombre, telefono: c.telefono, clienteId: c.id },
      detalle: motivoDe(s),
      ...enLista,
      mensajes: [
        {
          nombre: NOMBRE_MENSAJE[s.tipo],
          impedimento: null, // la base ya quitó a quien no quiere promociones
          aviso: null,
          conEnlace: s.tipo === "cuenta",
          texto: () =>
            s.tipo === "cuenta" && !s.datos.veces
              ? servicios.lealtad.cargar(c.id).catch(() => null).then((t) => textoDeSeguimiento(s, c.nombre, t))
              : textoDeSeguimiento(s, c.nombre),
          preparar: (texto) => servicios.seguimiento.preparar(s, texto),
        },
      ],
    });

  async function unoPorUno(lista: SeguimientoPendiente[]) {
    let cambio = false;
    let chat: ChatPorAbrir | null = null;
    for (const [i, s] of lista.entries()) {
      const x: ResultadoDeMensaje = await escribir(s, clienteDe(s)!, { avance: `${i + 1} de ${lista.length}`, haySiguiente: i + 1 < lista.length, chat });
      cambio ||= x.cambio;
      chat = x.chat;
      if (!x.seguir) break;
    }
    if (cambio) await cargar();
  }

  function pintar(todos: SeguimientoPendiente[], mensajes: Mensaje[]) {
    const pendientes = todos.filter(clienteDe);
    const r = resultadosDe(mensajes, estado.clientes);
    const deshacer = h("button", { type: "button", clase: "enlace" }, "Deshacer");
    if (omitido) {
      const { id } = omitido;
      deshacer.addEventListener("click", () =>
        void conBotonOcupado(deshacer, "Deshaciendo…", async () => {
          try {
            await servicios.seguimiento.deshacerOmitir(id);
            omitido = null;
            await cargar();
          } catch (e) {
            fallo(e);
          }
        }),
      );
    }
    vaciar(
      cuerpo,
      omitido ? h("p", { clase: "nota-suave", role: "status" }, `No le escribirás a ${omitido.nombre} por esto. `, deshacer) : null,
      r.escritos
        ? h(
            "div",
            { clase: "indicadores" },
            dato("Les has escrito", String(r.escritos), r.escritos === 1 ? "cliente" : "clientes"),
            r.invitados ? dato("Abrieron su cuenta", `${r.abrieron} de ${r.invitados}`, "de los que invitaste") : null,
            r.compraron === null ? null : dato("Compraron después", `${r.compraron} de ${r.escritos}`, "tras tu primer mensaje"),
          )
        : null,
      pendientes.length
        ? null
        : h("p", { clase: "nota-suave" }, "Hoy no hay a quién escribirle. La lista se llena sola con las compras, los sellos y los regalos."),
      ...MOTIVOS.map((m) => {
        const suyos = pendientes.filter((s) => s.tipo === m.tipo);
        if (!suyos.length) return null;
        return h(
          "section",
          { clase: "bloque" },
          h(
            "header",
            { clase: "bloque-cabecera seguimiento-cabecera" },
            h("div", null, h("h2", null, `${m.titulo} (${suyos.length})`), h("p", { clase: "vista-sub" }, m.ayuda)),
            suyos.length > 1 ? h("button", { type: "button", clase: "boton boton-primario boton-chico", al: { click: () => void unoPorUno(suyos) } }, "Escribirles uno por uno") : null,
          ),
          h("ul", { clase: "seguimiento-lista" }, suyos.map((s) => renglon(s, clienteDe(s)!, sinConfirmar(s, mensajes)))),
        );
      }),
    );
  }

  function renglon(s: SeguimientoPendiente, c: ClienteAdmin, abierto: Mensaje | null): HTMLElement {
    const accion = (texto: string, clase: string, ocupado: string, hacer: () => Promise<void>) => {
      const b: HTMLButtonElement = h("button", { type: "button", clase: `boton boton-chico ${clase}` }, texto);
      b.addEventListener("click", () =>
        void conBotonOcupado(b, ocupado, async () => {
          try {
            await hacer();
            await cargar();
          } catch (e) {
            fallo(e);
          }
        }),
      );
      return b;
    };
    return h(
      "li",
      null,
      h(
        "div",
        { clase: "seguimiento-quien" },
        h("a", { clase: "producto-nombre", href: `#/clientes/${c.id}` }, c.nombre),
        h("span", { clase: "producto-detalle" }, motivoDe(s)),
        abierto ? h("span", { clase: "producto-detalle seguimiento-abierto" }, "Abriste WhatsApp y falta confirmar si lo enviaste") : null,
      ),
      h(
        "div",
        { clase: "seguimiento-acciones" },
        accion("Omitir", "boton-fantasma", "Omitiendo…", async () => {
          omitido = { id: await servicios.seguimiento.omitir(s), nombre: c.nombre };
          avisar("Omitido. Arriba lo puedes deshacer.", "info");
        }),
        abierto ? accion("Ya lo envié", "boton-fantasma", "Guardando…", () => servicios.seguimiento.confirmar(abierto.id)) : null,
        h("button", { type: "button", clase: "boton boton-fantasma boton-chico boton-con-icono", al: { click: () => void escribir(s, c).then((x) => (x.cambio ? cargar() : undefined)) } }, iconoWhatsApp(), "Escribir"),
      ),
    );
  }

  void cargar();
  return h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, enlaceVolver("#/clientes"), h("h1", null, "Seguimiento"), h("p", { clase: "vista-sub" }, "A quién escribirle hoy y por qué. Se abre WhatsApp con el mensaje escrito y tú lo envías.")),
    ),
    cuerpo,
  );
}

function dato(titulo: string, valor: string, nota: string): HTMLElement {
  return h("div", { clase: "indicador-dato" }, h("span", { clase: "indicador-titulo" }, titulo), h("span", { clase: "indicador-valor" }, valor), h("span", { clase: "indicador-nota" }, nota));
}
