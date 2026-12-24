import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { PerfumePublico } from "../compartido/tipos";
import { FOTO_DE_INGREDIENTE, FOTOS, fotoDeNota, imagenDeNota, notasConFoto } from "../sitio/negocio/ingredientes";

describe("imagen de cada nota", () => {
  test("ingredientes de la pirámide: solo la foto que los muestra tal cual", () => {
    expect(fotoDeNota("Vainilla Bourbon")).toBe("vainilla");
    expect(fotoDeNota("Raíz de iris")).toBe("iris");
    expect(fotoDeNota("Pimienta rosa")).toBe("pimienta-rosa");
    expect(fotoDeNota("S'mores de fresa")).toBe("smores-de-fresa");
    // solos: sin el hielo, las frambuesas o el limón de las fotos de la portada
    expect(fotoDeNota("Menta")).toBe("menta-fresca");
    expect(fotoDeNota("Durazno")).toBe("durazno-entero");
    expect(fotoDeNota("Naranja")).toBe("naranja");
    // sin foto propia: pendiente, nunca una parecida (las moléculas de laboratorio no tienen)
    for (const n of ["Ambroxan", "Cashmeran", "Hedione", "Clearwood", "Salicilato de amilo"]) expect(fotoDeNota(n), n).toBeNull();
    expect(fotoDeNota("Pimienta")).toBeNull();
    // cada uno con la suya, no con la de otro parecido
    expect(fotoDeNota("Bergamota")).toBe("bergamota");
    expect(fotoDeNota("Mandarina")).toBe("mandarina");
    expect(fotoDeNota("Limón")).toBe("limon");
    expect(fotoDeNota("Jazmín")).toBe("jazmin");
    expect(fotoDeNota("Haba tonka")).toBe("haba-tonka");
    // olíbano e incienso son la misma resina
    expect(fotoDeNota("Olíbano")).toBe(fotoDeNota("Incienso"));
    // la foto de «flor amarilla» es ylang-ylang, y la de «terroso», raíz de vetiver
    expect(fotoDeNota("Ylang-ylang")).toBe("flor-amarilla");
    expect(fotoDeNota("Vetiver")).toBe("terroso");
    expect(fotoDeNota("Coco")).toBe("coco");
  });

  test("notas del catálogo: la misma foto que usa la portada", () => {
    expect(fotoDeNota("dulce")).toBe("macaron");
    expect(fotoDeNota("cítrico")).toBe("citricos");
    expect(fotoDeNota("musgoso")).toBe("musgoso");
    expect(fotoDeNota("flor amarilla")).toBe("flor-amarilla");
  });

  test("toda foto asignada existe en sus dos tamaños", () => {
    for (const foto of Object.values(FOTO_DE_INGREDIENTE)) {
      expect(FOTOS[foto], foto).toBeDefined();
      expect(existsSync(`publico/assets/img/ingredientes/${foto}-1.webp`), foto).toBe(true);
      expect(existsSync(`publico/assets/img/ingredientes/${foto}-1-m.webp`), foto).toBe(true);
    }
  });

  test("una sola imagen por nota, igual en todos los perfumes", () => {
    expect(imagenDeNota("Vainilla")).toEqual(imagenDeNota("vainilla"));
    expect(imagenDeNota("Vainilla")?.src).toBe("/assets/img/ingredientes/vainilla-1.webp");
    expect(imagenDeNota("Ambroxan")).toBeNull();
  });

  test("notas principales: con foto, sin repetir foto y con tope", () => {
    const p = {
      id: 1,
      notas: [
        { nota: "amaderado", familia: "Amaderado" },
        { nota: "madera", familia: "Amaderado" },
        { nota: "tabaco", familia: "Ámbar y cuero" },
        { nota: "nota nueva", familia: "Amaderado" },
        { nota: "vainilla", familia: "Dulce y gourmand" },
      ],
    } as unknown as PerfumePublico;
    expect(notasConFoto(p).map((n) => n.nota)).toEqual(["tabaco", "vainilla", "madera"]);
    expect(notasConFoto(p, 1)).toHaveLength(1);
  });
});
