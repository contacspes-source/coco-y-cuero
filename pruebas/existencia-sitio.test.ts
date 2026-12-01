import { describe, expect, test } from "vitest";
import type { PerfumePublico } from "../compartido/tipos";
import { FuenteCatalogo, URL_RESPALDO, aPerfume, type FilaCatalogo } from "../sitio/datos/fuente-catalogo";
import {
  SIN_FILTROS,
  conteos,
  disponibilidad,
  escribirFiltros,
  filtrar,
  filtrosActivos,
  hayExistencia,
  hayFiltros,
  leerFiltros,
  letreroExistencia,
  quitarFiltro,
  textoDisponibilidad,
} from "../sitio/negocio/catalogo";

function p(id: number, piezas: (number | null)[]): PerfumePublico {
  return {
    id,
    marca: "Marca",
    nombre: `Perfume ${id}`,
    tipo: "EDP",
    genero: "caballero",
    categoria: "arabes",
    imagenUrl: null,
    descripcion: null,
    presentaciones: piezas.map((n, i) => ({ id: id * 10 + i, ml: 50 * (i + 1), precio: 1000 + i * 500, piezas: n })),
    notas: [],
  };
}

const lista = [p(1, [3]), p(2, [null]), p(3, [0, 1]), p(4, [0]), p(5, [null, 5])];

describe("existencia en el sitio", () => {
  test("disponibilidad por tamaño", () => {
    expect(disponibilidad(null)).toBe("sobre-pedido");
    expect(disponibilidad(undefined)).toBe("sobre-pedido");
    expect(disponibilidad(0)).toBe("agotado");
    expect(disponibilidad(1)).toBe("ultimas");
    expect(disponibilidad(2)).toBe("ultimas");
    expect(disponibilidad(3)).toBe("disponible");
  });

  test("texto del detalle", () => {
    expect(textoDisponibilidad(4)).toMatch(/entrega inmediata/);
    expect(textoDisponibilidad(1)).toMatch(/Última pieza/);
    expect(textoDisponibilidad(2)).toMatch(/Últimas 2 piezas/);
    expect(textoDisponibilidad(0)).toMatch(/Agotado/);
    expect(textoDisponibilidad(null)).toMatch(/Sobre pedido/);
  });

  test("letrero de la tarjeta suma todos los tamaños", () => {
    expect(letreroExistencia(p(1, [3]))).toBe("Disponible ya");
    expect(letreroExistencia(p(3, [0, 1]))).toBe("Última pieza");
    expect(letreroExistencia(p(6, [1, 1]))).toBe("Últimas 2 piezas");
    expect(letreroExistencia(p(4, [0]))).toBeNull();
    expect(letreroExistencia(p(2, [null]))).toBeNull();
  });

  test("hayExistencia", () => {
    expect(lista.filter(hayExistencia).map((x) => x.id)).toEqual([1, 3, 5]);
  });

  test("filtro Disponible ya", () => {
    const f = { ...SIN_FILTROS, disponible: true };
    expect(filtrar(lista, f).map((x) => x.id)).toEqual([1, 3, 5]);
    expect(conteos(lista, SIN_FILTROS).disponibles).toBe(3);
    expect(hayFiltros(f)).toBe(true);
    const chips = filtrosActivos(f);
    expect(chips).toEqual([{ tipo: "disponible", etiqueta: "Disponible ya" }]);
    expect(quitarFiltro(f, chips[0]!).disponible).toBe(false);
  });

  test("el filtro va en la URL", () => {
    expect(escribirFiltros({ ...SIN_FILTROS, disponible: true })).toBe("?disponible=1");
    expect(leerFiltros("?disponible=1").disponible).toBe(true);
    expect(leerFiltros("?disponible=si").disponible).toBe(false);
  });
});

describe("piezas desde la base", () => {
  const fila: FilaCatalogo = {
    id: 1, marca: "M", nombre: "N", tipo: "EDP", genero: "dama", categoria: "arabes", imagen_url: null,
    presentaciones: [{ id: 5, ml: 100, precio: "900", piezas: 2 }, { id: 6, ml: 50, precio: 500, piezas: null }, { id: 7, ml: 30, precio: 300 }],
    notas: [],
  };

  test("se leen; sin dato o null = sobre pedido", () => {
    expect(aPerfume(fila)!.presentaciones.map((x) => x.piezas)).toEqual([2, null, null]);
  });

  test("el respaldo nunca presume existencia (puede ser viejo)", async () => {
    const r = await new FuenteCatalogo(async (url) =>
      url === URL_RESPALDO
        ? new Response(JSON.stringify([fila]), { status: 200, headers: { "Content-Type": "application/json" } })
        : new Response("{}", { status: 503 }),
    ).cargar();
    expect(r.origen).toBe("respaldo");
    expect(r.perfumes[0]!.presentaciones.every((x) => x.piezas === null)).toBe(true);
  });
});
