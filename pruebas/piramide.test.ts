import { describe, expect, test } from "vitest";
import { agruparPiramide, piramideDe } from "../sitio/negocio/piramide";
import { leerPiramide } from "../sitio/datos/piramide";

describe("pirámide olfativa", () => {
  test("agrupa en salida, corazón y fondo, en orden y sin repetir", () => {
    const g = agruparPiramide([
      { etapa: "fondo", orden: 2, nota: "Cedro" },
      { etapa: "salida", orden: 2, nota: "Naranja" },
      { etapa: "salida", orden: 1, nota: "Mandarina" },
      { etapa: "fondo", orden: 1, nota: "Ambroxan" },
      { etapa: "fondo", orden: 3, nota: "Cedro" },
      { etapa: "corazon", orden: 1, nota: " Caramelo " },
    ]);
    expect(g.map((e) => [e.nombre, e.notas])).toEqual([
      ["Salida", ["Mandarina", "Naranja"]],
      ["Corazón", ["Caramelo"]],
      ["Fondo", ["Ambroxan", "Cedro"]],
    ]);
  });

  test("no rellena etapas que no están registradas", () => {
    const g = agruparPiramide([{ etapa: "salida", orden: 1, nota: "Bergamota" }, { etapa: "otra", orden: 1, nota: "x" }, { etapa: "fondo", orden: 1, nota: "  " }]);
    expect(g).toEqual([{ etapa: "salida", nombre: "Salida", explica: expect.any(String), notas: ["Bergamota"] }]);
  });

  test("si la tabla aún no existe o la red falla, regresa vacío", async () => {
    const no = (async () => new Response("no existe", { status: 404 })) as typeof fetch;
    const falla = (async () => {
      throw new Error("sin red");
    }) as typeof fetch;
    expect(await leerPiramide(21, no)).toEqual([]);
    expect(await leerPiramide(21, falla)).toEqual([]);
    expect(await leerPiramide(-1, no)).toEqual([]);
  });

  test("pide a la tabla correcta y una sola vez por perfume", async () => {
    const urls: string[] = [];
    const pedir = (async (u: string | URL | Request) => {
      urls.push(String(u));
      return new Response(JSON.stringify([{ etapa: "corazon", orden: 1, nota: "Caramelo" }]), { status: 200 });
    }) as typeof fetch;
    const a = await piramideDe(9021, pedir);
    await piramideDe(9021, pedir);
    expect(a[0]?.notas).toEqual(["Caramelo"]);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/rest/v1/perfume_piramide?perfume_id=eq.9021");
  });
});
