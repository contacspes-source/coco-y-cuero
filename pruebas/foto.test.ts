import { describe, expect, it } from "vitest";
import { apoyoDelProducto, colocarEnCuadro } from "../sitio/negocio/foto";

/** Lienzo blanco de `ancho` × `alto` con rectángulos de color encima. */
function lienzo(ancho: number, alto: number, rectangulos: { x: number; y: number; w: number; h: number; tono?: number; alfa?: number }[], fondo = 255): Uint8ClampedArray {
  const px = new Uint8ClampedArray(ancho * alto * 4).fill(fondo);
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  for (const r of rectangulos) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const i = (y * ancho + x) * 4;
        px[i] = px[i + 1] = px[i + 2] = r.tono ?? 30;
        px[i + 3] = r.alfa ?? 255;
      }
    }
  }
  return px;
}

describe("apoyoDelProducto: dónde descansa el perfume en su foto", () => {
  it("una caja cortada en línea recta termina donde se corta la foto", () => {
    // caja de x 20–79, de y 10 a 69, en un lienzo de 100 × 100
    const apoyo = apoyoDelProducto(lienzo(100, 100, [{ x: 20, y: 10, w: 60, h: 60 }]), 100, 100);
    expect(apoyo).toEqual({ fin: 0.7, izquierda: 0.2, derecha: 0.8 });
  });

  it("con caja y frasco a distinta altura, el piso es el del que baja más", () => {
    const px = lienzo(100, 100, [
      { x: 10, y: 10, w: 40, h: 60 }, // caja: acaba en y 69
      { x: 55, y: 30, w: 30, h: 50 }, // frasco: acaba en y 79
    ]);
    const apoyo = apoyoDelProducto(px, 100, 100)!;
    expect(apoyo.fin).toBe(0.8);
    // la caja queda 10 % arriba del piso: no se apoya, la sombra va solo bajo el frasco
    expect(apoyo.izquierda).toBe(0.55);
    expect(apoyo.derecha).toBe(0.85);
  });

  it("lo que acaba casi al ras del piso también cuenta como apoyado", () => {
    const px = lienzo(100, 100, [
      { x: 10, y: 10, w: 40, h: 66 }, // acaba en y 75
      { x: 55, y: 30, w: 30, h: 50 }, // acaba en y 79
    ]);
    const apoyo = apoyoDelProducto(px, 100, 100)!;
    expect(apoyo.izquierda).toBe(0.1);
    expect(apoyo.derecha).toBe(0.85);
  });

  it("el blanco sucio de un JPG sigue siendo fondo", () => {
    const px = lienzo(100, 100, [{ x: 30, y: 20, w: 40, h: 50 }], 244);
    expect(apoyoDelProducto(px, 100, 100)?.fin).toBe(0.7);
  });

  it("el fondo transparente también es fondo", () => {
    const px = lienzo(100, 100, [{ x: 0, y: 0, w: 100, h: 100, tono: 0, alfa: 0 }, { x: 30, y: 20, w: 40, h: 50 }]);
    expect(apoyoDelProducto(px, 100, 100)).toEqual({ fin: 0.7, izquierda: 0.3, derecha: 0.7 });
  });

  it("una foto en blanco o con una mota no tiene producto", () => {
    expect(apoyoDelProducto(lienzo(100, 100, []), 100, 100)).toBeNull();
    expect(apoyoDelProducto(lienzo(100, 100, [{ x: 50, y: 50, w: 3, h: 3 }]), 100, 100)).toBeNull();
  });

  it("una foto a sangre (sin fondo blanco) no se mueve", () => {
    expect(apoyoDelProducto(lienzo(100, 100, [{ x: 0, y: 0, w: 100, h: 100, tono: 120 }]), 100, 100)).toBeNull();
  });

  it("no truena con medidas que no cuadran", () => {
    expect(apoyoDelProducto(new Uint8ClampedArray(8), 100, 100)).toBeNull();
    expect(apoyoDelProducto(new Uint8ClampedArray(0), 0, 0)).toBeNull();
  });
});

describe("colocarEnCuadro: cuánto baja la foto y dónde va la sombra", () => {
  const apoyo = { fin: 0.7, izquierda: 0.2, derecha: 0.8 };

  it("foto cuadrada en cuadro cuadrado: baja lo que le sobra de blanco", () => {
    const lugar = colocarEnCuadro(apoyo, 600, 600, 200, 200)!;
    expect(lugar.baja).toBeCloseTo(0.3);
    expect(lugar.sombraDesde).toBeCloseTo(0.2);
    expect(lugar.sombraAncho).toBeCloseTo(0.6);
  });

  it("foto cuadrada en cuadro ancho (detalle en teléfono): la sombra sigue bajo el producto", () => {
    // la foto se ve de 200 × 200 centrada en 400 × 200
    const lugar = colocarEnCuadro(apoyo, 600, 600, 400, 200)!;
    expect(lugar.baja).toBeCloseTo(0.3);
    expect(lugar.sombraDesde).toBeCloseTo(0.35);
    expect(lugar.sombraAncho).toBeCloseTo(0.3);
  });

  it("foto apaisada en cuadro cuadrado: cuenta el hueco de arriba y abajo", () => {
    // 600 × 300 se ve de 200 × 100, con 50 de hueco arriba y abajo
    const lugar = colocarEnCuadro(apoyo, 600, 300, 200, 200)!;
    expect(lugar.baja).toBeCloseTo(0.4);
  });

  it("un producto que ya llega hasta abajo no se mueve", () => {
    expect(colocarEnCuadro({ ...apoyo, fin: 1 }, 600, 600, 200, 200)!.baja).toBe(0);
  });

  it("sin tamaño no hay dónde colocar", () => {
    expect(colocarEnCuadro(apoyo, 0, 600, 200, 200)).toBeNull();
    expect(colocarEnCuadro(apoyo, 600, 600, 0, 0)).toBeNull();
  });
});
