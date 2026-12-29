import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

/**
 * Cloudflare aplica _headers también a los 404. Si un archivo del panel
 * se guarda por mucho tiempo, un 404 a media publicación deja la pantalla
 * en blanco hasta forzar la recarga (pasó el 29-dic-2026).
 */
test("los archivos del panel no se guardan sin preguntar si siguen vigentes", () => {
  const texto = readFileSync(join(__dirname, "..", "_headers"), "utf8");
  const reglas = texto.split(/\n(?=\/)/).filter((r) => r.startsWith("/panel/"));
  const deCache = reglas.flatMap((r) => r.match(/Cache-Control: .*/g) ?? []);
  expect(reglas.some((r) => r.startsWith("/panel/assets/*\n"))).toBe(true);
  expect(deCache.length).toBeGreaterThan(0);
  for (const c of deCache) expect(c).toBe("Cache-Control: no-cache");
});
