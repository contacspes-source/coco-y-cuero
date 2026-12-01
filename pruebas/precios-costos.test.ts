import { describe, expect, test } from "vitest";
import type { PerfumeEditable } from "../compartido/tipos";
import {
  editar,
  existenciasEditadas,
  filtrarRenglones,
  leerNumero,
  perfumesEditados,
  precioConMargen,
  preciosNuevos,
  renglonesDePrecio,
  textoExistencia,
  validarPrecioCosto,
  valoresDe,
  type Ediciones,
} from "../panel/negocio/precios-costos";
import { ServicioCatalogo } from "../panel/negocio/servicios";
import type { RepositorioCatalogo, RepositorioFotos } from "../panel/datos/contratos";
import { perfume } from "./fabrica";

const perfumes = [
  perfume({ id: 1, marca: "Lattafa", nombre: "Khamrah", presentaciones: [{ id: 12, ml: 100, precioVenta: 1200, costo: 700 }, { id: 11, ml: 50, precioVenta: 800, costo: null }] }),
  perfume({ id: 2, marca: "Dior", nombre: "Sauvage", publicado: false, presentaciones: [{ id: 21, ml: 100, precioVenta: 3000, costo: 2700 }] }),
];
const vacio: Ediciones = new Map();

describe("tabla de precios y costos", () => {
  const rs = renglonesDePrecio(perfumes);

  test("un renglón por tamaño, por marca y de menor a mayor ml", () => {
    expect(rs.map((r) => r.presentacionId)).toEqual([21, 11, 12]);
  });

  test("filtros: búsqueda, sin costo, ganancia baja y con cambios", () => {
    expect(filtrarRenglones(rs, "khamrah 50", "todos", vacio).map((r) => r.presentacionId)).toEqual([11]);
    expect(filtrarRenglones(rs, "", "sin-costo", vacio).map((r) => r.presentacionId)).toEqual([11]);
    expect(filtrarRenglones(rs, "", "bajo", vacio).map((r) => r.presentacionId)).toEqual([21]);
    const ed = editar(vacio, rs[2]!, 1300, 700);
    expect(filtrarRenglones(rs, "", "editados", ed).map((r) => r.presentacionId)).toEqual([12]);
    // con el costo editado deja de estar "sin costo"
    expect(filtrarRenglones(rs, "", "sin-costo", editar(vacio, rs[1]!, 800, 450))).toEqual([]);
  });

  test("volver al valor guardado ya no cuenta como cambio", () => {
    let ed = editar(vacio, rs[2]!, 1300, 700);
    expect(ed.size).toBe(1);
    ed = editar(ed, rs[2]!, 1200, 700);
    expect(ed.size).toBe(0);
  });

  test("un costo que ya existe no se borra al vaciarlo", () => {
    const ed = editar(vacio, rs[2]!, 1300, null);
    expect(valoresDe(rs[2]!, ed)).toEqual({ precio: 1300, costo: 700, piezas: null });
    expect(editar(vacio, rs[2]!, 1200, null).size).toBe(0);
  });

  test("lee números con $ y comas", () => {
    expect(leerNumero(" $1,250 ")).toBe(1250);
    expect(leerNumero("")).toBeNull();
    expect(leerNumero("abc")).toBeNaN();
  });

  test("validación", () => {
    expect(validarPrecioCosto(1200, 700)).toEqual([]);
    expect(validarPrecioCosto(1200, null)).toEqual([]);
    expect(validarPrecioCosto(600, 700).map((p) => p.campo)).toEqual(["precio"]);
    expect(validarPrecioCosto(null, 700).map((p) => p.campo)).toEqual(["precio"]);
    expect(validarPrecioCosto(Number.NaN, 0).map((p) => p.campo)).toEqual(["precio", "costo"]);
  });

  test("solo los perfumes con cambios, con todos sus tamaños", () => {
    const ed = editar(vacio, rs[1]!, 850, 450);
    const ps = perfumesEditados(perfumes, ed);
    expect(ps).toHaveLength(1);
    expect(ps[0]!.presentaciones).toEqual([{ id: 12, ml: 100, precioVenta: 1200, costo: 700 }, { id: 11, ml: 50, precioVenta: 850, costo: 450 }]);
    expect(ps[0]!.notas).toEqual(perfumes[0]!.notas);
  });

  test("precio para un margen", () => {
    expect(precioConMargen(700, 0.35)).toBe(1080);
  });
});

describe("inventario (piezas)", () => {
  const conPiezas = [
    perfume({ id: 3, marca: "Armaf", nombre: "Club de Nuit", presentaciones: [{ id: 31, ml: 105, precioVenta: 900, costo: 500, existencia: 2 }, { id: 32, ml: 200, precioVenta: 1500, costo: 900 }] }),
  ];
  const rs = renglonesDePrecio(conPiezas);

  test("lee las piezas; sin dato es sobre pedido", () => {
    expect(rs.map((r) => r.piezas)).toEqual([2, null]);
  });

  test("solo piezas: va a ajustar_existencias y no toca guardar_perfume", () => {
    let ed = editar(vacio, rs[0]!, 900, 500, 5);
    ed = editar(ed, rs[1]!, 1500, 900, 0);
    expect(perfumesEditados(conPiezas, ed)).toEqual([]);
    expect(existenciasEditadas(conPiezas, ed)).toEqual([{ presentacionId: 31, piezas: 5 }, { presentacionId: 32, piezas: 0 }]);
    // vaciar = dejar de llevar inventario
    expect(existenciasEditadas(conPiezas, editar(vacio, rs[0]!, 900, 500, null))).toEqual([{ presentacionId: 31, piezas: null }]);
    // precio y piezas a la vez: van a los dos lados
    const ambos = editar(vacio, rs[0]!, 950, 500, 1);
    expect(perfumesEditados(conPiezas, ambos)).toHaveLength(1);
    expect(existenciasEditadas(conPiezas, ambos)).toHaveLength(1);
    // cambiar solo el precio no manda piezas
    expect(existenciasEditadas(conPiezas, editar(vacio, rs[0]!, 950, 500))).toEqual([]);
  });

  test("filtro en existencia y validación de piezas", () => {
    expect(filtrarRenglones(rs, "", "en-existencia", vacio).map((r) => r.presentacionId)).toEqual([31]);
    expect(validarPrecioCosto(900, 500, 3)).toEqual([]);
    expect(validarPrecioCosto(900, 500, -1).map((p) => p.campo)).toEqual(["piezas"]);
    expect(validarPrecioCosto(900, 500, 1.5).map((p) => p.campo)).toEqual(["piezas"]);
  });

  test("texto de existencia", () => {
    expect([null, 0, 1, 4].map(textoExistencia)).toEqual(["sobre pedido", "agotado", "1 en existencia", "4 en existencia"]);
  });

  test("el servicio guarda las piezas en una sola llamada", async () => {
    const llamadas: unknown[] = [];
    const repo = { ajustarExistencias: async (c: unknown[]) => { llamadas.push(c); return c.length; } } as unknown as RepositorioCatalogo;
    const s = new ServicioCatalogo(repo, {} as RepositorioFotos);
    const r = await s.guardarPreciosYCostos([], [{ presentacionId: 31, piezas: 5 }]);
    expect([r.guardados, r.piezas, r.errorPiezas]).toEqual([0, 1, null]);
    expect(llamadas).toHaveLength(1);
  });

  test("si falla el inventario, se avisa sin perder los precios", async () => {
    const repo = {
      ajustarExistencias: async () => { throw new Error("falta la migración"); },
      guardarPerfume: async (p: PerfumeEditable) => p.id!,
    } as unknown as RepositorioCatalogo;
    const s = new ServicioCatalogo(repo, {} as RepositorioFotos);
    const ed = editar(vacio, rs[0]!, 950, 500, 1);
    const r = await s.guardarPreciosYCostos(perfumesEditados(conPiezas, ed), existenciasEditadas(conPiezas, ed));
    expect(r.guardados).toBe(1);
    expect(r.errorPiezas).toBeInstanceOf(Error);
  });
});

describe("guardar precios y costos", () => {
  test("uno que falla no detiene a los demás", async () => {
    const guardados: PerfumeEditable[] = [];
    const repo = {
      guardarPerfume: async (p: PerfumeEditable) => {
        if (p.nombre === "Sauvage") throw new Error("la base dijo que no");
        guardados.push(p);
        return p.id!;
      },
    } as unknown as RepositorioCatalogo;
    const s = new ServicioCatalogo(repo, {} as RepositorioFotos);
    const rs = renglonesDePrecio(perfumes);
    let ed = editar(vacio, rs[0]!, 3100, 2700);
    ed = editar(ed, rs[2]!, 1300, 700);
    const r = await s.guardarPreciosYCostos(perfumesEditados(perfumes, ed));
    expect(r.guardados).toBe(1);
    expect(r.fallidos.map((f) => f.nombre)).toEqual(["Dior Sauvage"]);
    expect(guardados[0]!.presentaciones.find((p) => p.id === 12)!.precioVenta).toBe(1300);
  });

  test("valida antes de mandar", async () => {
    const repo = { guardarPerfume: async () => 1 } as unknown as RepositorioCatalogo;
    const s = new ServicioCatalogo(repo, {} as RepositorioFotos);
    const rs = renglonesDePrecio(perfumes);
    const r = await s.guardarPreciosYCostos(perfumesEditados(perfumes, editar(vacio, rs[2]!, 500, 700)));
    expect([r.guardados, r.fallidos.length]).toEqual([0, 1]);
  });
});

describe("precio de venta capturado en la compra", () => {
  test("solo manda los que cambian y conserva el costo del catálogo", () => {
    const ed = preciosNuevos(perfumes, [
      { presentacionId: 12, precio: 1350 },
      { presentacionId: 21, precio: 3000 }, // igual: no cambia
      { presentacionId: 99, precio: 500 }, // no existe
    ]);
    expect(ed.map((p) => p.id)).toEqual([1]);
    const pr = ed[0]!.presentaciones.find((x) => x.ml === 100)!;
    expect(pr).toMatchObject({ precioVenta: 1350, costo: 700 });
  });
  test("sin cambios no manda nada", () => {
    expect(preciosNuevos(perfumes, [{ presentacionId: 11, precio: 800 }])).toEqual([]);
  });
});
