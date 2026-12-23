/**
 * Buscadores del panel: en lugar de una lista larguísima, escribes unas
 * letras y aparecen las coincidencias. Aquí solo vive la lógica (qué
 * coincide y en qué orden); el cuadro de búsqueda está en
 * presentacion/buscador.ts. Pruebas en pruebas/busqueda.test.ts.
 */
import type { ClienteAdmin, Perfume } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import { esTester } from "./tester";
import { textoExistencia } from "./precios-costos";

/** Lo que muestra el buscador por cada resultado. */
export interface OpcionDeBusqueda<T = unknown> {
  /** id estable (p. ej. id de presentación o de cliente) */
  clave: string;
  titulo: string;
  detalle: string;
  /** texto donde se busca (sin acentos, en minúsculas) */
  pajar: string;
  /** dato original, para que la vista no tenga que volver a buscarlo */
  dato: T;
  /** se muestra tenue (p. ej. perfume oculto en la página) */
  tenue?: boolean;
}

/**
 * Filtra y ordena. Cada palabra escrita debe aparecer (en cualquier
 * orden); primero salen los que empiezan con lo escrito, luego los que
 * lo tienen al inicio de alguna palabra y al final el resto. Sin texto
 * devuelve los primeros `limite` tal cual.
 */
export function buscar<T>(opciones: OpcionDeBusqueda<T>[], texto: string, limite = 8): OpcionDeBusqueda<T>[] {
  const consulta = sinAcentos(texto).trim();
  const palabras = consulta.split(/\s+/).filter(Boolean);
  if (!palabras.length) return opciones.slice(0, limite);

  const puntuadas: { o: OpcionDeBusqueda<T>; puntos: number; i: number }[] = [];
  opciones.forEach((o, i) => {
    if (!palabras.every((w) => o.pajar.includes(w))) return;
    let puntos = 0;
    if (o.pajar.startsWith(consulta)) puntos += 100;
    else if (o.pajar.includes(consulta)) puntos += 40;
    for (const w of palabras) {
      if (o.pajar.startsWith(w) || o.pajar.includes(` ${w}`)) puntos += 10;
    }
    if (o.tenue) puntos -= 5;
    puntos -= o.titulo.length / 100; // a igualdad, el nombre más corto (más exacto) primero
    puntuadas.push({ o, puntos, i });
  });
  return puntuadas
    .sort((a, b) => b.puntos - a.puntos || a.i - b.i)
    .slice(0, limite)
    .map((x) => x.o);
}

// ------------------------------------------------------------------
// Perfumes (una opción por tamaño)
// ------------------------------------------------------------------

export interface PresentacionElegible {
  presentacionId: number;
  perfumeId: number;
  marca: string;
  nombre: string;
  ml: number;
  precio: number;
  costo: number | null;
  imagenUrl: string | null;
  publicado: boolean;
  /** piezas en existencia; null = sobre pedido (no se lleva inventario) */
  existencia: number | null;
}

const pesos = (n: number) => `$${n.toLocaleString("es-MX")}`;

/**
 * Todos los tamaños de todos los perfumes, publicados primero. Los
 * ocultos también salen (en mostrador puedes vender algo que no está en
 * la página), marcados como tales.
 */
export function opcionesDePerfume(perfumes: Perfume[]): OpcionDeBusqueda<PresentacionElegible>[] {
  return [...perfumes]
    .sort((a, b) => Number(b.publicado) - Number(a.publicado) || `${a.marca} ${a.nombre}`.localeCompare(`${b.marca} ${b.nombre}`))
    .flatMap((p) =>
      p.presentaciones.map((pr) => ({
        clave: String(pr.id),
        titulo: `${p.marca} ${p.nombre}`,
        detalle: `${esTester(p.nombre) ? "Tester · " : ""}${pr.ml} ml · ${pesos(pr.precioVenta)}${pr.existencia == null ? "" : ` · ${textoExistencia(pr.existencia)}`}${p.publicado ? "" : " · oculto en la página"}`,
        pajar: sinAcentos(`${p.marca} ${p.nombre} ${p.nombre} ${pr.ml}ml ${pr.ml} ml${esTester(p.nombre) ? " tester" : ""}`),
        tenue: !p.publicado,
        dato: {
          presentacionId: pr.id,
          perfumeId: p.id,
          marca: p.marca,
          nombre: p.nombre,
          ml: pr.ml,
          precio: pr.precioVenta,
          costo: pr.costo,
          imagenUrl: p.imagenUrl,
          publicado: p.publicado,
          existencia: pr.existencia ?? null,
        },
      })),
    );
}

// ------------------------------------------------------------------
// Clientes
// ------------------------------------------------------------------

/** Cliente genérico para ventas de mostrador en las que no pides datos. */
export const NOMBRE_MOSTRADOR = "Venta de mostrador";

export const esMostrador = (c: Pick<ClienteAdmin, "nombre"> | null | undefined) =>
  !!c && sinAcentos(c.nombre.trim()) === sinAcentos(NOMBRE_MOSTRADOR);

export function clienteMostrador(clientes: ClienteAdmin[]): ClienteAdmin | null {
  return clientes.find((c) => c.activo && esMostrador(c)) ?? null;
}

/** Clientes activos (sin el de mostrador, que tiene su propio botón). */
export function opcionesDeCliente(clientes: ClienteAdmin[]): OpcionDeBusqueda<ClienteAdmin>[] {
  return clientes
    .filter((c) => c.activo && c.rol === "cliente" && !esMostrador(c))
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map((c) => ({
      clave: String(c.id),
      titulo: c.nombre,
      detalle: [`#${c.numeroCliente}`, c.telefono, c.ciudad].filter(Boolean).join(" · "),
      pajar: sinAcentos(`${c.nombre} ${c.telefono ?? ""} ${c.numeroCliente} #${c.numeroCliente} ${c.ciudad ?? ""} ${c.correo ?? ""}`),
      dato: c,
    }));
}

/**
 * ¿Ofrecer "crear cliente nuevo" con lo que escribiste? Sí, si parece un
 * nombre (2+ letras, no solo números) y no hay ya uno con ese nombre exacto.
 */
export function puedeCrearCliente(texto: string, clientes: Pick<ClienteAdmin, "nombre" | "activo">[]): boolean {
  const t = texto.trim();
  if (t.replace(/[^\p{L}]/gu, "").length < 2) return false;
  const s = sinAcentos(t.replace(/\s+/g, " "));
  return !clientes.some((c) => c.activo && sinAcentos(c.nombre.trim()) === s);
}

/** Ganancia de una venta con el costo de catálogo. null si no hay costo. */
export function gananciaEstimada(precioFinal: number, costo: number | null): number | null {
  if (costo === null || !Number.isFinite(precioFinal)) return null;
  return precioFinal - costo;
}
