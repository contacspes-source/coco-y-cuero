/**
 * Conteo de inventario para el tianguis: cuentas lo que te llevas al
 * salir y lo que traes al regresar. Al regresar, el panel resta lo que
 * vendiste en botella desde la salida y te dice si falta o sobra algo.
 *
 * Todo puro (pruebas/conteo.test.ts). Se guarda en el aparato
 * (presentacion/vistas/conteo.ts), no en Supabase.
 */
import type { EstadoPedido, FrascoDecant, PedidoAdmin, Perfume } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";

/** Algo que se cuenta: botellas de un perfume y tamaño, o un frasco abierto para decants. */
export interface ArticuloConteo {
  /** "p<presentacionId>" para botellas, "f<frascoId>" para frascos abiertos */
  clave: string;
  tipo: "pieza" | "frasco";
  presentacionId: number;
  marca: string;
  nombre: string;
  ml: number;
  imagenUrl: string | null;
  /** piezas en el panel ahora (botellas) o 1 (frasco) */
  enPanel: number;
  /** solo frascos: ml que quedan, null si es sin medir */
  mlRestante: number | null;
}

export interface Conteo {
  salidaEn: string;
  /** clave → cuántas llevaste */
  llevaste: Record<string, number>;
  /** cómo se llamaba cada cosa al salir (por si luego se borra del panel) */
  nombres: Record<string, string>;
  regresoEn?: string;
  /** clave → cuántas contaste al regresar */
  contaste?: Record<string, number>;
}

const VENDIDO: EstadoPedido[] = ["apartado", "comprado", "entregado"];

export function articulosParaContar(perfumes: Perfume[], frascos: FrascoDecant[]): ArticuloConteo[] {
  const salida: ArticuloConteo[] = [];
  const porPresentacion = new Map<number, { p: Perfume; ml: number }>();
  for (const p of perfumes) {
    for (const pr of p.presentaciones) {
      porPresentacion.set(pr.id, { p, ml: pr.ml });
      if ((pr.existencia ?? 0) > 0) {
        salida.push({ clave: `p${pr.id}`, tipo: "pieza", presentacionId: pr.id, marca: p.marca, nombre: p.nombre, ml: pr.ml, imagenUrl: p.imagenUrl, enPanel: pr.existencia!, mlRestante: null });
      }
    }
  }
  for (const f of frascos) {
    const x = porPresentacion.get(f.presentacionId);
    if (!x) continue;
    salida.push({
      clave: `f${f.id}`,
      tipo: "frasco",
      presentacionId: f.presentacionId,
      marca: x.p.marca,
      nombre: x.p.nombre,
      ml: x.ml,
      imagenUrl: x.p.imagenUrl,
      enPanel: 1,
      mlRestante: f.sinMedir ? null : f.mlRestante,
    });
  }
  return salida.sort((a, b) => a.marca.localeCompare(b.marca, "es") || a.nombre.localeCompare(b.nombre, "es") || a.ml - b.ml || a.tipo.localeCompare(b.tipo));
}

export function filtrarArticulos(lista: ArticuloConteo[], texto: string): ArticuloConteo[] {
  const palabras = sinAcentos(texto).trim().split(/\s+/).filter(Boolean);
  if (!palabras.length) return lista;
  return lista.filter((a) => {
    const pajar = sinAcentos(`${a.marca} ${a.nombre} ${a.ml} ml`);
    return palabras.every((w) => pajar.includes(w));
  });
}

export const nombreArticulo = (a: Pick<ArticuloConteo, "marca" | "nombre" | "ml" | "tipo">) =>
  `${a.nombre.toLowerCase().startsWith(a.marca.toLowerCase()) ? "" : `${a.marca} `}${a.nombre} · ${a.ml} ml${a.tipo === "frasco" ? " (frasco de decants)" : ""}`;

export function nuevoConteo(articulos: ArticuloConteo[], llevaste: Record<string, number>, ahora: Date): Conteo {
  const limpio: Record<string, number> = {};
  const nombres: Record<string, string> = {};
  for (const a of articulos) {
    const n = Math.max(0, Math.floor(llevaste[a.clave] ?? 0));
    if (n > 0) {
      limpio[a.clave] = n;
      nombres[a.clave] = nombreArticulo(a);
    }
  }
  return { salidaEn: ahora.toISOString(), llevaste: limpio, nombres };
}

export const totalLlevado = (c: Pick<Conteo, "llevaste">) => Object.values(c.llevaste).reduce((s, n) => s + n, 0);

/** Botellas vendidas (no decants) desde la salida, por clave "p<presentacionId>". */
export function vendidasDesde(pedidos: PedidoAdmin[], desde: string): Record<string, number> {
  const ms = new Date(desde).getTime();
  const salida: Record<string, number> = {};
  for (const p of pedidos) {
    if (p.decantMl || !VENDIDO.includes(p.estado)) continue;
    if (new Date(p.creadoEn).getTime() < ms) continue;
    const k = `p${p.presentacionId}`;
    salida[k] = (salida[k] ?? 0) + 1;
  }
  return salida;
}

export interface RenglonRegreso {
  clave: string;
  nombre: string;
  llevaste: number;
  vendiste: number;
  /** lo que deberías traer */
  esperadas: number;
  /** lo que contaste (null = todavía no) */
  contaste: number | null;
  /** contaste − esperadas (negativo = falta) */
  diferencia: number | null;
}

export function renglonesDeRegreso(c: Conteo, pedidos: PedidoAdmin[]): RenglonRegreso[] {
  const vendidas = vendidasDesde(pedidos, c.salidaEn);
  return Object.entries(c.llevaste).map(([clave, llevaste]) => {
    const vendiste = clave.startsWith("p") ? Math.min(llevaste, vendidas[clave] ?? 0) : 0;
    const esperadas = llevaste - vendiste;
    const contaste = c.contaste && clave in c.contaste ? c.contaste[clave]! : null;
    return { clave, nombre: c.nombres[clave] ?? clave, llevaste, vendiste, esperadas, contaste, diferencia: contaste === null ? null : contaste - esperadas };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export interface ResultadoConteo {
  faltan: RenglonRegreso[];
  sobran: RenglonRegreso[];
  sinContar: number;
  bien: number;
  vendidas: number;
}

export function resultadoConteo(renglones: RenglonRegreso[]): ResultadoConteo {
  return {
    faltan: renglones.filter((r) => (r.diferencia ?? 0) < 0),
    sobran: renglones.filter((r) => (r.diferencia ?? 0) > 0),
    sinContar: renglones.filter((r) => r.contaste === null).length,
    bien: renglones.filter((r) => r.diferencia === 0).length,
    vendidas: renglones.reduce((s, r) => s + r.vendiste, 0),
  };
}

/** Texto para mandar por WhatsApp o guardar. */
export function resumenConteo(c: Conteo, renglones: RenglonRegreso[], fecha: (iso: string) => string): string {
  const r = resultadoConteo(renglones);
  const lineas = [`Conteo del tianguis · salida ${fecha(c.salidaEn)}${c.regresoEn ? ` · regreso ${fecha(c.regresoEn)}` : ""}`];
  lineas.push(`Llevaste ${totalLlevado(c)} · vendiste ${r.vendidas} botellas`);
  if (!r.faltan.length && !r.sobran.length && !r.sinContar) lineas.push("✅ Todo cuadra");
  for (const x of r.faltan) lineas.push(`❌ Falta ${-x.diferencia!}: ${x.nombre}`);
  for (const x of r.sobran) lineas.push(`➕ Sobra ${x.diferencia}: ${x.nombre}`);
  if (r.sinContar) lineas.push(`⏳ ${r.sinContar} sin contar`);
  return lineas.join("\n");
}

/** Lee lo guardado en el aparato sin confiar en su forma. */
export function leerConteo(crudo: unknown): Conteo | null {
  if (!crudo || typeof crudo !== "object") return null;
  const o = crudo as Record<string, unknown>;
  if (typeof o.salidaEn !== "string" || Number.isNaN(Date.parse(o.salidaEn))) return null;
  const numeros = (x: unknown) =>
    Object.fromEntries(Object.entries(x && typeof x === "object" ? (x as Record<string, unknown>) : {}).filter(([, v]) => Number.isInteger(v) && (v as number) >= 0)) as Record<string, number>;
  const textos = (x: unknown) =>
    Object.fromEntries(Object.entries(x && typeof x === "object" ? (x as Record<string, unknown>) : {}).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const c: Conteo = { salidaEn: o.salidaEn, llevaste: numeros(o.llevaste), nombres: textos(o.nombres) };
  if (typeof o.regresoEn === "string") c.regresoEn = o.regresoEn;
  if (o.contaste) c.contaste = numeros(o.contaste);
  return c;
}
