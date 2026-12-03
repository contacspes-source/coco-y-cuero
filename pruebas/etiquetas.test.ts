import { describe, expect, test } from "vitest";
import type { Bitmap, ImpresoraEtiquetas, PasoDeImpresion } from "../panel/datos/contratos";
import {
  ANCHO_CABEZA,
  NIIMBOT,
  ServicioEtiquetas,
  bitmapParaImprimir,
  empacarRenglon,
  girar90,
  medidasEtiqueta,
  paquete,
  tamanoEtiqueta,
  textoDeEtiqueta,
  trabajoNiimbot,
} from "../panel/negocio/etiquetas";

describe("texto de la etiqueta: nombre, ml y fecha", () => {
  test("fecha en hora de México", () => {
    // 1 AM UTC del lunes 30 = domingo 29 en México
    expect(textoDeEtiqueta({ nombre: "  Khamrah   Qahwa ", ml: 5 }, new Date("2026-11-30T01:00:00Z"))).toEqual({
      nombre: "Khamrah Qahwa",
      detalle: "5 ml · 29/11/2026",
    });
  });
});

describe("medidas", () => {
  test("40 × 12 mm = 320 × 96 puntos; nunca más alto que la cabeza", () => {
    expect(medidasEtiqueta(tamanoEtiqueta("40x12"))).toEqual({ ancho: 320, alto: 96 });
    expect(medidasEtiqueta(tamanoEtiqueta("30x15")).alto).toBe(ANCHO_CABEZA);
    expect(tamanoEtiqueta("no-existe").clave).toBe("40x12");
  });

  test("2×1 de la tienda: 51 × 25 mm completos, sin el tope de la D11", () => {
    const t = tamanoEtiqueta("51x25");
    expect(t.tienda).toBe(true);
    expect(medidasEtiqueta(t)).toEqual({ ancho: 408, alto: 200 });
  });
});

describe("protocolo Niimbot", () => {
  test("paquete: 55 55 tipo largo datos xor AA AA", () => {
    expect([...paquete(0x21, [3])]).toEqual([0x55, 0x55, 0x21, 0x01, 0x03, 0x21 ^ 0x01 ^ 0x03, 0xaa, 0xaa]);
  });

  test("renglón empacado, primer punto en el bit alto", () => {
    const b: Bitmap = { ancho: 10, alto: 1, pixeles: Uint8Array.from([1, 0, 0, 0, 0, 0, 0, 1, 1, 0]) };
    expect([...empacarRenglon(b, 0)]).toEqual([0b10000001, 0b10000000]);
  });

  test("girar 90°: lo que era el renglón de arriba queda a la derecha", () => {
    // 3 de ancho × 2 de alto; punto en (0,0)
    const b: Bitmap = { ancho: 3, alto: 2, pixeles: Uint8Array.from([1, 0, 0, 0, 0, 0]) };
    const g = girar90(b);
    expect(g.ancho).toBe(2);
    expect(g.alto).toBe(3);
    expect([...g.pixeles]).toEqual([0, 1, 0, 0, 0, 0]);
  });

  test("trabajo completo para una etiqueta de 40 × 12", () => {
    const acostado: Bitmap = { ancho: 320, alto: 96, pixeles: new Uint8Array(320 * 96) };
    const parado = bitmapParaImprimir(acostado);
    expect([parado.ancho, parado.alto]).toEqual([96, 320]);
    const pasos = trabajoNiimbot(parado, 3);
    const tipos = pasos.map((p) => p.paquete[2]);
    expect(tipos.slice(0, 5)).toEqual([NIIMBOT.DENSIDAD, NIIMBOT.TIPO_ETIQUETA, NIIMBOT.INICIO, NIIMBOT.INICIO_PAGINA, NIIMBOT.TAMANO]);
    expect(tipos.filter((t) => t === NIIMBOT.RENGLON)).toHaveLength(320);
    expect(tipos.slice(-2)).toEqual([NIIMBOT.FIN_PAGINA, NIIMBOT.FIN]);
    // tamaño: 320 renglones, 96 puntos
    expect([...pasos[4]!.paquete.slice(4, 8)]).toEqual([0x01, 0x40, 0x00, 0x60]);
    // renglón: número, 3 conteos, repetir 1 y 12 bytes de puntos
    const r = pasos[5]!.paquete;
    expect(r[3]).toBe(6 + 12);
  });

  test("densidad fuera de rango se acota", () => {
    const b: Bitmap = { ancho: 96, alto: 1, pixeles: new Uint8Array(96) };
    expect(trabajoNiimbot(b, 9)[0]!.paquete[4]).toBe(5);
    expect(trabajoNiimbot(b, 0)[0]!.paquete[4]).toBe(1);
  });
});

describe("ServicioEtiquetas", () => {
  test("manda el trabajo una vez por copia", async () => {
    const enviados: PasoDeImpresion[][] = [];
    const falsa: ImpresoraEtiquetas = {
      disponible: () => true,
      conectar: async () => "D11",
      conectada: () => "D11",
      enviar: async (p) => { enviados.push(p); },
      desconectar: () => {},
    };
    await new ServicioEtiquetas(falsa).imprimir({ ancho: 240, alto: 96, pixeles: new Uint8Array(240 * 96) }, { copias: 2 });
    expect(enviados).toHaveLength(2);
  });
});
