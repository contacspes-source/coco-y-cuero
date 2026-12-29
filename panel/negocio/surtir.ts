/**
 * Qué surtir: sugiere qué perfumes comprar y cuántas piezas, con el
 * porqué de cada uno. Junta los pedidos abiertos, lo que se vende
 * (frascos y decants), lo que hay y los frascos abiertos. No guarda nada
 * en la base.
 *
 * Las reglas, en orden de importancia:
 *   1. pedido:   alguien ya lo pidió (Pedidos solicitados o apartados, y
 *                cotizaciones aceptadas o con anticipo) y no alcanza lo que hay.
 *                Los «comprados» no cuentan: ya los compraste.
 *   2. reponer:  se vendieron 2 o más frascos y no alcanzan para el tiempo
 *                que quieres cubrir, o el frasco de decants se va a acabar.
 *   3. conviene: se vendió 1, o se vende mucho en decant y no hay frasco
 *                completo. Si es caro sale sin marcar: es mejor sobre pedido.
 *   4. probar:   nunca lo has tenido, pero huele parecido a lo que más vendes.
 *
 * Piezas = lo pedido + lo que se vendería en el tiempo a cubrir (al ritmo
 * del periodo) + 1 si hace falta frasco para decants − lo que tienes.
 *
 * La lista de compra se arma sola (planear) hasta tu primer cambio: desde
 * ahí es tuya (ListaPropia), se guarda en el aparato y ya no se mueve.
 * Pruebas en pruebas/surtir.test.ts.
 */
import type { Cotizacion, EstadoCotizacion } from "../../compartido/preventa";
import type { FrascoDecant, Nota, PedidoAdmin, Perfume, Presentacion } from "../../compartido/tipos";
import { capacidadFrasco, fmtMl } from "./decants";
import type { BorradorRecepcion } from "./recepcion";
import { esTester } from "./tester";

export const DIAS_VENTAS = [30, 60, 90] as const;
export const COBERTURAS = [
  { dias: 15, texto: "2 semanas" },
  { dias: 30, texto: "1 mes" },
] as const;

/** Desde este costo, una sola venta no basta para tenerlo parado en casa. */
export const COSTO_CARO = 1500;
/** Decants vendidos para que valga la pena tener también el frasco completo. */
const DECANTS_PARA_FRASCO = 3;
/** Con menos días de ventas que estos, el ritmo saldría exagerado. */
const DIAS_MINIMOS = 14;
const MAX_NUEVOS = 8;
/** Lo nuevo no cuesta mucho más que el perfume al que se parece: es a lo que le entra tu clientela. */
const CUANTO_MAS_CARO = 1.5;
const DIA_MS = 86_400_000;

export type NivelSurtir = "pedido" | "reponer" | "conviene" | "probar";

export interface PedidoPorSurtir {
  /** ruta para abrirlo en el panel */
  ruta: string;
  texto: string;
  /** false = no ha dejado dinero */
  conAnticipo: boolean;
}

/** Lo que puede ir en la lista de compra: una sugerencia o cualquier perfume del catálogo. */
export interface Articulo {
  presentacionId: number;
  perfumeId: number;
  marca: string;
  nombre: string;
  tipo: string;
  ml: number;
  imagenUrl: string | null;
  /** null = sobre pedido */
  tienes: number | null;
  costo: number | null;
  precio: number;
  motivos: string[];
  pedidos: PedidoPorSurtir[];
}

export interface Sugerencia extends Articulo {
  nivel: NivelSurtir;
  /** cuántas conviene comprar */
  piezas: number;
  /** de esas, cuántas ya están pedidas */
  pedidas: number;
  /** se marca sola; las demás se ven, pero tú decides */
  marcada: boolean;
}

export interface OpcionesSurtir {
  ahora: Date;
  /** cuántos días de ventas se miran */
  dias: number;
  /** para cuántos días quieres que alcance lo que compres */
  cobertura: number;
}

export interface DatosSurtir {
  perfumes: Perfume[];
  pedidos: PedidoAdmin[];
  frascos: FrascoDecant[];
  cotizaciones?: Cotizacion[];
  notas?: Nota[];
}

interface Demanda {
  botellas: number;
  decants: number;
  mlDecants: number;
  pedidas: number;
  mlPedidos: number;
  pedidos: PedidoPorSurtir[];
}

const COTIZACION_POR_COMPRAR: EstadoCotizacion[] = ["aceptada", "anticipo"];
const ORDEN: Record<NivelSurtir, number> = { pedido: 0, reponer: 1, conviene: 2, probar: 3 };
const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const puntos = (d: Demanda) => d.botellas * 3 + d.decants;

/** Días con los que se calcula el ritmo: los del periodo, o los que llevas vendiendo si son menos. */
export function diasDeRitmo(pedidos: PedidoAdmin[], o: Pick<OpcionesSurtir, "ahora" | "dias">): number {
  let primera = Infinity;
  for (const p of pedidos) if (p.estado === "entregado" || p.estado === "comprado") primera = Math.min(primera, new Date(p.creadoEn).getTime());
  if (!Number.isFinite(primera)) return o.dias;
  const vendiendo = Math.ceil((o.ahora.getTime() - primera) / DIA_MS);
  return Math.min(o.dias, Math.max(DIAS_MINIMOS, vendiendo));
}

function juntarDemanda(datos: DatosSurtir, o: OpcionesSurtir): Map<number, Demanda> {
  const mapa = new Map<number, Demanda>();
  const de = (id: number) => {
    let d = mapa.get(id);
    if (!d) mapa.set(id, (d = { botellas: 0, decants: 0, mlDecants: 0, pedidas: 0, mlPedidos: 0, pedidos: [] }));
    return d;
  };
  const desde = o.ahora.getTime() - o.dias * DIA_MS;
  for (const p of datos.pedidos) {
    if (p.estado === "consultado" || p.estado === "apartado") {
      const d = de(p.presentacionId);
      if (p.decantMl) d.mlPedidos += p.decantMl;
      else d.pedidas += 1;
      const quien = p.clienteNombre ?? "Sin nombre";
      d.pedidos.push({ ruta: `#/pedidos/${p.id}`, texto: `#${p.id} ${quien}${p.decantMl ? ` · decant ${fmtMl(p.decantMl)}` : ""}`, conAnticipo: p.anticipo > 0 });
    } else if ((p.estado === "entregado" || p.estado === "comprado") && new Date(p.creadoEn).getTime() >= desde) {
      const d = de(p.presentacionId);
      if (p.decantMl) {
        d.decants += 1;
        d.mlDecants += p.decantMl;
      } else d.botellas += 1;
    }
  }
  for (const c of datos.cotizaciones ?? []) {
    if (!COTIZACION_POR_COMPRAR.includes(c.estado)) continue;
    for (const x of c.productos) {
      if (x.presentacionId === null) continue;
      const d = de(x.presentacionId);
      d.pedidas += x.cantidad;
      d.pedidos.push({ ruta: `#/preventa/${c.id}`, texto: `Cotización #${c.id}${x.cantidad > 1 ? ` · ${x.cantidad} piezas` : ""}`, conAnticipo: c.pagos.length > 0 });
    }
  }
  return mapa;
}

function sugerir(p: Perfume, pr: Presentacion, d: Demanda, frasco: FrascoDecant | null, ritmo: number, o: OpcionesSurtir): Sugerencia | null {
  const tienes = pr.existencia ?? null;
  const hay = Math.max(0, tienes ?? 0);
  const motivos: string[] = [];

  // 1. lo que ya te pidieron
  const pedidas = Math.max(0, d.pedidas - hay);
  let libres = Math.max(0, hay - d.pedidas);
  if (pedidas > 0 && d.pedidas > 1) motivos.push(`Ya te pidieron ${d.pedidas}${hay ? ` y tienes ${hay}` : ""}`);

  // 2. frascos completos al ritmo que se venden (sobre pedido: solo si se repite)
  const meta = tienes === null && d.botellas < 2 ? 0 : Math.ceil((d.botellas * o.cobertura) / ritmo);
  const reponer = Math.max(0, meta - libres);
  libres = Math.max(0, libres - meta);
  if (reponer > 0) {
    const quedan = tienes === null ? "no manejas piezas" : hay === 0 ? "no te queda ninguno" : d.pedidas >= hay ? hay === 1 ? "el que tienes ya está pedido" : "los que tienes ya están pedidos" : `te ${hay === 1 ? "queda" : "quedan"} ${hay}`;
    motivos.push(`Vendiste ${cuantos(d.botellas, "frasco", "frascos")} en ${o.dias} días y ${quedan}`);
  }

  // 3. frasco para decants: ¿alcanza lo que le queda?
  let paraDecants = 0;
  let decantUrgente = false;
  const mlNecesarios = d.mlPedidos + (d.mlDecants * o.cobertura) / ritmo;
  if (frasco && mlNecesarios > 0) {
    // sin medir: lo más que le puede quedar es la botella menos lo vendido
    const queda = frasco.sinMedir ? Math.max(0, capacidadFrasco(frasco, pr.ml) - frasco.mlVendido) : frasco.mlRestante;
    if (queda < mlNecesarios) {
      if (libres > 0) libres -= 1; // abre el que ya tienes
      else {
        paraDecants = 1;
        decantUrgente = true;
        motivos.push(
          frasco.sinMedir
            ? `Tu frasco para decants ya dio ${fmtMl(frasco.mlVendido)}: revisa cuánto le queda`
            : `Al frasco para decants le quedan ${fmtMl(frasco.mlRestante)} y vendes unos ${fmtMl(Math.round((d.mlDecants * 30) / ritmo))} al mes`,
        );
      }
    }
  } else if (!frasco && d.mlPedidos > 0) {
    if (libres > 0) libres -= 1;
    else {
      paraDecants = 1;
      decantUrgente = true;
      motivos.push("Te pidieron un decant y no tienes frasco abierto");
    }
  }

  // 4. gusta en decant y no hay frasco completo que ofrecer
  let gancho = 0;
  if (d.decants >= DECANTS_PARA_FRASCO && libres === 0 && hay === 0 && meta === 0 && pedidas + reponer + paraDecants === 0) {
    gancho = 1;
    motivos.push(`Vendiste ${cuantos(d.decants, "decant", "decants")} en ${o.dias} días y no tienes frasco completo para ofrecer`);
  }

  const piezas = pedidas + reponer + paraDecants + gancho;
  if (piezas === 0) return null;
  const nivel: NivelSurtir =
    pedidas > 0 || (decantUrgente && d.mlPedidos > 0) ? "pedido" : (reponer > 0 && d.botellas >= 2) || decantUrgente ? "reponer" : "conviene";
  const caro = nivel === "conviene" && pr.costo !== null && pr.costo >= COSTO_CARO;
  if (caro) motivos.push("Es caro: mejor cómpralo cuando te lo aparten");
  return { ...datosDe(p, pr), nivel, piezas, pedidas: Math.max(pedidas, nivel === "pedido" ? 1 : 0), tienes, motivos, pedidos: d.pedidos, marcada: !caro };
}

const datosDe = (p: Perfume, pr: Presentacion) => ({
  presentacionId: pr.id,
  perfumeId: p.id,
  marca: p.marca,
  nombre: p.nombre,
  tipo: p.tipo as string,
  ml: pr.ml,
  imagenUrl: p.imagenUrl,
  costo: pr.costo,
  precio: pr.precioVenta,
});

/**
 * Perfumes que nunca has tenido ni vendido y comparten notas con los que
 * más vendes. Una nota rara en el catálogo pesa más que una que todos
 * traen (vainilla, ámbar): por eso no salen siempre los mismos.
 */
function nuevos(datos: DatosSurtir, demanda: Map<number, Demanda>): Sugerencia[] {
  const conVentas = datos.perfumes
    .map((p) => ({ p, peso: p.presentaciones.reduce((s, pr) => s + (demanda.has(pr.id) ? puntos(demanda.get(pr.id)!) : 0), 0) }))
    .filter((x) => x.peso >= 3 && x.p.notas.length >= 3)
    .sort((a, b) => b.peso - a.peso)
    .slice(0, 12);
  if (!conVentas.length) return [];
  const veces = new Map<number, number>();
  for (const p of datos.perfumes) for (const n of new Set(p.notas)) veces.set(n, (veces.get(n) ?? 0) + 1);
  const rareza = (n: number) => Math.log(1 + datos.perfumes.length / (veces.get(n) ?? 1));
  const suma = (ns: Iterable<number>) => [...ns].reduce((s, n) => s + rareza(n), 0);
  const nombreNota = new Map((datos.notas ?? []).map((n) => [n.id, n.nombre.toLowerCase()]));
  const vendidos = new Set(datos.pedidos.filter((p) => p.estado !== "cancelado").map((p) => p.presentacionId));
  const abiertos = new Set(datos.frascos.map((f) => f.presentacionId));

  const candidatos: { s: Sugerencia; valor: number; base: number }[] = [];
  for (const p of datos.perfumes) {
    if (!p.publicado || esTester(p.nombre) || /\bestuche\b/i.test(p.nombre) || p.notas.length < 3) continue;
    if (p.presentaciones.some((pr) => (pr.existencia ?? null) !== null || demanda.has(pr.id) || vendidos.has(pr.id) || abiertos.has(pr.id))) continue;
    // el tamaño más barato: es una prueba
    const pr = p.presentaciones.filter((x) => x.costo !== null && x.costo < COSTO_CARO && x.precioVenta > x.costo).sort((a, b) => a.costo! - b.costo!)[0];
    if (!pr) continue;
    let mejor: { base: Perfume; valor: number; comunes: number[] } | null = null;
    for (const { p: base, peso } of conVentas) {
      if (base.generoId !== p.generoId || (base.tipo === "Body mist") !== (p.tipo === "Body mist")) continue;
      const comunes = [...new Set(p.notas)].filter((n) => base.notas.includes(n));
      const costoBase = Math.max(0, ...base.presentaciones.map((x) => x.costo ?? 0));
      if (comunes.length < 3 || (costoBase > 0 && pr.costo! > costoBase * CUANTO_MAS_CARO)) continue;
      const valor = (suma(comunes) / suma(new Set([...p.notas, ...base.notas]))) * Math.log(1 + peso);
      if (!mejor || valor > mejor.valor) mejor = { base, valor, comunes };
    }
    if (!mejor) continue;
    const notas = mejor.comunes.sort((a, b) => rareza(b) - rareza(a)).map((n) => nombreNota.get(n)).filter(Boolean).slice(0, 3);
    candidatos.push({
      valor: mejor.valor,
      base: mejor.base.id,
      s: {
        ...datosDe(p, pr),
        nivel: "probar",
        piezas: 1,
        pedidas: 0,
        tienes: null,
        motivos: [`Se parece a ${mejor.base.nombre}, que sí se te vende${notas.length ? ` (${notas.join(", ")})` : ""}`],
        pedidos: [],
        marcada: false,
      },
    });
  }
  // variado: no más de 2 parecidos al mismo perfume
  const porBase = new Map<number, number>();
  const r: Sugerencia[] = [];
  for (const c of candidatos.sort((a, b) => b.valor - a.valor || a.s.presentacionId - b.s.presentacionId)) {
    const van = porBase.get(c.base) ?? 0;
    if (van >= 2) continue;
    porBase.set(c.base, van + 1);
    r.push(c.s);
    if (r.length === MAX_NUEVOS) break;
  }
  return r;
}

/** Todas las sugerencias, de la más segura a la más arriesgada. */
export function sugerirSurtido(datos: DatosSurtir, o: OpcionesSurtir): Sugerencia[] {
  const demanda = juntarDemanda(datos, o);
  const ritmo = diasDeRitmo(datos.pedidos, o);
  const frascos = new Map(datos.frascos.map((f) => [f.presentacionId, f]));
  const r: Sugerencia[] = [];
  for (const p of datos.perfumes)
    for (const pr of p.presentaciones) {
      const d = demanda.get(pr.id);
      const s = d ? sugerir(p, pr, d, frascos.get(pr.id) ?? null, ritmo, o) : null;
      if (s) r.push(s);
    }
  const retorno = (s: Sugerencia) => (s.costo ? (s.precio - s.costo) / s.costo : 0);
  const conAnticipo = (s: Sugerencia) => Number(s.pedidos.some((x) => x.conAnticipo));
  r.sort(
    (a, b) =>
      ORDEN[a.nivel] - ORDEN[b.nivel] ||
      conAnticipo(b) - conAnticipo(a) ||
      Number(b.marcada) - Number(a.marcada) ||
      puntos(demanda.get(b.presentacionId)!) - puntos(demanda.get(a.presentacionId)!) ||
      retorno(b) - retorno(a) ||
      a.presentacionId - b.presentacionId,
  );
  return [...r, ...nuevos(datos, demanda)];
}

/**
 * Cuántas piezas de cada sugerencia entran en la lista (presentación → piezas).
 * Con presupuesto: primero todo lo pedido, luego una pieza de cada
 * sugerencia por vuelta, en orden, hasta donde alcance. Lo que no tiene
 * costo no se puede sumar, así que solo entra si no hay presupuesto o a mano.
 */
export function planear(sugerencias: Sugerencia[], presupuesto: number | null): Map<number, number> {
  const plan = new Map(sugerencias.map((s) => [s.presentacionId, 0]));
  const libres = sugerencias.filter((s) => s.marcada);
  if (presupuesto === null) {
    for (const s of libres) plan.set(s.presentacionId, s.piezas);
    return plan;
  }
  let queda = presupuesto;
  const vuelta = (tope: (s: Sugerencia) => number): boolean => {
    let entro = false;
    for (const s of libres) {
      const van = plan.get(s.presentacionId)!;
      if (s.costo === null || van >= tope(s) || s.costo > queda) continue;
      plan.set(s.presentacionId, van + 1);
      queda -= s.costo;
      entro = true;
    }
    return entro;
  };
  while (vuelta((s) => s.pedidas));
  while (vuelta((s) => s.piezas));
  return plan;
}

// ------------------------------------------------------------------
// Tu lista
// ------------------------------------------------------------------
export const MAX_PIEZAS = 99;

/** Lo que se guarda: solo cuál y cuántas. Costos y precios salen siempre del catálogo. */
export interface EnLista {
  presentacionId: number;
  piezas: number;
}
export interface ListaPropia {
  renglones: EnLista[];
  /** cuándo hiciste el primer cambio (ISO) */
  desde: string;
  /** ya se mandó a Recepción: probablemente toca empezar otra */
  recibida: boolean;
}
export interface RenglonCompra {
  articulo: Articulo;
  piezas: number;
}

export const planALista = (sugerencias: Sugerencia[], plan: ReadonlyMap<number, number>): EnLista[] =>
  sugerencias.map((s) => ({ presentacionId: s.presentacionId, piezas: plan.get(s.presentacionId) ?? 0 })).filter((r) => r.piezas > 0);

/** Deja un perfume con esas piezas: 0 lo quita, y uno nuevo entra hasta arriba para que lo veas. */
export function ponerEnLista(renglones: EnLista[], presentacionId: number, piezas: number): EnLista[] {
  const n = Math.min(MAX_PIEZAS, Math.max(0, Math.trunc(piezas)));
  if (n === 0) return renglones.filter((r) => r.presentacionId !== presentacionId);
  if (!renglones.some((r) => r.presentacionId === presentacionId)) return [{ presentacionId, piezas: n }, ...renglones];
  return renglones.map((r) => (r.presentacionId === presentacionId ? { presentacionId, piezas: n } : r));
}

/** Completa cada renglón con su sugerencia (el porqué) o con el catálogo. Lo que ya no existe no sale. */
export function renglonesDeCompra(lista: EnLista[], sugerencias: Sugerencia[], perfumes: Perfume[]): RenglonCompra[] {
  const articulos = new Map<number, Articulo>();
  for (const p of perfumes) for (const pr of p.presentaciones) articulos.set(pr.id, { ...datosDe(p, pr), tienes: pr.existencia ?? null, motivos: [], pedidos: [] });
  for (const s of sugerencias) articulos.set(s.presentacionId, s);
  return lista.flatMap((r) => {
    const articulo = articulos.get(r.presentacionId);
    return articulo ? [{ articulo, piezas: r.piezas }] : [];
  });
}

export interface ResumenSurtido {
  perfumes: number;
  piezas: number;
  inversion: number;
  venta: number;
  /** venta − inversión de las piezas con costo */
  ganancia: number;
  /** piezas sin costo: no entran en la inversión */
  sinCosto: number;
}

export function resumirSurtido(renglones: RenglonCompra[]): ResumenSurtido {
  const r: ResumenSurtido = { perfumes: 0, piezas: 0, inversion: 0, venta: 0, ganancia: 0, sinCosto: 0 };
  for (const { articulo: s, piezas: n } of renglones) {
    r.perfumes++;
    r.piezas += n;
    r.venta += n * s.precio;
    if (s.costo === null) r.sinCosto += n;
    else {
      r.inversion += n * s.costo;
      r.ganancia += n * (s.precio - s.costo);
    }
  }
  for (const k of ["inversion", "venta", "ganancia"] as const) r[k] = Math.round(r[k] * 100) / 100;
  return r;
}

/** "Nautica Voyage 200ml" de Nautica, 200 ml → sin repetir la marca ni el tamaño. */
function nombreCompleto(s: Pick<Articulo, "marca" | "nombre" | "ml">): string {
  const marca = s.nombre.toLowerCase().startsWith(s.marca.toLowerCase()) ? "" : `${s.marca} `;
  return `${marca}${s.nombre}${new RegExp(`\\b${s.ml}\\s?ml\\b`, "i").test(s.nombre) ? "" : ` ${s.ml} ml`}`;
}

/** Para el proveedor: sin costos, ganancias ni nombres de clientes. */
export function textoParaProveedor(renglones: RenglonCompra[]): string {
  if (!renglones.length) return "";
  const total = renglones.reduce((n, r) => n + r.piezas, 0);
  return ["Lista para surtir · Coco & Cuero", ...renglones.map((r) => `• ${r.piezas} × ${nombreCompleto(r.articulo)} ${r.articulo.tipo}`), `Total: ${cuantos(total, "pieza", "piezas")}`].join("\n");
}

/**
 * La lista convertida en borrador de Recepción de productos. Conserva lo
 * que ya estuvieras capturando; si un perfume ya estaba, queda igual.
 */
export function aBorrador(compra: RenglonCompra[], previo: BorradorRecepcion | null): BorradorRecepcion {
  const renglones = [...(previo?.renglones ?? [])];
  const ya = new Set(renglones.map((r) => r.presentacionId));
  for (const { articulo: s, piezas: n } of compra) {
    if (!ya.has(s.presentacionId))
      renglones.push({ presentacionId: s.presentacionId, piezas: String(n), costo: s.costo === null ? "" : String(s.costo), precio: String(s.precio) });
  }
  return { renglones, proveedor: previo?.proveedor ?? "", notas: previo?.notas ?? "" };
}

// ------------------------------------------------------------------
// Lo que se recuerda en el aparato
// ------------------------------------------------------------------
export interface PreferenciasSurtir {
  presupuesto: number | null;
  dias: number;
  cobertura: number;
}
export const CLAVE_SURTIR = "cyc-surtir";
export const PREFERENCIAS_SURTIR: PreferenciasSurtir = { presupuesto: null, dias: 30, cobertura: 15 };

export function leerPreferencias(almacen: Pick<Storage, "getItem"> | null): PreferenciasSurtir {
  try {
    const o = JSON.parse(almacen?.getItem(CLAVE_SURTIR) ?? "{}") as Record<string, unknown>;
    return {
      presupuesto: typeof o.presupuesto === "number" && o.presupuesto > 0 && Number.isFinite(o.presupuesto) ? o.presupuesto : null,
      dias: DIAS_VENTAS.find((d) => d === o.dias) ?? PREFERENCIAS_SURTIR.dias,
      cobertura: COBERTURAS.find((c) => c.dias === o.cobertura)?.dias ?? PREFERENCIAS_SURTIR.cobertura,
    };
  } catch {
    return { ...PREFERENCIAS_SURTIR };
  }
}

export const CLAVE_LISTA = "cyc-surtir-lista";

/** null = todavía no la modificas: se arma sola con las sugerencias. */
export function leerLista(almacen: Pick<Storage, "getItem"> | null): ListaPropia | null {
  try {
    const o = JSON.parse(almacen?.getItem(CLAVE_LISTA) ?? "null") as Partial<ListaPropia> | null;
    if (!o || !Array.isArray(o.renglones)) return null;
    const vistos = new Set<number>();
    const renglones = o.renglones.filter((r) => {
      const bien = Number.isInteger(r?.presentacionId) && Number.isInteger(r.piezas) && r.piezas > 0 && r.piezas <= MAX_PIEZAS && !vistos.has(r.presentacionId);
      if (bien) vistos.add(r.presentacionId);
      return bien;
    });
    const desde = typeof o.desde === "string" && !Number.isNaN(Date.parse(o.desde)) ? o.desde : new Date().toISOString();
    return { renglones, desde, recibida: o.recibida === true };
  } catch {
    return null;
  }
}
