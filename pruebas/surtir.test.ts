import { describe, expect, test } from "vitest";
import type { Cotizacion } from "../compartido/preventa";
import type { FrascoDecant, PedidoAdmin, Perfume } from "../compartido/tipos";
import { MENU, seccionDe, tituloDeRuta } from "../panel/negocio/navegacion";
import { aBorrador, diasDeRitmo, leerLista, leerPreferencias, planALista, planear, ponerEnLista, renglonesDeCompra, resumirSurtido, sugerirSurtido, textoParaProveedor, type DatosSurtir } from "../panel/negocio/surtir";

const ahora = new Date("2026-12-29T18:00:00Z");
const hace = (d: number) => new Date(ahora.getTime() - d * 86_400_000).toISOString();
const perfume = (id: number, existencia: number | null, costo: number | null = 500, extra: Partial<Perfume> = {}): Perfume =>
  ({ id, marca: "Lattafa", nombre: `P${id}`, tipo: "EDP", generoId: 1, categoriaId: 1, imagenUrl: null, publicado: true, notas: [], descripcion: null, actualizadoEn: "", presentaciones: [{ id: id * 10, ml: 100, precioVenta: 900, costo, existencia }], ...extra }) as Perfume;
let folio = 0;
const pedido = (perfumeId: number, dias: number, extra: Partial<PedidoAdmin> = {}) =>
  ({ id: ++folio, presentacionId: perfumeId * 10, creadoEn: hace(dias), estado: "entregado", decantMl: null, anticipo: 0, clienteNombre: "Ana", ...extra }) as PedidoAdmin;
const veces = (n: number, f: () => PedidoAdmin) => Array.from({ length: n }, f);
const frasco = (perfumeId: number, mlRestante: number, extra: Partial<FrascoDecant> = {}): FrascoDecant =>
  ({ id: perfumeId, presentacionId: perfumeId * 10, mlInicial: 100, mlRestante, costo: 500, abiertoEn: "", sinMedir: false, mlVendido: 0, ...extra });
/** una venta vieja de otro perfume: así el ritmo es de 30 días completos */
const vieja = () => pedido(99, 80);
const correr = (d: Partial<DatosSurtir>, cobertura = 30) =>
  sugerirSurtido({ perfumes: [], frascos: [], ...d, pedidos: [vieja(), ...(d.pedidos ?? [])] }, { ahora, dias: 30, cobertura });

describe("lo que ya está en Pedidos", () => {
  test("solicitado y apartado sin piezas: va primero, marcado y con su pedido", () => {
    const [s] = correr({ perfumes: [perfume(1, null)], pedidos: [pedido(1, 2, { id: 501, estado: "consultado" }), pedido(1, 1, { id: 502, estado: "apartado", anticipo: 300 })] });
    expect(s).toMatchObject({ nivel: "pedido", piezas: 2, pedidas: 2, marcada: true });
    expect(s!.pedidos).toEqual([
      { ruta: "#/pedidos/501", texto: "#501 Ana", conAnticipo: false },
      { ruta: "#/pedidos/502", texto: "#502 Ana", conAnticipo: true },
    ]);
  });
  test("si ya tienes la pieza, o ya lo compraste, no se sugiere", () => {
    expect(correr({ perfumes: [perfume(1, 1)], pedidos: [pedido(1, 1, { estado: "consultado" })] })).toEqual([]);
    expect(correr({ perfumes: [perfume(1, null)], pedidos: [pedido(1, 1, { estado: "comprado" })] })).toEqual([]);
    expect(correr({ perfumes: [perfume(1, 0)], pedidos: [pedido(1, 1, { estado: "cancelado" })] })).toEqual([]);
  });
  test("la pieza apartada no cuenta para reponer", () => {
    const [s] = correr({ perfumes: [perfume(1, 2)], pedidos: [...veces(2, () => pedido(1, 5)), pedido(1, 1, { estado: "apartado" })] });
    expect(s).toMatchObject({ nivel: "reponer", piezas: 1, pedidas: 0 });
    const [u] = correr({ perfumes: [perfume(1, 1)], pedidos: [pedido(1, 5), pedido(1, 1, { estado: "consultado" })] });
    expect(u!.motivos).toEqual(["Vendiste 1 frasco en 30 días y el que tienes ya está pedido"]);
  });
  test("decant pedido sin frasco abierto ni pieza: hace falta un frasco", () => {
    const p = { pedidos: [pedido(1, 1, { estado: "apartado", decantMl: 10 })] };
    expect(correr({ perfumes: [perfume(1, null)], ...p })[0]).toMatchObject({ nivel: "pedido", piezas: 1 });
    expect(correr({ perfumes: [perfume(1, 1)], ...p })).toEqual([]);
    expect(correr({ perfumes: [perfume(1, null)], frascos: [frasco(1, 50)], ...p })).toEqual([]);
  });
  test("cotizaciones: aceptada y con anticipo sí; cotizada y pedida no", () => {
    const cot = (estado: Cotizacion["estado"]) => ({ id: 7, estado, pagos: [], productos: [{ presentacionId: 10, cantidad: 3 }] }) as unknown as Cotizacion;
    for (const e of ["aceptada", "anticipo"] as const) expect(correr({ perfumes: [perfume(1, 1)], cotizaciones: [cot(e)] })[0]).toMatchObject({ piezas: 2, nivel: "pedido" });
    for (const e of ["cotizada", "pedida", "recibida", "entregada", "cancelada"] as const) expect(correr({ perfumes: [perfume(1, 1)], cotizaciones: [cot(e)] })).toEqual([]);
  });
});

describe("reponer lo que se vende", () => {
  test("las piezas siguen el ritmo y el tiempo a cubrir", () => {
    const d = { perfumes: [perfume(1, 1)], pedidos: veces(4, () => pedido(1, 5)) };
    expect(correr(d, 30)[0]).toMatchObject({ nivel: "reponer", piezas: 3 });
    expect(correr(d, 15)[0]).toMatchObject({ piezas: 1 });
  });
  test("ventas fuera del periodo no cuentan", () => expect(correr({ perfumes: [perfume(1, 0)], pedidos: veces(3, () => pedido(1, 40)) })).toEqual([]));
  test("sobre pedido: una venta no; dos sí", () => {
    expect(correr({ perfumes: [perfume(1, null)], pedidos: [pedido(1, 3)] })).toEqual([]);
    expect(correr({ perfumes: [perfume(1, null)], pedidos: veces(2, () => pedido(1, 3)) })[0]).toMatchObject({ piezas: 2 });
  });
  test("caro con una sola venta: se ve, pero sin marcar", () => {
    expect(correr({ perfumes: [perfume(1, 0, 2790)], pedidos: [pedido(1, 3)] })[0]).toMatchObject({ nivel: "conviene", marcada: false });
    expect(correr({ perfumes: [perfume(1, 0, 500)], pedidos: [pedido(1, 3)] })[0]).toMatchObject({ nivel: "conviene", marcada: true });
  });
  test("si llevas pocos días vendiendo, el ritmo usa esos días (mínimo 14)", () => {
    expect(diasDeRitmo([pedido(1, 20)], { ahora, dias: 90 })).toBe(20);
    expect(diasDeRitmo([pedido(1, 2)], { ahora, dias: 90 })).toBe(14);
    expect(diasDeRitmo([], { ahora, dias: 60 })).toBe(60);
  });
});

describe("decants", () => {
  const decants = (n: number, ml = 10) => veces(n, () => pedido(1, 5, { decantMl: ml }));
  test("el frasco no alcanza: 1 más, salvo que tengas una pieza para abrir", () => {
    const d = { pedidos: decants(8), frascos: [frasco(1, 30)] };
    expect(correr({ perfumes: [perfume(1, 0)], ...d })[0]).toMatchObject({ nivel: "reponer", piezas: 1 });
    expect(correr({ perfumes: [perfume(1, 1)], ...d })).toEqual([]);
  });
  test("sin medir: se estima con lo vendido y pide revisarlo", () => {
    const [s] = correr({ perfumes: [perfume(1, 0)], pedidos: decants(8), frascos: [frasco(1, 100, { sinMedir: true, mlVendido: 80 })] });
    expect(s!.motivos[0]).toContain("revisa cuánto le queda");
  });
  test("gusta en decant y no hay frasco completo", () => {
    expect(correr({ perfumes: [perfume(1, 0)], pedidos: decants(3, 5), frascos: [frasco(1, 90)] })[0]).toMatchObject({ nivel: "conviene", piezas: 1 });
    expect(correr({ perfumes: [perfume(1, 0)], pedidos: decants(2, 5), frascos: [frasco(1, 90)] })).toEqual([]);
  });
});

describe("para probar", () => {
  const notas = [1, 2, 3, 4].map((id) => ({ id, nombre: `Nota${id}`, familia: null }));
  const base = perfume(1, 9, 500, { notas: [1, 2, 3, 4] });
  const con = (p: Perfume) => correr({ perfumes: [base, p], pedidos: veces(2, () => pedido(1, 3)), notas });
  test("parecido, nunca vendido: sale sin marcar y dice a cuál se parece", () => {
    const [s] = con(perfume(2, null, 400, { notas: [1, 2, 3] }));
    expect(s).toMatchObject({ nivel: "probar", piezas: 1, marcada: false });
    expect(s!.motivos[0]).toMatch(/^Se parece a P1, .*\(nota/);
  });
  test("no salen: pocas notas en común, otro género, oculto, tester, caro o ya lo tuviste", () => {
    const n = { notas: [1, 2, 3] };
    for (const p of [
      perfume(2, null, 400, { notas: [1, 2, 8] }),
      perfume(2, null, 400, { ...n, generoId: 2 }),
      perfume(2, null, 400, { ...n, publicado: false }),
      perfume(2, null, 400, { ...n, nombre: "P2 Tester" }),
      perfume(2, null, 1600, n),
      perfume(2, null, 800, n), // más de 1.5 veces lo que cuesta P1
      perfume(2, null, 400, { ...n, nombre: "P2 Estuche 3 piezas" }),
      perfume(2, null, null, n),
      perfume(2, 0, 400, n),
    ]) expect(con(p)).toEqual([]);
  });
});

describe("presupuesto y lista", () => {
  // P1 pedido 1; P2 vendió 3; P3 vendió 2 y no tiene costo
  const perfumes = [perfume(1, null, 1000), perfume(2, 0, 400), perfume(3, 0, null), perfume(4, 5, 300)];
  const s = correr({
    perfumes,
    pedidos: [pedido(1, 1, { estado: "consultado" }), ...veces(3, () => pedido(2, 3)), ...veces(2, () => pedido(3, 3))],
  });
  const compra = (presupuesto: number | null) => renglonesDeCompra(planALista(s, planear(s, presupuesto)), s, perfumes);
  test("sin presupuesto entra todo lo marcado", () => expect([...planear(s, null)]).toEqual([[10, 1], [20, 3], [30, 2]]));
  test("con presupuesto: lo pedido primero y nunca se pasa", () => {
    expect([...planear(s, 1900)]).toEqual([[10, 1], [20, 2], [30, 0]]);
    expect([...planear(s, 900)]).toEqual([[10, 0], [20, 2], [30, 0]]);
    for (let p = 100; p < 3000; p += 130) expect(resumirSurtido(compra(p)).inversion).toBeLessThanOrEqual(p);
  });
  test("resumen", () => expect(resumirSurtido(compra(null))).toEqual({ perfumes: 3, piezas: 6, inversion: 2200, venta: 5400, ganancia: 1400, sinCosto: 2 }));
  test("la lista del proveedor no lleva costos ni clientes", () => {
    const t = textoParaProveedor(compra(null));
    expect(t).toContain("• 3 × Lattafa P2 100 ml EDP");
    expect(t).toContain("Total: 6 piezas");
    expect(t).not.toMatch(/\$|Ana|400/);
    expect(textoParaProveedor([])).toBe("");
    const rep = { ...s[0]!, marca: "Nautica", nombre: "Nautica Voyage 100ML" };
    expect(textoParaProveedor([{ articulo: rep, piezas: 1 }])).toContain("• 1 × Nautica Voyage 100ML EDP");
  });
  test("a Recepción: conserva lo que ya estaba capturado", () => {
    const b = aBorrador(compra(null), { renglones: [{ presentacionId: 20, piezas: "9", costo: "1", precio: "2" }], proveedor: "Sublime", notas: "" });
    expect(b.renglones.map((r) => [r.presentacionId, r.piezas, r.costo])).toEqual([[20, "9", "1"], [10, "1", "1000"], [30, "2", ""]]);
    expect(b.proveedor).toBe("Sublime");
  });
  test("tu lista: agregar cualquiera, cambiar piezas y quitar", () => {
    let l = planALista(s, planear(s, 900)); // solo P2 × 2
    l = ponerEnLista(l, 40, 1); // P4 no estaba sugerido
    l = ponerEnLista(l, 20, 5);
    expect(l).toEqual([{ presentacionId: 40, piezas: 1 }, { presentacionId: 20, piezas: 5 }]);
    const r = renglonesDeCompra(l, s, perfumes);
    expect(r[0]!.articulo).toMatchObject({ nombre: "P4", tienes: 5, costo: 300, motivos: [] });
    expect(r[1]!.articulo.motivos[0]).toContain("Vendiste 3 frascos");
    expect(resumirSurtido(r)).toMatchObject({ piezas: 6, inversion: 2300 });
    expect(ponerEnLista(l, 20, 0)).toEqual([{ presentacionId: 40, piezas: 1 }]);
    expect(ponerEnLista(l, 20, 500)[1]!.piezas).toBe(99);
  });
  test("un perfume que ya se borró del catálogo no rompe tu lista", () => expect(renglonesDeCompra([{ presentacionId: 777, piezas: 1 }], s, perfumes)).toEqual([]));
});

test("preferencias dañadas vuelven a lo normal", () => {
  const de = (t: string | null) => leerPreferencias({ getItem: () => t });
  expect(de("{mal")).toEqual({ presupuesto: null, dias: 30, cobertura: 15 });
  expect(de("null")).toEqual({ presupuesto: null, dias: 30, cobertura: 15 });
  expect(de('{"presupuesto":-5,"dias":7,"cobertura":30}')).toEqual({ presupuesto: null, dias: 30, cobertura: 30 });
});

test("tiene su propio lugar en el menú", () => {
  expect(MENU.flatMap((g) => g.enlaces).some((e) => e.ruta === "#/surtir")).toBe(true);
  expect(seccionDe("#/surtir")).toBe("#/surtir");
  expect(tituloDeRuta("#/surtir")).toBe("Qué surtir");
});

test("tu lista guardada: vacía es tuya, dañada vuelve a lo sugerido", () => {
  const de = (t: string | null) => leerLista({ getItem: () => t });
  const desde = "2026-12-29T18:00:00.000Z";
  expect(de(null)).toBeNull();
  expect(de("{mal")).toBeNull();
  expect(de('{"renglones":5}')).toBeNull();
  expect(de(JSON.stringify({ renglones: [], desde }))).toEqual({ renglones: [], desde, recibida: false });
  const renglones = [{ presentacionId: 10, piezas: 2 }, { presentacionId: 10, piezas: 3 }, { presentacionId: 20, piezas: -1 }, null];
  expect(de(JSON.stringify({ renglones, desde, recibida: true }))).toEqual({ renglones: [{ presentacionId: 10, piezas: 2 }], desde, recibida: true });
});
