/**
 * Rifas: boletos numerados del 1 al N, a nombre de quien los aparta,
 * pagados o por cobrar, y el sorteo (al azar en la base, entre los
 * boletos pagados, o el número que salió si sorteaste por fuera).
 *
 * Aquí van las cuentas y las validaciones; la pantalla solo pinta.
 */
import type { ActaSorteo, BoletoDeVenta, BoletoRifa, CompraDeBoleto, DatosRifas, EventoRifa, PedidoAdmin, Perfume, Rifa, RifaEditable, TipoRifaAutomatica } from "../../compartido/tipos";
import type { PasoDelGanador, RepositorioRifas } from "../datos/contratos";
import { RepositorioRifasSupabase } from "../datos/repositorio-rifas";
import { esMostrador } from "./busqueda";
import { ErrorDeValidacion, type ProblemaDeCampo } from "./errores";
import { normalizarTelefono, type ClienteDeVenta } from "./ventas";

export const MAX_BOLETOS = 1000;

export function rifaNueva(): RifaEditable {
  return { id: null, nombre: "", premio: "", presentacionId: null, costoPremio: 0, precioBoleto: 50, boletos: 100, fechaSorteo: null, notas: null, automatica: null };
}

export const NOMBRE_TIPO_AUTOMATICA: Record<TipoRifaAutomatica, { plural: string; cada: string; uno: string }> = {
  decant: { plural: "decants", cada: "cada decant vendido", uno: "un decant" },
  frasco: { plural: "botellas", cada: "cada botella vendida", uno: "una botella" },
  body_mist: { plural: "body mist", cada: "cada body mist vendido", uno: "un body mist" },
};

/** Rifa que se llena sola con las ventas: 50 boletos, gratis con la compra. */
export function rifaAutomaticaNueva(tipo: TipoRifaAutomatica): RifaEditable {
  return { ...rifaNueva(), nombre: `Rifa de ${NOMBRE_TIPO_AUTOMATICA[tipo].plural}`, precioBoleto: 0, boletos: 50, automatica: tipo };
}

/** Las automáticas abiertas de ese tipo, en el orden en que se llenan: la actual y, si ya la preparaste, la siguiente. */
export function filaDeRifas(datos: DatosRifas, tipo: TipoRifaAutomatica): Rifa[] {
  return datos.rifas.filter((r) => r.automatica === tipo && r.estado === "abierta").sort((a, b) => a.id - b.id);
}

const libresDe = (datos: DatosRifas, r: Rifa): number => resumenRifa(r, boletosDe(datos, r.id)).libres;

/** A la que entra hoy una venta de ese tipo: la más vieja con lugar (la misma regla que la base). Sin lugar en ninguna, la última. */
export function rifaAutomaticaAbierta(datos: DatosRifas, tipo: TipoRifaAutomatica): Rifa | null {
  const fila = filaDeRifas(datos, tipo);
  return fila.find((r) => libresDe(datos, r) > 0) ?? fila.at(-1) ?? null;
}

/** La que ya dejaste lista para cuando esta se llene. */
export function siguienteDe(datos: DatosRifas, r: Rifa): Rifa | null {
  if (!r.automatica || r.estado !== "abierta") return null;
  return filaDeRifas(datos, r.automatica).find((x) => x.id > r.id) ?? null;
}

/** La que se tiene que llenar antes de que esta empiece. null = no espera a nadie. */
export function esperaA(datos: DatosRifas, r: Rifa): Rifa | null {
  if (!r.automatica || r.estado !== "abierta") return null;
  return filaDeRifas(datos, r.automatica).find((x) => x.id < r.id && libresDe(datos, x) > 0) ?? null;
}

export interface RifaAbierta {
  rifa: Rifa;
  libres: number;
  /** los de esta más los de la siguiente, si ya está lista */
  libresEnTotal: number;
  siguiente: Rifa | null;
}
export type RifasAbiertas = Record<TipoRifaAutomatica, RifaAbierta | null>;

export const SIN_RIFAS_ABIERTAS: RifasAbiertas = { decant: null, frasco: null, body_mist: null };

/** Las rifas automáticas a las que entran las ventas de hoy, con los números que les quedan. */
export function rifasAbiertas(datos: DatosRifas): RifasAbiertas {
  const de = (tipo: TipoRifaAutomatica): RifaAbierta | null => {
    const rifa = rifaAutomaticaAbierta(datos, tipo);
    if (!rifa) return null;
    return {
      rifa,
      libres: libresDe(datos, rifa),
      libresEnTotal: filaDeRifas(datos, tipo).reduce((n, r) => n + libresDe(datos, r), 0),
      siguiente: siguienteDe(datos, rifa),
    };
  };
  return { decant: de("decant"), frasco: de("frasco"), body_mist: de("body_mist") };
}

/** Lo que hace falta saber de una pieza vendida para saber en qué rifa entra. */
export interface PiezaParaRifa {
  esDecant: boolean;
  esBodyMist: boolean;
}

/**
 * En qué rifa entra esa pieza (la misma regla que boleto_por_venta, en la
 * base): el decant en la de decants; el body mist en la suya y, si no hay
 * una abierta, en la de botellas; lo demás en la de botellas.
 */
export function rifaQueToca<T>(abiertas: Record<TipoRifaAutomatica, T | null>, pieza: PiezaParaRifa): T | null {
  if (pieza.esDecant) return abiertas.decant;
  return (pieza.esBodyMist ? abiertas.body_mist : null) ?? abiertas.frasco;
}

/** Las rifas en las que entran esas piezas, sin repetir. */
export function rifasQueTocan(abiertas: RifasAbiertas, piezas: PiezaParaRifa[]): RifaAbierta[] {
  return [...new Set(piezas.map((p) => rifaQueToca(abiertas, p)))].filter((r): r is RifaAbierta => r !== null);
}

/** Las ventas que dan boleto, juntas por rifa: que una esté llena no le quita su boleto a la otra. */
export function ventasPorRifa(abiertas: RifasAbiertas, ventas: (PiezaParaRifa & { pedidoId: number })[]): number[][] {
  return rifasQueTocan(abiertas, ventas).map((r) => ventas.filter((v) => rifaQueToca(abiertas, v) === r).map((v) => v.pedidoId));
}

/** Las presentaciones que son de un body mist. */
export function presentacionesBodyMist(perfumes: Pick<Perfume, "tipo" | "presentaciones">[]): Set<number> {
  return new Set(perfumes.filter((p) => p.tipo === "Body mist").flatMap((p) => p.presentaciones.map((pr) => pr.id)));
}

/** "Rifa de decants" → "Rifa de decants #2"; "… #2" → "… #3". */
export function nombreSiguiente(nombre: string): string {
  const m = /^(.*?)\s*#(\d+)$/.exec(nombre.trim());
  return m ? `${m[1]} #${Number(m[2]) + 1}` : `${nombre.trim()} #2`;
}

/** La siguiente igual: mismo premio, boletos y tipo. */
export function rifaSiguiente(r: Rifa): RifaEditable {
  return { ...aEditable(r), id: null, nombre: nombreSiguiente(r.nombre).slice(0, 80), fechaSorteo: null };
}

/**
 * Con una rifa automática abierta, la venta necesita los datos del
 * cliente: sin nombre no hay a quién darle el boleto, y al nuevo se le
 * pide su WhatsApp para avisarle si gana.
 */
export function problemasPorRifa(abierta: Rifa | null, c: ClienteDeVenta): ProblemaDeCampo[] {
  if (!abierta) return [];
  if (c.tipo === "mostrador") return [{ campo: "cliente", mensaje: `Está abierta la ${abierta.nombre}: busca o crea al cliente para darle su boleto.` }];
  if (c.tipo === "nuevo" && !normalizarTelefono(c.telefono)) {
    return [{ campo: "cliente-telefono", mensaje: "Para la rifa: su WhatsApp de 10 dígitos, para avisarle si gana." }];
  }
  return [];
}

type BoletoDado = Extract<BoletoDeVenta, { motivo: "boleto" | "ya_tenia" }>;

/** "Quedan 43 de 50." o que se llenó y qué sigue. */
function comoQuedo(b: BoletoDado): string {
  if (b.libres > 0) return `Quedan ${b.libres} de ${b.boletos}.`;
  return b.siguiente ? `¡Ya se llenó! Sortéala en Rifas; las próximas ventas entran a la ${b.siguiente}.` : "¡Ya se llenó! Sortéala en Rifas.";
}

/** Lo que se le dice a Jorge después de registrar la venta (null = nada que decir). */
export function textoBoletoDeVenta(b: BoletoDeVenta | null): { texto: string; alerta: boolean } | null {
  if (!b) return null;
  switch (b.motivo) {
    case "boleto":
    case "ya_tenia":
      return { texto: `🎟️ Entró a la ${b.rifa} con el boleto ${fmtNumero(b.numero, b.boletos)}. ${comoQuedo(b)}`, alerta: b.libres === 0 };
    case "llena":
      return { texto: `La ${b.rifa} ya está llena: este cliente no entró. Sortéala en Rifas y abre la siguiente.`, alerta: true };
    default:
      return null;
  }
}

/**
 * Lo que se le dice a Jorge cuando una venta de varios (decants o
 * perfumes) da un boleto por cada uno. Con uno solo es igual que
 * textoBoletoDeVenta. Si la rifa se llenó a la mitad de la venta, dice
 * cuáles quedaron en cada una.
 */
export function textoBoletosDeVentas(res: (BoletoDeVenta | null)[]): { texto: string; alerta: boolean } | null {
  const dados = res.filter((b): b is BoletoDado => b?.motivo === "boleto" || b?.motivo === "ya_tenia");
  const llena = res.find((b): b is Extract<BoletoDeVenta, { motivo: "llena" }> => b?.motivo === "llena");
  if (dados.length === 0) return textoBoletoDeVenta(llena ?? null);
  if (dados.length === 1 && !llena) return textoBoletoDeVenta(dados[0]!);
  const porRifa = new Map<number, BoletoDado[]>();
  for (const b of dados) porRifa.set(b.rifaId, [...(porRifa.get(b.rifaId) ?? []), b]);
  const grupos = [...porRifa.values()];
  const entro = `🎟️ Entró ${grupos.map((g) => `a la ${g[0]!.rifa} con ${g.length === 1 ? "1 boleto" : `${g.length} boletos`}: ${g.map((b) => fmtNumero(b.numero, b.boletos)).join(", ")}`).join("; y ")}.`;
  const faltaron = res.filter((b) => b?.motivo === "llena").length;
  if (faltaron > 0) return { texto: `${entro} Se llenó: ${faltaron === 1 ? "faltó 1" : `faltaron ${faltaron}`}. Sortéala y abre la siguiente.`, alerta: true };
  // el que dejó menos libres es el último que se dio
  const ultimos = grupos.map((g) => g.reduce((u, b) => (b.libres < u.libres ? b : u)));
  if (ultimos.length === 1) return { texto: `${entro} ${comoQuedo(ultimos[0]!)}`, alerta: ultimos[0]!.libres === 0 };
  const llenas = ultimos.filter((b) => b.libres === 0);
  return { texto: `${entro}${llenas.length ? ` ¡Ya se llenó la ${llenas.map((b) => b.rifa).join(" y la ")}! Sortéala en Rifas.` : ""}`, alerta: llenas.length > 0 };
}

export function aEditable(r: Rifa): RifaEditable {
  const { id, nombre, premio, presentacionId, costoPremio, precioBoleto, boletos, fechaSorteo, notas, automatica } = r;
  return { id, nombre, premio, presentacionId, costoPremio, precioBoleto, boletos, fechaSorteo, notas, automatica };
}

export function boletosDe(datos: DatosRifas, rifaId: number): BoletoRifa[] {
  return datos.boletos.filter((b) => b.rifaId === rifaId).sort((a, b) => a.numero - b.numero);
}

/** "007" en una rifa de 100 boletos: todos los números con el mismo ancho. */
export function fmtNumero(numero: number, boletos: number): string {
  return String(numero).padStart(String(boletos).length, "0");
}

export function validarRifa(r: RifaEditable, apartados: BoletoRifa[] = []): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (r.nombre.trim().length < 2) p.push({ campo: "nombre", mensaje: "Ponle nombre a la rifa." });
  if (r.premio.trim().length < 2) p.push({ campo: "premio", mensaje: "Escribe cuál es el premio." });
  // en las automáticas el boleto viene con la compra: puede ser $0
  if (!Number.isFinite(r.precioBoleto) || r.precioBoleto < 0 || (r.precioBoleto === 0 && !r.automatica)) {
    p.push({ campo: "precioBoleto", mensaje: "El boleto debe costar más de $0." });
  }
  if (!Number.isInteger(r.boletos) || r.boletos < 2 || r.boletos > MAX_BOLETOS) {
    p.push({ campo: "boletos", mensaje: `De 2 a ${MAX_BOLETOS} boletos.` });
  } else {
    const mayor = Math.max(0, ...apartados.map((b) => b.numero));
    if (r.boletos < mayor) p.push({ campo: "boletos", mensaje: `Ya apartaste el ${mayor}; no puedes dejar menos boletos.` });
  }
  if (!Number.isFinite(r.costoPremio) || r.costoPremio < 0) p.push({ campo: "costoPremio", mensaje: "El costo no puede ser negativo." });
  return p;
}

export interface ResumenRifa {
  apartados: number;
  pagados: number;
  porCobrar: number;
  libres: number;
  /** dinero ya cobrado */
  recaudado: number;
  /** dinero de boletos apartados sin pagar */
  porCobrarMonto: number;
  /** si vendes y cobras todos */
  siSeVendenTodos: number;
  /** cobrado menos lo que te cuesta el premio */
  ganancia: number;
  /** boletos pagados que necesitas para cubrir el premio */
  paraCubrirPremio: number;
}

export function resumenRifa(r: Rifa, boletos: BoletoRifa[]): ResumenRifa {
  const apartados = boletos.length;
  const pagados = boletos.filter((b) => b.pagado).length;
  const recaudado = pagados * r.precioBoleto;
  return {
    apartados,
    pagados,
    porCobrar: apartados - pagados,
    libres: r.boletos - apartados,
    recaudado,
    porCobrarMonto: (apartados - pagados) * r.precioBoleto,
    siSeVendenTodos: r.boletos * r.precioBoleto,
    ganancia: recaudado - r.costoPremio,
    paraCubrirPremio: r.precioBoleto > 0 ? Math.ceil(r.costoPremio / r.precioBoleto) : 0,
  };
}

export function numerosLibres(r: Rifa, boletos: BoletoRifa[]): number[] {
  const ocupados = new Set(boletos.map((b) => b.numero));
  const libres: number[] = [];
  for (let n = 1; n <= r.boletos; n++) if (!ocupados.has(n)) libres.push(n);
  return libres;
}

export interface Comprador {
  nombre: string;
  telefono: string | null;
  numeros: number[];
  pagados: number;
  porPagar: number;
}

/** Boletos agrupados por persona (mismo nombre y teléfono), quien debe más primero. */
export function compradores(boletos: BoletoRifa[]): Comprador[] {
  const mapa = new Map<string, Comprador>();
  for (const b of boletos) {
    const clave = `${b.nombre.trim().toLowerCase()}|${b.telefono ?? ""}`;
    const c = mapa.get(clave) ?? { nombre: b.nombre.trim(), telefono: b.telefono, numeros: [], pagados: 0, porPagar: 0 };
    c.numeros.push(b.numero);
    if (b.pagado) c.pagados++;
    else c.porPagar++;
    mapa.set(clave, c);
  }
  return [...mapa.values()].sort((a, b) => b.porPagar - a.porPagar || a.nombre.localeCompare(b.nombre, "es"));
}

const fechaLarga = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
export function fmtFechaSorteo(fecha: string | null): string | null {
  return fecha ? fechaLarga.format(new Date(`${fecha}T12:00:00Z`)) : null;
}

/**
 * ¿Ese boleto entra al sorteo? La misma regla que boleto_participa en la
 * base: pagado y, si viene de una compra, ya entregada (aunque la deba).
 * Sin poder leer la compra se cuenta como que sí: la base decide.
 */
export type Participacion = "participa" | "sin_pagar" | "sin_entregar" | "cancelada";
export function participacion(b: BoletoRifa, compra: Pick<CompraDeBoleto, "estado"> | null): Participacion {
  if (compra?.estado === "cancelado") return "cancelada";
  if (!b.pagado) return "sin_pagar";
  return compra && compra.estado !== "entregado" ? "sin_entregar" : "participa";
}

/** Los boletos de la rifa, repartidos por si entran o no al sorteo. */
export function repartirParticipacion(boletos: BoletoRifa[], compras: ReadonlyMap<number, Pick<CompraDeBoleto, "estado">> | null): Record<Participacion, BoletoRifa[]> {
  const r: Record<Participacion, BoletoRifa[]> = { participa: [], sin_pagar: [], sin_entregar: [], cancelada: [] };
  for (const b of boletos) r[participacion(b, b.pedidoId === null ? null : (compras?.get(b.pedidoId) ?? null))].push(b);
  return r;
}

/** "Los 5 de compras sin entregar no entran…": por qué no participan algunos. null = entran todos. */
export function textoNoParticipan(x: Record<Participacion, BoletoRifa[]>): string | null {
  const boletos = (n: number) => (n === 1 ? "1 boleto" : `${n} boletos`);
  const partes = [
    x.sin_entregar.length ? `${boletos(x.sin_entregar.length)} de compras sin entregar (entran cuando las entregues)` : null,
    x.sin_pagar.length ? `${boletos(x.sin_pagar.length)} sin pagar` : null,
    x.cancelada.length ? `${boletos(x.cancelada.length)} de ventas canceladas` : null,
  ].filter((p) => p !== null);
  return partes.length ? `No entran: ${partes.join(", ")}.` : null;
}

const pesos = (n: number) => "$" + n.toLocaleString("es-MX", { maximumFractionDigits: 2 });

/** Mensaje para mandar por WhatsApp o pegar en historias: los números que siguen libres. */
export function textoDisponibles(r: Rifa, boletos: BoletoRifa[]): string {
  const libres = numerosLibres(r, boletos);
  const fecha = fmtFechaSorteo(r.fechaSorteo);
  // automática: el boleto viene con la compra, no se aparta ni se escoge
  if (r.automatica) {
    return [
      `🎟️ ${r.nombre}`,
      `🎁 Premio: ${r.premio}`,
      fecha ? `📅 Sorteo: ${fecha}` : null,
      "",
      libres.length ? `Llévate un boleto gratis con cada ${NOMBRE_TIPO_AUTOMATICA[r.automatica].uno.replace(/^una? /, "")} que compres. ${libres.length === 1 ? "Queda 1 lugar" : `Quedan ${libres.length} lugares`}.` : "¡Ya se llenó! Muy pronto el sorteo.",
      "",
      "Pide el tuyo por WhatsApp · Coco & Cuero",
    ]
      .filter((x) => x !== null)
      .join("\n");
  }
  return [
    `🎟️ Rifa: ${r.nombre}`,
    `🎁 Premio: ${r.premio}`,
    `💵 Boleto: ${pesos(r.precioBoleto)}`,
    fecha ? `📅 Sorteo: ${fecha}` : null,
    "",
    libres.length ? `Números disponibles (${libres.length}):` : "¡Ya no quedan números!",
    libres.length ? libres.map((n) => fmtNumero(n, r.boletos)).join(" ") : null,
    "",
    "Aparta el tuyo por WhatsApp · Coco & Cuero",
  ]
    .filter((x) => x !== null)
    .join("\n");
}

export function mensajeComprador(r: Rifa, c: Comprador): string {
  const numeros = c.numeros.map((n) => fmtNumero(n, r.boletos)).join(", ");
  const fecha = fmtFechaSorteo(r.fechaSorteo);
  if (r.automatica) {
    return `Hola ${c.nombre}, gracias por tu compra. ${c.numeros.length === 1 ? "Tu boleto" : "Tus boletos"} de la "${r.nombre}" (${r.premio}): ${numeros}.${fecha ? ` El sorteo es el ${fecha}.` : ""} ¡Mucha suerte! · Coco & Cuero`;
  }
  const cuenta =
    c.porPagar === 0
      ? "Ya están pagados, ¡mucha suerte!"
      : `Te falta pagar ${pesos(c.porPagar * r.precioBoleto)} (${c.porPagar} boleto${c.porPagar === 1 ? "" : "s"}).`;
  return `Hola ${c.nombre}, tus boletos de la rifa "${r.nombre}" (${r.premio}): ${numeros}. ${cuenta}${fecha ? ` El sorteo es el ${fecha}.` : ""}`;
}

export function mensajeGanador(r: Rifa, b: BoletoRifa): string {
  return `¡Hola ${b.nombre}! Tu boleto ${fmtNumero(b.numero, r.boletos)} ganó la rifa "${r.nombre}": ${r.premio}. Escríbenos para acordar la entrega. ¡Felicidades! · Coco & Cuero`;
}

/** WhatsApp sin destinatario: tú eliges a quién o a qué grupo mandarlo. */
export function enlaceCompartir(texto: string): string {
  return "https://wa.me/?text=" + encodeURIComponent(texto);
}

export interface Apartado {
  numeros: number[];
  nombre: string;
  telefono: string;
  pagado: boolean;
}

export function validarApartado(r: Rifa, boletos: BoletoRifa[], a: Apartado): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (r.estado !== "abierta") p.push({ campo: "numeros", mensaje: yaCerrada(r) });
  const ocupados = new Set(boletos.map((b) => b.numero));
  if (a.numeros.length === 0) p.push({ campo: "numeros", mensaje: "Toca los números que quiere." });
  else if (a.numeros.some((n) => !Number.isInteger(n) || n < 1 || n > r.boletos || ocupados.has(n))) {
    p.push({ campo: "numeros", mensaje: "Alguno de esos números ya no está libre." });
  }
  if (a.nombre.trim().length === 0) p.push({ campo: "nombreComprador", mensaje: "¿A nombre de quién?" });
  if (a.telefono.trim() && !normalizarTelefono(a.telefono)) p.push({ campo: "telefono", mensaje: "WhatsApp de 10 dígitos, o déjalo vacío." });
  return p;
}

const yaCerrada = (r: Rifa) => (r.estado === "cancelada" ? "Esta rifa se canceló." : "Esta rifa ya se sorteó.");

/** Los que dio una venta y cuentan: los de una rifa cancelada no, y su venta puede entrar a otra. */
function boletosVigentes(datos: DatosRifas): BoletoRifa[] {
  const canceladas = new Set(datos.rifas.filter((r) => r.estado === "cancelada").map((r) => r.id));
  return datos.boletos.filter((b) => b.pedidoId !== null && !canceladas.has(b.rifaId));
}

/** Las que se ven en la lista (abiertas primero) y las archivadas. */
export function repartirRifas(rifas: Rifa[]): { aLaVista: Rifa[]; archivadas: Rifa[] } {
  const cerrada = (r: Rifa) => Number(r.estado !== "abierta");
  return {
    aLaVista: rifas.filter((r) => r.archivadaEn === null).sort((a, b) => cerrada(a) - cerrada(b)),
    archivadas: rifas.filter((r) => r.archivadaEn !== null),
  };
}

const horaDelSorteo = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeStyle: "medium", timeZone: "America/Mexico_City" });
export const fmtHoraDelSorteo = (instante: string): string => horaDelSorteo.format(new Date(instante));

const MOTIVO_FUERA: Record<ActaSorteo["fuera"][number]["motivo"], string> = {
  sin_pagar: "sin pagar",
  sin_entregar: "compra sin entregar",
  cancelada: "venta cancelada",
};

/**
 * El acta para guardar o enseñar. Del ganador solo van los últimos 4
 * dígitos de su teléfono: este archivo se puede compartir.
 */
export function textoActa(a: ActaSorteo): string {
  const n = (x: number) => fmtNumero(x, a.boletos);
  const numeros = a.participantes.map((p) => p.numero).join(",");
  return [
    "ACTA DE SORTEO · Coco & Cuero",
    "",
    `Rifa: ${a.rifa}`,
    `Premio: ${a.premio}`,
    `Fecha y hora: ${fmtHoraDelSorteo(a.sorteadoEn)} (hora del centro de México)`,
    `Modalidad: ${a.modalidad === "azar" ? "al azar, en la base de datos" : "número sorteado por fuera"}`,
    a.evidencia ? `De dónde salió el número: ${a.evidencia}` : null,
    "",
    `NÚMERO GANADOR: ${n(a.numero)}`,
    `Ganador: ${a.ganador}${a.telefono ? ` (WhatsApp terminado en ${a.telefono.slice(-4)})` : ""}`,
    "",
    `PARTICIPARON ${a.participantes.length} DE ${a.boletos} NÚMEROS`,
    ...a.participantes.map((p) => `${n(p.numero)}  ${p.nombre}`),
    ...(a.fuera.length ? ["", `NO PARTICIPARON (${a.fuera.length})`, ...a.fuera.map((p) => `${n(p.numero)}  ${p.nombre}: ${MOTIVO_FUERA[p.motivo] ?? p.motivo}`)] : []),
    ...(a.semilla
      ? [
          "",
          "CÓMO COMPROBARLO",
          `Semilla: ${a.semilla}`,
          `Texto: ${a.semilla}|${numeros}`,
          "1. Calcula el SHA-256 de ese texto.",
          "2. Toma sus primeros 15 dígitos hexadecimales como un número.",
          `3. Divídelo entre ${a.participantes.length}. El residuo más 1 es el lugar del ganador en la lista de participantes.`,
        ]
      : []),
    "",
  ]
    .filter((x) => x !== null)
    .join("\n");
}

const NOMBRE_EVENTO: Record<string, string> = {
  creada: "Se creó la rifa",
  editada: "Se cambiaron los datos",
  sorteada: "Se sorteó",
  cancelada: "Se canceló",
  archivada: "Se archivó",
  restaurada: "Regresó a la lista",
  ganador_avisado: "Se le avisó al ganador",
  aviso_quitado: "Se quitó el aviso al ganador",
  premio_entregado: "Se entregó el premio",
  entrega_quitada: "Se quitó la entrega del premio",
  apartado: "Apartado",
  cobrado: "Pagado",
  pago_quitado: "Se quitó el pago",
  liberado: "Liberado",
  cambiado: "Cambió de datos",
};

/** Hablan de la rifa ya sorteada, no de un boleto, aunque traigan el número ganador. */
const DE_LA_RIFA = new Set(["archivada", "restaurada", "editada", "ganador_avisado", "aviso_quitado", "premio_entregado", "entrega_quitada"]);

/** "Boleto 07 · Ana · Liberado: ya no quiso" */
export function textoEvento(e: EventoRifa, boletos: number): string {
  const que = `${NOMBRE_EVENTO[e.tipo] ?? e.tipo}${e.motivo ? `: ${e.motivo}` : ""}`;
  if (e.numero === null) return que;
  if (e.tipo === "sorteada") return `${que}: ganó el ${fmtNumero(e.numero, boletos)}`;
  if (DE_LA_RIFA.has(e.tipo)) return que;
  return [`Boleto ${fmtNumero(e.numero, boletos)}`, e.nombre, que].filter(Boolean).join(" · ");
}

/** "3 ventas se quedaron sin su boleto." null = ninguna. */
export function textoVentasSinBoleto(ventas: number): string | null {
  return ventas > 0 ? (ventas === 1 ? "1 venta entregada se quedó sin su boleto." : `${ventas} ventas entregadas se quedaron sin su boleto.`) : null;
}

function exigirMotivo(motivo: string): string {
  const m = motivo.trim();
  if (m.length < 3) throw new ErrorDeValidacion([{ campo: "motivo", mensaje: "Escribe el motivo." }]);
  return m.slice(0, 300);
}

/**
 * Clientes que ya te compraron antes de abrir la rifa automática: las
 * ventas entregadas de su tipo (decant, botella o body mist), con nombre de cliente,
 * que todavía no han dado boleto en NINGUNA rifa (un perfume, un boleto:
 * una cotización de 5 perfumes son 5 ventas y 5 boletos).
 * `fuera`: las que nunca dan boleto (no quiso participar o fue regalo).
 * La más vieja primero, para que los números sigan el orden de compra.
 */
export function ventasSinBoleto(r: Rifa, pedidos: PedidoAdmin[], datos: DatosRifas, bodyMist: ReadonlySet<number>, fuera: ReadonlySet<number> = new Set()): PedidoAdmin[] {
  if (!r.automatica || r.estado !== "abierta") return [];
  const tipos: Record<TipoRifaAutomatica, Rifa | null> = {
    decant: rifaAutomaticaAbierta(datos, "decant"),
    frasco: rifaAutomaticaAbierta(datos, "frasco"),
    body_mist: rifaAutomaticaAbierta(datos, "body_mist"),
  };
  const conBoleto = new Set(boletosVigentes(datos).map((b) => b.pedidoId));
  return pedidos
    .filter(
      (p) =>
        p.estado === "entregado" &&
        rifaQueToca(tipos, { esDecant: p.decantMl !== null, esBodyMist: bodyMist.has(p.presentacionId) })?.id === r.id &&
        !!p.clienteNombre?.trim() &&
        !esMostrador({ nombre: p.clienteNombre }) &&
        !conBoleto.has(p.id) &&
        !fuera.has(p.id),
    )
    .sort((a, b) => a.creadoEn.localeCompare(b.creadoEn) || a.id - b.id);
}

/**
 * Los boletos que ya dieron las ventas de una compra (p. ej. una
 * cotización entregada: un boleto por perfume) y las ventas que faltan.
 */
export function boletosDeCompra(datos: DatosRifas, pedidoIds: number[]): { boletos: { rifa: Rifa | null; boleto: BoletoRifa }[]; sinBoleto: number[] } {
  const porPedido = new Map(boletosVigentes(datos).map((b) => [b.pedidoId!, b]));
  return {
    boletos: pedidoIds
      .map((id) => porPedido.get(id))
      .filter((b): b is BoletoRifa => !!b)
      .map((boleto) => ({ rifa: datos.rifas.find((r) => r.id === boleto.rifaId) ?? null, boleto })),
    sinBoleto: pedidoIds.filter((id) => !porPedido.has(id)),
  };
}

/** "Lattafa Khamrah · 100 ml" o "Versace Eros · decant 5 ml". */
export function textoCompra(c: Pick<CompraDeBoleto, "marca" | "perfume" | "ml" | "decantMl">): string {
  const perfume = [c.marca, c.perfume].filter(Boolean).join(" ") || "Perfume";
  return `${perfume}${c.decantMl ? ` · decant ${c.decantMl} ml` : c.ml ? ` · ${c.ml} ml` : ""}`;
}

export interface ResultadoVentasAnteriores {
  dados: number;
  /** ventas que se quedaron sin boleto porque la rifa se llenó */
  sinLugar: number;
  /** a cuáles entraron, en orden (dos si una se llenó a la mitad) */
  rifas: string[];
}

export function textoVentasAnteriores(r: Rifa, x: ResultadoVentasAnteriores): { texto: string; alerta: boolean } {
  const dados = x.dados === 1 ? "1 cliente entró" : `${x.dados} clientes entraron`;
  const donde = `a la ${x.rifas.length ? x.rifas.join(" y a la ") : r.nombre}`;
  if (x.sinLugar > 0) return { texto: `${dados} ${donde}. Se llenó: ${x.sinLugar} ya no alcanzaron. Sortéala y abre la siguiente.`, alerta: true };
  return { texto: `${dados} ${donde}.`, alerta: false };
}

export class ServicioRifas {
  constructor(private readonly repo: RepositorioRifas) {}

  cargar(): Promise<DatosRifas> {
    return this.repo.cargar();
  }

  /** Qué compró cada boleto, por número de venta. Los apartados a mano no tienen venta. */
  async comprasDeBoletos(boletos: BoletoRifa[]): Promise<Map<number, CompraDeBoleto>> {
    const ids = [...new Set(boletos.map((b) => b.pedidoId).filter((x): x is number => x !== null))];
    if (ids.length === 0) return new Map();
    return new Map((await this.repo.comprasDeBoletos(ids)).map((c) => [c.id, c]));
  }

  async guardar(r: RifaEditable, apartados: BoletoRifa[] = []): Promise<number> {
    const problemas = validarRifa(r, apartados);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.guardar({ ...r, nombre: r.nombre.trim(), premio: r.premio.trim(), notas: r.notas?.trim() || null });
  }

  borrar(rifaId: number): Promise<void> {
    return this.repo.borrar(rifaId);
  }

  async apartar(r: Rifa, boletos: BoletoRifa[], a: Apartado): Promise<void> {
    const problemas = validarApartado(r, boletos, a);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    const numeros = [...new Set(a.numeros)].sort((x, y) => x - y);
    await this.repo.apartar(r.id, numeros, a.nombre.trim(), a.telefono.trim() ? normalizarTelefono(a.telefono) : null, a.pagado);
  }

  cobrar(rifaId: number, numeros: number[]): Promise<void> {
    return this.repo.cambiarPagado(rifaId, numeros, true, null);
  }

  async quitarPago(rifaId: number, numeros: number[], motivo: string): Promise<void> {
    await this.repo.cambiarPagado(rifaId, numeros, false, exigirMotivo(motivo));
  }

  /** Un boleto pagado de una rifa que se vende no se libera: primero se quita el pago. */
  async liberar(r: Rifa, boletos: BoletoRifa[], motivo: string): Promise<void> {
    if (!r.automatica && boletos.some((b) => b.pagado)) {
      throw new ErrorDeValidacion([{ campo: "numeros", mensaje: "Ese boleto está pagado: primero quita el pago." }]);
    }
    await this.repo.liberar(r.id, boletos.map((b) => b.numero), exigirMotivo(motivo));
  }

  async cancelar(rifaId: number, motivo: string): Promise<void> {
    await this.repo.cancelar(rifaId, exigirMotivo(motivo));
  }

  archivar(rifaId: number, archivar: boolean): Promise<void> {
    return this.repo.archivar(rifaId, archivar);
  }

  marcarGanador(rifaId: number, paso: PasoDelGanador, hecho: boolean): Promise<void> {
    return this.repo.marcarGanador(rifaId, paso, hecho);
  }

  acta(rifaId: number): Promise<ActaSorteo | null> {
    return this.repo.acta(rifaId);
  }

  historial(rifaId: number): Promise<EventoRifa[]> {
    return this.repo.historial(rifaId);
  }

  /** Cuántas ventas entregadas se quedaron sin boleto, por rifa automática abierta. */
  ventasSinBoleto(): Promise<Map<number, number>> {
    return this.repo.ventasSinBoleto();
  }

  /** Después de registrar una venta: el cliente entra solo a la rifa automática abierta. */
  boletoPorVenta(pedidoId: number): Promise<BoletoDeVenta | null> {
    return this.repo.boletoPorVenta(pedidoId);
  }

  /** El cliente no quiso participar (o cambió de opinión). false = falta la migración 044 y no se pudo recordar. */
  async marcarSinRifa(pedidoIds: number[], sinRifa: boolean): Promise<boolean> {
    return pedidoIds.length === 0 ? true : this.repo.marcarSinRifa([...new Set(pedidoIds)], sinRifa);
  }

  async ventasQueNoParticipan(): Promise<{ noQuiso: Set<number>; regalo: Set<number> }> {
    const x = await this.repo.ventasQueNoParticipan();
    return { noQuiso: new Set(x.noQuiso), regalo: new Set(x.regalo) };
  }

  /**
   * Al entregar un pedido que se registró antes: su boleto, si esa venta
   * no dio ya uno (al registrarla, o en una rifa anterior ya sorteada).
   * null = no había nada que dar.
   */
  async boletoAlEntregar(pedidoId: number): Promise<BoletoDeVenta | null> {
    if (boletosVigentes(await this.repo.cargar()).some((b) => b.pedidoId === pedidoId)) return null;
    return this.repo.boletoPorVenta(pedidoId);
  }

  /**
   * Le da boleto a cada venta anterior elegida, una por una y en orden
   * (la base pone el siguiente número libre). Si la rifa se llena, para.
   */
  async boletosPorVentasAnteriores(pedidoIds: number[]): Promise<ResultadoVentasAnteriores> {
    if (pedidoIds.length === 0) throw new ErrorDeValidacion([{ campo: "ventas", mensaje: "Elige al menos un cliente." }]);
    let dados = 0;
    const rifas = new Set<string>();
    for (let i = 0; i < pedidoIds.length; i++) {
      const b = await this.repo.boletoPorVenta(pedidoIds[i]!);
      if (!b) throw new ErrorDeValidacion([{ campo: "ventas", mensaje: "Falta aplicar en Supabase la migración 026 (rifas automáticas)." }]);
      if (b.motivo === "llena") return { dados, sinLugar: pedidoIds.length - i, rifas: [...rifas] };
      if (b.motivo === "boleto") {
        dados++;
        rifas.add(b.rifa);
      }
    }
    return { dados, sinLugar: 0, rifas: [...rifas] };
  }

  /** numero null = al azar entre los que participan. Con número, `evidencia` dice de dónde salió. */
  async sortear(r: Rifa, boletos: BoletoRifa[], numero: number | null, compras: ReadonlyMap<number, CompraDeBoleto> | null = null, evidencia = ""): Promise<number> {
    if (r.estado !== "abierta") throw new ErrorDeValidacion([{ campo: "sorteo", mensaje: yaCerrada(r) }]);
    const pagados = boletos.filter((b) => b.pagado);
    if (pagados.length === 0) throw new ErrorDeValidacion([{ campo: "sorteo", mensaje: "Todavía no hay boletos pagados." }]);
    if (numero !== null && !pagados.some((b) => b.numero === numero)) {
      throw new ErrorDeValidacion([{ campo: "numeroGanador", mensaje: "Ese número no está vendido y pagado." }]);
    }
    const { participa } = repartirParticipacion(boletos, compras);
    if (participa.length === 0) throw new ErrorDeValidacion([{ campo: "sorteo", mensaje: "Ningún boleto participa todavía: entrega primero sus compras." }]);
    if (numero !== null && !participa.some((b) => b.numero === numero)) {
      throw new ErrorDeValidacion([{ campo: "numeroGanador", mensaje: "Ese número es de una compra que no se ha entregado." }]);
    }
    const de = evidencia.trim();
    if (numero !== null && de.length < 3) {
      throw new ErrorDeValidacion([{ campo: "evidencia", mensaje: "Escribe de dónde salió: queda en el acta." }]);
    }
    return this.repo.sortear(r.id, numero, numero === null ? null : de.slice(0, 500));
  }
}

export function crearServicioRifas() {
  return new ServicioRifas(new RepositorioRifasSupabase());
}
