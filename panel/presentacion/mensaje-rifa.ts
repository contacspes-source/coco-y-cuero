/** Escribirle a un participante: qué mensajes de esa rifa se le pueden mandar. */
import type { BoletoRifa, CompraDeBoleto, MensajesYPermisos, Rifa, TipoMensajeRifa } from "../../compartido/tipos";
import { impedimento, mensajesDe, mensajesPosibles, NOMBRE_MENSAJE, previosDe, textoDeCuenta, textoMensaje, ultimoEnviado, type Participante } from "../negocio/participantes";
import type { ChatPorAbrir } from "./abrir-whatsapp";
import { servicios } from "./estado";
import { mandarPorWhatsApp, type MensajeListo, type ResultadoDeMensaje } from "./mensaje-whatsapp";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Mexico_City" });

export interface OpcionesDeMensaje {
  rifa: Rifa;
  participante: Participante;
  /** sus boletos de esa rifa */
  boletos: BoletoRifa[];
  compras: ReadonlyMap<number, CompraDeBoleto> | null;
  /** null = falta la migración 049: se abre WhatsApp, pero no queda historial */
  registro: MensajesYPermisos | null;
  tipo?: TipoMensajeRifa;
  /** al escribirles uno por uno: "3 de 12" */
  avance?: string;
  haySiguiente?: boolean;
  chat?: ChatPorAbrir | null;
}

export function escribirle(o: OpcionesDeMensaje): Promise<ResultadoDeMensaje> {
  const { rifa: r, participante: p } = o;
  const listo = (tipo: TipoMensajeRifa): MensajeListo => {
    const enviado = o.registro ? ultimoEnviado(previosDe(mensajesDe(p, o.registro.mensajes), r.id, tipo)) : null;
    return {
      nombre: NOMBRE_MENSAJE[tipo],
      impedimento: impedimento(p, tipo, o.registro?.permisos ?? []),
      aviso: enviado ? `Este ya se lo enviaste el ${fecha.format(new Date(enviado.enviadoEn!))}.` : null,
      conEnlace: tipo === "cuenta",
      texto: () =>
        tipo === "cuenta"
          ? // sin su tarjeta (o si falla) va la invitación sin sellos
            servicios.lealtad.cargar(p.clienteId!).catch(() => null).then((t) => textoDeCuenta(p.nombre, t))
          : textoMensaje(tipo, r, p.nombre, o.boletos, o.compras),
      preparar: (texto) => servicios.participantes.preparar(r.id, tipo, p.telefono!, texto),
    };
  };
  const tipos = o.tipo ? [o.tipo] : mensajesPosibles(r, o.boletos, o.compras, p.sinCuenta);
  return mandarPorWhatsApp({ persona: p, detalle: r.nombre, mensajes: tipos.map(listo), avance: o.avance, haySiguiente: o.haySiguiente, chat: o.chat });
}
