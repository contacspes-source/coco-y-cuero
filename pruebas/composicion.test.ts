import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { PerfumePublico } from "../compartido/tipos";
import { slug } from "../compartido/texto";
import { componer, GUIONES, type EscenaMedida, type Pieza, type Rect } from "../sitio/negocio/composicion";
import { ESPECIALES, FOTOS, fuentesDeIngrediente, INGREDIENTE_DE, ingredientesDe, LADOS, luzDe } from "../sitio/negocio/ingredientes";

function perfume(id: number, ...notas: string[]): PerfumePublico {
  return {
    id,
    marca: "Marca",
    nombre: `Perfume ${id}`,
    tipo: "EDP",
    genero: "unisex",
    categoria: "arabes",
    imagenUrl: "assets/img/p.jpg",
    descripcion: null,
    presentaciones: [{ id, ml: 100, precio: 1000 }],
    notas: notas.map((nota) => ({ nota, familia: null })),
  };
}

const encima = (a: Rect, b: Rect) => {
  const w = Math.min(a.x + a.ancho, b.x + b.ancho) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.alto, b.y + b.alto) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};
const area = (r: Rect) => r.ancho * r.alto;

// frascos de formas muy distintas, en computadora (ficha a la izquierda) y teléfono (ficha abajo)
const computadora = (frasco: Rect): EscenaMedida => ({
  ancho: 620,
  alto: 570,
  frasco,
  evitar: [
    { x: -20, y: 255, ancho: 224, alto: 315 },
    { x: 440, y: 0, ancho: 180, alto: 44 },
  ],
});
const enTelefono = (frasco: Rect): EscenaMedida => ({
  ancho: 350,
  alto: 364,
  frasco,
  evitar: [
    { x: 0, y: 396, ancho: 350, alto: 110 },
    { x: 180, y: 0, ancho: 170, alto: 44 },
  ],
});
const ESCENAS: Record<string, EscenaMedida> = {
  "computadora, frasco alto": computadora({ x: 325, y: 130, ancho: 95, alto: 420 }),
  "computadora, caja cuadrada": computadora({ x: 230, y: 208, ancho: 342, alto: 342 }),
  "computadora, frasco bajo y ancho": computadora({ x: 222, y: 290, ancho: 388, alto: 205 }),
  "computadora, frasco chico": computadora({ x: 320, y: 380, ancho: 110, alto: 150 }),
  "teléfono, frasco alto": enTelefono({ x: 145, y: 90, ancho: 60, alto: 262 }),
  "teléfono, caja cuadrada": enTelefono({ x: 62, y: 126, ancho: 226, alto: 226 }),
  "teléfono, frasco bajo y ancho": enTelefono({ x: 42, y: 170, ancho: 266, alto: 140 }),
};
const CINCO = [
  { clave: "a", aspecto: 1 },
  { clave: "b", aspecto: 0.6 },
  { clave: "c", aspecto: 1.25 },
  { clave: "d", aspecto: 0.8 },
  { clave: "e", aspecto: 1 },
];

describe("motor de composición", () => {
  for (const [nombre, escena] of Object.entries(ESCENAS)) {
    test(`${nombre}: nada tapa el frasco, la ficha, los botones ni otro ingrediente`, () => {
      for (let semilla = 1; semilla <= 25; semilla++) {
        for (const cuantos of [1, 2, 3, 4, 5]) {
          const piezas = componer(CINCO.slice(0, cuantos), escena, semilla);
          expect(piezas.length).toBeGreaterThanOrEqual(Math.min(cuantos, 3));
          piezas.forEach((p, i) => {
            const tapado = encima(p, escena.frasco) / area(p);
            expect(tapado).toBeLessThanOrEqual(p.plano === "lejos" ? 0.2 + 1e-6 : 0);
            for (const r of escena.evitar) expect(encima(p, r)).toBe(0);
            for (const otra of piezas.slice(i + 1)) expect(encima(p, otra)).toBe(0);
            expect(p.x).toBeGreaterThanOrEqual(0);
            expect(p.y).toBeGreaterThanOrEqual(0);
            expect(p.x + p.ancho).toBeLessThanOrEqual(escena.ancho + 1e-6);
            expect(p.y + p.alto).toBeLessThan(escena.frasco.y + escena.frasco.alto);
          });
        }
      }
    });
  }
  test("la primera es la protagonista y está al frente; las últimas, lejos", () => {
    const piezas = componer(CINCO, ESCENAS["computadora, frasco alto"]!, 7);
    expect(piezas.map((p) => p.plano)).toEqual(["cerca", "medio", "medio", "lejos", "lejos"]);
    for (const p of piezas.slice(1)) expect(area(p)).toBeLessThan(area(piezas[0]!));
  });
  test("ningún ingrediente le gana en tamaño al frasco", () => {
    for (const escena of Object.values(ESCENAS)) {
      if (area(escena.frasco) < 20_000) continue;
      for (const p of componer(CINCO, escena, 3)) expect(area(p)).toBeLessThan(area(escena.frasco) * 0.62);
    }
  });
  test("el mismo perfume sale siempre igual; perfumes distintos, distinto", () => {
    const escena = ESCENAS["computadora, caja cuadrada"]!;
    const firma = (ps: Pieza[]) => ps.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" ");
    expect(firma(componer(CINCO, escena, 9))).toBe(firma(componer(CINCO, escena, 9)));
    const distintas = new Set(Array.from({ length: 20 }, (_, i) => firma(componer(CINCO, escena, i + 1))));
    expect(distintas.size).toBeGreaterThanOrEqual(3);
  });
  test("con la silueta, el hueco sobre un frasco bajo junto a su caja sí se puede usar", () => {
    const escena = computadora({ x: 222, y: 150, ancho: 388, alto: 400 });
    const silueta = [
      { x: 222, y: 150, ancho: 194, alto: 400 },
      { x: 416, y: 400, ancho: 194, alto: 150 },
    ];
    const piezas = componer(CINCO.slice(0, 3), { ...escena, silueta }, 4);
    expect(piezas).toHaveLength(3);
    for (const p of piezas) for (const t of silueta) expect(encima(p, t)).toBe(0);
  });
  test("una composición especial fija el reparto", () => {
    const escena = ESCENAS["computadora, frasco alto"]!;
    const lado = (espejo: boolean) => componer(CINCO.slice(0, 1), { ...escena, evitar: [] }, 1, { guion: "abrazo", espejo })[0]!;
    expect(GUIONES.abrazo[0]).toBeGreaterThan(0);
    expect(lado(false).x).toBeGreaterThan(escena.frasco.x);
    expect(lado(true).x).toBeLessThan(escena.frasco.x);
  });
  test("junto a una caja grande van menos ingredientes que junto a un frasco delgado", () => {
    expect(componer(CINCO, ESCENAS["computadora, frasco alto"]!, 5)).toHaveLength(5);
    expect(componer(CINCO, ESCENAS["computadora, caja cuadrada"]!, 5).length).toBeLessThan(5);
  });
  test("sin ingredientes o sin espacio: nada", () => {
    expect(componer([], ESCENAS["teléfono, frasco alto"]!, 1)).toEqual([]);
    expect(componer(CINCO, { ancho: 0, alto: 0, frasco: { x: 0, y: 0, ancho: 0, alto: 0 }, evitar: [] }, 1)).toEqual([]);
    const lleno = { x: 0, y: 0, ancho: 300, alto: 300 };
    expect(componer(CINCO.slice(0, 3), { ancho: 300, alto: 300, frasco: lleno, evitar: [lleno] }, 1)).toEqual([]);
  });
});

describe("ingredientes de un perfume", () => {
  const bases = (p: PerfumePublico, tope?: number, especiales = {}) => ingredientesDe(p, tope, especiales).map((x) => x.clave.replace(/-\d+$/, ""));
  test("lo característico va antes que lo que tiene medio catálogo", () => {
    expect(bases(perfume(900, "amaderado", "dulce", "tabaco", "vainilla"))).toEqual(["tabaco", "vainilla", "sandalo", "macaron"]);
  });
  test("dos notas con la misma foto dan un solo ingrediente", () => {
    expect(bases(perfume(900, "amaderado", "madera", "ámbar", "oriental"))).toEqual(["ambar", "sandalo"]);
  });
  test("una nota sin foto no se sustituye por otra cosa", () => {
    expect(ingredientesDe(perfume(900, "musgoso", "café", "nota nueva"))).toEqual([]);
    expect(ingredientesDe(perfume(900))).toEqual([]);
  });
  test("respeta el tope", () => {
    expect(ingredientesDe(perfume(900, "cítrico", "vainilla", "canela", "cuero", "iris", "floral"), 4)).toHaveLength(4);
  });
  test("lo elegido a mano va primero, pero solo si es nota del perfume", () => {
    const especiales = { 900: { ingredientes: ["durazno", "tabaco", "vainilla"] } };
    expect(bases(perfume(900, "tabaco", "vainilla", "frutal"), 5, especiales)).toEqual(["durazno", "tabaco", "vainilla"]);
    expect(bases(perfume(900, "vainilla"), 5, especiales)).toEqual(["vainilla"]);
  });
  test("la luz sale del protagonista; sin ingredientes, la de siempre", () => {
    expect(luzDe(perfume(900, "lavanda"))).not.toBe(luzDe(perfume(900, "acuático")));
    expect(luzDe(perfume(900))).toBe("#ecdcc6");
  });
});

describe("fotos de ingredientes (estándar de calidad)", () => {
  /** Tamaño y transparencia, del encabezado de un webp extendido (VP8X). */
  function leer(ruta: string) {
    const b = readFileSync(ruta);
    expect(b.toString("latin1", 8, 16), ruta).toBe("WEBPVP8X");
    return { ancho: b.readUIntLE(24, 3) + 1, alto: b.readUIntLE(27, 3) + 1, transparente: (b[20]! & 0x10) !== 0, bytes: b.length };
  }
  for (const [foto, { tomas }] of Object.entries(FOTOS)) {
    test(`${foto}: transparente, del tamaño estándar, ligera y con su proporción`, () => {
      tomas.forEach((aspecto, i) => {
        const clave = `${foto}-${i + 1}`;
        const grande = leer(`publico/assets/img/ingredientes/${clave}.webp`);
        const chica = leer(`publico/assets/img/ingredientes/${clave}-m.webp`);
        expect(grande.transparente && chica.transparente).toBe(true);
        expect(Math.max(grande.ancho, grande.alto)).toBe(LADOS.grande);
        expect(Math.max(chica.ancho, chica.alto)).toBe(LADOS.chica);
        expect(Math.abs(grande.ancho / grande.alto - aspecto)).toBeLessThan(0.01);
        expect(grande.bytes).toBeLessThan(70_000);
        expect(chica.bytes).toBeLessThan(25_000);
      });
    });
  }
  test("cada nota apunta a una foto que existe, y las claves van sin acentos", () => {
    for (const [nota, { foto, peso }] of Object.entries(INGREDIENTE_DE)) {
      expect(FOTOS[foto], nota).toBeDefined();
      expect(nota).toBe(slug(nota));
      expect(peso).toBeGreaterThan(0);
    }
    for (const e of Object.values(ESPECIALES)) for (const f of e.ingredientes ?? []) expect(FOTOS[f], f).toBeDefined();
  });
  test("ofrece los dos tamaños para que el navegador elija", () => {
    expect(fuentesDeIngrediente("vainilla-1").srcset).toBe("/assets/img/ingredientes/vainilla-1-m.webp 320w, /assets/img/ingredientes/vainilla-1.webp 560w");
    expect(existsSync("publico/assets/img/ingredientes/vainilla-1-m.webp")).toBe(true);
  });
});
