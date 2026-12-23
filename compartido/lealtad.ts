/**
 * Tarjeta de sellos: 8 sellos = 1 decant de regalo. La cuenta la lleva
 * la base (migración 040, privado.tarjeta); aquí solo se lee y se dice
 * con palabras. Lo usan el panel y la página.
 */

export type TipoDeSello = "compra" | "amigo" | "cuenta";
export type EstadoDeRegalo = "disponible" | "usado" | "vencido" | "sin_cuenta";

export interface Sello {
  tipo: TipoDeSello;
  fecha: string;
  /** solo en sellos de amigo: "Andrea L." */
  nombre: string | null;
}

export interface Regalo {
  numero: number;
  /** hasta cuánto cubre: el promedio de lo pagado en esa tarjeta, a decenas */
  valor: number;
  estado: EstadoDeRegalo;
  /** null = todavía no abre su cuenta */
  venceEn: string | null;
}

export interface TarjetaSellos {
  sellos: number;
  meta: number;
  lista: Sello[];
  /** cuánto valdría el regalo con lo que lleva; null = aún nada pagado */
  valor: number | null;
  caducanEn: string | null;
  conCuenta: boolean;
  regalos: Regalo[];
}

const numero = (v: unknown) => Number(v ?? 0);
const texto = (v: unknown) => (v === null || v === undefined ? null : String(v));

export function aTarjeta(x: unknown): TarjetaSellos | null {
  if (!x || typeof x !== "object") return null;
  const j = x as Record<string, unknown>;
  const lista = (Array.isArray(j.lista) ? j.lista : []) as Record<string, unknown>[];
  const regalos = (Array.isArray(j.regalos) ? j.regalos : []) as Record<string, unknown>[];
  return {
    sellos: numero(j.sellos),
    meta: numero(j.meta) || 8,
    lista: lista.map((s) => ({ tipo: s.tipo as TipoDeSello, fecha: String(s.fecha), nombre: texto(s.nombre) })),
    valor: j.valor === null || j.valor === undefined ? null : numero(j.valor),
    caducanEn: texto(j.caducan_en),
    conCuenta: j.con_cuenta === true,
    regalos: regalos.map((r) => ({ numero: numero(r.numero), valor: numero(r.valor), estado: r.estado as EstadoDeRegalo, venceEn: texto(r.vence_en) })),
  };
}

/** Los que se pueden usar hoy, primero el que vence antes. */
export const regalosDisponibles = (t: TarjetaSellos): Regalo[] =>
  t.regalos.filter((r) => r.estado === "disponible").sort((a, b) => (a.venceEn ?? "").localeCompare(b.venceEn ?? "") || a.numero - b.numero);

export const faltan = (t: TarjetaSellos): number => Math.max(0, t.meta - t.sellos);

// ------------------------------------------------------------------
// Invitaciones: https://cocoycuero.com/#invita=AB12CD34
// ------------------------------------------------------------------
const PREFIJO = "#invita=";
const PATRON = /^[0-9A-F]{8}$/;

export const enlaceDeInvitacion = (origen: string, codigo: string): string => `${origen.replace(/\/+$/, "")}/${PREFIJO}${codigo}`;

export function codigoDeInvitacion(hash: string): string | null {
  if (!hash.toLowerCase().startsWith(PREFIJO)) return null;
  const codigo = hash.slice(PREFIJO.length).split("&")[0]!.trim().toUpperCase();
  return PATRON.test(codigo) ? codigo : null;
}

/** La página se abre directo en "Mi cuenta" con este final de dirección. */
export const HASH_MI_CUENTA = "#mi-cuenta";
