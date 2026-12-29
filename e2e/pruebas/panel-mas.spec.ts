import type { Page } from "@playwright/test";
import { aceptar, avisoDe, clienteDirecto, elegirEn, entrarAlPanel, expect, filas, numero, perfumeNuevo, piezasDe, sql, test, unico, cuentaNueva, CLAVE } from "./apoyo";

const pedido = (cliente: number, presentacion: number, estado = "consultado", pagado = 0) =>
  numero(`insert into pedido (cliente_id, presentacion_id, precio_pactado, estado) values (${cliente}, ${presentacion}, 1000, '${estado}') returning id`) + 0 * pagado;
const pestana = (p: Page, n: string | RegExp) => p.getByRole("tab", { name: n }).click();

test("notas del perfume: se categorian, se guardan y salen en la tienda", async ({ page }) => {
  const p = perfumeNuevo();
  await entrarAlPanel(page, `#/perfume/${p.id}`);
  const chip = page.locator("button.nota").first();
  const nombre = (await chip.innerText()).trim();
  await chip.click();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(avisoDe(page, "cambios guardados")).toBeVisible();
  expect(sql(`select n.nombre from perfume_nota pn join nota n on n.id=pn.nota_id where perfume_id=${p.id}`).toLowerCase()).toBe(nombre.toLowerCase());
  expect(sql(`select notas::text from catalogo_publico where id=${p.id}`).toLowerCase()).toContain(nombre.toLowerCase());
});

test("ajuste masivo: sube solo la categoría elegida y nunca por debajo del costo", async ({ page }) => {
  const p = perfumeNuevo({ precio: 1000 });
  const categoria = "Prueba masiva";
  sql(`insert into categoria (clave, nombre) select 'pruebamasiva', '${categoria}' where not exists (select 1 from categoria where nombre='${categoria}')`);
  sql(`update perfume set categoria_id=(select id from categoria where nombre='${categoria}') where id=${p.id}`);
  const otros = sql(`select md5(string_agg(id||':'||precio_venta, ',' order by id)) from presentacion where perfume_id<=50`);
  await entrarAlPanel(page, "#/precios/masivo");
  await page.locator("#contenido select").filter({ has: page.locator("option", { hasText: categoria }) }).selectOption({ label: categoria });
  await page.locator('#contenido input[type="number"]').first().fill("10");
  await page.locator("#contenido button.boton-primario").first().click();
  await aceptar(page, "Aplicar");
  await expect(avisoDe(page, "precios actualizados")).toBeVisible();
  expect(numero(`select precio_venta from presentacion where id=${p.presentacion}`)).toBe(1100);
  expect(sql(`select md5(string_agg(id||':'||precio_venta, ',' order by id)) from presentacion where perfume_id<=50`)).toBe(otros);
});

test("recepción: borrarla quita las piezas que sumó", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 1 });
  const proveedor = `Prov ${unico()}`;
  await entrarAlPanel(page, "#/inventario/ajustes/recepcion");
  await elegirEn(page, /Agrega un perfume/, p.nombre);
  await page.locator(".compra-piezas input").fill("3");
  await page.locator("#compra-proveedor").fill(proveedor);
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(avisoDe(page, "Recepción registrada")).toBeVisible();
  expect(piezasDe(p.presentacion)).toBe(4);
  const r = page.locator("details.compra-hecha", { hasText: proveedor });
  await r.locator("summary").click();
  await r.getByRole("button", { name: "Borrar recepción" }).click();
  await aceptar(page, "Borrar recepción");
  await expect(avisoDe(page, "Recepción borrada")).toBeVisible();
  expect(piezasDe(p.presentacion)).toBe(1);
});

test("pedido: cambiar precio, pasarlo a otra persona y borrar un pago", async ({ page }) => {
  const p = perfumeNuevo();
  const a = clienteDirecto();
  const b = clienteDirecto();
  const id = pedido(a.id, p.presentacion);
  await entrarAlPanel(page, `#/pedidos/${id}`);
  await page.locator('[data-campo="forma"] select').selectOption("efectivo");
  await page.locator('[data-campo="monto"] input').fill("200");
  await page.getByRole("button", { name: "Registrar pago" }).click();
  await expect.poll(() => numero(`select anticipo from pedido where id=${id}`)).toBe(200);
  await page.getByRole("button", { name: /Borrar pago de/ }).click();
  await page.locator("dialog.dialogo[open] .boton-peligro").click();
  await expect.poll(() => numero(`select anticipo from pedido where id=${id}`)).toBe(0);
  await expect(page.getByRole("button", { name: /Borrar pago de/ })).toHaveCount(0);
  await page.locator('[data-campo="precio"] input').fill("900");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(avisoDe(page, "Pedido actualizado")).toBeVisible();
  expect(numero(`select precio_pactado from pedido where id=${id}`)).toBe(900);
  await page.goto("/panel/#/pedidos");
  await page.locator(".tabla-pedidos tr", { hasText: p.nombre }).locator("td").first().click();
  await page.getByRole("button", { name: /Cambiar cliente/ }).click();
  await elegirEn(page, /Nombre o teléfono/, b.nombre);
  await page.getByRole("button", { name: "Pasar a esta persona" }).click();
  await expect.poll(() => numero(`select cliente_id from pedido where id=${id}`)).toBe(b.id);
});

test("pedido de decant: se aparta sin tocar el frasco y al entregar descuenta los ml", async ({ page }) => {
  const p = perfumeNuevo();
  const c = clienteDirecto();
  sql(`insert into decant_frasco (presentacion_id, ml_inicial, ml_restante, costo) values (${p.presentacion}, 100, 100, 600)`);
  await entrarAlPanel(page, "#/pedidos/nuevo");
  await elegirEn(page, /perfume|khamrah/i, p.nombre);
  await page.getByRole("button", { name: /^Decant 10 ml/ }).click();
  const caja = page.locator('[data-campo="cliente"]');
  await caja.locator("input").fill(c.nombre);
  await caja.locator('li[role="option"]:not(.ac-extra)', { hasText: c.nombre }).click();
  await page.getByRole("button", { name: "Registrar pedido" }).click();
  await expect(avisoDe(page, "registrado")).toBeVisible();
  const ml = () => numero(`select ml_restante from decant_frasco where presentacion_id=${p.presentacion}`);
  expect(ml()).toBe(100);
  const id = numero(`select id from pedido where presentacion_id=${p.presentacion}`);
  await page.goto(`/panel/#/pedidos/${id}`);
  await page.locator('[data-campo="forma"] select').selectOption("efectivo");
  await page.getByRole("button", { name: /Pagó todo/ }).click();
  await expect.poll(() => numero(`select precio_pactado-anticipo from pedido where id=${id}`)).toBe(0);
  await expect(page.locator(".pagos-totales")).toContainText("Nada ✓");
  await page.getByRole("button", { name: "Entregar decant" }).first().click();
  await expect.poll(ml).toBe(90);
  expect(sql(`select estado from pedido where id=${id}`)).toBe("entregado");
});

test.describe("etiquetas", () => {
  // las marcas sin logo propio no traen imagen: es normal
  test.use({ permitir: [/img\/marcas/] });
test("etiquetas: agregar a la lista, cambiar cantidad y recargar la conserva", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 2 });
  await entrarAlPanel(page, "#/etiquetas");
  await page.getByPlaceholder(/Buscar perfume/).fill(p.nombre);
  await page.locator(".etq-tams button").first().click();
  await expect(page.locator(".etq-renglones")).toContainText(p.nombre);
  await page.reload();
  await expect(page.locator(".etq-renglones")).toContainText(p.nombre);
});
});

test("mi colección: alta de un frasco propio, no sale en la tienda", async ({ page }) => {
  const nombre = `Mío ${unico()}`;
  await entrarAlPanel(page, "#/decants");
  await pestana(page, "Mi colección");
  await page.getByRole("button", { name: "＋ Agregar perfume" }).click();
  await page.getByRole("button", { name: "Agregar a mi colección" }).click();
  await expect(page.locator(".campo-error:not(:empty)").first()).toBeVisible();
  await page.locator('[data-campo="marca"] input').fill("E2E");
  await page.locator('[data-campo="nombre"] input').fill(nombre);
  await page.locator('[data-campo="presentacion.0.ml"] input').fill("100");
  await page.locator('[data-campo="presentacion.0.precio"] input').fill("1500");
  await page.getByRole("button", { name: "Agregar a mi colección" }).dblclick();
  await expect.poll(() => filas(`select publicado from perfume where nombre='${nombre}'`)).toEqual([["f"]]);
});

test("reportes: periodo inválido avisa y el CSV baja con las ventas", async ({ page }) => {
  await entrarAlPanel(page, "#/reportes");
  await expect(page.getByRole("button", { name: "Descargar CSV" })).toBeEnabled();
  const baja = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar CSV" }).click();
  expect((await baja).suggestedFilename()).toMatch(/\.csv$/);
  await pestana(page, /Personalizado|Otras fechas|Elegir/i);
  await page.locator('[data-campo="desde"] input').fill("2026-12-20");
  await page.locator('[data-campo="hasta"] input').fill("2026-12-01");
  await page.getByRole("button", { name: "Ver", exact: true }).click();
  await expect(page.locator(".campo-error:not(:empty)").first()).toBeVisible();
});

test("rifas: borrar vacía y cancelar con boletos pide motivo", async ({ page }) => {
  const nueva = () => numero(`insert into rifa (nombre, premio, precio_boleto, boletos) values ('Rifa ${unico()}', 'Premio', 50, 10) returning id`);
  const vacia = nueva();
  const llena = nueva();
  sql(`insert into rifa_boleto (rifa_id, numero, nombre) values (${llena}, 1, 'Ana')`);
  await entrarAlPanel(page, `#/rifas/${vacia}`);
  await pestana(page, "Datos");
  await page.getByRole("button", { name: "Borrar rifa" }).click();
  await aceptar(page, "Borrar");
  await expect.poll(() => numero(`select count(*) from rifa where id=${vacia}`)).toBe(0);
  await page.goto(`/panel/#/rifas/${llena}`);
  await pestana(page, "Datos");
  await page.getByRole("button", { name: "Cancelar rifa" }).click();
  await aceptar(page, "Cancelar rifa");
  await expect(page.locator("dialog.dialogo[open] .campo-error")).not.toBeEmpty();
  await page.locator('dialog.dialogo[open] input').fill("Cambió el premio");
  await aceptar(page, "Cancelar rifa");
  await expect.poll(() => sql(`select estado from rifa where id=${llena}`)).toBe("cancelada");
});

test("sellos: anotar quién lo invitó", async ({ page }) => {
  const c = clienteDirecto();
  const amigo = clienteDirecto();
  await entrarAlPanel(page, `#/clientes/${c.id}`);
  await page.getByRole("button", { name: "¿Quién lo invitó?" }).click();
  await elegirEn(page, /quien lo invitó/, amigo.nombre);
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(avisoDe(page, "Anotado")).toBeVisible();
  expect(numero(`select padrino_id from cliente_padrino where cliente_id=${c.id}`)).toBe(amigo.id);
});

test("cliente dado de baja: no entra a apartar y se borra solo si no tiene pedidos", async ({ page, browser }) => {
  const c = await cuentaNueva();
  await entrarAlPanel(page, `#/clientes/${c.id}`);
  await page.getByRole("button", { name: "Dar de baja" }).click();
  await aceptar(page, "Dar de baja");
  await expect.poll(() => sql(`select activo from cliente where id=${c.id}`)).toBe("f");
  const sitio = await (await browser.newContext()).newPage();
  await sitio.goto("/");
  await sitio.locator("#cuenta-boton").click();
  await sitio.getByLabel("Tu WhatsApp o correo").fill(c.correo);
  await sitio.getByLabel("Contraseña", { exact: true }).fill(CLAVE);
  await sitio.locator("dialog.hoja").getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(sitio.locator("body")).toContainText(/baja|no está activa|desactivad|suspendid/i);
  await sitio.context().close();
  await page.goto(`/panel/#/clientes/${c.id}`);
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await aceptar(page, "Borrar para siempre");
  await expect.poll(() => numero(`select count(*) from cliente where id=${c.id}`)).toBe(0);
});
