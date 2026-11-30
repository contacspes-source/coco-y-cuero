/**
 * Editar precio de venta y costo, perfume por perfume, viendo la
 * ganancia al momento. Se guarda con el mismo guardar_perfume del
 * formulario (todo el perfume en una transacción), así que no hace falta
 * nada nuevo en la base. Un costo nuevo queda como un registro más en
 * costo_proveedor: el historial de costos no se pierde.
 * Pruebas en pruebas/precios-costos.test.ts.
 */
import type { Perfume, PerfumeEditable } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import { aEditable } from "./catalogo";
import type { ProblemaDeCampo } from "./errores";
import { semaforo, type Semaforo } from "./precios";
import { PRECIO_MAXIMO } from "./validacion";

/** Un renglón de la tabla: un tamaño de un perfume. */
export interface RenglonPrecio {
  presentacionId: number;
  perfumeId: number;
  marca: string;
  nombre: string;
  ml: number;
  imagenUrl: string | null;
  publicado: boolean;
  precio: number;
  costo: number | null;
}

export function renglonesDePrecio(perfumes: Perfume[]): RenglonPrecio[] {
  return [...perfumes]
    .sort((a, b) => `${a.marca} ${a.nombre}`.localeCompare(`${b.marca} ${b.nombre}`))
    .flatMap((p) =>
      [...p.presentaciones]
        .sort((a, b) => a.ml - b.ml)
        .map((pr) => ({
          presentacionId: pr.id,
          perfumeId: p.id,
          marca: p.marca,
          nombre: p.nombre,
          ml: pr.ml,
          imagenUrl: p.imagenUrl,
          publicado: p.publicado,
          precio: pr.precioVenta,
          costo: pr.costo,
        })),
    );
}

export type FiltroPrecio = "todos" | "sin-costo" | "bajo" | "editados";

export const FILTROS_PRECIO: Record<FiltroPrecio, string> = {
  todos: "Todos",
  "sin-costo": "Sin costo",
  bajo: "Ganancia baja",
  editados: "Con cambios",
};

/** Lo que escribiste y aún no guardas, por id de presentación. */
export type Ediciones = Map<number, { precio: number; costo: number | null }>;

/** Precio y costo que se ven en pantalla: lo editado o lo guardado. */
export function valoresDe(r: RenglonPrecio, ed: Ediciones): { precio: number; costo: number | null } {
  return ed.get(r.presentacionId) ?? { precio: r.precio, costo: r.costo };
}

export function semaforoDeRenglon(r: RenglonPrecio, ed: Ediciones): Semaforo {
  const v = valoresDe(r, ed);
  return semaforo(v.precio, v.costo);
}

export function filtrarRenglones(renglones: RenglonPrecio[], texto: string, filtro: FiltroPrecio, ed: Ediciones): RenglonPrecio[] {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  return renglones.filter((r) => {
    if (filtro === "editados" && !ed.has(r.presentacionId)) return false;
    if (filtro === "sin-costo" && valoresDe(r, ed).costo !== null) return false;
    if (filtro === "bajo" && !["bajo", "perdida"].includes(semaforoDeRenglon(r, ed))) return false;
    if (!palabras.length) return true;
    const pajar = sinAcentos(`${r.marca} ${r.nombre} ${r.ml}ml ${r.ml} ml`);
    return palabras.every((w) => pajar.includes(w));
  });
}

/** Lee lo escrito: "" en costo = sin costo. NaN si no es número. */
export function leerNumero(texto: string): number | null {
  const t = texto.trim().replace(/[$,\s]/g, "");
  if (t === "") return null;
  return Number(t);
}

export function validarPrecioCosto(precio: number | null, costo: number | null): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (precio === null || !Number.isFinite(precio) || precio <= 0) p.push({ campo: "precio", mensaje: "El precio debe ser mayor que cero." });
  else if (precio > PRECIO_MAXIMO) p.push({ campo: "precio", mensaje: "Ese precio parece un error de dedo." });
  if (costo !== null && (!Number.isFinite(costo) || costo <= 0)) p.push({ campo: "costo", mensaje: "El costo debe ser mayor que cero." });
  else if (costo !== null && precio !== null && Number.isFinite(precio) && precio > 0 && precio < costo) {
    p.push({ campo: "precio", mensaje: `Venderías con pérdida: cuesta $${costo.toLocaleString("es-MX")}.` });
  }
  return p;
}

/**
 * Registra (o quita) una edición. Si vuelves al valor guardado, deja de
 * contar como cambio. Un costo que ya existía no se puede borrar (la base
 * guarda historial): se trata como "sin cambio".
 */
export function editar(ed: Ediciones, r: RenglonPrecio, precio: number, costo: number | null): Ediciones {
  const nuevo = new Map(ed);
  const costoFinal = costo === null && r.costo !== null ? r.costo : costo;
  if (precio === r.precio && costoFinal === r.costo) nuevo.delete(r.presentacionId);
  else nuevo.set(r.presentacionId, { precio, costo: costoFinal });
  return nuevo;
}

/** Los perfumes que cambian, listos para guardar_perfume. */
export function perfumesEditados(perfumes: Perfume[], ed: Ediciones): PerfumeEditable[] {
  return perfumes
    .filter((p) => p.presentaciones.some((pr) => ed.has(pr.id)))
    .map((p) => {
      const e = aEditable(p);
      e.presentaciones = e.presentaciones.map((pr) => {
        const cambio = pr.id === undefined ? undefined : ed.get(pr.id);
        return cambio ? { ...pr, precioVenta: cambio.precio, costo: cambio.costo } : pr;
      });
      return e;
    });
}

/** Precio que deja cierto margen sobre el costo, redondeado a decenas hacia arriba. */
export function precioConMargen(costo: number, margen: number): number {
  return Math.ceil(costo / (1 - margen) / 10) * 10;
}
