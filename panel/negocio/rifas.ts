/**
 * Rifas: boletos numerados del 1 al N, a nombre de quien los aparta,
 * pagados o por cobrar, y el sorteo (al azar en la base, entre los
 * boletos pagados, o el número que salió si sorteaste por fuera).
 *
 * Aquí van las cuentas y las validaciones; la pantalla solo pinta.
 */
import type { BoletoRifa, DatosRifas, Rifa, RifaEditable } from "../../compartido/tipos";
import type { RepositorioRifas } from "../datos/contratos";
import { RepositorioRifasSupabase } from "../datos/repositorio-rifas";
import { ErrorDeValidacion, type ProblemaDeCampo } from "./errores";
import { normalizarTelefono } from "./ventas";

export const MAX_BOLETOS = 1000;

export function rifaNueva(): RifaEditable {
  return { id: null, nombre: "", premio: "", presentacionId: null, costoPremio: 0, precioBoleto: 50, boletos: 100, fechaSorteo: null, notas: null };
}

export function aEditable(r: Rifa): RifaEditable {
  const { id, nombre, premio, presentacionId, costoPremio, precioBoleto, boletos, fechaSorteo, notas } = r;
  return { id, nombre, premio, presentacionId, costoPremio, precioBoleto, boletos, fechaSorteo, notas };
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
  if (!Number.isFinite(r.precioBoleto) || r.precioBoleto <= 0) p.push({ campo: "precioBoleto", mensaje: "El boleto debe costar más de $0." });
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
    paraCubrirPremio: Math.ceil(r.costoPremio / r.precioBoleto),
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

const pesos = (n: number) => "$" + n.toLocaleString("es-MX", { maximumFractionDigits: 2 });

/** Mensaje para mandar por WhatsApp o pegar en historias: los números que siguen libres. */
export function textoDisponibles(r: Rifa, boletos: BoletoRifa[]): string {
  const libres = numerosLibres(r, boletos);
  const fecha = fmtFechaSorteo(r.fechaSorteo);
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
  if (r.estado !== "abierta") p.push({ campo: "numeros", mensaje: "Esta rifa ya se sorteó." });
  const ocupados = new Set(boletos.map((b) => b.numero));
  if (a.numeros.length === 0) p.push({ campo: "numeros", mensaje: "Toca los números que quiere." });
  else if (a.numeros.some((n) => !Number.isInteger(n) || n < 1 || n > r.boletos || ocupados.has(n))) {
    p.push({ campo: "numeros", mensaje: "Alguno de esos números ya no está libre." });
  }
  if (a.nombre.trim().length === 0) p.push({ campo: "nombreComprador", mensaje: "¿A nombre de quién?" });
  if (a.telefono.trim() && !normalizarTelefono(a.telefono)) p.push({ campo: "telefono", mensaje: "WhatsApp de 10 dígitos, o déjalo vacío." });
  return p;
}

export class ServicioRifas {
  constructor(private readonly repo: RepositorioRifas) {}

  cargar(): Promise<DatosRifas> {
    return this.repo.cargar();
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

  cambiarPagado(rifaId: number, numeros: number[], pagado: boolean): Promise<void> {
    return this.repo.cambiarPagado(rifaId, numeros, pagado);
  }

  liberar(rifaId: number, numeros: number[]): Promise<void> {
    return this.repo.liberar(rifaId, numeros);
  }

  /** numero null = al azar entre los pagados. */
  async sortear(r: Rifa, boletos: BoletoRifa[], numero: number | null): Promise<number> {
    if (r.estado !== "abierta") throw new ErrorDeValidacion([{ campo: "sorteo", mensaje: "Esta rifa ya se sorteó." }]);
    const pagados = boletos.filter((b) => b.pagado);
    if (pagados.length === 0) throw new ErrorDeValidacion([{ campo: "sorteo", mensaje: "Todavía no hay boletos pagados." }]);
    if (numero !== null && !pagados.some((b) => b.numero === numero)) {
      throw new ErrorDeValidacion([{ campo: "numeroGanador", mensaje: "Ese número no está vendido y pagado." }]);
    }
    return this.repo.sortear(r.id, numero);
  }
}

export function crearServicioRifas() {
  return new ServicioRifas(new RepositorioRifasSupabase());
}
