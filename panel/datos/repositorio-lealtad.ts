import { aTarjeta } from "../../compartido/lealtad";
import type { ComparacionDeLibro, TarjetaDeCliente, UsoDeRegalo } from "../../compartido/tipos";
import type { RepositorioLealtad } from "./contratos";
import { faltaEnEsquema, revisar, type Respuesta } from "./consulta";
import { ErrorDeDatos } from "./errores";
import { supabase } from "./supabase";
import { unaVez } from "./una-vez";

const FALTA_040 = "La tarjeta de sellos se activa al aplicar la migración 040 en Supabase.";

function revisarCon040<T>(r: Respuesta<T>): T {
  if (r.error && faltaEnEsquema(r.error)) throw new ErrorDeDatos("desconocido", FALTA_040, "falta_migracion");
  return revisar(r);
}

export class RepositorioLealtadSupabase implements RepositorioLealtad {
  async cargar(clienteId: number | null): Promise<TarjetaDeCliente[] | null> {
    const r = await supabase().rpc("tarjetas_admin", { p_cliente_id: clienteId });
    if (r.error && faltaEnEsquema(r.error)) return null;
    return ((revisar(r) ?? []) as Record<string, unknown>[]).flatMap((x) => {
      const tarjeta = aTarjeta(x.tarjeta);
      if (!tarjeta) return [];
      return [{
        clienteId: Number(x.cliente_id),
        tarjeta,
        alAbrir: aTarjeta(x.al_abrir) ?? tarjeta,
        padrinoId: x.padrino_id === null || x.padrino_id === undefined ? null : Number(x.padrino_id),
        padrino: x.padrino ? String(x.padrino) : null,
        invitados: Number(x.invitados ?? 0),
      }];
    });
  }

  async compararLibro(): Promise<ComparacionDeLibro[] | null> {
    const r = await supabase().rpc("circulo_comparar");
    if (r.error && faltaEnEsquema(r.error)) return null;
    return ((revisar(r) ?? []) as Record<string, unknown>[]).map((x) => ({
      clienteId: Number(x.cliente_id),
      sellosTarjeta: Number(x.sellos_tarjeta),
      sellosLibro: Number(x.sellos_libro),
      regalosTarjeta: String(x.regalos_tarjeta ?? ""),
      regalosLibro: String(x.regalos_libro ?? ""),
      coincide: x.coincide === true,
    }));
  }

  async guardarPadrino(clienteId: number, padrinoId: number | null): Promise<void> {
    revisarCon040(await supabase().rpc("guardar_padrino", { p_cliente_id: clienteId, p_padrino_id: padrinoId }));
  }

  async usarRegalo(u: UsoDeRegalo): Promise<number> {
    const id = revisarCon040(
      await unaVez("usar_regalo", {
        p_cliente_id: u.clienteId,
        p_presentacion_id: u.presentacionId,
        p_ml: u.ml,
        p_precio_lista: u.precioLista,
        p_forma: u.forma,
      }),
    );
    return Number(id);
  }

  async crearEnlaceContrasena(clienteId: number): Promise<{ codigo: string; venceEn: string }> {
    const filas = revisarCon040(await supabase().rpc("crear_enlace_contrasena", { p_cliente_id: clienteId })) as { codigo: string; vence_en: string }[];
    const f = filas[0];
    if (!f) throw new ErrorDeDatos("desconocido", "No se pudo generar el enlace. Inténtalo de nuevo.");
    return { codigo: f.codigo, venceEn: f.vence_en };
  }
}
