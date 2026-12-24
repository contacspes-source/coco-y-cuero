import { expect, test } from "vitest";
import { aModoWhatsApp, enlaceDeChat } from "../panel/negocio/whatsapp";

test("cada modo abre el chat con el mismo número y texto", () => {
  const texto = "Hola Ana & Beto: https://x/#enlazar=1\n100 %";
  const t = encodeURIComponent(texto);
  expect(enlaceDeChat("preguntar", "3312345678", texto)).toBe(`https://wa.me/523312345678?text=${t}`);
  expect(enlaceDeChat("app", "3312345678", texto)).toBe(`whatsapp://send?phone=523312345678&text=${t}`);
  expect(enlaceDeChat("web", "3312345678", texto)).toBe(`https://web.whatsapp.com/send?phone=523312345678&text=${t}`);
});

test("un modo guardado que no existe vuelve a preguntar", () => {
  expect([aModoWhatsApp("app"), aModoWhatsApp("otro"), aModoWhatsApp(null)]).toEqual(["app", "preguntar", "preguntar"]);
});
