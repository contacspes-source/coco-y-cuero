import { describe, expect, test } from "vitest";
import {
  bancoDeClabe,
  clabeValida,
  digitoVerificador,
  enlaceWhatsAppTransferencia,
  formatearClabe,
  leerDatosTransferencia,
  limpiarClabe,
  mensajeTransferencia,
  validarDatosTransferencia,
} from "../panel/negocio/transferencia";

// CLABE de ejemplo (inventada, con dígito verificador correcto)
const CLABE = "014180001234567897";
const datos = { banco: "Santander", titular: "Coco y Cuero", clabe: CLABE };

describe("CLABE", () => {
  test("dígito verificador (ejemplo publicado por Banxico)", () => {
    expect(digitoVerificador("03218000011835971")).toBe(9);
    expect(clabeValida("032180000118359719")).toBe(true);
  });
  test("acepta espacios y guiones, rechaza un número cambiado o incompleto", () => {
    expect(clabeValida("0141 8000 1234 5678 97")).toBe(true);
    expect(clabeValida("014-180-00123456789-7")).toBe(true);
    expect(clabeValida("014180001234567898")).toBe(false);
    expect(clabeValida("01418000123456789")).toBe(false);
  });
  test("banco por los primeros 3 dígitos", () => {
    expect(bancoDeClabe(CLABE)).toBe("Santander");
    expect(bancoDeClabe("012 180")).toBe("BBVA");
    expect(bancoDeClabe("999180001234567897")).toBeNull();
  });
  test("se muestra en grupos de 4", () => {
    expect(formatearClabe(CLABE)).toBe("0141 8000 1234 5678 97");
    expect(limpiarClabe("0141 8000 1234 5678 97")).toBe(CLABE);
  });
});

describe("datos de la cuenta", () => {
  test("pide CLABE correcta, titular y banco", () => {
    expect(validarDatosTransferencia(datos)).toEqual([]);
    const p = validarDatosTransferencia({ banco: "", titular: " ", clabe: "0141" });
    expect(p.map((x) => x.campo).sort()).toEqual(["banco", "clabe", "titular"]);
    expect(p.find((x) => x.campo === "clabe")!.mensaje).toContain("18 dígitos");
    expect(validarDatosTransferencia({ ...datos, clabe: "014180001234567898" })[0]!.mensaje).toContain("no cuadra");
  });
  test("lo guardado en el aparato se lee solo si está completo", () => {
    expect(leerDatosTransferencia({ ...datos, clabe: "0141 8000 1234 5678 97" })).toEqual(datos);
    expect(leerDatosTransferencia({ ...datos, titular: "" })).toBeNull();
    expect(leerDatosTransferencia(null)).toBeNull();
    expect(leerDatosTransferencia("x")).toBeNull();
  });
});

describe("mensaje de WhatsApp", () => {
  test("la CLABE va sola y sin espacios; monto y concepto si hay", () => {
    const m = mensajeTransferencia(datos, 250, "Coco y Cuero");
    expect(m.split("\n")).toContain(CLABE);
    expect(m).toContain("Titular: Coco y Cuero");
    expect(m).toMatch(/Monto: \$250/);
    expect(m).toContain("Concepto: Coco y Cuero");
    const sin = mensajeTransferencia(datos, null, " ");
    expect(sin).not.toContain("Monto");
    expect(sin).not.toContain("Concepto");
  });
  test("con teléfono abre el chat del cliente; sin él, WhatsApp pregunta", () => {
    expect(enlaceWhatsAppTransferencia("hola", "33 1234 5678")).toBe("https://wa.me/523312345678?text=hola");
    expect(enlaceWhatsAppTransferencia("hola", "+52 33 1234 5678")).toBe("https://wa.me/523312345678?text=hola");
    expect(enlaceWhatsAppTransferencia("a b")).toBe("https://wa.me/?text=a%20b");
  });
});
