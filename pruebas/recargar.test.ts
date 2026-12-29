import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const leer = (r: string) => readFileSync(join(__dirname, "..", r), "utf8");

/** Si no va antes que los estilos y el programa, no se entera de que fallaron. */
test.each(["panel/index.html", "sitio/index.html", "sitio/terminos.html"])("%s carga recargar.js en <head>, antes que lo compilado", (pagina) => {
  const html = leer(pagina);
  const aqui = html.indexOf('<script src="/recargar.js"></script>');
  expect(aqui).toBeGreaterThan(0);
  expect(aqui).toBeLessThan(html.indexOf("</head>"));
  const programa = html.indexOf('type="module"'); // los términos no tienen
  if (programa >= 0) expect(aqui).toBeLessThan(programa);
});

test("reconoce lo compilado y deja fuera fotos y terceros", () => {
  const patron = new RegExp(leer("publico/recargar.js").match(/\/(\\\/assets.*?\$)\/\.test/)![1]!);
  for (const si of ["/panel/assets/index-HomoK8PH.css", "/assets/tienda-de1hzig4.js", "/assets/estilos-BXMvQJ6o.css", "/panel/assets/index-ab_-9Z12.js"]) expect(patron.test(si)).toBe(true);
  for (const no of ["/assets/img/favicon.png", "/recargar.js", "/assets/img/hd/x-12345678.jpg"]) expect(patron.test(no)).toBe(false);
});
