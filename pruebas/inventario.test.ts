import { describe, expect, test } from "vitest";
import type { FrascoDecant, PedidoAdmin, Perfume } from "../compartido/tipos";
import { armarInventario, filtrarInventario, listaParaSurtir, motivoSurtir, resumirInventario } from "../panel/negocio/inventario";

const perfume = (id: number, nombre: string, presentaciones: Perfume["presentaciones"], publicado = true): Perfume =>
  ({ id, marca: "Lattafa", nombre, tipo: "EDP", generoId: 1, categoriaId: 1, imagenUrl: null, publicado, presentaciones, notas: [], descripcion: null, actualizadoEn: "" }) as Perfume;
const venta = (presentacionId: number, creadoEn: string, extra: Partial<PedidoAdmin> = {}) =>
  ({ id: Math.random(), presentacionId, creadoEn, estado: "entregado", decantMl: null, ...extra }) as PedidoAdmin;
const frasco = (presentacionId: number, mlInicial: number, mlRestante: number, sinMedir = false): FrascoDecant =>
  ({ id: presentacionId, presentacionId, mlInicial, mlRestante, costo: 500, abiertoEn: "", sinMedir, mlVendido: 0 });

const perfumes = [
  perfume(1, "Khamrah", [{ id: 11, ml: 100, precioVenta: 900, costo: 600, existencia: 0 }]),
  perfume(2, "Asad", [{ id: 21, ml: 100, precioVenta: 700, costo: 450, existencia: 3 }]),
  perfume(3, "Yara", [{ id: 31, ml: 100, precioVenta: 650, costo: 400, existencia: 1 }]),
  perfume(4, "Voyage", [{ id: 41, ml: 200, precioVenta: 599, costo: null, existencia: null }], false),
  perfume(5, "Nunca vendido", [{ id: 51, ml: 100, precioVenta: 500, costo: 300, existencia: null }]),
];
const pedidos = [
  venta(11, "2026-11-20T18:00:00Z"),
  venta(11, "2026-11-25T18:00:00Z"),
  venta(31, "2026-11-28T18:00:00Z"),
  venta(31, "2026-11-29T18:00:00Z"),
  venta(41, "2026-11-30T18:00:00Z", { decantMl: 10, ml: 10 }),
  venta(21, "2026-01-01T18:00:00Z"), // fuera del periodo
  venta(21, "2026-11-30T18:00:00Z", { estado: "cancelado" }),
];
const desde = new Date("2026-11-04T00:00:00Z");

describe("inventario para surtir", () => {
  const filas = armarInventario(perfumes, [frasco(41, 100, 15)], pedidos, desde);

  test("solo lo que tienes, lo abierto o lo vendido", () =>
    expect(filas.map((f) => f.nombre).sort()).toEqual(["Asad", "Khamrah", "Voyage", "Yara"]));

  test("cuenta botellas y decants del periodo; cancelados y viejos no", () => {
    const de = (n: string) => filas.find((f) => f.nombre === n)!;
    expect(de("Khamrah").botellas).toBe(2);
    expect(de("Asad").botellas).toBe(0);
    expect(de("Asad").ultimaVenta).toBe("2026-01-01T18:00:00Z");
    expect(de("Voyage")).toMatchObject({ decants: 1, mlDecants: 10, botellas: 0 });
  });

  test("conviene surtir: se acabó, quedan menos de lo vendido, frasco casi vacío", () => {
    const de = (n: string) => filas.find((f) => f.nombre === n)!;
    expect(de("Khamrah").motivo).toBe("Se acabó · vendiste 2 botellas");
    expect(de("Yara").motivo).toBe("Te queda 1 · vendiste 2 botellas");
    // frasco de 200 ml de la colección con 15 ml: 7.5 %
    expect(de("Voyage").motivo).toBe("Frasco para decants casi vacío (15 ml)");
    expect(de("Asad").surtir).toBe(false);
    expect(filas.slice(0, 3).every((f) => f.surtir)).toBe(true);
  });

  test("frasco sin medir no avisa", () => expect(motivoSurtir(null, 0, { mlRestante: 0, capacidad: 100, sinMedir: true, mlVendido: 40 })).toBeNull());

  test("resumen", () =>
    expect(resumirInventario(filas)).toMatchObject({ piezas: 4, valorCosto: 1750, perfumesConPiezas: 2, frascosAbiertos: 1, porSurtir: 3, vendidos: 5, perfumes: 4 }));

  test("filtros", () => {
    expect(filtrarInventario(filas, "tengo").map((f) => f.nombre).sort()).toEqual(["Asad", "Yara"]);
    expect(filtrarInventario(filas, "abiertos").map((f) => f.nombre)).toEqual(["Voyage"]);
    expect(filtrarInventario(filas, "vendido").length).toBe(3);
    expect(filtrarInventario(filas, "surtir", "khamráh").map((f) => f.nombre)).toEqual(["Khamrah"]);
  });

  test("lista para el proveedor", () => {
    const t = listaParaSurtir(filas);
    expect(t.split("\n")[0]).toBe("Para surtir · Coco & Cuero");
    expect(t).toContain("• Lattafa Khamrah 100 ml — Se acabó · vendiste 2 botellas");
    expect(listaParaSurtir([])).toBe("");
  });
});
