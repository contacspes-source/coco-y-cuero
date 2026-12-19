import { describe, expect, test } from "vitest";
import type { ClienteAdmin } from "../compartido/tipos";
import {
  NOMBRE_MOSTRADOR,
  buscar,
  clienteMostrador,
  esMostrador,
  gananciaEstimada,
  opcionesDeCliente,
  opcionesDePerfume,
  puedeCrearCliente,
} from "../panel/negocio/busqueda";
import { perfume } from "./fabrica";

function cliente(c: Partial<ClienteAdmin> & { id: number }): ClienteAdmin {
  return {
    numeroCliente: 1000 + c.id, nombre: `Cliente ${c.id}`, telefono: null, direccion: null, ciudad: null,
    canal: null, canalDetalle: null, correo: null, rol: "cliente", conCuenta: false, activo: true, bajaEn: null,
    creadoEn: "2026-10-01T00:00:00Z", pedidos: 0, pedidosActivos: 0, totalEntregado: 0, entregados: null, primeraCompra: null, ultimaCompra: null, saldo: null, ...c,
  };
}

const perfumes = [
  perfume({ id: 1, marca: "Lattafa", nombre: "Khamrah", presentaciones: [{ id: 11, ml: 100, precioVenta: 1200, costo: 700 }] }),
  perfume({ id: 2, marca: "Lattafa", nombre: "Khamrah Qahwa", presentaciones: [{ id: 21, ml: 100, precioVenta: 1300, costo: null }] }),
  perfume({ id: 3, marca: "Carolina Herrera", nombre: "212 VIP Men", presentaciones: [{ id: 31, ml: 50, precioVenta: 1800, costo: 1100 }, { id: 32, ml: 100, precioVenta: 2400, costo: 1500 }] }),
  perfume({ id: 4, marca: "Dior", nombre: "Sauvage", publicado: false, presentaciones: [{ id: 41, ml: 100, precioVenta: 3000, costo: 2000 }] }),
];

describe("buscador de perfumes", () => {
  const ops = opcionesDePerfume(perfumes);

  test("una opción por tamaño, publicados primero", () => {
    expect(ops.map((o) => o.clave)).toEqual(["31", "32", "11", "21", "41"]);
    expect(ops.at(-1)!.tenue).toBe(true);
    expect(ops.at(-1)!.detalle).toContain("oculto");
  });

  test("sin acentos, sin mayúsculas y en cualquier orden", () => {
    expect(buscar(ops, "KHAMRAH").map((o) => o.clave)).toEqual(["11", "21"]);
    expect(buscar(ops, "qahwa lattafa").map((o) => o.clave)).toEqual(["21"]);
    expect(buscar(ops, "212 100").map((o) => o.clave)).toEqual(["32"]);
    expect(buscar(ops, "sauvage").map((o) => o.clave)).toEqual(["41"]);
    expect(buscar(ops, "xyz")).toEqual([]);
  });

  test("el nombre más exacto sale primero", () => {
    expect(buscar(ops, "khamrah")[0]!.titulo).toBe("Lattafa Khamrah");
  });

  test("sin texto devuelve los primeros, respetando el límite", () => {
    expect(buscar(ops, "  ", 2)).toHaveLength(2);
  });

  test("muestra las piezas solo si llevas inventario de ese tamaño", () => {
    const ps = [perfume({ id: 5, marca: "Armaf", nombre: "Club de Nuit", presentaciones: [{ id: 51, ml: 105, precioVenta: 900, costo: 500, existencia: 3 }, { id: 52, ml: 200, precioVenta: 1500, costo: 900, existencia: 0 }] })];
    const o = opcionesDePerfume(ps);
    expect(o.map((x) => x.detalle)).toEqual(["105 ml · $900 · 3 en existencia", "200 ml · $1,500 · agotado"]);
    expect(o[0]!.dato.existencia).toBe(3);
    expect(ops[0]!.detalle).not.toContain("existencia");
  });

  test("trae precio y costo para calcular la ganancia", () => {
    const o = buscar(ops, "khamrah")[0]!.dato;
    expect([o.precio, o.costo, o.ml]).toEqual([1200, 700, 100]);
    expect(gananciaEstimada(1100, o.costo)).toBe(400);
    expect(gananciaEstimada(1100, null)).toBeNull();
  });
});

describe("buscador de clientes", () => {
  const clientes = [
    cliente({ id: 1, nombre: "José Pérez", telefono: "3312345678" }),
    cliente({ id: 2, nombre: "Ana López", ciudad: "Zamora" }),
    cliente({ id: 3, nombre: "Beto", activo: false }),
    cliente({ id: 4, nombre: NOMBRE_MOSTRADOR }),
    cliente({ id: 5, nombre: "Admin", rol: "admin" }),
  ];

  test("solo activos, sin el admin ni el de mostrador", () => {
    expect(opcionesDeCliente(clientes).map((o) => o.titulo)).toEqual(["Ana López", "José Pérez"]);
  });

  test("busca por nombre, teléfono, número o ciudad", () => {
    const ops = opcionesDeCliente(clientes);
    expect(buscar(ops, "jose").map((o) => o.dato.id)).toEqual([1]);
    expect(buscar(ops, "331234").map((o) => o.dato.id)).toEqual([1]);
    expect(buscar(ops, "#1002").map((o) => o.dato.id)).toEqual([2]);
    expect(buscar(ops, "zamora").map((o) => o.dato.id)).toEqual([2]);
  });

  test("ofrece crear uno nuevo solo si parece nombre y no existe", () => {
    expect(puedeCrearCliente("Mariana", clientes)).toBe(true);
    expect(puedeCrearCliente("  jose  perez ", clientes)).toBe(false);
    expect(puedeCrearCliente("Beto", clientes)).toBe(true); // el dado de baja no cuenta
    expect(puedeCrearCliente("33", clientes)).toBe(false);
    expect(puedeCrearCliente("a", clientes)).toBe(false);
  });

  test("encuentra el cliente de mostrador", () => {
    expect(clienteMostrador(clientes)?.id).toBe(4);
    expect(clienteMostrador([])).toBeNull();
    expect(esMostrador({ nombre: " venta de MOSTRADOR " })).toBe(true);
  });
});
