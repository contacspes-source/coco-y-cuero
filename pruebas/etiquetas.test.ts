import { describe, expect, test } from "vitest";
import type { Bitmap, ImpresoraEtiquetas, PasoDeImpresion } from "../panel/datos/contratos";
import {
  claveMarca,
  coincide,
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
  CAMPOS_POR_OMISION,
  agregarAlLote,
  armarEtiqueta,
  etiquetasDelLote,
  sugerenciasDeEtiquetas,
  totalLote,
  MAX_LOTE,
  mismaCantidad,
  preciosParaEtiqueta,
  ML_PRECIOS,
  ML_BOTELLA,
  precioDeBotella,
  trabajoNiimbot,
  nombreEnEtiqueta,
  cambiarNombreEtiqueta,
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

describe("etiqueta con los campos que elijas", () => {
  const d = { nombre: " Khamrah  Qahwa ", marca: "Lattafa", tipo: "EDP", ml: 5, precio: 95 };
  const todos = { marca: true, concentracion: true, ml: true, fecha: true, precio: true, tienda: true, sitio: false, logo: false, logoMarca: false };

  test("por omisión sale igual que antes: nombre, ml y fecha", () => {
    const f = new Date("2026-11-30T01:00:00Z");
    expect(armarEtiqueta(d, CAMPOS_POR_OMISION, f)).toEqual(textoDeEtiqueta(d, f));
  });

  test("con todo", () => {
    expect(armarEtiqueta(d, todos, "2026-12-07")).toEqual({
      nombre: "Khamrah Qahwa EDP",
      detalle: "5 ml · $95 · 07/12/2026",
      arriba: "LATTAFA",
      abajo: "Coco & Cuero",
    });
  });

  test("solo el nombre", () => {
    const nada = { marca: false, concentracion: false, ml: false, fecha: false, precio: false, tienda: false, sitio: false, logo: false, logoMarca: false };
    expect(armarEtiqueta(d, nada)).toEqual({ nombre: "Khamrah Qahwa", detalle: "" });
  });

  test("logo y sitio", () => {
    const t = armarEtiqueta(d, { ...CAMPOS_POR_OMISION, logo: true, sitio: true, tienda: true }, "2026-12-07");
    expect(t.logo).toBe(true);
    expect(t.abajo).toBe("Coco & Cuero · cocoycuero.com");
    expect(armarEtiqueta(d, { ...CAMPOS_POR_OMISION, sitio: true }).abajo).toBe("cocoycuero.com");
    expect(armarEtiqueta(d, CAMPOS_POR_OMISION).logo).toBeUndefined();
  });

  test("la fecha AAAA-MM-DD es ese día en México, sin brincar por la zona horaria", () => {
    expect(armarEtiqueta(d, { ...CAMPOS_POR_OMISION, ml: false }, "2026-01-01").detalle).toBe("01/01/2026");
  });
});

describe("lote de etiquetas", () => {
  test("agrega, junta iguales y no pasa del máximo", () => {
    let l = agregarAlLote([], { presentacionId: 1, ml: 5, cantidad: 2 });
    l = agregarAlLote(l, { presentacionId: 1, ml: 5, cantidad: 3 });
    l = agregarAlLote(l, { presentacionId: 1, ml: 10, cantidad: 1 });
    expect(l).toEqual([
      { presentacionId: 1, ml: 5, cantidad: 5 },
      { presentacionId: 1, ml: 10, cantidad: 1 },
    ]);
    l = agregarAlLote(l, { presentacionId: 2, ml: 5, cantidad: 999 });
    expect(totalLote(l)).toBe(MAX_LOTE);
    expect(agregarAlLote(l, { presentacionId: 3, ml: 5, cantidad: 1 })).toBe(l);
  });

  test("repite cada etiqueta por su cantidad y salta las que ya no existen", () => {
    const lote = [
      { presentacionId: 1, ml: 5, cantidad: 2 },
      { presentacionId: 9, ml: 5, cantidad: 4 },
      { presentacionId: 2, ml: 10, cantidad: 1 },
    ];
    const datos = (r: { presentacionId: number; ml: number }) => (r.presentacionId === 9 ? null : { nombre: `P${r.presentacionId}`, ml: r.ml });
    expect(etiquetasDelLote(lote, datos, CAMPOS_POR_OMISION, "2026-12-07").map((t) => `${t.nombre} ${t.detalle}`)).toEqual([
      "P1 5 ml · 07/12/2026",
      "P1 5 ml · 07/12/2026",
      "P2 10 ml · 07/12/2026",
    ]);
  });
});

describe("sugerencias de lo que tienes", () => {
  const perfumes = [
    { id: 1, marca: "Lattafa", nombre: "Khamrah", publicado: true, presentaciones: [{ id: 11, ml: 100, existencia: 2 }] },
    { id: 2, marca: "Armaf", nombre: "Club de Nuit", publicado: true, presentaciones: [{ id: 21, ml: 105, existencia: 0 }] },
    { id: 3, marca: "Afnan", nombre: "9pm", publicado: true, presentaciones: [{ id: 31, ml: 100, existencia: 3 }, { id: 32, ml: 200, existencia: null }] },
    { id: 4, marca: "Rasasi", nombre: "Hawas", publicado: false, presentaciones: [{ id: 41, ml: 100 }] },
  ];

  test("frascos abiertos primero, luego existencia, sin repetir ni agotados", () => {
    const s = sugerenciasDeEtiquetas(perfumes, [
      { presentacionId: 21, mlRestante: 62, sinMedir: false },
      { presentacionId: 11, mlRestante: 0, sinMedir: true },
    ]);
    expect(s.map((x) => [x.nombre, x.abierto, x.motivo])).toEqual([
      ["Club de Nuit", true, "Frasco abierto · quedan 62 ml"],
      ["Khamrah", true, "Frasco abierto"],
      ["9pm", false, "3 en existencia · 100 ml"],
    ]);
  });
});

describe("nombre propio en la etiqueta", () => {
  test("usa el tuyo si lo pusiste; si no, el del catálogo", () => {
    expect(nombreEnEtiqueta(7, "Khamrah Qahwa", {})).toBe("Khamrah Qahwa");
    expect(nombreEnEtiqueta(7, "Khamrah Qahwa", { "7": "Qahwa" })).toBe("Qahwa");
  });
  test("vacío o igual al del catálogo lo borra", () => {
    const n = cambiarNombreEtiqueta({}, 7, "Khamrah Qahwa", "  Qahwa   café ");
    expect(n).toEqual({ "7": "Qahwa café" });
    expect(cambiarNombreEtiqueta(n, 7, "Khamrah Qahwa", "")).toEqual({});
    expect(cambiarNombreEtiqueta(n, 7, "Khamrah Qahwa", "Khamrah Qahwa")).toEqual({});
  });
});

describe("logo de la marca y buscador de etiquetas", () => {
  const d = { nombre: "Khamrah", marca: "Lattafa", tipo: "EDP", ml: 5 };
  test("con logo subido lleva el logo (y el nombre por si no carga la imagen)", () => {
    const t = armarEtiqueta({ ...d, logoMarca: "https://x/marcas/lattafa.png" }, { ...CAMPOS_POR_OMISION, logoMarca: true });
    expect(t.logoMarca).toBe("https://x/marcas/lattafa.png");
    expect(t.arriba).toBe("LATTAFA");
  });
  test("sin logo de esa marca sale su nombre en mayúsculas", () => {
    const t = armarEtiqueta(d, { ...CAMPOS_POR_OMISION, logoMarca: true });
    expect(t.logoMarca).toBeUndefined();
    expect(t.arriba).toBe("LATTAFA");
  });
  test("apagado no lleva logo aunque exista", () => {
    expect(armarEtiqueta({ ...d, logoMarca: "u" }, CAMPOS_POR_OMISION).logoMarca).toBeUndefined();
  });
  test("clave de la marca para el archivo", () => {
    expect(claveMarca("Maison Alhambra")).toBe("maison-alhambra");
    expect(claveMarca("Lancôme")).toBe("lancome");
  });
  test("buscar: palabras en cualquier orden, sin acentos", () => {
    expect(coincide("khamrah lat", "Lattafa", "Khamrah")).toBe(true);
    expect(coincide("lancome", "Lancôme", "Idôle")).toBe(true);
    expect(coincide("asad", "Lattafa", "Khamrah")).toBe(false);
    expect(coincide("  ", "x")).toBe(true);
  });
});

describe("la misma cantidad para todas", () => {
  const lote = [{ presentacionId: 1, ml: 5, cantidad: 2 }, { presentacionId: 2, ml: 10, cantidad: 1 }];
  test("10 de cada una", () => {
    const r = mismaCantidad(lote, 10);
    expect(r.cantidad).toBe(10);
    expect(r.lote.map((x) => x.cantidad)).toEqual([10, 10]);
  });
  test("si no caben, baja parejo", () => {
    const muchos = Array.from({ length: 60 }, (_, i) => ({ presentacionId: i, ml: 5, cantidad: 1 }));
    const r = mismaCantidad(muchos, 10);
    expect(r.cantidad).toBe(Math.floor(MAX_LOTE / 60));
    expect(totalLote(r.lote)).toBeLessThanOrEqual(MAX_LOTE);
  });
  test("lista vacía no hace nada", () => {
    expect(mismaCantidad([], 10)).toEqual({ lote: [], cantidad: 0 });
  });
});

describe("etiqueta de precios", () => {
  test("un precio por cada tamaño de decant, sin la botella", () => {
    const p = preciosParaEtiqueta([{ ml: 5, precio: 95 }, { ml: 10, precio: 170 }]);
    expect(p).toEqual([
      { titulo: "5 ml", precio: 95 },
      { titulo: "10 ml", precio: 170 },
    ]);
  });

  test("si agregas 20 ml sale su columna; sin precio no sale", () => {
    expect(preciosParaEtiqueta([{ ml: 5, precio: 95 }, { ml: 10, precio: 170 }, { ml: 20, precio: 320 }])).toHaveLength(3);
    expect(preciosParaEtiqueta([{ ml: 5, precio: 0 }])).toEqual([]);
  });

  test("la etiqueta lleva los precios y no ml ni fecha", () => {
    const t = armarEtiqueta(
      { nombre: "Khamrah", marca: "Lattafa", ml: 100, precios: [{ titulo: "5 ml", precio: 95 }, { titulo: "10 ml", precio: 1250 }] },
      { ...CAMPOS_POR_OMISION, marca: true },
      "2026-12-12",
    );
    expect(t.detalle).toBe("");
    expect(t.arriba).toBe("LATTAFA");
    expect(t.precios).toEqual([{ titulo: "5 ml", precio: "$95" }, { titulo: "10 ml", precio: "$1,250" }]);
  });

  test("en la lista va aparte de las de decant del mismo perfume", () => {
    const l = agregarAlLote(agregarAlLote([], { presentacionId: 7, ml: 5, cantidad: 1 }), { presentacionId: 7, ml: ML_PRECIOS, cantidad: 1 });
    expect(l).toHaveLength(2);
  });
});

describe("etiqueta de botella sellada", () => {
  test("una columna con ml, concentración y el precio del frasco", () => {
    expect(precioDeBotella(100, 950, "EDP")).toEqual([{ titulo: "100 ml · EDP", precio: 950 }]);
    expect(precioDeBotella(50, 600, null)).toEqual([{ titulo: "50 ml", precio: 600 }]);
  });

  test("sin precio no hay columna", () => {
    expect(precioDeBotella(100, 0)).toEqual([]);
  });

  test("en la lista va aparte de la de precios y de las de decant", () => {
    let l = agregarAlLote([], { presentacionId: 7, ml: ML_PRECIOS, cantidad: 1 });
    l = agregarAlLote(l, { presentacionId: 7, ml: ML_BOTELLA, cantidad: 3 });
    l = agregarAlLote(l, { presentacionId: 7, ml: 5, cantidad: 1 });
    expect(l).toHaveLength(3);
    expect(totalLote(l)).toBe(5);
  });
});

describe("solo nombre: el diseño de Coco & Cuero sin ml, fecha ni precio", () => {
  const datos = { nombre: " Bad Boy  Cobalt ", marca: "Carolina Herrera", tipo: "EDP", ml: 100, precio: 2000, logoMarca: "/ch.webp", soloNombre: true };
  const esperado = { nombre: "Bad Boy Cobalt", detalle: "", arriba: "CAROLINA HERRERA", logoMarca: "/ch.webp", abajo: "Coco & Cuero · cocoycuero.com", logo: true };

  test("sale igual con todos los campos prendidos o con los de siempre", () => {
    const todo = { marca: true, concentracion: true, ml: true, fecha: true, precio: true, tienda: true, sitio: true, logo: true, logoMarca: true };
    expect(armarEtiqueta(datos, todo)).toEqual(esperado);
    expect(armarEtiqueta(datos, CAMPOS_POR_OMISION)).toEqual(esperado);
  });

  test("si elegiste la marca en letras, no usa su logo", () => {
    const { logoMarca: _, ...enLetras } = esperado;
    expect(armarEtiqueta(datos, { ...CAMPOS_POR_OMISION, marca: true })).toEqual(enLetras);
  });
});
