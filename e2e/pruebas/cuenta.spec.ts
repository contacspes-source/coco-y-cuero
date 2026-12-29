import type { Page } from "@playwright/test";
import { CLAVE, correoPara, cuentaNueva, entrarEnSitio, expect, filas, numero, sql, telefonoNuevo, test, unico, verMiCuenta } from "./apoyo";

const hoja = (p: Page) => p.locator("dialog.hoja");
async function abrirRegistro(p: Page) {
  await p.goto("/");
  await expect(p.locator(".ficha-enlace").first()).toBeVisible();
  await p.locator("#cuenta-crear").click();
  await expect(hoja(p).getByLabel("Nombre completo")).toBeVisible();
}
async function llenar(p: Page, d: { nombre?: string; correo: string; telefono?: string; clave?: string }) {
  const h = hoja(p);
  await h.getByLabel("Nombre completo").fill(d.nombre ?? "Ana Prueba");
  await h.locator('[data-campo="telefono"] input').fill(d.telefono ?? telefonoNuevo());
  await h.locator('[data-campo="correo"] input').fill(d.correo);
  await h.locator('[data-campo="contrasena"] input').fill(d.clave ?? CLAVE);
  await h.locator('[data-campo="confirmacion"] input').fill(d.clave ?? CLAVE);
  await h.locator('[data-campo="ciudad"] select').selectOption("Guadalajara");
  await h.locator('[data-campo="canal"] select').selectOption("Instagram");
  await h.getByRole("checkbox").check();
}
const crear = (p: Page) => hoja(p).getByRole("button", { name: "Crear mi cuenta" });

test.describe("Registro", () => {
  test.use({ permitir: [/status of 4|signup/] });
  test("vacío: marca cada campo obligatorio y no manda nada", async ({ page }) => {
    let pidio = 0;
    page.on("request", (r) => /signup/.test(r.url()) && pidio++);
    await abrirRegistro(page);
    await crear(page).click();
    const errores = (await hoja(page).locator(".con-error .campo-error").allTextContents()).filter(Boolean);
    expect(errores.length).toBe(7);
    expect(pidio).toBe(0);
  });
  test("formatos inválidos", async ({ page }) => {
    await abrirRegistro(page);
    const casos: [string, string, RegExp][] = [
      ["telefono", "12345", /10 dígitos/], ["telefono", "0312345678", /10 dígitos/], ["correo", "ana@@x", /correo/i], ["contrasena", "corta1", /8/], ["contrasena", "solamenteletras", /número/i], ["nombre", "ab", /nombre/i],
    ];
    for (const [campo, valor, texto] of casos) {
      await llenar(page, { correo: `x${unico()}@prueba.mx` });
      await hoja(page).locator(`[data-campo="${campo}"] input`).fill(valor);
      await crear(page).click();
      await expect(hoja(page).locator(`[data-campo="${campo}"] .campo-error`)).toHaveText(texto);
    }
  });
  test("doble clic crea una sola cuenta; confirma por correo y entra; acentos y símbolos se guardan igual", async ({ page }) => {
    const correo = `r${unico()}@prueba.mx`;
    const nombre = `José Ñandú O'Brien <b>&"`;
    await abrirRegistro(page);
    await llenar(page, { correo, nombre, telefono: "+52 33 1234 5678" });
    await crear(page).dblclick();
    await expect(hoja(page)).toContainText(correo);
    expect(numero(`select count(*) from auth.users where email='${correo}'`)).toBe(1);
    expect(sql(`select c.nombre||'|'||c.telefono||'|'||c.rol from cliente c join auth.users u on u.id=c.auth_user_id where u.email='${correo}'`)).toBe(`${nombre}|3312345678|cliente`);
    await page.goto(await correoPara(correo));
    await expect(page.locator(".avisos")).toContainText("Cuenta confirmada");
    await expect(page.locator("#cuenta-boton")).toContainText("José");
    await page.reload();
    await expect(page.locator("#cuenta-boton")).toContainText("José");
  });
  test("correo repetido: lo dice y ofrece entrar", async ({ page }) => {
    const c = await cuentaNueva();
    await abrirRegistro(page);
    await llenar(page, { correo: c.correo });
    await crear(page).click();
    await expect(hoja(page).locator(".cta-error")).toContainText(/ya (tiene|existe) una cuenta/i);
    await hoja(page).getByRole("button", { name: "Entrar con ese correo" }).click();
    await expect(hoja(page).getByLabel("Tu WhatsApp o correo")).toHaveValue(c.correo);
  });
  test("correo desechable se rechaza con mensaje claro", async ({ page }) => {
    const dominio = sql("select dominio from privado.dominio_desechable order by 1 limit 1");
    await abrirRegistro(page);
    await llenar(page, { correo: `x${unico()}@${dominio}` });
    await crear(page).click();
    await expect(hoja(page).locator(".cta-error")).toContainText("desechables");
  });
  test("cerrar a medias pregunta antes de borrar", async ({ page }) => {
    await abrirRegistro(page);
    await hoja(page).getByLabel("Nombre completo").fill("Ana");
    page.once("dialog", (d) => void d.dismiss());
    await hoja(page).getByRole("button", { name: /Volver a la tienda/ }).click();
    await expect(hoja(page).getByLabel("Nombre completo")).toHaveValue("Ana");
  });
});
test.describe("Registro sin internet", () => {
  test.use({ permitir: [/ERR_|Failed to (load|fetch)/] });
  test("avisa, conserva lo escrito y al volver la red funciona", async ({ page, context }) => {
    const correo = `r${unico()}@prueba.mx`;
    await abrirRegistro(page);
    await llenar(page, { correo });
    await context.setOffline(true);
    await crear(page).click();
    await expect(hoja(page).locator(".cta-error")).toContainText("Sin conexión", { timeout: 15_000 });
    await expect(hoja(page).locator('[data-campo="correo"] input')).toHaveValue(correo);
    await context.setOffline(false);
    await crear(page).click();
    await expect(hoja(page)).toContainText("Reenviar correo");
  });
});

test.describe("Entrar y contraseña", () => {
  test.use({ permitir: [/status of 400/] });
  test("vacío, clave mala, bien y salir", async ({ page }) => {
    const c = await cuentaNueva();
    await page.goto("/");
    await page.locator("#cuenta-boton").click();
    const entrar = hoja(page).getByRole("button", { name: "Entrar", exact: true });
    await entrar.click();
    await expect(hoja(page).locator(".con-error")).toHaveCount(2);
    await hoja(page).getByLabel("Tu WhatsApp o correo").fill(c.correo);
    await hoja(page).getByLabel("Contraseña", { exact: true }).fill("Equivocada1");
    await entrar.click();
    await expect(hoja(page).locator(".cta-error")).toHaveText("Correo o contraseña incorrectos.");
    await hoja(page).getByLabel("Contraseña", { exact: true }).fill(CLAVE);
    await entrar.click();
    await verMiCuenta(page);
    await hoja(page).getByRole("tab", { name: "Mis datos" }).click();
    await hoja(page).getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.locator("#cuenta-boton")).toContainText("Entrar");
  });
  test("recuperar contraseña de punta a punta; el enlace usado ya no sirve", async ({ page }) => {
    const c = await cuentaNueva();
    await page.goto("/");
    await page.locator("#cuenta-boton").click();
    await hoja(page).getByLabel("Tu WhatsApp o correo").fill(c.correo);
    const antes = 1; // el de confirmación
    await hoja(page).getByRole("button", { name: "¿Olvidaste tu contraseña?" }).click();
    await expect(page.locator(".avisos")).toContainText("te mandamos un enlace");
    const enlace = await correoPara(c.correo, antes);
    await page.goto(enlace);
    await hoja(page).getByRole("textbox", { name: "Contraseña nueva" }).fill("Nueva12345");
    await hoja(page).getByLabel("Repítela").fill("Distinta123");
    await hoja(page).getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(hoja(page)).toContainText(/no coinciden/i);
    await hoja(page).getByLabel("Repítela").fill("Nueva12345");
    await hoja(page).getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(page.locator(".avisos")).toContainText("Contraseña actualizada");
    await page.evaluate(() => localStorage.clear());
    await page.goto("about:blank");
    await page.goto(enlace);
    await expect(hoja(page)).toContainText("ya venció o ya se usó");
    await page.goto("about:blank");
    await entrarEnSitio(page, c.correo, "Nueva12345");
  });
  test("olvidé mi contraseña sin escribir correo: dice qué falta", async ({ page }) => {
    await page.goto("/");
    await page.locator("#cuenta-boton").click();
    await hoja(page).getByRole("button", { name: "¿Olvidaste tu contraseña?" }).click();
    await expect(hoja(page).locator('.con-error .campo-error, .cta-error:not(:empty)').first()).toContainText(/correo/i);
  });
});

async function apartarPrimero(p: Page, indice = 0) {
  await p.goto("/");
  await expect(p.locator("#cuenta-boton")).toHaveClass(/con-sesion/);
  const f = p.locator("article.ficha").nth(indice);
  await expect(f).toBeVisible();
  await f.locator(".ficha-enlace").click();
  await p.locator(".det-apartar").click();
  await expect(hoja(p).getByRole("button", { name: "Confirmar solicitud" })).toBeVisible();
}
const confirmar = (p: Page) => hoja(p).getByRole("button", { name: "Confirmar solicitud" });

test.describe("Apartar", () => {
  test.use({ permitir: [/status of 4/] });
  test("sin sesión pide entrar y continúa con el mismo perfume", async ({ page }) => {
    const c = await cuentaNueva();
    await page.goto("/");
    const nombre = await page.locator(".ficha-nombre").first().textContent();
    await page.locator(".ficha-enlace").first().click();
    await page.locator(".det-apartar").click();
    await hoja(page).getByLabel("Tu WhatsApp o correo").fill(c.correo);
    await hoja(page).getByLabel("Contraseña", { exact: true }).fill(CLAVE);
    await hoja(page).getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(confirmar(page)).toBeVisible();
    await expect(hoja(page)).toContainText(nombre!);
  });
  test("doble clic = un pedido, con 10 %, y se ve en Mis compras; cancelar lo quita y devuelve el 10 %", async ({ page }) => {
    const c = await cuentaNueva();
    await entrarEnSitio(page, c.correo);
    await apartarPrimero(page);
    await hoja(page).getByRole("textbox").last().fill("Es regalo <b>ñ</b>");
    await confirmar(page).dblclick();
    await expect(hoja(page)).toContainText("Listo");
    const [ped] = filas(`select id, estado, precio_pactado::int, descuento::int, (select precio_venta::int from presentacion x where x.id=pedido.presentacion_id), notas from pedido where cliente_id=${c.id}`);
    expect(numero(`select count(*) from pedido where cliente_id=${c.id}`)).toBe(1);
    expect(ped![1]).toBe("consultado");
    expect(Number(ped![2]) + Number(ped![3])).toBe(Number(ped![4]));
    expect(Number(ped![3])).toBeGreaterThan(0);
    expect(ped![5]).toBe("Es regalo <b>ñ</b>");
    await page.reload();
    await page.locator("#cuenta-boton").click();
    await verMiCuenta(page);
    await hoja(page).getByRole("tab", { name: "Mis compras" }).click();
    await expect(hoja(page)).toContainText(`Pedido #${ped![0]}`);
    const b = hoja(page).getByRole("button", { name: "Cancelar solicitud" });
    await b.click();
    await hoja(page).getByRole("button", { name: /Toca otra vez/ }).click();
    await expect(page.locator(".avisos")).toContainText("cancelado");
    expect(sql(`select estado from pedido where id=${ped![0]}`)).toBe("cancelado");
    await expect(hoja(page).locator(".cta-bienvenida")).toBeVisible();
  });
  test("envío a otra ciudad exige dirección completa y la guarda", async ({ page }) => {
    const c = await cuentaNueva();
    await entrarEnSitio(page, c.correo);
    await apartarPrimero(page, 1);
    const h = hoja(page);
    await h.locator("select").first().selectOption({ index: 4 });
    await confirmar(page).click();
    await expect(h.locator(".con-error")).toHaveCount(5);
    await h.getByLabel("Calle y número").fill("Av. Juárez 120");
    await h.getByLabel("Colonia").fill("Centro");
    await h.getByLabel("Código postal").fill("72000");
    await h.getByLabel("Ciudad o municipio").fill("Puebla");
    await h.getByLabel("Estado").selectOption("Puebla");
    await confirmar(page).click();
    await expect(h).toContainText("Listo");
    expect(sql(`select direccion_envio from pedido where cliente_id=${c.id}`)).toBe("Av. Juárez 120 · Col. Centro · C.P. 72000 · Puebla, Puebla");
  });
  test("no deja más de 5 solicitudes abiertas y lo explica", async ({ page }) => {
    const c = await cuentaNueva();
    sql(`insert into pedido(cliente_id,presentacion_id,precio_pactado,estado) select ${c.id}, (select min(id) from presentacion), 5000, 'consultado' from generate_series(1,5)`);
    await entrarEnSitio(page, c.correo);
    await apartarPrimero(page, 2);
    await confirmar(page).click();
    await expect(hoja(page).locator(".cta-error")).toContainText(/5/);
    expect(numero(`select count(*) from pedido where cliente_id=${c.id}`)).toBe(5);
  });
});
test.describe("Apartar con problemas", () => {
  test.use({ permitir: [/ERR_|Failed to (load|fetch)|status of 4/] });
  test("sin internet no pierde las notas y luego se manda una vez", async ({ page, context }) => {
    const c = await cuentaNueva();
    await entrarEnSitio(page, c.correo);
    await apartarPrimero(page);
    const notas = hoja(page).locator("textarea");
    await notas.fill("para el sábado");
    await context.setOffline(true);
    await confirmar(page).click();
    await expect(hoja(page).locator(".cta-error")).toContainText("Sin conexión", { timeout: 15_000 });
    await expect(notas).toHaveValue("para el sábado");
    await context.setOffline(false);
    await confirmar(page).click();
    await expect(hoja(page)).toContainText("Listo");
    expect(numero(`select count(*) from pedido where cliente_id=${c.id}`)).toBe(1);
  });
  test("respuesta perdida: reintentar no crea un segundo pedido", async ({ page }) => {
    const c = await cuentaNueva();
    await entrarEnSitio(page, c.correo);
    await apartarPrimero(page);
    let una = true;
    await page.route(/rpc\/solicitar_pedido/, async (r) => {
      if (!una) return r.continue();
      una = false;
      await r.fetch(); // la base sí lo guardó…
      await r.abort("connectionreset"); // …pero la respuesta nunca llegó
    });
    await confirmar(page).click();
    await expect(hoja(page).locator(".cta-error")).toContainText("Sin conexión");
    await confirmar(page).click();
    await expect(hoja(page).locator(".cta-error:not(:empty), .rotulo", { hasText: /Listo|pedido|solicitud/i }).first()).toBeVisible();
    expect(numero(`select count(*) from pedido where cliente_id=${c.id} and estado<>'cancelado'`)).toBe(1);
  });
  test("sesión vencida al confirmar: lo dice y deja volver a entrar", async ({ page }) => {
    const c = await cuentaNueva();
    await entrarEnSitio(page, c.correo);
    await apartarPrimero(page);
    await page.route(/rpc\/solicitar_pedido/, (r) => r.fulfill({ status: 401, contentType: "application/json", body: '{"code":"PGRST303","message":"JWT expired"}' }));
    await confirmar(page).click();
    await expect(hoja(page).locator(".cta-error")).toContainText("expiró");
  });
});

test("Mis datos: valida, guarda y persiste", async ({ page }) => {
  const c = await cuentaNueva();
  await entrarEnSitio(page, c.correo);
  await hoja(page).getByRole("tab", { name: "Mis datos" }).click();
  await hoja(page).getByLabel("Nombre completo").fill("");
  await hoja(page).getByRole("button", { name: "Guardar cambios" }).click();
  await expect(hoja(page).locator(".con-error")).toHaveCount(1);
  await hoja(page).getByLabel("Nombre completo").fill("Nuevo Nombre");
  await hoja(page).getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.locator(".avisos")).toContainText("Datos guardados");
  await expect(page.locator("#cuenta-boton")).toContainText("Nuevo");
  expect(sql(`select nombre from cliente where id=${c.id}`)).toBe("Nuevo Nombre");
});

test("teléfono: Atrás con Mi cuenta abierta cierra la hoja, no la tienda", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/terminos.html");
  await page.goto("/");
  await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  await page.locator("#cuenta-boton").click();
  await expect(hoja(page)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/8787\/$/);
  await expect(hoja(page)).toBeHidden();
});

for (const [nombre, abrir, encima] of [
  ["el menú", "#menu-abrir", "#menu"],
  ["los filtros", "", "dialog[open]"],
] as const) {
  test(`teléfono: Atrás con ${nombre} abierto cierra eso, no la tienda`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/terminos.html");
    await page.goto("/");
    await expect(page.locator(".ficha-enlace").first()).toBeVisible();
    if (abrir) await page.locator(abrir).click();
    else await page.getByRole("button", { name: /^Filtr/ }).first().click();
    await expect(page.locator(encima)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/8787\/$/);
    await expect(page.locator(encima)).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/terminos/);
  });
}
test("registro a medias: Atrás pregunta, y si se queda no pierde lo escrito", async ({ page }) => {
  await page.goto("/terminos.html");
  await page.goto("/");
  await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  await page.locator("#cuenta-crear").click();
  await expect(hoja(page)).toBeVisible();
  const nombre = hoja(page).locator("input").first();
  await nombre.fill("Prueba a medias");
  let preguntas = 0;
  page.on("dialog", (d) => { preguntas++; void d.dismiss(); });
  for (const vez of [1, 2]) {
    await page.goBack();
    await expect.poll(() => preguntas).toBe(vez);
    await expect(hoja(page)).toBeVisible();
    await expect(nombre).toHaveValue("Prueba a medias");
  }
});
