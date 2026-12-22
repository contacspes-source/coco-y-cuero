/**
 * La cuenta del precio de un decant, en un solo lugar para el panel y el
 * sitio (regla de Jorge, 2026-12-22):
 *
 *   precio del frasco ÷ sus ml × ml del decant + pesos extra ($10),
 *   redondeado a la decena más cercana.
 *
 * La base repite la misma cuenta en precios_decant_publicos (migración
 * 039) para los perfumes que en la página solo se venden en decant.
 */

/** Pesos extra por decant si el tamaño no dice otra cosa. */
export const EXTRA_POR_OMISION = 10;

/** 0 = no se puede calcular (falta el precio o los ml). */
export function precioSugeridoDecant(precioFrasco: number, mlFrasco: number, ml: number, extra: number = EXTRA_POR_OMISION): number {
  if (!(precioFrasco > 0) || !(mlFrasco > 0) || !(ml > 0)) return 0;
  const precio = (precioFrasco / mlFrasco) * ml + Math.max(0, extra);
  return Math.round(precio / 10 + 1e-9) * 10;
}
