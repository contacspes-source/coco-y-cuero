/**
 * Centro de control de Rifas: qué falta hacer, en qué va cada rifa, a
 * quién buscas y las cuentas. Las gratuitas (vienen con la compra) y las
 * que se venden se cuentan aparte: nunca se suman entre sí.
 */
import type { BoletoRifa, CompraDeBoleto, DatosRifas, Rifa } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import { boletosDe, filaDeRifas, fmtFechaSorteo, fmtNumero, repartirParticipacion, resumenRifa, textoVentasSinBoleto } from "./rifas";

type Compras = ReadonlyMap<number, CompraDeBoleto> | null;

/** Hoy en México, "AAAA-MM-DD": el día del sorteo no depende del aparato. */
const diaMexico = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" });
export const hoyEnMexico = (ahora = new Date()): string => diaMexico.format(ahora);

const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

/** Con cuántos días de anticipación un sorteo ya es "próximo". */
const DIAS_PROXIMO = 7;

/** lista: se llenó o ya llegó su día. proxima: se sortea en 7 días o menos. */
export type Situacion = "lista" | "proxima" | "abierta" | "cerrada";

export function situacionDe(r: Rifa, boletos: BoletoRifa[], hoy: string): Situacion {
  if (r.estado !== "abierta") return "cerrada";
  if (boletos.length >= r.boletos) return "lista";
  if (r.fechaSorteo === null) return "abierta";
  const faltan = diasEntre(hoy, r.fechaSorteo);
  return faltan <= 0 ? "lista" : faltan <= DIAS_PROXIMO ? "proxima" : "abierta";
}

export interface Pendiente {
  rifaId: number;
  rifa: string;
  texto: string;
  /** en qué pestaña de la rifa se resuelve */
  pestana: "boletos" | "compradores" | "sorteo";
  urgente: boolean;
}

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que hay que hacer, lo urgente primero. */
export function pendientesDeRifas(datos: DatosRifas, compras: Compras, faltantes: ReadonlyMap<number, number>, hoy: string): Pendiente[] {
  const lista: Pendiente[] = [];
  for (const r of datos.rifas) {
    if (r.estado === "cancelada" || r.archivadaEn !== null) continue;
    const agregar = (texto: string, pestana: Pendiente["pestana"], urgente = false) => lista.push({ rifaId: r.id, rifa: r.nombre, texto, pestana, urgente });
    const boletos = boletosDe(datos, r.id);

    if (r.estado === "sorteada") {
      if (r.ganadorAvisadoEn === null) agregar("Avísale a quien ganó.", "sorteo", true);
      if (r.premioEntregadoEn === null) agregar("Falta entregar el premio.", "sorteo");
      continue;
    }

    const situacion = situacionDe(r, boletos, hoy);
    const reparto = repartirParticipacion(boletos, compras);
    const dias = r.fechaSorteo === null ? null : diasEntre(hoy, r.fechaSorteo);
    if (situacion === "lista") {
      const porque = boletos.length >= r.boletos ? "Ya se llenó" : dias === 0 ? "El sorteo es hoy" : `El sorteo era el ${fmtFechaSorteo(r.fechaSorteo)}`;
      agregar(reparto.participa.length ? `${porque}: ya la puedes sortear.` : `${porque}, pero todavía no participa ningún boleto.`, "sorteo", true);
    } else if (situacion === "proxima") {
      agregar(dias === 1 ? "Se sortea mañana." : `Se sortea en ${dias} días.`, "sorteo");
    }
    // sin una siguiente lista, al llenarse las ventas se quedan sin boleto
    if (r.automatica && filaDeRifas(datos, r.automatica).length === 1) {
      const libres = r.boletos - boletos.length;
      if (libres <= 0) agregar("Prepara la siguiente: las ventas nuevas se quedan sin boleto.", "boletos", true);
      else if (libres <= Math.max(3, Math.ceil(r.boletos * 0.1))) agregar(`${libres === 1 ? "Queda 1 boleto" : `Quedan ${libres} boletos`}: prepara la siguiente para no parar.`, "boletos", true);
    }
    // antes de eso es normal que falte entregar: no hace falta avisarlo
    if (situacion !== "abierta" && reparto.sin_entregar.length) {
      agregar(`${cuantos(reparto.sin_entregar.length, "boleto espera", "boletos esperan")} a que entregues su compra para participar.`, "compradores");
    }
    const sinBoleto = textoVentasSinBoleto(faltantes.get(r.id) ?? 0);
    if (sinBoleto) agregar(sinBoleto, "boletos", true);
    if (!r.automatica && reparto.sin_pagar.length) agregar(`${cuantos(reparto.sin_pagar.length, "boleto apartado sin pagar", "boletos apartados sin pagar")}.`, "compradores");
    const sinWhatsApp = boletos.filter((b) => !b.telefono).length;
    if (sinWhatsApp) agregar(`${cuantos(sinWhatsApp, "boleto sin WhatsApp: si gana, no podrás avisarle", "boletos sin WhatsApp: si ganan, no podrás avisarles")}.`, "compradores");
  }
  return lista.sort((a, b) => Number(b.urgente) - Number(a.urgente));
}

// ------------------------------------------------------------ buscar
export interface Encontrada {
  rifa: Rifa;
  /** los boletos que coinciden; vacío = coincidió la rifa por nombre o premio */
  boletos: BoletoRifa[];
}

/**
 * Busca por rifa, premio, persona, WhatsApp o número de boleto. Con 1 a
 * 4 dígitos es un número de boleto exacto; con más, parte del WhatsApp.
 */
export function buscarEnRifas(datos: DatosRifas, rifas: Rifa[], texto: string): Encontrada[] {
  const palabras = sinAcentos(texto.trim()).split(/\s+/).filter(Boolean);
  if (!palabras.length) return rifas.map((rifa) => ({ rifa, boletos: [] }));
  const digitos = /^[\d\s()+-]+$/.test(texto) ? texto.replace(/\D/g, "") : "";
  // con +52 o 521 al frente también lo encuentra
  const telefono = digitos.length > 10 ? digitos.slice(-10) : digitos;
  const tiene = (...campos: string[]) => palabras.every((p) => sinAcentos(campos.join(" ")).includes(p));
  const coincide = (b: BoletoRifa) => (digitos ? (digitos.length <= 4 ? b.numero === Number(digitos) : (b.telefono ?? "").includes(telefono)) : tiene(b.nombre));
  return rifas
    .map((rifa) => ({ rifa, boletos: boletosDe(datos, rifa.id).filter(coincide), porNombre: tiene(rifa.nombre, rifa.premio) }))
    .filter((x) => x.boletos.length > 0 || x.porNombre)
    .map(({ rifa, boletos }) => ({ rifa, boletos }));
}

/** "Ana Ruiz: 07, 12 · Beto Luna: 09" */
export function textoEncontrados(r: Rifa, boletos: BoletoRifa[], maximo = 4): string {
  const personas = new Map<string, string[]>();
  for (const b of boletos) personas.set(b.nombre, [...(personas.get(b.nombre) ?? []), fmtNumero(b.numero, r.boletos)]);
  const partes = [...personas].map(([nombre, numeros]) => `${nombre}: ${numeros.join(", ")}`);
  return partes.length > maximo ? `${partes.slice(0, maximo).join(" · ")} y ${partes.length - maximo} más` : partes.join(" · ");
}

// ------------------------------------------------------------ cuentas
/**
 * Personas distintas entre esos boletos, con los días en que compraron.
 * Es la misma persona si es el mismo cliente o el mismo WhatsApp. Solo
 * sirve para contar: no une a nadie en la base.
 */
function personas(boletos: BoletoRifa[], compras: Compras): Map<string, Set<string>> {
  const clienteDe = (b: BoletoRifa) => (b.pedidoId === null ? b.clienteId : (compras?.get(b.pedidoId)?.clienteId ?? null));
  const porTelefono = new Map<string, number>();
  for (const b of boletos) {
    const c = clienteDe(b);
    if (c !== null && b.telefono && !porTelefono.has(b.telefono)) porTelefono.set(b.telefono, c);
  }
  const lista = new Map<string, Set<string>>();
  for (const b of boletos) {
    const c = b.telefono ? (porTelefono.get(b.telefono) ?? clienteDe(b)) : clienteDe(b);
    const clave = c !== null ? `c${c}` : b.telefono ? `t${b.telefono}` : `n${sinAcentos(b.nombre.trim())}`;
    const dias = lista.get(clave) ?? new Set<string>();
    const compra = b.pedidoId === null ? undefined : compras?.get(b.pedidoId);
    if (compra) dias.add(diaMexico.format(new Date(compra.creadoEn)));
    lista.set(clave, dias);
  }
  return lista;
}

export interface CuentasGratuitas {
  rifas: number;
  boletos: number;
  participantes: number;
  /** compraron en dos días distintos o más */
  repiten: number;
  /** lo que suman las compras (no canceladas) que dieron boleto */
  vendido: number;
  costoPremios: number;
}

export interface CuentasDePaga {
  rifas: number;
  participantes: number;
  apartados: number;
  pagados: number;
  recaudado: number;
  porCobrar: number;
  costoPremios: number;
  resultado: number;
}

/** null = no hay rifas de ese tipo. Las canceladas no cuentan; las archivadas sí. */
export function cuentasDeRifas(datos: DatosRifas, compras: Compras): { gratuitas: CuentasGratuitas | null; dePaga: CuentasDePaga | null } {
  const vivas = datos.rifas.filter((r) => r.estado !== "cancelada");
  const gratis = vivas.filter((r) => r.automatica !== null);
  const paga = vivas.filter((r) => r.automatica === null);
  const boletosDeTodas = (rifas: Rifa[]) => rifas.flatMap((r) => boletosDe(datos, r.id));
  const costo = (rifas: Rifa[]) => rifas.reduce((s, r) => s + r.costoPremio, 0);

  let gratuitas: CuentasGratuitas | null = null;
  if (gratis.length) {
    const b = boletosDeTodas(gratis);
    const quienes = personas(b, compras);
    gratuitas = {
      rifas: gratis.length,
      boletos: b.length,
      participantes: quienes.size,
      repiten: [...quienes.values()].filter((dias) => dias.size > 1).length,
      vendido: b.reduce((s, x) => {
        const c = x.pedidoId === null ? undefined : compras?.get(x.pedidoId);
        return s + (c && c.estado !== "cancelado" ? c.precioPactado : 0);
      }, 0),
      costoPremios: costo(gratis),
    };
  }

  let dePaga: CuentasDePaga | null = null;
  if (paga.length) {
    const resumenes = paga.map((r) => resumenRifa(r, boletosDe(datos, r.id)));
    const suma = (campo: "apartados" | "pagados" | "recaudado" | "porCobrarMonto") => resumenes.reduce((s, x) => s + x[campo], 0);
    dePaga = {
      rifas: paga.length,
      participantes: personas(boletosDeTodas(paga), compras).size,
      apartados: suma("apartados"),
      pagados: suma("pagados"),
      recaudado: suma("recaudado"),
      porCobrar: suma("porCobrarMonto"),
      costoPremios: costo(paga),
      resultado: suma("recaudado") - costo(paga),
    };
  }
  return { gratuitas, dePaga };
}
