/**
 * Logos de marca para las etiquetas (opcional).
 *
 * Se guardan en el mismo bucket público de las fotos, en la carpeta
 * "marcas/", un archivo por marca: marcas/<clave>.png. No hace falta
 * migración: las políticas del bucket ya dejan al administrador listar,
 * subir, reemplazar y borrar ahí (migración 008).
 */
import { BUCKET_FOTOS } from "../../compartido/config";
import type { RepositorioLogosMarca } from "./contratos";
import { traducirError } from "./errores";
import { supabase } from "./supabase";

const CARPETA = "marcas";

export class RepositorioLogosMarcaSupabase implements RepositorioLogosMarca {
  async listar(): Promise<Record<string, string>> {
    const almacen = supabase().storage.from(BUCKET_FOTOS);
    const { data, error } = await almacen.list(CARPETA, { limit: 1000 });
    if (error) throw traducirError(error);
    const r: Record<string, string> = {};
    for (const o of data ?? []) {
      const m = /^(.+)\.png$/.exec(o.name);
      if (!m) continue;
      // ?v= cambia cuando lo reemplazas: así no se queda el logo viejo en caché
      const v = encodeURIComponent(o.updated_at ?? o.created_at ?? "");
      r[m[1]!] = `${almacen.getPublicUrl(`${CARPETA}/${o.name}`).data.publicUrl}?v=${v}`;
    }
    return r;
  }

  async subir(clave: string, png: Blob): Promise<string> {
    const almacen = supabase().storage.from(BUCKET_FOTOS);
    const ruta = `${CARPETA}/${clave}.png`;
    const { error } = await almacen.upload(ruta, png, { contentType: "image/png", cacheControl: "300", upsert: true });
    if (error) {
      if (/row-level security|unauthorized|403/i.test(error.message)) throw traducirError({ code: "42501" });
      throw traducirError(error);
    }
    return `${almacen.getPublicUrl(ruta).data.publicUrl}?v=${Date.now()}`;
  }

  async borrar(clave: string): Promise<void> {
    const { error } = await supabase().storage.from(BUCKET_FOTOS).remove([`${CARPETA}/${clave}.png`]);
    if (error) throw traducirError(error);
  }
}
