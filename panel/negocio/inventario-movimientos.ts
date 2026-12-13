/**
 * Alta, baja, cambio y consulta del inventario.
 *
 * - Alta: entran piezas (te llegó mercancía sin registrar compra, te
 *   devolvieron uno, te regalaron uno, apareció uno que no estaba contado).
 * - Baja: salen piezas que NO son venta (se rompió, lo regalaste, lo
 *   usaste de probador, se perdió, lo regresaste al proveedor).
 * - Cambio: contaste y pones el número exacto, o corriges una alta o
 *   baja mal capturada. Nada se borra: queda un movimiento nuevo.
 * - Consulta: el historial de movimientos, con textos que se entienden.
 *
 * Todo pasa por la base (migración 032). Si la 032 aún no está pegada,
 * alta, baja y ajuste se guardan con la función de antes (sin motivo)
 * para que el panel no se quede sin poder mover el inventario.
 * Pruebas en pruebas/inventario-movimientos.test.ts.
 */
import type { MovimientoExistencia, NuevoMovimientoExistencia, Perfume } from "../../compartido/tipos";
import type { RepositorioCatalogo, RepositorioInventario } from "../datos/contratos";
import { RepositorioCatalogoSupabase } from "../datos/repositorio-catalogo";
import { RepositorioInventarioSupabase } from "../datos/repositorio-inventario";
import { ErrorDeDatos, ErrorDeValidacion, type ProblemaDeCampo } from "./errores";

export const MAX_MOVIMIENTO = 10_000;
export const MAX_PIEZAS = 100_000;

export interface Razon {
  clave: string;
  texto: string;
}

/** En el orden en que se muestran (el primero es el más común). */
export const RAZONES_ALTA: Razon[] = [
  { clave: "llego", texto: "Me llegó mercancía" },
  { clave: "devolucion", texto: "Me lo devolvieron" },
  { clave: "regalo_recibido", texto: "Me lo regalaron" },
  { clave: "encontrado", texto: "Apareció (no estaba contado)" },
  { clave: "otro", texto: "Otro" },
];

export const RAZONES_BAJA: Razon[] = [
  { clave: "danado", texto: "Se rompió o dañó" },
  { clave: "regalo", texto: "Lo regalé" },
  { clave: "uso", texto: "Probador o uso propio" },
  { clave: "perdido", texto: "Se perdió" },
  { clave: "devolucion_proveedor", texto: "Lo regresé al proveedor" },
  { clave: "otro", texto: "Otro" },
];

const TEXTO_RAZON: Record<string, string> = {
  ...Object.fromEntries([...RAZONES_ALTA, ...RAZONES_BAJA].map((r) => [r.clave, r.texto])),
  otro: "Otro",
  conteo: "Conté y corregí",
  sobre_pedido: "Pasó a sobre pedido",
};

export const textoRazon = (clave: string | null): string | null => (clave ? (TEXTO_RAZON[clave] ?? clave) : null);

/** Título corto del movimiento: "Alta · Me llegó mercancía", "Venta". */
export function tituloMovimiento(m: Pick<MovimientoExistencia, "motivo" | "razon" | "corrigeId">): string {
  const razon = textoRazon(m.razon);
  switch (m.motivo) {
    case "alta":
      return razon ? `Alta · ${razon}` : "Alta";
    case "baja":
      return razon ? `Baja · ${razon}` : "Baja";
    case "correccion":
      return "Corrección";
    case "ajuste":
      return m.razon === "sobre_pedido" ? "Pasó a sobre pedido" : razon ? `Cambio · ${razon}` : "Cambio de cantidad";
    case "venta":
      return "Venta";
    case "decant":
      return "Abriste un frasco para decants";
    case "compra":
      return "Compra de mercancía";
    default:
      return String(m.motivo);
  }
}

/** "+3", "−1" (con el signo menos de verdad, se lee mejor). */
export const fmtCambio = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** Solo las altas y bajas hechas a mano se corrigen aquí. */
export const sePuedeCorregir = (m: Pick<MovimientoExistencia, "motivo">) => m.motivo === "alta" || m.motivo === "baja";

/**
 * Cuántas piezas cuenta hoy una alta o baja, contando sus correcciones
 * (siempre en positivo). Una alta de 5 corregida a 3 cuenta 3.
 */
export function piezasEfectivas(m: MovimientoExistencia, todos: MovimientoExistencia[]): number {
  const suma = todos.filter((c) => c.corrigeId === m.id).reduce((s, c) => s + c.cambio, m.cambio);
  return Math.abs(suma);
}

/** Correcciones que tiene un movimiento (la más vieja primero). */
export const correccionesDe = (m: MovimientoExistencia, todos: MovimientoExistencia[]) =>
  todos.filter((c) => c.corrigeId === m.id).sort((a, b) => a.id - b.id);

/** Piezas que tendrías después del movimiento; null = sobre pedido. */
export function piezasDespues(actual: number | null, tipo: NuevoMovimientoExistencia["tipo"], piezas: number | null): number | null {
  if (tipo === "alta") return (actual ?? 0) + (piezas ?? 0);
  if (tipo === "baja") return (actual ?? 0) - (piezas ?? 0);
  return piezas;
}

/** Revisa antes de tocar la red. `actual` = piezas de hoy (null = sobre pedido). */
export function validarMovimiento(m: NuevoMovimientoExistencia, actual: number | null): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (!m.presentacionId) p.push({ campo: "perfume", mensaje: "Elige el perfume." });
  const entero = m.piezas !== null && Number.isInteger(m.piezas);
  if (m.tipo === "alta" || m.tipo === "baja") {
    if (!entero || m.piezas! < 1 || m.piezas! > MAX_MOVIMIENTO) {
      p.push({ campo: "piezas", mensaje: `Escribe cuántas piezas ${m.tipo === "alta" ? "entran" : "salen"} (de 1 a ${MAX_MOVIMIENTO.toLocaleString("es-MX")}).` });
    } else if (m.tipo === "baja") {
      if (actual === null) p.push({ campo: "piezas", mensaje: "No llevas inventario de este perfume (está sobre pedido)." });
      else if (m.piezas! > actual) p.push({ campo: "piezas", mensaje: `Solo tienes ${actual} ${actual === 1 ? "pieza" : "piezas"}.` });
    } else if ((actual ?? 0) + m.piezas! > MAX_PIEZAS) {
      p.push({ campo: "piezas", mensaje: `Serían más de ${MAX_PIEZAS.toLocaleString("es-MX")} piezas.` });
    }
    if (!m.razon) p.push({ campo: "razon", mensaje: m.tipo === "alta" ? "Elige por qué entra." : "Elige por qué sale." });
  } else if (m.piezas !== null && (!entero || m.piezas < 0 || m.piezas > MAX_PIEZAS)) {
    p.push({ campo: "piezas", mensaje: "Escribe cuántas piezas tienes (0 o más)." });
  }
  if (m.nota && m.nota.trim().length > 300) p.push({ campo: "nota", mensaje: "La nota es muy larga (máximo 300 letras)." });
  return p;
}

export interface MovimientoConPerfume extends MovimientoExistencia {
  perfumeId: number | null;
  marca: string;
  nombre: string;
  ml: number | null;
  imagenUrl: string | null;
}

/** Le pone nombre y foto a cada movimiento (con el catálogo que ya tiene el panel). */
export function conPerfume(movs: MovimientoExistencia[], perfumes: Perfume[]): MovimientoConPerfume[] {
  const porPresentacion = new Map<number, { p: Perfume; ml: number }>();
  for (const p of perfumes) for (const pr of p.presentaciones) porPresentacion.set(pr.id, { p, ml: pr.ml });
  return movs.map((m) => {
    const x = porPresentacion.get(m.presentacionId);
    return {
      ...m,
      perfumeId: x?.p.id ?? null,
      marca: x?.p.marca ?? "",
      nombre: x?.p.nombre ?? "Perfume borrado",
      ml: x?.ml ?? null,
      imagenUrl: x?.p.imagenUrl ?? null,
    };
  });
}

const sinAcentos = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export type FiltroMovimiento = "todos" | "entradas" | "salidas" | "a-mano";

export const FILTROS_MOVIMIENTO: Record<FiltroMovimiento, string> = {
  todos: "Todos",
  entradas: "Entradas",
  salidas: "Salidas",
  "a-mano": "Altas y bajas a mano",
};

export function filtrarMovimientos(movs: MovimientoConPerfume[], filtro: FiltroMovimiento, texto = ""): MovimientoConPerfume[] {
  const q = sinAcentos(texto.trim());
  return movs.filter((m) => {
    if (filtro === "entradas" && m.cambio <= 0) return false;
    if (filtro === "salidas" && m.cambio >= 0) return false;
    if (filtro === "a-mano" && !["alta", "baja", "correccion", "ajuste"].includes(m.motivo)) return false;
    if (!q) return true;
    return sinAcentos(`${m.marca} ${m.nombre} ${m.ml ?? ""} ${tituloMovimiento(m)} ${m.nota ?? ""}`).includes(q);
  });
}

export class ServicioInventario {
  constructor(
    private readonly repo: RepositorioInventario,
    private readonly catalogo: Pick<RepositorioCatalogo, "ajustarExistencias">,
  ) {}

  movimientos(presentacionId: number | null = null, limite = 200): Promise<MovimientoExistencia[]> {
    return this.repo.listarMovimientos(presentacionId, limite);
  }

  /**
   * Valida y guarda. `actual` = piezas que tiene hoy (null = sobre pedido).
   * Devuelve cuántas piezas quedan y si se guardó con motivo (false = falta la 032).
   */
  async mover(m: NuevoMovimientoExistencia, actual: number | null): Promise<{ queda: number | null; conMotivo: boolean; id: number | null }> {
    const problemas = validarMovimiento(m, actual);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    const limpio = { ...m, nota: m.nota?.trim() || null };
    const queda = piezasDespues(actual, m.tipo, m.piezas);
    try {
      const id = await this.repo.moverExistencia(limpio);
      return { queda, conMotivo: true, id };
    } catch (e) {
      if (!(e instanceof ErrorDeDatos) || e.pista !== "falta_migracion") throw e;
      // sin la 032: se fija el número con la función de la 020 (queda en el historial como "Cambio")
      await this.catalogo.ajustarExistencias([{ presentacionId: m.presentacionId, piezas: queda }]);
      return { queda, conMotivo: false, id: null };
    }
  }

  /** piezas = cuántas eran en realidad (0 = no debió registrarse). */
  async corregir(movimientoId: number, piezas: number, nota: string | null): Promise<number | null> {
    if (!Number.isInteger(piezas) || piezas < 0 || piezas > MAX_MOVIMIENTO) {
      throw new ErrorDeValidacion([{ campo: "piezas", mensaje: "Escribe cuántas piezas eran en realidad (0 o más)." }]);
    }
    return this.repo.corregirMovimiento(movimientoId, piezas, nota?.trim() || null);
  }
}

export function crearServicioInventario() {
  return new ServicioInventario(new RepositorioInventarioSupabase(), new RepositorioCatalogoSupabase());
}
