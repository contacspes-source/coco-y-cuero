import { describe, expect, test } from "vitest";
import type { BoletoRifa, ClienteAdmin, CompraDeBoleto, DatosRifas, Mensaje, Permiso, Rifa, TarjetaDeCliente } from "../compartido/tipos";
import type { RepositorioParticipantes } from "../panel/datos/contratos";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import {
  claveDe, coincideParticipante, estaEnFiltro, faltanPorEscribir, impedimento, mensajesDe, mensajesPosibles, parecidos, participantes,
  LUGAR_DEL_ENLACE, permisoVigente, resumenDeParticipante, ServicioParticipantes, textoDeCuenta, textoMensaje, ultimoEnviado, volvieronTrasMensaje,
} from "../panel/negocio/participantes";

const rifa = (p: Partial<Rifa> = {}): Rifa => ({
  id: 1, nombre: "Rifa de decants", premio: "Khamrah", presentacionId: null, costoPremio: 500, precioBoleto: 50, boletos: 50, fechaSorteo: "2026-12-30", notas: null,
  estado: "abierta", ganador: null, sorteadaEn: null, creadaEn: "2026-12-01T06:00:00Z", automatica: "decant", canceladaEn: null, cancelacionMotivo: null,
  archivadaEn: null, ganadorAvisadoEn: null, premioEntregadoEn: null, ...p,
});
const boleto = (numero: number, p: Partial<BoletoRifa> = {}): BoletoRifa => ({
  rifaId: 1, numero, nombre: "Ana Ruiz", telefono: "3312345678", pagado: true, apartadoEn: "x", pagadoEn: "x", pedidoId: null, clienteId: null, ...p,
});
const compra = (id: number, p: Partial<CompraDeBoleto> = {}): [number, CompraDeBoleto] => [
  id,
  { id, clienteId: 12, estado: "entregado", precioPactado: 200, saldo: 0, marca: null, perfume: null, ml: null, decantMl: 10, imagenUrl: null, creadoEn: "2026-12-10T18:00:00Z", ...p },
];
const cliente = (id: number, nombre: string, telefono: string | null) => ({ id, nombre, telefono, rol: "cliente", numeroCliente: 1000 + id }) as ClienteAdmin;
const mensaje = (id: number, p: Partial<Mensaje> = {}): Mensaje => ({
  id, clienteId: null, rifaId: 1, tipo: "confirmacion", clave: null, telefono: "3312345678", texto: "Hola", estado: "enviado", preparadoEn: "2026-12-11T00:00:00Z", enviadoEn: "2026-12-11T00:00:00Z", ...p,
});
const permiso = (id: number, acepta: boolean, p: Partial<Permiso> = {}): Permiso => ({ id, clienteId: 12, tipo: "avisos", acepta, como: "WhatsApp", creadoEn: "x", ...p });

describe("quién es quién", () => {
  test("el cliente sale de la venta o de la liga; el mismo WhatsApp no une a nadie", () => {
    const compras = new Map([compra(5)]);
    expect(claveDe(boleto(1, { pedidoId: 5 }), compras)).toBe("c12");
    expect(claveDe(boleto(1, { clienteId: 12 }), compras)).toBe("c12");
    expect(claveDe(boleto(1), compras)).toBe("t3312345678");
    expect(claveDe(boleto(1, { telefono: null, nombre: " Ana Ruíz " }), compras)).toBe("nana ruiz");
    const lista = participantes({ rifas: [rifa()], boletos: [boleto(1, { pedidoId: 5 }), boleto(2, { clienteId: 12 }), boleto(3)] }, compras, [cliente(12, "Ana Ruiz López", "3300000000")]);
    // del cliente se usan sus datos de hoy, no los que tenía el boleto
    expect(lista.map((p) => [p.clave, p.nombre, p.telefono, p.boletos.length])).toEqual([["t3312345678", "Ana Ruiz", "3312345678", 1], ["c12", "Ana Ruiz López", "3300000000", 2]]);
  });

  test("avisa de parecidos sin contarse a sí mismo", () => {
    const clientes = [cliente(12, "Ana Ruiz", "3312345678"), cliente(13, "Otra", "3312345678"), cliente(14, "Beto", "3399999999")];
    const [suelta] = participantes({ rifas: [rifa()], boletos: [boleto(1)] }, null, clientes);
    expect(parecidos(suelta!, clientes).map((c) => c.id)).toEqual([12, 13]);
    const [ligada] = participantes({ rifas: [rifa()], boletos: [boleto(1, { clienteId: 12 })] }, null, clientes);
    expect(parecidos(ligada!, clientes).map((c) => c.id)).toEqual([13]);
  });

  test("busca por nombre sin acentos o por WhatsApp", () => {
    const p = { clave: "x", clienteId: null, nombre: "Ána Ruiz", telefono: "3312345678", sinCuenta: false, boletos: [] };
    expect(["ruiz ana", "1234", "+52 33 1234 5678", " "].map((t) => coincideParticipante(p, t))).toEqual([true, true, true, true]);
    expect(["beto", "999"].map((t) => coincideParticipante(p, t))).toEqual([false, false]);
    expect(coincideParticipante({ ...p, telefono: null }, "33")).toBe(false);
  });
});

test("el resumen separa boletos, compras y premios; lo cancelado no cuenta", () => {
  const datos: DatosRifas = {
    rifas: [rifa({ estado: "sorteada", ganador: 1 }), rifa({ id: 2, automatica: null }), rifa({ id: 3, automatica: null, estado: "cancelada" })],
    boletos: [
      boleto(1, { pedidoId: 5 }), boleto(2, { pedidoId: 6 }), boleto(3, { pedidoId: 7 }),
      boleto(1, { rifaId: 2, clienteId: 12 }), boleto(2, { rifaId: 2, clienteId: 12, pagado: false }), boleto(1, { rifaId: 3, clienteId: 12 }),
    ],
  };
  const compras = new Map([compra(5), compra(6, { creadoEn: "2026-12-12T18:00:00Z", saldo: 80 }), compra(7, { estado: "cancelado", saldo: 200 })]);
  const [p] = participantes(datos, compras, []);
  const x = resumenDeParticipante(p!, datos, compras);
  expect(x).toMatchObject({ rifas: 2, boletos: 5, pagado: 50, debeBoletos: 50, debeCompras: 80, comprado: 400, dias: 2 });
  expect(x.premios.map((r) => r.id)).toEqual([1]);
  expect((["todos", "deben", "ganadores", "repiten", "sin-whatsapp"] as const).map((f) => estaEnFiltro(p!, x, f))).toEqual([true, true, true, true, false]);
});

describe("permisos", () => {
  const p = { clienteId: 12, telefono: "3312345678" };
  test("vale la última respuesta y al ganador siempre se le avisa", () => {
    expect(permisoVigente([permiso(1, false), permiso(2, true)], 12, "avisos")?.id).toBe(2);
    expect(permisoVigente([permiso(1, false)], null, "avisos")).toBeNull();
    const baja = [permiso(1, true), permiso(2, false)];
    expect(impedimento(p, "confirmacion", baja)).toBe("Pidió no recibir avisos de rifas.");
    expect(impedimento(p, "seguimiento", baja)).toBeNull();
    expect(impedimento(p, "ganador", baja)).toBeNull();
    expect(impedimento({ ...p, telefono: null }, "ganador", [])).toBe("No tiene WhatsApp registrado.");
  });
});

describe("mensajes", () => {
  const compras = new Map([compra(5), compra(6, { estado: "comprado" }), compra(7, { estado: "cancelado" })]);

  test("solo los que tocan según la rifa", () => {
    expect(mensajesPosibles(rifa(), [boleto(1)], null)).toEqual(["confirmacion", "aviso_sorteo"]);
    expect(mensajesPosibles(rifa({ automatica: null }), [boleto(1, { pagado: false })], null)[0]).toBe("recordatorio_pago");
    expect(mensajesPosibles(rifa({ estado: "sorteada", ganador: 1 }), [boleto(1)], null)).toEqual(["ganador", "seguimiento"]);
    expect(mensajesPosibles(rifa({ estado: "sorteada", ganador: 9 }), [boleto(1)], null)).toEqual(["seguimiento"]);
    expect(mensajesPosibles(rifa({ estado: "cancelada" }), [boleto(1)], null)).toEqual([]);
    expect(mensajesPosibles(rifa(), [boleto(1, { pedidoId: 7 })], compras)).toEqual([]);
  });

  test("el aviso del sorteo no promete participar a quien aún no entra", () => {
    const t = textoMensaje("aviso_sorteo", rifa(), "Ana", [boleto(6, { pedidoId: 6 }), boleto(5, { pedidoId: 5 }), boleto(7, { pedidoId: 7 })], compras);
    expect(t).toContain("se sortea el miércoles, 30 de diciembre");
    expect(t).toContain("Participas con: 05. Entra cuando recibas tu compra: 06.");
    expect(t).not.toContain("07");
  });

  test("recordatorio, ganador y seguimiento", () => {
    const paga = rifa({ automatica: null });
    expect(textoMensaje("recordatorio_pago", paga, "Ana", [boleto(1), boleto(2, { pagado: false }), boleto(3, { pagado: false })], null)).toContain("tus boletos 02, 03 de la rifa \"Rifa de decants\" siguen apartados. Falta pagar $100");
    const sorteada = rifa({ estado: "sorteada", ganador: 1 });
    expect(textoMensaje("ganador", sorteada, "Ana", [boleto(1), boleto(2)], null)).toContain("Tu boleto 01 ganó");
    const no = textoMensaje("seguimiento", sorteada, "Beto", [boleto(2)], null);
    expect(no).toContain("Salió el número 01; esta vez no fue el tuyo.");
    expect(no).toContain("Si prefieres no recibir promociones");
    expect(textoMensaje("seguimiento", sorteada, "Ana", [boleto(1)], null)).toContain("¿qué tal tu premio");
  });

  test("lo preparado no cuenta como enviado", () => {
    const m = [mensaje(1), mensaje(2, { estado: "preparado", enviadoEn: null }), mensaje(3, { telefono: "3399999999" }), mensaje(4, { clienteId: 12, telefono: "3300000000", enviadoEn: "2026-12-12T00:00:00Z" })];
    const suyos = mensajesDe({ clienteId: 12, telefono: "3312345678" }, m);
    expect(suyos.map((x) => x.id)).toEqual([4, 2, 1]);
    expect(ultimoEnviado(suyos)?.id).toBe(4);
    expect(ultimoEnviado([m[1]!])).toBeNull();
  });

  test("a quién le falta: sin baja, con WhatsApp y sin envío confirmado", () => {
    const boletos = [
      boleto(1, { clienteId: 12, telefono: "3300000012" }), boleto(2, { clienteId: 13, telefono: "3300000013" }), boleto(3, { telefono: "3300000014", nombre: "Enviado" }),
      boleto(4, { telefono: "3300000015", nombre: "Preparado" }), boleto(5, { telefono: null, nombre: "Sin número" }),
    ];
    const lista = participantes({ rifas: [rifa()], boletos }, null, []);
    const x = { permisos: [permiso(1, false)], mensajes: [mensaje(1, { telefono: "3300000014" }), mensaje(2, { telefono: "3300000015", estado: "preparado", enviadoEn: null })] };
    expect(faltanPorEscribir(rifa(), "confirmacion", lista, null, x).map((p) => p.boletos[0]!.numero).sort()).toEqual([2, 4]);
    const sorteada = rifa({ estado: "sorteada", ganador: 2 });
    expect(faltanPorEscribir(sorteada, "seguimiento", lista, null, { permisos: [], mensajes: [] }).map((p) => p.boletos[0]!.numero).sort()).toEqual([1, 3, 4]);
  });

  test("quién volvió: solo compras después del primer envío", () => {
    const datos = { rifas: [rifa()], boletos: [boleto(1, { pedidoId: 5 }), boleto(2, { pedidoId: 6 }), boleto(3, { pedidoId: 8 })] };
    const c = new Map([compra(5), compra(6, { creadoEn: "2026-12-20T00:00:00Z" }), compra(8, { clienteId: 13 })]);
    const lista = participantes(datos, c, []);
    expect(volvieronTrasMensaje(lista, [mensaje(1, { clienteId: 12, telefono: "1" }), mensaje(2, { clienteId: 13, telefono: "2" })], c)).toEqual({ escritos: 2, volvieron: 1 });
    expect(volvieronTrasMensaje(lista, [mensaje(1, { clienteId: 12, estado: "preparado", enviadoEn: null, telefono: "1" })], c)).toEqual({ escritos: 0, volvieron: 0 });
  });
});

test("el servicio valida, y liga rifa por rifa solo los apartados a mano", async () => {
  const llamadas: unknown[][] = [];
  const anota = (nombre: string) => async (...args: unknown[]) => { llamadas.push([nombre, ...args]); };
  const repo: RepositorioParticipantes = {
    cargarMensajes: async () => null,
    preparar: async (...args) => { llamadas.push(["preparar", ...args]); return 7; },
    marcar: anota("marcar"), anotarPermiso: anota("permiso"), ligar: anota("ligar"),
  };
  const s = new ServicioParticipantes(repo);
  await expect(s.preparar(1, "confirmacion", "3312345678", "  ")).rejects.toBeInstanceOf(ErrorDeValidacion);
  await expect(s.anotarPermiso(12, "avisos", true, " ")).rejects.toBeInstanceOf(ErrorDeValidacion);
  expect(await s.preparar(1, "confirmacion", "3312345678", " Hola ")).toBe(7);
  await s.ligar({ clave: "x", clienteId: null, nombre: "Ana", telefono: null, sinCuenta: false, boletos: [boleto(1), boleto(2), boleto(3, { pedidoId: 5 }), boleto(1, { rifaId: 2 })] }, 12);
  expect(llamadas).toEqual([["preparar", 1, "confirmacion", "3312345678", "Hola"], ["ligar", 1, [1, 2], 12], ["ligar", 2, [1], 12]]);
});

describe("invitar a crear su cuenta", () => {
  const con = (id: number, p: Partial<ClienteAdmin> = {}) => ({ ...cliente(id, `Cliente ${id}`, `33000000${id}`), activo: true, conCuenta: false, ...p }) as ClienteAdmin;

  test("solo a clientes sin cuenta, y una vez aunque tengan boletos en varias rifas", () => {
    const clientes = [con(12), con(13, { conCuenta: true }), con(14, { activo: false }), con(15), con(16)];
    const boletos = [...[12, 13, 14, 15, 16].map((id, i) => boleto(i + 1, { clienteId: id })), boleto(9)];
    const lista = participantes({ rifas: [rifa()], boletos }, null, clientes);
    const x = { mensajes: [mensaje(1, { clienteId: 15, tipo: "cuenta", rifaId: 7 })], permisos: [permiso(1, false, { clienteId: 16, tipo: "promociones" })] };
    expect(faltanPorEscribir(rifa(), "cuenta", lista, null, x).map((p) => p.clienteId)).toEqual([12]);
    expect(mensajesPosibles(rifa({ estado: "sorteada", ganador: 1 }), [boleto(1)], null, true)).toEqual(["ganador", "seguimiento", "cuenta"]);
    expect(mensajesPosibles(rifa({ estado: "cancelada" }), [boleto(1)], null, true)).toEqual([]);
  });

  test("el texto lleva el lugar del enlace, nunca un código", () => {
    const alAbrir = { sellos: 3, meta: 8, lista: [], valor: null, caducanEn: null, conCuenta: false, regalos: [] };
    const conSellos = textoDeCuenta("Ana Ruiz", { alAbrir } as unknown as TarjetaDeCliente);
    expect(conSellos).toContain("3 de 8 sellos");
    for (const x of [conSellos, textoDeCuenta("Ana Ruiz", null)]) {
      expect(x.split(LUGAR_DEL_ENLACE)).toHaveLength(2);
      expect(x).toContain("Si prefieres no recibir promociones");
    }
  });
});
