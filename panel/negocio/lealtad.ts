/**
 * Tarjeta de sellos de los clientes (8 = 1 decant de regalo): quién ya
 * ganó, a quién le falta poco, qué decirle por WhatsApp y cuánto paga si
 * elige un decant más caro que su regalo. La cuenta de los sellos la
 * lleva la base (migración 040).
 */
import { HASH_MI_CUENTA, faltan, regalosDisponibles, type Regalo, type TarjetaSellos } from "../../compartido/lealtad";
import type { ComparacionDeLibro, FormaPago, TarjetaDeCliente } from "../../compartido/tipos";
import type { RepositorioLealtad } from "../datos/contratos";
import { RepositorioLealtadSupabase } from "../datos/repositorio-lealtad";
import { ErrorDeValidacion } from "./errores";
import { PAGINA } from "./ventas";

export { faltan, regalosDisponibles };

/** Desde cuántos sellos "le falta poco". */
export const SELLOS_PARA_FALTA_POCO = 5;

/** Regalos ganados que esperan a que el cliente abra su cuenta. */
export const regalosSinCuenta = (t: TarjetaSellos): Regalo[] => t.regalos.filter((r) => r.estado === "sin_cuenta");

/** Lo que paga por el decant elegido: 0 si el regalo lo cubre. */
export const diferenciaDeRegalo = (precioLista: number, regalo: Pick<Regalo, "valor">): number => Math.max(0, precioLista - regalo.valor);

export type GrupoDeTarjetas = "regalo" | "poco" | "todas";
export const GRUPOS_DE_TARJETAS: { id: GrupoDeTarjetas; nombre: string }[] = [
  { id: "regalo", nombre: "Con regalo" },
  { id: "poco", nombre: "Les falta poco" },
  { id: "todas", nombre: "Todas" },
];

/** Sin cuenta se mira lo que tendría al abrirla: es la mejor razón para que la abra. */
export const tarjetaVisible = (t: TarjetaDeCliente): TarjetaSellos => (t.tarjeta.conCuenta ? t.tarjeta : t.alAbrir);

export function estaEnGrupoDeTarjetas(t: TarjetaDeCliente, grupo: GrupoDeTarjetas): boolean {
  const v = tarjetaVisible(t);
  const regalo = regalosDisponibles(v).length > 0;
  // el sello por abrir la cuenta no basta para salir en la lista: hay que haber comprado o invitado
  const algo = v.lista.some((s) => s.tipo !== "cuenta") || v.regalos.length > 0;
  switch (grupo) {
    case "regalo": return regalo;
    case "poco": return !regalo && v.sellos >= SELLOS_PARA_FALTA_POCO;
    case "todas": return algo;
  }
}

/** Primero quien tiene regalo, luego a quien le faltan menos. */
export function ordenarTarjetas(lista: readonly TarjetaDeCliente[]): TarjetaDeCliente[] {
  const peso = (t: TarjetaDeCliente) => {
    const v = tarjetaVisible(t);
    return regalosDisponibles(v).length * 100 + v.sellos;
  };
  return [...lista].sort((a, b) => peso(b) - peso(a) || a.clienteId - b.clienteId);
}

const sellos = (n: number) => (n === 1 ? "1 sello" : `${n} sellos`);
const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? "";

/** "Lleva 5 de 8 sellos: le faltan 3." */
export function resumenDeTarjeta(t: TarjetaSellos): string {
  const n = faltan(t);
  if (t.sellos === 0) return `Todavía sin sellos: junta ${t.meta} y se lleva un decant gratis.`;
  return `Lleva ${t.sellos} de ${sellos(t.meta)}: le ${n === 1 ? "falta 1" : `faltan ${n}`}.`;
}

/** Con cuenta: cómo va y la idea de invitar amigos. */
export function mensajeDeSellos(nombre: string, t: TarjetaSellos): string {
  const regalo = regalosDisponibles(t)[0];
  const tarjeta = `${PAGINA}/${HASH_MI_CUENTA}`;
  if (regalo) {
    return `Hola ${primerNombre(nombre)}, ¡ya te ganaste un decant gratis de hasta $${regalo.valor} en Coco & Cuero! Dime cuál quieres y te lo aparto. Aquí ves tu tarjeta: ${tarjeta}`;
  }
  const n = faltan(t);
  return `Hola ${primerNombre(nombre)}, llevas ${t.sellos} de ${sellos(t.meta)} en Coco & Cuero: te ${n === 1 ? "falta 1" : `faltan ${n}`} para tu decant gratis. Si un amigo tuyo compra su primer decant, también ganas un sello. Aquí ves tu tarjeta y tu enlace para invitar: ${tarjeta}`;
}

/** Sin cuenta: lo que ya tiene guardado y el enlace para abrirla. */
export function mensajeDeEnlaceConSellos(nombre: string, alAbrir: TarjetaSellos, enlace: string): string {
  const regalo = regalosDisponibles(alAbrir)[0];
  const lleva = regalo
    ? `¡ya te ganaste un decant gratis de hasta $${regalo.valor} en Coco & Cuero! Para usarlo, abre tu cuenta aquí`
    : `gracias por comprar en Coco & Cuero. Ya tenemos tarjeta: con ${sellos(alAbrir.meta)} te llevas un decant gratis, y al abrir tu cuenta tienes ${alAbrir.sellos} de ${sellos(alAbrir.meta)}. Guárdalos aquí`;
  return `Hola ${primerNombre(nombre)}, ${lleva}: ${enlace}\nSolo pones una contraseña y después entras con tu WhatsApp. (El enlace sirve una vez y vence en 7 días.)`;
}

export function mensajeDeContrasena(nombre: string, enlace: string): string {
  return `Hola ${primerNombre(nombre)}, aquí pones tu contraseña nueva de Coco & Cuero: ${enlace}\n(Sirve una vez y vence mañana. Si no la pediste, ignora este mensaje.)`;
}

export class ServicioLealtad {
  constructor(private readonly repo: RepositorioLealtad) {}

  /** La tarjeta de un cliente; null si falta la migración 040 o no lleva tarjeta (mostrador, admin, de baja). */
  async cargar(clienteId: number): Promise<TarjetaDeCliente | null> {
    return (await this.repo.cargar(clienteId))?.[0] ?? null;
  }

  /** Todas las tarjetas; null si falta la migración 040. */
  cargarTodas(): Promise<TarjetaDeCliente[] | null> {
    return this.repo.cargar(null);
  }

  /** Libro del Círculo contra la tarjeta; null si falta la migración 042. Primero lo que no coincide. */
  async cargarComparacion(): Promise<ComparacionDeLibro[] | null> {
    const r = await this.repo.compararLibro();
    return r && [...r].sort((a, b) => Number(a.coincide) - Number(b.coincide) || a.clienteId - b.clienteId);
  }

  guardarPadrino(clienteId: number, padrinoId: number | null): Promise<void> {
    return this.repo.guardarPadrino(clienteId, padrinoId);
  }

  crearEnlaceContrasena(clienteId: number): Promise<{ codigo: string; venceEn: string }> {
    return this.repo.crearEnlaceContrasena(clienteId);
  }

  /** Entrega el regalo y devuelve el número de pedido. */
  async usarRegalo(clienteId: number, regalo: Regalo, d: { presentacionId: number | null; ml: number | null; precioLista: number; forma: FormaPago | null }): Promise<number> {
    if (!d.presentacionId) throw new ErrorDeValidacion([{ campo: "perfume", mensaje: "Elige el perfume." }]);
    if (!d.ml) throw new ErrorDeValidacion([{ campo: "ml", mensaje: "Elige el tamaño." }]);
    if (!(d.precioLista > 0)) throw new ErrorDeValidacion([{ campo: "ml", mensaje: "Ese decant no tiene precio. Ponlo en Decants → Ajustes." }]);
    const paga = diferenciaDeRegalo(d.precioLista, regalo);
    if (paga > 0 && !d.forma) throw new ErrorDeValidacion([{ campo: "forma", mensaje: "Elige cómo pagó la diferencia." }]);
    return this.repo.usarRegalo({ clienteId, presentacionId: d.presentacionId, ml: d.ml, precioLista: d.precioLista, forma: paga > 0 ? d.forma : null });
  }
}

export function crearServicioLealtad(): ServicioLealtad {
  return new ServicioLealtad(new RepositorioLealtadSupabase());
}
