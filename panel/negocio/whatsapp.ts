/**
 * Con qué se abre WhatsApp en este aparato. wa.me siempre sirve, pero en
 * una computadora mete una página intermedia; la app y WhatsApp Web
 * llegan directo al chat con el texto escrito.
 */
export type ModoWhatsApp = "preguntar" | "app" | "web";

export const MODOS_WHATSAPP: { clave: ModoWhatsApp; nombre: string }[] = [
  { clave: "app", nombre: "App de WhatsApp" },
  { clave: "web", nombre: "WhatsApp Web" },
  { clave: "preguntar", nombre: "Que pregunte" },
];

export function enlaceDeChat(modo: ModoWhatsApp, telefono: string, texto: string): string {
  const t = encodeURIComponent(texto);
  switch (modo) {
    case "app": return `whatsapp://send?phone=52${telefono}&text=${t}`;
    case "web": return `https://web.whatsapp.com/send?phone=52${telefono}&text=${t}`;
    case "preguntar": return `https://wa.me/52${telefono}?text=${t}`;
  }
}

/** Lo guardado en el aparato, o "preguntar" si no hay nada que sirva. */
export const aModoWhatsApp = (v: unknown): ModoWhatsApp => MODOS_WHATSAPP.find((m) => m.clave === v)?.clave ?? "preguntar";
