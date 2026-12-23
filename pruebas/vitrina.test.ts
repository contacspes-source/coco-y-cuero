import { describe, expect, test } from "vitest";
import type { PerfumePublico } from "../compartido/tipos";
import {
  SIN_FILTROS,
  filtrosActivos,
  muestras,
  quitarFiltro,
  semillaDelDia,
  sugerenciasDeBusqueda,
  vitrina,
  iniciarRotacion,
  siguienteCambio,
  protagonistas,
  notasConFoto,
  claveDeNota,
  NOTAS_CON_FOTO,
  EXPLOSIONES,
  explosionDe,
  hayExistencia,
} from "../sitio/negocio/catalogo";

const nota = (n: string, familia: string | null) => ({ nota: n, familia });
function p(x: Partial<PerfumePublico> & { id: number }): PerfumePublico {
  return {
    marca: "Lattafa",
    nombre: `Perfume ${x.id}`,
    tipo: "EDP",
    genero: "caballero",
    categoria: "arabes",
    imagenUrl: `assets/img/p${x.id}.jpg`,
    descripcion: null,
    presentaciones: [{ id: x.id, ml: 100, precio: 1000 }],
    notas: [],
    ...x,
  };
}

const catalogo = [
  ...Array.from({ length: 10 }, (_, i) => p({ id: i + 1, marca: "Lattafa" })),
  p({ id: 11, marca: "Versace", categoria: "disenador" }),
  p({ id: 12, marca: "Carolina Herrera", categoria: "disenador", genero: "dama" }),
  p({ id: 13, marca: "Rasasi", genero: "unisex" }),
  p({ id: 14, marca: "Armaf", imagenUrl: null }),
];

describe("vitrina", () => {
  test("solo perfumes con foto", () => {
    expect(vitrina(catalogo, 20, 1).some((x) => x.imagenUrl === null)).toBe(false);
  });
  test("mezcla tipos y marcas antes de repetir", () => {
    const v = vitrina(catalogo, 4, 7);
    expect(new Set(v.map((x) => x.marca)).size).toBe(4);
  });
  test("no repite perfumes", () => {
    const v = vitrina(catalogo, 13, 3);
    expect(new Set(v.map((x) => x.id)).size).toBe(v.length);
    expect(v.length).toBe(13);
  });
  test("el mismo día sale lo mismo; otro día cambia", () => {
    const hoy = semillaDelDia(new Date(2026, 9, 27));
    expect(vitrina(catalogo, 7, hoy).map((x) => x.id)).toEqual(vitrina(catalogo, 7, hoy).map((x) => x.id));
    const otros = [1, 2, 3, 4, 5].map((d) => vitrina(catalogo, 7, semillaDelDia(new Date(2026, 9, 27 + d))).map((x) => x.id).join());
    expect(new Set(otros).size).toBeGreaterThan(1);
  });
  test("semilla distinta cada día del año", () => {
    expect(semillaDelDia(new Date(2026, 0, 1))).not.toBe(semillaDelDia(new Date(2026, 0, 2)));
    expect(semillaDelDia(new Date(2026, 0, 1))).not.toBe(semillaDelDia(new Date(2027, 0, 1)));
  });
  test("catálogo sin fotos: vitrina vacía", () => expect(vitrina([p({ id: 1, imagenUrl: null })], 7, 1)).toEqual([]));
  test("muestras por criterio", () => {
    const m = muestras(catalogo, (x) => x.genero === "dama", 3, 5);
    expect(m.map((x) => x.id)).toEqual([12]);
  });
});

describe("sugerencias del buscador", () => {
  test("las notas más comunes y la marca con más perfumes", () => {
    const lista = [
      p({ id: 1, notas: [nota("Vainilla", "Dulce"), nota("ámbar", "Ámbar y cuero")] }),
      p({ id: 2, notas: [nota("vainilla", "Dulce"), nota("cítrico", "Fresco")] }),
      p({ id: 3, marca: "Versace", notas: [nota("vainilla", "Dulce"), nota("ámbar", "Ámbar y cuero")] }),
    ];
    expect(sugerenciasDeBusqueda(lista, 4)).toEqual(["vainilla", "ámbar", "cítrico", "Lattafa"]);
  });
  test("sin notas, al menos la marca", () => expect(sugerenciasDeBusqueda([p({ id: 1 })], 4)).toEqual(["Lattafa"]));
});

describe("filtros activos", () => {
  const f = { ...SIN_FILTROS, genero: "dama", categoria: "arabes" as const, aromas: ["dulce", "floral"], texto: " vainilla " };
  test("uno por filtro, con su nombre", () =>
    expect(filtrosActivos(f).map((x) => x.etiqueta)).toEqual(["Dama", "Árabes", "Dulce", "Floral", "“vainilla”"]));
  test("quitar uno deja los demás", () => {
    const chips = filtrosActivos(f);
    expect(quitarFiltro(f, chips[2]!).aromas).toEqual(["floral"]);
    expect(quitarFiltro(f, chips[0]!).genero).toBeNull();
    expect(quitarFiltro(f, chips[4]!).texto).toBe("");
    expect(quitarFiltro(f, chips[1]!)).toMatchObject({ categoria: null, genero: "dama" });
  });
  test("sin filtros no hay chips", () => expect(filtrosActivos(SIN_FILTROS)).toEqual([]));
});

describe("vitrina que rota", () => {
  const muchos = Array.from({ length: 12 }, (_, i) => p({ id: i + 1, marca: `M${i % 5}` }));

  test("arranca con 7 y el resto en fila, sin repetir", () => {
    const r = iniciarRotacion(muchos, 7, 3);
    expect(r.mostrados).toHaveLength(7);
    expect(r.cola).toHaveLength(5);
    expect(new Set([...r.mostrados, ...r.cola]).size).toBe(12);
  });

  test("nunca muestra el mismo perfume dos veces a la vez", () => {
    let r = iniciarRotacion(muchos, 7, 3);
    for (let i = 0; i < 40; i++) {
      const c = siguienteCambio(r)!;
      r = c.rotacion;
      expect(new Set(r.mostrados).size).toBe(7);
      expect(r.mostrados[c.lugar]).toBe(c.entra);
    }
  });

  test("todos pasan por la vitrina antes de repetir", () => {
    let r = iniciarRotacion(muchos, 7, 3);
    const vistos = new Set(r.mostrados);
    for (let i = 0; i < 5; i++) {
      const c = siguienteCambio(r)!;
      vistos.add(c.entra);
      r = c.rotacion;
    }
    expect(vistos.size).toBe(12);
  });

  test("cambia lugares salteados, no en fila", () => {
    let r = iniciarRotacion(muchos, 7, 3);
    const lugares: number[] = [];
    for (let i = 0; i < 7; i++) {
      const c = siguienteCambio(r)!;
      lugares.push(c.lugar);
      r = c.rotacion;
    }
    expect(lugares).toEqual([2, 5, 0, 4, 1, 6, 3]);
  });

  test("con pocos perfumes no rota", () => {
    expect(siguienteCambio(iniciarRotacion(muchos.slice(0, 5), 7, 3))).toBeNull();
  });
});

describe("protagonistas (los perfumes que pasan por la portada)", () => {
  const conPiezas = (id: number, piezas: number | null, extra: Partial<PerfumePublico> = {}) =>
    p({ id, presentaciones: [{ id, ml: 100, precio: 1000, piezas }], ...extra });
  const mixto = [
    ...Array.from({ length: 8 }, (_, i) => conPiezas(i + 1, i + 1)),
    ...Array.from({ length: 12 }, (_, i) => conPiezas(i + 20, null)),
    conPiezas(40, 0),
  ];

  test("salen perfumes haya o no en mano (variedad), sin inventar disponibilidad", () => {
    const lista = protagonistas(mixto, 5, 18, {});
    expect(lista).toHaveLength(18);
    expect(lista.some((x) => hayExistencia(x))).toBe(true);
    expect(lista.some((x) => !hayExistencia(x))).toBe(true);
  });
  test("no pasa del tope", () => {
    const muchos = Array.from({ length: 30 }, (_, i) => conPiezas(i + 1, 3));
    expect(protagonistas(muchos, 5, 18, {})).toHaveLength(18);
    expect(protagonistas(muchos, 5, 4, {})).toHaveLength(4);
  });
  test("los que tienen imagen de explosión van primero", () => {
    const lista = protagonistas(mixto, 5, 18, { 25: "a", 3: "b" });
    expect(lista.slice(0, 2).map((x) => x.id).sort((a, b) => a - b)).toEqual([3, 25]);
    expect(new Set(lista.map((x) => x.id)).size).toBe(18);
  });
  test("sin estuches, sin perfumes sin precio, sin foto ni solo decant", () => {
    const lista = protagonistas(
      [
        conPiezas(1, 3, { nombre: "Asad Estuche 3 piezas" }),
        p({ id: 3, presentaciones: [] }),
        conPiezas(4, 3, { imagenUrl: null }),
        conPiezas(5, 3, { soloDecant: true }),
        conPiezas(6, null, { nombre: "Asad" }),
      ],
      5,
      18,
      {},
    );
    expect(lista.map((x) => x.id)).toEqual([6]);
  });
  test("el mismo día sale el mismo orden; otro día cambia", () => {
    const hoy = semillaDelDia(new Date(2026, 11, 19));
    expect(protagonistas(mixto, hoy).map((x) => x.id)).toEqual(protagonistas(mixto, hoy).map((x) => x.id));
    const dias = [0, 1, 2, 3, 4].map((d) => protagonistas(mixto, hoy + d, 8, {}).map((x) => x.id).join());
    expect(new Set(dias).size).toBeGreaterThan(1);
  });
  test("catálogo vacío: lista vacía", () => {
    expect(protagonistas([], 1)).toEqual([]);
  });
});

describe("imagen de explosión del perfume", () => {
  test("solo los que la tienen, con su archivo", () => {
    expect(explosionDe(p({ id: 18 }), { 18: "yara" })).toBe("/assets/img/explosiones/yara.webp");
    expect(explosionDe(p({ id: 7 }), { 18: "yara" })).toBeNull();
  });
  test("cada imagen de EXPLOSIONES existe en publico/assets/img/explosiones", async () => {
    const { existsSync } = await import("node:fs");
    for (const archivo of Object.values(EXPLOSIONES)) expect(existsSync(`publico/assets/img/explosiones/${archivo}.webp`), archivo).toBe(true);
  });
});

describe("notas con foto (las que estallan alrededor del frasco)", () => {
  const conNotas = (...notas: string[]) => p({ id: 1, notas: notas.map((n) => nota(n, null)) });
  test("la clave es el nombre sin acentos ni espacios (el nombre del archivo)", () => {
    expect(claveDeNota("Ámbar")).toBe("ambar");
    expect(claveDeNota("flor blanca")).toBe("flor-blanca");
    expect(claveDeNota("Cítrico")).toBe("citrico");
  });
  test("solo salen las notas que tienen foto, en su orden y sin repetir", () => {
    const perfume = conNotas("amaderado", "ámbar", "vainilla", "Vainilla");
    expect(notasConFoto(perfume, ["vainilla", "amaderado"])).toEqual(["amaderado", "vainilla"]);
  });
  test("sin notas o sin fotos para sus notas: nada", () => {
    expect(notasConFoto(conNotas())).toEqual([]);
    expect(notasConFoto(conNotas("cacao", "tabaco"), ["vainilla"])).toEqual([]);
  });
  test("la lista de fotos usa claves (sin acentos) y no se repite", () => {
    expect(NOTAS_CON_FOTO.every((c) => c === claveDeNota(c))).toBe(true);
    expect(new Set(NOTAS_CON_FOTO).size).toBe(NOTAS_CON_FOTO.length);
  });
});

test("cada nota de NOTAS_CON_FOTO tiene su archivo en publico/assets/img/notas", async () => {
  const { existsSync } = await import("node:fs");
  for (const clave of NOTAS_CON_FOTO) expect(existsSync(`publico/assets/img/notas/${clave}.webp`), clave).toBe(true);
});
