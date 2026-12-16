import { describe, expect, test } from "vitest";
import { traducirError } from "../compartido/errores";

/** Imita un error de la librería de Supabase Auth. */
const auth = (name: string, message: string, extra: { code?: string; status?: number } = {}) => ({ name, message, ...extra });

describe("errores de inicio de sesión en español", () => {
  test("correo o contraseña incorrectos", () => {
    const e = traducirError(auth("AuthApiError", "Invalid login credentials", { code: "invalid_credentials", status: 400 }));
    expect(e.tipo).toBe("credenciales");
    expect(e.message).toBe("Correo o contraseña incorrectos.");
  });

  test("correo sin confirmar trae la pista para ofrecer reenviarlo", () => {
    const e = traducirError(auth("AuthApiError", "Email not confirmed", { code: "email_not_confirmed" }));
    expect(e.pista).toBe("correo_sin_confirmar");
  });

  test("sesión perdida al guardar la contraseña nueva ya no sale en inglés", () => {
    const e = traducirError(auth("AuthSessionMissingError", "Auth session missing!", { status: 400 }));
    expect(e.tipo).toBe("permiso");
    expect(e.message).not.toMatch(/missing/i);
  });

  test("contraseña igual a la anterior", () => {
    const e = traducirError(auth("AuthApiError", "New password should be different from the old password.", { code: "same_password", status: 422 }));
    expect(e.message).toMatch(/distinta/);
  });

  test("contraseña débil (clase propia de la librería)", () => {
    const e = traducirError(auth("AuthWeakPasswordError", "Password should contain at least one character of each: abc, 123", { code: "weak_password", status: 422 }));
    expect(e.tipo).toBe("regla");
    expect(e.message).toMatch(/débil/);
  });

  test("sin internet", () => {
    const e = traducirError(auth("AuthRetryableFetchError", "Failed to fetch", { status: 0 }));
    expect(e.tipo).toBe("red");
  });

  test("CAPTCHA rechazado", () => {
    const e = traducirError(auth("AuthApiError", "captcha protection: request disallowed (invalid-input-response)", { code: "captcha_failed", status: 400 }));
    expect(e.message).toMatch(/verificación de seguridad/);
  });

  test("límite de correos (1 por minuto)", () => {
    const e = traducirError(auth("AuthApiError", "For security purposes, you can only request this after 47 seconds.", { code: "over_email_send_rate_limit", status: 429 }));
    expect(e.tipo).toBe("red");
  });

  test("enlace vencido", () => {
    const e = traducirError(auth("AuthApiError", "Email link is invalid or has expired", { code: "otp_expired", status: 403 }));
    expect(e.message).toMatch(/venció/);
  });

  test("errores que no son de Auth siguen igual", () => {
    expect(traducirError({ code: "42501", message: "permission denied" }).tipo).toBe("permiso");
  });
});
