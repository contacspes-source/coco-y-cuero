import { describe, expect, test } from "vitest";
import type { DatosDecants, FrascoDecant, NuevaVentaDecant, PedidoAdmin } from "../compartido/tipos";
import type { RepositorioDecants } from "../panel/datos/contratos";
import {
  ServicioDecants,
  cobroDecant,
  costoDecant,
  decantsQueSalen,
  precioDecant,
  precioSugeridoDecant,
  resumenDecants,
  validarVentaDecant,
} from "../panel/negocio/decants";
import { ErrorDeValidacion } from "../panel/negocio/errores";

const datos: DatosDecants = {
  tamanos: [
    { ml: 5, recargo: 25, costoEnvase: 12, activo: true },
    { ml: 10, recargo: 20, costoEnvase: 15, activo: true },
  ],
  precios: [{ perfumeId: 7, ml: 10, precio: 150 }],
  frascos: [{ id: 1, presentacionId: 70, mlInicial: 100, mlRestante: 42, costo: 600, abiertoEn: "2026-11-29T18:00:00Z", sinMedir: false, mlVendido: 58 }],
};
const frasco = datos.frascos[0]!;

const venta = (v: Partial<NuevaVentaDecant> = {}): NuevaVentaDecant => ({
  clienteId: 3,
  presentacionId: 70,
  ml: 5,
  precioLista: 60,
  descuento: 0,
  pago: "pagado",
  abono: 0,
  formaPago: "efectivo",
  notaInterna: "",
  recordarPrecio: false,
  ...v,
});

describe("precio sugerido (lo que pidió Jorge)", () => {
  test("frasco de 100 ml a $900: 10 ml = 90 + 20 % → $110", () => {
    expect(precioSugeridoDecant(900, 100, 10, 20)).toBe(110);
  });
  test("5 ml = 45 + 25 % → $60", () => {
    expect(precioSugeridoDecant(900, 100, 5, 25)).toBe(60);
  });
  test("sin precio o sin ml no sugiere nada", () => {
    expect(precioSugeridoDecant(0, 100, 5, 25)).toBe(0);
    expect(precioSugeridoDecant(900, 0, 5, 25)).toBe(0);
  });
  test("usa el precio guardado del perfume si existe, si no el sugerido con el % del tamaño", () => {
    expect(precioDecant(datos, { perfumeId: 7, precio: 900, ml: 100 }, 10)).toEqual({ precio: 150, fijo: true, sugerido: 110 });
    expect(precioDecant(datos, { perfumeId: 7, precio: 900, ml: 100 }, 5)).toEqual({ precio: 60, fijo: false, sugerido: 60 });
  });
  test("un tamaño que no está en la tabla usa 25 %", () => {
    expect(precioDecant(datos, { perfumeId: 8, precio: 1000, ml: 100 }, 3).precio).toBe(40); // 30 × 1.25 = 37.5
  });
});

describe("costo y frasco", () => {
  test("costo = frasco ÷ ml × ml + atomizador", () => {
    expect(costoDecant(frasco, 5, 12)).toBe(42); // 600/100×5 = 30 + 12
  });
  test("cuántos decants salen todavía", () => {
    expect(decantsQueSalen(frasco, 5)).toBe(8);
    expect(decantsQueSalen(frasco, 10)).toBe(4);
  });
});

describe("validación de la venta", () => {
  const mostrador = { tipo: "mostrador", id: 9 } as const;
  test("venta normal pasa", () => {
    expect(validarVentaDecant(venta(), frasco, mostrador)).toEqual([]);
  });
  test("sin frasco abierto pide abrirlo", () => {
    expect(validarVentaDecant(venta(), null, mostrador).map((p) => p.campo)).toContain("frasco");
  });
  test("más ml de los que le quedan al frasco", () => {
    const p = validarVentaDecant(venta({ ml: 50 }), frasco, mostrador);
    expect(p.find((x) => x.campo === "ml")?.mensaje).toMatch(/42 ml/);
  });
  test("frasco sin medir no frena por ml", () => {
    expect(validarVentaDecant(venta({ ml: 50 }), { ...frasco, sinMedir: true }, mostrador)).toEqual([]);
  });
  test("ml con decimales no", () => {
    expect(validarVentaDecant(venta({ ml: 2.5 }), frasco, mostrador).map((p) => p.campo)).toContain("ml");
  });
  test("fiado sin nombre no se puede", () => {
    expect(validarVentaDecant(venta({ pago: "fiado", formaPago: null }), frasco, mostrador).map((p) => p.campo)).toContain("pago");
  });
  test("fiado con cliente y sin abono no pide forma de pago", () => {
    expect(validarVentaDecant(venta({ pago: "fiado", formaPago: null }), frasco, { tipo: "existente", id: 3 })).toEqual([]);
  });
  test("pagado sin forma de pago", () => {
    expect(validarVentaDecant(venta({ formaPago: null }), frasco, mostrador).map((p) => p.campo)).toContain("forma");
  });
  test("lo que se cobra", () => {
    expect(cobroDecant(venta({ precioLista: 60, descuento: 10 }))).toBe(50);
    expect(cobroDecant(venta({ pago: "fiado", abono: 20 }))).toBe(20);
    expect(cobroDecant(venta({ pago: "fiado", abono: Number.NaN }))).toBe(0);
  });
});

describe("resumen del día", () => {
  const pedido = (p: Partial<PedidoAdmin>): PedidoAdmin => ({
    id: 1, estado: "entregado", precioPactado: 60, descuento: 0, anticipo: 60, saldo: 0, ciudadEntrega: null, direccionEnvio: null,
    costoReal: 42, costoOrigen: "catalogo", notas: null, notaInterna: null, creadoEn: "2026-11-29T19:00:00Z", actualizadoEn: "2026-11-29T19:00:00Z",
    clienteId: 9, numeroCliente: 9, clienteNombre: "Venta de mostrador", clienteTelefono: null, presentacionId: 70, ml: 5, perfumeId: 7,
    perfume: "Khamrah", marca: "Lattafa", imagenUrl: null, historial: [], pagos: [{ id: 1, monto: 60, forma: "efectivo", nota: null, fecha: "2026-11-29T19:00:00Z" }],
    decantMl: 5, ...p,
  });
  test("suma ventas, ml, ganancia, efectivo, transferencia y fiado de ese día (hora de México)", () => {
    const r = resumenDecants(
      [
        pedido({}),
        pedido({ id: 2, precioPactado: 110, anticipo: 110, ml: 10, decantMl: 10, costoReal: 75, pagos: [{ id: 2, monto: 110, forma: "transferencia", nota: null, fecha: "2026-11-29T20:00:00Z" }] }),
        pedido({ id: 3, anticipo: 0, saldo: 60, pagos: [] }),
        // 1 de la mañana UTC del lunes = domingo 7 PM en México: cuenta
        pedido({ id: 4, creadoEn: "2026-11-30T01:00:00Z", pagos: [{ id: 4, monto: 60, forma: "efectivo", nota: null, fecha: "2026-11-30T01:00:00Z" }] }),
        // otro día y un perfume completo: no cuentan
        pedido({ id: 5, creadoEn: "2026-11-22T19:00:00Z" }),
        pedido({ id: 6, decantMl: null, ml: 100, precioPactado: 900 }),
      ],
      "2026-11-29",
    );
    expect(r).toMatchObject({ ventas: 4, ml: 25, ingresos: 290, costo: 201, ganancia: 89, efectivo: 120, transferencia: 110, fiado: 60 });
    expect(r.porPerfume).toEqual([{ nombre: "Lattafa Khamrah", ventas: 4, ml: 25, ingresos: 290 }]);
  });
});

describe("ServicioDecants", () => {
  function repoFalso() {
    const llamadas: { vender: NuevaVentaDecant[]; abrir: unknown[][]; borrar: number[] } = { vender: [], abrir: [], borrar: [] };
    const repo: RepositorioDecants = {
      cargar: async () => datos,
      guardarTamano: async () => {},
      borrarTamano: async () => {},
      borrarPrecio: async () => {},
      abrirFrasco: async (...a) => { llamadas.abrir.push(a); return 2; },
      ajustarFrasco: async () => {},
      venderDecant: async (v) => { llamadas.vender.push(v); return 55; },
      borrarVenta: async (id) => { llamadas.borrar.push(id); },
    };
    return { repo, llamadas };
  }

  test("venta de mostrador: crea el cliente genérico si no existe y manda lo cobrado", async () => {
    const { repo, llamadas } = repoFalso();
    const clientes: string[] = [];
    const s = new ServicioDecants(repo, { guardarCliente: async (c) => { clientes.push(c.nombre); return 77; } });
    const r = await s.vender(venta({ clienteId: null }), frasco, { tipo: "mostrador", id: null });
    expect(r).toEqual({ pedidoId: 55, clienteId: 77 });
    expect(clientes).toEqual(["Venta de mostrador"]);
    expect(llamadas.vender[0]).toMatchObject({ clienteId: 77, abono: 60, formaPago: "efectivo" });
  });

  test("fiado sin abono no manda forma de pago", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await s.vender(venta({ pago: "fiado" }), frasco, { tipo: "existente", id: 3 });
    expect(llamadas.vender[0]).toMatchObject({ abono: 0, formaPago: null });
  });

  test("no toca la base si la venta no es válida", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await expect(s.vender(venta({ ml: 80 }), frasco, { tipo: "existente", id: 3 })).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.vender).toEqual([]);
  });

  test("abrir frasco de la colección: no descuenta inventario", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await s.abrirFrasco(70, 37.5, 225, false);
    expect(llamadas.abrir[0]).toEqual([70, 37.5, 225, false, false]);
    await expect(s.abrirFrasco(70, 0, 225, false)).rejects.toBeInstanceOf(ErrorDeValidacion);
  });

  test("abrir sin medir: no pide ml ni costo (los pone la base)", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await s.abrirFrasco(70, Number.NaN, Number.NaN, false, true);
    expect(llamadas.abrir[0]).toEqual([70, 0, 0, false, true]);
  });

  test("baja de una venta: manda el id a la base", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await s.borrarVenta(55);
    expect(llamadas.borrar).toEqual([55]);
  });

  test("corregir ml fuera de rango", async () => {
    const { repo } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await expect(s.ajustarFrasco(frasco as FrascoDecant, 120)).rejects.toBeInstanceOf(ErrorDeValidacion);
  });
});
