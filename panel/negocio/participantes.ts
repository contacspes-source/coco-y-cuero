/**
 * Participantes de las rifas: quién es cada quien, sus boletos, premios
 * y permisos, y los mensajes de WhatsApp que se le preparan.
 *
 * Nadie se une solo: un boleto es de un cliente si viene de su venta o
 * si tú lo ligaste. Si solo coincide el WhatsApp o el nombre, se avisa.
 * Abrir WhatsApp deja el mensaje «preparado»; «enviado» lo dices tú.
 */
import type { BoletoRifa, ClienteAdmin, CompraDeBoleto, DatosRifas, EstadoMensaje, Mensaje, MensajesYPermisos, Permiso, Rifa, TarjetaDeCliente, TipoMensaje, TipoMensajeRifa, TipoPermiso } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import type { RepositorioParticipantes } from "../datos/contratos";
import { RepositorioParticipantesSupabase } from "../datos/repositorio-participantes";
import { posiblesDuplicados } from "./clientes";
import { ErrorDeValidacion } from "./errores";
import { mensajeDeEnlaceConSellos } from "./lealtad";
import { fmtFechaSorteo, fmtNumero, mensajeComprador, mensajeGanador, NOMBRE_TIPO_AUTOMATICA, participacion } from "./rifas";
import { mensajeEnlaceCuenta, puedeEnlazarCuenta } from "./ventas";

type Compras = ReadonlyMap<number, CompraDeBoleto> | null;

// ------------------------------------------------------------ quién es quién
export interface Participante {
  /** "c12" cliente · "t3312345678" solo WhatsApp · "nana ruiz" solo nombre */
  clave: string;
  clienteId: number | null;
  nombre: string;
  telefono: string | null;
  /** es cliente y todavía no crea su cuenta en la página */
  sinCuenta: boolean;
  boletos: BoletoRifa[];
}

const compraDe = (b: BoletoRifa, compras: Compras) => (b.pedidoId === null ? null : (compras?.get(b.pedidoId) ?? null));

export function claveDe(b: BoletoRifa, compras: Compras): string {
  const cliente = compraDe(b, compras)?.clienteId ?? b.clienteId;
  if (cliente !== null) return `c${cliente}`;
  return b.telefono ? `t${b.telefono}` : `n${sinAcentos(b.nombre.trim())}`;
}

/** Todos los que tienen boletos en esos datos, por nombre. Del cliente se usan sus datos de hoy. */
export function participantes(datos: DatosRifas, compras: Compras, clientes: readonly ClienteAdmin[]): Participante[] {
  const porId = new Map(clientes.map((c) => [c.id, c]));
  const mapa = new Map<string, Participante>();
  for (const b of datos.boletos) {
    const clave = claveDe(b, compras);
    let p = mapa.get(clave);
    if (!p) {
      const clienteId = clave.startsWith("c") ? Number(clave.slice(1)) : null;
      const c = clienteId === null ? undefined : porId.get(clienteId);
      p = { clave, clienteId, nombre: c?.nombre.trim() ?? b.nombre.trim(), telefono: c?.telefono ?? b.telefono, sinCuenta: puedeEnlazarCuenta(c), boletos: [] };
      mapa.set(clave, p);
    }
    p.boletos.push(b);
  }
  return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Clientes que podrían ser esta misma persona. Solo una pista: no une nada. */
export function parecidos(p: Participante, clientes: readonly ClienteAdmin[]): ClienteAdmin[] {
  const yo: Pick<ClienteAdmin, "id" | "nombre" | "telefono" | "rol"> = { id: p.clienteId ?? 0, nombre: p.nombre, telefono: p.telefono, rol: "cliente" };
  const suyos = new Set(posiblesDuplicados(yo, clientes).map((c) => c.id));
  return clientes.filter((c) => suyos.has(c.id));
}

export interface ResumenParticipante {
  rifas: number;
  boletos: number;
  /** de boletos vendidos: lo pagado y lo que falta */
  pagado: number;
  debeBoletos: number;
  /** lo que falta pagar de las compras que le dieron boleto */
  debeCompras: number;
  comprado: number;
  /** días distintos en que compró con boleto */
  dias: number;
  premios: Rifa[];
}

const diaMexico = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" });

export function resumenDeParticipante(p: Participante, datos: DatosRifas, compras: Compras): ResumenParticipante {
  const rifas = new Map(datos.rifas.map((r) => [r.id, r]));
  // lo de una rifa cancelada no cuenta; sus ventas pueden estar en la siguiente
  const vivos = p.boletos.filter((b) => rifas.get(b.rifaId)?.estado !== "cancelada");
  const x: ResumenParticipante = { rifas: new Set(vivos.map((b) => b.rifaId)).size, boletos: vivos.length, pagado: 0, debeBoletos: 0, debeCompras: 0, comprado: 0, dias: 0, premios: [] };
  const dias = new Set<string>();
  for (const b of vivos) {
    const r = rifas.get(b.rifaId);
    if (!r) continue;
    if (r.ganador === b.numero && r.estado === "sorteada") x.premios.push(r);
    if (r.automatica === null) {
      if (b.pagado) x.pagado += r.precioBoleto;
      else x.debeBoletos += r.precioBoleto;
    }
    const c = compraDe(b, compras);
    if (c && c.estado !== "cancelado") {
      x.comprado += c.precioPactado;
      x.debeCompras += Math.max(0, c.saldo);
      dias.add(diaMexico.format(new Date(c.creadoEn)));
    }
  }
  x.dias = dias.size;
  return x;
}

export type FiltroParticipantes = "todos" | "sin-whatsapp" | "deben" | "ganadores" | "repiten";
export const FILTROS_PARTICIPANTES: { clave: FiltroParticipantes; nombre: string }[] = [
  { clave: "todos", nombre: "Todos" },
  { clave: "repiten", nombre: "Volvieron a comprar" },
  { clave: "deben", nombre: "Deben" },
  { clave: "sin-whatsapp", nombre: "Sin WhatsApp" },
  { clave: "ganadores", nombre: "Ganadores" },
];

export function estaEnFiltro(p: Participante, r: ResumenParticipante, filtro: FiltroParticipantes): boolean {
  switch (filtro) {
    case "todos": return true;
    case "sin-whatsapp": return p.telefono === null;
    case "deben": return r.debeBoletos + r.debeCompras > 0;
    case "ganadores": return r.premios.length > 0;
    case "repiten": return r.dias > 1;
  }
}

/** Por nombre (sin acentos) o por WhatsApp. */
export function coincideParticipante(p: Participante, texto: string): boolean {
  const limpio = texto.trim();
  if (!limpio) return true;
  if (/^[\d\s()+-]+$/.test(limpio)) return (p.telefono ?? "").includes(limpio.replace(/\D/g, "").slice(-10));
  const nombre = sinAcentos(p.nombre);
  return sinAcentos(limpio).split(/\s+/).every((x) => nombre.includes(x));
}

// ------------------------------------------------------------ permisos
export const NOMBRE_PERMISO: Record<TipoPermiso, { nombre: string; ayuda: string }> = {
  avisos: { nombre: "Avisos de sus rifas", ayuda: "Sus números, pagos y el día del sorteo." },
  promociones: { nombre: "Promociones", ayuda: "Invitaciones a comprar o a la siguiente rifa." },
};

/** La última respuesta del cliente. null = no se le ha preguntado. */
export function permisoVigente(permisos: readonly Permiso[], clienteId: number | null, tipo: TipoPermiso): Permiso | null {
  if (clienteId === null) return null;
  return permisos.filter((x) => x.clienteId === clienteId && x.tipo === tipo).reduce<Permiso | null>((u, x) => (u === null || x.id > u.id ? x : u), null);
}

/** Qué permiso pide cada mensaje. Al ganador siempre se le avisa. */
const PERMISO_DE: Record<TipoMensaje, TipoPermiso | null> = {
  confirmacion: "avisos",
  recordatorio_pago: "avisos",
  aviso_sorteo: "avisos",
  ganador: null,
  seguimiento: "promociones",
  cuenta: "promociones",
  vence: "promociones",
  regalo: "promociones",
  caducan: "promociones",
  poco: "promociones",
  compra: "promociones",
  volver: "promociones",
};

/** Por qué no se le puede mandar ese mensaje. null = sí se puede. La base revisa lo mismo. */
export function impedimento(p: Pick<Participante, "clienteId" | "telefono">, tipo: TipoMensaje, permisos: readonly Permiso[]): string | null {
  if (!p.telefono) return "No tiene WhatsApp registrado.";
  const permiso = PERMISO_DE[tipo];
  if (permiso && permisoVigente(permisos, p.clienteId, permiso)?.acepta === false) {
    return permiso === "avisos" ? "Pidió no recibir avisos de rifas." : "Pidió no recibir promociones.";
  }
  return null;
}

// ------------------------------------------------------------ mensajes
export const NOMBRE_MENSAJE: Record<TipoMensaje, string> = {
  confirmacion: "Confirmar sus números",
  recordatorio_pago: "Recordar el pago",
  aviso_sorteo: "Avisar del sorteo",
  ganador: "Avisar que ganó",
  seguimiento: "Agradecer e invitar",
  cuenta: "Invitar a crear su cuenta",
  vence: "Avisar que vence su regalo",
  regalo: "Avisar de su decant gratis",
  caducan: "Avisar que caducan sus sellos",
  poco: "Decirle que le falta poco",
  compra: "Preguntar cómo le fue",
  volver: "Invitar a volver",
};
export const NOMBRE_ESTADO_MENSAJE: Record<EstadoMensaje, string> = { preparado: "Sin confirmar", enviado: "Enviado", descartado: "No se envió" };

/** Los boletos que siguen contando: sin los de ventas canceladas. */
const vigentes = (boletos: BoletoRifa[], compras: Compras) => boletos.filter((b) => participacion(b, compraDe(b, compras)) !== "cancelada");

/** Qué mensajes tienen sentido hoy para quien tiene esos boletos de la rifa; el primero es el sugerido. */
export function mensajesPosibles(r: Rifa, suyos: BoletoRifa[], compras: Compras, sinCuenta = false): TipoMensajeRifa[] {
  const boletos = vigentes(suyos, compras);
  if (!boletos.length || r.estado === "cancelada") return [];
  const cuenta: TipoMensajeRifa[] = sinCuenta ? ["cuenta"] : [];
  if (r.estado === "sorteada") return [...(boletos.some((b) => b.numero === r.ganador) ? (["ganador", "seguimiento"] as const) : (["seguimiento"] as const)), ...cuenta];
  const debe = r.automatica === null && boletos.some((b) => !b.pagado);
  return [...(debe ? (["recordatorio_pago"] as const) : []), "confirmacion", "aviso_sorteo", ...cuenta];
}

const pesos = (n: number) => "$" + n.toLocaleString("es-MX", { maximumFractionDigits: 2 });

/**
 * Donde va el enlace personal en la invitación a crear su cuenta. El
 * enlace de verdad se crea al abrir WhatsApp (uno nuevo anula el
 * anterior) y no queda en el historial.
 */
export const LUGAR_DEL_ENLACE = "[enlace personal]";

/** Con tarjeta dice cuántos sellos ya tiene guardados. */
export function textoDeCuenta(nombre: string, tarjeta: TarjetaDeCliente | null): string {
  const texto = tarjeta ? mensajeDeEnlaceConSellos(nombre, tarjeta.alAbrir, LUGAR_DEL_ENLACE) : mensajeEnlaceCuenta(nombre, LUGAR_DEL_ENLACE);
  return `${texto} Si prefieres no recibir promociones, dímelo y ya no te escribo.`;
}

/** Sus envíos de ese mensaje. La invitación a la cuenta es una sola, sin importar por cuál rifa salió. */
export const previosDe = (mensajes: readonly Mensaje[], rifaId: number, tipo: TipoMensaje): Mensaje[] =>
  mensajes.filter((m) => m.tipo === tipo && (tipo === "cuenta" || m.rifaId === rifaId));

/** El texto sugerido. Se puede cambiar antes de abrir WhatsApp. */
export function textoMensaje(tipo: Exclude<TipoMensajeRifa, "cuenta">, r: Rifa, nombre: string, suyos: BoletoRifa[], compras: Compras): string {
  const boletos = vigentes(suyos, compras).sort((a, b) => a.numero - b.numero);
  const lista = (x: BoletoRifa[]) => x.map((b) => fmtNumero(b.numero, r.boletos)).join(", ");
  const fecha = fmtFechaSorteo(r.fechaSorteo);
  switch (tipo) {
    case "confirmacion": {
      const pagados = boletos.filter((b) => b.pagado).length;
      return mensajeComprador(r, { nombre, telefono: null, numeros: boletos.map((b) => b.numero), pagados, porPagar: boletos.length - pagados });
    }
    case "recordatorio_pago": {
      const deben = boletos.filter((b) => !b.pagado);
      return `Hola ${nombre}, te recuerdo que ${deben.length === 1 ? "tu boleto" : "tus boletos"} ${lista(deben)} de la rifa "${r.nombre}" ${deben.length === 1 ? "sigue apartado" : "siguen apartados"}. Falta pagar ${pesos(deben.length * r.precioBoleto)} para que ${deben.length === 1 ? "entre" : "entren"} al sorteo${fecha ? ` del ${fecha}` : ""}. ¿Te paso los datos? · Coco & Cuero`;
    }
    case "aviso_sorteo": {
      const entran = boletos.filter((b) => participacion(b, compraDe(b, compras)) === "participa");
      const esperan = boletos.filter((b) => participacion(b, compraDe(b, compras)) === "sin_entregar");
      const deben = boletos.filter((b) => participacion(b, compraDe(b, compras)) === "sin_pagar");
      const partes = [
        entran.length ? `Participas con: ${lista(entran)}.` : null,
        esperan.length ? `${esperan.length === 1 ? "Entra" : "Entran"} cuando recibas tu compra: ${lista(esperan)}.` : null,
        deben.length ? `${deben.length === 1 ? "Entra" : "Entran"} al pagarse: ${lista(deben)}.` : null,
      ].filter(Boolean);
      return `Hola ${nombre}, ${fecha ? `la "${r.nombre}" se sortea el ${fecha}` : `ya casi es el sorteo de la "${r.nombre}"`}. Premio: ${r.premio}. ${partes.join(" ")} ¡Mucha suerte! · Coco & Cuero`;
    }
    case "ganador": {
      const suyo = boletos.find((b) => b.numero === r.ganador);
      return suyo ? mensajeGanador(r, { ...suyo, nombre }) : "";
    }
    case "seguimiento": {
      const gano = boletos.some((b) => b.numero === r.ganador);
      const invita = r.automatica ? `Con cada ${NOMBRE_TIPO_AUTOMATICA[r.automatica].uno.replace(/^una? /, "")} que compres participas en la siguiente.` : "Si quieres, te aviso de la siguiente.";
      return `Hola ${nombre}, ${gano ? `¿qué tal tu premio de la "${r.nombre}"? Gracias por participar.` : `gracias por participar en la "${r.nombre}". Salió el número ${fmtNumero(r.ganador ?? 0, r.boletos)}; esta vez no fue el tuyo.`} ${invita} Si prefieres no recibir promociones, dímelo y ya no te escribo. · Coco & Cuero`;
    }
  }
}

const esSuyo = (p: Pick<Participante, "clienteId" | "telefono">, m: Mensaje) => (p.clienteId !== null && m.clienteId === p.clienteId) || (p.telefono !== null && m.telefono === p.telefono);

/** Sus mensajes, lo más nuevo primero. */
export function mensajesDe(p: Pick<Participante, "clienteId" | "telefono">, mensajes: readonly Mensaje[]): Mensaje[] {
  return mensajes.filter((m) => esSuyo(p, m)).sort((a, b) => b.id - a.id);
}

/** El último que confirmaste como enviado. */
export function ultimoEnviado(mensajes: readonly Mensaje[]): Mensaje | null {
  return mensajes.reduce<Mensaje | null>((u, m) => (m.enviadoEn !== null && (u === null || m.enviadoEn > u.enviadoEn!) ? m : u), null);
}

/** A quiénes de esa rifa les toca ese mensaje y todavía no se los envías. */
export function faltanPorEscribir(r: Rifa, tipo: TipoMensajeRifa, lista: readonly Participante[], compras: Compras, x: MensajesYPermisos): Participante[] {
  return lista.filter((p) => {
    const suyos = p.boletos.filter((b) => b.rifaId === r.id);
    // al ganador se le escribe aparte: aquí va el resto
    if (tipo === "seguimiento" && suyos.some((b) => b.numero === r.ganador)) return false;
    return (
      mensajesPosibles(r, suyos, compras, p.sinCuenta).includes(tipo) &&
      impedimento(p, tipo, x.permisos) === null &&
      !previosDe(x.mensajes, r.id, tipo).some((m) => m.estado === "enviado" && esSuyo(p, m))
    );
  });
}

/** De quienes recibieron un mensaje, cuántos compraron (con boleto) después del primero. */
export function volvieronTrasMensaje(lista: readonly Participante[], mensajes: readonly Mensaje[], compras: Compras): { escritos: number; volvieron: number } {
  let escritos = 0;
  let volvieron = 0;
  for (const p of lista) {
    const envios = mensajesDe(p, mensajes).flatMap((m) => (m.enviadoEn === null ? [] : [Date.parse(m.enviadoEn)]));
    if (!envios.length) continue;
    escritos++;
    const primero = Math.min(...envios);
    if (p.boletos.some((b) => { const c = compraDe(b, compras); return c !== null && c.estado !== "cancelado" && Date.parse(c.creadoEn) > primero; })) volvieron++;
  }
  return { escritos, volvieron };
}

// ------------------------------------------------------------ servicio
export class ServicioParticipantes {
  constructor(private readonly repo: RepositorioParticipantes) {}

  /** null = falta la migración 049: la pantalla sirve sin historial. */
  cargarMensajes(): Promise<MensajesYPermisos | null> {
    return this.repo.cargarMensajes();
  }

  /** Lo guarda como preparado. NO lo envía: eso lo haces tú en WhatsApp. */
  async preparar(rifaId: number, tipo: TipoMensajeRifa, telefono: string, texto: string): Promise<number> {
    if (!texto.trim()) throw new ErrorDeValidacion([{ campo: "texto", mensaje: "Escribe el mensaje." }]);
    return this.repo.preparar(rifaId, tipo, telefono, texto.trim());
  }

  marcar(mensajeId: number, estado: EstadoMensaje): Promise<void> {
    return this.repo.marcar(mensajeId, estado);
  }

  async anotarPermiso(clienteId: number, tipo: TipoPermiso, acepta: boolean, como: string): Promise<void> {
    if (como.trim().length < 3) throw new ErrorDeValidacion([{ campo: "motivo", mensaje: "Escribe cómo te lo dijo." }]);
    await this.repo.anotarPermiso(clienteId, tipo, acepta, como.trim().slice(0, 200));
  }

  /** Dice de qué cliente son sus boletos apartados a mano, rifa por rifa. */
  async ligar(p: Participante, clienteId: number): Promise<void> {
    const porRifa = new Map<number, number[]>();
    for (const b of p.boletos) if (b.pedidoId === null) porRifa.set(b.rifaId, [...(porRifa.get(b.rifaId) ?? []), b.numero]);
    for (const [rifaId, numeros] of porRifa) await this.repo.ligar(rifaId, numeros, clienteId);
  }
}

export function crearServicioParticipantes() {
  return new ServicioParticipantes(new RepositorioParticipantesSupabase());
}
