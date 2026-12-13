/**
 * Movimientos del inventario: el historial (tabla existencia_movimiento,
 * solo la lee el admin) y las altas, bajas, ajustes y correcciones, que
 * pasan por funciones de la base (migración 032) para que el número y
 * su historial cambien juntos.
 */
import type { MotivoMovimiento, MovimientoExistencia, NuevoMovimientoExistencia } from "../../compartido/tipos";
import type { RepositorioInventario } from "./contratos";
import { traducirError } from "./errores";
import { supabase } from "./supabase";

type Crudo = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0) || 0;
const nulo = (v: unknown) => (v === null || v === undefined || v === "" ? null : v);

const COLUMNAS = "id, presentacion_id, cambio, queda, motivo, pedido_id, compra_id, creado_en";
/** Las de la 032; sin ella la consulta se hace con las de arriba. */
const COLUMNAS_032 = `${COLUMNAS}, razon, nota, corrige_id`;

/** Exportada para probar la traducción sin red. */
export function aMovimiento(f: Crudo): MovimientoExistencia {
  const id = (v: unknown) => (nulo(v) === null ? null : n(v));
  return {
    id: n(f.id),
    presentacionId: n(f.presentacion_id),
    cambio: n(f.cambio),
    queda: n(f.queda),
    motivo: String(f.motivo) as MotivoMovimiento,
    razon: nulo(f.razon) === null ? null : String(f.razon),
    nota: nulo(f.nota) === null ? null : String(f.nota),
    corrigeId: id(f.corrige_id),
    pedidoId: id(f.pedido_id),
    compraId: id(f.compra_id),
    creadoEn: String(f.creado_en),
  };
}

export class RepositorioInventarioSupabase implements RepositorioInventario {
  async listarMovimientos(presentacionId: number | null, limite: number): Promise<MovimientoExistencia[]> {
    const pedir = (columnas: string) => {
      let q = supabase().from("existencia_movimiento").select(columnas);
      if (presentacionId !== null) q = q.eq("presentacion_id", presentacionId);
      return q.order("creado_en", { ascending: false }).order("id", { ascending: false }).limit(limite);
    };
    try {
      let r = await pedir(COLUMNAS_032);
      // 42703: falta la columna (la 032 no está aplicada): se lee lo de siempre
      if (r.error && ["42703", "PGRST204"].includes((r.error as { code?: string }).code ?? "")) r = await pedir(COLUMNAS);
      if (r.error) throw traducirError(r.error);
      return ((r.data ?? []) as unknown as Crudo[]).map(aMovimiento);
    } catch (e) {
      throw traducirError(e);
    }
  }

  async moverExistencia(m: NuevoMovimientoExistencia): Promise<number | null> {
    try {
      const r = await supabase().rpc("mover_existencia", {
        p_presentacion_id: m.presentacionId,
        p_tipo: m.tipo,
        p_piezas: m.piezas,
        p_razon: m.razon,
        p_nota: m.nota,
      });
      if (r.error) throw traducirError(r.error);
      return r.data === null || r.data === undefined ? null : Number(r.data);
    } catch (e) {
      throw traducirError(e);
    }
  }

  async corregirMovimiento(movimientoId: number, piezas: number, nota: string | null): Promise<number | null> {
    try {
      const r = await supabase().rpc("corregir_movimiento", { p_movimiento_id: movimientoId, p_piezas: piezas, p_nota: nota });
      if (r.error) throw traducirError(r.error);
      return r.data === null || r.data === undefined ? null : Number(r.data);
    } catch (e) {
      throw traducirError(e);
    }
  }
}
