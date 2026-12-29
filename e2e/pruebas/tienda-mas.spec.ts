import { cuentaNueva, clienteDirecto, entrarAlPanel, entrarEnSitio, expect, numero, perfumeNuevo, sql, test, CLAVE } from "./apoyo";

const comoAdmin = (consulta: string) =>
  sql(`begin; select set_config('request.jwt.claims', json_build_object('sub',(select auth_user_id from cliente where rol='admin' and auth_user_id is not null order by id desc limit 1),'role','authenticated')::text, true); ${consulta}; commit;`).split("\n").at(-1)!;

test("cuenta por enlace: contraseña mala, buena, queda unida y el enlace no sirve dos veces", async ({ page, browser }) => {
  await cuentaNueva({}, "admin");
  const c = clienteDirecto();
  const codigo = comoAdmin(`select codigo from crear_enlace_cuenta(${c.id})`);
  await page.goto(`/#enlazar=${codigo}`);
  const hoja = page.locator("dialog.hoja");
  await expect(hoja).toContainText("Guardar mi tarjeta");
  const clave = hoja.locator('input[autocomplete="new-password"]');
  await clave.fill("corta");
  await hoja.getByRole("button", { name: "Guardar mi tarjeta" }).click();
  await expect(hoja.locator('[data-campo="contrasena"] .campo-error')).not.toBeEmpty();
  await clave.fill(CLAVE);
  await hoja.getByRole("button", { name: "Guardar mi tarjeta" }).dblclick();
  await expect.poll(() => numero(`select count(*) from cliente where id=${c.id} and auth_user_id is not null`)).toBe(1);
  const otra = await (await browser.newContext()).newPage();
  await otra.goto(`/#enlazar=${codigo}`);
  await expect(otra.locator("body")).toContainText(/ya (se usó|no sirve|venció)/i);
  await otra.context().close();
});

test("enlace inventado: lo dice y la tienda sigue", async ({ page }) => {
  await page.goto(`/#enlazar=${"A".repeat(32)}`);
  await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  await expect(page.locator("body")).toContainText(/código ya no sirve|enlace ya venció/i);
});

test("invitación de un amigo: crea la cuenta y queda anotado quién invitó", async ({ page }) => {
  const c = await cuentaNueva();
  await entrarEnSitio(page, c.correo);
  await expect(page.locator("dialog.hoja")).toContainText(/invita/i);
  const codigo = sql(`select codigo from cliente_invitacion where cliente_id=${c.id}`);
  expect(codigo).not.toBe("");
  const n = await cuentaNueva({ invita: codigo });
  expect(numero(`select padrino_id from cliente_padrino where cliente_id=${n.id}`)).toBe(c.id);
});

test("Encuentra tu aroma: una familia enseña justo los que dice", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  const b = page.locator("#aromas button[data-familia]:not([disabled])");
  const n = await b.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < Math.min(n, 3); i++) {
    await b.nth(i).click();
    const dice = Number((await b.nth(i).locator("small").innerText()).replace(/\D/g, ""));
    await page.locator(".aroma-ver").click();
    await expect(page.locator("body")).toContainText(new RegExp(`\\b${dice} perfume`));
  }
});

test("dos pestañas: salir en una y apartar en la otra no crea nada raro", async ({ page, context }) => {
  const c = await cuentaNueva();
  await entrarEnSitio(page, c.correo);
  const dos = await context.newPage();
  await dos.goto("/");
  await dos.locator("#cuenta-boton").click();
  await expect(dos.locator(".cta-hola")).toBeVisible();
  await dos.locator("dialog.hoja").getByRole("tab", { name: "Mis datos" }).click();
  await dos.locator("dialog.hoja").getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(dos.locator("#cuenta-boton")).toContainText("Entrar");
  await page.goto("/");
  await page.locator(".ficha-enlace").first().click();
  await page.locator(".det-apartar").click();
  await expect(page.locator("dialog.hoja")).toContainText(/Entra|Crea/);
  expect(numero(`select count(*) from pedido where cliente_id=${c.id}`)).toBe(0);
});

test("un perfume oculto no sale en la tienda ni por su enlace viejo", async ({ page }) => {
  const p = perfumeNuevo({ publicado: false });
  await page.goto(`/?perfume=${p.id}`);
  await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText(p.nombre);
});

test("límites: nombre y notas larguísimos se recortan sin romper", async ({ page }) => {
  await page.goto("/");
  await page.locator("#cuenta-boton").click();
  const crear = page.locator("dialog.hoja").getByRole("button", { name: /Crear|Regístrate|cuenta/i }).first();
  await crear.click();
  const nombre = page.locator('dialog.hoja input[autocomplete="name"]');
  await nombre.fill("a".repeat(500));
  await nombre.press("End");
  await nombre.pressSequentially("b");
  expect((await nombre.inputValue()).length).toBeLessThanOrEqual(500);
  await expect(nombre).toHaveAttribute("maxlength", "80");
});

for (const [w, h] of [[320, 640], [390, 844], [820, 1180], [1366, 768], [1920, 1080]] as const) {
  test(`tienda, ficha y cuenta caben en ${w}×${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const sobra = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await page.goto("/");
    await expect(page.locator(".ficha-enlace").first()).toBeVisible();
    expect(await sobra()).toBeLessThanOrEqual(1);
    await page.locator(".ficha-enlace").first().click();
    await expect(page.locator(".det-apartar")).toBeVisible();
    const apartar = await page.locator(".det-apartar").boundingBox();
    expect(apartar!.x + apartar!.width).toBeLessThanOrEqual(w);
    expect(apartar!.height).toBeGreaterThanOrEqual(40);
    await page.goto("/terminos.html");
    expect(await sobra()).toBeLessThanOrEqual(1);
  });
}

test("los números de Inicio y Reportes son los de la base", async ({ page }) => {
  await entrarAlPanel(page);
  const hoy = "(now() at time zone 'America/Mexico_City')::date";
  const vendido = (desde: string) =>
    numero(`select coalesce(sum(p.precio_pactado),0) from pedido p where estado='entregado' and (select max(e.creado_en) from pedido_evento e where e.pedido_id=p.id and e.estado='entregado') >= (${desde})::timestamp at time zone 'America/Mexico_City'`);
  const pesos = (t: string) => Number(t.replace(/[^\d.-]/g, ""));
  await expect(async () => {
    const antes = vendido(hoy);
    await page.goto("/panel/#/inicio");
    await page.reload();
    const v = (t: string) => page.locator(".indicador-dato", { hasText: t }).locator(".indicador-valor");
    await expect(v("Ventas de hoy")).toHaveText(/\$/);
    await expect(v("Por cobrar")).toHaveText(/\$/);
    expect(pesos(await v("Ventas de hoy").innerText())).toBeCloseTo(antes, -0.5);
    expect(pesos(await v("Ventas del mes").innerText())).toBeCloseTo(vendido(`date_trunc('month', ${hoy})`), -0.5);
    expect(pesos(await v("Por cobrar").innerText())).toBeCloseTo(numero("select sum(precio_pactado-anticipo) from pedido where estado in ('apartado','comprado','entregado')"), -0.5);
    expect(vendido(hoy)).toBe(antes);
  }).toPass({ timeout: 25_000 });
});

test("aviso de bienvenida: sus botones se pueden tocar en 44 px de alto", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const boton = page.locator("#promo .promo-boton");
  await expect(boton).toBeVisible();
  const alto = await boton.evaluate((b) => {
    const r = b.getBoundingClientRect();
    const f = getComputedStyle(b, "::before");
    return r.height - parseFloat(f.top) - parseFloat(f.bottom);
  });
  expect(alto).toBeGreaterThanOrEqual(44);
});
