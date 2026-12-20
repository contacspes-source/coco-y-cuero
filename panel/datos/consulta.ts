/**
 * Piezas comunes de la capa de datos: revisar una respuesta, leer una
 * tabla completa por páginas y distinguir "falta una migración" de un
 * error de verdad.
 *
 * Por qué existe:
 *  - Supabase entrega máximo 1 000 renglones por consulta y NO avisa
 *    cuando corta. Una tabla que crece (precios de decants, boletos de
 *    rifa, costos) empezaría a perder renglones en silencio.
 *  - Un error de consulta nunca debe verse como "no hay datos": solo se
 *    tolera cuando la tabla o columna todavía no existe (migración sin
 *    aplicar), y eso se decide aquí, en un solo lugar.
 */
import { traducirError } from "./errores";

export interface Respuesta<T> {
  data: T | null;
  error: unknown;
}

/** Lanza el error ya traducido si la respuesta trae uno. */
export function revisar<T>(r: Respuesta<T>): T {
  if (r.error) throw traducirError(r.error);
  return r.data as T;
}

/**
 * Códigos de "eso todavía no existe en la base": tabla (PGRST205, 42P01),
 * columna (42703, PGRST204) o función (PGRST202, 42883).
 */
const FALTA_EN_ESQUEMA = new Set(["PGRST205", "42P01", "42703", "PGRST204", "PGRST202", "42883"]);

export function faltaEnEsquema(error: unknown): boolean {
  const codigo = (error as { code?: string } | null)?.code;
  return typeof codigo === "string" && FALTA_EN_ESQUEMA.has(codigo);
}

/** Renglones por página (el tope de Supabase). */
export const PAGINA_DE_LECTURA = 1000;
/** Freno de seguridad: 200 páginas = 200 000 renglones. */
const MAXIMO_DE_PAGINAS = 200;

/**
 * Lee TODOS los renglones de una consulta, pidiéndolos por páginas.
 * `pedir(desde, hasta)` debe regresar la misma consulta con
 * `.range(desde, hasta)` y un orden estable (si no, las páginas se
 * pueden traslapar). Si una página falla, se lanza el error: nunca se
 * regresa una lista a medias.
 */
export async function todasLasFilas<T>(
  pedir: (desde: number, hasta: number) => PromiseLike<Respuesta<unknown>>,
  tamano = PAGINA_DE_LECTURA,
): Promise<T[]> {
  const todas: T[] = [];
  for (let pagina = 0; pagina < MAXIMO_DE_PAGINAS; pagina++) {
    const desde = pagina * tamano;
    const r = await pedir(desde, desde + tamano - 1);
    if (r.error) throw r.error;
    const filas = (r.data ?? []) as T[];
    todas.push(...filas);
    if (filas.length < tamano) return todas;
  }
  throw traducirError({ message: "La tabla tiene demasiados renglones para leerla completa." });
}

/**
 * Igual que todasLasFilas, pero si la tabla o columna aún no existe
 * regresa null (la pantalla decide qué hacer sin esa parte). Cualquier
 * otro error se lanza.
 */
export async function filasSiExiste<T>(pedir: (desde: number, hasta: number) => PromiseLike<Respuesta<unknown>>): Promise<T[] | null> {
  try {
    return await todasLasFilas<T>(pedir);
  } catch (e) {
    if (faltaEnEsquema(e)) return null;
    throw e;
  }
}

// ------------------------------------------------------------------
// Fechas: el negocio vive en hora de México (UTC−6 todo el año desde
// 2022) y la base guarda en UTC.
// ------------------------------------------------------------------

/** Medianoche de México de un día "AAAA-MM-DD", lista para comparar con un timestamptz. */
export const inicioDelDia = (dia: string): string => `${dia}T00:00:00-06:00`;

export function diaSiguiente(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** El día de México ("AAAA-MM-DD") de un instante guardado en la base. */
export function diaDeMexico(instante: string): string {
  return new Date(new Date(instante).getTime() - 6 * 3_600_000).toISOString().slice(0, 10);
}
