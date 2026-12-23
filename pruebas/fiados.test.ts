import { describe, expect, test } from "vitest";
import type { ClienteAdmin, FormaPago, NuevoPedido, PedidoAdmin } from "../compartido/tipos";
import type { RepositorioVentas } from "../panel/datos/contratos";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import {
  ServicioVentas,
  advertenciaAlAvanzar,
  cambioDePrecio,
  deudores,
  diasDesde,
  esFiado,
  mensajeRecordatorio,
  pagoInicialDe,
  puedeCambiarPrecio,
  repartirAbono,
  resumirPedidos,
  validarAbono,
  validarCambioDeCliente,
  validarCambios,
  validarNuevoPedido,
  validarVentaRapida,
} from "../panel/negocio/ventas";

function pedido(p: Partial<PedidoAdmin> & { id: number }): PedidoAdmin {
  return {
    estado: "entregado", precioPactado: 1000, descuento: 0, anticipo: 0, saldo: 1000, ciudadEntrega: null, direccionEnvio: null,
    costoReal: null, costoOrigen: null, notas: null, notaInterna: null, creadoEn: "2026-11-01T10:00:00Z", actualizadoEn: "2026-11-01T10:00:00Z",
    clienteId: 1, numeroCliente: 1001, clienteNombre: "Ana Martínez", clienteTelefono: "3312345678", presentacionId: 10, ml: 100,
    perfumeId: 1, perfume: "Khamrah", marca: "Lattafa", imagenUrl: null, historial: [], pagos: [], decantMl: null, ...p,
  };
}

const venta: NuevoPedido = { clienteId: 3, presentacionId: 10, precioLista: 1200, descuento: 0, pagoInicial: "fiado", anticipo: Number.NaN, formaPago: null, ciudadEntrega: "", notas: "", notaInterna: "" };

describe("alta de un fiado", () => {
  test("sin abono no pide forma de pago y no cobra nada", () => {
    expect(validarNuevoPedido(venta)).toEqual([]);
    expect(pagoInicialDe(venta)).toBe(0);
  });

  test("con abono pide la forma y no puede ser el total", () => {
    expect(validarNuevoPedido({ ...venta, anticipo: 300 }).map((p) => p.campo)).toEqual(["forma"]);
    expect(validarNuevoPedido({ ...venta, anticipo: 300, formaPago: "efectivo" })).toEqual([]);
    expect(pagoInicialDe({ ...venta, anticipo: 300 })).toBe(300);
    expect(validarNuevoPedido({ ...venta, anticipo: 1200, formaPago: "efectivo" }).map((p) => p.campo)).toEqual(["anticipo"]);
    expect(validarNuevoPedido({ ...venta, anticipo: -5, formaPago: "efectivo" }).map((p) => p.campo)).toEqual(["anticipo"]);
  });

  test("no se puede fiar sin datos del cliente", () => {
    expect(validarVentaRapida(venta, { tipo: "mostrador", id: 4 }).map((p) => p.campo)).toContain("pago");
    expect(validarVentaRapida(venta, { tipo: "nuevo", nombre: "Luis", telefono: "" })).toEqual([]);
  });

  test("el servicio manda el abono y la forma solo si dejó algo", async () => {
    const creados: NuevoPedido[] = [];
    const repo = { crearPedido: async (n: NuevoPedido) => { creados.push(n); return 1; } } as unknown as RepositorioVentas;
    const s = new ServicioVentas(repo);
    await s.crearPedido({ ...venta, formaPago: "efectivo" });
    await s.crearPedido({ ...venta, anticipo: 200, formaPago: "transferencia" });
    expect(creados.map((n) => [n.pagoInicial, n.anticipo, n.formaPago])).toEqual([["fiado", 0, null], ["fiado", 200, "transferencia"]]);
  });

  test("al entregar con saldo se avisa que quedará fiado", () => {
    expect(advertenciaAlAvanzar({ anticipo: 200, saldo: 800 }, "entregado")).toMatch(/fiado/);
  });
});

describe("quién me debe", () => {
  const lista = [
    pedido({ id: 1, saldo: 500, anticipo: 500, historial: [{ estado: "entregado", fecha: "2026-11-10T12:00:00Z" }], pagos: [{ id: 1, monto: 500, forma: "efectivo", nota: null, fecha: "2026-11-15T12:00:00Z" }] }),
    pedido({ id: 2, saldo: 1000, historial: [{ estado: "entregado", fecha: "2026-11-01T12:00:00Z" }] }),
    pedido({ id: 3, clienteId: 2, clienteNombre: "Beto", clienteTelefono: null, saldo: 300, historial: [{ estado: "entregado", fecha: "2026-11-20T12:00:00Z" }] }),
    pedido({ id: 4, saldo: 0, anticipo: 1000 }),
    pedido({ id: 5, estado: "comprado", saldo: 700 }),
    pedido({ id: 6, estado: "cancelado", saldo: 900 }),
  ];

  test("solo cuentan los entregados con saldo", () => {
    expect(lista.filter(esFiado).map((p) => p.id)).toEqual([1, 2, 3]);
  });

  test("agrupa por cliente, el que más debe primero, fiados del más viejo al más nuevo", () => {
    const d = deudores(lista);
    expect(d.map((x) => [x.nombre, x.debe])).toEqual([["Ana Martínez", 1500], ["Beto", 300]]);
    expect(d[0]!.pedidos.map((p) => p.id)).toEqual([2, 1]);
    expect(d[0]!.desde).toBe("2026-11-01T12:00:00Z");
    expect(d[0]!.ultimoAbono).toEqual({ monto: 500, fecha: "2026-11-15T12:00:00Z" });
    expect(d[1]!.ultimoAbono).toBeNull();
  });

  test("el resumen de pedidos suma lo fiado", () => {
    const r = resumirPedidos(lista);
    expect([r.fiado, r.deudores]).toEqual([1800, 2]);
  });

  test("días debiendo", () => {
    expect(diasDesde("2026-11-01T12:00:00Z", new Date("2026-11-13T13:00:00Z"))).toBe(12);
    expect(diasDesde("2026-12-01T12:00:00Z", new Date("2026-11-13T13:00:00Z"))).toBe(0);
  });

  test("recordatorio de WhatsApp con lo que debe", () => {
    const [ana, beto] = deudores(lista);
    expect(mensajeRecordatorio(ana!)).toContain("Hola Ana");
    expect(mensajeRecordatorio(ana!)).toContain("$1,500");
    expect(mensajeRecordatorio(beto!)).toContain("tu Lattafa Khamrah");
  });
});

describe("abonos", () => {
  test("se reparten del fiado más viejo al más nuevo", () => {
    const ps = [{ id: 2, saldo: 1000 }, { id: 1, saldo: 500 }];
    expect(repartirAbono(ps, 300)).toEqual([[2, 300]]);
    expect(repartirAbono(ps, 1200)).toEqual([[2, 1000], [1, 200]]);
    expect(repartirAbono(ps, 1500)).toEqual([[2, 1000], [1, 500]]);
    expect(repartirAbono(ps, 0)).toEqual([]);
  });

  test("validación del abono", () => {
    expect(validarAbono({ debe: 500 }, 600, "efectivo").map((p) => p.campo)).toEqual(["monto"]);
    expect(validarAbono({ debe: 500 }, Number.NaN, null).map((p) => p.campo)).toEqual(["monto", "forma"]);
    expect(validarAbono({ debe: 500 }, 500, "efectivo")).toEqual([]);
  });

  test("el servicio registra un pago por pedido y cuenta los saldados", async () => {
    const pagos: [number, number, FormaPago, string][] = [];
    const repo = {
      registrarPago: async (id: number, m: number, f: FormaPago, n: string) => { pagos.push([id, m, f, n]); },
    } as unknown as RepositorioVentas;
    const [ana] = deudores([
      pedido({ id: 1, saldo: 500, historial: [{ estado: "entregado", fecha: "2026-11-10T12:00:00Z" }] }),
      pedido({ id: 2, saldo: 1000, historial: [{ estado: "entregado", fecha: "2026-11-01T12:00:00Z" }] }),
    ]);
    const s = new ServicioVentas(repo);
    expect(await s.abonar(ana!, 1200, "transferencia", " ref 9 ")).toBe(1);
    expect(pagos).toEqual([[2, 1000, "transferencia", "ref 9"], [1, 200, "transferencia", "ref 9"]]);
    await expect(s.abonar(ana!, 2000, "efectivo")).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(pagos).toHaveLength(2);
  });
});


describe("cambiar el precio de un pedido", () => {
  test("se puede en abiertos y fiados; no en pagados ni cancelados", () => {
    expect(puedeCambiarPrecio({ estado: "entregado", saldo: 899 })).toBe(true);
    expect(puedeCambiarPrecio({ estado: "apartado", saldo: 0 })).toBe(true);
    expect(puedeCambiarPrecio({ estado: "entregado", saldo: 0 })).toBe(false);
    expect(puedeCambiarPrecio({ estado: "cancelado", saldo: 500 })).toBe(false);
  });
  test("más barato queda como descuento; más caro, como precio nuevo", () => {
    expect(cambioDePrecio({ precioPactado: 1149, descuento: 0 }, 1000)).toEqual({ precioPactado: 1000, descuento: 149 });
    expect(cambioDePrecio({ precioPactado: 1000, descuento: 149 }, 1149)).toEqual({ precioPactado: 1149, descuento: 0 });
    expect(cambioDePrecio({ precioPactado: 1000, descuento: 149 }, 1300)).toEqual({ precioPactado: 1300, descuento: 0 });
  });
  test("nunca por debajo de lo que ya pagó", () => {
    const p = { precioPactado: 1149, descuento: 0, anticipo: 250 };
    expect(validarCambios(p, cambioDePrecio(p, 200)).map((x) => x.campo)).toEqual(["precio"]);
    expect(validarCambios(p, cambioDePrecio(p, Number.NaN)).map((x) => x.campo)).toContain("precio");
    expect(validarCambios(p, cambioDePrecio(p, 250))).toEqual([]);
  });
});

describe("cambiar quién debe", () => {
  const luis = { id: 7, nombre: "Luis", telefono: "3300000000" } as ClienteAdmin;
  function montar(falla: "boletos" | "pedidos" | null = null) {
    const pasos: unknown[] = [];
    const repo = {
      guardarCliente: async () => 9,
      cambiarClienteDePedidos: async (ids: number[], id: number) => { if (falla === "pedidos") throw new Error("sin red"); pasos.push(["pedidos", ids, id]); },
      renombrarBoletosDePedidos: async (ids: number[], nombre: string, tel: string | null) => { if (falla === "boletos") throw new Error("sin red"); pasos.push(["boletos", ids, nombre, tel]); },
    } as unknown as RepositorioVentas;
    return { pasos, s: new ServicioVentas(repo) };
  }
  const dos = [pedido({ id: 1 }), pedido({ id: 2 })];

  test("pasa los pedidos y sus boletos a la otra persona", async () => {
    const { pasos, s } = montar();
    expect(await s.cambiarCliente(dos, { tipo: "existente", id: 7 }, [luis])).toEqual({ clienteId: 7, nombre: "Luis", boletosAlDia: true });
    expect(pasos).toEqual([["pedidos", [1, 2], 7], ["boletos", [1, 2], "Luis", "3300000000"]]);
  });
  test("cliente nuevo: avisa su id aunque después falle, para no duplicarlo", async () => {
    const { s } = montar("pedidos");
    let creado = 0;
    await expect(s.cambiarCliente(dos, { tipo: "nuevo", nombre: "Eva", telefono: "" }, [], (id) => { creado = id; })).rejects.toThrow("sin red");
    expect(creado).toBe(9);
  });
  test("si solo falla el boleto, el cambio queda y se avisa", async () => {
    expect((await montar("boletos").s.cambiarCliente(dos, { tipo: "existente", id: 7 }, [luis])).boletosAlDia).toBe(false);
  });
  test("no acepta a la misma persona, a nadie, mostrador ni una lista vacía", () => {
    const campos = (...a: Parameters<typeof validarCambioDeCliente>) => validarCambioDeCliente(...a).map((x) => x.campo);
    expect(campos(dos, { tipo: "existente", id: 1 })).toEqual(["cliente"]);
    expect(campos(dos, { tipo: "existente", id: null })).toEqual(["cliente"]);
    expect(campos(dos, { tipo: "mostrador", id: 3 })).toEqual(["cliente"]);
    expect(campos([], { tipo: "existente", id: 7 })).toEqual(["pedidos"]);
    expect(campos(dos, { tipo: "nuevo", nombre: "Eva", telefono: "12" })).toEqual(["cliente-telefono"]);
    expect(campos([pedido({ id: 1, estado: "cancelado" })], { tipo: "existente", id: 7 })).toEqual(["pedidos"]);
  });
});
