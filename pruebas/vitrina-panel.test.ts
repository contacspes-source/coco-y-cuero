import { describe, expect, test } from "vitest";
import type { DatosDecants, FrascoDecant } from "../compartido/tipos";
import {
  PREFERENCIAS_VITRINA,
  candidatosVitrina,
  datosQr,
  DESTINOS_TARJETA,
  urlTarjeta,
  decantsDisponibles,
  filtrarVitrina,
  leerPreferenciasVitrina,
  ordenVitrina,
  revolverVitrina,
  listaPreciosDecants,
} from "../panel/negocio/vitrina";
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

const datos: DatosDecants = {
  tamanos: [
    { ml: 5, recargo: 25, costoEnvase: 10, activo: true },
    { ml: 10, recargo: 20, costoEnvase: 12, activo: true },
    { ml: 2, recargo: 30, costoEnvase: 5, activo: false },
  ],
  precios: [{ perfumeId: 1, ml: 10, precio: 199 }],
  frascos: [frasco(10), frasco(50, { mlRestante: 7 })],
};

const khamrah = perfume({ id: 1, marca: "Lattafa", nombre: "Khamrah", imagenUrl: "assets/img/k.jpg", publicado: true, presentaciones: [{ id: 10, ml: 100, precioVenta: 1000, costo: 600 }] });
const sauvage = perfume({
  id: 2,
  marca: "Dior",
  nombre: "Sauvage",
  imagenUrl: "assets/img/s.jpg",
  publicado: true,
  presentaciones: [
    { id: 20, ml: 60, precioVenta: 2500, costo: 1800 },
    { id: 21, ml: 100, precioVenta: 3200, costo: 2400 },
  ],
});
const sinFoto = perfume({ id: 3, marca: "Armaf", nombre: "Club", imagenUrl: null, publicado: true });
const ocultoSinFrasco = perfume({ id: 4, marca: "Afnan", nombre: "9pm", imagenUrl: "assets/img/a.jpg", publicado: false });
const coleccion = perfume({ id: 5, marca: "Creed", nombre: "Aventus", imagenUrl: "assets/img/c.jpg", publicado: false, presentaciones: [{ id: 50, ml: 100, precioVenta: 6000, costo: 4000 }] });
const perfumes = [khamrah, sauvage, sinFoto, ocultoSinFrasco, coleccion];

describe("qué perfumes salen en la vitrina", () => {
  test("con foto y publicados, o con frasco abierto aunque no estén publicados", () => {
    const ids = candidatosVitrina(perfumes, datos).map((c) => c.perfumeId);
    expect(ids.sort()).toEqual([1, 2, 5]);
  });

  test("precios de decants: el fijo si existe, si no el sugerido; solo tamaños activos", () => {
    expect(decantsDisponibles(khamrah, datos)).toEqual([
      { ml: 5, precio: 60 }, // 1000/100*5*1.25 = 62.5 → decenas
      { ml: 10, precio: 199 },
    ]);
  });

  test("si al frasco ya no le alcanza para 10 ml, solo ofrece 5 ml", () => {
    expect(decantsDisponibles(coleccion, datos).map((d) => d.ml)).toEqual([5]);
  });

  test("frasco sin medir siempre ofrece todos los tamaños", () => {
    const d = { ...datos, frascos: [frasco(50, { mlRestante: 0, sinMedir: true })] };
    expect(decantsDisponibles(coleccion, d).map((x) => x.ml)).toEqual([5, 10]);
  });

  test("la botella que se muestra es la más grande; los de colección no muestran botella", () => {
    const c = candidatosVitrina(perfumes, datos);
    expect(c.find((x) => x.perfumeId === 2)!.frasco).toEqual({ ml: 100, precio: 3200 });
    expect(c.find((x) => x.perfumeId === 5)!.frasco).toBeNull();
  });

  test("nombre de categoría", () => {
    const c = candidatosVitrina([khamrah], datos, [{ id: khamrah.categoriaId, clave: "arabes", nombre: "Árabes" }]);
    expect(c[0]!.categoria).toBe("Árabes");
  });
});

describe("filtro y orden", () => {
  const c = candidatosVitrina(perfumes, datos);

  test("con decants hoy deja solo los que tienen frasco abierto", () => {
    expect(filtrarVitrina(c, { filtro: "decants", elegidos: [] }).map((x) => x.perfumeId).sort()).toEqual([1, 5]);
  });

  test("elegidos; si no elegiste ninguno pasan todos", () => {
    expect(filtrarVitrina(c, { filtro: "elegidos", elegidos: [2] }).map((x) => x.perfumeId)).toEqual([2]);
    expect(filtrarVitrina(c, { filtro: "elegidos", elegidos: [] })).toHaveLength(3);
  });

  test("revolver no pierde ni repite perfumes y es repetible con la misma semilla", () => {
    const lista = Array.from({ length: 30 }, (_, i) => ({ id: i, marca: ["A", "B", "C"][i % 3]! }));
    const a = revolverVitrina(lista, 7);
    expect(a.map((x) => x.id).sort((p, q) => p - q)).toEqual(lista.map((x) => x.id));
    expect(revolverVitrina(lista, 7)).toEqual(a);
  });

  test("evita dos de la misma marca seguidos cuando se puede", () => {
    const lista = [...Array.from({ length: 5 }, (_, i) => ({ id: i, marca: "Lattafa" })), ...Array.from({ length: 5 }, (_, i) => ({ id: 10 + i, marca: "Dior" }))];
    for (const semilla of [1, 2, 3, 99, 12345]) {
      const a = revolverVitrina(lista, semilla);
      const seguidos = a.filter((x, i) => i > 0 && a[i - 1]!.marca === x.marca).length;
      expect(seguidos).toBeLessThanOrEqual(1);
    }
  });

  test("sin revolver va por marca y nombre", () => {
    expect(ordenVitrina(c, { ...PREFERENCIAS_VITRINA, revolver: false }, 1).map((x) => x.marca)).toEqual(["Creed", "Dior", "Lattafa"]);
  });
});

describe("preferencias guardadas", () => {
  test("lo que no se entiende vuelve al valor por omisión", () => {
    expect(leerPreferenciasVitrina(null)).toEqual(PREFERENCIAS_VITRINA);
    expect(leerPreferenciasVitrina({ filtro: "raro", segundos: 1, elegidos: [1, "x", -2, 3], precios: false })).toEqual({
      ...PREFERENCIAS_VITRINA,
      elegidos: [1, 3],
      precios: false,
    });
  });
});

describe("QR", () => {
  test("sitio, WhatsApp con mensaje e Instagram", () => {
    expect(datosQr("sitio").url).toBe("https://cocoycuero.com");
    expect(datosQr("whatsapp").url).toMatch(/^https:\/\/wa\.me\/525654454067\?text=/);
    expect(datosQr("instagram").texto).toBe("@cocoycuero");
  });

  test("Facebook y la tarjeta con los 4 códigos", () => {
    expect(datosQr("facebook").url).toBe("https://facebook.com/cocoycuero");
    expect(urlTarjeta("whatsapp")).toBe("https://wa.me/525654454067");
    expect(urlTarjeta("instagram")).toBe("https://instagram.com/cocoycuero");
    expect(DESTINOS_TARJETA.map((d) => datosQr(d).corto)).toEqual(["Catálogo", "WhatsApp", "Instagram", "Facebook"]);
  });
});

describe("lista de precios de decants", () => {
  test("solo los que tienen frasco abierto, con precio y ml que quedan", () => {
    const filas = listaPreciosDecants(perfumes, datos);
    expect(filas.map((f) => f.nombre)).toEqual(["Aventus", "Khamrah"]);
    expect(filas[1]).toMatchObject({ quedan: 40, decants: [{ ml: 5, precio: 60 }, { ml: 10, precio: 199 }] });
  });

  test("busca por marca o nombre sin acentos y con varias palabras", () => {
    expect(listaPreciosDecants(perfumes, datos, "lattafa khám").map((f) => f.perfumeId)).toEqual([1]);
    expect(listaPreciosDecants(perfumes, datos, "dior")).toEqual([]);
  });

  test("frasco sin medir no dice cuántos ml quedan", () => {
    const d = { ...datos, frascos: [frasco(50, { sinMedir: true })] };
    expect(listaPreciosDecants(perfumes, d)[0]!.quedan).toBeNull();
  });
});
