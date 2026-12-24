import type { EstadoMensaje, Mensaje, MensajesYPermisos, Permiso, TipoMensaje, TipoMensajeRifa, TipoPermiso } from "../../compartido/tipos";
import type { RepositorioParticipantes } from "./contratos";
import { faltaEnEsquema, filasSiExiste, type Respuesta } from "./consulta";
import { ErrorDeDatos, traducirError } from "./errores";
import { supabase } from "./supabase";

function revisar<T>(r: Respuesta<T>): T {
  if (r.error && faltaEnEsquema(r.error)) throw new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración de participantes y mensajes (049, ver el PR).", "falta_migracion");
  if (r.error) throw traducirError(r.error);
  return r.data as T;
}

const id = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function aMensaje(x: Record<string, unknown>): Mensaje {
  return {
    id: Number(x.id),
    clienteId: id(x.cliente_id),
    rifaId: id(x.rifa_id),
    tipo: x.tipo as TipoMensaje,
    clave: x.clave === null || x.clave === undefined ? null : String(x.clave),
    telefono: String(x.telefono),
    texto: String(x.texto),
    estado: x.estado as EstadoMensaje,
    preparadoEn: String(x.preparado_en),
    enviadoEn: x.enviado_en === null || x.enviado_en === undefined ? null : String(x.enviado_en),
  };
}

export function aPermiso(x: Record<string, unknown>): Permiso {
  return { id: Number(x.id), clienteId: Number(x.cliente_id), tipo: x.tipo as TipoPermiso, acepta: x.acepta === true, como: String(x.como), creadoEn: String(x.creado_en) };
}

export class RepositorioParticipantesSupabase implements RepositorioParticipantes {
  async cargarMensajes(): Promise<MensajesYPermisos | null> {
    const leer = (tabla: string) => filasSiExiste<Record<string, unknown>>((desde, hasta) => supabase().from(tabla).select("*").order("id").range(desde, hasta));
    const [m, p] = await Promise.all([leer("mensaje"), leer("cliente_permiso")]).catch((e) => {
      throw traducirError(e);
    });
    return m && p ? { mensajes: m.map(aMensaje), permisos: p.map(aPermiso) } : null;
  }

  async preparar(rifaId: number, tipo: TipoMensajeRifa, telefono: string, texto: string): Promise<number> {
    return Number(revisar(await supabase().rpc("preparar_mensaje", { p_rifa_id: rifaId, p_tipo: tipo, p_telefono: telefono, p_texto: texto })));
  }

  async marcar(mensajeId: number, estado: EstadoMensaje): Promise<void> {
    revisar(await supabase().rpc("marcar_mensaje", { p_mensaje_id: mensajeId, p_estado: estado }));
  }

  async anotarPermiso(clienteId: number, tipo: TipoPermiso, acepta: boolean, como: string): Promise<void> {
    revisar(await supabase().rpc("anotar_permiso", { p_cliente_id: clienteId, p_tipo: tipo, p_acepta: acepta, p_como: como }));
  }

  async ligar(rifaId: number, numeros: number[], clienteId: number): Promise<void> {
    revisar(await supabase().rpc("ligar_boletos", { p_rifa_id: rifaId, p_numeros: numeros, p_cliente_id: clienteId }));
  }
}
