/**
 * El único archivo del sitio que toca la librería de Supabase, y la
 * carga solo cuando hace falta (cuentas de cliente). El catálogo no la
 * necesita: así la primera visita descarga 45 KB menos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_LLAVE_PUBLICABLE, SUPABASE_URL } from "../../compartido/config";
import { codigoDeInvitacion, HASH_MI_CUENTA } from "../../compartido/lealtad";
import { codigoDeEnlace, DIAS_ENLACE, PATRON_CODIGO_ENLACE } from "../../compartido/enlace-cuenta";

const LLAVE_SESION = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;

let promesa: Promise<SupabaseClient> | null = null;

/**
 * Supabase borra el #access_token=… de la barra en cuanto lo lee, así
 * que guardamos de qué tipo de enlace venimos ANTES de cargarla. Con
 * eso la página sabe que debe abrir la cuenta recién confirmada.
 */
export type EnlaceDeCorreo = "confirmacion" | "contrasena" | "vencido";
function leerEnlace(hash: string): EnlaceDeCorreo | null {
  if (/error_description=|error_code=/.test(hash)) return "vencido";
  if (/type=recovery/.test(hash)) return "contrasena";
  if (/type=(signup|email|invite|magiclink)/.test(hash) || /access_token=/.test(hash)) return "confirmacion";
  return null;
}
export const enlaceDeCorreo: EnlaceDeCorreo | null = leerEnlace(location.hash);

/**
 * QR del panel (#enlazar=código): el código se guarda en este aparato
 * y se borra de la barra en el momento, para que no quede en el
 * historial ni se comparta por error al copiar la dirección. Así, si
 * el cliente crea su cuenta más tarde (o entra con la que ya tiene),
 * la página todavía sabe a qué cliente enlazarla.
 */
const LLAVE_ENLACE = "cyc-enlace-cuenta";
const MS_ENLACE = DIAS_ENLACE * 24 * 60 * 60 * 1000;

export const enlaceDeQrAlAbrir: string | null = codigoDeEnlace(location.hash);
let enMemoria = enlaceDeQrAlAbrir;
if (enlaceDeQrAlAbrir) {
  try {
    localStorage.setItem(LLAVE_ENLACE, JSON.stringify({ codigo: enlaceDeQrAlAbrir, desde: Date.now() }));
  } catch {
    /* sin almacenamiento: se usa solo en esta visita */
  }
  history.replaceState(history.state, "", location.pathname + location.search);
}

/**
 * Invitación de un amigo (#invita=AB12CD34): se recuerda 60 días para que
 * cuente aunque cree su cuenta después.
 */
const LLAVE_INVITA = "cyc-invita";
const MS_INVITA = 60 * 24 * 60 * 60 * 1000;
export const invitacionAlAbrir: string | null = codigoDeInvitacion(location.hash);
let invitaEnMemoria = invitacionAlAbrir;
if (invitacionAlAbrir) {
  try {
    localStorage.setItem(LLAVE_INVITA, JSON.stringify({ codigo: invitacionAlAbrir, desde: Date.now() }));
  } catch {
    /* sin almacenamiento: se usa solo en esta visita */
  }
  history.replaceState(history.state, "", location.pathname + location.search);
}

/** El código de quien lo invitó, si todavía no crea su cuenta (o null). */
export function invitacionPendiente(): string | null {
  try {
    const g = JSON.parse(localStorage.getItem(LLAVE_INVITA) ?? "null") as { codigo?: unknown; desde?: unknown } | null;
    if (g && typeof g.codigo === "string" && typeof g.desde === "number" && Date.now() - g.desde < MS_INVITA) {
      return codigoDeInvitacion(`#invita=${g.codigo}`);
    }
    if (g) localStorage.removeItem(LLAVE_INVITA);
  } catch {
    /* nada */
  }
  return invitaEnMemoria;
}

export function olvidarInvitacion(): void {
  invitaEnMemoria = null;
  try {
    localStorage.removeItem(LLAVE_INVITA);
  } catch {
    /* nada */
  }
}

/** ¿Se abrió con #mi-cuenta? (los mensajes de WhatsApp con sus sellos) */
export const pideMiCuentaAlAbrir: boolean = location.hash === HASH_MI_CUENTA;
if (pideMiCuentaAlAbrir) history.replaceState(history.state, "", location.pathname + location.search);

/** El código del QR que falta usar en este aparato (o null). */
export function enlacePendiente(): string | null {
  try {
    const guardado = JSON.parse(localStorage.getItem(LLAVE_ENLACE) ?? "null") as { codigo?: unknown; desde?: unknown } | null;
    if (
      guardado &&
      typeof guardado.codigo === "string" &&
      PATRON_CODIGO_ENLACE.test(guardado.codigo) &&
      typeof guardado.desde === "number" &&
      Date.now() - guardado.desde < MS_ENLACE
    ) {
      return guardado.codigo;
    }
    if (guardado) localStorage.removeItem(LLAVE_ENLACE);
  } catch {
    /* nada */
  }
  return enMemoria;
}

export function olvidarEnlace(): void {
  enMemoria = null;
  try {
    localStorage.removeItem(LLAVE_ENLACE);
  } catch {
    /* nada */
  }
}

export function supabase(): Promise<SupabaseClient> {
  promesa ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_LLAVE_PUBLICABLE, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    }),
  );
  return promesa;
}

/**
 * ¿Vale la pena cargar la librería al abrir la página? Solo si hay
 * una sesión guardada o si venimos de un enlace de correo (confirmar
 * cuenta o cambiar contraseña).
 */
export function haySesionOEnlace(): boolean {
  if (enlaceDeCorreo !== null || enlaceDeQrAlAbrir !== null || invitacionAlAbrir !== null || pideMiCuentaAlAbrir) return true;
  try {
    return localStorage.getItem(LLAVE_SESION) !== null;
  } catch {
    return false;
  }
}
