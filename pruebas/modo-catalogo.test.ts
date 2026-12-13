import { describe, expect, test } from "vitest";
import {
  CLAVE_MODO,
  FILTROS_ENSENAR,
  catalogoParaEnsenar,
  guardarModo,
  leerModo,
  paraCliente,
  precioDesde,
} from "../panel/negocio/modo-catalogo";
import { perfume } from "./fabrica";

function almacen(inicial: Record<string, string> = {}) {
  const datos = { ...inicial };
  return {
    datos,
    getItem: (k: string) => datos[k] ?? null,
    setItem: (k: string, v: string) => void (datos[k] = v),
  };
}

describe("modo del catálogo", () => {
  test("arranca en 'para enseñar' si no hay nada guardado", () => {
    expect(leerModo(almacen())).toBe("ensenar");
    expect(leerModo(null)).toBe("ensenar");
  });
  test("cualquier valor raro cuenta como 'para enseñar'", () => {
    expect(leerModo(almacen({ [CLAVE_MODO]: "xyz" }))).toBe("ensenar");
  });
  test("recuerda 'costos' solo si lo eligió", () => {
    const a = almacen();
    guardarModo(a, "costos");
    expect(leerModo(a)).toBe("costos");
    guardarModo(a, "ensenar");
    expect(leerModo(a)).toBe("ensenar");
  });
  test("si el almacenamiento falla, se queda en lo seguro", () => {
    const roto = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("bloqueado");
      },
    };
    expect(leerModo(roto)).toBe("ensenar");
    expect(() => guardarModo(roto, "costos")).not.toThrow();
  });
});

describe("paraCliente", () => {
  const p = perfume({
    id: 7,
    presentaciones: [
      { id: 1, ml: 100, precioVenta: 1500, costo: 900, existencia: 3 },
      { id: 2, ml: 50, precioVenta: 900, costo: 500, existencia: 1 },
    ],
  });

  test("no lleva costo, ganancia ni existencia", () => {
    const c = paraCliente(p);
    const texto = JSON.stringify(c);
    expect(texto).not.toContain("costo");
    expect(texto).not.toContain("existencia");
    expect(c.precios).toEqual([
      { ml: 50, precio: 900 },
      { ml: 100, precio: 1500 },
    ]);
  });
  test("precio desde = el más barato", () => expect(precioDesde(paraCliente(p))).toBe(900));
});

describe("catalogoParaEnsenar", () => {
  const lista = [
    perfume({ id: 1, marca: "Lattafa", nombre: "Yara", categoriaId: 1, generoId: 2 }),
    perfume({ id: 2, marca: "Dior", nombre: "Sauvage", categoriaId: 3, publicado: false }),
    perfume({ id: 3, marca: "Armaf", nombre: "Club", categoriaId: 1, presentaciones: [] }),
    perfume({ id: 4, marca: "Lattafa", nombre: "Asad", categoriaId: 1, generoId: 1 }),
  ];
  const ids = (f = {}) => catalogoParaEnsenar(lista, { ...FILTROS_ENSENAR, ...f }).map((p) => p.id);

  test("solo lo que está en venta y con precio", () => expect(ids()).toEqual([1, 4]));
  test("buscador y filtros", () => {
    expect(ids({ texto: "yara" })).toEqual([1]);
    expect(ids({ generoId: 1 })).toEqual([4]);
    expect(ids({ categoriaId: 3 })).toEqual([]);
  });
});
