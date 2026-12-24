/**
 * Diálogo para mandar un mensaje por WhatsApp: eliges cuál, lo cambias
 * si quieres y abres WhatsApp. Abrirlo solo lo deja preparado; después
 * dices tú si de verdad lo mandaste. Lo usan las rifas y el seguimiento.
 */
import { enlaceParaCuenta } from "../../compartido/enlace-cuenta";
import { mensajeDe } from "../negocio/errores";
import { LUGAR_DEL_ENLACE } from "../negocio/participantes";
import { origenParaQr } from "../negocio/ventas";
import { aModoWhatsApp, MODOS_WHATSAPP } from "../negocio/whatsapp";
import { guardarModoWhatsApp, modoWhatsApp, pedirChat, type ChatPorAbrir } from "./abrir-whatsapp";
import { servicios } from "./estado";
import { conBotonOcupado, h, iconoWhatsApp, vaciar } from "./ui";

export interface MensajeListo {
  nombre: string;
  /** por qué no se le puede mandar; null = sí se puede */
  impedimento: string | null;
  /** algo que conviene saber antes de mandarlo */
  aviso: string | null;
  /** lleva LUGAR_DEL_ENLACE: al abrir WhatsApp se crea su enlace personal */
  conEnlace: boolean;
  texto: () => string | Promise<string>;
  /** lo guarda como preparado y devuelve su id */
  preparar: (texto: string) => Promise<number>;
}

export interface OpcionesDeEnvio {
  persona: { nombre: string; telefono: string | null; clienteId: number | null };
  detalle: string;
  /** el primero que se pueda mandar sale elegido */
  mensajes: MensajeListo[];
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

export function mandarPorWhatsApp(o: OpcionesDeEnvio): Promise<ResultadoDeMensaje> {
  const { persona: p, mensajes } = o;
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
      h("p", { clase: "dialogo-sub" }, `${o.detalle} · ${p.telefono ?? "sin WhatsApp"}`),
    ];

    let m = mensajes.find((x) => x.impedimento === null) ?? mensajes[0]!;

    function pintarTexto(escrito: string | null = null, problema = "") {
      const actual = m;
      const no = actual.impedimento;
      const texto = h("textarea", { rows: 7, maxlength: 2000, "aria-label": "Mensaje" });
      const falla = h("p", { clase: "rifa-aviso alerta", hidden: !problema, role: "alert" }, problema);
      const abrir = h("button", { type: "button", clase: "boton boton-primario boton-con-icono" }, iconoWhatsApp(), "Abrir WhatsApp");
      const alDia = () => {
        abrir.disabled = texto.disabled || !(actual.conEnlace ? texto.value.includes(LUGAR_DEL_ENLACE) : texto.value.trim());
      };
      texto.addEventListener("input", alDia);
      if (escrito !== null) texto.value = escrito;
      else {
        texto.disabled = true;
        void Promise.resolve(actual.texto()).then((t) => {
          if (actual !== m) return;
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
        mensajes.length > 1
          ? h(
              "div",
              { clase: "chips-forma", role: "group", "aria-label": "Qué mensaje" },
              mensajes.map((x) => h("button", { type: "button", clase: `chip-forma${x === actual ? " elegida" : ""}`, "aria-pressed": String(x === actual), al: { click: () => { m = x; pintarTexto(); } } }, x.nombre)),
            )
          : h("p", { clase: "dialogo-tipo" }, actual.nombre),
        no
          ? h("p", { clase: "rifa-aviso alerta" }, no)
          : actual.aviso
            ? h("p", { clase: "rifa-aviso" }, actual.aviso)
            : null,
        no ? null : texto,
        no || !actual.conEnlace ? null : h("p", { clase: "dialogo-sub" }, `Su enlace se crea al abrir WhatsApp y toma el lugar de ${LUGAR_DEL_ENLACE}. Sirve una vez, vence en 7 días y anula el que tuviera antes.`),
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
      const select = h("select", null, MODOS_WHATSAPP.map((x) => h("option", { value: x.clave }, x.nombre)));
      select.value = modoWhatsApp();
      select.addEventListener("change", () => guardarModoWhatsApp(aModoWhatsApp(select.value)));
      return h("label", { clase: "mensaje-modo" }, "Abrir con", select);
    }

    /** Lleva el chat a su mensaje y lo guarda como preparado. La invitación lleva un enlace de un solo uso, que se crea hasta aquí. */
    async function abrirChat(chat: ChatPorAbrir, escrito: string | null) {
      const actual = m;
      const texto = (escrito ?? (await actual.texto())).trim();
      let final = texto;
      if (actual.conEnlace) {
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
      pintarConfirmar(actual.preparar(texto), texto);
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
      if (m.impedimento === null) {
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
