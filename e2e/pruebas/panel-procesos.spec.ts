import type { Page } from "@playwright/test";
import { aceptar, avisoDe, clienteDirecto, cuentaNueva, elegirEn, entrarAlPanel, entrarEnSitio, expect, filas, numero, perfumeNuevo, piezasDe, sql, test, unico } from "./apoyo";

function frascoAbierto(presentacion: number, ml = 100, costo = 600) {
  return numero(`insert into decant_frasco (presentacion_id, ml_inicial, ml_restante, costo) values (${presentacion}, ${ml}, ${ml}, ${costo}) returning id`);
}
const pestana = (p: Page, n: string | RegExp) => p.getByRole("tab", { name: n }).click();

// ---------------------------------------------------------------- compra completa
test("compra: el cliente aparta en la página, el panel la lleva hasta entregar y el cliente ve cada cambio", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const p = perfumeNuevo({ precio: 1000, piezas: 1 });
  const c = await cuentaNueva();
  await entrarEnSitio(page, c.correo);
  await page.goto(`/?perfume=${p.id}`);
  await page.locator(".det-apartar").click();
  await page.locator("dialog.hoja").getByRole("button", { name: /^(Confirmar|Apartar|Enviar|Mandar)/ }).first().click();
  await expect.poll(() => numero(`select count(*) from pedido where cliente_id=${c.id}`)).toBe(1);
  const id = numero(`select id from pedido where cliente_id=${c.id}`);
  expect(filas(`select estado, precio_pactado, descuento from pedido where id=${id}`)).toEqual([["consultado", "900.00", "100.00"]]);
  expect(piezasDe(p.presentacion)).toBe(1);

  const panel = await (await browser.newContext()).newPage();
  await entrarAlPanel(panel, `#/pedidos/${id}`);
  await expect(panel.locator("#contenido")).toContainText(c.nombre);
  await panel.locator('[data-campo="forma"] select').selectOption("transferencia");
  await panel.getByRole("button", { name: /Pagó todo/ }).click();
  await expect.poll(() => sql(`select anticipo from pedido where id=${id}`)).toBe("900.00");
  for (const estado of ["apartado", "comprado", "entregado"]) {
    if (sql(`select estado from pedido where id=${id}`) !== estado) {
      await panel.locator("#contenido .boton-primario", { hasText: { apartado: /apartado|Apartar/i, comprado: /compr/i, entregado: /entreg/i }[estado]! }).first().click();
      await expect.poll(async () => {
        const d = panel.locator("dialog.dialogo[open]");
        if (await d.isVisible()) await aceptar(panel, /Sí/);
        return sql(`select estado from pedido where id=${id}`);
      }).toBe(estado);
    }
    await page.goto("/");
    await page.locator("#cuenta-boton").click();
    await page.locator("dialog.hoja").getByRole("tab", { name: "Mis compras" }).click();
    await expect(page.locator("dialog.hoja")).toContainText(p.nombre);
    await expect(page.locator("dialog.hoja")).toContainText({ apartado: /apartado|preparando|pagad/i, comprado: /comprad|camino|listo|conseguid/i, entregado: /entregad/i }[estado]!);
  }
  expect(piezasDe(p.presentacion)).toBe(0);
  await panel.context().close();
});

test("compra: con la última pieza vendida, la página dice que está agotado o sobre pedido", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 0 });
  await page.goto(`/?perfume=${p.id}`);
  await expect(page.locator("dialog[open]")).toContainText(p.nombre);
  await expect(page.locator("dialog[open]")).toContainText(/agotado|sobre pedido|sin existencia|encargo/i);
});

// ---------------------------------------------------------------- decants
test("decants: abrir frasco descuenta una pieza, vender descuenta ml y Deshacer los regresa", async ({ page }) => {
  const p = perfumeNuevo({ precio: 1000, piezas: 2 });
  await entrarAlPanel(page, "#/decants");
  await pestana(page, /Frascos/);
  await elegirEn(page, /¿De qué perfume/, p.nombre);
  await page.getByRole("button", { name: "Abrir frasco", exact: true }).click();
  await expect(avisoDe(page, "Frasco abierto")).toBeVisible();
  expect(piezasDe(p.presentacion)).toBe(1);
  await pestana(page, "Venta rápida");
  await page.getByPlaceholder(/Filtrar/).fill(p.nombre);
  await page.getByRole("button", { name: `Agregar ${p.nombre} de 5 ml` }).click();
  await page.getByRole("button", { name: `Agregar ${p.nombre} de 10 ml` }).click();
  await page.getByRole("button", { name: /^Efectivo/ }).dblclick();
  await expect(page.locator(".rapida-exito-texto")).toBeVisible();
  // $1000/100 ml × 5 + 10 = 60 y × 10 + 10 = 110
  expect(filas(`select decant_ml, precio_pactado, anticipo, estado from pedido where presentacion_id=${p.presentacion} order by 1`)).toEqual([["5", "60.00", "60.00", "entregado"], ["10", "110.00", "110.00", "entregado"]]);
  expect(numero(`select ml_restante from decant_frasco where presentacion_id=${p.presentacion}`)).toBe(85);
  await page.getByRole("button", { name: "Deshacer" }).click();
  const d = page.locator("dialog.dialogo[open] .boton").last();
  if (await d.isVisible().catch(() => false)) await d.click();
  await expect.poll(() => numero(`select ml_restante from decant_frasco where presentacion_id=${p.presentacion}`)).toBe(100);
  expect(numero(`select count(*) from pedido where presentacion_id=${p.presentacion} and estado='entregado'`)).toBe(0);
});

test("decants: no vende más ml de los que quedan", async ({ page }) => {
  const p = perfumeNuevo({ precio: 1000 });
  frascoAbierto(p.presentacion, 7);
  await entrarAlPanel(page, "#/decants");
  await page.getByPlaceholder(/Filtrar/).fill(p.nombre);
  await expect(page.getByRole("button", { name: `Agregar ${p.nombre} de 10 ml` })).toBeDisabled();
  await page.getByRole("button", { name: `Agregar ${p.nombre} de 5 ml` }).click();
  await expect(page.getByRole("button", { name: `Agregar ${p.nombre} de 5 ml` })).toBeDisabled();
});

// ---------------------------------------------------------------- sellos
test("sellos: 8 decants dan un regalo, se entrega una vez y no se repite", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const p = perfumeNuevo({ precio: 1000 });
  frascoAbierto(p.presentacion, 100);
  const c = await cuentaNueva();
  await entrarAlPanel(page);
  // abrir la cuenta ya da un sello; se completan los que falten vendiendo desde el panel
  const sellos = () => numero(`select coalesce(sum(cantidad),0) from circulo_movimiento where cliente_id=${c.id}`);
  const inicio = sellos();
  for (let i = 0; i < 8; i++) {
    sql(`begin; select set_config('request.jwt.claims', json_build_object('sub',(select auth_user_id from cliente where rol='admin' and auth_user_id is not null order by id desc limit 1),'role','authenticated')::text, true);
      select vender_decant(${c.id}, ${p.presentacion}, 5, 60, 0, 60, 'efectivo'); commit;`);
  }
  expect(inicio).toBeGreaterThanOrEqual(0);
  await page.goto(`/panel/#/clientes/${c.id}`);
  await page.reload();
  await page.getByRole("button", { name: "Entregar regalo" }).click();
  await elegirEn(page, /Perfume con frasco abierto/, p.nombre);
  await page.locator(".sellos-opcion", { hasText: "5 ml" }).click();
  await page.getByRole("button", { name: "Entregar gratis" }).dblclick();
  await expect(avisoDe(page, "Regalo entregado")).toBeVisible();
  expect(numero(`select count(*) from regalo_uso u join pedido p on p.id=u.pedido_id where p.cliente_id=${c.id}`)).toBe(1);
  await expect(page.getByRole("button", { name: "Entregar regalo" })).toHaveCount(0);
  // y el cliente lo ve en su cuenta
  const sitio = await (await browser.newContext()).newPage();
  await entrarEnSitio(sitio, c.correo);
  await expect(sitio.locator("dialog.hoja")).toContainText(/sello/i);
  await sitio.context().close();
});

// ---------------------------------------------------------------- rifas
test("rifa manual: errores, crear, apartar, cobrar, sortear solo entre pagados y acta", async ({ page }) => {
  test.setTimeout(90_000);
  const nombre = `Rifa ${unico()}`;
  await entrarAlPanel(page, "#/rifas/nueva");
  const c = (n: string) => page.locator(`[data-campo="${n}"]`);
  await c("automatica").locator("select").selectOption({ index: 0 }).catch(() => {});
  await page.getByRole("button", { name: "Crear rifa" }).click();
  await expect(c("nombre").locator(".campo-error")).not.toBeEmpty();
  const opciones = await c("automatica").locator("option").evaluateAll((o) => o.map((x) => [(x as HTMLOptionElement).value, x.textContent]));
  const manual = opciones.find(([, t]) => /mano|vend|manual/i.test(t ?? ""));
  if (manual) await c("automatica").locator("select").selectOption(manual[0]!);
  await c("nombre").locator("input").fill(nombre);
  await c("premio").locator("input").fill("Decant 10 ml");
  await c("precioBoleto").locator("input").fill("50");
  await c("boletos").locator("input").fill("10");
  await page.getByRole("button", { name: "Crear rifa" }).dblclick();
  await expect(avisoDe(page, "Rifa creada")).toBeVisible();
  const id = numero(`select id from rifa where nombre='${nombre}'`);
  expect(numero(`select count(*) from rifa where nombre='${nombre}'`)).toBe(1);
  for (const [n, quien] of [[2, "Ana"], [5, "Beto"]] as const) {
    await page.goto(`/panel/#/rifas/${id}`);
    await pestana(page, "Boletos");
    await page.locator("#contenido button", { hasText: new RegExp(`^0?${n}$`) }).first().click();
    await page.getByPlaceholder("Nombre", { exact: true }).fill(quien);
    await page.getByRole("button", { name: /^Apartar número/ }).click();
    await expect.poll(() => numero(`select count(*) from rifa_boleto where rifa_id=${id} and numero=${n}`)).toBe(1);
  }
  await pestana(page, "Compradores");
  await page.locator("#contenido li, #contenido article, #contenido tr").filter({ hasText: "Beto" }).last().getByRole("button", { name: /Cobrar|pag/i }).first().click();
  await expect.poll(() => sql(`select pagado from rifa_boleto where rifa_id=${id} and numero=5`)).toBe("t");
  await pestana(page, "Sorteo");
  await expect(page.locator(".rifa-sorteo")).toContainText("Entra 1 boleto");
  await page.getByRole("button", { name: /Sortear al azar/ }).click();
  await aceptar(page, "Sortear");
  await expect(avisoDe(page, "Ganó el")).toBeVisible({ timeout: 25_000 });
  expect(sql(`select estado||' '||ganador from rifa where id=${id}`)).toBe("sorteada 5");
  await page.reload();
  await pestana(page, "Sorteo");
  await expect(page.locator("#contenido")).toContainText("Beto");
  await expect(page.getByRole("button", { name: /Sortear al azar/ })).toHaveCount(0);
});

test("rifa automática de body mist: la venta da un boleto por pieza y la devolución lo quita", async ({ page }) => {
  sql(`update rifa set estado='cancelada', cancelada_en=now(), cancelacion_motivo='prueba anterior' where automatica='body_mist' and estado='abierta'`);
  const rifa = numero(`insert into rifa (nombre, premio, precio_boleto, boletos, automatica) values ('Mist ${unico()}', 'Body mist', 0, 50, 'body_mist') returning id`);
  const p = perfumeNuevo({ precio: 400, costo: 200, piezas: 5 });
  sql(`update perfume set tipo='Body mist' where id=${p.id}`);
  const c = clienteDirecto();
  await entrarAlPanel(page, "#/venta");
  await elegirEn(page, /perfume|khamrah/i, p.nombre);
  const caja = page.locator('[data-campo="cliente"]');
  await caja.locator("input").fill(c.nombre);
  await caja.locator('li[role="option"]:not(.ac-extra)', { hasText: c.nombre }).click();
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect.poll(() => numero(`select count(*) from rifa_boleto where rifa_id=${rifa} and nombre='${c.nombre}'`)).toBe(1);
  const id = numero(`select id from pedido where presentacion_id=${p.presentacion}`);
  await page.goto(`/panel/#/pedidos/${id}`);
  await page.getByRole("button", { name: "Devolver", exact: true }).click();
  await page.locator('[data-campo="motivo"] input').fill("Se rompió");
  await page.getByRole("button", { name: "Registrar devolución" }).click();
  await expect(avisoDe(page, /devuelto/)).toBeVisible();
  expect(numero(`select count(*) from rifa_boleto where rifa_id=${rifa} and nombre='${c.nombre}'`)).toBe(0);
  sql(`update rifa set estado='cancelada', cancelada_en=now(), cancelacion_motivo='fin de la prueba' where id=${rifa}`);
});

// ---------------------------------------------------------------- cotización
test("cotización: errores, guardar, anticipo, entregar registra las ventas una vez", async ({ page }) => {
  test.setTimeout(90_000);
  const p = perfumeNuevo({ precio: 1000, piezas: 5 });
  const c = clienteDirecto();
  await entrarAlPanel(page, "#/preventa/nueva");
  const guardar = page.getByRole("button", { name: "Guardar cotización" });
  await guardar.click();
  await expect(page.locator(".con-error").first()).toBeVisible();
  await elegirEn(page, /Nombre o teléfono del cliente/, c.nombre);
  await elegirEn(page, /Busca un perfume/, p.nombre);
  await page.getByRole("button", { name: "Una más" }).click();
  await page.getByLabel(new RegExp(`Precio de .*${p.nombre}`)).fill("900");
  await guardar.dblclick();
  await expect(avisoDe(page, "guardada")).toBeVisible();
  const cot = numero(`select max(id) from cotizacion where cliente_id=${c.id}`);
  expect(numero(`select count(*) from cotizacion where cliente_id=${c.id}`)).toBe(1);
  await page.getByRole("button", { name: "Aceptó la cotización" }).click();
  await expect.poll(() => sql(`select estado from cotizacion where id=${cot}`)).toBe("aceptada");
  await page.locator('[data-campo="monto"] input').fill("900");
  await page.getByRole("button", { name: "Registrar pago" }).click();
  await expect.poll(() => numero(`select coalesce(sum(monto),0) from cotizacion_pago where cotizacion_id=${cot}`)).toBe(900);
  await expect.poll(() => sql(`select estado from cotizacion where id=${cot}`)).toBe("anticipo");
  await page.getByRole("button", { name: "Ya los tengo: entregar" }).click();
  await aceptar(page, /Entregar/);
  await expect(avisoDe(page, "Entregada")).toBeVisible();
  expect(filas(`select count(*), sum(precio_pactado), sum(anticipo) from pedido where presentacion_id=${p.presentacion} and estado='entregado'`)).toEqual([["2", "1800.00", "900.00"]]);
  expect(piezasDe(p.presentacion)).toBe(3);
});

// ---------------------------------------------------------------- tianguis y etiquetas
test("tianguis: vitrina, precios, QR, conteo y transferencia", async ({ page }) => {
  const p = perfumeNuevo({ precio: 1000, piezas: 4 });
  frascoAbierto(p.presentacion);
  await entrarAlPanel(page, "#/vitrina/precios");
  await page.getByPlaceholder(/Buscar perfume o marca/).fill(p.nombre);
  await expect(page.locator("#contenido")).toContainText("$60");
  await page.goto("/panel/#/vitrina/qr");
  const bajar = page.waitForEvent("download");
  await page.getByRole("button", { name: /Descargar/ }).first().click();
  expect((await bajar).suggestedFilename()).toMatch(/png|pdf/);
  await page.goto("/panel/#/vitrina/transferencia");
  const clabe = page.locator('[data-campo="clabe"] input');
  await clabe.fill("123");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.locator('[data-campo="clabe"] .campo-error')).not.toBeEmpty();
  await page.goto("/panel/#/vitrina/conteo");
  await expect(page.locator("#contenido")).toContainText("Conteo");
  await page.goto("/panel/#/vitrina");
  await page.locator(".vitrina-empezar").click();
  await expect(page.locator(".vt-salir:visible, .vitrina-pantalla:visible, [class^='vt-']:visible").first()).toBeVisible();
  await page.keyboard.press("Escape");
});
