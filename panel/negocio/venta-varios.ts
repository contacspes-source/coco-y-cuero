/**
 * "+ Venta" y "+ Pedido" con varios artículos: perfumes completos y
 * decants para el mismo cliente, con un solo cobro.
 *
 * En la base cada artículo sigue siendo su propia venta (así Reportes,
 * Inventario, Frascos y las rifas no cambian). Aquí se decide cómo se
 * guarda cada uno y cuánto del pago le toca:
 *
 *   · Se lo lleva (pagó o fiado): los decants van juntos en una sola
 *     operación (descuentan su frasco abierto) y cada perfume aparte
 *     (descuenta su pieza del inventario).
 *   · Para entregar después: cada artículo queda como pedido.
 *
 * Reparto del pago:
 *   · fiado: lo que dejó cubre los artículos en orden, decants primero
 *     (igual que en Decants → Venta rápida).
 *   · anticipo: proporcional al precio, para que todos queden apartados.
 */
import type { FormaPago, FrascoDecant, NuevaVentaDecants, NuevoPedido, PagoInicial } from "../../compartido/tipos";
import { mlEnVenta, validarLineaDecant, type ServicioDecants } from "./decants";
import type { ProblemaDeCampo } from "./errores";
import { validarVentaRapida, type ClienteDeVenta, type ServicioVentas } from "./ventas";

export interface Articulo {
  presentacionId: number;
  /** ml del decant; null = perfume completo */
  decantMl: number | null;
  precioLista: number;
  descuento: number;
}

export interface VentaDeVarios {
  articulos: Articulo[];
  pagoInicial: PagoInicial;
  /** lo que dejó (anticipo o a cuenta), sobre el total */
  anticipo: number;
  formaPago: FormaPago | null;
  ciudadEntrega: string;
  notas: string;
  notaInterna: string;
}

/** Una operación en la base: los decants juntos, o un artículo solo. */
export type PasoDeVenta =
  | { tipo: "decants"; indices: number[]; cobro: number; venta: NuevaVentaDecants }
  | { tipo: "pedido"; indices: [number]; cobro: number; pedido: NuevoPedido };

export interface ArticuloGuardado {
  /** posición en `articulos` */
  indice: number;
  pedidoId: number;
  esDecant: boolean;
}

type FrascoDe = (presentacionId: number) => FrascoDecant | null;

const centavos = (n: number) => Math.round(n * 100) / 100;
const positivo = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export const precioDeArticulo = (a: Pick<Articulo, "precioLista" | "descuento">) => a.precioLista - (a.descuento || 0);
export const totalDeArticulos = (lista: readonly Pick<Articulo, "precioLista" | "descuento">[]) => centavos(lista.reduce((s, a) => s + precioDeArticulo(a), 0));

/** ¿El cliente se lo lleva en este momento? */
export const seLoLleva = (p: PagoInicial): boolean => p === "venta-directa" || p === "fiado";

/** Reparte el anticipo según el precio de cada artículo, en pesos cerrados; la suma siempre es exacta. */
export function repartirAnticipo(precios: readonly number[], anticipo: number): number[] {
  const total = precios.reduce((s, p) => s + p, 0);
  if (!(total > 0) || !(anticipo > 0)) return precios.map(() => 0);
  const partes = precios.map((p) => Math.floor((p * Math.min(anticipo, total)) / total));
  let resto = centavos(Math.min(anticipo, total) - partes.reduce((s, p) => s + p, 0));
  // lo que sobró del redondeo, de a peso, empezando por el primero
  while (resto > 0) {
    let avanzo = false;
    for (let i = 0; i < partes.length && resto > 0; i++) {
      const cabe = Math.min(1, resto, centavos(precios[i]! - partes[i]!));
      if (cabe <= 0) continue;
      partes[i] = centavos(partes[i]! + cabe);
      resto = centavos(resto - cabe);
      avanzo = true;
    }
    if (!avanzo) break;
  }
  return partes;
}

/** Las notas van una sola vez: en lo primero que se guarda. */
export function planDeVenta(d: VentaDeVarios): PasoDeVenta[] {
  const lleva = seLoLleva(d.pagoInicial);
  const orden = d.articulos.map((a, indice) => ({ a, indice }));
  const decants = lleva ? orden.filter((x) => x.a.decantMl !== null) : [];
  const sueltos = lleva ? orden.filter((x) => x.a.decantMl === null) : orden;
  const pasos: PasoDeVenta[] = [];
  let resto = d.pagoInicial === "fiado" ? positivo(d.anticipo) : 0;

  if (decants.length) {
    const total = totalDeArticulos(decants.map((x) => x.a));
    const fiado = d.pagoInicial === "fiado";
    const abono = fiado ? Math.min(resto, total) : 0;
    resto = centavos(resto - abono);
    const pagado = !fiado || abono >= total;
    const cobro = pagado ? total : abono;
    // la venta de decants solo guarda nota interna: ahí se anota también lo demás
    const extra = [d.ciudadEntrega.trim() && `Ciudad: ${d.ciudadEntrega.trim()}`, d.notas.trim() && `Nota para el cliente: ${d.notas.trim()}`];
    pasos.push({
      tipo: "decants",
      indices: decants.map((x) => x.indice),
      cobro,
      venta: {
        clienteId: null,
        lineas: decants.map(({ a }) => ({ presentacionId: a.presentacionId, ml: a.decantMl!, precioLista: a.precioLista, descuento: a.descuento, recordarPrecio: false })),
        pago: pagado ? "pagado" : "fiado",
        abono: pagado ? 0 : abono,
        formaPago: cobro > 0 ? d.formaPago : null,
        notaInterna: [d.notaInterna.trim(), ...(sueltos.length ? [] : extra)].filter(Boolean).join("\n"),
      },
    });
  }

  const partes = d.pagoInicial === "anticipo" ? repartirAnticipo(sueltos.map((x) => precioDeArticulo(x.a)), positivo(d.anticipo)) : [];
  sueltos.forEach(({ a, indice }, i) => {
    const precio = precioDeArticulo(a);
    let pagoInicial = d.pagoInicial;
    let cobro = pagoInicial === "venta-directa" || pagoInicial === "completo" ? precio : 0;
    if (pagoInicial === "anticipo") {
      cobro = partes[i]!;
      pagoInicial = cobro <= 0 ? "nada" : cobro >= precio ? "completo" : "anticipo";
    } else if (pagoInicial === "fiado") {
      cobro = Math.min(resto, precio);
      resto = centavos(resto - cobro);
      if (cobro >= precio) pagoInicial = "venta-directa";
    }
    pasos.push({
      tipo: "pedido",
      indices: [indice],
      cobro,
      pedido: {
        clienteId: null,
        presentacionId: a.presentacionId,
        precioLista: a.precioLista,
        descuento: a.descuento,
        pagoInicial,
        anticipo: cobro,
        formaPago: cobro > 0 ? d.formaPago : null,
        ciudadEntrega: d.ciudadEntrega,
        notas: i === 0 ? d.notas : "",
        notaInterna: i === 0 && !decants.length ? d.notaInterna : "",
        ...(a.decantMl ? { decantMl: a.decantMl } : {}),
      },
    });
  });
  return pasos;
}

/** Un artículo: precio, descuento y, si se lleva el decant, que haya frasco y alcance. */
export function validarArticulo(a: Articulo, lleva: boolean, frascoDe: FrascoDe, anteriores: readonly Articulo[] = []): ProblemaDeCampo[] {
  const ml = a.decantMl ?? 1;
  const apartados = mlEnVenta(anteriores.filter((x) => x.decantMl !== null).map((x) => ({ presentacionId: x.presentacionId, ml: x.decantMl! })), a.presentacionId);
  const p = validarLineaDecant({ presentacionId: a.presentacionId, ml, precioLista: a.precioLista, descuento: a.descuento }, frascoDe(a.presentacionId), apartados);
  // el frasco solo importa si el decant sale ahora
  return p
    .filter((x) => (x.campo !== "frasco" && x.campo !== "ml") || (a.decantMl !== null && lleva))
    .map((x) => (x.campo === "frasco" || x.campo === "ml" ? { ...x, campo: "tamano" } : x));
}

/** Quién y cómo pagó, sobre el total de la venta. */
export function validarCobroDeVarios(d: VentaDeVarios, c: ClienteDeVenta): ProblemaDeCampo[] {
  if (!d.articulos.length) return [{ campo: "presentacion", mensaje: "Elige el perfume y tamaño." }];
  const total = totalDeArticulos(d.articulos);
  // las mismas reglas de una venta de un artículo, con el precio total
  return validarVentaRapida(
    { clienteId: null, presentacionId: d.articulos[0]!.presentacionId, precioLista: total, descuento: 0, pagoInicial: d.pagoInicial, anticipo: d.anticipo, formaPago: d.formaPago, ciudadEntrega: "", notas: "", notaInterna: "" },
    c,
  ).filter((x) => x.campo !== "precio");
}

/**
 * Guarda la venta paso por paso. `alGuardar` avisa cada paso que ya
 * quedó: si uno falla, la pantalla quita los guardados y se puede
 * reintentar el resto sin duplicar nada.
 */
export async function guardarVentaDeVarios(
  d: VentaDeVarios,
  cliente: ClienteDeVenta,
  s: { ventas: Pick<ServicioVentas, "registrarVenta">; decants: Pick<ServicioDecants, "venderVarios"> },
  frascoDe: FrascoDe,
  avisos: { alCrearCliente: (id: number) => void; alGuardar: (paso: PasoDeVenta, guardados: ArticuloGuardado[]) => void },
): Promise<number> {
  let c = cliente;
  let clienteId = 0;
  const alCrear = (id: number) => {
    c = c.tipo === "mostrador" ? { tipo: "mostrador", id } : { tipo: "existente", id };
    avisos.alCrearCliente(id);
  };
  for (const paso of planDeVenta(d)) {
    if (paso.tipo === "decants") {
      const r = await s.decants.venderVarios(paso.venta, frascoDe, c, alCrear);
      clienteId = r.clienteId;
      avisos.alGuardar(paso, r.pedidoIds.map((pedidoId, i) => ({ indice: paso.indices[i]!, pedidoId, esDecant: true })));
    } else {
      const r = await s.ventas.registrarVenta(paso.pedido, c, alCrear);
      clienteId = r.clienteId;
      avisos.alGuardar(paso, [{ indice: paso.indices[0], pedidoId: r.pedidoId, esDecant: Boolean(paso.pedido.decantMl) }]);
    }
  }
  return clienteId;
}
