/**
 * Catálogo "para enseñar": lo que ve el cliente cuando Jorge le enseña la
 * pantalla. Solo perfume, foto y precio de venta: nunca costo, ganancia,
 * margen ni existencia. Todo puro (pruebas/modo-catalogo.test.ts).
 */
import type { Perfume } from "../../compartido/tipos";
import { filtrarPerfumes, FILTROS_INICIALES } from "./catalogo";

export type ModoCatalogo = "ensenar" | "costos";

/**
 * Se guarda en sessionStorage (no en localStorage) a propósito: cada vez
 * que abres el panel arranca en "para enseñar", y ver costos siempre es
 * algo que eliges tú. Mientras sigas en la misma pestaña se respeta lo que
 * elegiste (por ejemplo, al regresar de editar un perfume).
 */
export const CLAVE_MODO = "cyc-catalogo-modo";

interface Almacen {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
}

export function leerModo(almacen: Almacen | null): ModoCatalogo {
  try {
    return almacen?.getItem(CLAVE_MODO) === "costos" ? "costos" : "ensenar";
  } catch {
    return "ensenar"; // modo privado sin almacenamiento: lo seguro
  }
}

export function guardarModo(almacen: Almacen | null, modo: ModoCatalogo): void {
  try {
    almacen?.setItem(CLAVE_MODO, modo);
  } catch {
    /* sin almacenamiento: solo dura esta pantalla */
  }
}

/** Lo único que se le enseña al cliente de un perfume. */
export interface PerfumeParaCliente {
  id: number;
  marca: string;
  nombre: string;
  tipo: string;
  generoId: number;
  categoriaId: number;
  imagenUrl: string | null;
  descripcion: string | null;
  notas: number[];
  /** de menor a mayor tamaño, sin costo ni existencia */
  precios: { ml: number; precio: number }[];
}

export function paraCliente(p: Perfume): PerfumeParaCliente {
  return {
    id: p.id,
    marca: p.marca,
    nombre: p.nombre,
    tipo: p.tipo,
    generoId: p.generoId,
    categoriaId: p.categoriaId,
    imagenUrl: p.imagenUrl,
    descripcion: p.descripcion,
    notas: [...p.notas],
    precios: [...p.presentaciones]
      .sort((a, b) => a.ml - b.ml)
      .map((x) => ({ ml: x.ml, precio: x.precioVenta })),
  };
}

export interface FiltrosEnsenar {
  texto: string;
  generoId: number | null;
  categoriaId: number | null;
}

export const FILTROS_ENSENAR: FiltrosEnsenar = { texto: "", generoId: null, categoriaId: null };

/** Solo lo que está a la venta y tiene precio, ya sin datos internos. */
export function catalogoParaEnsenar(perfumes: Perfume[], f: FiltrosEnsenar): PerfumeParaCliente[] {
  return filtrarPerfumes(perfumes, { ...FILTROS_INICIALES, ...f, estado: "publicados", alerta: "todas" })
    .filter((p) => p.presentaciones.length > 0)
    .map(paraCliente);
}

/** "desde $1,250" para la tarjeta; null si no tiene precio. */
export function precioDesde(p: PerfumeParaCliente): number | null {
  return p.precios.length ? Math.min(...p.precios.map((x) => x.precio)) : null;
}
