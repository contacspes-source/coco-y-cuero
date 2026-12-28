/**
 * El botón (o gesto) Atrás del teléfono con algo abierto encima de la
 * tienda. Mi cuenta, los filtros y el menú no tienen dirección propia:
 * sin una entrada en el historial, Atrás sacaba de la página.
 *
 * El perfume sí tiene la suya (/p/<nombre>) y la maneja main.ts.
 */
const MARCA = "encima";

/** Al abrir algo encima: deja una entrada para que Atrás la gaste. */
export function entradaParaAtras(): void {
  // si quedó una de algo que se cerró con su ×, se usa esa misma
  if ((history.state as Record<string, unknown> | null)?.[MARCA]) return;
  history.pushState({ [MARCA]: true }, "");
}
