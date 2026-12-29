import { defineConfig } from "@playwright/test";

// Pide el entorno local arriba (e2e/entorno/levantar.sh). Nunca apunta a producción.
export default defineConfig({
  testDir: "pruebas",
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  workers: 4,
  reporter: [["list"], ["json", { outputFile: "resultados/resultados.json" }]],
  outputDir: "resultados/fallas",
  use: {
    actionTimeout: 7_000,
    baseURL: "http://localhost:8787",
    locale: "es-MX",
    timezoneId: "America/Mexico_City",
    viewport: { width: 1366, height: 820 },
    contextOptions: { reducedMotion: "reduce" },
    screenshot: "only-on-failure",
    trace: "off",
  },
});
