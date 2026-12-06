import { describe, expect, test } from "vitest";
import type { FrascoDecant, PedidoAdmin } from "../compartido/tipos";
import { articulosParaContar, filtrarArticulos, leerConteo, nuevoConteo, renglonesDeRegreso, resultadoConteo, resumenConteo, totalLlevado } from "../panel/negocio/conteo";
import { perfume } from "./fabrica";

const asad = perfume({ id: 1, marca: "Lattafa", nombre: "Asad", presentaciones: [{ id: 10, ml: 100, precioVenta: 900, costo: 500, existencia: 3 }] });
const eros = perfume({ id: 2, marca: "Versace", nombre: "Eros Parfum T", presentaciones: [{ id: 20, ml: 100, precioVenta: 1500, costo: 900, existencia: 1 }] });
const sinPiezas = perfume({ id: 3, marca: "Dior", nombre: "Sauvage", presentaciones: [{ id: 30, ml: 100, precioVenta: 3000, costo: 2000, existencia: 0 }] });
const frasco: FrascoDecant = { id: 7, presentacionId: 30, mlInicial: 100, mlRestante: 40, costo: 2000, abiertoEn: "2026-12-01", sinMedir: false, mlVendido: 60 };
const pedido = (presentacionId: number, creadoEn: string, extra: Partial<PedidoAdmin> = {}) => ({ presentacionId, creadoEn, estado: "entregado", decantMl: null, ...extra }) as PedidoAdmin;

describe("qué se cuenta", () => {
  const lista = articulosParaContar([asad, eros, sinPiezas], [frasco]);
  test("botellas con piezas y frascos abiertos (aunque el perfume tenga 0 piezas)", () => {
    expect(lista.map((a) => a.clave)).toEqual(["f7", "p10", "p20"]);
    expect(lista.find((a) => a.clave === "f7")).toMatchObject({ tipo: "frasco", mlRestante: 40, nombre: "Sauvage" });
  });
  test("buscar sin acentos y por varias palabras", () => {
    expect(filtrarArticulos(lista, "eros parf").map((a) => a.clave)).toEqual(["p20"]);
  });
});

describe("salida y regreso", () => {
  const lista = articulosParaContar([asad, eros, sinPiezas], [frasco]);
  const c = nuevoConteo(lista, { p10: 3, p20: 1, f7: 1, p30: 5 }, new Date("2026-12-06T15:00:00Z"));

  test("solo guarda lo que llevaste y que existe", () => {
    expect(c.llevaste).toEqual({ p10: 3, p20: 1, f7: 1 });
    expect(totalLlevado(c)).toBe(5);
    expect(c.nombres.p20).toBe("Versace Eros Parfum T · 100 ml");
  });

  test("resta las botellas vendidas desde la salida (no decants, no canceladas, no antes)", () => {
    const pedidos = [
      pedido(10, "2026-12-06T16:00:00Z"),
      pedido(10, "2026-12-06T14:00:00Z"), // antes de salir
      pedido(10, "2026-12-06T17:00:00Z", { estado: "cancelado" }),
      pedido(30, "2026-12-06T17:00:00Z", { decantMl: 5 }),
    ];
    const r = renglonesDeRegreso(c, pedidos);
    expect(r.find((x) => x.clave === "p10")).toMatchObject({ llevaste: 3, vendiste: 1, esperadas: 2, contaste: null });
    expect(r.find((x) => x.clave === "f7")).toMatchObject({ esperadas: 1 });
  });

  test("faltan, sobran y todo bien", () => {
    const contado = { ...c, contaste: { p10: 1, p20: 1, f7: 1 } };
    const r = renglonesDeRegreso(contado, [pedido(10, "2026-12-06T16:00:00Z")]);
    const res = resultadoConteo(r);
    expect(res.faltan.map((x) => x.clave)).toEqual(["p10"]);
    expect(res.bien).toBe(2);
    expect(resumenConteo(contado, r, (x) => x.slice(11, 16))).toContain("❌ Falta 1: Lattafa Asad · 100 ml");
  });

  test("lo guardado se lee con cuidado", () => {
    expect(leerConteo(null)).toBeNull();
    expect(leerConteo({ salidaEn: "x" })).toBeNull();
    expect(leerConteo(JSON.parse(JSON.stringify({ ...c, llevaste: { ...c.llevaste, malo: -1 } })))!.llevaste).toEqual(c.llevaste);
  });
});
