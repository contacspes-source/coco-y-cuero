/**
 * Diálogo para mandar un mensaje por WhatsApp: eliges cuál, lo cambias
 * si quieres y abres WhatsApp. Abrirlo solo lo deja preparado; después
 * dices tú si de verdad lo mandaste. Lo usan las rifas y el seguimiento.
 */
import { enlaceParaCuenta } from "../../compartido/enlace-cuenta";
import { mensajeDe } from "../negocio/errores";
import { LUGAR_DEL_ENLACE } from "../negocio/participantes";
import { enlaceWhatsApp, origenParaQr } from "../negocio/ventas";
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
}

/** `cambio`: algo se guardó y hay que recargar. `seguir`: false = cerró el diálogo. */
export function mandarPorWhatsApp(o: OpcionesDeEnvio): Promise<{ cambio: boolean; seguir: boolean }> {
  const { persona: p, mensajes } = o;
  return new Promise((resolver) => {
    let cambio = false;
    let seguir = false;
    const dialogo = h("dialog", { clase: "dialogo dialogo-mensaje", "aria-label": `Mensaje para ${p.nombre}` });
    const terminar = (continua: boolean) => {
      seguir = continua;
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

    function pintarTexto() {
      const actual = m;
      const no = actual.impedimento;
      const texto = h("textarea", { rows: 7, maxlength: 2000, "aria-label": "Mensaje" });
      const abrir = h("a", { clase: "boton boton-primario boton-con-icono", target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Abrir WhatsApp");
      const falla = h("p", { clase: "rifa-aviso alerta", hidden: true, role: "alert" });
      const alDia = () => {
        const listo = actual.conEnlace ? texto.value.includes(LUGAR_DEL_ENLACE) : texto.value.trim();
        const url = listo ? enlaceWhatsApp(p.telefono, texto.value.trim()) : null;
        if (url) abrir.setAttribute("href", url);
        else abrir.removeAttribute("href");
        abrir.setAttribute("aria-disabled", String(url === null));
      };
      texto.addEventListener("input", alDia);
      if (!no) {
        const sugerido = actual.texto();
        if (typeof sugerido === "string") texto.value = sugerido;
        else {
          texto.disabled = true;
          void sugerido.then((t) => {
            texto.value = t;
            texto.disabled = false;
            alDia();
          });
        }
      }
      alDia();
      // el enlace abre WhatsApp; aparte se guarda como preparado
      abrir.addEventListener("click", (e) => {
        if (!abrir.hasAttribute("href")) return;
        if (actual.conEnlace) {
          e.preventDefault();
          void abrirConEnlace(actual, texto.value, falla);
          return;
        }
        pintarConfirmar(actual.preparar(texto.value));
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
        h(
          "div",
          { clase: "dialogo-acciones" },
          boton(o.avance ? "Terminar" : "Cancelar", "boton-fantasma", () => terminar(false)),
          o.avance ? boton("Saltar", "boton-fantasma", () => terminar(true)) : null,
          no ? null : abrir,
        ),
      );
    }

    /** La invitación lleva un enlace de un solo uso: se crea hasta que de verdad se va a mandar. */
    async function abrirConEnlace(actual: MensajeListo, texto: string, falla: HTMLElement) {
      // la ventana se abre con el toque; si esperara al enlace, el navegador la bloquearía
      const ventana = window.open("", "_blank");
      if (!ventana) {
        falla.textContent = "El navegador bloqueó la ventana de WhatsApp. Permite ventanas emergentes y vuelve a intentarlo.";
        falla.hidden = false;
        return;
      }
      ventana.opener = null;
      try {
        const { codigo } = await servicios.ventas.crearEnlaceCuenta(p.clienteId!);
        ventana.location.href = enlaceWhatsApp(p.telefono, texto.trim().replaceAll(LUGAR_DEL_ENLACE, enlaceParaCuenta(origenParaQr(location.hostname, location.origin), codigo)))!;
      } catch (e) {
        ventana.close();
        falla.textContent = `No se pudo crear su enlace: ${mensajeDe(e)}`;
        falla.hidden = false;
        return;
      }
      pintarConfirmar(actual.preparar(texto));
    }

    /** Segundo paso: solo tú sabes si lo mandaste. */
    function pintarConfirmar(guardado: Promise<number>) {
      const nota = h("p", { clase: "rifa-aviso alerta", hidden: true, role: "alert" });
      const problema = (e: unknown) => {
        nota.textContent = `No quedó en el historial: ${mensajeDe(e)}`;
        nota.hidden = false;
      };
      guardado.then(() => (cambio = true), problema);
      vaciar(
        dialogo,
        ...cabecera(),
        h("p", { clase: "dialogo-tipo" }, "¿Se lo enviaste?"),
        h("p", { clase: "dialogo-sub" }, "Se abrió WhatsApp con el mensaje escrito. Márcalo solo si ya le diste enviar."),
        nota,
        h(
          "div",
          { clase: "dialogo-acciones" },
          boton("Todavía no", "boton-fantasma", (b) => void conBotonOcupado(b, "Guardando…", () => guardado.then(() => undefined, () => undefined)).then(() => terminar(true))),
          boton("Ya lo envié", "boton-primario", (b) =>
            void conBotonOcupado(b, "Guardando…", async () => {
              let id: number;
              try {
                id = await guardado;
              } catch {
                return terminar(true); // el aviso ya se vio: no hay nada que marcar
              }
              try {
                await servicios.participantes.marcar(id, "enviado");
                terminar(true);
              } catch (e) {
                problema(e);
              }
            }),
          ),
        ),
      );
    }

    dialogo.addEventListener("close", () => {
      resolver({ cambio, seguir });
      dialogo.remove();
    });
    pintarTexto();
    document.body.append(dialogo);
    dialogo.showModal();
  });
}
