import { describe, expect, test } from "vitest";
import type { BoletoDeVenta, BoletoRifa, CompraDeBoleto, DatosRifas, PedidoAdmin, Rifa, RifaEditable } from "../compartido/tipos";
import type { RepositorioRifas } from "../panel/datos/contratos";
import { aActa, aBoleto, aBoletoDeVenta, aCompraDeBoleto, aRifa } from "../panel/datos/repositorio-rifas";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import {
  ServicioRifas,
  repartirRifas,
  textoActa,
  textoEvento,
  textoVentasSinBoleto,
  aEditable,
  compradores,
  enlaceCompartir,
  fmtNumero,
  mensajeComprador,
  mensajeGanador,
  participacion,
  repartirParticipacion,
  textoNoParticipan,
  numerosLibres,
  resumenRifa,
  nombreSiguiente,
  problemasPorRifa,
  rifaAutomaticaAbierta,
  rifaAutomaticaNueva,
  rifaNueva,
  rifaSiguiente,
  siguienteDe,
  esperaA,
  textoBoletoDeVenta,
  textoBoletosDeVentas,
  textoCompra,
  textoDisponibles,
  textoVentasAnteriores,
  validarApartado,
  ventasSinBoleto,
  boletosDeCompra,
  validarRifa,
  presentacionesBodyMist,
  rifaQueToca,
  rifasAbiertas,
  ventasPorRifa,
} from "../panel/negocio/rifas";

const rifa = (parcial: Partial<Rifa> = {}): Rifa => ({
  id: 1,
  nombre: "Rifa navideña",
  premio: "Khamrah 100 ml",
  presentacionId: null,
  costoPremio: 600,
  precioBoleto: 50,
  boletos: 20,
  fechaSorteo: "2026-12-06",
  notas: null,
  estado: "abierta",
  ganador: null,
  sorteadaEn: null,
  creadaEn: "2026-12-01T06:00:00Z",
  automatica: null,
  canceladaEn: null,
  cancelacionMotivo: null,
  archivadaEn: null,
  ganadorAvisadoEn: null,
  premioEntregadoEn: null,
  ...parcial,
});

const boleto = (numero: number, parcial: Partial<BoletoRifa> = {}): BoletoRifa => ({
  rifaId: 1,
  numero,
  nombre: "Ana",
  telefono: "3312345678",
  pagado: false,
  apartadoEn: "2026-12-01T06:00:00Z",
  pagadoEn: null,
  pedidoId: null,
  clienteId: null,
  ...parcial,
});

class RepoFalso implements RepositorioRifas {
  llamadas: { metodo: string; args: unknown[] }[] = [];
  async cargar(): Promise<DatosRifas> {
    return { rifas: [], boletos: [] };
  }
  async comprasDeBoletos(ids: number[]) {
    this.llamadas.push({ metodo: "comprasDeBoletos", args: [ids] });
    return ids.map((id) => aCompraDeBoleto({ id, estado: "entregado", precio_pactado: "890", saldo: "90", marca: "Lattafa", perfume: "Khamrah", ml: 100, decant_ml: null, imagen_url: null, creado_en: "2026-12-01T06:00:00Z" }));
  }
  async guardar(r: RifaEditable) {
    this.llamadas.push({ metodo: "guardar", args: [r] });
    return 9;
  }
  async borrar(id: number) {
    this.llamadas.push({ metodo: "borrar", args: [id] });
  }
  async apartar(...args: unknown[]) {
    this.llamadas.push({ metodo: "apartar", args });
  }
  async cambiarPagado(...args: unknown[]) {
    this.llamadas.push({ metodo: "cambiarPagado", args });
  }
  async liberar(...args: unknown[]) {
    this.llamadas.push({ metodo: "liberar", args });
  }
  async boletoPorVenta(pedidoId: number): Promise<BoletoDeVenta | null> {
    this.llamadas.push({ metodo: "boletoPorVenta", args: [pedidoId] });
    return null;
  }
  async marcarSinRifa(...args: unknown[]) {
    this.llamadas.push({ metodo: "marcarSinRifa", args });
    return true;
  }
  async ventasQueNoParticipan() {
    return { noQuiso: [4, 4], regalo: [9] };
  }
  async cancelar(...args: unknown[]) {
    this.llamadas.push({ metodo: "cancelar", args });
  }
  async archivar(...args: unknown[]) {
    this.llamadas.push({ metodo: "archivar", args });
  }
  async marcarGanador(...args: unknown[]) {
    this.llamadas.push({ metodo: "marcarGanador", args });
  }
  async acta() {
    return null;
  }
  async historial() {
    return [];
  }
  async ventasSinBoleto() {
    return new Map<number, number>();
  }
  async sortear(id: number, numero: number | null, evidencia: string | null) {
    this.llamadas.push({ metodo: "sortear", args: [id, numero, evidencia] });
    return numero ?? 3;
  }
}

describe("números", () => {
  test("todos con el mismo ancho", () => {
    expect(fmtNumero(7, 100)).toBe("007");
    expect(fmtNumero(7, 99)).toBe("07");
    expect(fmtNumero(1000, 1000)).toBe("1000");
  });

  test("libres = los que no tienen boleto", () => {
    expect(numerosLibres(rifa({ boletos: 5 }), [boleto(2), boleto(4)])).toEqual([1, 3, 5]);
  });
});

describe("validar rifa", () => {
  test("una rifa nueva por omisión solo pide nombre y premio", () => {
    expect(validarRifa(rifaNueva()).map((p) => p.campo)).toEqual(["nombre", "premio"]);
  });

  test("precio, boletos y costo fuera de rango", () => {
    const r = { ...aEditable(rifa()), precioBoleto: 0, boletos: 1001, costoPremio: -1 };
    expect(validarRifa(r).map((p) => p.campo)).toEqual(["precioBoleto", "boletos", "costoPremio"]);
    expect(validarRifa({ ...r, precioBoleto: 10, costoPremio: 0, boletos: 2.5 }).map((p) => p.campo)).toEqual(["boletos"]);
  });

  test("no deja menos boletos que el número más alto apartado", () => {
    const p = validarRifa({ ...aEditable(rifa()), boletos: 10 }, [boleto(15)]);
    expect(p[0]).toMatchObject({ campo: "boletos" });
    expect(p[0]!.mensaje).toContain("15");
  });
});

describe("resumen", () => {
  test("cuenta apartados, pagados, dinero y ganancia", () => {
    const s = resumenRifa(rifa(), [boleto(1, { pagado: true }), boleto(2, { pagado: true }), boleto(3)]);
    expect(s).toEqual({
      apartados: 3,
      pagados: 2,
      porCobrar: 1,
      libres: 17,
      recaudado: 100,
      porCobrarMonto: 50,
      siSeVendenTodos: 1000,
      ganancia: -500,
      paraCubrirPremio: 12,
    });
  });
});

describe("compradores", () => {
  test("agrupa por nombre y teléfono; quien debe más va primero", () => {
    const c = compradores([
      boleto(1, { nombre: "Ana", pagado: true }),
      boleto(5, { nombre: "Luis", telefono: null }),
      boleto(6, { nombre: "luis ", telefono: null }),
      boleto(9, { nombre: "Ana" }),
    ]);
    expect(c.map((x) => [x.nombre, x.numeros, x.pagados, x.porPagar])).toEqual([
      ["Luis", [5, 6], 0, 2],
      ["Ana", [1, 9], 1, 1],
    ]);
  });

  test("mensaje con sus números y lo que debe", () => {
    const [c] = compradores([boleto(3), boleto(12, { pagado: true })]);
    const m = mensajeComprador(rifa(), c!);
    expect(m).toContain("03, 12");
    expect(m).toContain("Te falta pagar $50 (1 boleto)");
    expect(m).toContain("domingo, 6 de diciembre");
  });

  test("mensaje al ganador", () => {
    expect(mensajeGanador(rifa(), boleto(7))).toContain("Tu boleto 07 ganó");
  });
});

describe("texto para compartir", () => {
  test("lista los libres", () => {
    const t = textoDisponibles(rifa({ boletos: 5 }), [boleto(2)]);
    expect(t).toContain("Números disponibles (4):\n1 3 4 5");
    expect(t).toContain("Boleto: $50");
  });

  test("sin libres lo dice", () => {
    expect(textoDisponibles(rifa({ boletos: 2 }), [boleto(1), boleto(2)])).toContain("¡Ya no quedan números!");
  });

  test("enlace de WhatsApp sin destinatario", () => {
    expect(enlaceCompartir("a b")).toBe("https://wa.me/?text=a%20b");
  });
});

describe("apartar", () => {
  const a = { numeros: [4, 5], nombre: "Beto", telefono: "", pagado: false };

  test("pide números libres, nombre y un WhatsApp válido si lo pones", () => {
    expect(validarApartado(rifa(), [], a)).toEqual([]);
    expect(validarApartado(rifa(), [boleto(4)], a).map((p) => p.campo)).toEqual(["numeros"]);
    expect(validarApartado(rifa(), [], { ...a, numeros: [21] }).map((p) => p.campo)).toEqual(["numeros"]);
    expect(validarApartado(rifa(), [], { ...a, numeros: [], nombre: " ", telefono: "123" }).map((p) => p.campo)).toEqual([
      "numeros",
      "nombreComprador",
      "telefono",
    ]);
    expect(validarApartado(rifa({ estado: "sorteada", ganador: 1 }), [], a)[0]!.mensaje).toContain("ya se sorteó");
  });

  test("normaliza el teléfono, quita repetidos y ordena", async () => {
    const repo = new RepoFalso();
    await new ServicioRifas(repo).apartar(rifa(), [], { numeros: [9, 2, 9], nombre: " Beto ", telefono: "+52 33 1234 5678", pagado: true });
    expect(repo.llamadas).toEqual([{ metodo: "apartar", args: [1, [2, 9], "Beto", "3312345678", true] }]);
  });

  test("no llama a la base si algo está mal", async () => {
    const repo = new RepoFalso();
    await expect(new ServicioRifas(repo).apartar(rifa(), [], { ...a, nombre: "" })).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(repo.llamadas).toEqual([]);
  });
});

describe("guardar y sortear", () => {
  test("guardar recorta textos y valida", async () => {
    const repo = new RepoFalso();
    const s = new ServicioRifas(repo);
    expect(await s.guardar({ ...aEditable(rifa()), nombre: "  Rifa  ", notas: "  " })).toBe(9);
    expect(repo.llamadas[0]!.args[0]).toMatchObject({ nombre: "Rifa", notas: null });
    await expect(s.guardar(rifaNueva())).rejects.toBeInstanceOf(ErrorDeValidacion);
  });

  test("sortea solo con boletos pagados", async () => {
    const repo = new RepoFalso();
    const s = new ServicioRifas(repo);
    await expect(s.sortear(rifa(), [boleto(1)], null)).rejects.toThrow("Todavía no hay boletos pagados");
    await expect(s.sortear(rifa(), [boleto(1, { pagado: true }), boleto(2)], 2)).rejects.toThrow("no está vendido y pagado");
    await expect(s.sortear(rifa({ estado: "sorteada", ganador: 1 }), [boleto(1, { pagado: true })], null)).rejects.toThrow("ya se sorteó");
    await expect(s.sortear(rifa({ estado: "cancelada" }), [boleto(1, { pagado: true })], null)).rejects.toThrow("se canceló");
    expect(await s.sortear(rifa(), [boleto(1, { pagado: true })], null, null, "no aplica")).toBe(3);
    expect(repo.llamadas).toEqual([{ metodo: "sortear", args: [1, null, null] }]);
  });

  test("un número de fuera pide de dónde salió", async () => {
    const repo = new RepoFalso();
    const s = new ServicioRifas(repo);
    await expect(s.sortear(rifa(), [boleto(1, { pagado: true })], 1, null, " ")).rejects.toThrow("de dónde salió");
    expect(await s.sortear(rifa(), [boleto(1, { pagado: true })], 1, null, " Lotería Nacional ")).toBe(1);
    expect(repo.llamadas).toEqual([{ metodo: "sortear", args: [1, 1, "Lotería Nacional"] }]);
  });
});

describe("lectura de la base", () => {
  test("convierte filas de Supabase", () => {
    expect(
      aRifa({
        id: 4, nombre: "R", premio: "P", presentacion_id: null, costo_premio: "600.00", precio_boleto: "50.00", boletos: 100,
        fecha_sorteo: "2026-12-06", notas: null, estado: "sorteada", ganador: 27, sorteada_en: "x", creada_en: "y",
      }),
    ).toMatchObject({ id: 4, costoPremio: 600, precioBoleto: 50, estado: "sorteada", ganador: 27, presentacionId: null });
    expect(aBoleto({ rifa_id: 4, numero: 3, nombre: "Ana", telefono: null, pagado: true, apartado_en: "x", pagado_en: "y" })).toMatchObject({
      rifaId: 4,
      numero: 3,
      pagado: true,
      telefono: null,
    });
  });
});

describe("rifas automáticas (cada venta da un boleto)", () => {
  test("nueva: 50 boletos gratis con la compra; el boleto en $0 solo se permite aquí", () => {
    const r = rifaAutomaticaNueva("decant");
    expect(r).toMatchObject({ nombre: "Rifa de decants", boletos: 50, precioBoleto: 0, automatica: "decant" });
    expect(validarRifa({ ...r, premio: "Decant 10 ml" })).toEqual([]);
    expect(validarRifa({ ...r, premio: "Decant 10 ml", automatica: null }).map((p) => p.campo)).toEqual(["precioBoleto"]);
    expect(resumenRifa(rifa({ precioBoleto: 0, automatica: "decant" }), []).paraCubrirPremio).toBe(0);
  });

  test("encuentra la abierta de cada tipo", () => {
    const d = {
      rifas: [rifa({ id: 1, automatica: "decant", estado: "sorteada", ganador: 1 }), rifa({ id: 2, automatica: "decant" }), rifa({ id: 3 })],
      boletos: [],
    };
    expect(rifaAutomaticaAbierta(d, "decant")?.id).toBe(2);
    expect(rifaAutomaticaAbierta(d, "frasco")).toBeNull();
  });

  test("la siguiente igual con el número que sigue", () => {
    expect(nombreSiguiente("Rifa de decants")).toBe("Rifa de decants #2");
    expect(nombreSiguiente("Rifa de decants #9")).toBe("Rifa de decants #10");
    expect(rifaSiguiente(rifa({ automatica: "frasco", estado: "sorteada", ganador: 3 }))).toMatchObject({
      id: null, nombre: "Rifa navideña #2", boletos: 20, automatica: "frasco", fechaSorteo: null,
    });
  });

  test("lo que se avisa al registrar la venta", () => {
    const b = aBoletoDeVenta({ motivo: "boleto", rifa_id: 4, rifa: "Rifa de decants", premio: "Decant", numero: 7, boletos: 50, libres: 43 });
    expect(textoBoletoDeVenta(b)).toEqual({ texto: "🎟️ Entró a la Rifa de decants con el boleto 07. Quedan 43 de 50.", alerta: false });
    expect(textoBoletoDeVenta({ ...b, libres: 0 } as typeof b)?.alerta).toBe(true);
    expect(textoBoletoDeVenta(aBoletoDeVenta({ motivo: "llena", rifa_id: 4, rifa: "Rifa de decants" }))?.texto).toContain("ya está llena");
    expect(textoBoletoDeVenta(aBoletoDeVenta({ motivo: "mostrador" }))).toBeNull();
    expect(textoBoletoDeVenta(aBoletoDeVenta({ motivo: "sin_rifa", tipo: "frasco" }))).toBeNull();
    expect(textoBoletoDeVenta(null)).toBeNull();
  });

  test("varios decants: un boleto por cada uno, con todos sus números", () => {
    const b = (numero: number, libres: number) => aBoletoDeVenta({ motivo: "boleto", rifa_id: 4, rifa: "Rifa de decants", premio: "Decant", numero, boletos: 50, libres });
    expect(textoBoletosDeVentas([b(7, 43), b(8, 42), b(9, 41)])).toEqual({ texto: "🎟️ Entró a la Rifa de decants con 3 boletos: 07, 08, 09. Quedan 41 de 50.", alerta: false });
    // uno solo: igual que siempre
    expect(textoBoletosDeVentas([b(7, 43)])?.texto).toBe("🎟️ Entró a la Rifa de decants con el boleto 07. Quedan 43 de 50.");
    const llena = aBoletoDeVenta({ motivo: "llena", rifa_id: 4, rifa: "Rifa de decants" });
    const r = textoBoletosDeVentas([b(49, 1), b(50, 0), llena, llena]);
    expect(r?.alerta).toBe(true);
    expect(r?.texto).toContain("2 boletos: 49, 50");
    expect(r?.texto).toContain("faltaron 2");
    expect(textoBoletosDeVentas([llena, llena])?.texto).toContain("ya está llena");
    expect(textoBoletosDeVentas([aBoletoDeVenta({ motivo: "mostrador" })])).toBeNull();
  });

  test("lee de la base el tipo y la venta del boleto", () => {
    expect(aRifa({ id: 1, nombre: "R", premio: "P", boletos: 50, estado: "abierta", creada_en: "x", automatica: "frasco" }).automatica).toBe("frasco");
    expect(aRifa({ id: 1, nombre: "R", premio: "P", boletos: 50, estado: "abierta", creada_en: "x" }).automatica).toBeNull();
    expect(aBoleto({ rifa_id: 1, numero: 2, nombre: "A", pagado: true, apartado_en: "x", pedido_id: 88 }).pedidoId).toBe(88);
  });
});

describe("rifa de body mist", () => {
  const frasco = rifa({ id: 2, automatica: "frasco", boletos: 50 });
  const mist = rifa({ id: 3, automatica: "body_mist", boletos: 50 });
  const decant = rifa({ id: 4, automatica: "decant", boletos: 50 });
  const BOTELLA = { esDecant: false, esBodyMist: false };
  const MIST = { esDecant: false, esBodyMist: true };
  const DECANT = { esDecant: true, esBodyMist: false };

  test("se crea igual que las otras automáticas y se lee de la base", () => {
    expect(rifaAutomaticaNueva("body_mist")).toMatchObject({ nombre: "Rifa de body mist", precioBoleto: 0, boletos: 50, automatica: "body_mist" });
    expect(aRifa({ id: 1, nombre: "R", premio: "P", boletos: 50, estado: "abierta", creada_en: "x", automatica: "body_mist" }).automatica).toBe("body_mist");
  });

  test("el body mist entra en su rifa; sin ella, en la de botellas", () => {
    const todas = rifasAbiertas({ rifas: [frasco, mist, decant], boletos: [boleto(1, { rifaId: 3 })] });
    expect(rifaQueToca(todas, MIST)).toEqual({ rifa: mist, libres: 49, libresEnTotal: 49, siguiente: null });
    expect(rifaQueToca(todas, BOTELLA)?.rifa.id).toBe(2);
    expect(rifaQueToca(todas, DECANT)?.rifa.id).toBe(4);
    expect(rifaQueToca(rifasAbiertas({ rifas: [frasco], boletos: [] }), MIST)?.rifa.id).toBe(2);
    // con solo la de body mist, un perfume no entra a ninguna
    expect(rifaQueToca(rifasAbiertas({ rifas: [mist], boletos: [] }), BOTELLA)).toBeNull();
  });

  test("una venta mezclada reparte sus boletos por rifa", () => {
    const ventas = [{ ...BOTELLA, pedidoId: 1 }, { ...MIST, pedidoId: 2 }, { ...DECANT, pedidoId: 3 }, { ...MIST, pedidoId: 4 }];
    expect(ventasPorRifa(rifasAbiertas({ rifas: [frasco, mist, decant], boletos: [] }), ventas)).toEqual([[1], [2, 4], [3]]);
    expect(ventasPorRifa(rifasAbiertas({ rifas: [mist], boletos: [] }), ventas)).toEqual([[2, 4]]);
    expect(ventasPorRifa(rifasAbiertas({ rifas: [frasco], boletos: [] }), ventas)).toEqual([[1, 2, 4]]);
  });

  test("reconoce las presentaciones de body mist por su tipo", () => {
    const p = (tipo: "EDP" | "Body mist", id: number) => ({ tipo, presentaciones: [{ id, ml: 100, precioVenta: 1, costo: null }] }) as never;
    expect([...presentacionesBodyMist([p("EDP", 1), p("Body mist", 2)])]).toEqual([2]);
  });
});

describe("venta con rifa automática abierta", () => {
  const abierta = rifa({ nombre: "Rifa de decants", automatica: "decant", precioBoleto: 0 });
  test("pide los datos del cliente y el WhatsApp del nuevo", () => {
    expect(problemasPorRifa(null, { tipo: "mostrador", id: 1 })).toEqual([]);
    expect(problemasPorRifa(abierta, { tipo: "mostrador", id: 1 })[0]).toMatchObject({ campo: "cliente" });
    expect(problemasPorRifa(abierta, { tipo: "nuevo", nombre: "Ana", telefono: "" })[0]).toMatchObject({ campo: "cliente-telefono" });
    expect(problemasPorRifa(abierta, { tipo: "nuevo", nombre: "Ana", telefono: "33 1234 5678" })).toEqual([]);
    expect(problemasPorRifa(abierta, { tipo: "existente", id: 4 })).toEqual([]);
  });
});

describe("clientes que ya compraron antes de la rifa automática", () => {
  const venta = (id: number, p: Partial<PedidoAdmin> = {}): PedidoAdmin => ({
    id,
    estado: "entregado",
    precioPactado: 100,
    descuento: 0,
    anticipo: 100,
    saldo: 0,
    ciudadEntrega: null,
    direccionEnvio: null,
    costoReal: null,
    costoOrigen: null,
    notas: null,
    notaInterna: null,
    creadoEn: `2026-11-${String(10 + id).padStart(2, "0")}T18:00:00Z`,
    actualizadoEn: "2026-11-20T18:00:00Z",
    clienteId: id,
    numeroCliente: id,
    clienteNombre: `Cliente ${id}`,
    clienteTelefono: "3312345678",
    presentacionId: 1,
    ml: 5,
    perfumeId: 1,
    perfume: "Khamrah",
    marca: "Lattafa",
    imagenUrl: null,
    historial: [],
    pagos: [],
    decantMl: 5,
    ...p,
  });
  const auto = rifa({ automatica: "decant", precioBoleto: 0, boletos: 50 });
  const frasco: Rifa = { ...auto, automatica: "frasco" };
  const con = (r: Rifa, boletos: BoletoRifa[] = []): DatosRifas => ({ rifas: [r], boletos });
  const sinMist = new Set<number>();

  test("body mist anteriores: en su rifa si está abierta; si no, en la de botellas", () => {
    const mist = rifa({ id: 8, automatica: "body_mist", precioBoleto: 0 });
    const pedidos = [
      venta(1, { decantMl: null, presentacionId: 70 }), // body mist
      venta(2, { decantMl: null, presentacionId: 10 }), // perfume
      venta(3, { decantMl: 5, presentacionId: 10 }),
      venta(4, { decantMl: null, presentacionId: 70 }), // body mist que ya dio boleto
    ];
    const bodyMist = new Set([70]);
    const boletos = [boleto(1, { rifaId: 99, pedidoId: 4 })];
    const lasDos = { rifas: [mist, frasco], boletos };
    expect(ventasSinBoleto(mist, pedidos, lasDos, bodyMist).map((p) => p.id)).toEqual([1]);
    expect(ventasSinBoleto(frasco, pedidos, lasDos, bodyMist).map((p) => p.id)).toEqual([2]);
    expect(ventasSinBoleto(frasco, pedidos, con(frasco, boletos), bodyMist).map((p) => p.id)).toEqual([1, 2]);
  });

  test("solo ventas entregadas de su tipo, con nombre y sin boleto en ninguna rifa; la más vieja primero", () => {
    const pedidos = [
      venta(5),
      venta(1),
      venta(2, { decantMl: null, ml: 100 }), // botella: no es de esta rifa
      venta(3, { estado: "cancelado" }),
      venta(4, { estado: "apartado" }),
      venta(6, { clienteNombre: "Venta de mostrador" }),
      venta(7, { clienteNombre: "  " }),
      venta(8),
    ];
    const boletos = [boleto(1, { rifaId: 99, pedidoId: 8 })]; // ya dio boleto en otra rifa
    expect(ventasSinBoleto(auto, pedidos, con(auto, boletos), sinMist).map((p) => p.id)).toEqual([1, 5]);
    expect(ventasSinBoleto(frasco, pedidos, con(frasco), sinMist).map((p) => p.id)).toEqual([2]);
  });

  test("una cotización entregada da un boleto por perfume (cada venta sale aparte)", () => {
    const b = (id: number) => venta(id, { decantMl: null, ml: 100, notaInterna: "Cotización #7" });
    expect(ventasSinBoleto(frasco, [b(1), b(2), b(3)], con(frasco, [boleto(4, { pedidoId: 2 })]), sinMist).map((p) => p.id)).toEqual([1, 3]);
  });

  test("boletosDeCompra: los boletos que ya dio la compra y las ventas que faltan", () => {
    const r = rifa({ id: 4, automatica: "frasco", precioBoleto: 0 });
    const datos = { rifas: [r], boletos: [boleto(12, { rifaId: 4, pedidoId: 103 }), boleto(13, { rifaId: 4, pedidoId: 101 })] };
    const x = boletosDeCompra(datos, [101, 102, 103]);
    expect(x.boletos.map((b) => b.boleto.numero)).toEqual([13, 12]);
    expect(x.boletos[0]?.rifa?.id).toBe(4);
    expect(x.sinBoleto).toEqual([102]);
    expect(boletosDeCompra(datos, [200])).toEqual({ boletos: [], sinBoleto: [200] });
  });

  test("no ofrece las que no dan boleto (regalos o no quiso participar)", () => {
    expect(ventasSinBoleto(auto, [venta(1), venta(2)], con(auto), sinMist, new Set([1])).map((p) => p.id)).toEqual([2]);
  });

  test("rifas normales o ya sorteadas no ofrecen nada", () => {
    expect(ventasSinBoleto(rifa(), [venta(1)], con(rifa()), sinMist)).toEqual([]);
    expect(ventasSinBoleto({ ...auto, estado: "sorteada" }, [venta(1)], con({ ...auto, estado: "sorteada" }), sinMist)).toEqual([]);
  });

  class RepoConVentas extends RepoFalso {
    constructor(private readonly respuestas: (BoletoDeVenta | null)[]) {
      super();
    }
    override async boletoPorVenta(pedidoId: number) {
      this.llamadas.push({ metodo: "boletoPorVenta", args: [pedidoId] });
      return this.respuestas.shift() ?? null;
    }
  }
  const dado: BoletoDeVenta = { motivo: "boleto", rifaId: 1, rifa: "Rifa de decants", premio: "x", numero: 1, boletos: 50, libres: 49, siguiente: null };

  test("da un boleto por venta en orden y para si se llena", async () => {
    const repo = new RepoConVentas([dado, { ...dado, motivo: "ya_tenia" }, dado, { motivo: "llena", rifaId: 1, rifa: "Rifa de decants" }]);
    const x = await new ServicioRifas(repo).boletosPorVentasAnteriores([10, 11, 12, 13, 14]);
    expect(x).toEqual({ dados: 2, sinLugar: 2, rifas: ["Rifa de decants"] });
    expect(repo.llamadas.map((l) => l.args[0])).toEqual([10, 11, 12, 13]);
    expect(textoVentasAnteriores(auto, x)).toEqual({ texto: "2 clientes entraron a la Rifa de decants. Se llenó: 2 ya no alcanzaron. Sortéala y abre la siguiente.", alerta: true });
    expect(textoVentasAnteriores(auto, { dados: 1, sinLugar: 0, rifas: [] }).texto).toBe("1 cliente entró a la Rifa navideña.");
  });

  test("al entregar un pedido: da su boleto solo si esa venta no tenía ya uno, en ninguna rifa", async () => {
    const repo = new RepoConVentas([dado]);
    // el pedido 7 ya dio boleto en una rifa anterior, ya sorteada
    repo.cargar = async () => ({ rifas: [rifa({ id: 5, estado: "sorteada", automatica: "frasco" }), rifa({ automatica: "frasco" })], boletos: [boleto(3, { rifaId: 5, pedidoId: 7 })] });
    const servicio = new ServicioRifas(repo);
    expect(await servicio.boletoAlEntregar(7)).toBeNull();
    expect(repo.llamadas).toEqual([]);
    expect(await servicio.boletoAlEntregar(189)).toEqual(dado);
    expect(repo.llamadas.map((l) => l.args[0])).toEqual([189]);
  });

  test("sin elegir nadie o sin la migración 026 avisa", async () => {
    await expect(new ServicioRifas(new RepoFalso()).boletosPorVentasAnteriores([])).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(new ServicioRifas(new RepoFalso()).boletosPorVentasAnteriores([1])).rejects.toBeInstanceOf(ErrorDeValidacion);
  });
});

describe("qué compró cada boleto", () => {
  test("pide solo las ventas con boleto, sin repetir, y las regresa por número de venta", async () => {
    const repo = new RepoFalso();
    const compras = await new ServicioRifas(repo).comprasDeBoletos([boleto(1, { pedidoId: 40 }), boleto(2), boleto(3, { pedidoId: 41 }), boleto(4, { pedidoId: 40 })]);
    expect(repo.llamadas).toEqual([{ metodo: "comprasDeBoletos", args: [[40, 41]] }]);
    expect([...compras.keys()]).toEqual([40, 41]);
    expect(compras.get(40)).toMatchObject({ precioPactado: 890, saldo: 90, perfume: "Khamrah", decantMl: null });
  });

  test("si todos se apartaron a mano no consulta nada", async () => {
    const repo = new RepoFalso();
    expect((await new ServicioRifas(repo).comprasDeBoletos([boleto(1)])).size).toBe(0);
    expect(repo.llamadas).toEqual([]);
  });

  test("distingue botella de decant y aguanta un perfume sin datos", () => {
    expect(textoCompra({ marca: "Lattafa", perfume: "Khamrah", ml: 100, decantMl: null })).toBe("Lattafa Khamrah · 100 ml");
    expect(textoCompra({ marca: "Versace", perfume: "Eros", ml: 5, decantMl: 5 })).toBe("Versace Eros · decant 5 ml");
    expect(textoCompra({ marca: null, perfume: null, ml: null, decantMl: null })).toBe("Perfume");
  });
});

describe("quién entra al sorteo", () => {
  const compra = (estado: CompraDeBoleto["estado"], saldo = 0) => aCompraDeBoleto({ id: 1, estado, precio_pactado: 100, saldo, creado_en: "2026-12-01T06:00:00Z" });
  const pagado = (n: number, pedidoId: number | null = null) => boleto(n, { pagado: true, pedidoId });

  test("la compra entregada participa aunque se deba; sin entregar o cancelada, no", () => {
    expect(participacion(pagado(1, 1), compra("entregado", 100))).toBe("participa");
    expect(participacion(pagado(1, 1), compra("consultado"))).toBe("sin_entregar");
    expect(participacion(pagado(1, 1), compra("comprado"))).toBe("sin_entregar");
    expect(participacion(pagado(1, 1), compra("cancelado"))).toBe("cancelada");
  });

  test("los apartados a mano participan si están pagados; sin poder leer la compra decide la base", () => {
    expect(participacion(pagado(1), null)).toBe("participa");
    expect(participacion(boleto(1), null)).toBe("sin_pagar");
    expect(repartirParticipacion([pagado(1, 5)], null).participa).toHaveLength(1);
  });

  test("dice por qué no entran algunos", () => {
    const compras = new Map([[1, compra("entregado")], [2, compra("apartado")], [3, compra("cancelado")]]);
    const x = repartirParticipacion([pagado(1, 1), pagado(2, 2), pagado(3, 3), boleto(4)], compras);
    expect(x.participa.map((b) => b.numero)).toEqual([1]);
    expect(textoNoParticipan(x)).toBe("No entran: 1 boleto de compras sin entregar (entran cuando las entregues), 1 boleto sin pagar, 1 boleto de ventas canceladas.");
    expect(textoNoParticipan(repartirParticipacion([pagado(1, 1)], compras))).toBeNull();
  });

  test("no manda a sortear si nadie participa ni deja ganar una compra sin entregar", async () => {
    const repo = new RepoFalso();
    const s = new ServicioRifas(repo);
    const compras = new Map([[1, compra("entregado")], [2, compra("apartado")]]);
    await expect(s.sortear(rifa(), [pagado(2, 2)], null, compras)).rejects.toThrow("Ningún boleto participa");
    await expect(s.sortear(rifa(), [pagado(1, 1), pagado(2, 2)], 2, compras)).rejects.toThrow("no se ha entregado");
    expect(repo.llamadas).toEqual([]);
    expect(await s.sortear(rifa(), [pagado(1, 1), pagado(2, 2)], 1, compras, "Tómbola en vivo")).toBe(1);
  });
});

describe("no entra a la rifa", () => {
  test("se manda sin repetir y no llama a la base sin ventas", async () => {
    const repo = new RepoFalso();
    const s = new ServicioRifas(repo);
    expect(await s.marcarSinRifa([], true)).toBe(true);
    await s.marcarSinRifa([7, 7, 8], true);
    expect(repo.llamadas).toEqual([{ metodo: "marcarSinRifa", args: [[7, 8], true] }]);
    expect(await s.ventasQueNoParticipan()).toEqual({ noQuiso: new Set([4]), regalo: new Set([9]) });
  });

  test("entiende las respuestas de la base y no las avisa como error", () => {
    for (const motivo of ["no_participa", "ya_participo", "regalo"] as const) {
      expect(aBoletoDeVenta({ motivo })).toEqual({ motivo });
      expect(textoBoletoDeVenta({ motivo })).toBeNull();
    }
  });
});

describe("textos de una rifa gratuita", () => {
  const auto = rifa({ nombre: "Rifa de decants", automatica: "decant", precioBoleto: 0, boletos: 50, fechaSorteo: null });

  test("la invitación no habla de precio ni de apartar números", () => {
    const t = textoDisponibles(auto, [boleto(1)]);
    expect(t).toContain("Llévate un boleto gratis con cada decant que compres. Quedan 49 lugares.");
    expect(t).not.toMatch(/\$|Aparta|disponibles/);
    expect(textoDisponibles({ ...auto, automatica: "frasco", boletos: 2 }, [boleto(1)])).toContain("cada botella que compres. Queda 1 lugar.");
    expect(textoDisponibles({ ...auto, boletos: 2 }, [boleto(1), boleto(2)])).toContain("¡Ya se llenó!");
  });

  test("al participante no se le habla de pagos", () => {
    const m = mensajeComprador(auto, compradores([boleto(7, { pagado: true })])[0]!);
    expect(m).toContain("gracias por tu compra. Tu boleto de la \"Rifa de decants\" (Khamrah 100 ml): 07.");
    expect(m).not.toMatch(/pagad|pagar/);
  });
});

describe("nada se borra ni se suelta sin motivo", () => {
  const pagado = boleto(1, { pagado: true });

  test("un pagado no se libera; en una gratuita sí", async () => {
    const repo = new RepoFalso();
    const s = new ServicioRifas(repo);
    await expect(s.liberar(rifa(), [pagado], "Ya no quiso")).rejects.toThrow("primero quita el pago");
    await s.liberar(rifa(), [boleto(2)], " Ya no quiso ");
    await s.liberar(rifa({ automatica: "frasco" }), [pagado], "Se equivocó");
    expect(repo.llamadas.map((l) => l.args)).toEqual([[1, [2], "Ya no quiso"], [1, [1], "Se equivocó"]]);
  });

  test("quitar un pago, liberar y cancelar piden motivo; cobrar no", async () => {
    const repo = new RepoFalso();
    const s = new ServicioRifas(repo);
    await expect(s.quitarPago(1, [1], " ")).rejects.toThrow("motivo");
    await expect(s.liberar(rifa(), [boleto(2)], "")).rejects.toThrow("motivo");
    await expect(s.cancelar(1, "no")).rejects.toThrow("motivo");
    expect(repo.llamadas).toEqual([]);
    await s.cobrar(1, [1]);
    await s.cancelar(1, "Cambió el premio");
    expect(repo.llamadas).toEqual([
      { metodo: "cambiarPagado", args: [1, [1], true, null] },
      { metodo: "cancelar", args: [1, "Cambió el premio"] },
    ]);
  });

  test("las abiertas van primero y las archivadas aparte", () => {
    const x = repartirRifas([rifa({ id: 1, estado: "sorteada", ganador: 1 }), rifa({ id: 2 }), rifa({ id: 3, estado: "cancelada", archivadaEn: "x" })]);
    expect([x.aLaVista.map((r) => r.id), x.archivadas.map((r) => r.id)]).toEqual([[2, 1], [3]]);
  });

  test("la venta de una rifa cancelada puede entrar a otra", () => {
    const datos: DatosRifas = { rifas: [rifa({ estado: "cancelada", automatica: "frasco" })], boletos: [boleto(1, { pedidoId: 50 })] };
    expect(boletosDeCompra(datos, [50])).toEqual({ boletos: [], sinBoleto: [50] });
    datos.rifas[0]!.estado = "sorteada";
    expect(boletosDeCompra(datos, [50]).sinBoleto).toEqual([]);
  });
});

describe("acta del sorteo", () => {
  const fila = {
    rifa_id: 1, modalidad: "azar", numero: 9, ganador_nombre: "Ana", ganador_telefono: "3312345678", premio: "Khamrah", rifa_nombre: "Navideña", boletos: 20,
    participantes: [{ numero: 5, nombre: "Beto" }, { numero: 9, nombre: "Ana" }], fuera: [{ numero: 7, nombre: "Luis", motivo: "sin_pagar" }],
    semilla: "abc", evidencia: null, sorteado_en: "2026-12-24T18:00:00Z", hecho_por_correo: "admin@prueba.mx",
  };

  test("dice quién participó, quién no y cómo comprobarlo, sin datos personales completos", () => {
    const t = textoActa(aActa(fila));
    expect(t).toContain("NÚMERO GANADOR: 09");
    expect(t).toContain("PARTICIPARON 2 DE 20 NÚMEROS\n05  Beto\n09  Ana");
    expect(t).toContain("07  Luis: sin pagar");
    expect(t).toContain("Texto: abc|5,9");
    expect(t).toContain("terminado en 5678");
    expect(t).not.toContain("3312345678");
    expect(t).not.toContain("admin@prueba.mx");
    expect(t).toContain("12:00:00");
  });

  test("por fuera dice de dónde salió y no trae semilla", () => {
    const t = textoActa(aActa({ ...fila, modalidad: "externo", semilla: null, evidencia: "Lotería Nacional" }));
    expect(t).toContain("De dónde salió el número: Lotería Nacional");
    expect(t).not.toContain("CÓMO COMPROBARLO");
  });

  test("textos del historial y de ventas sin boleto", () => {
    const e = { id: 1, tipo: "liberado", numero: 7, nombre: "Ana", motivo: "ya no quiso", creadoEn: "x" };
    expect(textoEvento(e, 20)).toBe("Boleto 07 · Ana · Liberado: ya no quiso");
    expect(textoEvento({ ...e, tipo: "sorteada", motivo: null }, 20)).toBe("Se sorteó: ganó el 07");
    expect(textoEvento({ ...e, tipo: "cancelada", numero: null }, 20)).toBe("Se canceló: ya no quiso");
    expect([textoVentasSinBoleto(0), textoVentasSinBoleto(1)]).toEqual([null, "1 venta entregada se quedó sin su boleto."]);
  });
});

describe("la siguiente rifa ya lista", () => {
  const actual = rifa({ id: 2, nombre: "Actual", automatica: "decant", boletos: 2 });
  const sigue = rifa({ id: 5, nombre: "Siguiente", automatica: "decant", boletos: 3 });
  const con = (...boletos: ReturnType<typeof boleto>[]) => ({ rifas: [sigue, actual], boletos });

  test("primero se llena la más vieja; llena, las ventas van a la siguiente", () => {
    const mitad = con(boleto(1, { rifaId: 2 }));
    expect(rifasAbiertas(mitad).decant).toEqual({ rifa: actual, libres: 1, libresEnTotal: 4, siguiente: sigue });
    expect([siguienteDe(mitad, actual)?.id, siguienteDe(mitad, sigue), esperaA(mitad, sigue)?.id, esperaA(mitad, actual)]).toEqual([5, null, 2, null]);
    const llena = con(boleto(1, { rifaId: 2 }), boleto(2, { rifaId: 2 }));
    expect(rifasAbiertas(llena).decant).toMatchObject({ rifa: sigue, libres: 3, siguiente: null });
    expect(esperaA(llena, sigue)).toBeNull();
    // las dos llenas: avisa con la última
    const dos = con(...[1, 2].map((n) => boleto(n, { rifaId: 2 })), ...[1, 2, 3].map((n) => boleto(n, { rifaId: 5 })));
    expect(rifasAbiertas(dos).decant).toMatchObject({ rifa: sigue, libres: 0, libresEnTotal: 0 });
  });

  test("una venta que cruza de una a otra dice qué números le tocaron en cada una", () => {
    const b = (rifa_id: number, rifa: string, numero: number, libres: number, siguiente: string | null = null) => aBoletoDeVenta({ motivo: "boleto", rifa_id, rifa, premio: "x", numero, boletos: 100, libres, siguiente });
    expect(textoBoletosDeVentas([b(2, "Actual", 100, 0, "Siguiente"), b(5, "Siguiente", 1, 99), b(5, "Siguiente", 2, 98)])).toEqual({
      texto: "🎟️ Entró a la Actual con 1 boleto: 100; y a la Siguiente con 2 boletos: 001, 002. ¡Ya se llenó la Actual! Sortéala en Rifas.",
      alerta: true,
    });
    expect(textoBoletoDeVenta(b(2, "Actual", 100, 0, "Siguiente"))?.texto).toContain("las próximas ventas entran a la Siguiente");
  });
});
