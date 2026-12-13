import { describe, expect, test } from "vitest";
import type { PedidoAdmin, PagoPedido } from "../compartido/tipos";
import { costoDe, costosDeCatalogo, diaDeEntrega, diaMx, resumenCobrado, totalDias } from "../panel/negocio/cobrado";
import { perfume } from "./fabrica";

const pago = (monto: number, fecha: string, id = 1): PagoPedido => ({ id, monto, forma: "efectivo", nota: null, fecha });

function pedido(p: Partial<PedidoAdmin> & { id: number }): PedidoAdmin {
  const anticipo = p.anticipo ?? (p.pagos ?? []).reduce((s, x) => s + x.monto, 0);
  return {
    estado: "entregado", precioPactado: 1000, descuento: 0, anticipo, saldo: (p.precioPactado ?? 1000) - anticipo, ciudadEntrega: null, direccionEnvio: null,
    costoReal: 600, costoOrigen: "catalogo", notas: null, notaInterna: null, creadoEn: "2026-12-01T18:00:00Z", actualizadoEn: "2026-12-01T18:00:00Z",
    clienteId: 1, numeroCliente: 1001, clienteNombre: "Ana", clienteTelefono: null, presentacionId: 10, ml: 100,
    perfumeId: 1, perfume: "Khamrah", marca: "Lattafa", imagenUrl: null, historial: [], pagos: [], decantMl: null, ...p,
  };
}
const entregado = (fecha: string) => [{ estado: "entregado" as const, fecha }];
const DIC = { desde: "2026-12-01", hasta: "2026-12-31" };
const sinCatalogo = new Map();

describe("fechas en hora de México", () => {
  test("un pago a las 11 pm del 5 (hora MX) es del 5, aunque en UTC ya sea 6", () => {
    expect(diaMx("2026-12-06T05:30:00Z")).toBe("2026-12-05");
    expect(diaMx("2026-12-06T07:00:00+00:00")).toBe("2026-12-06");
  });
  test("día de entrega = el último 'entregado' del historial", () => {
    expect(diaDeEntrega(pedido({ id: 1, historial: [...entregado("2026-12-02T18:00:00Z"), { estado: "comprado", fecha: "2026-12-03T18:00:00Z" }, ...entregado("2026-12-04T18:00:00Z")] }))).toBe("2026-12-04");
    expect(diaDeEntrega(pedido({ id: 1, estado: "apartado", historial: entregado("2026-12-02T18:00:00Z") }))).toBeNull();
  });
});

describe("ganancia cobrada y por cobrar", () => {
  test("pagado completo: toda la ganancia ya es tuya", () => {
    const r = resumenCobrado([pedido({ id: 1, historial: entregado("2026-12-05T18:00:00Z"), pagos: [pago(1000, "2026-12-05T18:00:00Z")] })], DIC, "todo", sinCatalogo);
    expect([r.vendido, r.ganancia, r.gananciaYaCobrada, r.gananciaPorCobrar]).toEqual([1000, 400, 400, 0]);
    expect([r.cobrado, r.gananciaCobrada]).toEqual([1000, 400]);
  });

  test("fiado con abono: la ganancia se reparte en proporción a lo pagado", () => {
    // $1 000, costó $600 (40 % ganancia), abonó $500 → $200 cobrada, $200 por cobrar
    const r = resumenCobrado([pedido({ id: 1, historial: entregado("2026-12-05T18:00:00Z"), pagos: [pago(500, "2026-12-05T18:00:00Z")] })], DIC, "todo", sinCatalogo);
    expect([r.vendidoCobrado, r.vendidoPorCobrar]).toEqual([500, 500]);
    expect([r.gananciaYaCobrada, r.gananciaPorCobrar]).toEqual([200, 200]);
    expect(r.gananciaYaCobrada + r.gananciaPorCobrar).toBe(r.ganancia);
  });

  test("abono de un fiado viejo: entra como dinero del periodo, pero no como venta", () => {
    const viejo = pedido({ id: 1, historial: entregado("2026-11-20T18:00:00Z"), pagos: [pago(200, "2026-11-20T18:00:00Z", 1), pago(300, "2026-12-10T18:00:00Z", 2)] });
    const r = resumenCobrado([viejo], DIC, "todo", sinCatalogo);
    expect([r.ventas, r.vendido, r.ganancia]).toEqual([0, 0, 0]);
    expect([r.cobrado, r.gananciaCobrada, r.cobradoDeAntes]).toEqual([300, 120, 300]);
    expect(r.porDia).toEqual([{ fecha: "2026-12-10", ventas: 0, vendido: 0, ganancia: 0, cobrado: 300, gananciaCobrada: 120, fiado: 0 }]);
  });

  test("anticipo de un pedido sin entregar cuenta como dinero que entró", () => {
    const r = resumenCobrado([pedido({ id: 1, estado: "apartado", pagos: [pago(500, "2026-12-03T18:00:00Z")] })], DIC, "todo", sinCatalogo);
    expect([r.ventas, r.cobrado, r.cobradoAnticipos]).toEqual([0, 500, 500]);
  });

  test("cancelados no cuentan", () => {
    const r = resumenCobrado([pedido({ id: 1, estado: "cancelado", pagos: [pago(500, "2026-12-03T18:00:00Z")] })], DIC, "todo", sinCatalogo);
    expect([r.cobrado, r.porDia.length]).toEqual([0, 0]);
  });

  test("filtra frascos y decants", () => {
    const ps = [
      pedido({ id: 1, historial: entregado("2026-12-05T18:00:00Z"), pagos: [pago(1000, "2026-12-05T18:00:00Z")] }),
      pedido({ id: 2, decantMl: 5, precioPactado: 100, costoReal: 40, historial: entregado("2026-12-07T18:00:00Z"), pagos: [pago(100, "2026-12-07T18:00:00Z")] }),
    ];
    expect(resumenCobrado(ps, DIC, "decants", sinCatalogo).vendido).toBe(100);
    expect(resumenCobrado(ps, DIC, "frascos", sinCatalogo).vendido).toBe(1000);
    expect(resumenCobrado(ps, DIC, "todo", sinCatalogo).vendido).toBe(1100);
  });
});

describe("por día", () => {
  test("cada día con su venta, lo cobrado y lo que quedó fiado; más reciente primero", () => {
    const ps = [
      pedido({ id: 1, historial: entregado("2026-12-05T18:00:00Z"), pagos: [pago(1000, "2026-12-05T18:00:00Z")] }),
      pedido({ id: 2, historial: entregado("2026-12-05T20:00:00Z"), pagos: [pago(250, "2026-12-05T20:00:00Z", 2), pago(250, "2026-12-08T20:00:00Z", 3)] }),
    ];
    const r = resumenCobrado(ps, DIC, "todo", sinCatalogo);
    expect(r.porDia.map((d) => [d.fecha, d.ventas, d.vendido, d.ganancia, d.cobrado, d.gananciaCobrada, d.fiado])).toEqual([
      ["2026-12-08", 0, 0, 0, 250, 100, 0],
      ["2026-12-05", 2, 2000, 800, 1250, 500, 500],
    ]);
    const t = totalDias(r.porDia);
    expect([t.cobrado, t.gananciaCobrada]).toEqual([r.cobrado, r.gananciaCobrada]);
  });
});

describe("costo", () => {
  test("sin costo real usa el catálogo; en decants la parte del frasco", () => {
    const cat = costosDeCatalogo([perfume({ presentaciones: [{ id: 10, ml: 100, precioVenta: 1500, costo: 800 }] })]);
    expect(costoDe({ costoReal: null, presentacionId: 10, decantMl: null }, cat)).toBe(800);
    expect(costoDe({ costoReal: null, presentacionId: 10, decantMl: 5 }, cat)).toBe(40);
    expect(costoDe({ costoReal: 700, presentacionId: 10, decantMl: null }, cat)).toBe(700);
    expect(costoDe({ costoReal: null, presentacionId: 99, decantMl: null }, cat)).toBeNull();
  });
});
