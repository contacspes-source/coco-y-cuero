import { describe, expect, test } from "vitest";
import type { PerfumePublico } from "../compartido/tipos";
import { aPerfume, sinExistencia, type FilaCatalogo } from "../sitio/datos/fuente-catalogo";
import {
  SIN_FILTROS,
  conteos,
  decantListo,
  escribirFiltros,
  filtrar,
  filtrosActivos,
  hayDecantListo,
  leerFiltros,
  precioDesde,
  similares,
  vitrina,
  mensajeWhatsAppDecant,
  preciosDecant,
  quitarFiltro,
  sabeDecants,
} from "../sitio/negocio/catalogo";

function perfume(presentaciones: { ml: number; precio: number; piezas?: number | null }[], extra: Partial<PerfumePublico> = {}): PerfumePublico {
  return {
    id: 1,
    marca: "Lattafa",
    nombre: "Khamrah",
    tipo: "EDP",
    genero: "unisex",
    categoria: "arabes",
    imagenUrl: null,
    descripcion: null,
    presentaciones: presentaciones.map((x, i) => ({ id: i + 1, piezas: null, ...x })),
    notas: [],
    ...extra,
  };
}

describe("precios de decants en el sitio", () => {
  test("misma cuenta que el panel: frasco 100 ml a $900 → 5 ml $60 y 10 ml $100", () => {
    expect(preciosDecant(perfume([{ ml: 100, precio: 900 }]))).toEqual([
      { ml: 5, precio: 60 },
      { ml: 10, precio: 100 },
    ]);
  });

  test("se calcula con el frasco más grande", () => {
    // 50 ml a $800 (16/ml) y 100 ml a $1,200 (12/ml): usa el de 100
    expect(preciosDecant(perfume([{ ml: 50, precio: 800 }, { ml: 100, precio: 1200 }]))).toEqual([
      { ml: 5, precio: 70 },
      { ml: 10, precio: 130 },
    ]);
  });

  test("body mist, estuches y frascos chicos no dan decant", () => {
    expect(preciosDecant(perfume([{ ml: 250, precio: 500 }], { tipo: "Body mist" }))).toEqual([]);
    expect(preciosDecant(perfume([{ ml: 100, precio: 1500 }], { nombre: "Estuche Khamrah" }))).toEqual([]);
    expect(preciosDecant(perfume([{ ml: 10, precio: 300 }]))).toEqual([{ ml: 5, precio: 160 }]);
    expect(preciosDecant(perfume([]))).toEqual([]);
  });

  test("mensaje de WhatsApp dice el tamaño", () => {
    expect(mensajeWhatsAppDecant(perfume([{ ml: 100, precio: 900 }]), 5)).toContain("decant de 5 ml de Khamrah");
  });
});

describe("filtro de existencia", () => {
  test("cuenta todo el catálogo y lo que hay en mano", () => {
    const lista = [perfume([{ ml: 100, precio: 900, piezas: 2 }]), { ...perfume([{ ml: 100, precio: 900 }]), id: 2 }];
    const c = conteos(lista, SIN_FILTROS);
    expect(c.todoElCatalogo).toBe(2);
    expect(c.disponibles).toBe(1);
    expect(conteos(lista, { ...SIN_FILTROS, disponible: true }).todoElCatalogo).toBe(2);
  });
});

describe("filtro de decants listos (frasco abierto)", () => {
  const abierto = { ...perfume([{ ml: 100, precio: 900 }]), id: 1, decants: [5, 10] };
  const casiVacio = { ...perfume([{ ml: 100, precio: 900 }]), id: 2, decants: [5] };
  const cerrado = { ...perfume([{ ml: 100, precio: 900, piezas: 3 }]), id: 3, decants: [] };
  const estuche = { ...perfume([{ ml: 100, precio: 900 }], { nombre: "Estuche Yara" }), id: 4, decants: [5] };
  const lista = [abierto, casiVacio, cerrado, estuche];

  test("solo cuentan los que tienen frasco abierto y precio de decant", () => {
    expect(lista.map(hayDecantListo)).toEqual([true, true, false, false]);
    expect(conteos(lista, SIN_FILTROS).decantsListos).toBe(2);
    expect(filtrar(lista, { ...SIN_FILTROS, decants: true }).map((p) => p.id)).toEqual([1, 2]);
  });

  test("dice qué tamaño se puede servir; sin dato no se sabe", () => {
    expect(decantListo(casiVacio, 5)).toBe(true);
    expect(decantListo(casiVacio, 10)).toBe(false);
    expect(decantListo(perfume([{ ml: 100, precio: 900 }]), 5)).toBeNull();
  });

  test("el filtro no aparece si la base aún no manda el dato (sin la 033)", () => {
    expect(sabeDecants(lista)).toBe(true);
    expect(sabeDecants([perfume([{ ml: 100, precio: 900 }])])).toBe(false);
  });

  test("va en la URL y como chip que se quita", () => {
    expect(escribirFiltros({ ...SIN_FILTROS, decants: true })).toBe("?decants=1");
    expect(leerFiltros("?decants=1").decants).toBe(true);
    const chip = filtrosActivos({ ...SIN_FILTROS, decants: true })[0]!;
    expect(chip.etiqueta).toBe("Decant listo");
    expect(quitarFiltro({ ...SIN_FILTROS, decants: true }, chip).decants).toBe(false);
  });

  test("lee el dato de la base y el respaldo lo borra (puede ser viejo)", () => {
    const fila = {
      id: 9, marca: "Lattafa", nombre: "Khamrah", tipo: "EDP", genero: "unisex", categoria: "arabes",
      imagen_url: null, presentaciones: [{ id: 1, ml: 100, precio: 900 }], notas: [], decants: [10, "5", 5, -1],
    } as FilaCatalogo;
    const p = aPerfume(fila)!;
    expect(p.decants).toEqual([5, 10]);
    expect(sinExistencia(p).decants).toBeNull();
    expect(aPerfume({ ...fila, decants: undefined })!.decants).toBeNull();
  });
});

describe("perfumes de colección: solo decant", () => {
  const coleccion: PerfumePublico = {
    ...perfume([]),
    id: 50,
    nombre: "Light Blue",
    marca: "Dolce & Gabbana",
    decants: [5, 10],
    soloDecant: true,
    decantPrecios: [
      { ml: 5, precio: 90 },
      { ml: 10, precio: 170 },
    ],
  };
  const normal = { ...perfume([{ ml: 100, precio: 900 }]), id: 51, decants: [5, 10] };

  test("usa los precios de la base y su precio desde es el del decant", () => {
    expect(preciosDecant(coleccion)).toEqual(coleccion.decantPrecios);
    expect(precioDesde(coleccion)).toBe(90);
    expect(hayDecantListo(coleccion)).toBe(true);
  });

  test("solo sale con «Decant listo», no en todo el catálogo", () => {
    expect(filtrar([coleccion, normal], SIN_FILTROS).map((p) => p.id)).toEqual([51]);
    expect(filtrar([coleccion, normal], { ...SIN_FILTROS, decants: true }).map((p) => p.id)).toEqual([50, 51]);
    const c = conteos([coleccion, normal], SIN_FILTROS);
    expect(c.todoElCatalogo).toBe(1);
    expect(c.decantsListos).toBe(2);
  });

  test("no sale en la vitrina ni en «también te puede gustar»", () => {
    const conFoto = { ...coleccion, imagenUrl: "x.webp" };
    expect(vitrina([conFoto], 4, 1)).toEqual([]);
    expect(similares({ ...normal, id: 99 }, [conFoto, normal]).map((p) => p.id)).not.toContain(50);
  });

  test("lee solo_decant de la base; sin precio de decant no se muestra; el respaldo los quita", async () => {
    const fila = {
      id: 50, marca: "Dolce & Gabbana", nombre: "Light Blue", tipo: "EDP", genero: "dama", categoria: "disenador",
      imagen_url: null, presentaciones: [], notas: [], decants: [5, 10], solo_decant: true,
      precios_decant: [{ ml: 10, precio: "170.00" }, { ml: 5, precio: 90 }],
    } as FilaCatalogo;
    const p = aPerfume(fila)!;
    expect(p.soloDecant).toBe(true);
    expect(p.decantPrecios).toEqual([{ ml: 5, precio: 90 }, { ml: 10, precio: 170 }]);
    expect(aPerfume({ ...fila, precios_decant: [] })).toBeNull();
    expect(aPerfume({ ...fila, solo_decant: undefined, precios_decant: undefined })!.soloDecant).toBe(false);
  });
});
