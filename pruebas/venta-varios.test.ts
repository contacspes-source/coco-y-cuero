import { describe, expect, test } from "vitest";
import type { FrascoDecant } from "../compartido/tipos";
import {
  guardarVentaDeVarios,
  planDeVenta,
  repartirAnticipo,
  totalDeArticulos,
  validarArticulo,
  validarCobroDeVarios,
  type Articulo,
  type ArticuloGuardado,
  type VentaDeVarios,
} from "../panel/negocio/venta-varios";
import { validarVentaRapida, type ClienteDeVenta } from "../panel/negocio/ventas";

const frasco = (presentacionId: number, precioLista: number, descuento = 0): Articulo => ({ presentacionId, decantMl: null, precioLista, descuento });
const decant = (presentacionId: number, decantMl: number, precioLista: number): Articulo => ({ presentacionId, decantMl, precioLista, descuento: 0 });
const venta = (v: Partial<VentaDeVarios> = {}): VentaDeVarios => ({
  articulos: [frasco(1, 1000, 100), decant(2, 10, 120), decant(3, 5, 80)],
  pagoInicial: "venta-directa",
  anticipo: Number.NaN,
  formaPago: "efectivo",
  ciudadEntrega: "",
  notas: "",
  notaInterna: "",
  ...v,
});
const ana: ClienteDeVenta = { tipo: "existente", id: 3 };
const suma = (d: VentaDeVarios) => planDeVenta(d).reduce((s, p) => s + p.cobro, 0);

describe("venta de varios artículos", () => {
  test("total con descuentos", () => expect(totalDeArticulos(venta().articulos)).toBe(1100));

  test("pagado: los decants juntos y cada perfume como venta; se cobra el total", () => {
    const p = planDeVenta(venta());
    expect(p.map((x) => [x.tipo, x.indices, x.cobro])).toEqual([["decants", [1, 2], 200], ["pedido", [0], 900]]);
    expect(suma(venta())).toBe(1100);
  });

  test("un solo artículo se guarda igual que antes, con sus notas", () => {
    const [p, ...mas] = planDeVenta(venta({ articulos: [frasco(1, 1000, 100)], notas: "hola", notaInterna: "ojo", ciudadEntrega: "Zamora" }));
    expect(mas).toEqual([]);
    expect(p).toMatchObject({ tipo: "pedido", pedido: { precioLista: 1000, descuento: 100, pagoInicial: "venta-directa", notas: "hola", notaInterna: "ojo", ciudadEntrega: "Zamora" } });
  });

  test("solo decants: la ciudad y la nota del cliente no se pierden", () => {
    const [p] = planDeVenta(venta({ articulos: [decant(2, 5, 80)], notas: "hola", notaInterna: "ojo", ciudadEntrega: "Zamora" }));
    expect(p).toMatchObject({ tipo: "decants", venta: { notaInterna: "ojo\nCiudad: Zamora\nNota para el cliente: hola" } });
  });

  test("fiado: lo que dejó cubre en orden y la suma es exacta", () => {
    const d = venta({ pagoInicial: "fiado", anticipo: 500 });
    const p = planDeVenta(d);
    expect(p[0]).toMatchObject({ cobro: 200, venta: { pago: "pagado", formaPago: "efectivo" } });
    expect(p[1]).toMatchObject({ cobro: 300, pedido: { pagoInicial: "fiado", anticipo: 300, formaPago: "efectivo" } });
    expect(suma(d)).toBe(500);
    const sinNada = planDeVenta(venta({ pagoInicial: "fiado", formaPago: "efectivo" }));
    expect(sinNada[0]).toMatchObject({ cobro: 0, venta: { pago: "fiado", abono: 0, formaPago: null } });
    expect(sinNada[1]).toMatchObject({ cobro: 0, pedido: { pagoInicial: "fiado", formaPago: null } });
  });

  test("anticipo: proporcional, todos quedan apartados y los decants como pedido", () => {
    const d = venta({ pagoInicial: "anticipo", anticipo: 333 });
    const p = planDeVenta(d);
    expect(p.map((x) => x.tipo)).toEqual(["pedido", "pedido", "pedido"]);
    expect(suma(d)).toBe(333);
    for (const x of p) {
      if (x.tipo !== "pedido") continue;
      expect(x.pedido.pagoInicial).toBe("anticipo");
      expect(validarVentaRapida(x.pedido, ana)).toEqual([]);
    }
    expect(p[1]).toMatchObject({ pedido: { decantMl: 10 } });
  });

  test("reparto del anticipo: suma exacta y nunca más que el precio", () => {
    for (const [precios, a] of [[[900, 120, 80], 1], [[900, 120, 80], 1099], [[70.5, 99.99, 10], 100.25], [[1, 1, 1000], 1001.5]] as [number[], number][]) {
      const r = repartirAnticipo(precios, a);
      expect(r.reduce((s, x) => s + x, 0)).toBeCloseTo(a, 6);
      r.forEach((x, i) => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(precios[i]!); });
    }
  });

  test("el cobro se revisa sobre el total", () => {
    const campos = (d: VentaDeVarios, c: ClienteDeVenta = ana) => validarCobroDeVarios(d, c).map((x) => x.campo);
    expect(campos(venta())).toEqual([]);
    expect(campos(venta({ articulos: [] }))).toEqual(["presentacion"]);
    expect(campos(venta({ pagoInicial: "anticipo", anticipo: 1100 }))).toEqual(["anticipo"]);
    expect(campos(venta({ pagoInicial: "anticipo", anticipo: 1000 }))).toEqual([]);
    expect(campos(venta({ formaPago: null }))).toEqual(["forma"]);
    expect(campos(venta({ pagoInicial: "fiado" }), { tipo: "mostrador", id: 1 })).toEqual(["pago"]);
  });

  test("decants: frasco abierto y ml que alcancen, contando los de la misma venta", () => {
    const f = { id: 1, presentacionId: 2, mlInicial: 100, mlRestante: 12, costo: 1, abiertoEn: "", sinMedir: false, mlVendido: 0 } as FrascoDecant;
    const de = (id: number) => (id === 2 ? f : null);
    expect(validarArticulo(decant(2, 10, 120), true, de)).toEqual([]);
    expect(validarArticulo(decant(2, 5, 80), true, de, [decant(2, 10, 120)]).map((x) => x.campo)).toEqual(["tamano"]);
    expect(validarArticulo(decant(9, 5, 80), true, de).map((x) => x.campo)).toEqual(["tamano"]);
    expect(validarArticulo(decant(9, 5, 80), false, de)).toEqual([]); // para después no hace falta frasco
    expect(validarArticulo(frasco(9, 0), true, de).map((x) => x.campo)).toEqual(["precio"]);
  });
});

describe("guardar la venta de varios", () => {
  function servicios(fallaEn?: number) {
    const clientes: ClienteDeVenta[] = [];
    let id = 50;
    return {
      clientes,
      s: {
        decants: { venderVarios: async (n: { lineas: unknown[] }, _f: unknown, c: ClienteDeVenta, alCrear?: (id: number) => void) => {
          clientes.push(c);
          if (c.tipo === "nuevo") alCrear?.(9);
          return { pedidoIds: n.lineas.map(() => ++id), clienteId: 9 };
        } },
        ventas: { registrarVenta: async (n: { presentacionId: number | null }, c: ClienteDeVenta) => {
          clientes.push(c);
          if (n.presentacionId === fallaEn) throw new Error("sin red");
          return { pedidoId: ++id, clienteId: 9 };
        } },
      },
    };
  }

  test("el cliente nuevo se crea una sola vez y cada venta sabe qué artículo es", async () => {
    const { s, clientes } = servicios();
    const g: ArticuloGuardado[] = [];
    const id = await guardarVentaDeVarios(venta(), { tipo: "nuevo", nombre: "Ana", telefono: "" }, s, () => null, { alCrearCliente: () => {}, alGuardar: (_p, x) => g.push(...x) });
    expect(id).toBe(9);
    expect(clientes.map((c) => c.tipo)).toEqual(["nuevo", "existente"]);
    expect(g.map((x) => [x.indice, x.esDecant])).toEqual([[1, true], [2, true], [0, false]]);
  });

  test("si uno falla, avisa lo que sí quedó", async () => {
    const { s } = servicios(1);
    const g: number[] = [];
    await expect(guardarVentaDeVarios(venta(), ana, s, () => null, { alCrearCliente: () => {}, alGuardar: (_p, x) => g.push(...x.map((y) => y.indice)) })).rejects.toThrow("sin red");
    expect(g).toEqual([1, 2]);
  });
});
