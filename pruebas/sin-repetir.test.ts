import { describe, expect, it, vi } from "vitest";
import { ErrorDeDatos } from "../compartido/errores";
import { crearSinRepetir, MS_DE_REINTENTO } from "../compartido/sin-repetir";

const red = () => Promise.reject(new ErrorDeDatos("red", "Sin conexión"));

describe("repetir algo que quedó sin respuesta", () => {
  it("usa lo que sí quedó guardado", async () => {
    const f = crearSinRepetir();
    const buscar = vi.fn(async () => [7]);
    await expect(f({ huella: "a", guardar: red, buscar })).rejects.toThrow();
    const guardar = vi.fn(async () => 8);
    expect(await f({ huella: "a", guardar, buscar })).toBe(7);
    expect(guardar).not.toHaveBeenCalled();
  });
  it("si no quedó, lo guarda", async () => {
    const f = crearSinRepetir();
    await f({ huella: "a", guardar: red, buscar: async () => [] }).catch(() => {});
    expect(await f({ huella: "a", guardar: async () => 8, buscar: async () => [] })).toBe(8);
  });
  it("sin una falla de red no busca: dos iguales seguidos son dos", async () => {
    const f = crearSinRepetir();
    const buscar = vi.fn(async () => [1]);
    expect(await f({ huella: "a", guardar: async () => 1, buscar })).toBe(1);
    expect(await f({ huella: "a", guardar: async () => 2, buscar })).toBe(2);
    expect(buscar).not.toHaveBeenCalled();
  });
  it("no toma como perdido uno igual que ya se había confirmado", async () => {
    const f = crearSinRepetir();
    await f({ huella: "a", guardar: async () => 1, buscar: async () => [] });
    await f({ huella: "a", guardar: red, buscar: async () => [1] }).catch(() => {});
    expect(await f({ huella: "a", guardar: async () => 2, buscar: async () => [1] })).toBe(2);
  });
  it("otros datos, un error que no es de red o mucho tiempo empiezan de cero", async () => {
    let t = 0;
    const f = crearSinRepetir(() => t);
    const buscar = async () => [7];
    await f({ huella: "a", guardar: red, buscar }).catch(() => {});
    expect(await f({ huella: "b", guardar: async () => 8, buscar })).toBe(8);
    t = MS_DE_REINTENTO;
    expect(await f({ huella: "a", guardar: async () => 9, buscar })).toBe(9);
    await f({ huella: "c", guardar: () => Promise.reject(new ErrorDeDatos("permiso", "No")), buscar }).catch(() => {});
    expect(await f({ huella: "c", guardar: async () => 10, buscar })).toBe(10);
  });
});
