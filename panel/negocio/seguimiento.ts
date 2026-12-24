/**
 * Seguimiento a clientes: a quién conviene escribirle hoy, por qué y qué
 * decirle. La base decide quién sale en la lista (migración 050); aquí
 * van los textos y los resultados. Nada se envía solo: se abre WhatsApp
 * y tú confirmas que lo mandaste.
 */
import { HASH_MI_CUENTA } from "../../compartido/lealtad";
import type { ClienteAdmin, Mensaje, SeguimientoPendiente, TarjetaDeCliente, TipoSeguimiento } from "../../compartido/tipos";
import type { RepositorioParticipantes, RepositorioSeguimiento } from "../datos/contratos";
import { RepositorioParticipantesSupabase } from "../datos/repositorio-participantes";
import { RepositorioSeguimientoSupabase } from "../datos/repositorio-seguimiento";
import { ErrorDeValidacion } from "./errores";
import { LUGAR_DEL_ENLACE, textoDeCuenta } from "./participantes";
import { PAGINA } from "./ventas";

/** Los motivos en el orden en que conviene atenderlos. */
export const MOTIVOS: { tipo: TipoSeguimiento; titulo: string; ayuda: string }[] = [
  { tipo: "vence", titulo: "Su decant gratis está por vencer", ayuda: "Le quedan 10 días o menos para usarlo." },
  { tipo: "regalo", titulo: "Ya ganaron un decant gratis", ayuda: "Avísales para que vengan por él." },
  { tipo: "caducan", titulo: "Sus sellos están por caducar", ayuda: "Les quedan 15 días o menos si no compran." },
  { tipo: "poco", titulo: "Les falta poco", ayuda: "A uno o dos sellos de su decant gratis." },
  { tipo: "cuenta", titulo: "Invitar a abrir su cuenta", ayuda: "Ya tienen sellos guardados y no lo saben. Se invita una vez y se recuerda otra, a los 7 días." },
  { tipo: "compra", titulo: "Preguntar cómo les fue", ayuda: "Recibieron su perfume hace 4 a 15 días." },
  { tipo: "volver", titulo: "Hace tiempo que no compran", ayuda: "Su última compra fue hace 45 a 120 días." },
];

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "America/Mexico_City" });
const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? "";
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const SIN_PROMOCIONES = "Si prefieres no recibir promociones, dímelo y ya no te escribo.";

const producto = (d: SeguimientoPendiente["datos"]) => `${d.perfume ?? "tu perfume"}${d.decantMl ? ` (decant de ${d.decantMl} ml)` : ""}`;
const dias = (desde: string, ahora: Date) => Math.max(0, Math.floor((ahora.getTime() - Date.parse(desde)) / 86_400_000));

/** Por qué sale en la lista, en una línea. */
export function motivoDe(s: SeguimientoPendiente, ahora = new Date()): string {
  const d = s.datos;
  switch (s.tipo) {
    case "vence":
    case "regalo":
      return `Decant gratis de hasta $${d.valor ?? 0}${d.venceEn ? `, vence el ${fecha.format(new Date(d.venceEn))}` : ""}`;
    case "caducan":
      return `${plural(d.sellos ?? 0, "sello", "sellos")}${d.caducanEn ? `, caducan el ${fecha.format(new Date(d.caducanEn))}` : ""}`;
    case "poco":
      return `Lleva ${d.sellos ?? 0} de ${d.meta ?? 8} sellos`;
    case "cuenta":
      return `${d.regalos ? "Ya ganó un decant gratis" : `Tendría ${d.sellos ?? 0} de ${d.meta ?? 8} sellos`}${d.veces ? " · recordatorio" : ""}`;
    case "compra":
    case "volver":
      return `${producto(d)}${d.entregadoEn ? `, hace ${plural(dias(d.entregadoEn, ahora), "día", "días")}` : ""}`;
  }
}

/** El texto sugerido; se puede cambiar antes de abrir WhatsApp. `tarjeta` solo se usa en la primera invitación. */
export function textoDeSeguimiento(s: SeguimientoPendiente, nombre: string, tarjeta: TarjetaDeCliente | null = null): string {
  const d = s.datos;
  const hola = `Hola ${primerNombre(nombre)}`;
  const suTarjeta = `${PAGINA}/${HASH_MI_CUENTA}`;
  switch (s.tipo) {
    case "vence":
      return `${hola}, tu decant gratis de hasta $${d.valor ?? 0} en Coco & Cuero vence${d.venceEn ? ` el ${fecha.format(new Date(d.venceEn))}` : " pronto"}. Dime cuál quieres y te lo aparto. Aquí ves tu tarjeta: ${suTarjeta}`;
    case "regalo":
      return `${hola}, ¡ya te ganaste un decant gratis de hasta $${d.valor ?? 0} en Coco & Cuero! Dime cuál quieres y te lo aparto.${d.venceEn ? ` Lo puedes usar hasta el ${fecha.format(new Date(d.venceEn))}.` : ""} Aquí ves tu tarjeta: ${suTarjeta}`;
    case "caducan":
      return `${hola}, tienes ${plural(d.sellos ?? 0, "sello guardado", "sellos guardados")} en Coco & Cuero y caducan${d.caducanEn ? ` el ${fecha.format(new Date(d.caducanEn))}` : " pronto"}. Con un decant antes de esa fecha los conservas y sumas otro. Aquí ves tu tarjeta: ${suTarjeta}\n${SIN_PROMOCIONES}`;
    case "poco": {
      const n = Math.max(1, (d.meta ?? 8) - (d.sellos ?? 0));
      return `${hola}, ¡ya casi! Te ${n === 1 ? "falta 1 sello" : `faltan ${n} sellos`} para tu decant gratis en Coco & Cuero. También ganas uno si un amigo tuyo compra su primer decant. Aquí ves tu tarjeta y tu enlace para invitar: ${suTarjeta}\n${SIN_PROMOCIONES}`;
    }
    case "cuenta": {
      if (!d.veces) return textoDeCuenta(nombre, tarjeta);
      const uno = Boolean(d.regalos) || d.sellos === 1;
      const guardado = d.regalos ? "tu decant gratis sigue guardado" : uno ? "tu sello sigue guardado" : `tus ${d.sellos ?? 0} sellos siguen guardados`;
      return `${hola}, ${guardado} en Coco & Cuero. Solo falta que abras tu cuenta para ${uno ? "usarlo" : "usarlos"}: ${LUGAR_DEL_ENLACE}\nPones una contraseña y después entras con tu WhatsApp. (El enlace sirve una vez y vence en 7 días.) ${SIN_PROMOCIONES}`;
    }
    case "compra":
      return `${hola}, ¿qué tal te ha ido con ${producto(d)}? Me gustaría saber si te gustó. Si quieres probar otro aroma parecido, dime y te recomiendo. · Coco & Cuero`;
    case "volver":
      return `${hola}, ¿cómo vas con ${producto(d)}? Si ya se te está acabando te aparto otro, o te recomiendo algo del mismo estilo. Aquí está el catálogo: ${PAGINA}\n${SIN_PROMOCIONES} · Coco & Cuero`;
  }
}

/** El mensaje de ese mismo aviso que abriste en WhatsApp y falta confirmar. */
export function sinConfirmar(s: SeguimientoPendiente, mensajes: readonly Mensaje[]): Mensaje | null {
  return mensajes.reduce<Mensaje | null>((u, m) => (m.clienteId === s.clienteId && m.clave === s.clave && m.estado === "preparado" && (u === null || m.id > u.id) ? m : u), null);
}

export interface ResultadosDeSeguimiento {
  /** clientes invitados a abrir su cuenta, y cuántos ya la tienen */
  invitados: number;
  abrieron: number;
  /** clientes a los que se les dio seguimiento, y cuántos compraron después del primer mensaje */
  escritos: number;
  /** null = la base no manda la última compra (migración 035) */
  compraron: number | null;
}

/** Solo cuenta lo que confirmaste como enviado. Comprar después no prueba que fue por el mensaje. */
export function resultadosDe(mensajes: readonly Mensaje[], clientes: readonly ClienteAdmin[]): ResultadosDeSeguimiento {
  const porId = new Map(clientes.map((c) => [c.id, c]));
  const invitados = new Set<number>();
  const primero = new Map<number, number>();
  for (const m of mensajes) {
    if (m.enviadoEn === null || m.clienteId === null || (m.clave === null && m.tipo !== "cuenta")) continue;
    if (m.tipo === "cuenta") invitados.add(m.clienteId);
    primero.set(m.clienteId, Math.min(primero.get(m.clienteId) ?? Infinity, Date.parse(m.enviadoEn)));
  }
  const compraron = [...primero].filter(([id, en]) => {
    const ultima = porId.get(id)?.ultimaCompra;
    return ultima ? Date.parse(ultima) > en : false;
  }).length;
  return {
    invitados: invitados.size,
    abrieron: [...invitados].filter((id) => porId.get(id)?.conCuenta).length,
    escritos: primero.size,
    compraron: clientes.some((c) => c.entregados !== null) ? compraron : null,
  };
}

export class ServicioSeguimiento {
  constructor(
    private readonly repo: RepositorioSeguimiento,
    private readonly mensajes: Pick<RepositorioParticipantes, "cargarMensajes" | "marcar">,
  ) {}

  /** null = falta la migración 050. */
  cargarPendientes(): Promise<SeguimientoPendiente[] | null> {
    return this.repo.cargarPendientes();
  }

  /** La lista de hoy y los mensajes guardados. null = falta la migración 050. */
  async cargar(): Promise<{ pendientes: SeguimientoPendiente[]; mensajes: Mensaje[] } | null> {
    const [pendientes, registro] = await Promise.all([this.repo.cargarPendientes(), this.mensajes.cargarMensajes()]);
    return pendientes && registro ? { pendientes, mensajes: registro.mensajes } : null;
  }

  /** Lo guarda como preparado. NO lo envía: eso lo haces tú en WhatsApp. */
  async preparar(s: SeguimientoPendiente, texto: string): Promise<number> {
    if (!texto.trim()) throw new ErrorDeValidacion([{ campo: "texto", mensaje: "Escribe el mensaje." }]);
    return this.repo.preparar(s.clienteId, s.clave, texto.trim());
  }

  confirmar(mensajeId: number): Promise<void> {
    return this.mensajes.marcar(mensajeId, "enviado");
  }

  /** No volver a proponer este aviso. Devuelve su id, para poder deshacer. */
  async omitir(s: SeguimientoPendiente): Promise<number> {
    const id = await this.repo.preparar(s.clienteId, s.clave, "Omitido: no se le escribió.");
    await this.mensajes.marcar(id, "descartado");
    return id;
  }

  /** Vuelve a la lista (queda como preparado). */
  deshacerOmitir(mensajeId: number): Promise<void> {
    return this.mensajes.marcar(mensajeId, "preparado");
  }
}

export function crearServicioSeguimiento(): ServicioSeguimiento {
  return new ServicioSeguimiento(new RepositorioSeguimientoSupabase(), new RepositorioParticipantesSupabase());
}
