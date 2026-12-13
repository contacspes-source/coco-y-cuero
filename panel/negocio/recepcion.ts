/**
 * Recepción de productos (Ajustes de inventario): reglas sin pantalla.
 *
 * - El borrador: lo que vas capturando se guarda en el aparato en cada
 *   cambio y se recupera al volver (como en SPES). Registrar o vaciar la
 *   lista lo borra.
 * - Juntar: si el perfume ya está en la lista, se suma al mismo renglón.
 */

/** Un renglón tal como se guarda en el borrador (texto, como lo escribiste). */
export interface RenglonBorrador {
  presentacionId: number;
  piezas: string;
  costo: string;
  precio: string;
}

export interface BorradorRecepcion {
  renglones: RenglonBorrador[];
  proveedor: string;
  notas: string;
}

/** Lo mínimo de localStorage que se usa (para poder probarlo). */
export interface Almacen {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export const CLAVE_BORRADOR = "cyc-recepcion-borrador";
const MAX_RENGLONES = 200;

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * El borrador guardado, sin renglones de perfumes que ya no existen.
 * null si no hay nada que recuperar o si está dañado.
 */
export function leerBorrador(almacen: Almacen | null, existe: (presentacionId: number) => boolean): BorradorRecepcion | null {
  let crudo: unknown;
  try {
    const t = almacen?.getItem(CLAVE_BORRADOR);
    if (!t) return null;
    crudo = JSON.parse(t);
  } catch {
    return null;
  }
  if (!crudo || typeof crudo !== "object") return null;
  const o = crudo as Record<string, unknown>;
  const renglones = (Array.isArray(o.renglones) ? o.renglones : [])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      presentacionId: Number(r.presentacionId),
      piezas: texto(r.piezas, 8),
      costo: texto(r.costo, 12),
      precio: texto(r.precio, 12),
    }))
    .filter((r) => Number.isInteger(r.presentacionId) && r.presentacionId > 0 && existe(r.presentacionId))
    .slice(0, MAX_RENGLONES);
  if (renglones.length === 0) return null;
  return { renglones, proveedor: texto(o.proveedor, 80), notas: texto(o.notas, 500) };
}

/** Guarda el borrador; con la lista vacía lo borra. Sin almacenamiento no pasa nada. */
export function guardarBorrador(almacen: Almacen | null, b: BorradorRecepcion): void {
  try {
    if (b.renglones.length === 0) almacen?.removeItem(CLAVE_BORRADOR);
    else almacen?.setItem(CLAVE_BORRADOR, JSON.stringify(b));
  } catch {
    /* sin espacio o modo privado: la recepción sigue funcionando sin borrador */
  }
}

export function borrarBorrador(almacen: Almacen | null): void {
  try {
    almacen?.removeItem(CLAVE_BORRADOR);
  } catch {
    /* nada */
  }
}

/**
 * Piezas después de sumar `mas` a lo que dice el renglón
 * (si lo que había no es un número, cuenta como 0).
 */
export function sumarPiezas(actual: string, mas: number): number {
  const n = /^\d+$/.test(actual.trim()) ? Number(actual.trim()) : 0;
  return Math.min(10000, n + mas);
}
