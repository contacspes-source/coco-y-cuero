/**
 * Pirámide olfativa (migración 046): notas de salida, corazón y fondo.
 * Se pide al abrir un perfume, aparte del catálogo, para no hacer más
 * pesada la primera carga. Si la tabla aún no existe o la red falla,
 * regresa una lista vacía y la ficha simplemente no muestra la sección.
 */
import { SUPABASE_LLAVE_PUBLICABLE, SUPABASE_URL } from "../../compartido/config";

export interface FilaPiramide {
  etapa: string;
  orden: number;
  nota: string;
}

const ESPERA_MS = 6000;

export async function leerPiramide(perfumeId: number, pedir: typeof fetch = fetch): Promise<FilaPiramide[]> {
  if (!Number.isInteger(perfumeId) || perfumeId <= 0) return [];
  const url = `${SUPABASE_URL}/rest/v1/perfume_piramide?perfume_id=eq.${perfumeId}&select=etapa,orden,nota&order=orden`;
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), ESPERA_MS);
  try {
    const r = await pedir(url, { signal: control.signal, headers: { apikey: SUPABASE_LLAVE_PUBLICABLE, Accept: "application/json" } });
    if (!r.ok) return [];
    const filas: unknown = await r.json();
    return Array.isArray(filas) ? (filas as FilaPiramide[]) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(reloj);
  }
}
