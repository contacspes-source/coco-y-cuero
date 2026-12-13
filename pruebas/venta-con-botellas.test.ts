import { describe, expect, test } from "vitest";
import { planDeCobro, problemasDeBotellas, totalBotellas, type DatosDeCobro } from "../panel/negocio/venta-con-botellas";
import { validarVentaRapida } from "../panel/negocio/ventas";

const base: DatosDeCobro = {
  totalDecants: 170,
  hayDecants: true,
  botellas: [{ presentacionId: 7, precio: 1300 }, { presentacionId: 8, precio: 900 }],
  pago: "pagado",
  forma: "efectivo",
  anticipo: 0,
  notaInterna: "",
};

describe("venta rápida con botellas", () => {
  test("pagado: decants pagados y cada botella como venta directa con la misma forma", () => {
    const p = planDeCobro(base);
    expect(p.decants).toEqual({ pago: "pagado", abono: 0, formaPago: "efectivo" });
    expect(p.botellas.map((b) => [b.presentacionId, b.precioLista, b.pagoInicial, b.formaPago])).toEqual([
      [7, 1300, "venta-directa", "efectivo"],
      [8, 900, "venta-directa", "efectivo"],
    ]);
    // cada botella pasa las reglas de una venta normal
    for (const b of p.botellas) expect(validarVentaRapida(b, { tipo: "mostrador", id: 1 })).toEqual([]);
  });

  test("solo botellas: sin decants y la nota va en la primera botella", () => {
    const p = planDeCobro({ ...base, hayDecants: false, totalDecants: 0, notaInterna: "regalo" });
    expect(p.decants).toBeNull();
    expect(p.botellas.map((b) => b.notaInterna)).toEqual(["regalo", ""]);
  });

  test("fiado sin anticipo: todo fiado y sin forma de pago", () => {
    const p = planDeCobro({ ...base, pago: "fiado", forma: null });
    expect(p.decants).toEqual({ pago: "fiado", abono: 0, formaPago: null });
    expect(p.botellas.every((b) => b.pagoInicial === "fiado" && b.anticipo === 0 && b.formaPago === null)).toBe(true);
    for (const b of p.botellas) expect(validarVentaRapida(b, { tipo: "existente", id: 3 })).toEqual([]);
  });

  test("fiado con anticipo: cubre primero los decants y luego las botellas en orden", () => {
    const p = planDeCobro({ ...base, pago: "fiado", forma: "transferencia", anticipo: 500 });
    expect(p.decants).toEqual({ pago: "pagado", abono: 0, formaPago: "transferencia" });
    expect(p.botellas[0]).toMatchObject({ pagoInicial: "fiado", anticipo: 330, formaPago: "transferencia" });
    expect(p.botellas[1]).toMatchObject({ pagoInicial: "fiado", anticipo: 0, formaPago: null });
    for (const b of p.botellas) expect(validarVentaRapida(b, { tipo: "existente", id: 3 })).toEqual([]);
  });

  test("fiado con anticipo que no alcanza los decants: abona a los decants", () => {
    const p = planDeCobro({ ...base, pago: "fiado", forma: "efectivo", anticipo: 100 });
    expect(p.decants).toEqual({ pago: "fiado", abono: 100, formaPago: "efectivo" });
    expect(p.botellas.every((b) => b.anticipo === 0)).toBe(true);
  });

  test("fiado: una botella cubierta completa queda como venta directa", () => {
    const p = planDeCobro({ ...base, hayDecants: false, totalDecants: 0, pago: "fiado", forma: "efectivo", anticipo: 1500 });
    expect(p.botellas[0]).toMatchObject({ pagoInicial: "venta-directa", formaPago: "efectivo" });
    expect(p.botellas[1]).toMatchObject({ pagoInicial: "fiado", anticipo: 200, formaPago: "efectivo" });
  });

  test("problemas: precio vacío, anticipo de todo y anticipo sin forma", () => {
    expect(totalBotellas(base.botellas)).toBe(2200);
    expect(problemasDeBotellas({ ...base, botellas: [{ presentacionId: 7, precio: Number.NaN }] }).map((p) => p.campo)).toEqual(["precio"]);
    expect(problemasDeBotellas({ ...base, pago: "fiado", anticipo: 2370 }).map((p) => p.campo)).toEqual(["abono"]);
    expect(problemasDeBotellas({ ...base, pago: "fiado", anticipo: 100, forma: null }).map((p) => p.campo)).toEqual(["forma"]);
    expect(problemasDeBotellas(base)).toEqual([]);
  });
});
