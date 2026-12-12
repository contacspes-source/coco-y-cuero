import { describe, expect, test } from "vitest";
import type { CambioDeEstado, Cotizacion, CotizacionEditable, ProductoCotizado } from "../compartido/preventa";
import type { NuevoPedido } from "../compartido/tipos";
import type { RepositorioPreventa } from "../panel/datos/contratos";
import { aCotizacion } from "../panel/datos/repositorio-preventa";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import { tituloDeRuta, seccionDe } from "../panel/negocio/navegacion";
import {
  ServicioPreventa,
  anticipoDe,
  anticipoPendiente,
  bajoCosto,
  copiaDe,
  cotizacionNueva,
  filtrar,
  fmtDia,
  hojaCotizacion,
  nombreParaCliente,
  mensajeCotizacion,
  mensajeDeEstado,
  precioConDescuento,
  renglonDe,
  resumen,
  saldo,
  siguienteEstado,
  sumarDias,
  totales,
  validarCotizacion,
  vencida,
  ventasDeEntrega,
} from "../panel/negocio/preventa";

const khamrah: ProductoCotizado = { presentacionId: 11, descripcion: "Lattafa Khamrah 100 ml", precioLista: 1200, costo: 700, precio: 1000, cantidad: 2 };
const asad: ProductoCotizado = { presentacionId: 22, descripcion: "Lattafa Asad 100 ml", precioLista: 900, costo: null, precio: 900, cantidad: 1 };

const cot = (parcial: Partial<Cotizacion> = {}): Cotizacion => ({
  id: 5,
  clienteId: 3,
  descuentoPct: 0,
  anticipoPct: 50,
  vigencia: "2026-12-14",
  entregaEstimada: null,
  estado: "cotizada",
  notas: null,
  pedidos: [],
  creadaEn: "2026-12-07T18:00:00Z",
  actualizadaEn: "2026-12-07T18:00:00Z",
  productos: [khamrah, asad],
  pagos: [],
  eventos: [],
  ...parcial,
});

const pago = (monto: number) => ({ id: monto, monto, forma: "efectivo" as const, nota: null, creadoEn: "2026-12-07T19:00:00Z" });

function repoFalso() {
  const llamadas: { estados: CambioDeEstado[]; pagos: number[]; guardadas: CotizacionEditable[] } = { estados: [], pagos: [], guardadas: [] };
  const repo: RepositorioPreventa = {
    listar: async () => [],
    guardar: async (c) => { llamadas.guardadas.push(c); return 9; },
    cambiarEstado: async (_id, cambio) => { llamadas.estados.push(cambio); },
    registrarPago: async (_id, monto) => { llamadas.pagos.push(monto); },
    borrarPago: async () => {},
    borrar: async () => {},
  };
  return { repo, llamadas };
}

describe("cuentas", () => {
  test("totales: piezas, precio de página, lo que cobras, ahorro y ganancia", () => {
    const t = totales([khamrah, asad]);
    expect(t).toEqual({ piezas: 3, lista: 3300, total: 2900, ahorro: 400, costo: 1400, ganancia: 600, sinCosto: 1 });
  });

  test("sin costos: ganancia null", () => {
    expect(totales([asad]).ganancia).toBeNull();
  });

  test("descuento general redondeado a $10", () => {
    expect(precioConDescuento(1199, 10)).toBe(1080);
    expect(precioConDescuento(1200, 0)).toBe(1200);
    expect(precioConDescuento(15, 90)).toBe(10);
  });

  test("anticipo redondeado hacia arriba a $10, sin pasarse del total", () => {
    expect(anticipoDe(2900, 50)).toBe(1450);
    expect(anticipoDe(2905, 50)).toBe(1460);
    expect(anticipoDe(100, 100)).toBe(100);
    expect(anticipoDe(1000, 0)).toBe(0);
  });

  test("saldo y anticipo pendiente con pagos", () => {
    const c = cot({ pagos: [pago(1000)] });
    expect(saldo(c)).toBe(1900);
    expect(anticipoPendiente(c)).toBe(450);
  });

  test("avisa los precios por debajo del costo", () => {
    expect(bajoCosto([{ ...khamrah, precio: 650 }, asad])).toEqual([0]);
  });

  test("renglón nuevo desde el catálogo con el descuento", () => {
    expect(renglonDe({ presentacionId: 11, marca: "Lattafa", nombre: "Khamrah", ml: 100, precio: 1200, costo: 700 }, 10)).toEqual({
      presentacionId: 11, descripcion: "Lattafa Khamrah 100 ml", precioLista: 1200, costo: 700, precio: 1080, cantidad: 1,
    });
  });
});

describe("fechas y estados", () => {
  test("vigencia de 7 días y vencida", () => {
    const n = cotizacionNueva("2026-12-07", 3);
    expect(n.vigencia).toBe("2026-12-14");
    expect(vencida(cot({ vigencia: "2026-12-06" }), "2026-12-07")).toBe(true);
    expect(vencida(cot({ vigencia: "2026-12-06", estado: "aceptada" }), "2026-12-07")).toBe(false);
    expect(sumarDias("2026-12-30", 3)).toBe("2027-01-02");
    expect(fmtDia("2026-12-09")).toBe("9 dic");
  });

  test("flujo: de cotizada a entregada", () => {
    expect(siguienteEstado("cotizada")).toBe("aceptada");
    expect(siguienteEstado("recibida")).toBe("entregada");
    expect(siguienteEstado("entregada")).toBeNull();
    expect(siguienteEstado("cancelada")).toBeNull();
  });

  test("copia para otra persona: sin cliente ni id, vigencia nueva", () => {
    const c = copiaDe(cot(), "2026-12-20", null);
    expect(c.id).toBeNull();
    expect(c.clienteId).toBeNull();
    expect(c.vigencia).toBe("2026-12-27");
    expect(c.productos).toHaveLength(2);
  });
});

describe("validación", () => {
  test("pide cliente y perfumes", () => {
    const campos = validarCotizacion(cotizacionNueva("2026-12-07", null)).map((p) => p.campo);
    expect(campos).toEqual(["cliente", "productos"]);
  });

  test("precio vacío o piezas fuera de rango", () => {
    const c = { ...cotizacionNueva("2026-12-07", 3), productos: [{ ...khamrah, precio: Number.NaN }, { ...asad, cantidad: 0 }] };
    expect(validarCotizacion(c).map((p) => p.campo)).toEqual(["producto-0", "producto-1"]);
  });
});

describe("mensajes", () => {
  test("la cotización lista cada perfume con su precio, nunca el costo", () => {
    const m = mensajeCotizacion(cot(), "Ana López");
    expect(m).toContain("Hola Ana, esta es tu cotización #5 de Coco & Cuero");
    expect(m).toContain("• 2 × Lattafa Khamrah 100 ml: $1,000 c/u (en la página $1,200)");
    expect(m).toContain("• Lattafa Asad 100 ml: $900");
    expect(m).toContain("Total: $2,900 por 3 piezas.");
    expect(m).toContain("Te ahorras $400.");
    expect(m).toContain("anticipo de $1,450");
    expect(m).toContain("Precios válidos hasta el 14 dic.");
    expect(m).not.toContain("700");
  });

  test("mensaje por estado", () => {
    expect(mensajeDeEstado(cot({ estado: "aceptada" }), "Ana")).toContain("anticipo de $1,450");
    expect(mensajeDeEstado(cot({ estado: "recibida", pagos: [pago(1450)] }), "Ana")).toContain("Quedan $1,450 por pagar");
    expect(mensajeDeEstado(cot({ estado: "cancelada" }), "Ana")).toBeNull();
  });
});

describe("lista", () => {
  const lista = [
    cot({ id: 1 }),
    cot({ id: 2, estado: "anticipo", pagos: [pago(1450)] }),
    cot({ id: 3, estado: "entregada" }),
    cot({ id: 4, estado: "aceptada", clienteId: 8 }),
  ];
  const nombre = (id: number) => (id === 8 ? "Beto Pérez" : "Ana López");

  test("filtros", () => {
    expect(filtrar(lista, "activas", "", nombre).map((c) => c.id)).toEqual([1, 2, 4]);
    expect(filtrar(lista, "cotizadas", "", nombre).map((c) => c.id)).toEqual([1, 4]);
    expect(filtrar(lista, "preventas", "", nombre).map((c) => c.id)).toEqual([2]);
    expect(filtrar(lista, "terminadas", "", nombre).map((c) => c.id)).toEqual([3]);
  });

  test("busca por persona o perfume, sin acentos", () => {
    expect(filtrar(lista, "activas", "perez", nombre).map((c) => c.id)).toEqual([4]);
    expect(filtrar(lista, "activas", "khamrah #2", nombre).map((c) => c.id)).toEqual([2]);
  });

  test("resumen", () => {
    expect(resumen(lista, "2026-12-07")).toEqual({ porResponder: 1, anticiposPorCobrar: 1450, porPedir: 1, porEntregar: 0, saldoPorCobrar: 1450, anticiposEnMano: 1450 });
  });
});

describe("al entregar", () => {
  test("una venta por pieza, repartiendo lo pagado; lo que falta queda fiado", () => {
    const v = ventasDeEntrega(cot({ pagos: [pago(1450)] }), "transferencia");
    expect(v.map((x) => [x.presentacionId, x.precioLista, x.descuento, x.pagoInicial, x.anticipo, x.formaPago])).toEqual([
      [11, 1200, 200, "venta-directa", 0, "transferencia"],
      [11, 1200, 200, "fiado", 450, "transferencia"],
      [22, 900, 0, "fiado", 0, null],
    ]);
    expect(v.every((x) => x.clienteId === 3 && x.notaInterna === "Cotización #5")).toBe(true);
  });

  test("pagado completo: todas como venta directa", () => {
    const v = ventasDeEntrega(cot({ pagos: [pago(2900)] }), "efectivo");
    expect(v.map((x) => x.pagoInicial)).toEqual(["venta-directa", "venta-directa", "venta-directa"]);
  });
});

describe("ServicioPreventa", () => {
  test("un pago que cubre el anticipo pasa sola a «Anticipo»", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioPreventa(repo, async () => 1);
    expect(await s.registrarPago(cot({ estado: "aceptada" }), 1450, "efectivo", "")).toBe("anticipo");
    expect(llamadas.estados).toEqual([{ estado: "anticipo" }]);
    expect(await s.registrarPago(cot({ estado: "aceptada" }), 500, "efectivo", "")).toBe("aceptada");
  });

  test("no deja cobrar más de lo que debe", async () => {
    const s = new ServicioPreventa(repoFalso().repo, async () => 1);
    await expect(s.registrarPago(cot(), 3000, "efectivo", "")).rejects.toBeInstanceOf(ErrorDeValidacion);
  });

  test("sin anticipo no se pide al proveedor", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioPreventa(repo, async () => 1);
    await expect(s.cambiarEstado(cot({ estado: "aceptada" }), { estado: "pedida" })).rejects.toBeInstanceOf(ErrorDeValidacion);
    await s.cambiarEstado(cot({ estado: "anticipo", pagos: [pago(1450)] }), { estado: "pedida", entregaEstimada: "2026-12-20" });
    expect(llamadas.estados).toEqual([{ estado: "pedida", entregaEstimada: "2026-12-20" }]);
  });

  test("entregar registra cada pieza como venta y marca entregada", async () => {
    const { repo, llamadas } = repoFalso();
    const ventas: NuevoPedido[] = [];
    const s = new ServicioPreventa(repo, async (n) => { ventas.push(n); return 100 + ventas.length; });
    expect(await s.entregar(cot({ estado: "recibida", pagos: [pago(2900)] }))).toEqual([101, 102, 103]);
    expect(ventas).toHaveLength(3);
    expect(llamadas.estados.at(-1)).toEqual({ estado: "entregada", pedidos: [101, 102, 103] });
  });

  test("si falla a la mitad, al reintentar sigue con las que faltan", async () => {
    const { repo, llamadas } = repoFalso();
    let n = 0;
    const s = new ServicioPreventa(repo, async () => { n++; if (n === 2) throw new Error("sin red"); return 200 + n; });
    await expect(s.entregar(cot({ estado: "anticipo", pagos: [pago(1450)] }))).rejects.toThrow("sin red");
    expect(llamadas.estados.at(-1)).toEqual({ estado: "anticipo", pedidos: [201] });
    // la base ya guardó el primer pedido
    expect(await s.entregar(cot({ estado: "anticipo", pagos: [pago(1450)], pedidos: [201] }))).toHaveLength(3);
    expect(llamadas.estados.at(-1)).toEqual({ estado: "entregada", pedidos: [201, 203, 204] });
  });

  test("no se entrega antes de que acepte", async () => {
    const s = new ServicioPreventa(repoFalso().repo, async () => 1);
    await expect(s.entregar(cot())).rejects.toBeInstanceOf(ErrorDeValidacion);
  });

  test("guardar valida antes de llamar a la base", async () => {
    const { repo, llamadas } = repoFalso();
    const s = new ServicioPreventa(repo, async () => 1);
    await expect(s.guardar(cotizacionNueva("2026-12-07", null))).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.guardadas).toHaveLength(0);
    expect(await s.guardar({ ...cotizacionNueva("2026-12-07", 3), productos: [khamrah] })).toBe(9);
  });
});

describe("datos y navegación", () => {
  test("lee la fila de Supabase", () => {
    const c = aCotizacion(
      { id: "5", cliente_id: 3, descuento_pct: "10", anticipo_pct: "50", vigencia: "2026-12-14", entrega_estimada: null, estado: "pedida", notas: null, pedidos: [7, 8], creada_en: "x" },
      [{ presentacion_id: 11, descripcion: "Khamrah", precio_lista: "1200", costo: null, precio: "1000", cantidad: 2 }],
      [],
      [{ estado: "cotizada", creado_en: "y" }],
    );
    expect(c.descuentoPct).toBe(10);
    expect(c.estado).toBe("pedida");
    expect(c.pedidos).toEqual([7, 8]);
    expect(c.productos[0]).toEqual({ presentacionId: 11, descripcion: "Khamrah", precioLista: 1200, costo: null, precio: 1000, cantidad: 2 });
  });

  test("títulos y menú", () => {
    expect(tituloDeRuta("#/preventa")).toBe("Cotizaciones");
    expect(tituloDeRuta("#/preventa/nueva?cliente=3")).toBe("Nueva cotización");
    expect(tituloDeRuta("#/preventa/12")).toBe("Cotización #12");
    expect(seccionDe("#/preventa/12/editar")).toBe("#/preventa");
  });
});

describe("imagen para el cliente", () => {
  test("nombre sin la marca repetida y sin gritar", () => {
    expect(nombreParaCliente("Versace Versace Dylan Blue 100 ml")).toBe("Versace Dylan Blue 100 ml");
    expect(nombreParaCliente("Giorgio Armani Giorgio Armani Acqua di Giò Parfum 100 ml")).toBe("Giorgio Armani Acqua di Giò Parfum 100 ml");
    expect(nombreParaCliente("Jean Paul Gaultier PERFUME JEAN PAUL GAULTIER LE MALE INTENSE 125 ml")).toBe("Jean Paul Gaultier Perfume Le Male Intense 125 ml");
    expect(nombreParaCliente("Carolina Herrera CH Men 200 ml")).toBe("Carolina Herrera CH Men 200 ml");
    expect(nombreParaCliente("Lattafa Khamrah 100 ml")).toBe("Lattafa Khamrah 100 ml");
    expect(nombreParaCliente("Afnan 9PM EDP 100 ml")).toBe("Afnan 9PM EDP 100 ml");
  });

  test("la hoja no lleva costo ni ganancia y explica el anticipo", () => {
    const hoja = hojaCotizacion(cot({ entregaEstimada: "2026-12-20" }), "Mariana");
    expect(hoja.titulo).toBe("Cotización #5");
    expect(hoja.renglones).toEqual([
      { nombre: "Lattafa Khamrah 100 ml", cantidad: 2, precio: 1000, antes: 1200, importe: 2000, presentacionId: 11 },
      { nombre: "Lattafa Asad 100 ml", cantidad: 1, precio: 900, antes: null, importe: 900, presentacionId: 22 },
    ]);
    expect(hoja.total).toBe(2900);
    expect(hoja.ahorro).toBe(400);
    expect(hoja.condiciones[0]).toBe("Apartas con $1,450 y el resto ($1,450) al entregar.");
    expect(hoja.condiciones).toHaveLength(3);
    expect(JSON.stringify(hoja)).not.toMatch(/costo|ganancia|700/);
  });
});
