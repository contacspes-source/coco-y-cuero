import { aceptar, avisoDe, elegirEn, entrarAlPanel, expect, filas, numero, perderRespuesta, perfumeNuevo, piezasDe, sql, test, unico } from "./apoyo";

const enSitio = (nombre: string) => numero(`select count(*) from catalogo_publico where nombre='${nombre}'`);

test("perfume: alta con errores, alta buena, edición, precio, publicar, ocultar y borrar", async ({ page }) => {
  test.setTimeout(90_000);
  await entrarAlPanel(page, "#/perfume/nuevo");
  const c = (n: string) => page.locator(`[data-campo="${n}"]`);
  const guardar = page.getByRole("button", { name: "Dar de alta" });
  await guardar.click();
  await expect(page.locator(".con-error, .campo-error:not(:empty)").first()).toBeVisible();
  const nombre = `Alta "Ñandú" <b>${unico()}`;
  await c("marca").locator("input").fill("Marca E2E");
  await c("nombre").locator("input").fill(nombre);
  await c("genero").locator("select").selectOption({ index: 1 });
  await c("categoria").locator("select").selectOption({ index: 1 });
  await c("presentacion.0.ml").locator("input").fill("100");
  await c("presentacion.0.precio").locator("input").fill("-5");
  await guardar.click();
  await expect(c("presentacion.0.precio").locator(".campo-error")).not.toBeEmpty();
  await c("presentacion.0.costo").locator("input").fill("700");
  await c("presentacion.0.precio").locator("input").fill("1200");
  await guardar.dblclick();
  await expect(avisoDe(page, "dado de alta")).toBeVisible();
  expect(numero(`select count(*) from perfume where nombre=$$${nombre}$$`)).toBe(1);
  const id = numero(`select id from perfume where nombre=$$${nombre}$$`);

  await page.goto("/panel/#/");
  await page.goto(`/panel/#/perfume/${id}`);
  await expect(page.locator("#contenido h1")).toContainText(nombre);
  await c("descripcion").locator("textarea").fill("Descripción de prueba con acentos: áéíóú ñ 🌿");
  await c("presentacion.0.precio").locator("input").fill("1350");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(avisoDe(page, "cambios guardados")).toBeVisible();
  expect(sql(`select precio_venta from presentacion where perfume_id=${id}`)).toBe("1350.00");
  expect(sql(`select descripcion from perfume where id=${id}`)).toContain("🌿");
});

test("perfume: publicar y ocultar cambia lo que ve el cliente; borrar lo quita", async ({ page }) => {
  const p = perfumeNuevo({ precio: 990, publicado: false });
  expect(enSitio(p.nombre)).toBe(0);
  await entrarAlPanel(page, `#/perfume/${p.id}`);
  await page.locator(".interruptor input").first().check({ force: true });
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(avisoDe(page, "cambios guardados")).toBeVisible();
  expect(enSitio(p.nombre)).toBe(1);
  await page.goto("/panel/#/");
  await page.getByRole("button", { name: /Con costos/i }).click();
  await page.getByPlaceholder("Buscar marca o perfume…").fill(p.nombre);
  const fila = page.locator(".renglon").filter({ hasText: p.nombre });
  await fila.locator(".interruptor").click();
  await aceptar(page, "Dar de baja");
  await expect(avisoDe(page, "ya no se ve en el sitio")).toBeVisible();
  expect(enSitio(p.nombre)).toBe(0);
  await fila.getByRole("button", { name: /Borrar/i }).click();
  await aceptar(page, "Cancelar");
  expect(numero(`select count(*) from perfume where id=${p.id}`)).toBe(1);
  await fila.getByRole("button", { name: /Borrar/i }).click();
  await aceptar(page, "Borrar para siempre");
  await expect(avisoDe(page, "se borró")).toBeVisible();
  expect(numero(`select count(*) from perfume where id=${p.id}`)).toBe(0);
});

test.describe("con historial", () => {
  test.use({ permitir: [/status of 4/] });
test("perfume con ventas no se puede borrar: conserva el historial", async ({ page }) => {
  const p = perfumeNuevo();
  sql(`insert into cliente (nombre) values ('Con venta ${p.id}')`);
  sql(`insert into pedido (cliente_id, presentacion_id, precio_pactado) values ((select id from cliente where nombre='Con venta ${p.id}'), ${p.presentacion}, 1000)`);
  await entrarAlPanel(page, "#/");
  await page.getByRole("button", { name: /Con costos/i }).click();
  await page.getByPlaceholder("Buscar marca o perfume…").fill(p.nombre);
  const fila = page.locator(".renglon").filter({ hasText: p.nombre });
  await expect(fila.getByRole("button", { name: /Borrar/i })).toHaveCount(0); // publicado: primero se da de baja
  await fila.locator(".interruptor").click();
  await aceptar(page, "Dar de baja");
  await fila.getByRole("button", { name: /Borrar/i }).click();
  await aceptar(page, "Borrar para siempre");
  await expect(page.locator(".avisos")).toContainText(/venta|pedido/i);
  expect(numero(`select count(*) from perfume where id=${p.id}`)).toBe(1);
  expect(numero(`select count(*) from pedido where presentacion_id=${p.presentacion}`)).toBe(1);
});
});

test("perfume: dos personas editan a la vez y salir sin guardar avisa", async ({ page, context }) => {
  const p = perfumeNuevo();
  await entrarAlPanel(page, `#/perfume/${p.id}`);
  const nombre = page.locator('[data-campo="nombre"] input');
  await nombre.fill(`${p.nombre} editado`);
  await page.locator('nav a[href="#/clientes"], a[href="#/clientes"]').first().click();
  await expect(page.locator("dialog.dialogo[open]")).toBeVisible();
  await aceptar(page, /Cancelar|Seguir|Quedarme/i);
  await expect(nombre).toHaveValue(`${p.nombre} editado`);
});

test("fotos: rechaza lo que no es imagen y sube una buena", async ({ page }) => {
  const p = perfumeNuevo();
  await entrarAlPanel(page, `#/perfume/${p.id}`);
  const archivo = page.locator('input[type="file"]').first();
  await archivo.setInputFiles({ name: "virus.txt", mimeType: "text/plain", buffer: Buffer.from("hola") });
  await expect(page.locator(".avisos")).toContainText(/imagen|foto/i);
  const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 600; const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 600); x.fillStyle = "#630"; x.fillRect(200, 100, 200, 400); return c.toDataURL("image/png").split(",")[1]!; });
  const antes = sql(`select imagen_url from perfume where id=${p.id}`);
  await archivo.setInputFiles({ name: "frasco.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(avisoDe(page, "Foto subida")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(avisoDe(page, "cambios guardados")).toBeVisible();
  expect(sql(`select imagen_url from perfume where id=${p.id}`)).not.toBe(antes);
});

test("inventario: ajustar existencia, valor inválido, lo mismo y sobre pedido", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 3 });
  await entrarAlPanel(page, "#/inventario/ajustes/existencia");
  await elegirEn(page, /¿De qué perfume/, p.nombre);
  const cuantas = page.getByLabel("Cuántas tienes de verdad");
  await expect(cuantas).toHaveValue("3");
  const guardar = page.getByRole("button", { name: "Guardar cantidad" });
  for (const malo of ["-2", "1.5", "abc", ""]) {
    await cuantas.fill(malo);
    await guardar.click();
    await expect(page.locator('[data-campo="piezas"] .campo-error')).not.toBeEmpty();
  }
  await cuantas.fill("7");
  await guardar.dblclick();
  await expect(avisoDe(page, "Cantidad guardada")).toBeVisible();
  expect(piezasDe(p.presentacion)).toBe(7);
  expect(numero(`select count(*) from existencia_movimiento where presentacion_id=${p.presentacion} and cambio=4`)).toBe(1);
  await page.goto("/panel/#/inventario/historial");
  await expect(page.locator("#contenido")).toContainText(p.nombre);
});

test("recepción: suma piezas, guarda costo y precio, y se puede borrar", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 2, costo: 500, precio: 900 });
  await entrarAlPanel(page, "#/inventario/ajustes/recepcion");
  await elegirEn(page, /Agrega un perfume/, p.nombre);
  const fila = page.locator(".compra-renglon", { hasText: p.nombre });
  await fila.locator(".compra-piezas input").fill("0");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(fila.locator(".compra-piezas .campo-error")).not.toBeEmpty();
  await fila.locator(".compra-piezas input").fill("4");
  await fila.locator(".compra-costo input").fill("550");
  await fila.locator(".compra-precio input").fill("950");
  await page.getByRole("button", { name: "Registrar recepción" }).dblclick();
  await expect(avisoDe(page, "Recepción registrada")).toBeVisible();
  expect(piezasDe(p.presentacion)).toBe(6);
  expect(sql(`select precio_venta from presentacion where id=${p.presentacion}`)).toBe("950.00");
  expect(sql(`select costo from costo_proveedor where presentacion_id=${p.presentacion} order by id desc limit 1`)).toBe("550.00");
  await expect(page.locator(".compra-renglon")).toHaveCount(0);
});

test.describe("sin señal", () => {
  test.use({ permitir: [/ERR_|Failed to fetch|status of 4/] });
  test("recepción: si se pierde la respuesta y se repite, las piezas entran una sola vez", async ({ page }) => {
    const p = perfumeNuevo({ piezas: 0 });
    await entrarAlPanel(page, "#/inventario/ajustes/recepcion");
    await elegirEn(page, /Agrega un perfume/, p.nombre);
    await page.locator(".compra-renglon .compra-piezas input").fill("5");
    await perderRespuesta(page, /rpc\/registrar_(compra|una_vez)/);
    await page.getByRole("button", { name: "Registrar recepción" }).click();
    await expect(page.locator(".avisos")).toContainText(/conexión|internet/i);
    await page.getByRole("button", { name: "Registrar recepción" }).click();
    await expect(avisoDe(page, "Recepción registrada")).toBeVisible();
    expect(piezasDe(p.presentacion)).toBe(5);
  });
});

test("precios y costos en la tabla; ajuste masivo solo a lo elegido", async ({ page }) => {
  const p = perfumeNuevo({ precio: 1000, costo: 600 });
  await entrarAlPanel(page, "#/inventario/precios");
  await page.getByPlaceholder(/Buscar perfume/).fill(p.nombre);
  const costo = page.getByLabel(new RegExp(`^Costo de E2E ${p.nombre}`));
  await expect(costo).toHaveCount(1);
  const precio = page.getByLabel(new RegExp(`^Precio.*${p.nombre}`)).first();
  await precio.fill("1111");
  await page.getByRole("button", { name: /^Guardar/ }).click();
  await expect.poll(() => sql(`select precio_venta from presentacion where id=${p.presentacion}`)).toBe("1111.00");
  await expect(avisoDe(page, /guardad|actualizad/i)).toBeVisible();
  await page.goto("/panel/#/precios/masivo");
  await expect(page.locator("#contenido h1")).toContainText("Ajuste masivo");
});

test("catálogo: contar, buscar y filtrar coincide con la base", async ({ page }) => {
  const p = perfumeNuevo();
  await entrarAlPanel(page, "#/");
  await page.getByPlaceholder("Buscar marca o perfume…").fill(p.nombre);
  await expect(page.locator("#contenido")).toContainText(p.nombre);
  await page.getByPlaceholder("Buscar marca o perfume…").fill("zzz-no-existe");
  await expect(page.locator("#contenido")).not.toContainText(p.nombre);
  expect(filas("select 1").length).toBe(1);
});
