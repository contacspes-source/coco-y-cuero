/**
 * Enlace (QR) para que un cliente del panel cree o enlace su cuenta de
 * la página. El enlace solo lleva un código aleatorio de un solo uso; la
 * base decide a qué cliente pertenece y si todavía sirve (migración 031).
 *
 * Va después del # para que el código nunca llegue al servidor ni a las
 * estadísticas: el navegador no manda esa parte al pedir la página.
 */

/** 32 caracteres hexadecimales (un UUID sin guiones). */
export const PATRON_CODIGO_ENLACE = /^[0-9a-f]{32}$/;

/** Días que dura un enlace (debe coincidir con la migración 031). */
export const DIAS_ENLACE = 7;

const PREFIJO = "#enlazar=";

/** El enlace completo que va en el QR. */
export function enlaceParaCuenta(origen: string, codigo: string): string {
  return `${origen.replace(/\/+$/, "")}/${PREFIJO}${codigo.toLowerCase()}`;
}

/** Saca el código del # de la dirección; null si no hay o no tiene forma válida. */
export function codigoDeEnlace(hash: string): string | null {
  if (!hash.startsWith(PREFIJO)) return null;
  const codigo = hash.slice(PREFIJO.length).split("&")[0]!.trim().toLowerCase();
  return PATRON_CODIGO_ENLACE.test(codigo) ? codigo : null;
}
