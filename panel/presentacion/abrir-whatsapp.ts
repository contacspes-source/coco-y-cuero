/**
 * Abre un chat de WhatsApp con el texto escrito. Nunca envía nada.
 *
 * La ventana se pide en el mismo toque (si no, el navegador la bloquea)
 * y la dirección se pone después, cuando el mensaje ya está listo.
 */
import { aModoWhatsApp, enlaceDeChat, type ModoWhatsApp } from "../negocio/whatsapp";

const LLAVE = "cyc-abrir-whatsapp";
let enMemoria: ModoWhatsApp | null = null;

export function modoWhatsApp(): ModoWhatsApp {
  if (enMemoria) return enMemoria;
  try {
    return aModoWhatsApp(localStorage.getItem(LLAVE));
  } catch {
    return "preguntar";
  }
}

export function guardarModoWhatsApp(modo: ModoWhatsApp): void {
  enMemoria = modo;
  try {
    localStorage.setItem(LLAVE, modo);
  } catch {
    /* sin almacenamiento: vale para esta visita */
  }
}

export interface ChatPorAbrir {
  ir(telefono: string, texto: string): void;
  /** No hubo mensaje que mandar: quita la ventana vacía. */
  cancelar(): void;
}

/** Se llama dentro del clic. null = el navegador bloqueó la ventana. */
export function pedirChat(): ChatPorAbrir | null {
  const modo = modoWhatsApp();
  // la app se abre desde esta misma página: no hace falta ventana
  if (modo === "app") return { ir: (telefono, texto) => void (location.href = enlaceDeChat(modo, telefono, texto)), cancelar: () => {} };
  const ventana = window.open("", "_blank");
  if (!ventana) return null;
  ventana.opener = null;
  return { ir: (telefono, texto) => void (ventana.location.href = enlaceDeChat(modo, telefono, texto)), cancelar: () => ventana.close() };
}
