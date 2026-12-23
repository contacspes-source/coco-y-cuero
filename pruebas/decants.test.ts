import { describe, expect, test } from "vitest";
import type { DatosDecants, FrascoDecant, LineaDecant, NuevaVentaDecant, NuevaVentaDecants, PedidoAdmin } from "../compartido/tipos";
import type { RepositorioDecants } from "../panel/datos/contratos";
import {
  filtrarFrascos,
  ServicioDecants,
  capacidadFrasco,
  nivelFrasco,
  cobroDecant,
  cobroDecants,
  costoDecant,
  decantsQueSalen,
  precioDecant,
  mlEnVenta,
  resumenDecants,
  totalDecants,
  validarVentaDecant,
  validarVentaDecants,
} from "../panel/negocio/decants";
import { precioSugeridoDecant } from "../compartido/decants";
import { ErrorDeValidacion } from "../panel/negocio/errores";

const datos: DatosDecants = {
  tamanos: [
    { ml: 5, extra: 10, costoEnvase: 12, activo: true },
    { ml: 10, extra: 10, costoEnvase: 15, activo: true },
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
  test("frasco de 100 ml a $1,200: 10 ml = 120 + 10 → $130 y 5 ml = 60 + 10 → $70", () => {
    expect(precioSugeridoDecant(1200, 100, 10, 10)).toBe(130);
    expect(precioSugeridoDecant(1200, 100, 5, 10)).toBe(70);
  });
  test("en uno caro solo se suman $10, no un porcentaje", () => {
    expect(precioSugeridoDecant(5000, 100, 10, 10)).toBe(510); // antes $600
  });
  test("los pesos extra se pueden cambiar por tamaño y se redondea a decenas", () => {
    expect(precioSugeridoDecant(1200, 100, 10, 20)).toBe(140);
    expect(precioSugeridoDecant(900, 100, 5, 10)).toBe(60); // 55
  });
  test("sin precio o sin ml no sugiere nada", () => {
    expect(precioSugeridoDecant(0, 100, 5, 10)).toBe(0);
    expect(precioSugeridoDecant(900, 0, 5, 10)).toBe(0);
  });
  test("usa el precio guardado del perfume si existe, si no el sugerido con el extra del tamaño", () => {
    expect(precioDecant(datos, { perfumeId: 7, precio: 900, ml: 100 }, 10)).toEqual({ precio: 150, fijo: true, sugerido: 100 });
    expect(precioDecant(datos, { perfumeId: 7, precio: 900, ml: 100 }, 5)).toEqual({ precio: 60, fijo: false, sugerido: 60 });
  });
  test("un tamaño que no está en la tabla suma $10", () => {
    expect(precioDecant(datos, { perfumeId: 8, precio: 1000, ml: 100 }, 3).precio).toBe(40);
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
    const llamadas: { vender: NuevaVentaDecant[]; varios: NuevaVentaDecants[]; abrir: unknown[][]; borrar: number[]; nombres: unknown[][] } = { vender: [], varios: [], abrir: [], borrar: [], nombres: [] };
    const costosCorregidos: number[] = [];
    const repo: RepositorioDecants = {
      cargar: async () => datos,
      guardarTamano: async () => {},
      borrarTamano: async () => {},
      borrarPrecio: async () => {},
      guardarPrecio: async () => {},
      marcarColeccion: async () => {},
      guardarNombreEtiqueta: async (...a) => { llamadas.nombres.push(a); },
      abrirFrasco: async (...a) => { llamadas.abrir.push(a); return 2; },
      ajustarFrasco: async () => {},
      corregirCostoDeFrasco: async (_id: number, costo: number) => { costosCorregidos.push(costo); return 2; },
      venderDecant: async (v) => { llamadas.vender.push(v); return 55; },
      venderDecants: async (v) => { llamadas.varios.push(v); return v.lineas.map((_, i) => 60 + i); },
      borrarVenta: async (id) => { llamadas.borrar.push(id); },
    };
    return { repo, costosCorregidos, llamadas };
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

  test("varios decants: un solo cliente de mostrador, cobra el total", async () => {
    const { repo, llamadas } = repoFalso();
    let creados = 0;
    const s = new ServicioDecants(repo, { guardarCliente: async () => { creados++; return 77; } });
    const r = await s.venderVarios(varios(), frascoDe, { tipo: "mostrador", id: null });
    expect(r).toEqual({ pedidoIds: [60, 61, 62], clienteId: 77 });
    expect(creados).toBe(1);
    expect(llamadas.varios[0]).toMatchObject({ clienteId: 77, abono: 270, formaPago: "efectivo" });
  });

  test("varios decants que no caben en el frasco: no toca la base", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    const lineas = [linea({ ml: 10 }), linea({ ml: 10 }), linea({ ml: 10 }), linea({ ml: 10 }), linea({ ml: 10 })];
    await expect(s.venderVarios(varios({ lineas }), frascoDe, { tipo: "existente", id: 3 })).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.varios).toEqual([]);
  });

  test("corregir ml fuera de rango", async () => {
    const { repo } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await expect(s.ajustarFrasco(frasco as FrascoDecant, 120)).rejects.toBeInstanceOf(ErrorDeValidacion);
  });

  test("corregir el costo de un frasco: valida y manda centavos redondeados", async () => {
    const { repo, costosCorregidos } = repoFalso();
    const s = new ServicioDecants(repo, { guardarCliente: async () => 1 });
    await expect(s.corregirCostoDeFrasco(frasco as FrascoDecant, -1)).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(s.corregirCostoDeFrasco(frasco as FrascoDecant, Number.NaN)).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(costosCorregidos).toEqual([]);
    expect(await s.corregirCostoDeFrasco(frasco as FrascoDecant, 761.456)).toBe(2);
    await s.corregirCostoDeFrasco(frasco as FrascoDecant, 0);
    expect(costosCorregidos).toEqual([761.46, 0]);
  });
});

// ------------------------------------------------------------------ varios
const otro: FrascoDecant = { ...frasco, id: 2, presentacionId: 80, mlRestante: 8 };
const frascoDe = (id: number) => (id === 70 ? frasco : id === 80 ? otro : null);
const linea = (l: Partial<LineaDecant> = {}): LineaDecant => ({ presentacionId: 70, ml: 10, precioLista: 110, descuento: 0, recordarPrecio: false, ...l });
const varios = (v: Partial<NuevaVentaDecants> = {}): NuevaVentaDecants => ({
  clienteId: 3,
  lineas: [linea(), linea(), linea({ presentacionId: 80, ml: 5, precioLista: 60, descuento: 10 })],
  pago: "pagado",
  abono: 0,
  formaPago: "efectivo",
  notaInterna: "",
  ...v,
});
const mostrador = { tipo: "mostrador", id: 1 } as const;
const beto = { tipo: "existente", id: 3 } as const;

describe("varios decants en una venta", () => {
  test("total y cobro suman todos los decants (con descuento)", () => {
    expect(totalDecants(varios().lineas)).toBe(270);
    expect(cobroDecants(varios())).toBe(270);
    expect(cobroDecants(varios({ pago: "fiado", abono: 100 }))).toBe(100);
    expect(cobroDecants(varios({ pago: "fiado", abono: 0 }))).toBe(0);
  });

  test("una venta válida no tiene problemas", () => {
    expect(validarVentaDecants(varios(), frascoDe, mostrador)).toEqual([]);
  });

  test("sin decants pide elegir el perfume", () => {
    expect(validarVentaDecants(varios({ lineas: [] }), frascoDe, mostrador).map((p) => p.campo)).toEqual(["presentacion"]);
  });

  test("los del mismo perfume se suman contra su frasco", () => {
    // al frasco le quedan 42 ml: 4 de 10 caben, 5 no
    const cuatro = Array.from({ length: 4 }, () => linea());
    expect(validarVentaDecants(varios({ lineas: cuatro }), frascoDe, mostrador)).toEqual([]);
    const p = validarVentaDecants(varios({ lineas: [...cuatro, linea()] }), frascoDe, mostrador);
    expect(p.map((x) => x.campo)).toEqual(["ml"]);
    expect(p[0]!.mensaje).toContain("2 ml");
  });

  test("ml en la venta por perfume", () => {
    expect(mlEnVenta(varios().lineas, 70)).toBe(20);
    expect(mlEnVenta(varios().lineas, 80)).toBe(5);
    expect(mlEnVenta(varios().lineas, null)).toBe(0);
  });

  test("perfume sin frasco abierto", () => {
    const p = validarVentaDecants(varios({ lineas: [linea({ presentacionId: 99 })] }), frascoDe, mostrador);
    expect(p.map((x) => x.campo)).toContain("frasco");
  });

  test("fiado: el abono se compara con el total, no con un decant", () => {
    expect(validarVentaDecants(varios({ pago: "fiado", abono: 150 }), frascoDe, beto)).toEqual([]);
    expect(validarVentaDecants(varios({ pago: "fiado", abono: 270 }), frascoDe, beto).map((x) => x.campo)).toContain("abono");
    expect(validarVentaDecants(varios({ pago: "fiado", abono: 0 }), frascoDe, mostrador).map((x) => x.campo)).toContain("pago");
  });

  test("pagado sin forma de pago", () => {
    expect(validarVentaDecants(varios({ formaPago: null }), frascoDe, mostrador).map((x) => x.campo)).toEqual(["forma"]);
  });
});

describe("frasco de tu colección más grande que lo que le queda", () => {
  test("frasco de 200 ml abierto con 100: se ve 100 de 200, a la mitad", () => {
    const f = { mlInicial: 100, mlRestante: 100 };
    expect(capacidadFrasco(f, 200)).toBe(200);
    expect(nivelFrasco(f, 200)).toBe(0.5);
  });
  test("sin el tamaño de la botella, igual que antes", () => {
    expect(capacidadFrasco({ mlInicial: 100 }, null)).toBe(100);
    expect(nivelFrasco({ mlInicial: 100, mlRestante: 25 })).toBe(0.25);
  });

});

describe("buscar entre los frascos abiertos", () => {
  const frascos = ["Lattafa Asad Elixir · 100 ml", "Lattafa Khamrah Qahwa · 100 ml", "Afnan 9pm Elixir Parfum Intense · 100 ml", "Rasasi Hawas for Him · 100 ml"];
  const buscar = (t: string) => filtrarFrascos(frascos, (f) => f, t);
  test("sin texto salen todos", () => expect(buscar("  ")).toHaveLength(4));
  test("por marca o por nombre, sin importar acentos ni mayúsculas", () => {
    expect(buscar("LATTAFA")).toHaveLength(2);
    expect(buscar("elíxir")).toEqual([frascos[0], frascos[2]]);
  });
  test("varias palabras: deben estar todas", () => expect(buscar("9pm elixir")).toEqual([frascos[2]]));
  test("sin coincidencias", () => expect(buscar("oud")).toEqual([]));
});
