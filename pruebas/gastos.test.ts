import { describe, expect, test } from "vitest";
import type { Compra, Gasto, NuevaCompra, NuevoGasto, ResumenGastos } from "../compartido/tipos";
import type { RepositorioGastos } from "../panel/datos/contratos";
import { aCompra, aResumenGastos } from "../panel/datos/repositorio-gastos";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import {
  ServicioGastos,
  conConceptoPorDefecto,
  detalleCompra,
  gananciaNeta,
  totalCompra,
  totalesPorCategoria,
  validarCompra,
  validarGasto,
  valorInventario,
} from "../panel/negocio/gastos";
import { perfume } from "./fabrica";

const hoy = new Date(2026, 10, 30); // 30 nov 2026

const gasto = (parcial: Partial<NuevoGasto> = {}): NuevoGasto => ({
  fecha: "2026-11-30",
  categoria: "transporte",
  concepto: "Uber al proveedor",
  monto: 120,
  forma: "efectivo",
  ...parcial,
});

const compra = (parcial: Partial<NuevaCompra> = {}): NuevaCompra => ({
  fecha: "2026-11-30",
  proveedor: "Sublime",
  notas: "",
  actualizarCosto: true,
  renglones: [
    { presentacionId: 10, piezas: 3, costo: 450 },
    { presentacionId: 20, piezas: 1, costo: 800.5 },
  ],
  ...parcial,
});

const campos = (p: { campo: string }[]) => p.map((x) => x.campo);

describe("validar gasto", () => {
  test("uno bien hecho pasa", () => expect(validarGasto(gasto(), hoy)).toEqual([]));
  test("monto en cero o vacío", () => {
    expect(campos(validarGasto(gasto({ monto: 0 }), hoy))).toEqual(["monto"]);
    expect(campos(validarGasto(gasto({ monto: Number.NaN }), hoy))).toEqual(["monto"]);
  });
  test("sin categoría", () => expect(campos(validarGasto(gasto({ categoria: null }), hoy))).toEqual(["categoria"]));
  test("fecha futura", () => expect(campos(validarGasto(gasto({ fecha: "2026-12-01" }), hoy))).toEqual(["fecha"]));
  test("sin detalle se usa el nombre de la categoría", () => {
    expect(conConceptoPorDefecto(gasto({ concepto: "  ", categoria: "mano_obra" })).concepto).toBe("Mano de obra");
    expect(conConceptoPorDefecto(gasto({ concepto: "Jeringas" })).concepto).toBe("Jeringas");
  });
});

describe("validar compra", () => {
  test("una bien hecha pasa", () => expect(validarCompra(compra(), hoy)).toEqual([]));
  test("sin perfumes", () => expect(campos(validarCompra(compra({ renglones: [] }), hoy))).toEqual(["renglones"]));
  test("piezas y costo por renglón", () => {
    const p = validarCompra(compra({ renglones: [{ presentacionId: 1, piezas: 0, costo: 10 }, { presentacionId: 2, piezas: 2, costo: Number.NaN }] }), hoy);
    expect(campos(p)).toEqual(["renglon.0.piezas", "renglon.1.costo"]);
  });
  test("piezas con decimales no", () =>
    expect(campos(validarCompra(compra({ renglones: [{ presentacionId: 1, piezas: 1.5, costo: 10 }] }), hoy))).toEqual(["renglon.0.piezas"]));
  test("perfume repetido", () =>
    expect(campos(validarCompra(compra({ renglones: [{ presentacionId: 1, piezas: 1, costo: 1 }, { presentacionId: 1, piezas: 2, costo: 1 }] }), hoy))).toEqual(["renglones"]));
  test("costo 0 se permite (regalo del proveedor)", () =>
    expect(validarCompra(compra({ renglones: [{ presentacionId: 1, piezas: 1, costo: 0 }] }), hoy)).toEqual([]));
});

describe("cuentas", () => {
  test("total de la compra", () => expect(totalCompra(compra().renglones)).toEqual({ piezas: 4, total: 2150.5 }));
  test("total ignora renglones a medio escribir", () =>
    expect(totalCompra([{ piezas: 2, costo: Number.NaN }, { piezas: 1, costo: 100 }])).toEqual({ piezas: 3, total: 100 }));

  test("gastos por categoría, de mayor a menor", () => {
    const g = (id: number, categoria: Gasto["categoria"], monto: number): Gasto => ({ id, fecha: "2026-11-30", categoria, concepto: "x", monto, forma: null });
    expect(totalesPorCategoria([g(1, "transporte", 100), g(2, "decants", 300), g(3, "transporte", 50)])).toEqual([
      { categoria: "decants", total: 300, gastos: 1 },
      { categoria: "transporte", total: 150, gastos: 2 },
    ]);
  });

  test("ganancia neta = ganancia de ventas − gastos (la mercancía no se resta dos veces)", () => {
    const r: ResumenGastos = { total: 800, porCategoria: [], compras: { compras: 1, total: 20000, piezas: 30 } };
    expect(gananciaNeta(5000, r)).toBe(4200);
    expect(gananciaNeta(500, r)).toBe(-300);
  });

  test("valor del inventario en mano", () => {
    const perfumes = [
      perfume({ id: 1, presentaciones: [{ id: 10, ml: 100, precioVenta: 1000, costo: 500, existencia: 3 }, { id: 11, ml: 50, precioVenta: 600, costo: null, existencia: 1 }] }),
      perfume({ id: 2, presentaciones: [{ id: 20, ml: 100, precioVenta: 900, costo: 400, existencia: 0 }] }),
      perfume({ id: 3, presentaciones: [{ id: 30, ml: 100, precioVenta: 900, costo: 400, existencia: null }] }),
    ];
    expect(valorInventario(perfumes)).toEqual({ piezas: 4, perfumes: 1, costo: 1500, venta: 3600, sinCosto: 1 });
  });

  test("detalle de una compra", () => {
    const c: Compra = { id: 1, fecha: "2026-11-30", proveedor: null, notas: null, total: 0, piezas: 1, renglones: [{ presentacionId: 1, piezas: 1, costo: 1, perfume: "A", ml: 100 }] };
    expect(detalleCompra(c)).toBe("1 perfume · 1 pieza");
  });
});

describe("traducción de la base", () => {
  test("compra con renglones anidados", () => {
    const c = aCompra({
      id: 7, fecha: "2026-11-30", notas: null, total: "1350.00", piezas: 3, proveedor: { nombre: "Sublime" },
      compra_renglon: [{ presentacion_id: 10, piezas: 3, costo_unitario: "450.00", presentacion: { ml: 100, perfume: { nombre: "Khamrah", marca: { nombre: "Lattafa" } } } }],
    });
    expect(c).toEqual({
      id: 7, fecha: "2026-11-30", proveedor: "Sublime", notas: null, total: 1350, piezas: 3,
      renglones: [{ presentacionId: 10, piezas: 3, costo: 450, perfume: "Lattafa Khamrah", ml: 100 }],
    });
  });
  test("compra sin proveedor", () => expect(aCompra({ id: 1, fecha: "2026-11-30", proveedor: null, compra_renglon: [] }).proveedor).toBeNull());
  test("resumen de gastos", () => {
    expect(aResumenGastos({ total: "420.00", por_categoria: [{ categoria: "decants", total: "300", gastos: 1 }], compras: { compras: 2, total: "9000", piezas: 12 } })).toEqual({
      total: 420,
      porCategoria: [{ categoria: "decants", total: 300, gastos: 1 }],
      compras: { compras: 2, total: 9000, piezas: 12 },
    });
    expect(aResumenGastos({})).toEqual({ total: 0, porCategoria: [], compras: { compras: 0, total: 0, piezas: 0 } });
  });
});

describe("servicio", () => {
  function repoFalso() {
    const llamadas: { gastos: NuevoGasto[]; compras: NuevaCompra[] } = { gastos: [], compras: [] };
    const repo: RepositorioGastos = {
      listarCompras: async () => [],
      registrarCompra: async (c) => (llamadas.compras.push(c), 1),
      borrarCompra: async () => {},
      proveedores: async () => [],
      listarGastos: async () => [],
      registrarGasto: async (g) => (llamadas.gastos.push(g), 1),
      borrarGasto: async () => {},
      resumen: async () => ({ total: 0, porCategoria: [], compras: { compras: 0, total: 0, piezas: 0 } }),
    };
    return { repo, llamadas };
  }

  test("un gasto inválido no llega a la base", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioGastos(repo, () => hoy);
    await expect(s.registrarGasto(gasto({ monto: -5 }))).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.gastos).toHaveLength(0);
  });

  test("redondea a centavos y pone el concepto por omisión", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioGastos(repo, () => hoy);
    await s.registrarGasto(gasto({ monto: 99.999, concepto: "", categoria: "decants" }));
    expect(llamadas.gastos[0]).toMatchObject({ monto: 100, concepto: "Decants" });
  });

  test("una compra válida llega con costos redondeados", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioGastos(repo, () => hoy);
    await s.registrarCompra(compra({ renglones: [{ presentacionId: 1, piezas: 2, costo: 333.333 }] }));
    expect(llamadas.compras[0]!.renglones[0]!.costo).toBe(333.33);
  });

  test("una compra sin perfumes no llega a la base", async () => {
    const { repo, llamadas } = repoFalso();
    await expect(new ServicioGastos(repo, () => hoy).registrarCompra(compra({ renglones: [] }))).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.compras).toHaveLength(0);
  });

  test("hoy en formato de fecha", () => expect(new ServicioGastos(repoFalso().repo, () => hoy).hoyISO()).toBe("2026-11-30"));
});
