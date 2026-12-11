import { describe, expect, test } from "vitest";
import type { Gasto } from "../compartido/tipos";
import {
  gastoMensual,
  gastosPorMes,
  hayEquilibrio,
  leerGastoPropio,
  mesesDelRango,
  proyeccionDelMes,
  puntoDeEquilibrio,
  rangoAnterior,
  ultimosMeses,
} from "../panel/negocio/tablero";

const g = (fecha: string, monto: number): Gasto => ({ id: 1, fecha, categoria: "transporte", concepto: "Uber", monto, forma: "efectivo" });

describe("meses", () => {
  test("últimos meses cruzan el año", () => {
    expect(ultimosMeses("2026-02-15", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
  test("suma de gastos por mes ignora los de fuera", () => {
    const meses = ["2026-10", "2026-11", "2026-12"];
    expect(gastosPorMes([g("2026-10-03", 100), g("2026-10-20", 50.5), g("2026-12-01", 30), g("2026-07-01", 999)], meses)).toEqual([150.5, 0, 30]);
  });
  test("periodo anterior de la misma duración", () => {
    expect(rangoAnterior({ desde: "2026-12-01", hasta: "2026-12-11" })).toEqual({ desde: "2026-11-20", hasta: "2026-11-30" });
    expect(rangoAnterior({ desde: "2026-11-01", hasta: "2026-11-30" })).toEqual({ desde: "2026-10-02", hasta: "2026-10-31" });
  });
  test("meses del rango", () => {
    expect(mesesDelRango({ desde: "2026-01-01", hasta: "2026-12-11" })).toBe(12);
    expect(mesesDelRango({ desde: "2026-12-01", hasta: "2026-12-11" })).toBe(1);
  });
});

describe("gasto de un mes", () => {
  const meses = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  test("manda el número que escribió Jorge", () => {
    expect(gastoMensual(meses, [0, 0, 0, 0, 900, 200], "2026-12", 2500)).toEqual({ monto: 2500, origen: "tuyo", meses: [] });
  });
  test("promedio de hasta 3 meses completos con gastos (los meses en 0 no cuentan)", () => {
    expect(gastoMensual(meses, [500, 0, 100, 0, 900, 200], "2026-12", null)).toEqual({ monto: 500, origen: "promedio", meses: ["2026-07", "2026-09", "2026-11"] });
    expect(gastoMensual(meses, [0, 0, 0, 0, 900, 200], "2026-12", null)).toMatchObject({ monto: 900, origen: "promedio" });
  });
  test("sin meses anteriores usa este mes; sin nada, 0", () => {
    expect(gastoMensual(meses, [0, 0, 0, 0, 0, 340], "2026-12", null)).toEqual({ monto: 340, origen: "este-mes", meses: ["2026-12"] });
    expect(gastoMensual(meses, [0, 0, 0, 0, 0, 0], "2026-12", null).origen).toBe("nada");
  });
});

describe("punto de equilibrio", () => {
  test("de cada $100 te quedan $35: para $3 500 de gastos hay que vender $10 000", () => {
    const e = puntoDeEquilibrio(3500, { ingresos: 6000, margen: 2100, ventas: 10 });
    expect(hayEquilibrio(e)).toBe(true);
    if (!hayEquilibrio(e)) return;
    expect(e.margen).toBeCloseTo(0.35);
    expect(e.ventasNecesarias).toBe(10000);
    expect(e.gananciaPorVenta).toBe(210);
    expect(e.piezasNecesarias).toBe(17); // 3500 / 210 = 16.7
    expect(e.avance).toBeCloseTo(0.6);
    expect(e.falta).toEqual({ ganancia: 1400, ventas: 4000, piezas: 7 });
    expect(e.sobra).toBeNull();
  });
  test("si ya cubrió, dice cuánto sobra", () => {
    const e = puntoDeEquilibrio(1000, { ingresos: 6000, margen: 2100, ventas: 10 });
    if (!hayEquilibrio(e)) throw new Error("debía calcular");
    expect(e.falta).toBeNull();
    expect(e.sobra).toBe(1100);
  });
  test("sin ventas en el periodo usa la base (últimos meses)", () => {
    const e = puntoDeEquilibrio(1000, { ingresos: 0, margen: 0, ventas: 0 }, { ingresos: 4000, margen: 1000, ventas: 8 });
    if (!hayEquilibrio(e)) throw new Error("debía calcular");
    expect(e.ventasNecesarias).toBe(4000);
    expect(e.piezasNecesarias).toBe(8);
    expect(e.falta?.ganancia).toBe(1000);
  });
  test("casos sin cálculo", () => {
    expect(puntoDeEquilibrio(0, { ingresos: 100, margen: 50, ventas: 1 })).toEqual({ motivo: "sin-gastos" });
    expect(puntoDeEquilibrio(500, { ingresos: 0, margen: 0, ventas: 0 })).toEqual({ motivo: "sin-ventas" });
    expect(puntoDeEquilibrio(500, { ingresos: 100, margen: -5, ventas: 1 })).toEqual({ motivo: "sin-margen" });
  });
});

describe("proyección y número propio", () => {
  test("estira lo vendido al mes completo después del día 5", () => {
    expect(proyeccionDelMes(3000, 1000, new Date(2026, 11, 10))).toEqual({ ingresos: 9300, margen: 3100, dia: 10, diasDelMes: 31 });
    expect(proyeccionDelMes(3000, 1000, new Date(2026, 11, 3))).toBeNull();
  });
  test("lee el gasto propio guardado", () => {
    expect(leerGastoPropio("2500")).toBe(2500);
    expect(leerGastoPropio("")).toBeNull();
    expect(leerGastoPropio("abc")).toBeNull();
    expect(leerGastoPropio("-3")).toBeNull();
    expect(leerGastoPropio(null)).toBeNull();
  });
});
