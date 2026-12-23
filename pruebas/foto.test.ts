import { describe, expect, it } from "vitest";
import { apoyoDelProducto, cajaDelProducto, colocarEnCuadro, encuadrar, siluetaDelProducto, type ZonaDelFrasco } from "../sitio/negocio/foto";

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

describe("caja del producto", () => {
  it("encierra el producto e ignora una mota suelta", () => {
    const px = lienzo(100, 100, [
      { x: 30, y: 20, w: 40, h: 70 },
      { x: 2, y: 2, w: 1, h: 1 },
    ]);
    expect(cajaDelProducto(px, 100, 100)).toEqual({ arriba: 0.2, abajo: 0.9, izquierda: 0.3, derecha: 0.7 });
  });
  it("sin producto: null", () => {
    expect(cajaDelProducto(lienzo(50, 50, []), 50, 50)).toBeNull();
  });
  it("en una foto ya recortada, la tapa blanca opaca cuenta como frasco", () => {
    // tapa blanca (y 10-30) sobre un frasco oscuro (y 30-90); fuera, transparente
    const px = lienzo(100, 100, [
      { x: 40, y: 10, w: 20, h: 20, tono: 250 },
      { x: 30, y: 30, w: 40, h: 60 },
    ]);
    for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) {
      const dentro = (x >= 40 && x < 60 && y >= 10 && y < 30) || (x >= 30 && x < 70 && y >= 30 && y < 90);
      if (!dentro) px[(y * 100 + x) * 4 + 3] = 0;
    }
    expect(cajaDelProducto(px, 100, 100)?.arriba).toBe(0.1);
  });
});

describe("silueta del producto en tiras", () => {
  it("cada tira dice de dónde a dónde llega; las vacías no salen", () => {
    const px = lienzo(100, 100, []);
    for (let i = 3; i < px.length; i += 4) px[i] = 0;
    const pinta = (x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px[(y * 100 + x) * 4 + 3] = 255;
    };
    pinta(25, 50, 20, 90); // caja alta
    pinta(50, 75, 60, 90); // frasco bajo
    expect(siluetaDelProducto(px, 100, 100, 4)).toEqual([
      { izquierda: 0.25, derecha: 0.5, arriba: 0.2, abajo: 0.9 },
      { izquierda: 0.5, derecha: 0.75, arriba: 0.6, abajo: 0.9 },
    ]);
  });
});

describe("encuadrar el frasco en la portada", () => {
  const zona: ZonaDelFrasco = { izquierda: 220, derecha: 610, piso: 550, eje: 372, anchoMaximo: 390, altoMaximo: 420, areaMaxima: 117_000 };
  const foto = (izquierda: number, derecha: number, arriba: number, abajo: number) => ({ caja: { izquierda, derecha, arriba, abajo }, ancho: 1000, alto: 1000 });
  it("uno alto llega al alto máximo y descansa en el piso", () => {
    const { producto } = encuadrar(foto(0.4, 0.6, 0.05, 0.95), zona)!;
    expect(producto.alto).toBeCloseTo(420);
    expect(producto.y + producto.alto).toBeCloseTo(550);
    expect(producto.x + producto.ancho / 2).toBeCloseTo(372);
  });
  it("uno bajo y ancho crece hasta el ancho que hay y sube un poco", () => {
    const { producto } = encuadrar(foto(0.05, 0.95, 0.3, 0.75), zona)!;
    expect(producto.ancho).toBeCloseTo(390);
    expect(producto.y + producto.alto).toBeLessThan(550);
  });
  it("una caja cuadrada no se come la escena", () => {
    const { producto } = encuadrar(foto(0.05, 0.95, 0.05, 0.95), zona)!;
    expect(producto.ancho * producto.alto).toBeLessThanOrEqual(117_000 + 1);
  });
  it("nunca se sale de su zona, aunque la foto venga descentrada", () => {
    for (const f of [foto(0, 0.6, 0.2, 0.9), foto(0.5, 1, 0.1, 1), foto(0.1, 0.95, 0.4, 0.8)]) {
      const { producto } = encuadrar(f, zona)!;
      expect(producto.x).toBeGreaterThanOrEqual(220 - 1e-6);
      expect(producto.x + producto.ancho).toBeLessThanOrEqual(610 + 1e-6);
    }
  });
  it("sin espacio o sin producto: null", () => {
    expect(encuadrar(foto(0.4, 0.4, 0, 1), zona)).toBeNull();
    expect(encuadrar(foto(0.1, 0.9, 0, 1), { ...zona, derecha: 200 })).toBeNull();
  });
});
