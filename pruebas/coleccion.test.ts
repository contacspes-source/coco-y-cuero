import { describe, expect, test } from "vitest";
import type { DatosDecants, FrascoDecant } from "../compartido/tipos";
import { conteoColeccion, costoDeLoQueQueda, idsDeColeccion, perfumesDeColeccion, presentacionDeColeccion, validarApertura } from "../panel/negocio/coleccion";
import { ServicioDecants } from "../panel/negocio/decants";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import { perfume } from "./fabrica";

const frasco = (presentacionId: number, parcial: Partial<FrascoDecant> = {}): FrascoDecant => ({
  id: presentacionId,
  presentacionId,
  mlInicial: 100,
  mlRestante: 40,
  costo: 500,
  abiertoEn: "2026-12-01T18:00:00Z",
  sinMedir: false,
  mlVendido: 60,
  ...parcial,
});

const khamrah = perfume({ id: 1, marca: "Lattafa", nombre: "Khamrah", publicado: false, presentaciones: [{ id: 10, ml: 100, precioVenta: 900, costo: 600 }] });
const asad = perfume({ id: 2, marca: "Lattafa", nombre: "Asad", publicado: false, presentaciones: [{ id: 20, ml: 100, precioVenta: 700, costo: 400 }] });
const sauvage = perfume({
  id: 3,
  marca: "Dior",
  nombre: "Sauvage",
  publicado: true,
  presentaciones: [
    { id: 30, ml: 60, precioVenta: 2500, costo: 1800 },
    { id: 31, ml: 100, precioVenta: 3200, costo: 2400 },
  ],
});
const oculto = perfume({ id: 4, marca: "Afnan", nombre: "9pm", publicado: false, presentaciones: [{ id: 40, ml: 100, precioVenta: 800, costo: 500 }] });
const perfumes = [khamrah, asad, sauvage, oculto];

const base: DatosDecants = { tamanos: [], precios: [], frascos: [] };

describe("qué perfumes son de tu colección", () => {
  test("con la migración 028 manda la base, estén o no publicados", () => {
    const d = { ...base, conColeccion: true, coleccion: [1, 3] };
    expect([...idsDeColeccion(perfumes, d)].sort()).toEqual([1, 3]);
  });

  test("sin la migración: los ocultos con frasco abierto (como quedaban los de Decants → Vender)", () => {
    const d = { ...base, frascos: [frasco(10), frasco(31)] };
    // Sauvage tiene frasco pero está publicado: es mercancía, no colección
    expect([...idsDeColeccion(perfumes, d)]).toEqual([1]);
  });
});

describe("lista de Mi colección", () => {
  const d: DatosDecants = { ...base, conColeccion: true, coleccion: [1, 2, 3], frascos: [frasco(20, { sinMedir: true, mlRestante: 0, mlVendido: 15 }), frasco(31)] };

  test("abiertos primero, luego por marca y nombre, con su frasco", () => {
    const l = perfumesDeColeccion(perfumes, d);
    expect(l.map((x) => x.perfume.nombre)).toEqual(["Sauvage", "Asad", "Khamrah"]);
    expect(l[1]!.frasco?.sinMedir).toBe(true);
    expect(l[2]!.frasco).toBeNull();
  });

  test("el tamaño de la colección es el del frasco abierto; si no hay, el más grande", () => {
    expect(presentacionDeColeccion(sauvage, { frascos: [frasco(30)] })?.id).toBe(30);
    expect(presentacionDeColeccion(sauvage, { frascos: [] })?.id).toBe(31);
  });

  test("filtros y búsqueda sin acentos", () => {
    expect(perfumesDeColeccion(perfumes, d, "abiertos").map((x) => x.perfume.id)).toEqual([3, 2]);
    expect(perfumesDeColeccion(perfumes, d, "cerrados").map((x) => x.perfume.id)).toEqual([1]);
    expect(perfumesDeColeccion(perfumes, d, "todos", "khámrah").map((x) => x.perfume.id)).toEqual([1]);
    expect(perfumesDeColeccion(perfumes, d, "todos", "lattafa").map((x) => x.perfume.id)).toEqual([2, 1]);
    expect(conteoColeccion(perfumes, d)).toEqual({ todos: 3, abiertos: 2, cerrados: 1 });
  });
});

describe("agregar uno ya abierto", () => {
  test("el costo es la parte que le queda de lo que costó la botella", () => {
    expect(costoDeLoQueQueda(600, 100, 40)).toBe(240);
    expect(costoDeLoQueQueda(null, 100, 40)).toBe(0);
    expect(costoDeLoQueQueda(600, 100, 150)).toBe(600); // nunca más que la botella
  });

  test("los ml que le quedan van entre 1 y lo que trae la botella", () => {
    expect(validarApertura({ modo: "cerrado" }, 100)).toEqual([]);
    expect(validarApertura({ modo: "sin-medir" }, 100)).toEqual([]);
    expect(validarApertura({ modo: "medido", mlRestante: 40 }, 100)).toEqual([]);
    expect(validarApertura({ modo: "medido", mlRestante: Number.NaN }, 100)[0]?.campo).toBe("ml-restante");
    expect(validarApertura({ modo: "medido", mlRestante: 120 }, 100)[0]?.mensaje).toMatch(/100 ml/);
  });
});

describe("ServicioDecants · colección", () => {
  function servicio() {
    const llamadas = { precio: [] as unknown[][], nombre: [] as unknown[][], marca: [] as unknown[][] };
    const s = new ServicioDecants(
      {
        cargar: async () => base,
        guardarTamano: async () => {},
        borrarTamano: async () => {},
        borrarPrecio: async () => {},
        guardarPrecio: async (...a) => { llamadas.precio.push(a); },
        marcarColeccion: async (...a) => { llamadas.marca.push(a); },
        guardarNombreEtiqueta: async (...a) => { llamadas.nombre.push(a); },
        abrirFrasco: async () => 1,
        ajustarFrasco: async () => {},
        corregirCostoDeFrasco: async () => 0,
        venderDecant: async () => 1,
        venderDecants: async () => [1],
        borrarVenta: async () => {},
      },
      { guardarCliente: async () => 1 },
    );
    return { s, llamadas };
  }

  test("precio fijo del decant: redondea a centavos y rechaza 0", async () => {
    const { s, llamadas } = servicio();
    await s.guardarPrecio(1, 5, 95.456);
    expect(llamadas.precio).toEqual([[1, 5, 95.46]]);
    await expect(s.guardarPrecio(1, 10, 0)).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.precio).toHaveLength(1);
  });

  test("nombre de etiqueta: limpia espacios, máximo 40 y vacío = el del catálogo", async () => {
    const { s, llamadas } = servicio();
    await s.guardarNombreEtiqueta(1, "  Khamrah   Qahwa ");
    await s.guardarNombreEtiqueta(1, "   ");
    await s.guardarNombreEtiqueta(1, "x".repeat(60));
    expect(llamadas.nombre).toEqual([[1, "Khamrah Qahwa"], [1, null], [1, "x".repeat(40)]]);
  });

  test("marcar y desmarcar de la colección", async () => {
    const { s, llamadas } = servicio();
    await s.marcarColeccion(3, true);
    await s.marcarColeccion(3, false);
    expect(llamadas.marca).toEqual([[3, true], [3, false]]);
  });
});
