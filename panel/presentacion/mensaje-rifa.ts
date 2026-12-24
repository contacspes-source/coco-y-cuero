/**
 * Diálogo para escribirle a un participante: eliges el mensaje, lo
 * cambias si quieres y abres WhatsApp. Abrirlo solo lo deja preparado;
 * después dices tú si de verdad lo mandaste.
 */
import type { BoletoRifa, CompraDeBoleto, MensajesYPermisos, Rifa, TipoMensaje } from "../../compartido/tipos";
import { mensajeDe } from "../negocio/errores";
import { enlaceParaCuenta } from "../../compartido/enlace-cuenta";
import { impedimento, LUGAR_DEL_ENLACE, mensajesDe, mensajesPosibles, NOMBRE_MENSAJE, previosDe, textoDeCuenta, textoMensaje, ultimoEnviado, type Participante } from "../negocio/participantes";
import { enlaceWhatsApp, origenParaQr } from "../negocio/ventas";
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

    const posibles = o.tipo ? [o.tipo] : mensajesPosibles(r, o.boletos, o.compras, p.sinCuenta);
    const permisos = o.registro?.permisos ?? [];
    let tipo = posibles.find((t) => impedimento(p, t, permisos) === null) ?? posibles[0]!;

    function pintarTexto() {
      const no = impedimento(p, tipo, permisos);
      const previos = o.registro ? previosDe(mensajesDe(p, o.registro.mensajes), r.id, tipo) : [];
      const enviado = ultimoEnviado(previos);
      const texto = h("textarea", { rows: 7, maxlength: 2000, "aria-label": "Mensaje" });
      const abrir = h("a", { clase: "boton boton-primario boton-con-icono", target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Abrir WhatsApp");
      const falla = h("p", { clase: "rifa-aviso alerta", hidden: true, role: "alert" });
      const alDia = () => {
        const listo = tipo === "cuenta" ? texto.value.includes(LUGAR_DEL_ENLACE) : texto.value.trim();
        const url = listo ? enlaceWhatsApp(p.telefono, texto.value.trim()) : null;
        if (url) abrir.setAttribute("href", url);
        else abrir.removeAttribute("href");
        abrir.setAttribute("aria-disabled", String(url === null));
      };
      texto.addEventListener("input", alDia);
      if (tipo === "cuenta") {
        texto.disabled = true;
        // sin su tarjeta (o si falla) va la invitación sin sellos
        void servicios.lealtad.cargar(p.clienteId!).catch(() => null).then((t) => {
          texto.value = textoDeCuenta(p.nombre, t);
          texto.disabled = false;
          alDia();
        });
      } else texto.value = textoMensaje(tipo, r, p.nombre, o.boletos, o.compras);
      alDia();
      // el enlace abre WhatsApp; aparte se guarda como preparado
      abrir.addEventListener("click", (e) => {
        if (!abrir.hasAttribute("href")) return;
        if (tipo === "cuenta") {
          e.preventDefault();
          void abrirConEnlace(texto.value, falla);
          return;
        }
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
        no || tipo !== "cuenta" ? null : h("p", { clase: "dialogo-sub" }, `Su enlace se crea al abrir WhatsApp y toma el lugar de ${LUGAR_DEL_ENLACE}. Sirve una vez, vence en 7 días y anula el que tuviera antes.`),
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
    async function abrirConEnlace(texto: string, falla: HTMLElement) {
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
      pintarConfirmar(servicios.participantes.preparar(r.id, "cuenta", p.telefono!, texto));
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
