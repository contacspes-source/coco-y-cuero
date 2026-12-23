/**
 * Motor de composición de "Luxury Floating Notes": decide dónde flota cada
 * ingrediente alrededor del frasco de la portada. Solo hace cuentas (no toca
 * la pantalla), así que sirve igual en computadora y teléfono: recibe las
 * medidas reales de la escena y devuelve lugares en pixeles.
 *
 * Reglas:
 * - El frasco manda: ningún ingrediente tapa el producto. Solo los del plano
 *   lejano pueden asomarse un poco por detrás.
 * - Nada se encima con la ficha, los botones ni otro ingrediente.
 * - Todo flota: nada queda por debajo de la base del frasco.
 * - Un ingrediente protagonista y los demás cada vez más chicos, repartidos
 *   en diagonal: asimétrico, pero con el peso equilibrado sobre el frasco.
 * - El mismo perfume en la misma pantalla sale siempre igual.
 */

export interface Rect {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

/** Qué tan cerca de quien mira está el ingrediente. */
export type Plano = "cerca" | "medio" | "lejos";

export interface PiezaPedida {
  clave: string;
  /** ancho entre alto de su foto */
  aspecto: number;
}

export interface Pieza extends Rect {
  clave: string;
  plano: Plano;
  /** grados */
  giro: number;
}

export interface EscenaMedida {
  ancho: number;
  alto: number;
  /** el rectángulo que ocupa el producto */
  frasco: Rect;
  /** la silueta del producto en tiras verticales; sin ella se usa el rectángulo */
  silueta?: Rect[];
  /** lo que no se puede tapar: ficha, botones */
  evitar: Rect[];
}

/** Repartos posibles: hacia dónde va cada pieza vista desde el frasco (0 = arriba, 90 = derecha). */
export const GUIONES = {
  diagonal: [-48, 118, 32, -98, 74],
  abrazo: [52, -104, -26, 112, -62],
  cascada: [-22, 66, -92, 122, 28],
  orbita: [80, -52, 14, -112, 128],
} as const;
export type Guion = keyof typeof GUIONES;

/** Composición decidida a mano para un perfume; lo que no se diga lo resuelve el motor. */
export interface ComposicionEspecial {
  /** ingredientes en orden de importancia (solo salen si corresponden a sus notas) */
  ingredientes?: readonly string[];
  guion?: Guion;
  espejo?: boolean;
}

/** Tamaño de cada pieza según su importancia; la primera es la protagonista. */
const TAMANOS = [1, 0.74, 0.62, 0.52, 0.45] as const;
const PLANOS: readonly Plano[] = ["cerca", "medio", "medio", "lejos", "lejos"];
/** La protagonista, como fracción de la escena (raíz de su área). */
const PROTAGONISTA = 0.245;
/** Parte de una pieza lejana que puede quedar detrás del frasco. */
const ASOMO = 0.2;
/** Cuánto puede salirse cada pieza de su guion (grados), para que dos perfumes no salgan calcados. */
const DESVIO = 28;
/** Hasta dónde bajan los ingredientes, medido sobre el alto del frasco (1 = su base). */
const SOBRE_EL_PISO = 0.93;
/** Parte del espacio libre que pueden llenar los ingredientes; con más se ve apretado. */
const LLENO = 0.3;
/** Desde aquí ya se lee como composición: el espacio nunca la baja de tres. */
const SUFICIENTES = 3;
/** Más chica que esto (px) una pieza ya no se entiende. */
const LADO_MINIMO = 30;

const area = (r: Rect) => r.ancho * r.alto;
function encimado(a: Rect, b: Rect, aire = 0): number {
  const w = Math.min(a.x + a.ancho, b.x + b.ancho + aire) - Math.max(a.x, b.x - aire);
  const h = Math.min(a.y + a.alto, b.y + b.alto + aire) - Math.max(a.y, b.y - aire);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Número de 0 a 1 que siempre sale igual para la misma semilla. */
function azar(semilla: number, n: number): number {
  let x = (Math.imul(semilla + 1, 0x9e3779b1) ^ Math.imul(n + 1, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

/** El lugar ideal: saliendo del centro del frasco en ese ángulo, justo afuera de su orilla. */
function ideal(frasco: Rect, grados: number, ancho: number, alto: number): { x: number; y: number } {
  const a = (grados * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const rx = frasco.ancho / 2 + ancho * 0.62;
  const ry = frasco.alto / 2 + alto * 0.62;
  const t = Math.min(rx / Math.max(Math.abs(dx), 1e-6), ry / Math.max(Math.abs(dy), 1e-6));
  return { x: frasco.x + frasco.ancho / 2 + dx * t, y: frasco.y + frasco.alto / 2 + dy * t };
}

/** Cuántos ingredientes caben con aire: junto a una caja grande van menos que junto a un frasco delgado. */
function cuantosCaben(cuantos: number, escena: EscenaMedida): number {
  const fondo = Math.min(escena.alto, escena.frasco.y + escena.frasco.alto * SOBRE_EL_PISO);
  const util: Rect = { x: 0, y: 0, ancho: escena.ancho, alto: fondo };
  const ocupado = [...(escena.silueta?.length ? escena.silueta : [escena.frasco]), ...escena.evitar].reduce((s, r) => s + encimado(util, r), 0);
  const cupo = Math.max(0, area(util) - ocupado) * LLENO;
  let suma = 0;
  let caben = 0;
  for (; caben < cuantos; caben++) {
    suma += escena.ancho * escena.alto * (PROTAGONISTA * TAMANOS[caben]!) ** 2;
    if (suma > cupo && caben >= SUFICIENTES) break;
  }
  return caben;
}

interface Intento {
  piezas: Pieza[];
  costo: number;
}

function repartir(pedidas: readonly PiezaPedida[], escena: EscenaMedida, angulos: readonly number[], semilla: number): Intento {
  const unidad = Math.sqrt(escena.ancho * escena.alto);
  const aire = Math.max(6, unidad * 0.022);
  const paso = Math.max(5, unidad / 44);
  const tiras = escena.silueta?.length ? escena.silueta : [escena.frasco];
  const ejeX = escena.frasco.x + escena.frasco.ancho / 2;
  // flotan: abajo de la base del frasco parecerían tiradas en el piso
  const fondo = Math.min(escena.alto, escena.frasco.y + escena.frasco.alto * SOBRE_EL_PISO);
  const piezas: Pieza[] = [];
  let costo = 0;
  let torque = 0;

  pedidas.forEach((pedida, i) => {
    const plano = PLANOS[i] ?? "lejos";
    const aspecto = Math.min(2.4, Math.max(0.42, pedida.aspecto));
    let puesta: Pieza | null = null;
    for (let achica = 1; achica > 0.5 && !puesta; achica *= 0.86) {
      const lado = unidad * PROTAGONISTA * (TAMANOS[i] ?? 0.42) * achica;
      const ancho = lado * Math.sqrt(aspecto);
      const alto = lado / Math.sqrt(aspecto);
      if (lado < LADO_MINIMO) break;
      const meta = ideal(escena.frasco, angulos[i % angulos.length]! + (azar(semilla, 60 + i) - 0.5) * DESVIO, ancho, alto);
      let mejor = Infinity;
      for (let y = 0; y + alto <= fondo; y += paso) {
        for (let x = 0; x + ancho <= escena.ancho; x += paso) {
          const caja: Rect = { x, y, ancho, alto };
          const cx = x + ancho / 2;
          const lejania = Math.hypot(cx - meta.x, y + alto / 2 - meta.y) / unidad;
          const peso = TAMANOS[i]! ** 2 * achica * achica;
          const c = lejania + 0.35 * Math.abs(torque + (peso * (cx - ejeX)) / escena.ancho);
          if (c >= mejor) continue;
          if (escena.evitar.some((r) => encimado(caja, r, aire) > 0)) continue;
          if (piezas.some((r) => encimado(caja, r, aire) > 0)) continue;
          if (plano === "lejos") {
            const tapado = tiras.reduce((s, r) => s + encimado(caja, r), 0);
            if (tapado > area(caja) * ASOMO) continue;
          } else if (tiras.some((r) => encimado(caja, r, aire) > 0)) continue;
          mejor = c;
          puesta = { clave: pedida.clave, plano, giro: 0, ...caja };
        }
      }
      if (puesta) costo += mejor * TAMANOS[i]! + (1 - achica) * 1.5;
    }
    if (!puesta) {
      // sin lugar digno se queda fuera: mejor menos piezas que un amontonamiento
      costo += 2 - i * 0.2;
      return;
    }
    const lista = puesta as Pieza;
    lista.giro = Math.round((azar(semilla, 40 + i) - 0.5) * 24);
    torque += (TAMANOS[i]! ** 2 * (lista.x + lista.ancho / 2 - ejeX)) / escena.ancho;
    piezas.push(lista);
  });

  // dos piezas importantes a la misma altura se leen como simetría
  const [a, b] = piezas;
  if (a && b) costo += Math.max(0, 0.18 - Math.abs(a.y + a.alto / 2 - b.y - b.alto / 2) / escena.alto) * 1.6;
  return { piezas, costo: costo + Math.abs(torque) * 0.8 };
}

/**
 * Acomoda los ingredientes (en orden de importancia) alrededor del frasco.
 * Prueba todos los repartos y sus espejos y se queda con el más limpio; la
 * semilla (el id del perfume) inclina la balanza para que no todos se
 * parezcan.
 */
export function componer(pedidas: readonly PiezaPedida[], escena: EscenaMedida, semilla: number, especial: ComposicionEspecial = {}): Pieza[] {
  if (!pedidas.length || escena.ancho <= 0 || escena.alto <= 0) return [];
  const usar = pedidas.slice(0, cuantosCaben(Math.min(pedidas.length, TAMANOS.length), escena));
  const guiones = especial.guion ? [especial.guion] : (Object.keys(GUIONES) as Guion[]);
  const espejos = especial.espejo === undefined ? [false, true] : [especial.espejo];
  let mejor: Intento | null = null;
  guiones.forEach((g, i) => {
    for (const espejo of espejos) {
      const intento = repartir(usar, escena, GUIONES[g].map((a) => (espejo ? -a : a)), semilla);
      intento.costo += azar(semilla, i * 2 + Number(espejo)) * 0.7;
      if (!mejor || intento.costo < mejor.costo) mejor = intento;
    }
  });
  return (mejor as Intento | null)?.piezas ?? [];
}
