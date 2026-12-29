/** Piezas nuevas del panel: lecturas completas, frescura, pedidos por página, análisis y clientes. */
import { describe, expect, test } from "vitest";
import type { ClienteAdmin, PedidoAdmin, VentaLigera } from "../compartido/tipos";
import { diaDeMexico, diaSiguiente, faltaEnEsquema, filasSiExiste, inicioDelDia, todasLasFilas } from "../panel/datos/consulta";
import { conAvisoDeCambios, crearFrescura, esLectura } from "../panel/negocio/frescura";
import {
  FILTRO_INICIAL,
  estadoDePago,
  hayFiltros,
  historialDeCambios,
  normalizarFiltro,
  palabrasDeBusqueda,
  rangoDePagina,
  resumenDePendientes,
  totalDePaginas,
} from "../panel/negocio/pedidos-consulta";
import {
  inventarioBajo,
  inventarioInmovilizado,
  menosVendidos,
  periodoAnterior,
  resumirVentas,
  serieDeVentas,
  valorDeInventario,
  ventasPorMarca,
  ventasPorProducto,
} from "../panel/negocio/analisis";
import { costosDeCatalogo } from "../panel/negocio/cobrado";
import { avisoAlUnir, cuentasPorGrupo, diasDesde, estaEnGrupo, ordenarClientes, posiblesDuplicados, problemaAlUnir, resumenDeCliente, sePuedeUnir, sugerirElQueQueda, ticketPromedio, traeDetalle } from "../panel/negocio/clientes";
import { estaParado, filtrarInventario, resumirInventario, type FilaInventario } from "../panel/negocio/inventario";
import { perfume } from "./fabrica";

// ------------------------------------------------------------------
describe("lecturas completas (consulta.ts)", () => {
  const tabla = Array.from({ length: 25 }, (_, i) => ({ id: i }));
  const pedir = (desde: number, hasta: number) => Promise.resolve({ data: tabla.slice(desde, hasta + 1), error: null });

  test("junta todas las páginas aunque la tabla pase del tope", async () => {
    expect((await todasLasFilas<{ id: number }>(pedir, 10)).length).toBe(25);
  });

  test("si el total es múltiplo exacto de la página, pide una más y termina", async () => {
    let llamadas = 0;
    const filas = await todasLasFilas((d, h) => { llamadas++; return pedir(d, h); }, 5);
    expect(filas.length).toBe(25);
    expect(llamadas).toBe(6);
  });

  test("un error a media lectura se lanza: nunca regresa una lista a medias", async () => {
    const falla = (desde: number, hasta: number) => (desde >= 10 ? Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } }) : pedir(desde, hasta));
    await expect(todasLasFilas(falla, 10)).rejects.toMatchObject({ code: "57014" });
  });

  test("solo una tabla o columna que no existe cuenta como «falta la migración»", async () => {
    expect(faltaEnEsquema({ code: "PGRST205" })).toBe(true);
    expect(faltaEnEsquema({ code: "42P01" })).toBe(true);
    expect(faltaEnEsquema({ code: "42501" })).toBe(false); // sin permiso NO es "no existe"
    expect(await filasSiExiste(() => Promise.resolve({ data: null, error: { code: "PGRST205" } }))).toBeNull();
    await expect(filasSiExiste(() => Promise.resolve({ data: null, error: { code: "42501" } }))).rejects.toMatchObject({ code: "42501" });
  });

  test("los días se cortan en hora de México", () => {
    expect(inicioDelDia("2026-12-19")).toBe("2026-12-19T00:00:00-06:00");
    expect(diaSiguiente("2026-12-31")).toBe("2027-01-01");
    // 03:00 UTC del 20 todavía es 19 en México
    expect(diaDeMexico("2026-12-20T03:00:00Z")).toBe("2026-12-19");
    expect(diaDeMexico("2026-12-20T06:00:00Z")).toBe("2026-12-20");
  });
});

// ------------------------------------------------------------------
describe("frescura: no repetir consultas", () => {
  test("dos pantallas que piden lo mismo a la vez comparten la solicitud", async () => {
    const f = crearFrescura(() => 0);
    let veces = 0;
    const pedir = async () => { veces++; };
    await Promise.all([f.usar("clientes", pedir), f.usar("clientes", pedir)]);
    expect(veces).toBe(1);
  });

  test("lo reciente se reutiliza y lo viejo se vuelve a pedir", async () => {
    let reloj = 1000;
    const f = crearFrescura(() => reloj, 30_000);
    let veces = 0;
    const pedir = async () => { veces++; };
    await f.usar("x", pedir);
    reloj += 10_000;
    await f.usar("x", pedir);
    expect(veces).toBe(1);
    reloj += 30_000;
    await f.usar("x", pedir);
    expect(veces).toBe(2);
  });

  test("después de escribir, todo se vuelve a pedir", async () => {
    const f = crearFrescura(() => 1000);
    let veces = 0;
    const pedir = async () => { veces++; };
    await f.usar("x", pedir);
    f.caducar();
    await f.usar("x", pedir);
    expect(veces).toBe(2);
  });

  test("una carga fallida no queda como vigente", async () => {
    const f = crearFrescura(() => 1000);
    let veces = 0;
    await expect(f.usar("x", async () => { veces++; throw new Error("sin red"); })).rejects.toThrow("sin red");
    await f.usar("x", async () => { veces++; });
    expect(veces).toBe(2);
  });

  test("forzar ignora lo vigente y olvidar obliga a recargar", async () => {
    const f = crearFrescura(() => 1000);
    let veces = 0;
    const pedir = async () => { veces++; };
    await f.usar("x", pedir);
    await f.usar("x", pedir, true);
    expect(veces).toBe(2);
    f.olvidar("x");
    await f.usar("x", pedir);
    expect(veces).toBe(3);
  });

  test("solo las operaciones que escriben avisan del cambio", async () => {
    expect(esLectura("listarClientes")).toBe(true);
    expect(esLectura("buscarPedidos")).toBe(true);
    expect(esLectura("notaDeCliente")).toBe(true);
    expect(esLectura("guardarCliente")).toBe(false);
    expect(esLectura("registrarPago")).toBe(false);
    let avisos = 0;
    const s = conAvisoDeCambios({ ventas: { listarClientes: async () => [], guardarCliente: async () => 1, borrar: async () => { throw new Error("no"); } } }, () => avisos++);
    await s.ventas.listarClientes();
    expect(avisos).toBe(0);
    await s.ventas.guardarCliente();
    expect(avisos).toBe(1);
    await expect(s.ventas.borrar()).rejects.toThrow(); // si falló a medias también hay que releer
    expect(avisos).toBe(2);
  });
});

// ------------------------------------------------------------------
describe("pedidos por página", () => {
  test("la búsqueda se limpia de símbolos que romperían el filtro", () => {
    expect(palabrasDeBusqueda("  #35   yara, (rosa)%  ")).toEqual(["35", "yara", "rosa"]);
    expect(palabrasDeBusqueda("   ")).toEqual([]);
  });

  test("fechas inválidas se descartan y las invertidas se acomodan", () => {
    const f = normalizarFiltro({ ...FILTRO_INICIAL, desde: "2026-12-10", hasta: "2026-12-01" });
    expect([f.desde, f.hasta]).toEqual(["2026-12-01", "2026-12-10"]);
    expect(normalizarFiltro({ ...FILTRO_INICIAL, desde: "ayer" }).desde).toBeNull();
  });

  test("páginas y rango", () => {
    expect(hayFiltros(FILTRO_INICIAL)).toBe(false);
    expect(hayFiltros({ ...FILTRO_INICIAL, pago: "con-saldo" })).toBe(true);
    expect(totalDePaginas(0)).toBe(1);
    expect(totalDePaginas(51, 25)).toBe(3);
    expect(rangoDePagina(2, 30, 25)).toBe("26–30 de 30");
    expect(rangoDePagina(1, 0)).toBe("0 pedidos");
  });

  test("resumen de pendientes: lo solicitado no cuenta como por cobrar y el fiado va aparte", () => {
    const r = resumenDePendientes({
      abiertos: [
        { id: 1, estado: "consultado", precioPactado: 1000, anticipo: 0, saldo: 1000, clienteId: 1 },
        { id: 2, estado: "apartado", precioPactado: 1000, anticipo: 400, saldo: 600, clienteId: 1 },
        { id: 3, estado: "comprado", precioPactado: 500, anticipo: 500, saldo: 0, clienteId: 2 },
        { id: 4, estado: "entregado", precioPactado: 800, anticipo: 300, saldo: 500, clienteId: 2 },
        { id: 5, estado: "entregado", precioPactado: 200, anticipo: 0, saldo: 200, clienteId: 2 },
      ],
      entregados: 40,
      cancelados: 3,
    });
    expect(r).toMatchObject({ solicitados: 1, apartados: 1, comprados: 1, porCobrar: 600, anticiposEnCurso: 900, fiado: 700, deudores: 1 });
    expect(r.conteo).toEqual({ consultado: 1, apartado: 1, comprado: 1, entregado: 40, cancelado: 3 });
  });

  test("estado de pago", () => {
    expect(estadoDePago({ estado: "apartado", anticipo: 0, saldo: 500 })).toBe("sin-pago");
    expect(estadoDePago({ estado: "apartado", anticipo: 100, saldo: 400 })).toBe("abonado");
    expect(estadoDePago({ estado: "comprado", anticipo: 500, saldo: 0 })).toBe("pagado");
    expect(estadoDePago({ estado: "entregado", anticipo: 100, saldo: 400 })).toBe("fiado");
    expect(estadoDePago({ estado: "cancelado", anticipo: 0, saldo: 500 })).toBe("no-aplica");
  });

  test("historial de cambios: estados y pagos juntos, lo más nuevo arriba", () => {
    const h = historialDeCambios({
      historial: [{ estado: "consultado", fecha: "2026-12-01T10:00:00Z" }, { estado: "apartado", fecha: "2026-12-02T10:00:00Z" }],
      pagos: [{ monto: 300, forma: "efectivo", nota: null, fecha: "2026-12-02T10:00:00Z" }, { monto: 200, forma: "transferencia", nota: "resto", fecha: "2026-12-05T10:00:00Z" }],
    });
    expect(h.map((c) => (c.tipo === "estado" ? c.estado : c.monto))).toEqual([200, "apartado", 300, "consultado"]);
  });
});

// ------------------------------------------------------------------
describe("análisis de ventas e inventario", () => {
  const a = perfume({ id: 1, marca: "Lattafa", nombre: "Yara", presentaciones: [{ id: 10, ml: 100, precioVenta: 1000, costo: 600, existencia: 3 }] });
  const b = perfume({ id: 2, marca: "Lattafa", nombre: "Asad", presentaciones: [{ id: 20, ml: 100, precioVenta: 800, costo: 500, existencia: 1 }] });
  const c = perfume({ id: 3, marca: "Afnan", nombre: "9pm", presentaciones: [{ id: 30, ml: 100, precioVenta: 1200, costo: null, existencia: 2 }] });
  const d = perfume({ id: 4, marca: "Afnan", nombre: "Sobre pedido", presentaciones: [{ id: 40, ml: 100, precioVenta: 900, costo: 400 }] });
  const perfumes = [a, b, c, d];
  const venta = (v: Partial<VentaLigera> & { fecha: string; presentacionId: number }): VentaLigera => ({ pedidoId: 1, precio: 1000, descuento: 0, decantMl: null, clienteId: 1, costoReal: null, ...v });
  const ventas = [
    venta({ fecha: "2026-12-10", presentacionId: 10, precio: 1000 }),
    venta({ fecha: "2026-12-12", presentacionId: 10, precio: 150, decantMl: 10 }),
    venta({ fecha: "2026-12-12", presentacionId: 20, precio: 800, costoReal: 450 }),
    venta({ fecha: "2026-11-01", presentacionId: 30, precio: 1200 }),
  ];
  const dic = { desde: "2026-12-01", hasta: "2026-12-31" };

  test("resumen: costo real si lo hay; si no, catálogo (decant = parte del frasco)", () => {
    const r = resumirVentas(ventas, costosDeCatalogo(perfumes), dic);
    expect(r.ventas).toBe(3);
    expect(r.ingresos).toBe(1950);
    expect(r.costo).toBe(600 + 60 + 450);
    expect(r.ganancia).toBe(1950 - 1110);
    expect(r.estimadas).toBe(2);
  });

  test("periodo anterior: mismo largo, justo antes", () => {
    expect(periodoAnterior({ desde: "2026-12-08", hasta: "2026-12-14" })).toEqual({ desde: "2026-12-01", hasta: "2026-12-07" });
  });

  test("la serie trae todos los días del rango, también los que no vendieron", () => {
    const s = serieDeVentas(ventas, costosDeCatalogo(perfumes), { desde: "2026-12-10", hasta: "2026-12-13" });
    expect(s.porMes).toBe(false);
    expect(s.puntos.map((p) => p.ingresos)).toEqual([1000, 0, 950, 0]);
    expect(serieDeVentas(ventas, costosDeCatalogo(perfumes), { desde: "2026-01-01", hasta: "2026-12-31" }).porMes).toBe(true);
  });

  test("por producto y por marca", () => {
    const p = ventasPorProducto(ventas, perfumes, dic);
    expect(p.map((x) => [x.nombre, x.ventas, x.decants, x.ingresos])).toEqual([["Yara", 2, 1, 1150], ["Asad", 1, 0, 800]]);
    expect(ventasPorMarca(p)).toEqual([{ marca: "Lattafa", ventas: 3, ingresos: 1950, ganancia: 1950 - 1110 }]);
  });

  test("inventario bajo: solo lo que llevas en existencia y está en el umbral", () => {
    expect(inventarioBajo(perfumes, ventas).map((f) => f.nombre)).toEqual(["Asad"]);
  });

  test("valor del inventario: a costo solo cuenta lo que tiene costo", () => {
    expect(valorDeInventario(perfumes)).toEqual({ piezas: 6, aCosto: 3 * 600 + 500, aVenta: 3000 + 800 + 2400, margenEsperado: 3 * 400 + 300, piezasSinCosto: 2 });
  });

  test("inmovilizado: con piezas y sin venta en los últimos N días", () => {
    const parado = inventarioInmovilizado(perfumes, ventas, "2026-12-19", 30);
    expect(parado.map((f) => f.nombre)).toEqual(["9pm"]);
    expect(parado[0]!.ultimaVenta).toBe("2026-11-01");
  });

  test("menos vendidos: solo de lo que sí tienes, los de cero primero", () => {
    const m = menosVendidos(perfumes, ventasPorProducto(ventas, perfumes, dic));
    expect(m.map((x) => [x.nombre, x.ventas])).toEqual([["9pm", 0], ["Asad", 1], ["Yara", 2]]);
  });

  test("inventario: «sin movimiento» y valor a precio de venta", () => {
    const fila = (f: Partial<FilaInventario>): FilaInventario => ({ perfumeId: 1, presentacionId: 1, marca: "M", nombre: "N", ml: 100, publicado: true, imagenUrl: null, piezas: 0, costo: null, precio: 0, frasco: null, botellas: 0, decants: 0, ...f }) as FilaInventario;
    const filas = [
      fila({ nombre: "Parado", piezas: 2, costo: 500, precio: 900 }),
      fila({ nombre: "Se vende", piezas: 1, costo: 300, precio: 600, botellas: 2 }),
      fila({ nombre: "Solo decants", piezas: 1, costo: 300, precio: 600, decants: 1 }),
      fila({ nombre: "Sobre pedido", piezas: null }),
    ];
    expect(filas.map(estaParado)).toEqual([true, false, false, false]);
    expect(filtrarInventario(filas, "parado").map((f) => f.nombre)).toEqual(["Parado"]);
    expect(resumirInventario(filas)).toMatchObject({ valorCosto: 1600, valorVenta: 3000, sinMovimiento: 1, valorParado: 1000 });
  });
});

// ------------------------------------------------------------------
describe("clientes: cifras y grupos", () => {
  const hoy = new Date("2026-12-19T18:00:00Z");
  const cliente = (c: Partial<ClienteAdmin> & { id: number }): ClienteAdmin => ({
    numeroCliente: c.id, nombre: `Cliente ${c.id}`, telefono: null, direccion: null, ciudad: null, canal: null, canalDetalle: null, correo: null,
    rol: "cliente", conCuenta: false, activo: true, bajaEn: null, creadoEn: "2026-01-01T00:00:00Z", pedidos: 0, pedidosActivos: 0, totalEntregado: 0,
    entregados: 0, primeraCompra: null, ultimaCompra: null, saldo: 0, ...c,
  });
  const frecuente = cliente({ id: 1, pedidos: 4, totalEntregado: 4000, entregados: 4, ultimaCompra: "2026-12-10T18:00:00Z" });
  const inactivo = cliente({ id: 2, pedidos: 1, totalEntregado: 900, entregados: 1, ultimaCompra: "2026-06-01T18:00:00Z" });
  const deudor = cliente({ id: 3, pedidos: 1, pedidosActivos: 1, saldo: 500 });
  const baja = cliente({ id: 4, activo: false, pedidos: 5, totalEntregado: 5000, entregados: 5, ultimaCompra: "2026-12-01T18:00:00Z" });
  const todos = [frecuente, inactivo, deudor, baja];

  test("ticket promedio y días desde la última compra", () => {
    expect(ticketPromedio(frecuente)).toBe(1000);
    expect(ticketPromedio(deudor)).toBeNull();
    expect(diasDesde("2026-12-10T18:00:00Z", hoy)).toBe(9);
    expect(diasDesde(null, hoy)).toBeNull();
  });

  test("grupos: los dados de baja solo salen en «De baja»", () => {
    expect(cuentasPorGrupo(todos, hoy)).toEqual({ todos: 3, "en-curso": 1, frecuentes: 1, inactivos: 1, "con-saldo": 1, "sin-compras": 1, bajas: 1 });
    expect(estaEnGrupo(baja, "frecuentes", hoy)).toBe(false);
  });

  test("orden", () => {
    expect(ordenarClientes(todos, "mas-compran").map((c) => c.id)).toEqual([4, 1, 2, 3]);
    expect(ordenarClientes(todos, "ultima-compra").map((c) => c.id)[0]).toBe(1);
    expect(ordenarClientes(todos, "saldo").map((c) => c.id)[0]).toBe(3);
  });

  test("sin la migración 035 no se inventan cifras", () => {
    const viejo = cliente({ id: 9, totalEntregado: 2000, entregados: null, saldo: null });
    expect(traeDetalle([viejo])).toBe(false);
    expect(traeDetalle(todos)).toBe(true);
    expect(ticketPromedio(viejo)).toBeNull();
    expect(estaEnGrupo(viejo, "frecuentes", hoy)).toBe(false);
    expect(estaEnGrupo(viejo, "inactivos", hoy)).toBe(false);
  });

  test("resumen de la ficha con los pedidos del cliente", () => {
    const pedido = (p: Partial<PedidoAdmin>): PedidoAdmin => ({ estado: "entregado", precioPactado: 1000, saldo: 0, historial: [], actualizadoEn: "2026-12-01T00:00:00Z", ...p }) as PedidoAdmin;
    const r = resumenDeCliente([
      pedido({ precioPactado: 1000, historial: [{ estado: "entregado", fecha: "2026-11-01T18:00:00Z" }] }),
      pedido({ precioPactado: 600, saldo: 200, historial: [{ estado: "entregado", fecha: "2026-11-21T18:00:00Z" }] }),
      pedido({ estado: "apartado", precioPactado: 500, saldo: 300 }),
      pedido({ estado: "consultado", precioPactado: 900, saldo: 900 }),
      pedido({ estado: "cancelado", precioPactado: 700, saldo: 700 }),
    ]);
    expect(r).toMatchObject({ pedidos: 5, enCurso: 2, compras: 2, totalComprado: 1600, ticketPromedio: 800, saldo: 500, diasEntreCompras: 20 });
    expect(r.primeraCompra).toBe("2026-11-01T18:00:00Z");
    expect(r.ultimaCompra).toBe("2026-11-21T18:00:00Z");
    expect(resumenDeCliente([]).ticketPromedio).toBeNull();
  });
});

describe("unir clientes duplicados", () => {
  const c = (x: Partial<ClienteAdmin> & { id: number }): ClienteAdmin =>
    ({ numeroCliente: 1000 + x.id, nombre: "Cliente " + x.id, telefono: null, rol: "cliente", conCuenta: false, activo: true, pedidos: 0, creadoEn: "2026-01-01T00:00:00Z", ...x }) as ClienteAdmin;

  test("se queda el que tiene cuenta; si no, el de más pedidos; si empatan, el más antiguo", () => {
    const conCuenta = c({ id: 1, conCuenta: true });
    const conPedidos = c({ id: 2, pedidos: 9 });
    expect(sugerirElQueQueda(conCuenta, conPedidos).id).toBe(1);
    expect(sugerirElQueQueda(conPedidos, conCuenta).id).toBe(1);
    expect(sugerirElQueQueda(c({ id: 3, pedidos: 1 }), conPedidos).id).toBe(2);
    expect(sugerirElQueQueda(c({ id: 4, creadoEn: "2026-05-01T00:00:00Z" }), c({ id: 5, creadoEn: "2026-02-01T00:00:00Z" })).id).toBe(5);
  });

  test("qué no se puede unir", () => {
    expect(problemaAlUnir(c({ id: 1 }), c({ id: 2 }))).toBeNull();
    expect(problemaAlUnir(c({ id: 1, conCuenta: true }), c({ id: 2 }))).toBeNull();
    expect(problemaAlUnir(c({ id: 1 }), c({ id: 1 }))).toMatch(/distintos/);
    expect(problemaAlUnir(c({ id: 1, rol: "admin" }), c({ id: 2 }))).toMatch(/administrador/);
    expect(problemaAlUnir(c({ id: 1 }), c({ id: 2, nombre: " venta de Mostrador " }))).toMatch(/mostrador/i);
    expect(problemaAlUnir(c({ id: 1, conCuenta: true }), c({ id: 2, conCuenta: true }))).toMatch(/cuenta/);
    expect(sePuedeUnir(c({ id: 1 }))).toBe(true);
    expect(sePuedeUnir(c({ id: 1, rol: "admin" }))).toBe(false);
  });

  test("avisa si uno de los dos tiene cuenta, se quede quien se quede", () => {
    const conCuenta = c({ id: 1, conCuenta: true });
    expect(avisoAlUnir(conCuenta, c({ id: 2 }))).toMatch(/WhatsApp/);
    expect(avisoAlUnir(c({ id: 2 }), conCuenta)).toMatch(/WhatsApp/);
    expect(avisoAlUnir(c({ id: 2 }), c({ id: 3 }))).toBeNull();
  });

  test("pistas de duplicado: mismo nombre y apellido (sin acentos) o mismo WhatsApp", () => {
    const yo = c({ id: 1, nombre: "david garcia villa", telefono: "3311112222" });
    const lista = [
      yo,
      c({ id: 2, nombre: "David García Primo" }),
      c({ id: 3, nombre: "Otra Persona", telefono: "33 1111 2222" }),
      c({ id: 4, nombre: "David Gómez" }),
      c({ id: 5, nombre: "David Garcia", rol: "admin" }),
    ];
    expect(posiblesDuplicados(yo, lista).map((x) => x.id)).toEqual([2, 3]);
    // un solo nombre no alcanza para sospechar
    expect(posiblesDuplicados(c({ id: 9, nombre: "David" }), [c({ id: 10, nombre: "David" })])).toEqual([]);
  });
});
