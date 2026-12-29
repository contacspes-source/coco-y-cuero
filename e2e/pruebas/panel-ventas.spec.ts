import type { Page } from "@playwright/test";
import { aceptar, avisoDe, clienteDirecto, elegirEn, entrarAlPanel, expect, filas, numero, perderRespuesta, perfumeNuevo, piezasDe, sql, telefonoNuevo, test, unico } from "./apoyo";

const BUSCA_CLIENTE = /cliente|Nombre o tel/i;
const BUSCA_PERFUME = /perfume|khamrah/i;
const pedidosDe = (presentacion: number) => numero(`select count(*) from pedido where presentacion_id=${presentacion}`);
const pago = (p: Page, valor: string) => p.locator(`input[name="pago-inicial"][value="${valor}"]`).check({ force: true });

async function prepararVenta(page: Page, perfume: string, cliente: string, ruta = "#/venta") {
  await page.goto(`/panel/${ruta}`);
  await elegirEn(page, BUSCA_PERFUME, perfume);
  const caja = page.locator('[data-campo="cliente"]');
  await caja.locator("input").fill(cliente);
  await caja.locator('li[role="option"]:not(.ac-extra)', { hasText: cliente }).first().click();
}

test("venta: vacía avisa; pagada descuenta inventario, cobra y sale en la ficha del cliente", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 3, precio: 1000, costo: 600 });
  const c = clienteDirecto();
  await entrarAlPanel(page, "#/venta");
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect(page.locator(".con-error").first()).toBeVisible();
  await prepararVenta(page, p.nombre, c.nombre);
  await expect(page.locator(".venta-ganancia").first()).toContainText("400");
  await page.getByRole("button", { name: "Registrar venta" }).dblclick();
  await expect(avisoDe(page, "registrada")).toBeVisible();
  expect(filas(`select estado, precio_pactado, anticipo from pedido where presentacion_id=${p.presentacion}`)).toEqual([["entregado", "1000.00", "1000.00"]]);
  expect(piezasDe(p.presentacion)).toBe(2);
  expect(sql(`select costo from pedido_costo where pedido_id=(select id from pedido where presentacion_id=${p.presentacion})`)).toBe("600.00");
  await page.goto(`/panel/#/clientes/${c.id}`);
  await expect(page.locator("#contenido")).toContainText(p.nombre);
});

test("venta con cliente nuevo, sin datos, y teléfono repetido", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 9 });
  await entrarAlPanel(page, "#/venta");
  await elegirEn(page, BUSCA_PERFUME, p.nombre);
  await page.getByRole("button", { name: "Sin datos (mostrador)" }).click();
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect(avisoDe(page, "registrada")).toBeVisible();

  const nombre = `Nueva ${unico()}`;
  const tel = telefonoNuevo();
  await page.goto("/panel/#/venta");
  await elegirEn(page, BUSCA_PERFUME, p.nombre);
  await page.locator('[data-campo="cliente"] input').fill(nombre);
  await page.locator("li.ac-extra").click();
  await page.locator('input[type="tel"]:visible').fill("123");
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect(page.locator(".con-error").first()).toBeVisible();
  await page.locator('input[type="tel"]:visible').fill(tel);
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect(avisoDe(page, "registrada").last()).toBeVisible();
  await expect.poll(() => numero(`select count(*) from cliente where nombre='${nombre}'`)).toBe(1);
  await expect.poll(() => pedidosDe(p.presentacion)).toBe(2);
});

test("varios artículos en una venta: uno por perfume y todos pagados", async ({ page }) => {
  const a = perfumeNuevo({ piezas: 5, precio: 700 });
  const b = perfumeNuevo({ piezas: 5, precio: 800 });
  const c = clienteDirecto();
  await entrarAlPanel(page);
  await prepararVenta(page, a.nombre, c.nombre);
  await page.getByRole("button", { name: /Agregar otro artículo/ }).click();
  await elegirEn(page, BUSCA_PERFUME, b.nombre);
  await expect(page.locator(".resumen-cobro")).toContainText("1,500");
  await page.getByRole("button", { name: "Registrar venta (2)" }).click();
  await expect(avisoDe(page, "2 artículos registrados")).toBeVisible();
  expect(numero(`select sum(anticipo) from pedido where cliente_id=${c.id}`)).toBe(1500);
  expect(piezasDe(a.presentacion) + piezasDe(b.presentacion)).toBe(8);
});

test("fiado: aparece en Me deben, abono de más no pasa y al pagar todo desaparece", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 5, precio: 1000 });
  const c = clienteDirecto();
  await entrarAlPanel(page);
  await prepararVenta(page, p.nombre, c.nombre);
  await pago(page, "fiado");
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect(avisoDe(page, "fiado")).toBeVisible();
  await page.goto("/panel/#/deudores");
  await page.getByPlaceholder(/Buscar por nombre/).fill(c.nombre);
  const tarjeta = page.locator("#contenido li, #contenido article, #contenido section").filter({ hasText: c.nombre }).last();
  await tarjeta.getByRole("button", { name: "Registrar abono" }).click();
  const monto = page.locator('[data-campo="monto"] input');
  const enviar = page.locator('form button[type="submit"]', { hasText: "Registrar abono" });
  await monto.fill("5000");
  await enviar.click();
  await expect(page.locator(".avisos, [data-campo='monto'] .campo-error").filter({ hasText: /\S/ }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(sql(`select anticipo from pedido where presentacion_id=${p.presentacion}`)).toBe("0.00");
  await monto.fill("300");
  await enviar.dblclick();
  await expect.poll(() => sql(`select anticipo from pedido where presentacion_id=${p.presentacion}`)).toBe("300.00");
  await page.reload();
  await page.getByPlaceholder(/Buscar por nombre/).fill(c.nombre);
  await expect(page.locator("#contenido")).toContainText("$700");
  await page.locator("#contenido").getByRole("button", { name: "Registrar abono" }).first().click();
  await monto.fill("700");
  await enviar.click();
  await expect.poll(() => sql(`select anticipo from pedido where presentacion_id=${p.presentacion}`)).toBe("1000.00");
  await expect(page.locator("#contenido .deudor, #contenido li").filter({ hasText: c.nombre })).toHaveCount(0);
});

test("fiado: si el abono es mayor a la deuda, el aviso y lo escrito se quedan para corregir", async ({ page }) => {
  const p = perfumeNuevo();
  const c = clienteDirecto();
  sql(`insert into pedido (cliente_id, presentacion_id, precio_pactado, estado) values (${c.id}, ${p.presentacion}, 1000, 'entregado')`);
  await entrarAlPanel(page, "#/deudores");
  await page.getByPlaceholder(/Buscar por nombre/).fill(c.nombre);
  await page.getByRole("button", { name: "Registrar abono" }).first().click();
  await page.locator('[data-campo="monto"] input').fill("5000");
  await page.locator('form button[type="submit"]', { hasText: "Registrar abono" }).click();
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-campo="monto"] input')).toHaveValue("5000");
  await expect(page.locator('[data-campo="monto"] .campo-error')).not.toBeEmpty();
});

test("pedido: apartar, comprar, entregar; pago de más y retroceso no se permiten", async ({ page }) => {
  const p = perfumeNuevo({ precio: 1000, piezas: 2 });
  const c = clienteDirecto();
  await entrarAlPanel(page);
  await prepararVenta(page, p.nombre, c.nombre, "#/pedidos/nuevo");
  await page.getByRole("button", { name: "Registrar pedido" }).click();
  await expect(avisoDe(page, "registrado")).toBeVisible();
  const id = numero(`select id from pedido where presentacion_id=${p.presentacion}`);
  const precio = numero(`select precio_pactado from pedido where id=${id}`);
  expect(sql(`select estado from pedido where id=${id}`)).toBe("consultado");
  await page.goto(`/panel/#/pedidos/${id}`);
  const monto = page.locator('[data-campo="monto"] input');
  await monto.fill(String(precio + 1));
  await page.getByRole("button", { name: "Registrar pago" }).click();
  await expect(page.locator('[data-campo="monto"] .campo-error')).not.toBeEmpty();
  await page.locator('[data-campo="forma"] select').selectOption("efectivo");
  await monto.fill("400");
  await page.getByRole("button", { name: "Registrar pago" }).click();
  await expect.poll(() => numero(`select anticipo from pedido where id=${id}`)).toBe(400);
  for (const destino of ["apartado", "comprado", "entregado"]) {
    if (sql(`select estado from pedido where id=${id}`) === destino) continue;
    if (destino === "entregado") {
      await page.getByRole("button", { name: /Pagó todo/ }).click();
      await expect.poll(() => numero(`select precio_pactado-anticipo from pedido where id=${id}`)).toBe(0);
      await expect(page.locator(".pagos-totales")).toContainText("Nada ✓");
    }
    await page.locator("#contenido .boton-primario", { hasText: { apartado: /apartado|Apartar/i, comprado: /compr/i, entregado: /entreg/i }[destino]! }).first().click();
    const d = page.locator("dialog.dialogo[open]");
    if (await d.isVisible().catch(() => false)) await aceptar(page, /Sí/);
    await expect.poll(() => sql(`select estado from pedido where id=${id}`)).toBe(destino);
  }
  expect(piezasDe(p.presentacion)).toBe(1);
  expect(filas(`select estado from pedido_evento where pedido_id=${id}`).length).toBeGreaterThanOrEqual(3);
});

test("pedido: cancelar pide confirmación y ya no cuenta", async ({ page }) => {
  const p = perfumeNuevo();
  const c = clienteDirecto();
  const id = numero(`insert into pedido (cliente_id, presentacion_id, precio_pactado) values (${c.id}, ${p.presentacion}, 1000) returning id`);
  await entrarAlPanel(page, `#/pedidos/${id}`);
  await page.getByRole("button", { name: /Cancelar pedido|Cancelar el pedido/ }).click();
  await page.locator("dialog.dialogo[open]").getByRole("button", { name: "Cancelar", exact: true }).click();
  expect(sql(`select estado from pedido where id=${id}`)).toBe("consultado");
  await page.getByRole("button", { name: /Cancelar pedido|Cancelar el pedido/ }).click();
  await page.locator("dialog.dialogo[open] .boton-peligro").click();
  await expect.poll(() => sql(`select estado from pedido where id=${id}`)).toBe("cancelado");
});

test("devolución: pide motivo, regresa la botella y sale de lo cobrado", async ({ page }) => {
  const p = perfumeNuevo({ piezas: 2, precio: 1000 });
  const c = clienteDirecto();
  await entrarAlPanel(page);
  await prepararVenta(page, p.nombre, c.nombre);
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect(avisoDe(page, "registrada")).toBeVisible();
  await expect.poll(() => piezasDe(p.presentacion)).toBe(1);
  const id = numero(`select id from pedido where presentacion_id=${p.presentacion}`);
  await page.goto(`/panel/#/pedidos/${id}`);
  await page.getByRole("button", { name: "Devolver", exact: true }).click();
  await page.getByRole("button", { name: "Registrar devolución" }).click();
  await expect(page.locator('[data-campo="motivo"] .campo-error')).not.toBeEmpty();
  await page.locator('[data-campo="motivo"] input').fill("No le gustó");
  await page.locator(".devolucion-reingreso input").check();
  await page.getByRole("button", { name: "Registrar devolución" }).click();
  await expect(avisoDe(page, /devuelto/)).toContainText("1,000");
  expect(piezasDe(p.presentacion)).toBe(2);
  expect(sql(`select p.estado||' '||d.reembolso from pedido p join pedido_devolucion d on d.pedido_id=p.id where p.id=${id}`)).toBe("cancelado 1000.00");
});

test.describe("sin señal", () => {
  test.use({ permitir: [/ERR_|Failed to fetch|status of 4/] });
  test("venta: se pierde la respuesta, se repite y queda una sola", async ({ page }) => {
    const p = perfumeNuevo({ piezas: 5 });
    const c = clienteDirecto();
    await entrarAlPanel(page);
    await prepararVenta(page, p.nombre, c.nombre);
    await perderRespuesta(page, /rpc\/registrar_una_vez/);
    await page.getByRole("button", { name: "Registrar venta" }).click();
    await expect(page.locator(".avisos")).toContainText(/conexión|internet/i);
    await page.getByRole("button", { name: "Registrar venta" }).click();
    await expect(avisoDe(page, "registrada")).toBeVisible();
    expect(pedidosDe(p.presentacion)).toBe(1);
    expect(piezasDe(p.presentacion)).toBe(4);
  });
  test("cliente nuevo: se pierde la respuesta, se repite y queda uno solo", async ({ page }) => {
    const nombre = `Repetido ${unico()}`;
    await entrarAlPanel(page, "#/clientes/nuevo");
    await page.locator('[data-campo="nombre"] input').fill(nombre);
    await page.locator('[data-campo="telefono"] input').fill(telefonoNuevo());
    await perderRespuesta(page, /rest\/v1\/cliente(\?|$)/);
    await page.getByRole("button", { name: "Dar de alta" }).click();
    await expect(page.locator(".avisos")).toContainText(/conexión|internet/i);
    await page.getByRole("button", { name: "Dar de alta" }).click();
    await page.waitForTimeout(1500);
    expect(numero(`select count(*) from cliente where nombre='${nombre}'`)).toBe(1);
  });
  test("gasto: se pierde la respuesta, se repite y queda uno solo", async ({ page }) => {
    const concepto = `Gasto ${unico()}`;
    await entrarAlPanel(page, "#/compras/gastos");
    await page.locator("input.gasto-monto").fill("250");
    await page.getByPlaceholder("En qué fue").fill(concepto);
    await page.locator(".chips-categoria button").first().click();
    await perderRespuesta(page, /rest\/v1\/gasto/);
    await page.getByRole("button", { name: "Guardar gasto" }).click();
    await expect(page.locator(".avisos")).toContainText(/conexión|internet/i);
    await page.getByRole("button", { name: "Guardar gasto" }).click();
    await page.waitForTimeout(1500);
    expect(numero(`select count(*) from gasto where concepto='${concepto}'`)).toBe(1);
  });
});

test("gastos: errores, alta y borrar", async ({ page }) => {
  const concepto = `Bolsas ñ ${unico()}`;
  await entrarAlPanel(page, "#/compras/gastos");
  const guardar = page.getByRole("button", { name: "Guardar gasto" });
  await guardar.click();
  await expect(page.locator(".campo-error:not(:empty)").first()).toBeVisible();
  await page.locator("input.gasto-monto").fill("-3");
  await page.getByPlaceholder("En qué fue").fill(concepto);
  await guardar.click();
  await expect(page.locator(".campo-error:not(:empty)").first()).toBeVisible();
  await page.locator(".chips-categoria button").first().click();
  await page.locator("input.gasto-monto").fill("180.50");
  await guardar.dblclick();
  await expect.poll(() => filas(`select monto from gasto where concepto='${concepto}'`)).toEqual([["180.50"]]);
  await page.getByRole("button", { name: `Borrar ${concepto}` }).click();
  const d = page.locator("dialog.dialogo[open] .boton-peligro");
  await d.click();
  await expect.poll(() => numero(`select count(*) from gasto where concepto='${concepto}'`)).toBe(0);
});

test("clientes: errores, alta, edición, baja y regreso", async ({ page }) => {
  const c = (n: string) => page.locator(`[data-campo="${n}"]`);
  const nombre = `Zoë D'Ángelo ${unico()}`;
  await entrarAlPanel(page, "#/clientes/nuevo");
  await page.getByRole("button", { name: "Dar de alta" }).click();
  await expect(c("nombre").locator(".campo-error")).not.toBeEmpty();
  await c("nombre").locator("input").fill(nombre);
  await c("telefono").locator("input").fill("12345");
  await page.getByRole("button", { name: "Dar de alta" }).click();
  await expect(c("telefono").locator(".campo-error")).not.toBeEmpty();
  await c("telefono").locator("input").fill(telefonoNuevo());
  await page.getByRole("button", { name: "Dar de alta" }).dblclick();
  await expect(avisoDe(page, "dado de alta")).toBeVisible();
  const id = numero(`select id from cliente where nombre=$$${nombre}$$`);
  await page.goto(`/panel/#/clientes/${id}`);
  await c("direccion").locator("input, textarea").first().fill("Calle Ñ #5, int. 2");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(avisoDe(page, "Datos guardados")).toBeVisible();
  expect(sql(`select direccion from cliente where id=${id}`)).toBe("Calle Ñ #5, int. 2");
  await page.getByRole("button", { name: /Dar de baja/ }).click();
  await aceptar(page, "Dar de baja");
  await expect.poll(() => sql(`select activo from cliente where id=${id}`)).toBe("f");
  await page.goto(`/panel/#/clientes/${id}`);
  await page.getByRole("button", { name: "Reactivar" }).click();
  await expect.poll(() => sql(`select activo from cliente where id=${id}`)).toBe("t");
});

test("cliente con un WhatsApp que ya existe: avisa antes de crear otro", async ({ page }) => {
  const ya = clienteDirecto();
  await entrarAlPanel(page, "#/clientes/nuevo");
  await page.locator('[data-campo="nombre"] input').fill(`Repite ${ya.id}`);
  await page.locator('[data-campo="telefono"] input').fill(ya.telefono);
  await page.getByRole("button", { name: "Dar de alta" }).click();
  await expect(page.locator("dialog.dialogo[open], [data-campo='telefono'] .campo-error").filter({ hasText: ya.nombre }).first()).toBeVisible();
  expect(numero(`select count(*) from cliente where telefono='${ya.telefono}'`)).toBe(1);
});

test("unir dos clientes junta sus compras y deja uno", async ({ page }) => {
  const p = perfumeNuevo();
  const queda = clienteDirecto();
  const sobra = clienteDirecto();
  for (const c of [queda, sobra]) sql(`insert into pedido (cliente_id, presentacion_id, precio_pactado) values (${c.id}, ${p.presentacion}, 1000)`);
  await entrarAlPanel(page, `#/clientes/${queda.id}/unir?con=${sobra.id}`);
  await page.locator("#contenido .boton-peligro").click();
  await aceptar(page, "Sí, unir");
  await expect(avisoDe(page, "ya tiene todo junto")).toBeVisible();
  expect(numero(`select count(distinct cliente_id) from pedido where presentacion_id=${p.presentacion}`)).toBe(1);
  expect(pedidosDe(p.presentacion)).toBe(2);
});

test("pedidos: filtros y contadores cuadran con la base", async ({ page }) => {
  await entrarAlPanel(page, "#/pedidos");
  await expect(async () => {
    await page.reload();
    await expect(page.locator(".indicador-dato", { hasText: "Por confirmar" })).toBeVisible();
    const v = async (t: string) => page.locator(".indicador-dato", { hasText: t }).locator(".indicador-valor").innerText();
    expect(Number(await v("Por confirmar"))).toBe(numero("select count(*) from pedido where estado='consultado'"));
    expect(Number(await v("Por entregar"))).toBe(numero("select count(*) from pedido where estado='comprado'"));
    expect(Number((await v("Te deben")).replace(/[$,]/g, ""))).toBeCloseTo(numero("select coalesce(sum(precio_pactado-anticipo),0) from pedido where estado='entregado'"), 0);
  }).toPass({ timeout: 20_000 });
});
