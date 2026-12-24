/**
 * Etiquetas para los decants (impresora Niimbot D11 por Bluetooth).
 *
 * Qué lleva la etiqueta: el nombre siempre; marca, concentración, ml,
 * fecha, precio y "Coco & Cuero" los eliges tú (CamposEtiqueta).
 *
 * El protocolo de Niimbot no es público. Esto sigue el que documentó la
 * comunidad (proyecto niimprint) para la D11:
 *   densidad → tipo de etiqueta → inicio → inicio de página → tamaño →
 *   un paquete por renglón de puntos → fin de página → fin.
 * Cada paquete: 55 55 | tipo | largo | datos | suma XOR | AA AA.
 * No se probó con una impresora real: si algo falla, la etiqueta se
 * puede guardar como imagen e imprimir desde la app de Niimbot.
 *
 * La cabeza de la D11 mide 12 mm (96 puntos, 8 puntos por mm). La
 * etiqueta se dibuja acostada (largo × 12 mm) y se gira para imprimir.
 * Pruebas en pruebas/etiquetas.test.ts.
 */
import { sinAcentos, slug } from "../../compartido/texto";
import type { Bitmap, ImpresoraEtiquetas, PasoDeImpresion, RepositorioLogosMarca } from "../datos/contratos";
import { ImpresoraNiimbotBluetooth } from "../datos/impresora-niimbot";
import { RepositorioLogosMarcaSupabase } from "../datos/repositorio-logos-marca";
import { fmtMl } from "./decants";
import { nombreSinTester } from "./tester";

export type { Bitmap } from "../datos/contratos";

export const PUNTOS_POR_MM = 8;
/** Ancho de la cabeza de impresión de la D11, en puntos. */
export const ANCHO_CABEZA = 96;

export interface TamanoEtiqueta {
  clave: string;
  nombre: string;
  /** largo de la etiqueta (lo que avanza el papel) */
  largoMm: number;
  /** alto (lo ancho del rollo); la D11 imprime hasta 12 mm */
  altoMm: number;
  /**
   * Impresora de etiquetas de la tienda (térmica 2×1", como la del POS):
   * se imprime con la ventana normal de imprimir, no por Bluetooth, y no
   * tiene el tope de 12 mm de la D11.
   */
  tienda?: boolean;
}

/** Rollos comunes de la D11. */
export const TAMANOS_ETIQUETA: TamanoEtiqueta[] = [
  { clave: "40x12", nombre: "40 × 12 mm", largoMm: 40, altoMm: 12 },
  { clave: "30x12", nombre: "30 × 12 mm", largoMm: 30, altoMm: 12 },
  { clave: "22x12", nombre: "22 × 12 mm", largoMm: 22, altoMm: 12 },
  { clave: "30x15", nombre: "30 × 15 mm", largoMm: 30, altoMm: 15 },
  { clave: "51x25", nombre: "51 × 25 mm (2×1\") · impresora de la tienda", largoMm: 51, altoMm: 25, tienda: true },
];

export const tamanoEtiqueta = (clave: string | null | undefined) => TAMANOS_ETIQUETA.find((t) => t.clave === clave) ?? TAMANOS_ETIQUETA[0]!;

/** Medidas en puntos del dibujo acostado. En la D11 el alto nunca pasa de la cabeza. */
export function medidasEtiqueta(t: TamanoEtiqueta): { ancho: number; alto: number } {
  const alto = t.altoMm * PUNTOS_POR_MM;
  return { ancho: t.largoMm * PUNTOS_POR_MM, alto: t.tienda ? alto : Math.min(ANCHO_CABEZA, alto) };
}

export interface TextoEtiqueta {
  nombre: string;
  detalle: string;
  /** renglón chico arriba (la marca) */
  arriba?: string;
  /** renglón chico abajo (p. ej. "Coco & Cuero" o "cocoycuero.com") */
  abajo?: string;
  /** el monograma de Coco & Cuero a la izquierda */
  logo?: boolean;
  /** URL del logo de la marca: si carga, va arriba en lugar de `arriba` */
  logoMarca?: string;
  /** etiqueta de precios: columnas "5 ml $95 · 10 ml $170" en lugar del detalle */
  precios?: { titulo: string; precio: string }[];
}

const fmtDia = (fecha: Date | string) =>
  (typeof fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? new Date(`${fecha}T12:00:00Z`) : new Date(fecha)).toLocaleDateString("es-MX", {
    timeZone: "America/Mexico_City",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/** "Khamrah" / "5 ml · 30/11/2026". */
export function textoDeEtiqueta(d: { nombre: string; ml: number }, fecha: Date = new Date()): TextoEtiqueta {
  return { nombre: d.nombre.trim().replace(/\s+/g, " "), detalle: `${fmtMl(d.ml)} · ${fmtDia(fecha)}` };
}

// ------------------------------------------------------------------
// Qué lleva la etiqueta (lo elige Jorge) y etiquetas por lote
// ------------------------------------------------------------------

/** El nombre del perfume siempre va; lo demás se prende o se apaga. */
export interface CamposEtiqueta {
  marca: boolean;
  /** EDP, EDT… junto al nombre */
  concentracion: boolean;
  ml: boolean;
  fecha: boolean;
  precio: boolean;
  /** "Coco & Cuero" abajo */
  tienda: boolean;
  /** "cocoycuero.com" abajo */
  sitio: boolean;
  /** el monograma (C + L con el coco) a la izquierda */
  logo: boolean;
  /**
   * El logo de la marca arriba (el que subiste una vez para esa marca).
   * Si esa marca no tiene logo, sale su nombre en mayúsculas.
   */
  logoMarca: boolean;
}

/** Lo de siempre: nombre, ml y fecha. */
export const CAMPOS_POR_OMISION: CamposEtiqueta = { marca: false, concentracion: false, ml: true, fecha: true, precio: false, tienda: false, sitio: false, logo: false, logoMarca: false };

export const SITIO = "cocoycuero.com";

export const NOMBRES_CAMPOS: { clave: keyof CamposEtiqueta; nombre: string }[] = [
  { clave: "marca", nombre: "Marca" },
  { clave: "logoMarca", nombre: "Logo de la marca" },
  { clave: "concentracion", nombre: "Concentración (EDP…)" },
  { clave: "ml", nombre: "ml" },
  { clave: "fecha", nombre: "Fecha" },
  { clave: "precio", nombre: "Precio" },
  { clave: "logo", nombre: "Logo" },
  { clave: "tienda", nombre: "Coco & Cuero" },
  { clave: "sitio", nombre: SITIO },
];

export interface DatosDeEtiqueta {
  nombre: string;
  ml: number;
  marca?: string | null;
  tipo?: string | null;
  precio?: number | null;
  /** URL del logo de la marca, si lo subiste */
  logoMarca?: string | null;
  /** si viene, es etiqueta de precios (un precio por tamaño de decant) y no lleva ml ni fecha */
  precios?: PrecioEnEtiqueta[];
  /** el diseño de la tienda con nada más el nombre: sin ml, fecha, precio ni concentración (ver camposSoloNombre) */
  soloNombre?: boolean;
}

export interface PrecioEnEtiqueta {
  titulo: string;
  precio: number;
}

/**
 * En la lista, un renglón con este "ml" es la etiqueta de PRECIOS del
 * perfume (no una de decant): lleva el precio de cada tamaño de decant.
 */
export const ML_PRECIOS = 0;

/**
 * Y con este, la etiqueta de la BOTELLA SELLADA: marca, nombre, ml y el
 * precio del frasco completo (para los perfumes en existencia).
 */
export const ML_BOTELLA = -1;

/** Y con este, la de "Solo nombre": el diseño de Coco & Cuero sin ml, fecha ni precio. */
export const ML_NOMBRE = -2;

/**
 * Qué lleva la de "Solo nombre" (Jorge, 2026-12-24): nombre, marca, el
 * monograma y "Coco & Cuero · cocoycuero.com", siempre, sin importar los
 * campos elegidos. Lo único que se respeta es cómo sale la marca: con su
 * logo, o en letras si elegiste "Marca" y no "Logo de la marca".
 */
export function camposSoloNombre(c: CamposEtiqueta): CamposEtiqueta {
  return { marca: true, logoMarca: c.logoMarca || !c.marca, concentracion: false, ml: false, fecha: false, precio: false, logo: true, tienda: true, sitio: true };
}

/** El precio de la botella como una sola columna: "100 ml · EDP" / "$950". Si es tester, lo dice ahí mismo. */
export function precioDeBotella(ml: number, precio: number, tipo?: string | null, tester = false): PrecioEnEtiqueta[] {
  if (!(precio > 0)) return [];
  return [{ titulo: [tester ? "TESTER" : null, fmtMl(ml), tipo?.trim() || null].filter(Boolean).join(" · "), precio }];
}

/**
 * Los precios de la etiqueta: uno por cada tamaño de decant que vendes
 * (los activos en Ajustes; hoy 5 y 10 ml, y si agregas 20 ml sale solo).
 * La botella no va (Jorge, 2026-12-12).
 */
export function preciosParaEtiqueta(decants: { ml: number; precio: number }[]): PrecioEnEtiqueta[] {
  return decants.filter((d) => d.precio > 0).map((d) => ({ titulo: fmtMl(d.ml), precio: d.precio }));
}

const pesos = (n: number) => "$" + n.toLocaleString("es-MX", { maximumFractionDigits: 2 });

/** Arma la etiqueta con los campos elegidos. `fecha` como Date o "AAAA-MM-DD". */
export function armarEtiqueta(d: DatosDeEtiqueta, elegidos: CamposEtiqueta, fecha: Date | string = new Date()): TextoEtiqueta {
  const c = d.soloNombre ? camposSoloNombre(elegidos) : elegidos;
  const limpio = (t: string) => t.trim().replace(/\s+/g, " ");
  const nombre = limpio(`${d.nombre}${c.concentracion && d.tipo ? ` ${d.tipo}` : ""}`);
  const detalle = d.precios?.length ? "" : [
    c.ml ? fmtMl(d.ml) : null,
    c.precio && d.precio ? pesos(d.precio) : null,
    c.fecha ? fmtDia(fecha) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const t: TextoEtiqueta = { nombre, detalle };
  if (d.precios?.length) t.precios = d.precios.map((x) => ({ titulo: x.titulo, precio: pesos(x.precio) }));
  // sin logo de esa marca (o si no carga), sale su nombre: así igual ubicas el frasco
  if ((c.marca || c.logoMarca) && d.marca?.trim()) t.arriba = limpio(d.marca).toUpperCase();
  if (c.logoMarca && d.logoMarca) t.logoMarca = d.logoMarca;
  const abajo = [c.tienda ? "Coco & Cuero" : null, c.sitio ? SITIO : null].filter(Boolean).join(" · ");
  if (abajo) t.abajo = abajo;
  if (c.logo) t.logo = true;
  return t;
}

// ------------------------------------------------------------------
// Nombre que sale en la etiqueta (si quieres otro que el del catálogo)
// ------------------------------------------------------------------

/** perfumeId → nombre corto para la etiqueta. */
export type NombresEtiqueta = Record<string, string>;

export const MAX_NOMBRE_ETIQUETA = 40;

/** El nombre que va impreso: el que pusiste tú o, si no, el del catálogo (sin la palabra "Tester"; la botella lo dice junto al precio). */
export function nombreEnEtiqueta(perfumeId: number, nombreCatalogo: string, nombres: NombresEtiqueta): string {
  const propio = nombres[String(perfumeId)]?.trim();
  return propio ? propio : nombreSinTester(nombreCatalogo);
}

/** Guarda (o borra, si lo dejas vacío o igual al del catálogo) el nombre propio. Regresa un objeto nuevo. */
export function cambiarNombreEtiqueta(nombres: NombresEtiqueta, perfumeId: number, nombreCatalogo: string, nuevo: string): NombresEtiqueta {
  const limpio = nuevo.trim().replace(/\s+/g, " ").slice(0, MAX_NOMBRE_ETIQUETA);
  const r = { ...nombres };
  if (!limpio || limpio === nombreCatalogo.trim() || limpio === nombreSinTester(nombreCatalogo)) delete r[String(perfumeId)];
  else r[String(perfumeId)] = limpio;
  return r;
}

/** Un renglón de la lista para imprimir: qué perfume, de cuántos ml y cuántas etiquetas. */
export interface RenglonLote {
  presentacionId: number;
  ml: number;
  cantidad: number;
}

export const MAX_LOTE = 500;

/**
 * La misma cantidad para todas ("10 de cada una"). Si no caben en una
 * impresión, se baja a lo que sí cabe parejo. Regresa la lista nueva y
 * cuántas quedaron de cada una.
 */
export function mismaCantidad(lote: RenglonLote[], n: number): { lote: RenglonLote[]; cantidad: number } {
  if (!lote.length) return { lote, cantidad: 0 };
  const pedida = Math.max(1, Math.floor(n) || 1);
  const cantidad = Math.min(pedida, Math.floor(MAX_LOTE / lote.length));
  return { lote: lote.map((r) => ({ ...r, cantidad })), cantidad };
}

/** Total de etiquetas del lote. */
export const totalLote = (lote: RenglonLote[]) => lote.reduce((s, r) => s + Math.max(0, Math.floor(r.cantidad) || 0), 0);

/** Agrega (o suma a uno igual) sin pasar del máximo. Regresa una lista nueva. */
export function agregarAlLote(lote: RenglonLote[], r: RenglonLote): RenglonLote[] {
  const libre = MAX_LOTE - totalLote(lote);
  const cantidad = Math.max(0, Math.min(Math.floor(r.cantidad), libre));
  if (cantidad === 0) return lote;
  const i = lote.findIndex((x) => x.presentacionId === r.presentacionId && x.ml === r.ml);
  if (i < 0) return [...lote, { ...r, cantidad }];
  return lote.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + cantidad } : x));
}

/** Las etiquetas una tras otra, ya repetidas por cantidad. */
export function etiquetasDelLote(
  lote: RenglonLote[],
  datos: (r: RenglonLote) => DatosDeEtiqueta | null,
  c: CamposEtiqueta,
  fecha: Date | string,
): TextoEtiqueta[] {
  return lote.flatMap((r) => {
    const d = datos(r);
    const n = Math.max(0, Math.floor(r.cantidad) || 0);
    return d && n ? Array.from({ length: n }, () => armarEtiqueta(d, c, fecha)) : [];
  });
}

export interface SugerenciaEtiqueta {
  presentacionId: number;
  perfumeId: number;
  marca: string;
  nombre: string;
  /** "Frasco abierto · quedan 62 ml" o "3 en existencia" */
  motivo: string;
  abierto: boolean;
}

/**
 * Qué conviene etiquetar: primero los frascos abiertos para decants (de
 * ahí salen), luego lo que tienes en existencia. Sin repetir.
 */
export function sugerenciasDeEtiquetas(
  perfumes: { id: number; marca: string; nombre: string; publicado: boolean; presentaciones: { id: number; ml: number; existencia?: number | null }[] }[],
  frascos: { presentacionId: number; mlRestante: number; sinMedir: boolean }[],
): SugerenciaEtiqueta[] {
  const porPresentacion = new Map<number, { p: (typeof perfumes)[number]; ml: number; existencia: number | null }>();
  for (const p of perfumes) for (const pr of p.presentaciones) porPresentacion.set(pr.id, { p, ml: pr.ml, existencia: pr.existencia ?? null });
  const vistos = new Set<number>();
  const abiertos: SugerenciaEtiqueta[] = [];
  for (const f of frascos) {
    const x = porPresentacion.get(f.presentacionId);
    if (!x || vistos.has(f.presentacionId)) continue;
    vistos.add(f.presentacionId);
    abiertos.push({
      presentacionId: f.presentacionId,
      perfumeId: x.p.id,
      marca: x.p.marca,
      nombre: x.p.nombre,
      motivo: f.sinMedir ? "Frasco abierto" : `Frasco abierto · quedan ${fmtMl(f.mlRestante)}`,
      abierto: true,
    });
  }
  const enExistencia: SugerenciaEtiqueta[] = [];
  for (const [id, x] of porPresentacion) {
    if (vistos.has(id) || !(x.existencia && x.existencia > 0)) continue;
    vistos.add(id);
    enExistencia.push({
      presentacionId: id,
      perfumeId: x.p.id,
      marca: x.p.marca,
      nombre: x.p.nombre,
      motivo: `${x.existencia} en existencia · ${x.ml} ml`,
      abierto: false,
    });
  }
  const orden = (a: SugerenciaEtiqueta, b: SugerenciaEtiqueta) => `${a.marca} ${a.nombre}`.localeCompare(`${b.marca} ${b.nombre}`, "es");
  return [...abiertos.sort(orden), ...enExistencia.sort(orden)];
}

// ------------------------------------------------------------------
// Buscar etiquetas
// ------------------------------------------------------------------

/** "Lattafa" → "lattafa": nombre del archivo del logo de esa marca. */
export const claveMarca = (marca: string) => slug(marca);

/**
 * Filtra por lo que escribes (marca o nombre, sin importar acentos ni el
 * orden de las palabras): "khamrah laT" encuentra "Lattafa Khamrah".
 */
export function coincide(texto: string, ...campos: (string | null | undefined)[]): boolean {
  const palabras = sinAcentos(texto.trim()).split(/\s+/).filter(Boolean);
  if (!palabras.length) return true;
  const donde = sinAcentos(campos.filter(Boolean).join(" "));
  return palabras.every((p) => donde.includes(p));
}

// ------------------------------------------------------------------
// Bitmap
// ------------------------------------------------------------------

/** Gira 90° a la derecha: el renglón de arriba del dibujo queda como la columna derecha. */
export function girar90(b: Bitmap): Bitmap {
  const r: Bitmap = { ancho: b.alto, alto: b.ancho, pixeles: new Uint8Array(b.ancho * b.alto) };
  for (let y = 0; y < b.alto; y++) {
    for (let x = 0; x < b.ancho; x++) {
      // (x, y) → (alto - 1 - y, x)
      r.pixeles[x * r.ancho + (b.alto - 1 - y)] = b.pixeles[y * b.ancho + x]!;
    }
  }
  return r;
}

export function girar180(b: Bitmap): Bitmap {
  return { ancho: b.ancho, alto: b.alto, pixeles: Uint8Array.from(b.pixeles).reverse() };
}

/** Centra el bitmap en un ancho fijo (la cabeza de 96 puntos). */
export function centrarEnAncho(b: Bitmap, ancho: number): Bitmap {
  if (b.ancho === ancho) return b;
  const r: Bitmap = { ancho, alto: b.alto, pixeles: new Uint8Array(ancho * b.alto) };
  const desde = Math.floor((ancho - b.ancho) / 2);
  for (let y = 0; y < b.alto; y++) {
    for (let x = 0; x < b.ancho; x++) {
      const nx = x + desde;
      if (nx >= 0 && nx < ancho) r.pixeles[y * ancho + nx] = b.pixeles[y * b.ancho + x]!;
    }
  }
  return r;
}

/** Un renglón empacado: 8 puntos por byte, el primero en el bit más alto. */
export function empacarRenglon(b: Bitmap, y: number): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(b.ancho / 8));
  for (let x = 0; x < b.ancho; x++) {
    if (b.pixeles[y * b.ancho + x]) bytes[x >> 3]! |= 0x80 >> (x & 7);
  }
  return bytes;
}

// ------------------------------------------------------------------
// Protocolo Niimbot
// ------------------------------------------------------------------

export const NIIMBOT = {
  DENSIDAD: 0x21,
  TIPO_ETIQUETA: 0x23,
  INICIO: 0x01,
  INICIO_PAGINA: 0x03,
  TAMANO: 0x13,
  RENGLON: 0x85,
  FIN_PAGINA: 0xe3,
  FIN: 0xf3,
} as const;

export function paquete(tipo: number, datos: ArrayLike<number> = []): Uint8Array {
  const p = new Uint8Array(datos.length + 7);
  p[0] = 0x55;
  p[1] = 0x55;
  p[2] = tipo;
  p[3] = datos.length;
  let suma = tipo ^ datos.length;
  for (let i = 0; i < datos.length; i++) {
    p[4 + i] = datos[i]!;
    suma ^= datos[i]!;
  }
  p[4 + datos.length] = suma;
  p[5 + datos.length] = 0xaa;
  p[6 + datos.length] = 0xaa;
  return p;
}

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];

/**
 * Pasos para imprimir un bitmap ya girado (ancho = cabeza, alto = largo
 * de la etiqueta). Densidad de 1 (clara) a 5 (oscura).
 */
export function trabajoNiimbot(b: Bitmap, densidad = 3): PasoDeImpresion[] {
  const d = Math.max(1, Math.min(5, Math.round(densidad)));
  const pasos: PasoDeImpresion[] = [
    { paquete: paquete(NIIMBOT.DENSIDAD, [d]), respuesta: NIIMBOT.DENSIDAD + 0x10 },
    // 1 = etiqueta con separación (los rollos normales de la D11)
    { paquete: paquete(NIIMBOT.TIPO_ETIQUETA, [1]), respuesta: NIIMBOT.TIPO_ETIQUETA + 0x10 },
    { paquete: paquete(NIIMBOT.INICIO, [1]), respuesta: NIIMBOT.INICIO + 1 },
    { paquete: paquete(NIIMBOT.INICIO_PAGINA, [1]), respuesta: NIIMBOT.INICIO_PAGINA + 1 },
    // renglones (largo) y luego puntos por renglón (ancho)
    { paquete: paquete(NIIMBOT.TAMANO, [...u16(b.alto), ...u16(b.ancho)]), respuesta: NIIMBOT.TAMANO + 1 },
  ];
  for (let y = 0; y < b.alto; y++) {
    // número de renglón, tres conteos (pueden ir en cero) y repeticiones = 1
    pasos.push({ paquete: paquete(NIIMBOT.RENGLON, [...u16(y), 0, 0, 0, 1, ...empacarRenglon(b, y)]), respuesta: null });
  }
  pasos.push(
    { paquete: paquete(NIIMBOT.FIN_PAGINA, [1]), respuesta: NIIMBOT.FIN_PAGINA + 1, repetirHastaOk: 20 },
    { paquete: paquete(NIIMBOT.FIN, [1]), respuesta: NIIMBOT.FIN + 1, repetirHastaOk: 30 },
  );
  return pasos;
}

/** Prepara el dibujo acostado para la impresora: lo gira y lo centra en la cabeza. */
export function bitmapParaImprimir(acostado: Bitmap, voltear = false): Bitmap {
  const parado = centrarEnAncho(girar90(acostado), ANCHO_CABEZA);
  return voltear ? girar180(parado) : parado;
}

// ------------------------------------------------------------------
// Casos de uso
// ------------------------------------------------------------------

export class ServicioEtiquetas {
  constructor(
    private readonly impresora: ImpresoraEtiquetas,
    private readonly logos?: RepositorioLogosMarca,
  ) {}

  /** Logos de marca que ya subiste: clave de la marca → URL. */
  logosDeMarca(): Promise<Record<string, string>> {
    return this.logos ? this.logos.listar() : Promise.resolve({});
  }

  /** Sube (o cambia) el logo de esa marca; ya debe venir en blanco y negro. */
  subirLogoDeMarca(marca: string, png: Blob): Promise<string> {
    if (!this.logos) return Promise.reject(new Error("Sin almacén de logos."));
    return this.logos.subir(claveMarca(marca), png);
  }

  quitarLogoDeMarca(marca: string): Promise<void> {
    return this.logos ? this.logos.borrar(claveMarca(marca)) : Promise.resolve();
  }

  disponible = () => this.impresora.disponible();
  conectada = () => this.impresora.conectada();
  conectar = () => this.impresora.conectar();
  desconectar = () => this.impresora.desconectar();

  async imprimir(acostado: Bitmap, opciones: { densidad?: number; voltear?: boolean; copias?: number } = {}): Promise<void> {
    const pasos = trabajoNiimbot(bitmapParaImprimir(acostado, opciones.voltear), opciones.densidad);
    for (let i = 0; i < Math.max(1, Math.min(10, opciones.copias ?? 1)); i++) await this.impresora.enviar(pasos);
  }
}

export function crearServicioEtiquetas() {
  return new ServicioEtiquetas(new ImpresoraNiimbotBluetooth(), new RepositorioLogosMarcaSupabase());
}
