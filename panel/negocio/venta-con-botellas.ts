/**
 * Venta rápida con botellas: en el tianguis, en la misma venta pueden ir
 * decants y frascos completos. Los decants se guardan juntos (como
 * siempre) y cada botella es una venta normal (descuenta su pieza del
 * inventario y entra a la rifa de botellas, o a la de body mist).
 *
 * Aquí se reparte el cobro: si es fiado y dejó algo a cuenta, el
 * anticipo cubre primero los decants y luego las botellas, en orden.
 * Lo que queda cubierto por completo se registra como pagado.
 */
import type { FormaPago, NuevoPedido } from "../../compartido/tipos";
import type { ProblemaDeCampo } from "./errores";

export interface BotellaEnVenta {
  presentacionId: number;
  /** precio final (ya con descuento, si lo escribiste a mano) */
  precio: number;
}

export interface CobroDecants {
  pago: "pagado" | "fiado";
  abono: number;
  formaPago: FormaPago | null;
}

export interface PlanDeCobro {
  /** null si en la venta no hay decants */
  decants: CobroDecants | null;
  /** una venta por botella, sin cliente (se pone al guardar) */
  botellas: NuevoPedido[];
}

export interface DatosDeCobro {
  totalDecants: number;
  hayDecants: boolean;
  botellas: BotellaEnVenta[];
  pago: "pagado" | "fiado";
  /** forma del pago completo, o del anticipo si es fiado */
  forma: FormaPago | null;
  /** lo que dejó a cuenta (solo fiado) */
  anticipo: number;
  notaInterna: string;
}

export const totalBotellas = (b: BotellaEnVenta[]) => b.reduce((s, x) => s + x.precio, 0);

function botella(b: BotellaEnVenta, pagoInicial: NuevoPedido["pagoInicial"], anticipo: number, forma: FormaPago | null, notaInterna: string): NuevoPedido {
  return {
    clienteId: null,
    presentacionId: b.presentacionId,
    precioLista: b.precio,
    descuento: 0,
    pagoInicial,
    anticipo,
    formaPago: forma,
    ciudadEntrega: "",
    notas: "",
    notaInterna,
  };
}

export function planDeCobro(d: DatosDeCobro): PlanDeCobro {
  // la nota interna va en los decants; si no hay, en la primera botella
  const notaBotella = (i: number) => (!d.hayDecants && i === 0 ? d.notaInterna : "");
  if (d.pago === "pagado") {
    return {
      decants: d.hayDecants ? { pago: "pagado", abono: 0, formaPago: d.forma } : null,
      botellas: d.botellas.map((b, i) => botella(b, "venta-directa", 0, d.forma, notaBotella(i))),
    };
  }
  let resto = Number.isFinite(d.anticipo) && d.anticipo > 0 ? d.anticipo : 0;
  let decants: CobroDecants | null = null;
  if (d.hayDecants) {
    const parte = Math.min(resto, d.totalDecants);
    resto -= parte;
    decants = parte > 0 && parte >= d.totalDecants
      ? { pago: "pagado", abono: 0, formaPago: d.forma }
      : { pago: "fiado", abono: parte, formaPago: parte > 0 ? d.forma : null };
  }
  const botellas = d.botellas.map((b, i) => {
    const parte = Math.min(resto, b.precio);
    resto -= parte;
    return parte > 0 && parte >= b.precio
      ? botella(b, "venta-directa", 0, d.forma, notaBotella(i))
      : botella(b, "fiado", parte, parte > 0 ? d.forma : null, notaBotella(i));
  });
  return { decants, botellas };
}

/** Lo que se revisa del cobro cuando hay botellas (los decants se revisan aparte). */
export function problemasDeBotellas(d: DatosDeCobro): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (d.botellas.some((b) => !Number.isFinite(b.precio) || b.precio <= 0)) {
    p.push({ campo: "precio", mensaje: "El precio de la botella debe ser mayor que cero." });
  }
  if (d.pago === "fiado" && d.botellas.length) {
    const total = (d.hayDecants ? d.totalDecants : 0) + totalBotellas(d.botellas);
    if (Number.isFinite(d.anticipo) && d.anticipo < 0) p.push({ campo: "abono", mensaje: "No puede ser negativo." });
    else if (d.anticipo >= total) p.push({ campo: "abono", mensaje: "Eso ya es el precio completo: cóbralo con Efectivo o Transferencia." });
    if (d.anticipo > 0 && !d.forma) p.push({ campo: "forma", mensaje: "Elige cómo dejó el anticipo." });
  }
  return p;
}
