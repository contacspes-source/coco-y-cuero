/**
 * Si la red se cae justo después de guardar, la página no sabe si quedó.
 * Al repetir LO MISMO, antes de guardar otra vez se busca en la base lo
 * que se haya creado desde ese intento: si está, se usa y no se duplica.
 *
 * Los cobros del panel tienen su propia clave en la base (panel/datos/una-vez.ts).
 */
import { traducirError } from "./errores";

/** Cuánto se recuerda un intento sin respuesta. Después, lo mismo ya es algo nuevo. */
export const MS_DE_REINTENTO = 10 * 60 * 1000;
/** Margen por si el reloj del aparato va adelantado. */
const MARGEN_MS = 2 * 60 * 1000;

export function crearSinRepetir(ahora: () => number = Date.now) {
  const sinRespuesta = new Map<string, number>();
  /** Lo que ya se confirmó aquí: nunca se confunde con un intento perdido. */
  const confirmados = new Set<number>();

  return async function sinRepetir(op: {
    /** Identifica la operación con todos sus datos. */
    huella: string;
    guardar: () => Promise<number>;
    /** Ids iguales creados desde esa fecha (ISO). */
    buscar: (desde: string) => Promise<number[]>;
  }): Promise<number> {
    const { huella } = op;
    const intento = sinRespuesta.get(huella);
    const pendiente = intento !== undefined && ahora() - intento < MS_DE_REINTENTO;
    if (pendiente) {
      const id = (await op.buscar(new Date(intento - MARGEN_MS).toISOString())).find((x) => !confirmados.has(x));
      if (id !== undefined) {
        sinRespuesta.delete(huella);
        confirmados.add(id);
        return id;
      }
    }
    const desde = pendiente ? intento : ahora();
    try {
      const id = await op.guardar();
      sinRespuesta.delete(huella);
      confirmados.add(id);
      return id;
    } catch (e) {
      if (traducirError(e).tipo === "red") sinRespuesta.set(huella, desde);
      else sinRespuesta.delete(huella);
      throw e;
    }
  };
}

export const sinRepetir = crearSinRepetir();
