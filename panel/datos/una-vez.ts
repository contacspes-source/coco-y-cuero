/**
 * Un cobro se registra una sola vez aunque se repita el toque.
 *
 * Si la red se cae justo después de cobrar, el panel no sabe si la venta
 * quedó. Aquí se guarda la clave de ese intento: al repetir la MISMA
 * operación se manda la misma clave y la base (registrar_una_vez,
 * migración 042) devuelve la venta que ya existe en vez de crear otra.
 */
import { faltaEnEsquema, type Respuesta } from "./consulta";
import { traducirError } from "./errores";
import { supabase } from "./supabase";

type Llamar = (funcion: string, datos: Record<string, unknown>) => PromiseLike<Respuesta<unknown>>;

/** Cuánto se recuerda un intento sin respuesta. Después, lo mismo ya es una venta nueva. */
export const MS_DE_REINTENTO = 10 * 60 * 1000;

export function crearUnaVez(llamar: Llamar, ahora: () => number = Date.now, nuevaClave: () => string = () => crypto.randomUUID()) {
  const sinRespuesta = new Map<string, { clave: string; desde: number }>();
  let sin042 = false;

  return async function unaVez(funcion: string, datos: Record<string, unknown>): Promise<Respuesta<unknown>> {
    if (sin042) return llamar(funcion, datos);
    const huella = `${funcion} ${JSON.stringify(datos)}`;
    const previo = sinRespuesta.get(huella);
    const clave = previo && ahora() - previo.desde < MS_DE_REINTENTO ? previo.clave : nuevaClave();
    const r = await llamar("registrar_una_vez", { p_clave: clave, p_funcion: funcion, p_datos: datos });
    if (r.error && (r.error as { code?: string }).code === "PGRST202") {
      // la 042 no está aplicada: se cobra como siempre
      sin042 = true;
      return llamar(funcion, datos);
    }
    if (r.error && !faltaEnEsquema(r.error) && traducirError(r.error).tipo === "red") sinRespuesta.set(huella, { clave, desde: ahora() });
    else sinRespuesta.delete(huella);
    return r;
  };
}

export const unaVez = crearUnaVez((funcion, datos) => supabase().rpc(funcion, datos));
