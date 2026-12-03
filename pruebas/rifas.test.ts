import { describe, expect, test } from "vitest";
import type { BoletoRifa, DatosRifas, Rifa, RifaEditable } from "../compartido/tipos";
import type { RepositorioRifas } from "../panel/datos/contratos";
import { aBoleto, aRifa } from "../panel/datos/repositorio-rifas";
import { ErrorDeValidacion } from "../panel/negocio/errores";
import {
  ServicioRifas,
  aEditable,
  compradores,
  enlaceCompartir,
  fmtNumero,
  mensajeComprador,
  mensajeGanador,
  numerosLibres,
  resumenRifa,
  rifaNueva,
  textoDisponibles,
  validarApartado,
  validarRifa,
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
  ...parcial,
});

class RepoFalso implements RepositorioRifas {
  llamadas: { metodo: string; args: unknown[] }[] = [];
  async cargar(): Promise<DatosRifas> {
    return { rifas: [], boletos: [] };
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
  async sortear(id: number, numero: number | null) {
    this.llamadas.push({ metodo: "sortear", args: [id, numero] });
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
    expect(await s.sortear(rifa(), [boleto(1, { pagado: true })], 1)).toBe(1);
    expect(repo.llamadas).toEqual([{ metodo: "sortear", args: [1, 1] }]);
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
