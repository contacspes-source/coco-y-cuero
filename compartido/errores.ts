/**
 * Traduce los errores técnicos (Postgres, red, Auth) a errores que la
 * capa de negocio y la pantalla entienden. Nadie arriba de esta capa
 * tiene que saber qué es un código 23505.
 */

export type TipoDeError = "permiso" | "regla" | "duplicado" | "no-existe" | "red" | "credenciales" | "desconocido";

export class ErrorDeDatos extends Error {
  constructor(
    public readonly tipo: TipoDeError,
    mensaje: string,
    /** pista que manda la base (por ejemplo "precio_bajo_costo") */
    public readonly pista?: string,
  ) {
    super(mensaje);
    this.name = "ErrorDeDatos";
  }
}

interface ErrorCrudo {
  code?: string;
  message?: string;
  hint?: string | null;
  status?: number;
  name?: string;
}

export function traducirError(e: unknown): ErrorDeDatos {
  if (e instanceof ErrorDeDatos) return e;
  const err = (e ?? {}) as ErrorCrudo;
  const msg = err.message ?? String(e);

  // La librería de Supabase usa varias clases de error de Auth
  // (AuthApiError, AuthWeakPasswordError, AuthSessionMissingError,
  // AuthRetryableFetchError…). Antes solo se reconocían dos y las demás
  // llegaban a la pantalla en inglés ("Auth session missing!").
  if (typeof err.name === "string" && /^Auth[A-Za-z]*Error$/.test(err.name)) return traducirErrorDeAuth(err, msg);

  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    return new ErrorDeDatos("red", "Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
  }

  switch (err.code) {
    case "42501":
      return new ErrorDeDatos("permiso", "Tu cuenta no tiene permiso para esto. Vuelve a iniciar sesión.");
    case "23505":
      return new ErrorDeDatos("duplicado", "Ya existe un perfume con esa marca, nombre y tipo, o dos presentaciones con los mismos ml.");
    case "23503":
      return new ErrorDeDatos("regla", "Ese registro está en uso por otro y no se puede quitar.");
    case "23514":
      return new ErrorDeDatos("regla", "Algún dato está fuera de rango (revisa ml, precios y tipo).");
    case "P0001":
      return new ErrorDeDatos("regla", msg, err.hint ?? undefined);
    case "P0002":
      return new ErrorDeDatos("no-existe", msg);
    case "PGRST202":
    case "PGRST205":
    case "42P01":
      // la función o la tabla con esos parámetros no existe: el panel es más nuevo que la base
      return new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la actualización más reciente de la base (ver el PR). Mientras, esta opción no funciona.", "falta_migracion");
    case "PGRST301":
    case "PGRST303":
      return new ErrorDeDatos("permiso", "Tu sesión expiró. Vuelve a iniciar sesión.");
    default:
      return new ErrorDeDatos("desconocido", msg || "Ocurrió un error inesperado.");
  }
}

/**
 * Errores de inicio de sesión, registro y contraseñas. Se revisa
 * primero el `code` que manda Supabase (estable) y luego el texto (por
 * si la versión de Auth no manda código).
 */
function traducirErrorDeAuth(err: ErrorCrudo, msg: string): ErrorDeDatos {
  const codigo = err.code ?? "";
  const todo = `${msg} ${codigo}`;

  if (err.name === "AuthRetryableFetchError" || /failed to fetch|networkerror|load failed/i.test(msg)) {
    return new ErrorDeDatos("red", "Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
  }
  if (codigo === "invalid_credentials" || /invalid login credentials/i.test(msg)) {
    return new ErrorDeDatos("credenciales", "Correo o contraseña incorrectos.");
  }
  if (codigo === "email_not_confirmed" || /email not confirmed/i.test(msg)) {
    return new ErrorDeDatos("credenciales", "Falta confirmar tu correo. Busca el correo de Coco & Cuero en tu bandeja (o en spam).", "correo_sin_confirmar");
  }
  if (/captcha/i.test(todo)) {
    return new ErrorDeDatos("regla", "No pasó la verificación de seguridad. Recarga la página e inténtalo de nuevo.");
  }
  if (err.status === 429 || /rate.?limit|security purposes/i.test(todo)) {
    return new ErrorDeDatos("red", "Demasiados intentos. Espera un minuto y vuelve a probar.");
  }
  if (codigo === "same_password" || /different from the old password/i.test(msg)) {
    return new ErrorDeDatos("regla", "La contraseña nueva tiene que ser distinta de la anterior.");
  }
  if (err.name === "AuthWeakPasswordError" || codigo === "weak_password" || /password should|weak password/i.test(msg)) {
    return new ErrorDeDatos("regla", "La contraseña es muy débil. Usa al menos 8 caracteres con letras y números.");
  }
  if (
    err.name === "AuthSessionMissingError" ||
    err.name === "AuthInvalidTokenResponseError" ||
    /session_not_found|session_expired|refresh_token_not_found|refresh_token_already_used|bad_jwt|invalid_jwt/.test(codigo) ||
    /session missing|session.*expired|invalid refresh token/i.test(msg)
  ) {
    return new ErrorDeDatos("permiso", "Tu sesión terminó o el enlace ya se usó. Vuelve a entrar (o pide otro enlace) e inténtalo de nuevo.");
  }
  if (err.name === "AuthImplicitGrantRedirectError" || /otp_expired|flow_state_expired/.test(codigo) || /expired|invalid.*(link|token)/i.test(msg)) {
    return new ErrorDeDatos("credenciales", "Ese enlace ya venció o ya se usó. Pide uno nuevo.");
  }
  if (codigo === "user_banned" || /banned/i.test(msg)) {
    return new ErrorDeDatos("permiso", "Esta cuenta está suspendida. Escríbenos por WhatsApp.");
  }
  if (codigo === "email_address_invalid" || /email address .*invalid|unable to validate email/i.test(msg)) {
    return new ErrorDeDatos("regla", "Revisa tu correo: parece que está mal escrito.");
  }
  if (codigo === "signup_disabled" || /signups not allowed/i.test(msg)) {
    return new ErrorDeDatos("regla", "Por ahora no se pueden crear cuentas en línea. Escríbenos por WhatsApp.");
  }
  if (codigo === "user_not_found") {
    return new ErrorDeDatos("credenciales", "Correo o contraseña incorrectos.");
  }
  return new ErrorDeDatos("credenciales", msg || "No se pudo completar. Inténtalo de nuevo.");
}

/** ¿La función o tabla todavía no existe en la base? (migración sin aplicar) */
export const faltaPorMigrar = (e: unknown): boolean => ["PGRST202", "PGRST205", "42P01", "42883"].includes((e as { code?: string } | null)?.code ?? "");

export interface ProblemaDeCampo {
  /** "marca", "telefono", "presentacion.0.precio"… */
  campo: string;
  mensaje: string;
}

/** El formulario tiene errores; se lanza ANTES de tocar la red. */
export class ErrorDeValidacion extends Error {
  constructor(public readonly problemas: ProblemaDeCampo[]) {
    super(problemas.map((p) => p.mensaje).join(" "));
    this.name = "ErrorDeValidacion";
  }
}
