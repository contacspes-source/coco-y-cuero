import { describe, expect, test } from "vitest";
import type { PedidoAdmin } from "../compartido/tipos";
import { cobradoPorForma, diasConVentas, horaMexico, masVendidos, nombreCortoDia, ventasPorHora, ventasPorTamano } from "../panel/negocio/decants-estadisticas";

const pedido = (p: Partial<PedidoAdmin>): PedidoAdmin => ({
  id: 1, estado: "entregado", precioPactado: 60, descuento: 0, anticipo: 60, saldo: 0, ciudadEntrega: null, direccionEnvio: null,
  costoReal: 42, costoOrigen: "catalogo", notas: null, notaInterna: null, creadoEn: "2026-11-29T17:00:00Z", actualizadoEn: "2026-11-29T17:00:00Z",
  clienteId: 9, numeroCliente: 9, clienteNombre: "Venta de mostrador", clienteTelefono: null, presentacionId: 70, ml: 5, perfumeId: 7,
  perfume: "Khamrah", marca: "Lattafa", imagenUrl: null, historial: [], pagos: [{ id: 1, monto: 60, forma: "efectivo", nota: null, fecha: "2026-11-29T17:00:00Z" }],
  decantMl: 5, ...p,
});

// 17:00 UTC = 11 AM en México
const lista = [
  pedido({}),
  pedido({ id: 2, creadoEn: "2026-11-29T17:40:00Z", precioPactado: 110, decantMl: 10, presentacionId: 80, costoReal: 70, pagos: [{ id: 2, monto: 110, forma: "transferencia", nota: null, fecha: "2026-11-29T17:40:00Z" }] }),
  pedido({ id: 3, creadoEn: "2026-11-29T20:10:00Z", saldo: 60, pagos: [] }),
  pedido({ id: 4, creadoEn: "2026-11-22T18:00:00Z" }),
  pedido({ id: 5, estado: "cancelado" }),
  pedido({ id: 6, decantMl: null, ml: 100, precioPactado: 900 }),
];

describe("estadísticas de decants", () => {
  test("hora de México", () => {
    expect(horaMexico("2026-11-29T17:00:00Z")).toBe(11);
    expect(horaMexico("2026-11-30T05:30:00Z")).toBe(23);
  });

  test("ventas por hora: de 9 a 17 como mínimo", () => {
    const r = ventasPorHora(lista, "2026-11-29");
    expect(r[0]!.hora).toBe(9);
    expect(r[r.length - 1]!.hora).toBe(17);
    expect(r.find((x) => x.hora === 11)).toEqual({ hora: 11, ventas: 2, ingresos: 170 });
    expect(r.find((x) => x.hora === 14)).toEqual({ hora: 14, ventas: 1, ingresos: 60 });
    expect(r.reduce((s, x) => s + x.ventas, 0)).toBe(3);
  });

  test("se estira si vendiste temprano", () => {
    const r = ventasPorHora([pedido({ creadoEn: "2026-11-29T13:00:00Z" })], "2026-11-29");
    expect(r[0]).toEqual({ hora: 7, ventas: 1, ingresos: 60 });
  });

  test("por tamaño", () => {
    expect(ventasPorTamano(lista, "2026-11-29")).toEqual([
      { ml: 5, ventas: 2, ingresos: 120 },
      { ml: 10, ventas: 1, ingresos: 110 },
    ]);
  });

  test("días con ventas, del más viejo al más nuevo, e incluye hoy aunque esté en ceros", () => {
    expect(diasConVentas(lista, 8, "2026-12-06")).toEqual([
      { dia: "2026-11-22", ventas: 1, ingresos: 60, ganancia: 18 },
      { dia: "2026-11-29", ventas: 3, ingresos: 230, ganancia: 76 },
      { dia: "2026-12-06", ventas: 0, ingresos: 0, ganancia: 0 },
    ]);
    expect(diasConVentas(lista, 1).map((d) => d.dia)).toEqual(["2026-11-29"]);
  });

  test("más vendidos en los últimos días", () => {
    const m = masVendidos(lista, new Date("2026-11-30T00:00:00Z"), 5);
    expect(m.get(70)).toBe(2);
    expect(m.get(80)).toBe(1);
  });

  test("cobrado por forma y fiado", () => {
    expect(cobradoPorForma(lista, "2026-11-29")).toEqual({ efectivo: 60, transferencia: 110, otro: 0, fiado: 60 });
  });

  test("nombre corto del día", () => {
    expect(nombreCortoDia("2026-12-06", "2026-12-06")).toBe("Hoy");
    expect(nombreCortoDia("2026-11-29", "2026-12-06")).toMatch(/dom 29 nov/);
  });
});
