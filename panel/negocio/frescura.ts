/**
 * Frescura de lo que el panel guarda en memoria (clientes, pedidos).
 *
 * Dos problemas que resuelve:
 *  1. Solicitudes repetidas: si dos pantallas piden lo mismo al mismo
 *     tiempo, comparten una sola solicitud.
 *  2. Recargar de más: lo que se acaba de traer se reusa unos segundos,
 *     PERO en cuanto algo se guarda todo caduca, así nunca se muestra un
 *     dato viejo después de una venta o un pago.
 *
 * No toca la red ni el navegador: se prueba en pruebas/frescura.test.ts.
 */

/** Cuánto se reusa lo ya cargado si nada ha cambiado. */
export const VIGENCIA_MS = 30_000;

interface Entrada {
  /** versión con la que se pidió (cambia cada vez que algo se guarda) */
  version: number;
  cargadoEn: number;
  enCurso: Promise<void> | null;
}

export interface Frescura {
  /**
   * Corre `pedir` salvo que ya haya una respuesta vigente (o una
   * solicitud igual en camino). `forzar` ignora lo vigente, pero sigue
   * compartiendo una solicitud que ya esté en camino con datos al día.
   */
  usar(clave: string, pedir: () => Promise<void>, forzar?: boolean): Promise<void>;
  /** Algo cambió en la base: nada de lo cargado es de fiar. */
  caducar(): void;
  /** Lo de esa clave ya no está completo en memoria. */
  olvidar(clave: string): void;
}

export function crearFrescura(ahora: () => number = Date.now, vigencia = VIGENCIA_MS): Frescura {
  const entradas = new Map<string, Entrada>();
  let version = 0;

  return {
    usar(clave, pedir, forzar = false) {
      const e = entradas.get(clave);
      // una solicitud en camino que empezó después del último cambio sirve para todos
      if (e?.enCurso && e.version === version) return e.enCurso;
      if (!forzar && e && e.version === version && e.cargadoEn > 0 && ahora() - e.cargadoEn < vigencia) return Promise.resolve();

      const mia: Entrada = { version, cargadoEn: 0, enCurso: null };
      mia.enCurso = pedir().then(
        () => {
          mia.enCurso = null;
          mia.cargadoEn = ahora();
        },
        (error: unknown) => {
          mia.enCurso = null;
          // una carga fallida no deja nada "vigente": la siguiente vuelve a pedir
          if (entradas.get(clave) === mia) entradas.delete(clave);
          throw error;
        },
      );
      entradas.set(clave, mia);
      return mia.enCurso;
    },
    caducar() {
      version++;
    },
    olvidar(clave) {
      const e = entradas.get(clave);
      if (e && !e.enCurso) entradas.delete(clave);
      else if (e) e.version = -1;
    },
  };
}

/**
 * Nombres de operaciones que solo LEEN. Todo lo demás se trata como un
 * cambio (ante la duda se recarga de más, nunca de menos).
 */
const SOLO_LEE = /^(listar|ventas$|cargar|obtener|buscar|resumen|comprasDe|ventasSinBoleto$|acta$|canales|proveedores|pedido$|notaDe|pedidosPendientes|haySesion|adminActual|alCambiar|fotosParaAjustar|movimientos|historial|disponible|conectada|logosDeMarca|hoyISO|rango$|validar|imprimir|conectar|desconectar)/;

export const esLectura = (nombre: string): boolean => SOLO_LEE.test(nombre);

/**
 * Envuelve los servicios para avisar cuando una operación que escribe
 * termina (bien o mal: si falló a medias, también hay que releer).
 */
export function conAvisoDeCambios<T extends Record<string, object>>(servicios: T, alCambiar: () => void): T {
  const envolver = <S extends object>(servicio: S): S =>
    new Proxy(servicio, {
      get(objetivo, nombre, receptor) {
        const valor = Reflect.get(objetivo, nombre, receptor) as unknown;
        if (typeof valor !== "function" || typeof nombre !== "string" || esLectura(nombre)) return valor;
        return (...args: unknown[]) => {
          const r = (valor as (...a: unknown[]) => unknown).apply(objetivo, args);
          if (r instanceof Promise) return r.finally(alCambiar);
          alCambiar();
          return r;
        };
      },
    });
  return Object.fromEntries(Object.entries(servicios).map(([k, v]) => [k, envolver(v)])) as T;
}
