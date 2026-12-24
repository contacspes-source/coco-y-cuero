/**
 * Diálogo para escribirle a un participante: eliges el mensaje, lo
 * cambias si quieres y abres WhatsApp. Abrirlo solo lo deja preparado;
 * después dices tú si de verdad lo mandaste.
 */
import type { BoletoRifa, CompraDeBoleto, MensajesYPermisos, Rifa, TipoMensaje } from "../../compartido/tipos";
import { mensajeDe } from "../negocio/errores";
import { impedimento, mensajesDe, mensajesPosibles, NOMBRE_MENSAJE, textoMensaje, ultimoEnviado, type Participante } from "../negocio/participantes";
import { enlaceWhatsApp } from "../negocio/ventas";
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
}

/** `cambio`: algo se guardó y hay que recargar. `seguir`: false = cerró el diálogo. */
export function escribirle(o: OpcionesDeMensaje): Promise<{ cambio: boolean; seguir: boolean }> {
  const { rifa: r, participante: p } = o;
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
      h("p", { clase: "dialogo-sub" }, `${r.nombre} · ${p.telefono ?? "sin WhatsApp"}`),
    ];

    const posibles = o.tipo ? [o.tipo] : mensajesPosibles(r, o.boletos, o.compras);
    const permisos = o.registro?.permisos ?? [];
    let tipo = posibles.find((t) => impedimento(p, t, permisos) === null) ?? posibles[0]!;

    function pintarTexto() {
      const no = impedimento(p, tipo, permisos);
      const previos = o.registro ? mensajesDe(p, o.registro.mensajes).filter((m) => m.rifaId === r.id && m.tipo === tipo) : [];
      const enviado = ultimoEnviado(previos);
      const texto = h("textarea", { rows: 7, maxlength: 2000, "aria-label": "Mensaje" });
      texto.value = textoMensaje(tipo, r, p.nombre, o.boletos, o.compras);
      const abrir = h("a", { clase: "boton boton-primario boton-con-icono", target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Abrir WhatsApp");
      const alDia = () => {
        const url = texto.value.trim() ? enlaceWhatsApp(p.telefono, texto.value.trim()) : null;
        if (url) abrir.setAttribute("href", url);
        else abrir.removeAttribute("href");
        abrir.setAttribute("aria-disabled", String(url === null));
      };
      texto.addEventListener("input", alDia);
      alDia();
      // el enlace abre WhatsApp; aparte se guarda como preparado
      abrir.addEventListener("click", () => {
        if (!abrir.hasAttribute("href")) return;
        pintarConfirmar(servicios.participantes.preparar(r.id, tipo, p.telefono!, texto.value));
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
        h(
          "div",
          { clase: "dialogo-acciones" },
          boton(o.avance ? "Terminar" : "Cancelar", "boton-fantasma", () => terminar(false)),
          o.avance ? boton("Saltar", "boton-fantasma", () => terminar(true)) : null,
          no ? null : abrir,
        ),
      );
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
