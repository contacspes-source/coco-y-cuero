/**
 * Historial de pantallas del panel, sin tocar el navegador (por eso se
 * puede probar). La presentación lo conecta con history del navegador.
 *
 * Cada entrada del historial del navegador lleva un número (0, 1, 2…).
 * Aquí se guarda qué ruta y qué posición de scroll tenía cada número,
 * para que "← Regresar" diga a dónde vas y te deje donde ibas.
 */

export interface Historial {
  /** ruta de cada entrada, por número */
  rutas: string[];
  /** scroll de cada entrada al salir de ella */
  scroll: number[];
  /** número de la entrada en la que estás */
  actual: number;
}

export const historialVacio = (): Historial => ({ rutas: [], scroll: [], actual: -1 });

/**
 * Entraste a una ruta. `numero` es el de la entrada del navegador, o
 * null si es una entrada nueva (tocaste un enlace): entonces va después
 * de la actual y se olvida lo que había "adelante".
 */
export function registrarEntrada(h: Historial, numero: number | null, ruta: string): { historial: Historial; numero: number; nueva: boolean } {
  const nueva = numero === null || numero < 0;
  const n = nueva ? h.actual + 1 : numero;
  const rutas = nueva ? h.rutas.slice(0, n) : [...h.rutas];
  const scroll = nueva ? h.scroll.slice(0, n) : [...h.scroll];
  rutas[n] = ruta;
  return { historial: { rutas, scroll, actual: n }, numero: n, nueva };
}

/** Cambia la ruta de la entrada actual sin crear otra (p. ej. tras guardar). */
export function reemplazarEntrada(h: Historial, ruta: string): Historial {
  const n = Math.max(h.actual, 0);
  const rutas = [...h.rutas];
  rutas[n] = ruta;
  const scroll = [...h.scroll];
  scroll[n] = 0;
  return { ...h, rutas, scroll, actual: n };
}

export function guardarScroll(h: Historial, y: number): Historial {
  if (h.actual < 0) return h;
  const scroll = [...h.scroll];
  scroll[h.actual] = Math.max(0, Math.round(y));
  return { ...h, scroll };
}

/** La pantalla anterior dentro del panel, o null si entraste directo aquí. */
export function rutaAnterior(h: Historial): string | null {
  return h.actual > 0 ? (h.rutas[h.actual - 1] ?? null) : null;
}

/** La sección a la que pertenece una ruta (la que se marca en el menú). */
export function seccionDe(ruta: string): string {
  const s = /^#\/(pedidos|clientes|precios|compras|reportes|venta|deudores|decants|rifas|inventario|vitrina|preventa)/.exec(ruta)?.[0] ?? "#/";
  // Precios ya no tiene botón propio: es parte de Precios e inventario
  return s === "#/precios" ? "#/inventario" : s;
}

/** Nombre corto de una pantalla, para el título y para "← …". */
export function tituloDeRuta(ruta: string): string {
  const r = ruta || "#/";
  if (r === "#/" || r === "#") return "Catálogo";
  if (/^#\/perfume\/nuevo$/.test(r)) return "Nuevo perfume";
  if (/^#\/perfume\//.test(r)) return "Perfume";
  if (r === "#/reportes") return "Reportes";
  if (r === "#/compras") return "Resumen";
  if (r === "#/compras/mercancia") return "Compras";
  if (r === "#/compras/gastos") return "Gastos";
  if (r === "#/precios" || r === "#/inventario/precios") return "Precios";
  if (r === "#/precios/masivo") return "Ajuste masivo";
  if (r === "#/inventario/historial") return "Historial de inventario";
  if (r.startsWith("#/inventario/alta")) return "Alta de inventario";
  if (r.startsWith("#/inventario/baja")) return "Baja de inventario";
  if (r.startsWith("#/inventario/cambio")) return "Cambio de inventario";
  if (r.startsWith("#/inventario")) return "Inventario";
  if (r === "#/decants") return "Decants";
  if (r === "#/vitrina/qr") return "Código QR";
  if (r === "#/vitrina/precios") return "Precios de decants";
  if (r === "#/vitrina/conteo") return "Conteo de inventario";
  if (r === "#/vitrina/transferencia") return "Transferencia";
  if (r === "#/vitrina") return "Vitrina";
  if (r === "#/rifas/nueva") return "Nueva rifa";
  if (/^#\/rifas\/\d+$/.test(r)) return "Rifa";
  if (r.startsWith("#/rifas")) return "Rifas";
  if (r.startsWith("#/preventa/nueva")) return "Nueva cotización";
  if (/^#\/preventa\/\d+\/editar$/.test(r)) return "Editar cotización";
  const cot = /^#\/preventa\/(\d+)$/.exec(r);
  if (cot) return `Cotización #${cot[1]}`;
  if (r.startsWith("#/preventa")) return "Cotizaciones";
  if (r === "#/deudores") return "Me deben";
  if (r.startsWith("#/venta")) return "Venta";
  if (r.startsWith("#/pedidos/nuevo")) return "Nuevo pedido";
  const pedido = /^#\/pedidos\/(\d+)$/.exec(r);
  if (pedido) return `Pedido #${pedido[1]}`;
  if (r.startsWith("#/pedidos")) return "Pedidos";
  if (r === "#/clientes/nuevo") return "Nuevo cliente";
  if (/^#\/clientes\/\d+$/.test(r)) return "Cliente";
  if (r.startsWith("#/clientes")) return "Clientes";
  return "Catálogo";
}

// ------------------------------------------------------------------
// Precios e inventario
// ------------------------------------------------------------------
export type PestanaInventario = "consulta" | "mover" | "historial" | "precios";
/** Alta, baja y cambio comparten un solo formulario (pestaña "mover"). */
export type ModoMovimiento = "alta" | "baja" | "cambio";

/**
 * "#/inventario/baja/12" → { pestana: "mover", modo: "baja", presentacionId: 12 };
 * null si la ruta no es de Precios e inventario.
 */
export function rutaDeInventario(ruta: string): { pestana: PestanaInventario; modo: ModoMovimiento; presentacionId: number | null } | null {
  const m = /^#\/inventario(?:\/(alta|baja|cambio|historial|precios)(?:\/(\d+))?)?$/.exec(ruta);
  if (!m) return null;
  const parte = m[1];
  const modo: ModoMovimiento = parte === "baja" || parte === "cambio" ? parte : "alta";
  const pestana: PestanaInventario = !parte ? "consulta" : parte === "historial" || parte === "precios" ? parte : "mover";
  return { pestana, modo, presentacionId: m[2] ? Number(m[2]) : null };
}
