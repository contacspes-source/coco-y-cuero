import { describe, expect, test } from "vitest";
import type { MovimientoExistencia, NuevoMovimientoExistencia, Perfume } from "../compartido/tipos";
import { ErrorDeDatos } from "../compartido/errores";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import {
  ServicioInventario,
  conPerfume,
  correccionesDe,
  filtrarMovimientos,
  fmtCambio,
  piezasDespues,
  piezasEfectivas,
  sePuedeCorregir,
  tituloMovimiento,
  validarMovimiento,
} from "../panel/negocio/inventario-movimientos";
import { aMovimiento } from "../panel/datos/repositorio-inventario";
import { rutaAjuste, rutaDeInventario, seccionDe, tituloDeRuta } from "../panel/negocio/navegacion";

const mov = (id: number, cambio: number, motivo: MovimientoExistencia["motivo"], extra: Partial<MovimientoExistencia> = {}): MovimientoExistencia => ({
  id,
  presentacionId: 11,
  cambio,
  queda: 0,
  motivo,
  razon: null,
  nota: null,
  corrigeId: null,
  pedidoId: null,
  compraId: null,
  creadoEn: "2026-12-13T18:00:00Z",
  ...extra,
});
const nuevo = (x: Partial<NuevoMovimientoExistencia>): NuevoMovimientoExistencia => ({ presentacionId: 11, tipo: "alta", piezas: 2, razon: "llego", nota: null, ...x });

describe("textos del historial", () => {
  test("título según motivo y razón", () => {
    expect(tituloMovimiento(mov(1, 3, "alta", { razon: "llego" }))).toBe("Alta · Me llegó mercancía");
    expect(tituloMovimiento(mov(1, -1, "baja", { razon: "danado" }))).toBe("Baja · Se rompió o dañó");
    expect(tituloMovimiento(mov(1, -1, "venta"))).toBe("Venta");
    expect(tituloMovimiento(mov(1, 2, "ajuste"))).toBe("Ajuste de existencia");
    expect(tituloMovimiento(mov(1, 2, "ajuste", { razon: "conteo" }))).toBe("Ajuste · Conté y corregí");
    expect(tituloMovimiento(mov(1, -3, "ajuste", { razon: "sobre_pedido" }))).toBe("Pasó a sobre pedido");
    expect(tituloMovimiento(mov(1, 5, "compra"))).toBe("Recepción de mercancía");
  });
  test("cambio con signo", () => {
    expect(fmtCambio(3)).toBe("+3");
    expect(fmtCambio(-2)).toBe("−2");
    expect(fmtCambio(0)).toBe("0");
  });
});

describe("correcciones", () => {
  const alta = mov(1, 5, "alta");
  const todos = [alta, mov(2, -2, "correccion", { corrigeId: 1 }), mov(3, -1, "baja"), mov(4, 1, "correccion", { corrigeId: 3 })];
  test("cuenta lo que vale hoy, con sus correcciones", () => {
    expect(piezasEfectivas(alta, todos)).toBe(3);
    expect(piezasEfectivas(todos[2]!, todos)).toBe(0);
    expect(correccionesDe(alta, todos).map((c) => c.id)).toEqual([2]);
  });
  test("solo altas y bajas se corrigen aquí", () => {
    expect(sePuedeCorregir(mov(1, 1, "alta"))).toBe(true);
    expect(sePuedeCorregir(mov(1, -1, "baja"))).toBe(true);
    expect(sePuedeCorregir(mov(1, -1, "venta"))).toBe(false);
    expect(sePuedeCorregir(mov(1, 2, "correccion"))).toBe(false);
  });
});

describe("validación antes de guardar", () => {
  test("alta: cantidad y motivo", () => {
    expect(validarMovimiento(nuevo({}), 0)).toEqual([]);
    expect(validarMovimiento(nuevo({ piezas: 0 }), 0).map((p) => p.campo)).toEqual(["piezas"]);
    expect(validarMovimiento(nuevo({ piezas: 1.5 }), 0).map((p) => p.campo)).toEqual(["piezas"]);
    expect(validarMovimiento(nuevo({ razon: null }), null).map((p) => p.campo)).toEqual(["razon"]);
    expect(validarMovimiento(nuevo({ presentacionId: 0 }), null).map((p) => p.campo)).toEqual(["perfume"]);
  });
  test("baja: no más de lo que tienes, ni de algo sobre pedido", () => {
    expect(validarMovimiento(nuevo({ tipo: "baja", piezas: 2, razon: "danado" }), 2)).toEqual([]);
    expect(validarMovimiento(nuevo({ tipo: "baja", piezas: 3, razon: "danado" }), 2)[0]!.mensaje).toBe("Solo tienes 2 piezas.");
    expect(validarMovimiento(nuevo({ tipo: "baja", piezas: 1, razon: "danado" }), null)[0]!.mensaje).toMatch(/sobre pedido/);
  });
  test("ajuste: 0 o más, o null (sobre pedido); sin motivo obligatorio", () => {
    expect(validarMovimiento(nuevo({ tipo: "ajuste", piezas: 0, razon: null }), 4)).toEqual([]);
    expect(validarMovimiento(nuevo({ tipo: "ajuste", piezas: null, razon: null }), 4)).toEqual([]);
    expect(validarMovimiento(nuevo({ tipo: "ajuste", piezas: -1, razon: null }), 4).map((p) => p.campo)).toEqual(["piezas"]);
  });
  test("con cuántas quedas", () => {
    expect(piezasDespues(3, "alta", 2)).toBe(5);
    expect(piezasDespues(null, "alta", 2)).toBe(2);
    expect(piezasDespues(3, "baja", 1)).toBe(2);
    expect(piezasDespues(3, "ajuste", 7)).toBe(7);
    expect(piezasDespues(3, "ajuste", null)).toBe(null);
  });
});

describe("historial con nombre de perfume y filtros", () => {
  const perfumes = [
    { id: 1, marca: "Lattafa", nombre: "Khamrah", imagenUrl: null, publicado: true, presentaciones: [{ id: 11, ml: 100, precioVenta: 900, costo: 600 }] },
    { id: 2, marca: "Armaf", nombre: "Club de Nuit", imagenUrl: null, publicado: true, presentaciones: [{ id: 21, ml: 105, precioVenta: 800, costo: 500 }] },
  ] as unknown as Perfume[];
  const movs = conPerfume(
    [mov(1, 3, "alta", { razon: "llego" }), mov(2, -1, "venta", { presentacionId: 21 }), mov(3, -1, "baja", { razon: "regalo", nota: "a mi primo" }), mov(4, 1, "compra", { presentacionId: 99 })],
    perfumes,
  );
  test("le pone nombre; si el perfume ya no existe lo dice", () => {
    expect(movs[0]!.nombre).toBe("Khamrah");
    expect(movs[1]!.marca).toBe("Armaf");
    expect(movs[3]!.nombre).toBe("Perfume borrado");
  });
  test("entradas, salidas, a mano y búsqueda por perfume, motivo o nota", () => {
    expect(filtrarMovimientos(movs, "entradas").map((m) => m.id)).toEqual([1, 4]);
    expect(filtrarMovimientos(movs, "salidas").map((m) => m.id)).toEqual([2, 3]);
    expect(filtrarMovimientos(movs, "a-mano").map((m) => m.id)).toEqual([1, 3]);
    expect(filtrarMovimientos(movs, "todos", "club").map((m) => m.id)).toEqual([2]);
    expect(filtrarMovimientos(movs, "todos", "regale").map((m) => m.id)).toEqual([3]);
    expect(filtrarMovimientos(movs, "todos", "primo").map((m) => m.id)).toEqual([3]);
  });
});

describe("servicio", () => {
  function falso(fallaMigracion = false) {
    const llamadas: unknown[] = [];
    const repo = {
      listarMovimientos: async () => [],
      moverExistencia: async (m: NuevoMovimientoExistencia) => {
        llamadas.push(["mover", m]);
        if (fallaMigracion) throw new ErrorDeDatos("desconocido", "falta", "falta_migracion");
        return 7;
      },
      corregirMovimiento: async (id: number, piezas: number, nota: string | null) => {
        llamadas.push(["corregir", id, piezas, nota]);
        return 8;
      },
    };
    const catalogo = { ajustarExistencias: async (c: unknown) => { llamadas.push(["ajustar", c]); return 1; } };
    return { s: new ServicioInventario(repo, catalogo), llamadas };
  }

  test("valida antes de tocar la red", async () => {
    const { s, llamadas } = falso();
    await expect(s.mover(nuevo({ tipo: "baja", piezas: 5, razon: "danado" }), 2)).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas).toEqual([]);
  });

  test("guarda con motivo y nota limpia", async () => {
    const { s, llamadas } = falso();
    const r = await s.mover(nuevo({ nota: "  caja nueva  " }), 3);
    expect(r).toEqual({ queda: 5, conMotivo: true, id: 7 });
    expect((llamadas[0] as [string, NuevoMovimientoExistencia])[1].nota).toBe("caja nueva");
  });

  test("sin la migración 032 fija el número con la función de antes", async () => {
    const { s, llamadas } = falso(true);
    const r = await s.mover(nuevo({ tipo: "baja", piezas: 1, razon: "uso" }), 3);
    expect(r).toEqual({ queda: 2, conMotivo: false, id: null });
    expect(llamadas[1]).toEqual(["ajustar", [{ presentacionId: 11, piezas: 2 }]]);
  });

  test("corregir: 0 o más", async () => {
    const { s, llamadas } = falso();
    await expect(s.corregir(1, -1, null)).rejects.toBeInstanceOf(ErrorDeValidacion);
    await s.corregir(1, 0, " ");
    expect(llamadas).toEqual([["corregir", 1, 0, null]]);
  });
});

describe("datos y rutas", () => {
  test("traduce el renglón de la base (con y sin la 032)", () => {
    expect(aMovimiento({ id: 5, presentacion_id: 11, cambio: -1, queda: 2, motivo: "baja", razon: "danado", nota: "x", corrige_id: null, pedido_id: null, compra_id: null, creado_en: "t" })).toEqual(
      mov(5, -1, "baja", { queda: 2, razon: "danado", nota: "x", creadoEn: "t" }),
    );
    expect(aMovimiento({ id: 6, presentacion_id: 11, cambio: -1, queda: 0, motivo: "venta", pedido_id: 40, compra_id: null, creado_en: "t" }).razon).toBe(null);
  });

  test("rutas de las pestañas", () => {
    expect(rutaDeInventario("#/inventario")).toEqual({ pestana: "consulta", modo: "recepcion", presentacionId: null });
    expect(rutaDeInventario("#/inventario/ajustes")).toEqual({ pestana: "ajustes", modo: "recepcion", presentacionId: null });
    expect(rutaDeInventario("#/inventario/ajustes/recepcion/4")).toEqual({ pestana: "ajustes", modo: "recepcion", presentacionId: 4 });
    expect(rutaDeInventario("#/inventario/ajustes/existencia/12")).toEqual({ pestana: "ajustes", modo: "existencia", presentacionId: 12 });
    expect(rutaDeInventario("#/inventario/historial")).toEqual({ pestana: "historial", modo: "recepcion", presentacionId: null });
    expect(rutaDeInventario("#/inventario/precios")).toEqual({ pestana: "precios", modo: "recepcion", presentacionId: null });
    expect(rutaDeInventario("#/inventario/otra")).toBe(null);
    expect(rutaDeInventario("#/inventario/ajustes/otra")).toBe(null);
  });

  test("las rutas viejas llevan a Ajustes (Baja ya no existe: es Ajustar existencia)", () => {
    expect(rutaDeInventario("#/inventario/alta/3")).toEqual({ pestana: "ajustes", modo: "recepcion", presentacionId: 3 });
    expect(rutaDeInventario("#/inventario/baja/12")).toEqual({ pestana: "ajustes", modo: "existencia", presentacionId: 12 });
    expect(rutaDeInventario("#/inventario/cambio")).toEqual({ pestana: "ajustes", modo: "existencia", presentacionId: null });
    expect(rutaDeInventario("#/compras/mercancia")).toEqual({ pestana: "ajustes", modo: "recepcion", presentacionId: null });
    expect(rutaAjuste("existencia", 12)).toBe("#/inventario/ajustes/existencia/12");
    expect(rutaAjuste("recepcion")).toBe("#/inventario/ajustes/recepcion");
  });

  test("Precios se marca en el menú como Inventario", () => {
    expect(seccionDe("#/precios/masivo")).toBe("#/inventario");
    expect(seccionDe("#/inventario/ajustes/recepcion")).toBe("#/inventario");
    expect(tituloDeRuta("#/inventario/precios")).toBe("Precios");
    expect(tituloDeRuta("#/inventario/ajustes/existencia/3")).toBe("Ajustar existencia");
    expect(tituloDeRuta("#/inventario/ajustes/recepcion")).toBe("Recepción de productos");
  });
});
