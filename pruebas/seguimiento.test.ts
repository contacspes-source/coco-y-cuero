import { describe, expect, test } from "vitest";
import type { ClienteAdmin, Mensaje, SeguimientoPendiente, TipoSeguimiento } from "../compartido/tipos";
import { aSeguimiento } from "../panel/datos/repositorio-seguimiento";
import { esLectura } from "../panel/negocio/frescura";
import { LUGAR_DEL_ENLACE } from "../panel/negocio/participantes";
import { MOTIVOS, motivoDe, resultadosDe, ServicioSeguimiento, sinConfirmar, textoDeSeguimiento } from "../panel/negocio/seguimiento";

const s = (tipo: TipoSeguimiento, datos: SeguimientoPendiente["datos"] = {}): SeguimientoPendiente => ({ clienteId: 1, tipo, clave: `${tipo}:1`, datos });
const mensaje = (id: number, p: Partial<Mensaje> = {}): Mensaje => ({
  id, clienteId: 1, rifaId: null, tipo: "cuenta", clave: "cuenta:1", telefono: "3300000000", texto: "x", estado: "enviado", preparadoEn: "2026-12-20T00:00:00Z", enviadoEn: "2026-12-20T00:00:00Z", ...p,
});
const cliente = (id: number, p: Partial<ClienteAdmin> = {}) => ({ id, conCuenta: false, entregados: 1, ultimaCompra: null, ...p }) as ClienteAdmin;

describe("qué se le dice", () => {
  test("cada motivo tiene su texto y, si es promoción, cómo dejar de recibirla", () => {
    for (const { tipo } of MOTIVOS) {
      const t = textoDeSeguimiento(s(tipo, { sellos: 6, meta: 8, valor: 50 }), "Ana Ruiz");
      expect(t.startsWith("Hola Ana, ")).toBe(true);
      expect(t).not.toMatch(/undefined|null|NaN/);
      if (["caducan", "poco", "cuenta", "volver"].includes(tipo)) expect(t).toContain("no recibir promociones");
      expect(t.includes(LUGAR_DEL_ENLACE)).toBe(tipo === "cuenta");
    }
  });

  test("las fechas van en hora de México", () => {
    expect(textoDeSeguimiento(s("vence", { valor: 50, venceEn: "2027-01-04T03:00:00Z" }), "Ana")).toContain("vence el 3 de enero");
    expect(motivoDe(s("caducan", { sellos: 2, caducanEn: "2027-01-04T03:00:00Z" }))).toBe("2 sellos, caducan el 3 de enero");
  });

  test("el recordatorio concuerda en singular y plural", () => {
    expect(textoDeSeguimiento(s("cuenta", { veces: 1, sellos: 1, regalos: 0 }), "Ana")).toContain("tu sello sigue guardado en Coco & Cuero. Solo falta que abras tu cuenta para usarlo:");
    expect(textoDeSeguimiento(s("cuenta", { veces: 1, sellos: 4, regalos: 0 }), "Ana")).toContain("tus 4 sellos siguen guardados en Coco & Cuero. Solo falta que abras tu cuenta para usarlos:");
    expect(textoDeSeguimiento(s("cuenta", { veces: 1, sellos: 0, regalos: 1 }), "Ana")).toContain("tu decant gratis sigue guardado");
  });

  test("dice qué compró y hace cuánto", () => {
    const compra = s("compra", { perfume: "Khamrah", decantMl: 10, entregadoEn: "2026-12-18T00:00:00Z" });
    expect(motivoDe(compra, new Date("2026-12-24T06:00:00Z"))).toBe("Khamrah (decant de 10 ml), hace 6 días");
    expect(textoDeSeguimiento(compra, "Ana")).toContain("con Khamrah (decant de 10 ml)");
    expect(textoDeSeguimiento(s("poco", { sellos: 7, meta: 8 }), "Ana")).toContain("Te falta 1 sello");
  });
});

test("los datos de la base llegan con su tipo y sin nulos", () => {
  expect(aSeguimiento({ cliente_id: "7", tipo: "compra", clave: "compra:9", datos: { perfume: "Khamrah", decant_ml: null, entregado_en: "2026-12-18" } })).toMatchObject({
    clienteId: 7, clave: "compra:9", datos: { perfume: "Khamrah", decantMl: undefined, entregadoEn: "2026-12-18" },
  });
});

test("falta confirmar: solo el mismo aviso del mismo cliente que sigue preparado", () => {
  const p = { estado: "preparado", enviadoEn: null } as const;
  const lista = [mensaje(1, p), mensaje(2, p), mensaje(3, { ...p, clienteId: 2 }), mensaje(4, { ...p, clave: "cuenta:2" }), mensaje(5)];
  expect(sinConfirmar(s("cuenta"), lista)?.id).toBe(2);
  expect(sinConfirmar(s("poco"), lista)).toBeNull();
});

test("resultados: cuenta clientes, no mensajes, y solo lo enviado", () => {
  const mensajes = [
    mensaje(1), mensaje(2, { enviadoEn: "2026-12-28T00:00:00Z" }),
    mensaje(3, { clienteId: 2, clave: null, rifaId: 1 }), // invitación desde una rifa
    mensaje(4, { clienteId: 3, tipo: "volver", clave: "volver:5" }),
    mensaje(5, { clienteId: 4, tipo: "confirmacion", clave: null, rifaId: 1 }), // de una rifa: no es seguimiento
    mensaje(6, { clienteId: 5, estado: "preparado", enviadoEn: null }),
  ];
  const clientes = [cliente(1, { conCuenta: true, ultimaCompra: "2026-12-25T00:00:00Z" }), cliente(2, { ultimaCompra: "2026-12-01T00:00:00Z" }), cliente(3), cliente(4), cliente(5)];
  expect(resultadosDe(mensajes, clientes)).toEqual({ invitados: 2, abrieron: 1, escritos: 3, compraron: 1 });
  expect(resultadosDe(mensajes, [cliente(1, { entregados: null })]).compraron).toBeNull();
});

describe("servicio", () => {
  const armar = (pendientes: SeguimientoPendiente[] | null = []) => {
    const hecho: unknown[] = [];
    const servicio = new ServicioSeguimiento(
      { cargarPendientes: async () => pendientes, preparar: async (...a) => (hecho.push(["preparar", ...a]), 9) },
      { cargarMensajes: async () => ({ mensajes: [mensaje(1)], permisos: [] }), marcar: async (...a) => void hecho.push(["marcar", ...a]) },
    );
    return { servicio, hecho };
  };

  test("sin la migración 050 no hay lista", async () => {
    expect(await armar(null).servicio.cargar()).toBeNull();
    expect((await armar().servicio.cargar())?.mensajes).toHaveLength(1);
  });

  test("preparar no marca nada como enviado; omitir deja el aviso descartado", async () => {
    const { servicio, hecho } = armar();
    await servicio.preparar(s("poco"), " Hola ");
    expect(hecho).toEqual([["preparar", 1, "poco:1", "Hola"]]);
    await expect(servicio.preparar(s("poco"), "  ")).rejects.toThrow();
    expect(await servicio.omitir(s("poco"))).toBe(9);
    expect(hecho.at(-1)).toEqual(["marcar", 9, "descartado"]);
  });

  test("leer la lista no caduca lo cargado; omitir sí", () => {
    expect(["cargar", "cargarPendientes"].every(esLectura)).toBe(true);
    expect(["preparar", "omitir", "confirmar", "deshacerOmitir"].some(esLectura)).toBe(false);
  });
});
