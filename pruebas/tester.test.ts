import { describe, expect, test } from "vitest";
import { filtrarPerfumes, FILTROS_INICIALES, planearAjuste } from "../panel/negocio/catalogo";
import { nombreEnEtiqueta, precioDeBotella } from "../panel/negocio/etiquetas";
import { filtrarRenglones, renglonesDePrecio } from "../panel/negocio/precios-costos";
import { contarClases, esTester, marcarTester, nombreSinTester, parejas, testerDe } from "../panel/negocio/tester";
import { validarPerfume } from "../panel/negocio/validacion";
import { CATALOGOS, perfume } from "./fabrica";

const cobalt = perfume({ id: 1, marca: "Carolina Herrera", nombre: "Bad Boy Cobalt", notas: [2], presentaciones: [{ id: 10, ml: 100, precioVenta: 2800, costo: 1900 }, { id: 11, ml: 50, precioVenta: 1900, costo: 1300 }] });
const cobaltT = perfume({ id: 2, marca: "Carolina Herrera", nombre: "Bad Boy Cobalt Tester", publicado: false, presentaciones: [{ id: 20, ml: 100, precioVenta: 2000, costo: 1500 }] });
const flame = perfume({ id: 3, marca: "Versace", nombre: "Eros Flame", presentaciones: [{ id: 30, ml: 100, precioVenta: 1800, costo: 1200 }] });
const flameP = perfume({ id: 4, marca: "Versace", nombre: "Versace Eros Flame Probador", publicado: false, presentaciones: [{ id: 40, ml: 100, precioVenta: 1300, costo: 900 }] });
const todos = [cobalt, cobaltT, flame, flameP];

describe("reconocer un tester por su nombre", () => {
  test("Tester, Probador y la T final que ya usaba Jorge", () => {
    for (const n of ["Bad Boy Cobalt Tester", "Eros Flame Probador", "Versace Eros Parfum T", "Asad (tester)", "TESTER Asad"]) expect(esTester(n)).toBe(true);
    for (const n of ["Eros", "Attester", "Le Male Elixir", "Testerossa", "Black T-Rex", "Mr. Burberry"]) expect(esTester(n)).toBe(false);
  });

  test("quitar y poner la marca", () => {
    expect(nombreSinTester("Bad Boy Cobalt Tester")).toBe("Bad Boy Cobalt");
    expect(nombreSinTester("Versace Eros Parfum T")).toBe("Versace Eros Parfum");
    expect(nombreSinTester("Asad (Tester)")).toBe("Asad");
    expect(nombreSinTester("Tester")).toBe("Tester");
    expect(marcarTester("Asad", true)).toBe("Asad Tester");
    expect(marcarTester("Asad Probador", true)).toBe("Asad Probador");
    expect(marcarTester("Asad Tester", false)).toBe("Asad");
    expect(contarClases(todos.map((p) => p.nombre))).toEqual({ todos: 4, normales: 2, tester: 2 });
  });
});

describe("precios", () => {
  const rs = renglonesDePrecio(todos);

  test("se filtran por clase, y buscar «tester» encuentra también los que dicen Probador", () => {
    expect(filtrarRenglones(rs, "", "todos", new Map(), "tester").map((r) => r.presentacionId)).toEqual([20, 40]);
    expect(filtrarRenglones(rs, "", "todos", new Map(), "normales").map((r) => r.presentacionId)).toEqual([11, 10, 30]);
    expect(filtrarRenglones(rs, "eros tester", "todos", new Map()).map((r) => r.presentacionId)).toEqual([40]);
  });

  test("cada tester con su normal del mismo tamaño", () => {
    const m = parejas(rs);
    expect(m.get(20)?.presentacionId).toBe(10);
    expect(m.get(10)?.presentacionId).toBe(20);
    expect(m.get(40)?.presentacionId).toBe(30);
    expect(m.has(11)).toBe(false);
  });

  test("si hay EDT y EDP con el mismo nombre, no se adivina", () => {
    const edt = perfume({ id: 5, marca: "Dior", nombre: "Sauvage", tipo: "EDT", presentaciones: [{ id: 50, ml: 100, precioVenta: 1, costo: null }] });
    const edp = perfume({ id: 6, marca: "Dior", nombre: "Sauvage", tipo: "EDP", presentaciones: [{ id: 60, ml: 100, precioVenta: 1, costo: null }] });
    const t = (tipo: "EDP" | "Parfum") => perfume({ id: 7, marca: "Dior", nombre: "Sauvage Tester", tipo, presentaciones: [{ id: 70, ml: 100, precioVenta: 1, costo: null }] });
    expect(parejas(renglonesDePrecio([edt, edp, t("EDP")])).get(70)?.presentacionId).toBe(60);
    expect(parejas(renglonesDePrecio([edt, edp, t("Parfum")])).has(70)).toBe(false);
  });

  test("crear el tester copia todo menos precio y costo, y nace oculto", () => {
    const n = testerDe([flame], flame, { ml: 100, precio: 1300, costo: 900 });
    expect(n).toMatchObject({ marca: "Versace", nombre: "Eros Flame Tester", publicado: false, imagenUrl: flame.imagenUrl, presentaciones: [{ ml: 100, precioVenta: 1300, costo: 900 }] });
    expect(n.id).toBeUndefined();
    expect(n.presentaciones[0]!.id).toBeUndefined();
    expect(validarPerfume(n)).toEqual([]);
  });

  test("si ya hay tester en otro tamaño, se le agrega este (no se duplica el perfume)", () => {
    const n = testerDe(todos, cobalt, { ml: 50, precio: 1400, costo: null });
    expect(n.id).toBe(2);
    expect(n.presentaciones.map((x) => x.ml)).toEqual([100, 50]);
  });

  test("ajuste masivo solo a los tester", () => {
    const r = planearAjuste(todos, CATALOGOS, { categoriaId: null, generoId: null, soloPublicados: false, clase: "tester" }, { modo: "porcentaje", porcentaje: 10 });
    expect(r.map((x) => x.presentacionId)).toEqual([20, 40]);
  });
});

test("catálogo: filtro de tester", () => {
  expect(filtrarPerfumes(todos, { ...FILTROS_INICIALES, clase: "tester" }).map((p) => p.id)).toEqual([2, 4]);
});

describe("etiquetas", () => {
  test("el nombre va sin «Tester» (no se corta), salvo que tú le pongas uno propio", () => {
    expect(nombreEnEtiqueta(2, "Bad Boy Cobalt Tester", {})).toBe("Bad Boy Cobalt");
    expect(nombreEnEtiqueta(2, "Bad Boy Cobalt Tester", { "2": "Cobalt T" })).toBe("Cobalt T");
  });
  test("la de la botella sí dice TESTER junto al precio", () => {
    expect(precioDeBotella(100, 2000, "EDP", true)).toEqual([{ titulo: "TESTER · 100 ml · EDP", precio: 2000 }]);
  });
});
