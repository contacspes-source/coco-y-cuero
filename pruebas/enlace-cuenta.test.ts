import { describe, expect, test } from "vitest";
import { codigoDeEnlace, enlaceParaCuenta } from "../compartido/enlace-cuenta";
import { mensajeEnlaceCuenta, origenParaQr, puedeEnlazarCuenta } from "../panel/negocio/ventas";
import { NOMBRE_MOSTRADOR } from "../panel/negocio/busqueda";

describe("enlace (QR) para que el cliente cree su cuenta", () => {
  const codigo = "0123456789abcdef0123456789abcdef";

  test("el enlace lleva el código después del #", () => {
    expect(enlaceParaCuenta("https://cocoycuero.com", codigo)).toBe(`https://cocoycuero.com/#enlazar=${codigo}`);
    expect(enlaceParaCuenta("https://cocoycuero.com/", codigo.toUpperCase())).toBe(`https://cocoycuero.com/#enlazar=${codigo}`);
  });

  test("se lee el código del enlace", () => {
    expect(codigoDeEnlace(`#enlazar=${codigo}`)).toBe(codigo);
    expect(codigoDeEnlace(`#enlazar=${codigo.toUpperCase()}`)).toBe(codigo);
    expect(codigoDeEnlace(`#enlazar=${codigo}&otra=1`)).toBe(codigo);
  });

  test("lo que no es un código se ignora", () => {
    expect(codigoDeEnlace("")).toBeNull();
    expect(codigoDeEnlace("#access_token=abc")).toBeNull();
    expect(codigoDeEnlace("#enlazar=123")).toBeNull();
    expect(codigoDeEnlace(`#enlazar=${codigo}x`)).toBeNull();
    expect(codigoDeEnlace("#enlazar=<script>alert(1)</script>")).toBeNull();
  });
});

describe("panel: a quién se le ofrece el QR", () => {
  const base = { activo: true, conCuenta: false, rol: "cliente" as const, nombre: "Marta López" };

  test("cliente activo sin cuenta sí", () => expect(puedeEnlazarCuenta(base)).toBe(true));
  test("con cuenta, de baja, admin o mostrador no", () => {
    expect(puedeEnlazarCuenta({ ...base, conCuenta: true })).toBe(false);
    expect(puedeEnlazarCuenta({ ...base, activo: false })).toBe(false);
    expect(puedeEnlazarCuenta({ ...base, rol: "admin" })).toBe(false);
    expect(puedeEnlazarCuenta({ ...base, nombre: NOMBRE_MOSTRADOR })).toBe(false);
    expect(puedeEnlazarCuenta(null)).toBe(false);
  });

  test("el QR manda a la página real salvo en pruebas locales", () => {
    expect(origenParaQr("cocoycuero.com", "https://cocoycuero.com")).toBe("https://cocoycuero.com");
    expect(origenParaQr("coco-y-cuero.algo.workers.dev", "https://coco-y-cuero.algo.workers.dev")).toBe("https://cocoycuero.com");
    expect(origenParaQr("localhost", "http://localhost:5173")).toBe("http://localhost:5173");
  });

  test("el mensaje de WhatsApp saluda por su nombre y lleva el enlace", () => {
    const m = mensajeEnlaceCuenta("  Marta   López ", "https://cocoycuero.com/#enlazar=abc");
    expect(m.startsWith("Hola Marta,")).toBe(true);
    expect(m).toContain("https://cocoycuero.com/#enlazar=abc");
    expect(m).toContain("7 días");
  });
});
