import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { fotoMejorada, fotosMejoradas, rutaDeSilueta } from "../compartido/fotos-mejoradas";
import { quitarBlancoDeLasOrillas } from "../sitio/negocio/recorte";

/** Foto blanca de 100×100 con rectángulos de un solo tono: [x, y, ancho, alto, tono]. */
function foto(...partes: [number, number, number, number, number][]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  for (const [x0, y0, w, h, tono] of partes)
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) px.fill(tono, (y * 100 + x) * 4, (y * 100 + x) * 4 + 3);
  return px;
}
const alfa = (px: Uint8ClampedArray, x: number, y: number) => px[(y * 100 + x) * 4 + 3];

describe("recorte por color (fotos nuevas, sin silueta)", () => {
  test("quita el fondo blanco y deja el frasco entero", () => {
    const px = foto([30, 30, 40, 60, 60]);
    expect(quitarBlancoDeLasOrillas(px, 100, 100)).toBe(true);
    expect(alfa(px, 5, 5)).toBe(0);
    expect(alfa(px, 50, 50)).toBe(255);
  });

  test("con una tapa casi blanca no recorta: la foto queda intacta", () => {
    const px = foto([30, 30, 40, 60, 60], [40, 15, 20, 15, 242]);
    const antes = px.slice();
    expect(quitarBlancoDeLasOrillas(px, 100, 100)).toBe(false);
    expect(px).toEqual(antes);
  });
});

/** Ancho y alto de un WebP sin pérdida (VP8L). */
function medidas(archivo: string): [number, number] {
  const b = readFileSync(archivo);
  expect(b.toString("latin1", 12, 16)).toBe("VP8L");
  const v = b.readUInt32LE(21);
  return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1];
}

describe("siluetas del catálogo", () => {
  test("la ruta sale del nombre de la foto que se muestra", () => {
    const s = "/assets/img/siluetas/lattafa-asad.webp";
    expect(rutaDeSilueta("https://cocoycuero.com/assets/img/hd/lattafa-asad.webp")).toBe(s);
    expect(rutaDeSilueta("/fotos/lattafa-asad.jpg?v=2")).toBe(s);
  });

  test("todas las fotos restauradas tienen la suya", () => {
    const faltan = fotosMejoradas().filter((f) => !existsSync(`publico${rutaDeSilueta(fotoMejorada(f)!)}`));
    expect(faltan).toEqual([]);
  });

  test("ninguna viene vacía ni con medidas raras", () => {
    const archivos = readdirSync("publico/assets/img/siluetas");
    expect(archivos.length).toBeGreaterThanOrEqual(395);
    for (const a of archivos) {
      const [w, h] = medidas(`publico/assets/img/siluetas/${a}`);
      expect(Math.min(w, h), a).toBeGreaterThan(100);
    }
  });
});
