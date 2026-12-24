import type { SeguimientoPendiente, TipoSeguimiento } from "../../compartido/tipos";
import type { RepositorioSeguimiento } from "./contratos";
import { faltaEnEsquema } from "./consulta";
import { ErrorDeDatos, traducirError } from "./errores";
import { supabase } from "./supabase";

const numero = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
const texto = (v: unknown) => (v === null || v === undefined ? undefined : String(v));

export function aSeguimiento(x: Record<string, unknown>): SeguimientoPendiente {
  const d = (x.datos ?? {}) as Record<string, unknown>;
  return {
    clienteId: Number(x.cliente_id),
    tipo: x.tipo as TipoSeguimiento,
    clave: String(x.clave),
    datos: {
      valor: numero(d.valor),
      venceEn: texto(d.vence_en),
      sellos: numero(d.sellos),
      meta: numero(d.meta),
      caducanEn: texto(d.caducan_en),
      regalos: numero(d.regalos),
      veces: numero(d.veces),
      perfume: texto(d.perfume),
      decantMl: numero(d.decant_ml),
      entregadoEn: texto(d.entregado_en),
    },
  };
}

export class RepositorioSeguimientoSupabase implements RepositorioSeguimiento {
  async cargarPendientes(): Promise<SeguimientoPendiente[] | null> {
    const { data, error } = await supabase().rpc("seguimiento_pendiente");
    if (error) {
      if (faltaEnEsquema(error)) return null;
      throw traducirError(error);
    }
    return ((data ?? []) as Record<string, unknown>[]).map(aSeguimiento);
  }

  async preparar(clienteId: number, clave: string, mensaje: string): Promise<number> {
    const { data, error } = await supabase().rpc("preparar_seguimiento", { p_cliente_id: clienteId, p_clave: clave, p_texto: mensaje });
    if (error && faltaEnEsquema(error)) throw new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración de seguimiento (050, ver el PR).", "falta_migracion");
    if (error) throw traducirError(error);
    return Number(data);
  }
}
