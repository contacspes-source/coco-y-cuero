import { execFileSync } from "node:child_process";
import { expect, test as base, type Page } from "@playwright/test";

const SUPABASE = "http://localhost:54321";
export const CLAVE = "Prueba1234";

/** Consulta la base LOCAL como dueño, para comparar lo que se ve con lo que se guardó. */
export function sql(consulta: string): string {
  return execFileSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", "54329", "-U", "postgres", "-d", "coco_e2e", "-c", consulta], { encoding: "utf8" }).trim();
}
export const filas = (c: string) => sql(c).split("\n").filter(Boolean).map((l) => l.split("|"));
export const numero = (c: string) => Number(sql(c));

let n = 0;
/** Nombres y teléfonos únicos: se puede correr mil veces sin chocar. */
export const unico = () => `${Date.now().toString(36)}${process.pid.toString(36)}${n++}`;
export const telefonoNuevo = () => `33${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

export async function correoPara(para: string, desde = 0): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const lista = (await (await fetch(`${SUPABASE}/_correos`)).json()) as { para: string; enlace: string }[];
    const mios = lista.filter((c) => c.para === para);
    if (mios.length > desde) return mios.at(-1)!.enlace;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No llegó el correo a ${para}`);
}

/** Cuenta confirmada, creada por la API de Auth igual que lo hace la página. */
export async function cuentaNueva(extra: Record<string, unknown> = {}, rol: "cliente" | "admin" = "cliente") {
  const correo = `c${unico()}@prueba.mx`;
  const telefono = telefonoNuevo();
  const nombre = `Cliente ${unico()}`;
  const r = await fetch(`${SUPABASE}/auth/v1/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: correo, password: CLAVE, data: { nombre, telefono, ciudad: "Guadalajara", canal: "Instagram", ...extra } }),
  });
  if (!r.ok) throw new Error(`signup ${r.status} ${await r.text()}`);
  sql(`update auth.users set email_confirmed_at = now() where email = '${correo}'`);
  if (rol === "admin") sql(`update cliente set rol='admin' where auth_user_id=(select id from auth.users where email='${correo}')`);
  const id = numero(`select id from cliente where auth_user_id=(select id from auth.users where email='${correo}')`);
  return { correo, telefono, nombre, id };
}

export async function entrarEnSitio(p: Page, correo: string, clave = CLAVE) {
  await p.goto("/");
  await expect(p.locator(".ficha-enlace").first()).toBeVisible();
  await p.locator("#cuenta-boton").click();
  await p.getByLabel("Tu WhatsApp o correo").fill(correo);
  await p.getByLabel("Contraseña", { exact: true }).fill(clave);
  await p.locator("dialog.hoja").getByRole("button", { name: "Entrar", exact: true }).click();
  await verMiCuenta(p);
}
/** Espera Mi cuenta; la primera vez se salta la presentación de los sellos. */
export async function verMiCuenta(p: Page) {
  const h = p.locator("dialog.hoja");
  const saltar = h.getByRole("button", { name: "Saltar" });
  await expect(h.locator(".cta-hola").or(saltar)).toBeVisible();
  if (await saltar.isVisible()) await saltar.click();
  await expect(h.locator(".cta-hola")).toBeVisible();
}

export async function entrarAlPanel(p: Page, ruta = "#/inicio") {
  const a = await cuentaNueva({}, "admin");
  await p.goto(`/panel/`);
  await p.getByLabel("Correo").fill(a.correo);
  await p.getByLabel("Contraseña").fill(CLAVE);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.locator("#contenido")).toBeVisible();
  if (ruta !== "#/inicio") await p.goto(`/panel/${ruta}`);
  return a;
}

/** Cada prueba falla si la página lanza un error, escribe en consola o el servidor truena. */
export const test = base.extend<{ permitir: RegExp[]; vigia: void }>({
  permitir: [[], { option: true }],
  vigia: [
    async ({ page, permitir }, use) => {
      const problemas: string[] = [];
      page.on("pageerror", (e) => problemas.push(`excepción: ${e.message}`));
      page.on("console", (m) => {
        const donde = m.location().url;
        if (m.type() === "error" && !/googletagmanager|fonts\.g|cloudflareinsights|img\/siluetas/.test(m.text() + donde)) problemas.push(`consola: ${m.text()} ${donde}`);
      });
      page.on("response", (r) => r.status() >= 500 && problemas.push(`HTTP ${r.status()} ${r.url()}`));
      await page.route(/googletagmanager|fonts\.(googleapis|gstatic)/, (r) => r.fulfill({ status: 200, body: "", contentType: "text/css" }));
      await use();
      expect(problemas.filter((x) => !permitir.some((r) => r.test(x)))).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Perfume propio de la prueba (así ninguna depende de lo que hagan las demás). */
export function perfumeNuevo(o: { precio?: number; costo?: number | null; piezas?: number | null; publicado?: boolean; ml?: number } = {}) {
  const { precio = 1000, costo = 600, piezas = null, publicado = true, ml = 100 } = o;
  const nombre = `Prueba ${unico()}`;
  sql(`insert into marca (nombre) values ('E2E') on conflict do nothing`);
  const id = numero(`insert into perfume (marca_id, genero_id, categoria_id, nombre, tipo, publicado, imagen_url)
    values ((select id from marca where nombre='E2E'), (select min(id) from genero), (select min(id) from categoria), '${nombre}', (select min(tipo) from perfume), ${publicado}, (select imagen_url from perfume where imagen_url is not null order by id limit 1)) returning id`);
  const presentacion = numero(`insert into presentacion (perfume_id, ml, precio_venta) values (${id}, ${ml}, ${precio}) returning id`);
  if (costo !== null) {
    sql(`insert into proveedor (nombre) select 'E2E' where not exists (select 1 from proveedor where nombre='E2E')`);
    sql(`insert into costo_proveedor (presentacion_id, proveedor_id, costo) values (${presentacion}, (select id from proveedor order by id limit 1), ${costo})`);
  }
  if (piezas !== null) sql(`insert into existencia (presentacion_id, piezas) values (${presentacion}, ${piezas})`);
  return { id, presentacion, nombre };
}
export function clienteDirecto() {
  const nombre = `Persona ${unico()}`;
  const telefono = telefonoNuevo();
  return { id: numero(`insert into cliente (nombre, telefono) values ('${nombre}', '${telefono}') returning id`), nombre, telefono };
}
export const piezasDe = (presentacion: number) => numero(`select piezas from existencia where presentacion_id=${presentacion}`);
/** Escribe en un buscador del panel y elige el renglón que contiene ese texto. */
export async function elegirEn(p: Page, marcador: RegExp | string, texto: string) {
  await p.getByPlaceholder(marcador).first().fill(texto);
  await p.locator('li[role="option"]:not(.ac-extra)', { hasText: texto }).first().click();
}
export const avisoDe = (p: Page, texto: string | RegExp) => p.locator(".avisos, .aviso", { hasText: texto }).first();
export const aceptar = (p: Page, boton: string | RegExp) => p.locator("dialog.dialogo[open]").getByRole("button", { name: boton }).click();
/** La base guarda, pero la respuesta nunca llega (se cae la señal). Solo la primera vez. */
export async function perderRespuesta(p: Page, url: RegExp) {
  let veces = 0;
  await p.route(url, async (r) => {
    if (r.request().method() === "OPTIONS" || veces++ > 0) return r.continue();
    await r.fetch().catch(() => {});
    await r.abort("connectionreset");
  });
}
