/**
 * Vitrina: la pantallita del tianguis que va pasando los perfumes como
 * publicidad, y los códigos QR para que la gente entre al sitio.
 *
 * Aquí solo va lo puro (qué perfumes salen, en qué orden y con qué
 * precios); la pantalla vive en presentacion/vistas/vitrina.ts.
 * Pruebas en pruebas/vitrina-panel.test.ts.
 */
import type { DatosDecants, Opcion, Perfume, TipoPerfume } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import { frascoAbierto, precioDecant, tamanosActivos } from "./decants";

/** Qué perfumes pasan en la pantalla. */
export type FiltroVitrina = "todos" | "decants" | "elegidos";

export interface PreferenciasVitrina {
  filtro: FiltroVitrina;
  /** ids de perfumes cuando filtro = "elegidos" */
  elegidos: number[];
  /** segundos que dura cada perfume */
  segundos: number;
  precios: boolean;
  revolver: boolean;
  qr: boolean;
}

export const SEGUNDOS_VITRINA = [5, 8, 12, 20] as const;

export const PREFERENCIAS_VITRINA: PreferenciasVitrina = {
  filtro: "todos",
  elegidos: [],
  segundos: 8,
  precios: true,
  revolver: true,
  qr: true,
};

/** Lee lo guardado en el aparato sin confiar en su forma. */
export function leerPreferenciasVitrina(crudo: unknown): PreferenciasVitrina {
  const p = { ...PREFERENCIAS_VITRINA };
  if (!crudo || typeof crudo !== "object") return p;
  const o = crudo as Record<string, unknown>;
  if (o.filtro === "todos" || o.filtro === "decants" || o.filtro === "elegidos") p.filtro = o.filtro;
  if (Array.isArray(o.elegidos)) p.elegidos = o.elegidos.filter((x): x is number => Number.isInteger(x) && (x as number) > 0);
  if (typeof o.segundos === "number" && o.segundos >= 3 && o.segundos <= 120) p.segundos = Math.round(o.segundos);
  for (const k of ["precios", "revolver", "qr"] as const) if (typeof o[k] === "boolean") p[k] = o[k] as boolean;
  return p;
}

export interface PrecioEnVitrina {
  ml: number;
  precio: number;
}

export interface DiapositivaVitrina {
  perfumeId: number;
  marca: string;
  nombre: string;
  tipo: TipoPerfume;
  categoria: string;
  imagenUrl: string;
  /** precios de decants (solo si hay frasco abierto que alcance) */
  decants: PrecioEnVitrina[];
  /** la botella más grande que vendes, o null si no tiene precio */
  frasco: PrecioEnVitrina | null;
}

/** Decants que puedes vender ahora de ese perfume, con su precio. */
export function decantsDisponibles(p: Perfume, datos: DatosDecants): PrecioEnVitrina[] {
  for (const pres of p.presentaciones) {
    const f = frascoAbierto(datos, pres.id);
    if (!f) continue;
    return tamanosActivos(datos)
      .filter((t) => f.sinMedir || f.mlRestante + 1e-9 >= t.ml)
      .map((t) => ({ ml: t.ml, precio: precioDecant(datos, { perfumeId: p.id, precio: pres.precioVenta, ml: pres.ml }, t.ml).precio }))
      .filter((x) => x.precio > 0);
  }
  return [];
}

function frascoDe(p: Perfume): PrecioEnVitrina | null {
  const conPrecio = p.presentaciones.filter((x) => x.precioVenta > 0);
  if (!conPrecio.length) return null;
  const mayor = conPrecio.reduce((a, b) => (b.ml > a.ml ? b : a));
  return { ml: mayor.ml, precio: mayor.precioVenta };
}

/**
 * Los perfumes que pueden salir en la vitrina: con foto y publicados en
 * el sitio, o que tengan un frasco abierto (los de tu colección no se
 * publican pero sí se venden en decants).
 */
export function candidatosVitrina(perfumes: Perfume[], datos: DatosDecants, categorias: Opcion[] = []): DiapositivaVitrina[] {
  const nombreCat = new Map(categorias.map((c) => [c.id, c.nombre]));
  const salida: DiapositivaVitrina[] = [];
  for (const p of perfumes) {
    if (!p.imagenUrl) continue;
    const decants = decantsDisponibles(p, datos);
    if (!p.publicado && !decants.length) continue;
    salida.push({
      perfumeId: p.id,
      marca: p.marca,
      nombre: p.nombre,
      tipo: p.tipo,
      categoria: nombreCat.get(p.categoriaId) ?? "",
      imagenUrl: p.imagenUrl,
      decants,
      frasco: p.publicado ? frascoDe(p) : null,
    });
  }
  return salida.sort((a, b) => a.marca.localeCompare(b.marca, "es") || a.nombre.localeCompare(b.nombre, "es"));
}

/** Aplica el filtro elegido. Si "elegidos" queda vacío, pasan todos. */
export function filtrarVitrina(candidatos: DiapositivaVitrina[], pref: Pick<PreferenciasVitrina, "filtro" | "elegidos">): DiapositivaVitrina[] {
  if (pref.filtro === "decants") return candidatos.filter((c) => c.decants.length > 0);
  if (pref.filtro === "elegidos") {
    const set = new Set(pref.elegidos);
    const elegidos = candidatos.filter((c) => set.has(c.perfumeId));
    return elegidos.length ? elegidos : candidatos;
  }
  return candidatos;
}

/** Generador repetible (mismo orden con la misma semilla, para probarlo). */
function azar(semilla: number): () => number {
  let s = semilla >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * Revuelve sin que dos perfumes de la misma marca queden juntos cuando
 * se puede (se ve más variado: un Lattafa, un Dior, un Armaf…).
 */
export function revolverVitrina<T extends { marca: string }>(lista: readonly T[], semilla: number): T[] {
  const r = azar(semilla);
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  for (let i = 1; i < a.length; i++) {
    if (a[i]!.marca !== a[i - 1]!.marca) continue;
    const k = a.findIndex((x, n) => n > i && x.marca !== a[i - 1]!.marca);
    if (k > i) [a[i], a[k]] = [a[k]!, a[i]!];
  }
  return a;
}

/** La lista final en el orden en que pasa. */
export function ordenVitrina(candidatos: DiapositivaVitrina[], pref: PreferenciasVitrina, semilla: number): DiapositivaVitrina[] {
  const lista = filtrarVitrina(candidatos, pref);
  return pref.revolver ? revolverVitrina(lista, semilla) : lista;
}

// ------------------------------------------------------------ lista de precios de decants

export interface PrecioDeDecants {
  perfumeId: number;
  marca: string;
  nombre: string;
  imagenUrl: string | null;
  decants: PrecioEnVitrina[];
  /** ml que quedan en el frasco; null si es de tu colección sin medir */
  quedan: number | null;
}

/**
 * Lo que se puede vender hoy en decants, con su precio, para consultarlo
 * rápido (p. ej. cuando atiende alguien más). Busca por marca o nombre
 * sin importar acentos.
 */
export function listaPreciosDecants(perfumes: Perfume[], datos: DatosDecants, texto = ""): PrecioDeDecants[] {
  const q = sinAcentos(texto.trim());
  const filas: PrecioDeDecants[] = [];
  for (const p of perfumes) {
    const decants = decantsDisponibles(p, datos);
    if (!decants.length) continue;
    if (q && !q.split(/\s+/).every((t) => sinAcentos(`${p.marca} ${p.nombre}`).includes(t))) continue;
    const f = p.presentaciones.map((x) => frascoAbierto(datos, x.id)).find(Boolean)!;
    filas.push({ perfumeId: p.id, marca: p.marca, nombre: p.nombre, imagenUrl: p.imagenUrl, decants, quedan: f.sinMedir ? null : f.mlRestante });
  }
  return filas.sort((a, b) => a.marca.localeCompare(b.marca, "es") || a.nombre.localeCompare(b.nombre, "es"));
}

// ------------------------------------------------------------ QR

export const SITIO = "https://cocoycuero.com";
export const WHATSAPP = "525654454067";
export const INSTAGRAM = "https://instagram.com/cocoycuero";
export const FACEBOOK = "https://facebook.com/cocoycuero";

export type DestinoQr = "sitio" | "whatsapp" | "instagram" | "facebook";

/** Orden de los 4 códigos en la tarjeta "Los 4 juntos". */
export const DESTINOS_TARJETA: readonly DestinoQr[] = ["sitio", "whatsapp", "instagram", "facebook"];

export interface DatosQr {
  url: string;
  titulo: string;
  /** lo que se lee debajo del código */
  texto: string;
  /** nombre corto para la tarjeta con los 4 códigos */
  corto: string;
}

/**
 * En la tarjeta con los 4 códigos, WhatsApp va sin mensaje escrito: el
 * código sale más sencillo y se lee mejor ya impreso y chico.
 */
export function urlTarjeta(destino: DestinoQr): string {
  return destino === "whatsapp" ? `https://wa.me/${WHATSAPP}` : datosQr(destino).url;
}

export function datosQr(destino: DestinoQr): DatosQr {
  if (destino === "whatsapp") {
    return {
      url: `https://wa.me/${WHATSAPP}?text=${encodeURIComponent("Hola, los vi en el tianguis y quiero información de sus perfumes")}`,
      titulo: "Escríbenos por WhatsApp",
      texto: "565 445 4067",
      corto: "WhatsApp",
    };
  }
  if (destino === "instagram") return { url: INSTAGRAM, titulo: "Síguenos en Instagram", texto: "@cocoycuero", corto: "Instagram" };
  if (destino === "facebook") return { url: FACEBOOK, titulo: "Síguenos en Facebook", texto: "/cocoycuero", corto: "Facebook" };
  return { url: SITIO, titulo: "Ve todo el catálogo", texto: "cocoycuero.com", corto: "Catálogo" };
}
