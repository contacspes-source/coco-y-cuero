/**
 * Reglas del catálogo público. Funciones puras, sin DOM ni red
 * (pruebas/sitio.test.ts).
 *
 * Jerarquía de navegación: género → categoría, y encima de eso,
 * filtros por aroma (ver aromas.ts) y búsqueda libre. "Más filtros"
 * agrega presentación (estuches), rango de precio, concentración y marca.
 */
import { EXTRA_POR_OMISION, precioSugeridoDecant } from "../../compartido/decants";
import type { ClaveCategoria, PerfumePublico } from "../../compartido/tipos";
import { capitalizar, sinAcentos, slug } from "../../compartido/texto";
import {
  AROMA_ANTERIOR,
  clasificar,
  FAMILIAS,
  familiaPorClave,
  familiaPrincipal,
  familiasDe,
  MINIMO_SUBFAMILIA,
  palabrasDeAroma,
  SENSACIONES,
} from "./aromas";
import { ingredientesDe } from "./ingredientes";

export const GENEROS = [
  { clave: "caballero", nombre: "Caballero" },
  { clave: "dama", nombre: "Dama" },
  { clave: "unisex", nombre: "Unisex" },
] as const;

export const CATEGORIAS: readonly { clave: ClaveCategoria; nombre: string; singular: string }[] = [
  { clave: "arabes", nombre: "Árabes", singular: "Árabe" },
  { clave: "nicho", nombre: "Nicho", singular: "Nicho" },
  { clave: "disenador", nombre: "Diseñador", singular: "Diseñador" },
];

/**
 * Estuche de regalo, el perfume solo o body mist. El estuche se deduce
 * del nombre ("… Estuche 3 piezas"); el body mist, de su tipo.
 */
export const PRESENTACIONES = [
  { clave: "estuches", nombre: "Estuches de regalo", corto: "Estuches" },
  { clave: "frascos", nombre: "Solo el perfume", corto: "Solo perfume" },
  { clave: "body-mist", nombre: "Body mist", corto: "Body mist" },
] as const;

/** Rangos de precio sobre el precio de cualquiera de sus presentaciones. */
export const RANGOS_PRECIO = [
  { clave: "hasta-1000", nombre: "Hasta $999", corto: "Hasta $999", min: 0, max: 1000 },
  { clave: "1000-2000", nombre: "$1,000 a $1,999", corto: "$1,000–1,999", min: 1000, max: 2000 },
  { clave: "2000-3000", nombre: "$2,000 a $2,999", corto: "$2,000–2,999", min: 2000, max: 3000 },
  { clave: "3000-mas", nombre: "$3,000 o más", corto: "$3,000 o más", min: 3000, max: Number.POSITIVE_INFINITY },
] as const;

/** Concentraciones, de la más ligera a la más intensa. */
export const CONCENTRACIONES = [
  { clave: "colonia", tipo: "Colonia", nombre: "Eau de Cologne", corto: "Colonia" },
  { clave: "edt", tipo: "EDT", nombre: "Eau de Toilette", corto: "EDT" },
  { clave: "edp", tipo: "EDP", nombre: "Eau de Parfum", corto: "EDP" },
  { clave: "parfum", tipo: "Parfum", nombre: "Parfum", corto: "Parfum" },
  { clave: "extrait", tipo: "Extrait", nombre: "Extrait de Parfum", corto: "Extrait" },
] as const;

export type Orden = "recomendados" | "precio-menor" | "precio-mayor" | "nombre";

export interface Filtros {
  genero: string | null;
  categoria: ClaveCategoria | null;
  /** claves de FAMILIAS; varias se combinan con "o" */
  aromas: string[];
  /** subfamilia: afina la familia elegida ("vainilla") */
  subfamilia: string | null;
  /** segunda familia que también debe tener ("floral" con "frutal") */
  con: string | null;
  /** clave de SENSACIONES */
  sensacion: string | null;
  texto: string;
  orden: Orden;
  /** "estuches" | "frascos" | "body-mist" */
  presentacion: string | null;
  /** clave de RANGOS_PRECIO */
  precio: string | null;
  /** claves de CONCENTRACIONES; se combinan con "o" */
  tipos: string[];
  /** slug de la marca, p. ej. "paco-rabanne" */
  marca: string | null;
  /** solo lo que hay en existencia (entrega inmediata) */
  disponible: boolean;
  /** solo perfumes con decant listo (frasco abierto) */
  decants: boolean;
}

export const SIN_FILTROS: Filtros = {
  genero: null,
  categoria: null,
  aromas: [],
  subfamilia: null,
  con: null,
  sensacion: null,
  texto: "",
  orden: "recomendados",
  presentacion: null,
  precio: null,
  tipos: [],
  marca: null,
  disponible: false,
  decants: false,
};

/** Grupos que se pueden ignorar al contar (para mostrar "Estuches (12)"). */
type Grupo = "genero" | "categoria" | "aromas" | "sensacion" | "presentacion" | "precio" | "tipos" | "marca" | "disponible";

// ------------------------------------------------------------------
// Existencia: lo que Jorge tiene en mano (se registra en el panel)
// ------------------------------------------------------------------

export type Disponibilidad = "disponible" | "ultimas" | "agotado" | "sobre-pedido";

/** null o sin dato = no se lleva inventario de ese tamaño: se pide al proveedor. */
export function disponibilidad(piezas: number | null | undefined): Disponibilidad {
  if (piezas === null || piezas === undefined) return "sobre-pedido";
  if (piezas <= 0) return "agotado";
  return piezas <= 2 ? "ultimas" : "disponible";
}

/** ¿Tiene al menos un tamaño en existencia? */
export function hayExistencia(p: PerfumePublico): boolean {
  return p.presentaciones.some((x) => (x.piezas ?? 0) > 0);
}

/** Letrero de la tarjeta: solo si hay algo en mano. */
export function letreroExistencia(p: PerfumePublico): string | null {
  const total = p.presentaciones.reduce((s, x) => s + Math.max(0, x.piezas ?? 0), 0);
  if (total <= 0) return null;
  return total <= 2 ? (total === 1 ? "Última pieza" : "Últimas 2 piezas") : "Disponible ya";
}

/** Texto bajo los botones del detalle, según el tamaño elegido. */
export function textoDisponibilidad(piezas: number | null | undefined): string {
  switch (disponibilidad(piezas)) {
    case "disponible":
      return "Disponible para entrega inmediata.";
    case "ultimas":
      return piezas === 1 ? "¡Última pieza! Disponible para entrega inmediata." : `¡Últimas ${piezas} piezas! Disponible para entrega inmediata.`;
    case "agotado":
      return "Agotado por ahora. Lo pedimos para ti: te confirmamos tiempo de entrega antes de cobrarte.";
    default:
      return "Sobre pedido. Te confirmamos disponibilidad antes de cobrarte.";
  }
}

// ------------------------------------------------------------------
// Decants: el perfume original en atomizador de 5 o 10 ml
// ------------------------------------------------------------------

/**
 * Tamaños de decant y sus pesos extra (regla de Jorge): precio del
 * frasco ÷ sus ml × ml del decant, + $10 por decant, redondeado a decenas. Es la misma cuenta que el panel (panel/negocio/decants.ts).
 */
export const DECANTS = [
  { ml: 5, extra: EXTRA_POR_OMISION },
  { ml: 10, extra: EXTRA_POR_OMISION },
] as const;

export interface PrecioDecant {
  ml: number;
  precio: number;
}

/**
 * Precios de decant de un perfume, sacados del frasco más grande (el que
 * sale más barato por ml). Body mist y estuches no se venden en decant.
 */
export function preciosDecant(p: PerfumePublico): PrecioDecant[] {
  // oculto (colección): la base manda el precio, no hay botella de donde sacarlo
  if (p.soloDecant) return (p.decantPrecios ?? []).filter((d) => d.ml > 0 && d.precio > 0);
  if (esBodyMist(p) || esEstuche(p)) return [];
  const frascos = p.presentaciones.filter((x) => x.ml > 0 && x.precio > 0);
  if (!frascos.length) return [];
  const base = frascos.reduce((a, b) => (b.ml > a.ml || (b.ml === a.ml && b.precio < a.precio) ? b : a));
  return DECANTS.filter((d) => base.ml > d.ml).map((d) => ({
    ml: d.ml,
    precio: precioSugeridoDecant(base.precio, base.ml, d.ml, d.extra),
  }));
}

/**
 * ¿Hay decant listo? Sale del panel → Decants: un frasco abierto con
 * ml suficientes. Sin dato (respaldo o base vieja) cuenta como que no.
 */
export function hayDecantListo(p: PerfumePublico): boolean {
  return (p.decants?.length ?? 0) > 0 && preciosDecant(p).length > 0;
}

/** ¿El catálogo trae el dato de decants? (si no, el filtro no se muestra) */
export function sabeDecants(perfumes: PerfumePublico[]): boolean {
  return perfumes.some((p) => Array.isArray(p.decants));
}

/** ¿Ese tamaño de decant se puede servir hoy? null = no se sabe. */
export function decantListo(p: PerfumePublico, ml: number): boolean | null {
  if (!Array.isArray(p.decants)) return null;
  return p.decants.includes(ml);
}

export function mensajeWhatsAppDecant(p: PerfumePublico, ml: number): string {
  return `Hola, me interesa un decant de ${ml} ml de ${p.nombre} de ${p.marca}. ¿Lo tienen?`;
}

export function esEstuche(p: PerfumePublico): boolean {
  return /\bestuche\b/i.test(sinAcentos(p.nombre));
}

export function esBodyMist(p: Pick<PerfumePublico, "tipo">): boolean {
  return p.tipo === "Body mist";
}

/** A qué opción de "Presentación" pertenece. */
export function presentacionDe(p: PerfumePublico): (typeof PRESENTACIONES)[number]["clave"] {
  if (esBodyMist(p)) return "body-mist";
  return esEstuche(p) ? "estuches" : "frascos";
}

export function claveDeMarca(marca: string): string {
  return slug(marca);
}

export function claveDeTipo(tipo: string): string {
  return CONCENTRACIONES.find((c) => c.tipo === tipo)?.clave ?? slug(tipo);
}

export function enRango(p: PerfumePublico, clave: string): boolean {
  const r = RANGOS_PRECIO.find((x) => x.clave === clave);
  if (!r) return true;
  const precios = p.soloDecant ? preciosDecant(p) : p.presentaciones;
  return precios.some((x) => x.precio >= r.min && x.precio < r.max);
}

/** Marcas del catálogo, de la A a la Z, con su clave para la URL. */
export function marcasDe(perfumes: PerfumePublico[]): { clave: string; nombre: string }[] {
  const m = new Map<string, string>();
  for (const p of perfumes) m.set(claveDeMarca(p.marca), p.marca);
  return [...m].map(([clave, nombre]) => ({ clave, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export function precioDesde(p: PerfumePublico): number | null {
  if (p.soloDecant) {
    const d = preciosDecant(p);
    return d.length ? Math.min(...d.map((x) => x.precio)) : null;
  }
  return p.presentaciones.length ? Math.min(...p.presentaciones.map((x) => x.precio)) : null;
}

export function textoNotas(p: PerfumePublico): string {
  return p.notas.map((n) => n.nota).slice(0, 4).map((n, i) => (i === 0 ? capitalizar(n) : n)).join(", ");
}

export function mensajeWhatsApp(p: PerfumePublico): string {
  const ml = p.presentaciones.map((x) => `${x.ml} ml`).join(" o ");
  return `Hola, me interesa ${p.nombre} de ${p.marca}${ml ? ` (${ml})` : ""}. ¿Lo tienen disponible?`;
}

// ------------------------------------------------------------------
// Filtrar, contar y ordenar
// ------------------------------------------------------------------

function coincideTexto(p: PerfumePublico, texto: string): boolean {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return true;
  const pajar = sinAcentos(`${p.marca} ${p.nombre} ${p.tipo} ${palabrasDeAroma(p)}`);
  return palabras.every((w) => pajar.includes(w));
}

/**
 * Varias familias se combinan con "o": floral o dulce muestra ambos.
 * La subfamilia y la segunda familia, en cambio, restan (con "y").
 */
function coincideAroma(p: PerfumePublico, f: Pick<Filtros, "aromas" | "subfamilia" | "con">): boolean {
  const propias = familiasDe(p);
  if (f.aromas.length && !f.aromas.some((a) => propias.includes(a))) return false;
  if (f.subfamilia && !clasificar(p).subfamilias.includes(f.subfamilia)) return false;
  return !f.con || propias.includes(f.con);
}

/** Aplica todos los filtros menos el grupo que se pida ignorar (para contar). */
function pasa(p: PerfumePublico, f: Filtros, ignorar: Grupo | null = null): boolean {
  if (ignorar !== "genero" && f.genero && p.genero !== f.genero) return false;
  if (ignorar !== "categoria" && f.categoria && p.categoria !== f.categoria) return false;
  if (ignorar !== "aromas" && !coincideAroma(p, f)) return false;
  if (ignorar !== "sensacion" && f.sensacion && !clasificar(p).sensaciones.includes(f.sensacion)) return false;
  if (ignorar !== "presentacion" && f.presentacion && presentacionDe(p) !== f.presentacion) return false;
  if (ignorar !== "precio" && f.precio && !enRango(p, f.precio)) return false;
  if (ignorar !== "tipos" && f.tipos.length && !f.tipos.includes(claveDeTipo(p.tipo))) return false;
  if (ignorar !== "marca" && f.marca && claveDeMarca(p.marca) !== f.marca) return false;
  if (ignorar !== "disponible" && f.disponible && !hayExistencia(p)) return false;
  if (ignorar !== "disponible" && f.decants && !hayDecantListo(p)) return false;
  // los de colección (solo decant) salen únicamente en "Decant listo"
  if (ignorar !== "disponible" && p.soloDecant && !f.decants) return false;
  return coincideTexto(p, f.texto);
}

export function filtrar(perfumes: PerfumePublico[], f: Filtros): PerfumePublico[] {
  const visibles = perfumes.filter((p) => pasa(p, f));
  const nombre = (p: PerfumePublico) => sinAcentos(`${p.marca} ${p.nombre}`);
  const precio = (p: PerfumePublico) => precioDesde(p) ?? Number.POSITIVE_INFINITY;
  switch (f.orden) {
    case "precio-menor":
      return visibles.sort((a, b) => precio(a) - precio(b) || nombre(a).localeCompare(nombre(b)));
    case "precio-mayor":
      return visibles.sort((a, b) => precio(b) - precio(a) || nombre(a).localeCompare(nombre(b)));
    case "nombre":
      return visibles.sort((a, b) => nombre(a).localeCompare(nombre(b)));
    default: {
      // al elegir una familia, primero los perfumes que la tienen como principal
      if (!f.aromas.length) return visibles;
      const suya = (p: PerfumePublico) => (f.aromas.includes(familiaPrincipal(p) ?? "") ? 0 : 1);
      return visibles.sort((a, b) => suya(a) - suya(b));
    }
  }
}

/**
 * Conteos de la sección «Encuentra tu aroma» para una familia: cuántos
 * perfumes quedarían al afinar con cada subfamilia o combinar con otra
 * familia, con los demás filtros puestos.
 */
export function opcionesDeFamilia(perfumes: PerfumePublico[], f: Filtros, clave: string, cuantasCombinaciones = 4) {
  const cuantos = (x: Partial<Filtros>) => perfumes.filter((p) => pasa(p, { ...f, aromas: [clave], ...x })).length;
  const enCatalogo = (sub: string) => perfumes.filter((p) => !p.soloDecant && clasificar(p).subfamilias.includes(sub)).length;
  const subfamilias = (familiaPorClave(clave)?.subfamilias ?? [])
    .filter((s) => f.subfamilia === s.clave || enCatalogo(s.clave) >= MINIMO_SUBFAMILIA)
    .map((s) => ({ clave: s.clave, nombre: s.nombre, n: cuantos({ subfamilia: s.clave }) }));
  const todas = FAMILIAS.filter((x) => x.clave !== clave)
    .map((x) => ({ clave: x.clave, nombre: x.nombre, n: cuantos({ con: x.clave }) }))
    .sort((a, b) => b.n - a.n);
  const combinaciones = todas.filter((x, i) => (i < cuantasCombinaciones && x.n > 0) || x.clave === f.con);
  return { subfamilias, combinaciones, n: cuantos({}) };
}

/**
 * Cuántos perfumes habría en cada opción si se eligiera, respetando
 * los demás filtros. Sirve para mostrar "Nicho (0)" y desactivarlo.
 */
export function conteos(perfumes: PerfumePublico[], f: Filtros) {
  const contar = (ignorar: Grupo, condicion: (p: PerfumePublico) => boolean) =>
    perfumes.filter((p) => pasa(p, f, ignorar) && condicion(p)).length;
  return {
    generos: Object.fromEntries([
      ["todos", contar("genero", () => true)],
      ...GENEROS.map((g) => [g.clave, contar("genero", (p) => p.genero === g.clave)]),
    ]) as Record<string, number>,
    categorias: Object.fromEntries([
      ["todas", contar("categoria", () => true)],
      ...CATEGORIAS.map((c) => [c.clave, contar("categoria", (p) => p.categoria === c.clave)]),
    ]) as Record<string, number>,
    aromas: Object.fromEntries(
      FAMILIAS.map((a) => [a.clave, contar("aromas", (p) => familiasDe(p).includes(a.clave))]),
    ) as Record<string, number>,
    sensaciones: Object.fromEntries(
      SENSACIONES.map((s) => [s.clave, contar("sensacion", (p) => clasificar(p).sensaciones.includes(s.clave))]),
    ) as Record<string, number>,
    presentaciones: Object.fromEntries(
      PRESENTACIONES.map((x) => [x.clave, contar("presentacion", (p) => presentacionDe(p) === x.clave)]),
    ) as Record<string, number>,
    precios: Object.fromEntries(RANGOS_PRECIO.map((r) => [r.clave, contar("precio", (p) => enRango(p, r.clave))])) as Record<
      string,
      number
    >,
    tipos: Object.fromEntries(CONCENTRACIONES.map((c) => [c.clave, contar("tipos", (p) => claveDeTipo(p.tipo) === c.clave)])) as Record<
      string,
      number
    >,
    marcas: Object.fromEntries(
      marcasDe(perfumes).map((m) => [m.clave, contar("marca", (p) => claveDeMarca(p.marca) === m.clave)]),
    ) as Record<string, number>,
    disponibles: contar("disponible", hayExistencia),
    /** con frasco abierto para decants */
    decantsListos: contar("disponible", hayDecantListo),
    /** con los demás filtros, haya o no existencia (para "Todo el catálogo") */
    todoElCatalogo: contar("disponible", (p) => !p.soloDecant),
  };
}

/** Cuántos de "Más filtros" están puestos (para el letrero del botón). */
export function cuantosExtra(f: Filtros): number {
  return (f.presentacion ? 1 : 0) + (f.precio ? 1 : 0) + f.tipos.length + (f.marca ? 1 : 0);
}

export function hayFiltros(f: Filtros): boolean {
  return Boolean(f.genero || f.categoria || f.aromas.length || f.subfamilia || f.con || f.sensacion || f.texto.trim() || cuantosExtra(f) || f.disponible || f.decants);
}

// ------------------------------------------------------------------
// Filtros en la URL: un anuncio puede llevar directo a "dama · árabes"
// ------------------------------------------------------------------

const ORDENES: Orden[] = ["recomendados", "precio-menor", "precio-mayor", "nombre"];

export function leerFiltros(busqueda: string): Filtros {
  const q = new URLSearchParams(busqueda);
  const genero = q.get("genero");
  const categoria = q.get("categoria");
  const orden = q.get("orden") as Orden | null;
  // "familia" es de ahora; "aroma" es el de los enlaces ya compartidos (cinco familias)
  const familias = [
    ...(q.get("familia") ?? "").split(","),
    ...(q.get("aroma") ?? "").split(",").flatMap((a) => (Object.hasOwn(AROMA_ANTERIOR, a) ? AROMA_ANTERIOR[a]! : [])),
  ];
  const aromas = FAMILIAS.map((a) => a.clave).filter((a) => familias.includes(a));
  const subfamilia = q.get("subfamilia");
  const con = q.get("con");
  const sensacion = q.get("sensacion");
  const presentacion = q.get("presentacion");
  const precio = q.get("precio");
  const tipos: string[] = CONCENTRACIONES.map((c) => c.clave);
  const marca = q.get("marca");
  return {
    genero: GENEROS.some((g) => g.clave === genero) ? genero : null,
    categoria: CATEGORIAS.some((c) => c.clave === categoria) ? (categoria as ClaveCategoria) : null,
    aromas,
    // afinar y combinar solo tienen sentido sobre una familia
    subfamilia: aromas.length === 1 && familiaPorClave(aromas[0])?.subfamilias.some((s) => s.clave === subfamilia) ? subfamilia : null,
    con: aromas.length === 1 && con !== aromas[0] && familiaPorClave(con) ? con : null,
    sensacion: SENSACIONES.some((s) => s.clave === sensacion) ? sensacion : null,
    texto: (q.get("q") ?? "").slice(0, 80),
    orden: orden && ORDENES.includes(orden) ? orden : "recomendados",
    presentacion: PRESENTACIONES.some((x) => x.clave === presentacion) ? presentacion : null,
    precio: RANGOS_PRECIO.some((r) => r.clave === precio) ? precio : null,
    tipos: [...new Set((q.get("tipo") ?? "").split(",").filter((t) => tipos.includes(t)))],
    // la marca se valida contra el catálogo al pintar; aquí solo la forma
    marca: marca && /^[a-z0-9-]{1,60}$/.test(marca) ? marca : null,
    disponible: q.get("disponible") === "1",
    decants: q.get("decants") === "1",
  };
}

/** Solo escribe lo que no es el valor por omisión, para URLs cortas. */
export function escribirFiltros(f: Filtros): string {
  const q = new URLSearchParams();
  if (f.genero) q.set("genero", f.genero);
  if (f.categoria) q.set("categoria", f.categoria);
  if (f.aromas.length) q.set("familia", f.aromas.join(","));
  if (f.subfamilia) q.set("subfamilia", f.subfamilia);
  if (f.con) q.set("con", f.con);
  if (f.sensacion) q.set("sensacion", f.sensacion);
  if (f.presentacion) q.set("presentacion", f.presentacion);
  if (f.precio) q.set("precio", f.precio);
  if (f.tipos.length) q.set("tipo", f.tipos.join(","));
  if (f.marca) q.set("marca", f.marca);
  if (f.disponible) q.set("disponible", "1");
  if (f.decants) q.set("decants", "1");
  if (f.texto.trim()) q.set("q", f.texto.trim());
  if (f.orden !== "recomendados") q.set("orden", f.orden);
  const s = q.toString();
  return s ? `?${s}` : "";
}

// ------------------------------------------------------------------
// Detalle del perfume
// ------------------------------------------------------------------

export const TIPO_LARGO: Record<string, string> = {
  EDT: "Eau de Toilette",
  EDP: "Eau de Parfum",
  Parfum: "Parfum",
  Extrait: "Extrait de Parfum",
  Colonia: "Eau de Cologne",
  "Body mist": "Body mist",
};

const PARA: Record<string, string> = { caballero: "para caballero", dama: "para dama", unisex: "unisex" };
const ADJETIVO: Record<ClaveCategoria, string> = { arabes: "árabe", nicho: "de nicho", disenador: "de diseñador" };

/**
 * La descripción que escribiste en el panel; si no hay, una frase
 * armada con sus datos reales (nunca se inventan notas).
 */
export function descripcionDe(p: PerfumePublico): string {
  if (p.descripcion) return p.descripcion;
  const base = `${TIPO_LARGO[p.tipo] ?? "Perfume"} ${ADJETIVO[p.categoria] ?? ""} ${PARA[p.genero] ?? ""} de ${p.marca}`
    .replace(/\s+/g, " ")
    .trim();
  const notas = p.notas.map((n) => n.nota);
  if (notas.length === 0) return `${capitalizar(base)}.`;
  const lista = notas.length === 1 ? notas[0] : `${notas.slice(0, -1).join(", ")} y ${notas.at(-1)}`;
  return `${capitalizar(base)}, con notas de ${lista}.`;
}

/**
 * Perfumes parecidos para "También te puede gustar": mismo género
 * (o unisex) y que compartan familias; desempata la categoría y el
 * precio más cercano.
 */
export function similares(p: PerfumePublico, todos: PerfumePublico[], cuantos = 4): PerfumePublico[] {
  const propias = familiasDe(p);
  const precio = precioDesde(p) ?? 0;
  return todos
    .filter((o) => o.id !== p.id && !o.soloDecant && (o.genero === p.genero || o.genero === "unisex" || p.genero === "unisex"))
    .map((o) => {
      const comunes = familiasDe(o).filter((f) => propias.includes(f)).length;
      const puntos =
        comunes * 10 +
        (familiaPrincipal(o) !== null && familiaPrincipal(o) === familiaPrincipal(p) ? 5 : 0) +
        (o.categoria === p.categoria ? 3 : 0) -
        Math.abs((precioDesde(o) ?? 0) - precio) / 1000;
      return { o, puntos, comunes };
    })
    // si el perfume tiene notas, el parecido debe compartir algún aroma;
    // si no tiene, basta con la misma categoría
    .filter((x) => (propias.length ? x.comunes > 0 : x.puntos > 0))
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, cuantos)
    .map((x) => x.o);
}

export function mensajeWhatsAppTamano(p: PerfumePublico, ml: number): string {
  return `Hola, me interesa ${p.nombre} de ${p.marca} en ${ml} ml. ¿Lo tienen disponible?`;
}

/** ?perfume=12 abre el detalle; así se puede compartir o anunciar. */
export function leerPerfumeAbierto(busqueda: string): number | null {
  const n = Number(new URLSearchParams(busqueda).get("perfume"));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function conPerfume(busquedaActual: string, id: number | null): string {
  const q = new URLSearchParams(busquedaActual);
  if (id === null) q.delete("perfume");
  else q.set("perfume", String(id));
  const s = q.toString();
  return s ? `?${s}` : "";
}

// ------------------------------------------------------------------
// Vitrina: fotos de referencia para el encabezado del catálogo y las
// tarjetas de filtro. Cambian cada día (semilla = día del año) pero no
// en cada recarga, para que la página no "brinque".
// ------------------------------------------------------------------

/** Número pseudoaleatorio estable a partir de una semilla (mulberry32). */
function aleatorio(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function barajar<T>(lista: T[], semilla: number): T[] {
  const r = aleatorio(semilla);
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [copia[i], copia[j]] = [copia[j]!, copia[i]!];
  }
  return copia;
}

/** Día del año (1–366): la semilla de la vitrina. */
export function semillaDelDia(fecha: Date): number {
  const inicio = new Date(fecha.getFullYear(), 0, 0);
  return fecha.getFullYear() * 1000 + Math.floor((fecha.getTime() - inicio.getTime()) / 86_400_000);
}

// los de colección (solo decant) no salen en la vitrina de la portada
const conFoto = (p: PerfumePublico) => Boolean(p.imagenUrl) && !p.soloDecant;

/**
 * Hasta `cuantos` perfumes con foto, alternando categoría y género para
 * que la vitrina no salga toda de una sola marca o tipo.
 */
export function vitrina(perfumes: PerfumePublico[], cuantos: number, semilla: number): PerfumePublico[] {
  const grupos = new Map<string, PerfumePublico[]>();
  for (const p of barajar(perfumes.filter(conFoto), semilla)) {
    const clave = `${p.categoria}|${p.genero}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), p]);
  }
  const colas = barajar([...grupos.values()], semilla + 1);
  const elegidos: PerfumePublico[] = [];
  const marcas = new Set<string>();
  // primera vuelta: una marca distinta por grupo; luego lo que falte
  for (const pasada of [true, false]) {
    let quedan = true;
    while (elegidos.length < cuantos && quedan) {
      quedan = false;
      for (const cola of colas) {
        const i = cola.findIndex((p) => !elegidos.includes(p) && (!pasada || !marcas.has(p.marca)));
        if (i < 0) continue;
        const p = cola[i]!;
        elegidos.push(p);
        marcas.add(p.marca);
        quedan = true;
        if (elegidos.length === cuantos) break;
      }
    }
  }
  return elegidos;
}

/** Cuántos perfumes pasan, como mucho, por la portada. */
export const TOPE_PROTAGONISTAS = 18;

/** Desde cuántos ingredientes con foto un perfume luce en la portada. */
const LUCE_CON = 3;

/**
 * Los perfumes que pasan por la portada, uno a la vez: todos los de
 * presentación individual (sin estuches), haya o no en mano, para que haya
 * variedad. Van primero los que tienen suficientes ingredientes con foto
 * para una composición completa y luego los demás. Todos con foto y precio,
 * variados y en un orden que cambia cada día (vitrina).
 */
export function protagonistas(
  perfumes: PerfumePublico[],
  semilla: number,
  tope = TOPE_PROTAGONISTAS,
  luce: (p: PerfumePublico) => boolean = (p) => ingredientesDe(p).length >= LUCE_CON,
): PerfumePublico[] {
  const individuales = perfumes.filter((p) => !esEstuche(p) && p.presentaciones.length > 0);
  const completos = vitrina(individuales.filter(luce), tope, semilla);
  const resto = vitrina(individuales.filter((p) => !luce(p)), tope - completos.length, semilla);
  return [...completos, ...resto];
}

/** Fotos de muestra para una tarjeta de filtro (p. ej. "Dama"). */
export function muestras(
  perfumes: PerfumePublico[],
  criterio: (p: PerfumePublico) => boolean,
  cuantos: number,
  semilla: number,
): PerfumePublico[] {
  return barajar(perfumes.filter((p) => conFoto(p) && criterio(p)), semilla).slice(0, cuantos);
}

// ------------------------------------------------------------------
// Filtros activos como "chips" que se quitan con un toque
// ------------------------------------------------------------------

export type FiltroActivo =
  | { tipo: "genero"; etiqueta: string }
  | { tipo: "categoria"; etiqueta: string }
  | { tipo: "aroma"; clave: string; etiqueta: string }
  | { tipo: "subfamilia"; etiqueta: string }
  | { tipo: "con"; etiqueta: string }
  | { tipo: "sensacion"; etiqueta: string }
  | { tipo: "presentacion"; etiqueta: string }
  | { tipo: "disponible"; etiqueta: string }
  | { tipo: "decants"; etiqueta: string }
  | { tipo: "precio"; etiqueta: string }
  | { tipo: "concentracion"; clave: string; etiqueta: string }
  | { tipo: "marca"; etiqueta: string }
  | { tipo: "texto"; etiqueta: string };

/**
 * `marcas` sirve para mostrar el nombre bonito ("Paco Rabanne") en vez
 * de la clave de la URL; si no se pasa, se usa la clave.
 */
export function filtrosActivos(f: Filtros, marcas: { clave: string; nombre: string }[] = []): FiltroActivo[] {
  const r: FiltroActivo[] = [];
  if (f.genero) r.push({ tipo: "genero", etiqueta: GENEROS.find((g) => g.clave === f.genero)?.nombre ?? f.genero });
  if (f.categoria) r.push({ tipo: "categoria", etiqueta: CATEGORIAS.find((c) => c.clave === f.categoria)?.nombre ?? f.categoria });
  for (const a of f.aromas) r.push({ tipo: "aroma", clave: a, etiqueta: familiaPorClave(a)?.corto ?? a });
  if (f.subfamilia)
    r.push({ tipo: "subfamilia", etiqueta: FAMILIAS.flatMap((x) => x.subfamilias).find((s) => s.clave === f.subfamilia)?.nombre ?? f.subfamilia });
  if (f.con) r.push({ tipo: "con", etiqueta: `Con ${(familiaPorClave(f.con)?.corto ?? f.con).toLowerCase()}` });
  if (f.sensacion) r.push({ tipo: "sensacion", etiqueta: SENSACIONES.find((s) => s.clave === f.sensacion)?.nombre ?? f.sensacion });
  if (f.presentacion)
    r.push({ tipo: "presentacion", etiqueta: PRESENTACIONES.find((x) => x.clave === f.presentacion)?.corto ?? f.presentacion });
  if (f.precio) r.push({ tipo: "precio", etiqueta: RANGOS_PRECIO.find((x) => x.clave === f.precio)?.corto ?? f.precio });
  for (const t of f.tipos)
    r.push({ tipo: "concentracion", clave: t, etiqueta: CONCENTRACIONES.find((x) => x.clave === t)?.corto ?? t });
  if (f.marca) r.push({ tipo: "marca", etiqueta: marcas.find((m) => m.clave === f.marca)?.nombre ?? f.marca });
  if (f.disponible) r.push({ tipo: "disponible", etiqueta: "Disponible ya" });
  if (f.decants) r.push({ tipo: "decants", etiqueta: "Decant listo" });
  if (f.texto.trim()) r.push({ tipo: "texto", etiqueta: `“${f.texto.trim()}”` });
  return r;
}

/** Cambia las familias elegidas; al cambiar, lo que afinaba a la anterior ya no aplica. */
export function conFamilias(f: Filtros, aromas: string[]): Filtros {
  const misma = aromas.length === 1 && f.aromas.length === 1 && aromas[0] === f.aromas[0];
  return misma ? f : { ...f, aromas, subfamilia: null, con: null };
}

export function quitarFiltro(f: Filtros, chip: FiltroActivo): Filtros {
  switch (chip.tipo) {
    case "genero":
      return { ...f, genero: null };
    case "categoria":
      return { ...f, categoria: null };
    case "aroma":
      return conFamilias(f, f.aromas.filter((a) => a !== chip.clave));
    case "subfamilia":
      return { ...f, subfamilia: null };
    case "con":
      return { ...f, con: null };
    case "sensacion":
      return { ...f, sensacion: null };
    case "presentacion":
      return { ...f, presentacion: null };
    case "precio":
      return { ...f, precio: null };
    case "concentracion":
      return { ...f, tipos: f.tipos.filter((t) => t !== chip.clave) };
    case "marca":
      return { ...f, marca: null };
    case "disponible":
      return { ...f, disponible: false };
    case "decants":
      return { ...f, decants: false };
    case "texto":
      return { ...f, texto: "" };
  }
}

/** Ideas para el buscador: las notas y marcas que más se repiten. */
export function sugerenciasDeBusqueda(perfumes: PerfumePublico[], cuantas = 4): string[] {
  const contar = (lista: string[]) => {
    const m = new Map<string, number>();
    for (const x of lista) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([x]) => x);
  };
  const notas = contar(perfumes.flatMap((p) => [...new Set(p.notas.map((n) => n.nota.toLowerCase()))]));
  const marcas = contar(perfumes.map((p) => p.marca));
  const r = [...notas.slice(0, cuantas - 1), ...marcas.slice(0, 1)];
  return [...new Set(r)].slice(0, cuantas);
}

// ------------------------------------------------------------------
// Vitrina que rota: cada pocos segundos un lugar del collage cambia de
// perfume. Pura y con estado explícito para poder probarla.
// ------------------------------------------------------------------

/** Orden en que cambian los lugares: salteado, para que no se note un patrón. */
export const ORDEN_DE_CAMBIO = [2, 5, 0, 4, 1, 6, 3] as const;

export interface Rotacion {
  /** id del perfume en cada lugar del collage */
  mostrados: number[];
  /** los que esperan turno, en orden */
  cola: number[];
  /** cuántos cambios van (decide qué lugar toca) */
  paso: number;
}

/** Arranca con los primeros `lugares` de la vitrina; el resto hace fila. */
export function iniciarRotacion(perfumes: PerfumePublico[], lugares: number, semilla: number): Rotacion {
  const todos = vitrina(perfumes, perfumes.length, semilla).map((p) => p.id);
  return { mostrados: todos.slice(0, lugares), cola: todos.slice(lugares), paso: 0 };
}

/**
 * Siguiente cambio: qué lugar cambia y por cuál perfume. El que sale va
 * al final de la fila, así todos pasan por la vitrina antes de repetir.
 * null si no hay con qué rotar (catálogo chico).
 */
export function siguienteCambio(r: Rotacion): { lugar: number; entra: number; rotacion: Rotacion } | null {
  if (r.cola.length === 0 || r.mostrados.length === 0) return null;
  const orden = ORDEN_DE_CAMBIO.filter((i) => i < r.mostrados.length);
  const lugar = orden.length ? orden[r.paso % orden.length]! : r.paso % r.mostrados.length;
  const [entra, ...resto] = r.cola as [number, ...number[]];
  const sale = r.mostrados[lugar]!;
  const mostrados = [...r.mostrados];
  mostrados[lugar] = entra;
  return { lugar, entra, rotacion: { mostrados, cola: [...resto, sale], paso: r.paso + 1 } };
}

// ------------------------------------------------------------------
// Catálogo por partes ("Ver más")
// ------------------------------------------------------------------

/** Cuántos perfumes se muestran de entrada y en cada "Ver más". */
export const POR_PAGINA = 24;

/** Qué parte de la lista mostrar y cuántos faltan, con un tope de `mostrar`. */
export function porPartes<T>(lista: readonly T[], mostrar: number): { visibles: T[]; faltan: number } {
  const tope = Math.max(0, Math.floor(mostrar));
  const visibles = lista.slice(0, tope);
  return { visibles, faltan: lista.length - visibles.length };
}

/** El texto del botón: "Ver 24 más" o, al final, "Ver los últimos 7". */
export function textoVerMas(faltan: number, porPagina = POR_PAGINA): string {
  if (faltan <= porPagina) return faltan === 1 ? "Ver el último perfume" : `Ver los últimos ${faltan}`;
  return `Ver ${porPagina} más`;
}
