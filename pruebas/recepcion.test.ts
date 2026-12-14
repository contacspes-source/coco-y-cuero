import { describe, expect, test } from "vitest";
import { CLAVE_BORRADOR, borrarBorrador, guardarBorrador, leerBorrador, sumarPiezas, type Almacen } from "../panel/negocio/recepcion";

function almacen(): Almacen & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return { datos, getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => void datos.set(k, v), removeItem: (k) => void datos.delete(k) };
}
const existe = (id: number) => id !== 99;

describe("recepción de productos", () => {
  test("el borrador se guarda y se recupera tal cual", () => {
    const a = almacen();
    const b = { renglones: [{ presentacionId: 4, piezas: "3", costo: "450", precio: "799" }], proveedor: "Sublime", notas: "folio 12" };
    guardarBorrador(a, b);
    expect(leerBorrador(a, existe)).toEqual(b);
  });

  test("con la lista vacía el borrador se borra", () => {
    const a = almacen();
    guardarBorrador(a, { renglones: [{ presentacionId: 4, piezas: "1", costo: "", precio: "" }], proveedor: "", notas: "" });
    guardarBorrador(a, { renglones: [], proveedor: "x", notas: "" });
    expect(a.datos.has(CLAVE_BORRADOR)).toBe(false);
    guardarBorrador(a, { renglones: [{ presentacionId: 4, piezas: "1", costo: "", precio: "" }], proveedor: "", notas: "" });
    borrarBorrador(a);
    expect(leerBorrador(a, existe)).toBe(null);
  });

  test("quita perfumes que ya no existen y aguanta basura", () => {
    const a = almacen();
    a.setItem(CLAVE_BORRADOR, JSON.stringify({ renglones: [{ presentacionId: 99, piezas: "1" }, { presentacionId: 5, piezas: 2 }, null, { presentacionId: "x" }] }));
    expect(leerBorrador(a, existe)).toEqual({ renglones: [{ presentacionId: 5, piezas: "", costo: "", precio: "" }], proveedor: "", notas: "" });
    a.setItem(CLAVE_BORRADOR, "{roto");
    expect(leerBorrador(a, existe)).toBe(null);
    a.setItem(CLAVE_BORRADOR, JSON.stringify({ renglones: [{ presentacionId: 99 }] }));
    expect(leerBorrador(a, existe)).toBe(null);
    expect(leerBorrador(null, existe)).toBe(null);
  });

  test("sin almacenamiento no truena", () => {
    const lleno: Almacen = { getItem: () => null, setItem: () => { throw new Error("lleno"); }, removeItem: () => {} };
    expect(() => guardarBorrador(lleno, { renglones: [{ presentacionId: 1, piezas: "1", costo: "", precio: "" }], proveedor: "", notas: "" })).not.toThrow();
  });

  test("volver a buscar un perfume SUMA piezas (acumulativo)", () => {
    expect(sumarPiezas("3", 1)).toBe(4);
    expect(sumarPiezas("", 1)).toBe(1);
    expect(sumarPiezas("abc", 2)).toBe(2);
    expect(sumarPiezas("10000", 1)).toBe(10000);
  });
});
