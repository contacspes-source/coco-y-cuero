import { cuentaNueva, entrarAlPanel, expect, test, CLAVE } from "./apoyo";

const RUTAS = [
  "#/inicio", "#/", "#/perfume/nuevo", "#/inventario", "#/inventario/ajustes/recepcion", "#/inventario/ajustes/existencia", "#/inventario/historial", "#/inventario/precios",
  "#/precios/masivo", "#/etiquetas", "#/etiquetas/ajustes", "#/pedidos", "#/pedidos/nuevo", "#/venta", "#/decants", "#/preventa", "#/preventa/nueva",
  "#/clientes", "#/clientes/nuevo", "#/clientes/sellos", "#/clientes/seguimiento", "#/deudores", "#/compras", "#/compras/gastos", "#/reportes",
  "#/rifas", "#/rifas/nueva", "#/rifas/participantes", "#/vitrina", "#/vitrina/qr", "#/vitrina/precios", "#/vitrina/conteo", "#/vitrina/transferencia",
];
const TAMANOS = { "teléfono chico": [320, 640], "iPhone": [390, 844], "tableta": [820, 1180], "laptop": [1366, 768], "escritorio": [1920, 1080] } as const;

for (const [nombre, [width, height]] of Object.entries(TAMANOS)) {
  test(`las ${RUTAS.length} pantallas abren y caben en ${nombre}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height });
    await entrarAlPanel(page);
    const mal: string[] = [];
    for (const r of RUTAS) {
      await page.goto(`/panel/${r}`);
      await expect(page.locator("#contenido > *").first(), r).toBeVisible();
      await expect(page.locator("#contenido .cargando"), r).toHaveCount(0);
      const m = await page.evaluate(() => ({ sobra: document.documentElement.scrollWidth - innerWidth, titulo: document.querySelector("#contenido")!.textContent!.length }));
      if (m.sobra > 1) mal.push(`${r}: se sale ${m.sobra} px`);
      if (m.titulo < 20) mal.push(`${r}: vacía`);
      if (await page.locator("#contenido .estado-error").count()) mal.push(`${r}: muestra error`);
    }
    expect(mal).toEqual([]);
  });
}

test("sin sesión pide entrar en cualquier ruta", async ({ page }) => {
  await page.goto("/panel/#/clientes");
  await expect(page.getByLabel("Correo")).toBeVisible();
  await expect(page.locator("#contenido")).toBeHidden();
});
test.describe("acceso", () => {
  test.use({ permitir: [/status of 4|Refresh Token/] });
  test("una cuenta de cliente no entra al panel", async ({ page }) => {
    const c = await cuentaNueva();
    await page.goto("/panel/");
    await page.getByLabel("Correo").fill(c.correo);
    await page.getByLabel("Contraseña").fill(CLAVE);
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.locator("body")).toContainText(/no tiene (permiso|acceso)|administrador/i);
    await expect(page.locator("#contenido")).toBeHidden();
  });
  test("contraseña mala y campos vacíos avisan", async ({ page }) => {
    await page.goto("/panel/");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.locator("#contenido")).toBeHidden();
    const a = await cuentaNueva({}, "admin");
    await page.getByLabel("Correo").fill(a.correo);
    await page.getByLabel("Contraseña").fill("incorrecta99");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.locator("body")).toContainText(/incorrect/i);
  });
  test("con la sesión vencida pide entrar de nuevo", async ({ page }) => {
    await entrarAlPanel(page);
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) {
        const v = localStorage.getItem(k)!;
        if (!v.includes("access_token")) continue;
        const s = JSON.parse(v);
        localStorage.setItem(k, JSON.stringify({ ...s, access_token: "a.b.c", refresh_token: "vencido", expires_at: 1 }));
      }
    });
    await page.reload();
    await expect(page.getByLabel("Correo")).toBeVisible();
  });
  test("salir cierra la sesión y atrás no enseña datos", async ({ page }) => {
    await entrarAlPanel(page, "#/clientes");
    await page.getByRole("button", { name: /Salir/ }).first().click();
    await expect(page.getByLabel("Correo")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#contenido")).toBeHidden();
  });
});
test("recargar y atrás conservan la pantalla", async ({ page }) => {
  await entrarAlPanel(page, "#/clientes");
  await expect(page.locator("#contenido h1")).toHaveText("Clientes");
  await page.reload();
  await expect(page.locator("#contenido h1")).toHaveText("Clientes");
  await page.goto("/panel/#/reportes");
  await expect(page.locator("#contenido h1")).toHaveText("Reportes");
  await page.goBack();
  await expect(page.locator("#contenido h1")).toHaveText("Clientes");
});

test("Reportes: las pestañas Todo, Frascos y Decants se leen (contraste 4.5 o más)", async ({ page }) => {
  await entrarAlPanel(page, "#/reportes");
  await expect(page.locator(".pestanas-tipo .pestana")).toHaveCount(3);
  await page.waitForTimeout(500); // termina la animación de color
  const contrastes = await page.locator(".pestanas-tipo .pestana").evaluateAll((botones) => {
    const luz = (c: string) => {
      const [r, g, b] = c.match(/[\d.]+/g)!.slice(0, 3).map((x) => +x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    return botones.map((b) => {
      let f: Element | null = b;
      while (f && /rgba\(.*, 0\)|transparent/.test(getComputedStyle(f).backgroundColor)) f = f.parentElement;
      const [x, y] = [luz(getComputedStyle(b).color), luz(getComputedStyle(f!).backgroundColor)].sort((m, n) => n - m);
      return (x! + 0.05) / (y! + 0.05);
    });
  });
  for (const c of contrastes) expect(c).toBeGreaterThanOrEqual(4.5);
});
