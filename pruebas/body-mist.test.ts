import { describe, expect, test } from "vitest";
import { TIPOS_PERFUME, type PerfumePublico } from "../compartido/tipos";
import { SIN_FILTROS, TIPO_LARGO, conteos, descripcionDe, filtrar, leerFiltros, presentacionDe } from "../sitio/negocio/catalogo";

function p(parcial: Partial<PerfumePublico> & { id: number }): PerfumePublico {
  return {
    marca: "Marca",
    nombre: `Producto ${parcial.id}`,
    tipo: "EDP",
    genero: "dama",
    categoria: "disenador",
    imagenUrl: null,
    descripcion: null,
    presentaciones: [{ id: null, ml: 100, precio: 1000 }],
    notas: [],
    ...parcial,
  };
}

const lista = [
  p({ id: 1, nombre: "Bombshell", tipo: "Body mist", marca: "Victoria's Secret" }),
  p({ id: 2, nombre: "Good Girl" }),
  p({ id: 3, nombre: "Invictus Estuche 3 piezas", tipo: "EDT" }),
  p({ id: 4, nombre: "Yara", tipo: "Body mist", categoria: "arabes", marca: "Lattafa" }),
];
const ids = (presentacion: string | null) => filtrar(lista, { ...SIN_FILTROS, presentacion }).map((x) => x.id);

describe("body mist", () => {
  test("es un tipo que se puede elegir en el panel", () => expect(TIPOS_PERFUME).toContain("Body mist"));
  test("su presentación sale de su tipo", () => {
    expect(presentacionDe(lista[0]!)).toBe("body-mist");
    expect(presentacionDe(lista[1]!)).toBe("frascos");
    expect(presentacionDe(lista[2]!)).toBe("estuches");
  });
  test("filtro Presentación: body mist aparte de 'Solo el perfume'", () => {
    expect(ids("body-mist")).toEqual([1, 4]);
    expect(ids("frascos")).toEqual([2]);
    expect(ids("estuches")).toEqual([3]);
    expect(ids(null)).toEqual([1, 2, 3, 4]);
  });
  test("cuenta cuántos hay", () => expect(conteos(lista, SIN_FILTROS).presentaciones["body-mist"]).toBe(2));
  test("el enlace ?presentacion=body-mist se respeta", () =>
    expect(leerFiltros("?presentacion=body-mist").presentacion).toBe("body-mist"));
  test("la descripción automática dice body mist", () => {
    expect(TIPO_LARGO["Body mist"]).toBe("Body mist");
    expect(descripcionDe(lista[3]!)).toBe("Body mist árabe para dama de Lattafa.");
  });
});
