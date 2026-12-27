import { describe, expect, test } from "vitest";
import type { BoletoRifa, CompraDeBoleto, DatosRifas, Rifa } from "../compartido/tipos";
import { buscarEnRifas, cuentasDeRifas, hoyEnMexico, pendientesDeRifas, situacionDe, textoEncontrados } from "../panel/negocio/rifas-control";

const HOY = "2026-12-23";
const rifa = (p: Partial<Rifa> = {}): Rifa => ({
  id: 1, nombre: "Rifa de botellas", premio: "Khamrah", presentacionId: null, costoPremio: 500, precioBoleto: 0, boletos: 10, fechaSorteo: null, notas: null,
  estado: "abierta", ganador: null, sorteadaEn: null, creadaEn: "2026-12-01T06:00:00Z", automatica: "frasco", canceladaEn: null, cancelacionMotivo: null,
  archivadaEn: null, ganadorAvisadoEn: null, premioEntregadoEn: null, ...p,
});
const boleto = (numero: number, p: Partial<BoletoRifa> = {}): BoletoRifa => ({
  rifaId: 1, numero, nombre: "Ana Ruíz", telefono: "3312345678", pagado: true, apartadoEn: "x", pagadoEn: "x", pedidoId: null, clienteId: null, ...p,
});
const compra = (id: number, p: Partial<CompraDeBoleto> = {}): [number, CompraDeBoleto] => [
  id,
  { id, clienteId: 1, estado: "entregado", precioPactado: 1000, saldo: 0, marca: null, perfume: null, ml: 100, decantMl: null, imagenUrl: null, creadoEn: "2026-12-10T18:00:00Z", ...p },
];
const nada = new Map<number, number>();
const textos = (datos: DatosRifas, compras: Map<number, CompraDeBoleto> | null = new Map(), faltan = nada) => pendientesDeRifas(datos, compras, faltan, HOY).map((p) => p.texto);

describe("en qué va cada rifa", () => {
  test("lista si se llenó o llegó su día; próxima a 7 días o menos", () => {
    const de = (p: Partial<Rifa>, n = 1) => situacionDe(rifa(p), Array.from({ length: n }, (_, i) => boleto(i + 1)), HOY);
    expect(de({}, 10)).toBe("lista");
    expect(de({ fechaSorteo: "2026-12-23" })).toBe("lista");
    expect(de({ fechaSorteo: "2026-12-20" })).toBe("lista");
    expect(de({ fechaSorteo: "2026-12-30" })).toBe("proxima");
    expect(de({ fechaSorteo: "2026-12-31" })).toBe("abierta");
    expect(de({})).toBe("abierta");
    expect(de({ estado: "sorteada", ganador: 1 }, 10)).toBe("cerrada");
  });

  test("el día es el de México aunque en UTC ya sea mañana", () => {
    expect(hoyEnMexico(new Date("2026-12-24T03:00:00Z"))).toBe("2026-12-23");
  });
});

describe("por hacer", () => {
  test("una rifa que apenas se llena no inventa pendientes", () => {
    expect(textos({ rifas: [rifa()], boletos: [boleto(1, { pedidoId: 5 })] }, new Map([compra(5, { estado: "comprado" })]))).toEqual([]);
  });

  test("llena: se puede sortear y dice cuántos esperan su entrega", () => {
    const boletos = [boleto(1, { pedidoId: 5 }), boleto(2, { pedidoId: 6 })];
    expect(textos({ rifas: [rifa({ boletos: 2 })], boletos }, new Map([compra(5), compra(6, { estado: "comprado" })]))).toEqual([
      "Ya se llenó: ya la puedes sortear.",
      "Prepara la siguiente: las ventas nuevas se quedan sin boleto.",
      "1 boleto espera a que entregues su compra para participar.",
    ]);
  });

  test("sin nadie que participe no dice que se puede sortear", () => {
    expect(textos({ rifas: [rifa({ boletos: 1 })], boletos: [boleto(1, { pedidoId: 5 })] }, new Map([compra(5, { estado: "comprado" })]))[0]).toContain("todavía no participa ningún boleto");
  });

  test("atrasada, mañana, sin boleto, sin pagar y sin WhatsApp", () => {
    expect(textos({ rifas: [rifa({ fechaSorteo: "2026-12-20" })], boletos: [boleto(1)] })[0]).toMatch(/^El sorteo era el domingo, 20 de diciembre/);
    expect(textos({ rifas: [rifa({ fechaSorteo: "2026-12-24" })], boletos: [boleto(1)] })).toEqual(["Se sortea mañana."]);
    expect(textos({ rifas: [rifa({ automatica: null, precioBoleto: 50 })], boletos: [boleto(1, { pagado: false, telefono: null })] }, new Map(), new Map([[1, 3]]))).toEqual([
      "3 ventas entregadas se quedaron sin su boleto.",
      "1 boleto apartado sin pagar.",
      "1 boleto sin WhatsApp: si gana, no podrás avisarle.",
    ]);
  });

  test("después del sorteo: avisar y entregar, hasta que lo marcas", () => {
    const sorteada = rifa({ estado: "sorteada", ganador: 1 });
    expect(textos({ rifas: [sorteada], boletos: [boleto(1)] })).toEqual(["Avísale a quien ganó.", "Falta entregar el premio."]);
    expect(textos({ rifas: [{ ...sorteada, ganadorAvisadoEn: "x", premioEntregadoEn: "x" }], boletos: [] })).toEqual([]);
    expect(textos({ rifas: [{ ...sorteada, archivadaEn: "x" }, rifa({ estado: "cancelada" })], boletos: [] })).toEqual([]);
  });
});

describe("buscar", () => {
  const rifas = [rifa(), rifa({ id: 2, nombre: "Rifa navideña", premio: "Eros" })];
  const datos: DatosRifas = { rifas, boletos: [boleto(1), boleto(7), boleto(7, { rifaId: 2, nombre: "Beto Luna", telefono: "5598765432" })] };
  const ids = (t: string) => buscarEnRifas(datos, rifas, t).map((x) => [x.rifa.id, x.boletos.map((b) => b.numero)]);

  test("por persona sin acentos, rifa, premio, número y WhatsApp", () => {
    expect(ids("ruiz ANA")).toEqual([[1, [1, 7]]]);
    expect(ids("navidena")).toEqual([[2, []]]);
    expect(ids("eros")).toEqual([[2, []]]);
    expect(ids("07")).toEqual([[1, [7]], [2, [7]]]);
    expect(ids("+52 1 55 9876 5432")).toEqual([[2, [7]]]);
    expect(ids("98765")).toEqual([[2, [7]]]);
    expect(ids("nadie")).toEqual([]);
    expect(ids(" ")).toEqual([[1, []], [2, []]]);
  });

  test("junta los números de cada persona", () => {
    expect(textoEncontrados(rifas[0]!, [boleto(1), boleto(7)])).toBe("Ana Ruíz: 01, 07");
    expect(textoEncontrados(rifas[0]!, [1, 2, 3].map((n) => boleto(n, { nombre: `P${n}` })), 2)).toBe("P1: 01 · P2: 02 y 1 más");
  });
});

describe("cuentas", () => {
  test("las gratuitas y las que se venden no se mezclan; las canceladas no cuentan", () => {
    const datos: DatosRifas = {
      rifas: [rifa(), rifa({ id: 2, automatica: null, precioBoleto: 50, costoPremio: 300 }), rifa({ id: 3, estado: "cancelada" })],
      boletos: [boleto(1, { pedidoId: 5 }), boleto(1, { rifaId: 2 }), boleto(2, { rifaId: 2, pagado: false, nombre: "Beto", telefono: null }), boleto(1, { rifaId: 3 })],
    };
    const x = cuentasDeRifas(datos, new Map([compra(5)]));
    expect(x.gratuitas).toEqual({ rifas: 1, boletos: 1, participantes: 1, repiten: 0, vendido: 1000, costoPremios: 500 });
    expect(x.dePaga).toEqual({ rifas: 1, participantes: 2, apartados: 2, pagados: 1, recaudado: 50, porCobrar: 50, costoPremios: 300, resultado: -250 });
    expect(cuentasDeRifas({ rifas: [], boletos: [] }, null)).toEqual({ gratuitas: null, dePaga: null });
  });

  test("cuenta personas por cliente o WhatsApp, y quién volvió otro día", () => {
    const boletos = [
      boleto(1, { pedidoId: 5 }),
      boleto(2, { pedidoId: 6, nombre: "Ana R." }), // misma clienta, otro día
      boleto(3, { nombre: "Anita" }), // a mano con su mismo WhatsApp
      boleto(4, { pedidoId: 7, telefono: null, nombre: "Beto" }), // dos piezas el mismo día
      boleto(5, { pedidoId: 8, telefono: null, nombre: "Beto" }),
      boleto(6, { telefono: null, nombre: "Carla" }),
    ];
    const compras = new Map([compra(5), compra(6, { creadoEn: "2026-12-12T18:00:00Z" }), compra(7, { clienteId: 2 }), compra(8, { clienteId: 2, estado: "cancelado" })]);
    expect(cuentasDeRifas({ rifas: [rifa()], boletos }, compras).gratuitas).toMatchObject({ boletos: 6, participantes: 3, repiten: 1, vendido: 3000 });
  });
});

test("pocos boletos sin siguiente: avisa que la prepares; con la siguiente lista ya no", () => {
  const actual = rifa({ id: 1, boletos: 100 });
  const boletos = Array.from({ length: 99 }, (_, i) => boleto(i + 1));
  const avisa = (rifas: Rifa[]) => pendientesDeRifas({ rifas, boletos }, null, new Map(), "2026-12-27").filter((p) => p.texto.includes("prepara la siguiente")).map((p) => p.texto);
  expect(avisa([actual])).toEqual(["Queda 1 boleto: prepara la siguiente para no parar."]);
  expect(avisa([actual, rifa({ id: 2, boletos: 50 })])).toEqual([]);
});
