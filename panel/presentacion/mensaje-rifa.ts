/**
 * Diálogo para escribirle a un participante: eliges el mensaje, lo
 * cambias si quieres y abres WhatsApp. Abrirlo solo lo deja preparado;
 * después dices tú si de verdad lo mandaste.
 */
import type { BoletoRifa, CompraDeBoleto, MensajesYPermisos, Rifa, TipoMensaje } from "../../compartido/tipos";
import { mensajeDe } from "../negocio/errores";
import { enlaceParaCuenta } from "../../compartido/enlace-cuenta";
import { impedimento, LUGAR_DEL_ENLACE, mensajesDe, mensajesPosibles, NOMBRE_MENSAJE, previosDe, textoDeCuenta, textoMensaje, ultimoEnviado, type Participante } from "../negocio/participantes";
import { origenParaQr } from "../negocio/ventas";
import { aModoWhatsApp, MODOS_WHATSAPP } from "../negocio/whatsapp";
import { guardarModoWhatsApp, modoWhatsApp, pedirChat, type ChatPorAbrir } from "./abrir-whatsapp";
import { servicios } from "./estado";
import { conBotonOcupado, h, iconoWhatsApp, vaciar } from "./ui";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Mexico_City" });

export interface OpcionesDeMensaje {
  rifa: Rifa;
  participante: Participante;
  /** sus boletos de esa rifa */
  boletos: BoletoRifa[];
  compras: ReadonlyMap<number, CompraDeBoleto> | null;
  /** null = falta la migración 049: se abre WhatsApp, pero no queda historial */
  registro: MensajesYPermisos | null;
  tipo?: TipoMensaje;
  /** al escribirles uno por uno: "3 de 12" */
  avance?: string;
  /** hay otra persona después: al confirmar se abre su chat en el mismo toque */
  haySiguiente?: boolean;
  /** viene del anterior: se abre sin volver a preguntar */
  chat?: ChatPorAbrir | null;
}

const BLOQUEADA = "El navegador bloqueó la ventana de WhatsApp. Permite ventanas emergentes y vuelve a intentarlo.";

export interface ResultadoDeMensaje {
  /** algo se guardó y hay que recargar */
  cambio: boolean;
  /** false = cerró el diálogo */
  seguir: boolean;
  /** ya pidió abrir el chat del siguiente */
  chat: ChatPorAbrir | null;
}

export function escribirle(o: OpcionesDeMensaje): Promise<ResultadoDeMensaje> {
  const { rifa: r, participante: p } = o;
  return new Promise((resolver) => {
    let cambio = false;
    let seguir = false;
    let chatSiguiente: ChatPorAbrir | null = null;
    const dialogo = h("dialog", { clase: "dialogo dialogo-mensaje", "aria-label": `Mensaje para ${p.nombre}` });
    const terminar = (continua: boolean, chat: ChatPorAbrir | null = null) => {
      seguir = continua;
      chatSiguiente = chat;
      dialogo.close();
    };
    const boton = (texto: string, clase: string, click: (b: HTMLButtonElement) => void) => {
      const b: HTMLButtonElement = h("button", { type: "button", clase: `boton ${clase}` }, texto);
      b.addEventListener("click", () => click(b));
      return b;
    };
    const cabecera = () => [
      o.avance ? h("p", { clase: "renglon-marca" }, o.avance) : null,
      h("h2", null, p.nombre),
      h("p", { clase: "dialogo-sub" }, `${r.nombre} · ${p.telefono ?? "sin WhatsApp"}`),
    ];

    const posibles = o.tipo ? [o.tipo] : mensajesPosibles(r, o.boletos, o.compras, p.sinCuenta);
    const permisos = o.registro?.permisos ?? [];
    let tipo = posibles.find((t) => impedimento(p, t, permisos) === null) ?? posibles[0]!;

    /** El texto sugerido. En la invitación, sin su tarjeta (o si falla) va sin sellos. */
    const sugerido = async (): Promise<string> =>
      tipo === "cuenta" ? textoDeCuenta(p.nombre, await servicios.lealtad.cargar(p.clienteId!).catch(() => null)) : textoMensaje(tipo, r, p.nombre, o.boletos, o.compras);

    function pintarTexto(escrito: string | null = null, problema = "") {
      const no = impedimento(p, tipo, permisos);
      const previos = o.registro ? previosDe(mensajesDe(p, o.registro.mensajes), r.id, tipo) : [];
      const enviado = ultimoEnviado(previos);
      const texto = h("textarea", { rows: 7, maxlength: 2000, "aria-label": "Mensaje" });
      const falla = h("p", { clase: "rifa-aviso alerta", hidden: !problema, role: "alert" }, problema);
      const abrir = h("button", { type: "button", clase: "boton boton-primario boton-con-icono" }, iconoWhatsApp(), "Abrir WhatsApp");
      const alDia = () => {
        abrir.disabled = texto.disabled || !(tipo === "cuenta" ? texto.value.includes(LUGAR_DEL_ENLACE) : texto.value.trim());
      };
      texto.addEventListener("input", alDia);
      if (escrito !== null) texto.value = escrito;
      else {
        texto.disabled = true;
        const para = tipo;
        void sugerido().then((t) => {
          if (para !== tipo) return;
          texto.value = t;
          texto.disabled = false;
          alDia();
        });
      }
      alDia();
      abrir.addEventListener("click", () => {
        const chat = pedirChat();
        if (chat) void abrirChat(chat, texto.value);
        else {
          falla.textContent = BLOQUEADA;
          falla.hidden = false;
        }
      });
      vaciar(
        dialogo,
        ...cabecera(),
        posibles.length > 1
          ? h(
              "div",
              { clase: "chips-forma", role: "group", "aria-label": "Qué mensaje" },
              posibles.map((t) => h("button", { type: "button", clase: `chip-forma${t === tipo ? " elegida" : ""}`, "aria-pressed": String(t === tipo), al: { click: () => { tipo = t; pintarTexto(); } } }, NOMBRE_MENSAJE[t])),
            )
          : h("p", { clase: "dialogo-tipo" }, NOMBRE_MENSAJE[tipo]),
        no
          ? h("p", { clase: "rifa-aviso alerta" }, no)
          : enviado
            ? h("p", { clase: "rifa-aviso" }, `Este ya se lo enviaste el ${fecha.format(new Date(enviado.enviadoEn!))}.`)
            : null,
        no ? null : texto,
        no || tipo !== "cuenta" ? null : h("p", { clase: "dialogo-sub" }, `Su enlace se crea al abrir WhatsApp y toma el lugar de ${LUGAR_DEL_ENLACE}. Sirve una vez, vence en 7 días y anula el que tuviera antes.`),
        falla,
        no ? null : selectorDeModo(),
        h(
          "div",
          { clase: "dialogo-acciones" },
          boton(o.avance ? "Terminar" : "Cancelar", "boton-fantasma", () => terminar(false)),
          o.avance ? boton("Saltar", "boton-fantasma", () => terminar(true)) : null,
          no ? null : abrir,
        ),
      );
    }

    /** Con qué se abre en este aparato; queda guardado. */
    function selectorDeModo(): HTMLElement {
      const select = h("select", null, MODOS_WHATSAPP.map((m) => h("option", { value: m.clave }, m.nombre)));
      select.value = modoWhatsApp();
      select.addEventListener("change", () => guardarModoWhatsApp(aModoWhatsApp(select.value)));
      return h("label", { clase: "mensaje-modo" }, "Abrir con", select);
    }

    /** Lleva el chat a su mensaje y lo guarda como preparado. La invitación lleva un enlace de un solo uso, que se crea hasta aquí. */
    async function abrirChat(chat: ChatPorAbrir, escrito: string | null) {
      const texto = (escrito ?? (await sugerido())).trim();
      let final = texto;
      if (tipo === "cuenta") {
        try {
          const { codigo } = await servicios.ventas.crearEnlaceCuenta(p.clienteId!);
          final = texto.replaceAll(LUGAR_DEL_ENLACE, enlaceParaCuenta(origenParaQr(location.hostname, location.origin), codigo));
        } catch (e) {
          chat.cancelar();
          pintarTexto(texto, `No se pudo crear su enlace: ${mensajeDe(e)}`);
          return;
        }
      }
      chat.ir(p.telefono!, final);
      pintarConfirmar(servicios.participantes.preparar(r.id, tipo, p.telefono!, texto), texto);
    }

    /** Segundo paso: solo tú sabes si lo mandaste. En la lista, el mismo botón abre el siguiente. */
    function pintarConfirmar(guardado: Promise<number>, texto: string) {
      const nota = h("p", { clase: "rifa-aviso alerta", hidden: true, role: "alert" });
      const problema = (e: unknown) => {
        nota.textContent = `No quedó en el historial: ${mensajeDe(e)}`;
        nota.hidden = false;
      };
      guardado.then(() => (cambio = true), problema);
      const luego = o.haySiguiente ? " y abrir el siguiente" : "";
      const enviado = boton(`Ya lo envié${luego}`, "boton-primario", (b) => {
        // se pide en el toque; si el navegador la bloquea, el siguiente se abre con su propio botón
        const chat = o.haySiguiente ? pedirChat() : null;
        void conBotonOcupado(b, "Guardando…", async () => {
          let id: number;
          try {
            id = await guardado;
          } catch {
            return terminar(true, chat); // el aviso ya se vio: no hay nada que marcar
          }
          try {
            await servicios.participantes.marcar(id, "enviado");
            terminar(true, chat);
          } catch (e) {
            chat?.cancelar();
            problema(e);
          }
        });
      });
      vaciar(
        dialogo,
        ...cabecera(),
        h("p", { clase: "dialogo-tipo" }, "¿Se lo enviaste?"),
        h("p", { clase: "dialogo-sub" }, "Se abrió WhatsApp con el mensaje escrito. Márcalo solo si ya le diste enviar."),
        nota,
        h("p", { clase: "dialogo-sub" }, h("button", { type: "button", clase: "enlace", al: { click: () => pintarTexto(texto) } }, "¿No se abrió? Ver el mensaje")),
        h(
          "div",
          { clase: "dialogo-acciones" },
          o.avance ? boton("Terminar", "boton-fantasma", (b) => void conBotonOcupado(b, "Guardando…", () => guardado.then(() => undefined, () => undefined)).then(() => terminar(false))) : null,
          boton(o.haySiguiente ? "No lo envié, siguiente" : "Todavía no", "boton-fantasma", (b) => {
            const chat = o.haySiguiente ? pedirChat() : null;
            void conBotonOcupado(b, "Guardando…", () => guardado.then(() => undefined, () => undefined)).then(() => terminar(true, chat));
          }),
          enviado,
        ),
      );
      enviado.focus();
    }

    dialogo.addEventListener("close", () => {
      resolver({ cambio, seguir, chat: chatSiguiente });
      dialogo.remove();
    });
    if (o.chat) {
      if (impedimento(p, tipo, permisos) === null) {
        vaciar(dialogo, ...cabecera(), h("p", { clase: "dialogo-sub" }, "Abriendo WhatsApp…"));
        void abrirChat(o.chat, null);
      } else {
        o.chat.cancelar();
        pintarTexto();
      }
    } else pintarTexto();
    document.body.append(dialogo);
    dialogo.showModal();
  });
}
