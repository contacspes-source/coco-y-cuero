/**
 * Editar precio de venta y costo, perfume por perfume, viendo la
 * ganancia al momento. Se guarda con el mismo guardar_perfume del
 * formulario (todo el perfume en una transacción), así que no hace falta
 * nada nuevo en la base. Un costo nuevo queda como un registro más en
 * costo_proveedor: el historial de costos no se pierde.
 * Pruebas en pruebas/precios-costos.test.ts.
 */
import type { CambioDeExistencia, Perfume, PerfumeEditable, TipoPerfume } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import { aEditable } from "./catalogo";
import type { ProblemaDeCampo } from "./errores";
import { semaforo, type Semaforo } from "./precios";
import { esDeClase, esTester, type ClasePerfume } from "./tester";
import { PRECIO_MAXIMO } from "./validacion";

/** Un renglón de la tabla: un tamaño de un perfume. */
export interface RenglonPrecio {
  presentacionId: number;
  perfumeId: number;
  marca: string;
  nombre: string;
  tipo: TipoPerfume;
  ml: number;
  imagenUrl: string | null;
  publicado: boolean;
  precio: number;
  costo: number | null;
  /** piezas en existencia; null = sobre pedido */
  piezas: number | null;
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
          tipo: p.tipo,
          ml: pr.ml,
          imagenUrl: p.imagenUrl,
          publicado: p.publicado,
          precio: pr.precioVenta,
          costo: pr.costo,
          piezas: pr.existencia ?? null,
        })),
    );
}

export type FiltroPrecio = "todos" | "sin-costo" | "bajo" | "en-existencia" | "editados";

export const FILTROS_PRECIO: Record<FiltroPrecio, string> = {
  todos: "Todos",
  "sin-costo": "Sin costo",
  bajo: "Ganancia baja",
  "en-existencia": "En existencia",
  editados: "Con cambios",
};

/** Lo que escribiste y aún no guardas, por id de presentación. */
export interface ValoresPrecio {
  precio: number;
  costo: number | null;
  piezas: number | null;
}
export type Ediciones = Map<number, ValoresPrecio>;

/** Precio y costo que se ven en pantalla: lo editado o lo guardado. */
export function valoresDe(r: RenglonPrecio, ed: Ediciones): ValoresPrecio {
  return ed.get(r.presentacionId) ?? { precio: r.precio, costo: r.costo, piezas: r.piezas };
}

export function semaforoDeRenglon(r: RenglonPrecio, ed: Ediciones): Semaforo {
  const v = valoresDe(r, ed);
  return semaforo(v.precio, v.costo);
}

export function filtrarRenglones(renglones: RenglonPrecio[], texto: string, filtro: FiltroPrecio, ed: Ediciones, clase: ClasePerfume = "todos"): RenglonPrecio[] {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  return renglones.filter((r) => {
    if (!esDeClase(r.nombre, clase)) return false;
    if (filtro === "editados" && !ed.has(r.presentacionId)) return false;
    if (filtro === "sin-costo" && valoresDe(r, ed).costo !== null) return false;
    if (filtro === "bajo" && !["bajo", "perdida"].includes(semaforoDeRenglon(r, ed))) return false;
    if (filtro === "en-existencia" && !((valoresDe(r, ed).piezas ?? 0) > 0)) return false;
    if (!palabras.length) return true;
    const pajar = sinAcentos(`${r.marca} ${r.nombre} ${r.ml}ml ${r.ml} ml${esTester(r.nombre) ? " tester" : ""}`);
    return palabras.every((w) => pajar.includes(w));
  });
}

/** Lee lo escrito: "" en costo = sin costo. NaN si no es número. */
export function leerNumero(texto: string): number | null {
  const t = texto.trim().replace(/[$,\s]/g, "");
  if (t === "") return null;
  return Number(t);
}

export function validarPrecioCosto(precio: number | null, costo: number | null, piezas: number | null = null): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (piezas !== null && (!Number.isInteger(piezas) || piezas < 0 || piezas > 100_000)) p.push({ campo: "piezas", mensaje: "Las piezas son un número entero desde 0 (vacío = sobre pedido)." });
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
export function editar(ed: Ediciones, r: RenglonPrecio, precio: number, costo: number | null, piezas: number | null = r.piezas): Ediciones {
  const nuevo = new Map(ed);
  const costoFinal = costo === null && r.costo !== null ? r.costo : costo;
  if (precio === r.precio && costoFinal === r.costo && piezas === r.piezas) nuevo.delete(r.presentacionId);
  else nuevo.set(r.presentacionId, { precio, costo: costoFinal, piezas });
  return nuevo;
}

/** Los perfumes que cambian, listos para guardar_perfume. */
export function perfumesEditados(perfumes: Perfume[], ed: Ediciones): PerfumeEditable[] {
  const cambiaPrecio = (id: number, precio: number, costo: number | null) => {
    const e = ed.get(id);
    return !!e && (e.precio !== precio || e.costo !== costo);
  };
  return perfumes
    .filter((p) => p.presentaciones.some((pr) => cambiaPrecio(pr.id, pr.precioVenta, pr.costo)))
    .map((p) => {
      const e = aEditable(p);
      e.presentaciones = e.presentaciones.map((pr) => {
        const cambio = pr.id === undefined ? undefined : ed.get(pr.id);
        return cambio ? { ...pr, precioVenta: cambio.precio, costo: cambio.costo } : pr;
      });
      return e;
    });
}

/** Las piezas que cambian (para ajustar_existencias). */
export function existenciasEditadas(perfumes: Perfume[], ed: Ediciones): CambioDeExistencia[] {
  return perfumes.flatMap((p) =>
    p.presentaciones
      .filter((pr) => ed.has(pr.id) && ed.get(pr.id)!.piezas !== (pr.existencia ?? null))
      .map((pr) => ({ presentacionId: pr.id, piezas: ed.get(pr.id)!.piezas })),
  );
}

/** Texto corto de existencia para mostrar junto al perfume. */
export function textoExistencia(piezas: number | null | undefined): string {
  if (piezas === null || piezas === undefined) return "sobre pedido";
  if (piezas === 0) return "agotado";
  return piezas === 1 ? "1 en existencia" : `${piezas} en existencia`;
}

/** Precio que deja cierto margen sobre el costo, redondeado a decenas hacia arriba. */
export function precioConMargen(costo: number, margen: number): number {
  return Math.ceil(costo / (1 - margen) / 10) * 10;
}

/**
 * Precios de venta nuevos capturados en otra pantalla (p. ej. al registrar
 * una compra): solo los que cambian, listos para guardarPreciosYCostos.
 * El costo se deja como está en el catálogo.
 */
export function preciosNuevos(perfumes: Perfume[], cambios: { presentacionId: number; precio: number }[]): PerfumeEditable[] {
  const renglones = renglonesDePrecio(perfumes);
  let ed: Ediciones = new Map();
  for (const c of cambios) {
    const r = renglones.find((x) => x.presentacionId === c.presentacionId);
    if (!r || !Number.isFinite(c.precio) || c.precio === r.precio) continue;
    ed = editar(ed, r, c.precio, r.costo);
  }
  return ed.size ? perfumesEditados(perfumes, ed) : [];
}
