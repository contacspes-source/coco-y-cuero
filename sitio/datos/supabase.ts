/**
 * El único archivo del sitio que toca la librería de Supabase, y la
 * carga solo cuando hace falta (cuentas de cliente). El catálogo no la
 * necesita: así la primera visita descarga 45 KB menos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_LLAVE_PUBLICABLE, SUPABASE_URL } from "../../compartido/config";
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
  if (enlaceDeCorreo !== null || enlaceDeQrAlAbrir !== null) return true;
  try {
    return localStorage.getItem(LLAVE_SESION) !== null;
  } catch {
    return false;
  }
}
