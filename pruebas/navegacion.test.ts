import { describe, expect, test } from "vitest";
import {
  guardarScroll,
  historialVacio,
  reemplazarEntrada,
  registrarEntrada,
  rutaAnterior,
  seccionDe,
  tituloDeRuta,
} from "../panel/negocio/navegacion";

/** simula ir tocando enlaces (entradas nuevas) */
function visitar(...rutas: string[]) {
  let h = historialVacio();
  for (const r of rutas) h = registrarEntrada(h, null, r).historial;
  return h;
}

describe("historial del panel", () => {
  test("de Inventario a un perfume: atrás regresa a Inventario, no al catálogo", () => {
    const h = visitar("#/", "#/inventario", "#/perfume/12");
    expect(rutaAnterior(h)).toBe("#/inventario");
    expect(tituloDeRuta(rutaAnterior(h)!)).toBe("Inventario");
  });

  test("al regresar con el navegador se conserva el scroll de esa pantalla", () => {
    let h = visitar("#/", "#/inventario");
    h = guardarScroll(h, 840);
    h = registrarEntrada(h, null, "#/perfume/12").historial;
    const atras = registrarEntrada(h, 1, "#/inventario");
    expect(atras.nueva).toBe(false);
    expect(atras.historial.scroll[1]).toBe(840);
    expect(rutaAnterior(atras.historial)).toBe("#/");
  });

  test("ir a otra pantalla después de regresar olvida lo que había adelante", () => {
    let h = visitar("#/", "#/inventario", "#/perfume/12");
    h = registrarEntrada(h, 1, "#/inventario").historial;
    const r = registrarEntrada(h, null, "#/pedidos");
    expect(r.numero).toBe(2);
    expect(r.historial.rutas).toEqual(["#/", "#/inventario", "#/pedidos"]);
  });

  test("entrar directo (recarga o enlace) no tiene pantalla anterior", () => {
    expect(rutaAnterior(visitar("#/perfume/3"))).toBeNull();
  });

  test("reemplazar (tras guardar una venta) no agrega otra entrada", () => {
    let h = visitar("#/decants", "#/venta");
    h = reemplazarEntrada(h, "#/pedidos/90");
    expect(h.rutas).toEqual(["#/decants", "#/pedidos/90"]);
    expect(rutaAnterior(h)).toBe("#/decants");
  });
});

describe("nombres de pantalla", () => {
  test.each([
    ["#/", "Catálogo"],
    ["#/perfume/5", "Perfume"],
    ["#/pedidos/41", "Pedido #41"],
    ["#/pedidos", "Pedidos"],
    ["#/rifas/3", "Rifa"],
    ["#/rifas/participantes", "Participantes"],
    ["#/rifas/participantes/c12", "Participante"],
    ["#/rifas", "Rifas"],
    ["#/compras/gastos", "Gastos"],
    ["#/compras/mercancia", "Recepción de productos"],
    ["#/compras", "Resumen"],
    ["#/deudores", "Me deben"],
    ["#/clientes/7", "Cliente"],
  ])("%s → %s", (ruta, nombre) => expect(tituloDeRuta(ruta)).toBe(nombre));

  test("la sección del menú de una rifa abierta es Rifas", () => {
    expect(seccionDe("#/rifas/3")).toBe("#/rifas");
    expect(seccionDe("#/perfume/3")).toBe("#/");
  });
});

describe("módulo Etiquetas (separado de Decants)", () => {
  test("Etiquetas y sus ajustes marcan su propio botón del menú", () => {
    expect(seccionDe("#/etiquetas")).toBe("#/etiquetas");
    expect(seccionDe("#/etiquetas/ajustes")).toBe("#/etiquetas");
    expect(seccionDe("#/decants")).toBe("#/decants");
  });
  test("títulos y «← …»", () => {
    expect(tituloDeRuta("#/etiquetas")).toBe("Etiquetas");
    expect(tituloDeRuta("#/etiquetas/ajustes")).toBe("Ajustes de impresora");
  });
  test("de Decants a Etiquetas: atrás regresa a Decants", () => {
    expect(rutaAnterior(visitar("#/decants", "#/etiquetas"))).toBe("#/decants");
    expect(rutaAnterior(visitar("#/decants", "#/etiquetas", "#/etiquetas/ajustes"))).toBe("#/etiquetas");
  });
});
