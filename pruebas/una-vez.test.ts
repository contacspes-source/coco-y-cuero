import { describe, expect, test } from "vitest";
import { crearUnaVez, MS_DE_REINTENTO } from "../panel/datos/una-vez";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import { ServicioVentas } from "../panel/negocio/ventas";
import type { RepositorioVentas } from "../panel/datos/contratos";
import { esLectura } from "../panel/negocio/frescura";

const SIN_RED = { message: "TypeError: Failed to fetch", code: "" };

function armar(respuestas: { data?: unknown; error?: unknown }[]) {
  const llamadas: [string, Record<string, unknown>][] = [];
  let hora = 0;
  let n = 0;
  const f = crearUnaVez(
    async (funcion, datos) => {
      llamadas.push([funcion, datos]);
      const r = respuestas.shift() ?? { data: 1 };
      return { data: r.data ?? null, error: r.error ?? null };
    },
    () => hora,
    () => `clave-${++n}`,
  );
  return { f, claves: () => llamadas.map(([, d]) => d.p_clave), llamadas, pasa: (ms: number) => { hora += ms; } };
}

describe("un cobro se registra una sola vez", () => {
  test("sin respuesta, repetir lo mismo manda la misma clave", async () => {
    const { f, claves } = armar([{ error: SIN_RED }, { data: 7 }]);
    await f("vender_decant", { p_pago: 50 });
    expect((await f("vender_decant", { p_pago: 50 })).data).toBe(7);
    expect(claves()).toEqual(["clave-1", "clave-1"]);
  });
  test("dos ventas iguales que sí respondieron son dos ventas", async () => {
    const { f, claves } = armar([]);
    await f("vender_decant", { p_pago: 50 });
    await f("vender_decant", { p_pago: 50 });
    expect(claves()).toEqual(["clave-1", "clave-2"]);
  });
  test("otros datos, un error de la base o mucho tiempo después: clave nueva", async () => {
    const { f, claves, pasa } = armar([{ error: SIN_RED }, { error: SIN_RED }, { error: { message: "Al frasco solo le quedan 2 ml", code: "P0001" } }]);
    await f("vender_decant", { p_pago: 50 });
    await f("vender_decant", { p_pago: 60 });
    await f("vender_decant", { p_pago: 60 });
    await f("vender_decant", { p_pago: 60 });
    pasa(MS_DE_REINTENTO);
    await f("vender_decant", { p_pago: 50 });
    expect(claves()).toEqual(["clave-1", "clave-2", "clave-2", "clave-3", "clave-4"]);
  });
  test("sin la migración 042 se cobra como siempre", async () => {
    const { f, llamadas } = armar([{ error: { message: "no existe", code: "PGRST202" } }, { data: 5 }, { data: 6 }]);
    expect((await f("vender_decant", { p_pago: 50 })).data).toBe(5);
    expect((await f("vender_decant", { p_pago: 50 })).data).toBe(6);
    expect(llamadas.map(([x]) => x)).toEqual(["registrar_una_vez", "vender_decant", "vender_decant"]);
  });
});

describe("devolver una venta", () => {
  const hechas: unknown[][] = [];
  const s = new ServicioVentas({ devolverVenta: async (...a: unknown[]) => { hechas.push(a); return 500; } } as unknown as RepositorioVentas);
  test("pide motivo y que esté entregada", async () => {
    await expect(s.devolver({ id: 1, estado: "entregado", decantMl: null }, "  ", true)).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(s.devolver({ id: 1, estado: "apartado", decantMl: null }, "No le gustó", true)).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(hechas).toEqual([]);
  });
  test("solo una botella vuelve al inventario", async () => {
    expect(await s.devolver({ id: 1, estado: "entregado", decantMl: null }, " No le gustó ", true)).toBe(500);
    await s.devolver({ id: 2, estado: "entregado", decantMl: 5 }, "Se derramó", true);
    expect(hechas).toEqual([[1, "No le gustó", true], [2, "Se derramó", false]]);
  });
  test("leer no invalida la caché y devolver sí", () => {
    expect(esLectura("buscarDevolucion") && esLectura("cargarComparacion")).toBe(true);
    expect(esLectura("devolver")).toBe(false);
  });
});
