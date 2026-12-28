import type { Plugin } from "vite";

/**
 * Compila EL MISMO código, cambiando solo compartido/config.ts: la
 * dirección de Supabase apunta al entorno local y el CAPTCHA se apaga
 * (Cloudflare Turnstile solo acepta cocoycuero.com).
 */
export function configuracionLocal(): Plugin {
  return {
    name: "configuracion-local",
    enforce: "pre",
    transform(codigo, id) {
      if (!id.endsWith("/compartido/config.ts")) return;
      const local = codigo
        .replace(/(SUPABASE_URL = )"[^"]+"/, '$1"http://localhost:54321"')
        .replace(/(TURNSTILE_SITE_KEY = )"[^"]*"/, '$1""');
      if (local === codigo || local.includes("supabase.co\"")) throw new Error("No se pudo apuntar config.ts al entorno local");
      return local;
    },
  };
}
