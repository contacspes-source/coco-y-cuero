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
  const s = /^#\/(inicio|pedidos|clientes|precios|compras|reportes|venta|deudores|decants|etiquetas|rifas|inventario|vitrina|preventa|surtir)/.exec(ruta)?.[0] ?? "#/";
  // Precios ya no tiene botón propio: es parte de Precios e inventario
  return s === "#/precios" ? "#/inventario" : s;
}

/** Nombre corto de una pantalla, para el título y para "← …". */
export function tituloDeRuta(ruta: string): string {
  const r = ruta || "#/";
  if (r === "#/inicio") return "Inicio";
  if (r === "#/" || r === "#") return "Catálogo";
  if (/^#\/perfume\/nuevo$/.test(r)) return "Nuevo perfume";
  if (/^#\/perfume\//.test(r)) return "Perfume";
  if (r === "#/reportes") return "Reportes";
  if (r === "#/compras") return "Resumen";
  if (r === "#/compras/gastos") return "Gastos";
  if (r === "#/precios" || r === "#/inventario/precios") return "Precios";
  if (r === "#/precios/masivo") return "Ajuste masivo";
  if (r === "#/inventario/historial") return "Historial de inventario";
  if (r.startsWith("#/inventario/ajustes/existencia") || r.startsWith("#/inventario/baja") || r.startsWith("#/inventario/cambio")) return "Ajustar existencia";
  if (r.startsWith("#/inventario/ajustes") || r.startsWith("#/inventario/alta") || r === "#/compras/mercancia") return "Recepción de productos";
  if (r.startsWith("#/inventario")) return "Inventario";
  if (r === "#/surtir") return "Qué surtir";
  if (r === "#/decants") return "Decants";
  if (r === "#/etiquetas/ajustes") return "Ajustes de impresora";
  if (r === "#/etiquetas") return "Etiquetas";
  if (r === "#/vitrina/qr") return "Código QR";
  if (r === "#/vitrina/precios") return "Precios de decants";
  if (r === "#/vitrina/conteo") return "Conteo de inventario";
  if (r === "#/vitrina/transferencia") return "Transferencia";
  if (r === "#/vitrina") return "Vitrina";
  if (r === "#/rifas/nueva") return "Nueva rifa";
  if (r === "#/rifas/participantes") return "Participantes";
  if (r.startsWith("#/rifas/participantes/")) return "Participante";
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
  if (r === "#/clientes/sellos") return "Tarjetas de sellos";
  if (r === "#/clientes/seguimiento") return "Seguimiento";
  if (r === "#/clientes/nuevo") return "Nuevo cliente";
  if (/^#\/clientes\/\d+$/.test(r)) return "Cliente";
  if (r.startsWith("#/clientes")) return "Clientes";
  return "Catálogo";
}

// ------------------------------------------------------------------
// Precios e inventario
// ------------------------------------------------------------------
export type PestanaInventario = "consulta" | "ajustes" | "historial" | "precios";
/**
 * Ajustes = dos formularios (como en SPES):
 *   recepcion: llegó mercancía (se suma, con costo y precio de venta)
 *   existencia: contaste y no cuadra (escribes cuántas hay de verdad)
 */
export type ModoAjuste = "recepcion" | "existencia";

/**
 * "#/inventario/ajustes/existencia/12" → { pestana: "ajustes", modo: "existencia", presentacionId: 12 };
 * las rutas viejas (#/inventario/alta, /baja, /cambio y #/compras/mercancia)
 * siguen sirviendo. null si la ruta no es de Precios e inventario.
 */
export function rutaDeInventario(ruta: string): { pestana: PestanaInventario; modo: ModoAjuste; presentacionId: number | null } | null {
  if (ruta === "#/compras/mercancia") return { pestana: "ajustes", modo: "recepcion", presentacionId: null };
  const m = /^#\/inventario(?:\/(ajustes(?:\/(?:recepcion|existencia))?|alta|baja|cambio|historial|precios)(?:\/(\d+))?)?$/.exec(ruta);
  if (!m) return null;
  const parte = m[1];
  const presentacionId = m[2] ? Number(m[2]) : null;
  if (!parte) return { pestana: "consulta", modo: "recepcion", presentacionId };
  if (parte === "historial" || parte === "precios") return { pestana: parte, modo: "recepcion", presentacionId };
  const modo: ModoAjuste = parte === "baja" || parte === "cambio" || parte === "ajustes/existencia" ? "existencia" : "recepcion";
  return { pestana: "ajustes", modo, presentacionId };
}

/** Ruta canónica de un ajuste (para los enlaces). */
export const rutaAjuste = (modo: ModoAjuste, presentacionId: number | null = null) =>
  `#/inventario/ajustes/${modo}${presentacionId ? `/${presentacionId}` : ""}`;

// ------------------------------------------------------------------
// Menú del panel, agrupado por tarea
// ------------------------------------------------------------------
export interface EnlaceDeMenu {
  ruta: string;
  texto: string;
  icono: string;
}

export interface GrupoDeMenu {
  /** null = sin título (Inicio va solo, arriba) */
  titulo: string | null;
  enlaces: EnlaceDeMenu[];
}

/**
 * Antes eran 13 enlaces en tres grupos disparejos ("Tianguis" tenía uno
 * solo y Reportes y Compras, que son las finanzas, iban separados de
 * "Me deben"). Ahora cada grupo responde una pregunta: qué vendo, qué
 * tengo, a quién le vendo, cómo voy de dinero y qué herramientas uso.
 */
export const MENU: GrupoDeMenu[] = [
  { titulo: null, enlaces: [{ ruta: "#/inicio", texto: "Inicio", icono: "inicio" }] },
  {
    titulo: "Ventas",
    enlaces: [
      { ruta: "#/pedidos", texto: "Pedidos", icono: "pedidos" },
      { ruta: "#/decants", texto: "Decants", icono: "decants" },
      { ruta: "#/preventa", texto: "Cotizaciones", icono: "cotizaciones" },
    ],
  },
  {
    titulo: "Catálogo",
    enlaces: [
      { ruta: "#/", texto: "Productos", icono: "catalogo" },
      { ruta: "#/inventario", texto: "Inventario", icono: "inventario" },
      { ruta: "#/surtir", texto: "Qué surtir", icono: "surtir" },
      { ruta: "#/etiquetas", texto: "Etiquetas", icono: "etiquetas" },
    ],
  },
  { titulo: "Clientes", enlaces: [{ ruta: "#/clientes", texto: "Clientes", icono: "clientes" }] },
  {
    titulo: "Finanzas",
    enlaces: [
      { ruta: "#/reportes", texto: "Reportes", icono: "reportes" },
      { ruta: "#/compras", texto: "Compras y gastos", icono: "compras" },
      { ruta: "#/deudores", texto: "Me deben", icono: "deudores" },
    ],
  },
  {
    titulo: "Herramientas",
    enlaces: [
      { ruta: "#/rifas", texto: "Rifas", icono: "rifas" },
      { ruta: "#/vitrina", texto: "Tianguis", icono: "vitrina" },
    ],
  },
];

/** Lo que queda fijo en la barra de abajo del teléfono; lo demás va en "Más". */
export const MENU_MOVIL: EnlaceDeMenu[] = [
  { ruta: "#/inicio", texto: "Inicio", icono: "inicio" },
  { ruta: "#/pedidos", texto: "Pedidos", icono: "pedidos" },
  { ruta: "#/decants", texto: "Decants", icono: "decants" },
];

/** ¿La sección actual está en la barra de abajo? Si no, se marca "Más". */
export const estaEnBarraMovil = (seccion: string): boolean => seccion === "#/venta" || MENU_MOVIL.some((e) => e.ruta === seccion);
