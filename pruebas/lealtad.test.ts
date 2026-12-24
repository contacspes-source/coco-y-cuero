import { describe, expect, test } from "vitest";
import { aTarjeta, codigoDeInvitacion, enlaceDeInvitacion, faltan, regalosDisponibles, type TarjetaSellos } from "../compartido/lealtad";
import type { TarjetaDeCliente, UsoDeRegalo } from "../compartido/tipos";
import type { RepositorioLealtad } from "../panel/datos/contratos";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import { esLectura } from "../panel/negocio/frescura";
import {
  ServicioLealtad,
  diferenciaDeRegalo,
  estaEnGrupoDeTarjetas,
  mensajeDeEnlaceConSellos,
  mensajeDeSellos,
  ordenarTarjetas,
  resumenDeTarjeta,
} from "../panel/negocio/lealtad";
import { ServicioCuenta, paraPedirOtraVez, quienEntra, telefonoLegible, textoDeAhorro, type PedidoPropio } from "../sitio/negocio/cuenta";

const tarjeta = (x: Partial<TarjetaSellos> = {}): TarjetaSellos => ({ sellos: 0, meta: 8, lista: [], valor: null, caducanEn: null, conCuenta: true, regalos: [], ...x });
const compras = (n: number) => Array.from({ length: n }, () => ({ tipo: "compra" as const, fecha: "2026-12-20T00:00:00Z", nombre: null }));
const regalo = { numero: 1, valor: 60, estado: "disponible" as const, venceEn: "2027-02-20T00:00:00Z" };
const de = (id: number, t: TarjetaSellos, alAbrir = t): TarjetaDeCliente => ({ clienteId: id, tarjeta: t, alAbrir, padrinoId: null, padrino: null, invitados: 0 });

describe("tarjeta que manda la base", () => {
  test("se lee completa", () => {
    const t = aTarjeta({ sellos: 5, meta: 8, valor: "60", con_cuenta: true, caducan_en: null, lista: [{ tipo: "amigo", fecha: "x", nombre: "Andrea L." }], regalos: [{ numero: 1, valor: "50.00", estado: "usado", vence_en: null }] })!;
    expect(t).toMatchObject({ sellos: 5, valor: 60, conCuenta: true, lista: [{ nombre: "Andrea L." }], regalos: [{ valor: 50, estado: "usado" }] });
    expect(faltan(t)).toBe(3);
  });
  test("sin tarjeta es null", () => expect(aTarjeta(null)).toBeNull());
  test("primero el regalo que vence antes", () => {
    const t = tarjeta({ regalos: [{ ...regalo, numero: 2, venceEn: "2027-03-01" }, regalo, { ...regalo, numero: 3, estado: "vencido", venceEn: "2026-01-01" }] });
    expect(regalosDisponibles(t).map((r) => r.numero)).toEqual([1, 2]);
  });
});

describe("invitaciones", () => {
  test("ida y vuelta", () => {
    expect(enlaceDeInvitacion("https://cocoycuero.com/", "AB12CD34")).toBe("https://cocoycuero.com/#invita=AB12CD34");
    expect(codigoDeInvitacion("#invita=ab12cd34")).toBe("AB12CD34");
  });
  test("lo demás se ignora", () => {
    for (const x of ["", "#invita=", "#invita=<script>", "#enlazar=AB12CD34", "#invita=AB12CD345"]) expect(codigoDeInvitacion(x)).toBeNull();
  });
});

describe("panel", () => {
  test("a quién le falta poco: sin cuenta cuenta lo que tendría al abrirla", () => {
    const sinCuenta = de(1, tarjeta({ conCuenta: false }), tarjeta({ sellos: 6, lista: compras(6) }));
    expect(estaEnGrupoDeTarjetas(sinCuenta, "poco")).toBe(true);
    expect(estaEnGrupoDeTarjetas(de(2, tarjeta({ sellos: 4, lista: compras(4) })), "poco")).toBe(false);
    expect(estaEnGrupoDeTarjetas(de(3, tarjeta({ sellos: 7, regalos: [regalo] })), "regalo")).toBe(true);
  });
  test("quien nunca ha comprado no sale en la lista", () => {
    expect(estaEnGrupoDeTarjetas(de(1, tarjeta({ conCuenta: false }), tarjeta({ sellos: 1, lista: [{ tipo: "cuenta", fecha: "", nombre: null }] })), "todas")).toBe(false);
  });
  test("primero quien ya ganó", () =>
    expect(ordenarTarjetas([de(1, tarjeta({ sellos: 7 })), de(2, tarjeta({ regalos: [regalo] })), de(3, tarjeta({ sellos: 2 }))]).map((t) => t.clienteId)).toEqual([2, 1, 3]));

  test("textos", () => {
    expect(resumenDeTarjeta(tarjeta({ sellos: 7 }))).toBe("Lleva 7 de 8 sellos: le falta 1.");
    expect(mensajeDeSellos("Ana López", tarjeta({ sellos: 5 }))).toContain("Hola Ana, llevas 5 de 8 sellos");
    expect(mensajeDeSellos("Ana López", tarjeta({ regalos: [regalo] }))).toContain("hasta $60");
    const m = mensajeDeEnlaceConSellos("Ana López", tarjeta({ sellos: 5 }), "https://x/#enlazar=1");
    expect(m).toContain("tienes 5 de 8 sellos");
    expect(m).toContain("https://x/#enlazar=1");
  });

  test("con regalo ganado lo dice primero, con su valor", () => {
    const m = mensajeDeEnlaceConSellos("Ana López", tarjeta({ sellos: 0, regalos: [regalo] }), "https://x/#enlazar=1");
    expect(m).toContain("ya te ganaste un decant gratis de hasta $60");
    expect(m).not.toContain("0 de 8");
  });

  test("la diferencia nunca es negativa", () => {
    expect(diferenciaDeRegalo(120, regalo)).toBe(60);
    expect(diferenciaDeRegalo(50, regalo)).toBe(0);
  });

  test("leer tarjetas no invalida lo guardado en memoria; entregar un regalo sí", () => {
    expect(esLectura("cargar") && esLectura("cargarTodas")).toBe(true);
    expect(esLectura("usarRegalo") || esLectura("guardarPadrino")).toBe(false);
  });

  test("entregar: pide perfume, tamaño y forma de pago solo si hay diferencia", async () => {
    const usos: UsoDeRegalo[] = [];
    const repo: RepositorioLealtad = { cargar: async () => null, compararLibro: async () => null, guardarPadrino: async () => {}, crearEnlaceContrasena: async () => ({ codigo: "", venceEn: "" }), usarRegalo: async (u) => (usos.push(u), 9) };
    const s = new ServicioLealtad(repo);
    await expect(s.usarRegalo(1, regalo, { presentacionId: null, ml: 5, precioLista: 50, forma: null })).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(s.usarRegalo(1, regalo, { presentacionId: 3, ml: 10, precioLista: 120, forma: null })).rejects.toThrow("diferencia");
    expect(await s.usarRegalo(1, regalo, { presentacionId: 3, ml: 5, precioLista: 50, forma: "efectivo" })).toBe(9);
    expect(usos).toEqual([{ clienteId: 1, presentacionId: 3, ml: 5, precioLista: 50, forma: null }]);
    expect(await s.cargar(1)).toBeNull();
  });
});

describe("página: entrar con WhatsApp o correo", () => {
  test("reconoce cuál es", () => {
    expect(quienEntra(" 33 1040 0001 ")).toEqual({ telefono: "3310400001" });
    expect(quienEntra("+52 33 1040 0001")).toEqual({ telefono: "3310400001" });
    expect(quienEntra("Ana@Correo.mx")).toEqual({ correo: "ana@correo.mx" });
    for (const x of ["", "123", "ana", "ana3310400001"]) expect(quienEntra(x)).toBeNull();
    expect(telefonoLegible("3310400001")).toBe("33 1040 0001");
  });

  function servicio(fallaAlEntrar = false) {
    const pasos: unknown[][] = [];
    let enlace: string | null = "abc";
    const repo = new Proxy({} as ConstructorParameters<typeof ServicioCuenta>[0], {
      get: (_, m) => (...a: unknown[]) => {
        if (m === "enlacePendiente") return enlace;
        if (m === "invitacionPendiente") return "ABCD1234";
        pasos.push([m, ...a]);
        if (m === "olvidarEnlace") enlace = null;
        if (m === "entrar" && fallaAlEntrar) return Promise.reject(new Error("captcha"));
        return Promise.resolve();
      },
    });
    return { s: new ServicioCuenta(repo), pasos };
  }

  test("contraseña débil no llega al servidor", async () => {
    const { s, pasos } = servicio();
    await expect(s.registrarConTelefono("abc", { telefono: "3310400001", nombre: "Ana" }, "corta", "tok")).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(pasos).toEqual([]);
  });
  test("se registra con el teléfono del enlace y olvida el código", async () => {
    const { s, pasos } = servicio();
    await s.registrarConTelefono("abc", { telefono: "3310400001", nombre: "Ana" }, "Perfume2026", "tok");
    expect(pasos[0]).toEqual(["registrarConTelefono", { telefono: "3310400001", nombre: "Ana", contrasena: "Perfume2026", enlace: "abc", invita: "ABCD1234" }, "tok"]);
    expect(s.enlacePendiente()).toBeNull();
  });
  test("si la contraseña quedó pero no pudo entrar, el enlace ya no se reintenta", async () => {
    const { s } = servicio(true);
    await expect(s.cambiarContrasenaConEnlace("abc", "3310400001", "Perfume2026", "tok")).rejects.toThrow("captcha");
    expect(s.enlacePendiente()).toBeNull();
  });
});

describe("página: mis compras", () => {
  const p = (x: Partial<PedidoPropio>) => ({ estado: "entregado", marca: "Lattafa", perfume: "Asad", descuento: 0, precioPactado: 50, decantMl: 5, ...x }) as PedidoPropio;
  test("pedir otra vez: entregados, sin repetir, máximo 3", () => {
    const l = [p({}), p({}), p({ perfume: "Khamrah" }), p({ perfume: "Yara", estado: "apartado" }), p({ perfume: "Fakhar" }), p({ perfume: "Oud" })];
    expect(paraPedirOtraVez(l).map((x) => x.perfume)).toEqual(["Asad", "Khamrah", "Fakhar"]);
  });
  test("el ahorro de un decant ya no se anuncia como bienvenida", () => {
    expect(textoDeAhorro(p({}))).toBeNull();
    expect(textoDeAhorro(p({ descuento: 50, precioPactado: 0 }))).toBe("regalo");
    expect(textoDeAhorro(p({ descuento: 10 }))).toBe("descuento");
    expect(textoDeAhorro(p({ descuento: 100, decantMl: null }))).toBe("bienvenida");
  });
});
