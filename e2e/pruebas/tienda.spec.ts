import { expect, filas, numero, sql, test } from "./apoyo";

const listo = async (p: import("@playwright/test").Page, ruta = "/") => {
  await p.goto(ruta);
  await expect(p.locator(".ficha-enlace").first()).toBeVisible();
};
const cuantos = async (p: import("@playwright/test").Page) => Number((await p.locator("#resumen").textContent())!.match(/\d+/)![0]);

test.describe("Navegación", () => {
  test("ningún enlace está roto ni se queda en #", async ({ page, request }) => {
    await listo(page);
    const enlaces = await page.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    expect(enlaces.filter((x) => x === "#" || x === "")).toEqual([]);
    for (const x of new Set(enlaces.filter((e) => e.startsWith("#")))) expect(await page.locator(x).count(), x).toBe(1);
    for (const x of new Set(enlaces.filter((e) => e.startsWith("/")))) {
      const r = await request.get(x);
      expect(r.status(), x).toBe(200);
    }
    for (const x of enlaces.filter((e) => /wa\.me/.test(e))) expect(x).toMatch(/^https:\/\/wa\.me\/52\d{10}(\?text=.+)?$/);
  });
  test("los términos cargan y regresan a la tienda", async ({ page }) => {
    await page.goto("/terminos.html");
    await expect(page.locator("h1")).toBeVisible();
    const anclas = await page.locator('a[href^="#"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    for (const a of anclas) expect(await page.locator(a).count(), a).toBe(1);
    for (const id of ["#sellos", "#garantia"]) expect(await page.locator(id).count(), id).toBe(1);
    await page.locator('a[href="/"], a[href^="/#"]').first().click();
    await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  });
  test("menú del teléfono: abre, navega y cierra", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await listo(page);
    await page.locator("#menu-abrir").click();
    await expect(page.locator("#menu")).toBeVisible();
    await page.locator("#menu-cerrar").click();
    await expect(page.locator("#menu")).toBeHidden();
    await page.locator("#menu-abrir").click();
    await page.locator("#menu").getByRole("link", { name: "Cómo pedir" }).click();
    await expect(page.locator("#menu")).toBeHidden();
    await expect(page.locator("#pedido-titulo")).toBeInViewport();
    await page.locator("#menu-abrir").click({ force: true }).catch(() => {});
  });
});

test.describe("Catálogo", () => {
  test("todos los publicados, con precio, marca y foto iguales a la base", async ({ page }) => {
    await listo(page);
    while (await page.locator("#ver-mas-boton").isVisible()) await page.locator("#ver-mas-boton").click();
    const base = filas(`select p.id, m.nombre, p.nombre, (select min(precio_venta)::int from presentacion x where x.perfume_id=p.id)
      from perfume p join marca m on m.id=p.marca_id where p.publicado and exists(select 1 from presentacion x where x.perfume_id=p.id)`);
    const vistos = await page.locator("article.ficha").evaluateAll((fs) =>
      fs.map((f) => [f.querySelector(".ficha-marca")!.textContent, f.querySelector(".ficha-nombre")!.textContent, f.querySelector(".precio")!.textContent!.replace(/\D/g, "")].join("|")));
    const esperado = base.map(([, m, n, p]) => [m, n, p].join("|"));
    expect(vistos.sort()).toEqual(esperado.sort());
    const fotos = await page.locator(".ficha-foto img").evaluateAll((is) => (is as HTMLImageElement[]).map((i) => i.src));
    const malas = await page.evaluate(async (urls) => (await Promise.all(urls.map(async (u) => ((await fetch(u)).ok ? null : u)))).filter(Boolean), fotos);
    expect(malas).toEqual([]);
  });
  test("buscar, ordenar y limpiar", async ({ page }) => {
    await listo(page);
    const total = await cuantos(page);
    await page.locator("#buscador").fill("LATTÁFA");
    await expect.poll(() => cuantos(page)).toBeLessThan(total);
    expect(await cuantos(page)).toBe(numero("select count(*) from perfume p join marca m on m.id=p.marca_id where publicado and m.nombre ilike 'lattafa%'"));
    await page.reload();
    await expect(page.locator("#buscador")).toHaveValue("LATTÁFA");
    await page.locator("#limpiar").click();
    await expect.poll(() => cuantos(page)).toBe(total);
    for (const [orden, signo] of [["precio-menor", 1], ["precio-mayor", -1]] as const) {
      await page.locator("#orden").selectOption(orden);
      const precios = await page.locator(".ficha .precio").evaluateAll((ps) => ps.map((p) => Number(p.textContent!.replace(/\D/g, ""))));
      expect(precios).toEqual([...precios].sort((a, b) => signo * (a - b)));
    }
  });
  test("sin resultados: dice qué pasó, se puede salir", async ({ page }) => {
    await listo(page);
    await page.locator("#buscador").fill(`zzz <img src=x onerror=alert(1)> "'`);
    await expect(page.locator("#vacio")).toBeVisible();
    await expect(page.locator("#vacio-titulo")).toContainText("<img src=x");
    await page.locator("#vacio-limpiar").click();
    await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  });
  test("cada filtro cuenta lo mismo que enseña", async ({ page }) => {
    await listo(page);
    const n = await page.locator("#filtros-grupos button, #filtros-grupos input").count();
    expect(n).toBeGreaterThan(5);
    const fallas: string[] = [];
    for (const cat of ["arabes", "nicho", "disenador"]) for (const g of ["caballero", "dama", "unisex"]) {
      await page.goto(`/?categoria=${cat}&genero=${g}`);
      await expect(page.locator("#rejilla")).toHaveAttribute("aria-busy", "false");
      const real = numero(`select count(*) from perfume p join categoria c on c.id=p.categoria_id join genero g on g.id=p.genero_id where publicado and c.clave='${cat}' and g.clave='${g}'`);
      const visto = (await page.locator("#vacio").isVisible()) ? 0 : await cuantos(page);
      if (real !== visto) fallas.push(`${cat}/${g}: base ${real}, página ${visto}`);
    }
    expect(fallas).toEqual([]);
  });
  test("agotado y con piezas: el letrero sigue a la existencia", async ({ page }) => {
    const [id, pres, nombre] = filas("select p.id, x.id, p.nombre from perfume p join presentacion x on x.perfume_id=p.id where publicado order by p.id desc limit 1")[0]!;
    for (const [piezas, texto] of [[2, "Últimas 2 piezas"], [9, "Disponible ya"], [0, null]] as const) {
      sql(`insert into existencia(presentacion_id,piezas) values(${pres},${piezas}) on conflict(presentacion_id) do update set piezas=${piezas}`);
      await listo(page, `/?q=${encodeURIComponent(nombre!)}`);
      const f = page.locator("article.ficha").filter({ has: page.getByRole("link", { name: nombre!, exact: true }) }).first();
      if (texto) await expect(f).toContainText(texto);
      else await expect(f.locator(".sello-mano")).toHaveCount(0);
    }
    sql(`delete from existencia where presentacion_id=${pres}`);
    expect(Number(id)).toBeGreaterThan(0);
  });
});

test.describe("Ficha", () => {
  test("la ficha coincide con la tarjeta y la base; Atrás regresa", async ({ page }) => {
    await listo(page);
    for (const i of [0, 7, 15]) {
      const f = page.locator("article.ficha").nth(i);
      const [marca, nombre, precio] = [await f.locator(".ficha-marca").textContent(), await f.locator(".ficha-nombre").textContent(), (await f.locator(".precio").textContent())!.replace(/\D/g, "")];
      await f.locator(".ficha-enlace").click();
      const d = page.locator(".detalle");
      await expect(d.locator(".det-nombre")).toHaveText(nombre!);
      await expect(d.locator(".det-encabezado .ficha-marca")).toHaveText(marca!);
      const precios = (await d.locator(".det-tamano span").allTextContents()).concat(await d.locator(".det-precio").allTextContents()).map((x) => x.replace(/\D/g, ""));
      expect(precios).toContain(precio);
      expect(await d.locator(".det-foto img").evaluate((im: HTMLImageElement) => im.decode().then(() => im.naturalWidth))).toBeGreaterThan(50);
      expect(page.url()).toContain("/p/");
      const url = page.url();
      await page.reload();
      await expect(page.locator(".det-nombre")).toHaveText(nombre!);
      expect(page.url()).toBe(url);
      await page.goBack();
      await expect(page.locator("dialog.hoja")).toBeHidden();
      await expect(page).toHaveURL(/\/$/);
    }
  });
  test("parecidos: abrir otro y regresar", async ({ page }) => {
    await listo(page);
    await page.locator(".ficha-enlace").first().click();
    const uno = await page.locator(".det-nombre").textContent();
    await page.locator(".det-similar").first().click();
    await expect(page.locator(".det-nombre")).not.toHaveText(uno!);
    await page.goBack();
    await expect(page.locator(".det-nombre")).toHaveText(uno!);
  });
  test("enlace de un perfume que no existe abre la tienda", async ({ page }) => {
    await listo(page, "/p/no-existe-nada");
    await expect(page.locator("dialog.hoja[open]")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  });
  test("vista previa para WhatsApp: título y foto del perfume", async ({ page, request }) => {
    await listo(page);
    const href = await page.locator(".ficha-enlace").first().getAttribute("href");
    const nombre = await page.locator(".ficha-nombre").first().textContent();
    const html = await (await request.get(href!)).text();
    expect(html).toContain(`<meta property="og:title" content="${nombre}`);
    const foto = /og:image" content="([^"]+)/.exec(html)![1]!;
    expect((await request.get(foto)).status()).toBe(200);
  });
});

test.describe("Sin conexión", () => {
  test.use({ permitir: [/ERR_FAILED|Failed to load|HTTP 5/] });
  test("si el catálogo no carga lo dice y Reintentar funciona", async ({ page }) => {
    let falla = true;
    await page.route(/api\/catalogo|rest\/v1\/catalogo_publico|catalogo-respaldo/, (r) => (falla ? r.abort() : r.continue()));
    await page.goto("/");
    await expect(page.locator("#vacio-titulo")).toHaveText("No pudimos cargar el catálogo", { timeout: 25_000 });
    falla = false;
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.locator(".ficha-enlace").first()).toBeVisible();
  });
});
