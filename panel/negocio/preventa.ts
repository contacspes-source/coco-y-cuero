/**
 * Cotizaciones y preventa.
 *
 * Le abres una cotización a una persona con varios perfumes y el precio
 * que le das a cada uno (el de la página o uno especial). Si acepta, la
 * misma cotización se vuelve preventa:
 *
 *   Cotizada → Aceptada → Anticipo → Pedida al proveedor → Ya llegó → Entregada
 *   (Cancelada en cualquier momento; si ya tienes los perfumes, se
 *   puede entregar directo)
 *
 * Al entregar, cada pieza se registra como una venta normal (Pedidos,
 * inventario y reportes) con lo que ya pagó; lo que falte va a "Me deben".
 *
 * Aquí van las cuentas, las reglas y los mensajes; la pantalla solo pinta.
 */
import type {
  CambioDeEstado,
  Cotizacion,
  CotizacionEditable,
  EstadoCotizacion,
  FormaPagoPreventa,
  ProductoCotizado,
} from "../../compartido/preventa";
import type { NuevoPedido } from "../../compartido/tipos";
import type { RepositorioPreventa } from "../datos/contratos";
import { RepositorioPreventaSupabase } from "../datos/repositorio-preventa";
import { ErrorDeValidacion, type ProblemaDeCampo } from "./errores";

export const NOMBRE_TIENDA = "Coco & Cuero";

/** Con lo que arranca una cotización nueva (la pantalla recuerda los últimos). */
export const VALORES_INICIALES = { descuentoPct: 0, anticipoPct: 50, diasVigencia: 7 };

export const ESTADOS: Record<EstadoCotizacion, { nombre: string; corto: string; orden: number }> = {
  cotizada: { nombre: "Cotizada", corto: "Cotizada", orden: 0 },
  aceptada: { nombre: "Aceptada", corto: "Aceptada", orden: 1 },
  anticipo: { nombre: "Apartada con anticipo", corto: "Anticipo", orden: 2 },
  pedida: { nombre: "Pedida al proveedor", corto: "Pedida", orden: 3 },
  recibida: { nombre: "Ya llegó", corto: "Llegó", orden: 4 },
  entregada: { nombre: "Entregada", corto: "Entregada", orden: 5 },
  cancelada: { nombre: "Cancelada", corto: "Cancelada", orden: 6 },
};

export const FLUJO: EstadoCotizacion[] = ["cotizada", "aceptada", "anticipo", "pedida", "recibida", "entregada"];

/** El paso que sigue (null si ya terminó o se canceló). */
export function siguienteEstado(e: EstadoCotizacion): EstadoCotizacion | null {
  const i = FLUJO.indexOf(e);
  return i < 0 || i === FLUJO.length - 1 ? null : FLUJO[i + 1]!;
}

/** Texto del botón para avanzar a cada paso. */
export const ACCION_PARA: Partial<Record<EstadoCotizacion, string>> = {
  aceptada: "Aceptó la cotización",
  anticipo: "Ya dejó el anticipo",
  pedida: "Ya lo pedí al proveedor",
  recibida: "Ya llegó",
  entregada: "Entregar",
};

/** ¿Todavía se pueden cambiar perfumes y precios? */
export const esEditable = (c: Pick<Cotizacion, "estado">) => c.estado === "cotizada" || c.estado === "aceptada";

/** Se puede entregar directo (si ya tienes los perfumes) desde que aceptó. */
export const puedeEntregar = (c: Pick<Cotizacion, "estado">) => ESTADOS[c.estado].orden >= 1 && ESTADOS[c.estado].orden <= 4;

// ------------------------------------------------------------------
// Cuentas
// ------------------------------------------------------------------

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Redondea a $10 (hacia arriba por omisión: nunca pierdes centavos). */
export function redondear10(n: number, arriba = true): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const x = Math.round(n * 100) / 100 / 10;
  return (arriba ? Math.ceil(x) : Math.round(x)) * 10;
}

/** Precio con el descuento general, redondeado a $10. */
export function precioConDescuento(precioLista: number, descuentoPct: number): number {
  if (!(descuentoPct > 0)) return precioLista;
  return Math.max(10, redondear10(precioLista * (1 - descuentoPct / 100), false));
}

export interface Totales {
  piezas: number;
  /** a precio de la página */
  lista: number;
  /** lo que le cobras */
  total: number;
  /** lo que se ahorra contra la página */
  ahorro: number;
  /** suma de costos (solo de los que tienen costo) */
  costo: number;
  /** lo cobrado de los que tienen costo − su costo; null si ninguno tiene */
  ganancia: number | null;
  /** cuántos renglones no tienen costo */
  sinCosto: number;
}

export function totales(productos: Pick<ProductoCotizado, "precio" | "precioLista" | "costo" | "cantidad">[]): Totales {
  let piezas = 0;
  let lista = 0;
  let total = 0;
  let costo = 0;
  let conCosto = 0;
  let totalConCosto = 0;
  let sinCosto = 0;
  for (const p of productos) {
    const n = Number.isFinite(p.cantidad) && p.cantidad > 0 ? p.cantidad : 0;
    const precio = Number.isFinite(p.precio) && p.precio > 0 ? p.precio : 0;
    piezas += n;
    lista += p.precioLista * n;
    total += precio * n;
    if (p.costo === null) sinCosto++;
    else {
      conCosto++;
      costo += p.costo * n;
      totalConCosto += precio * n;
    }
  }
  return {
    piezas,
    lista: centavos(lista),
    total: centavos(total),
    ahorro: centavos(Math.max(0, lista - total)),
    costo: centavos(costo),
    ganancia: conCosto ? centavos(totalConCosto - costo) : null,
    sinCosto,
  };
}

export const totalDe = (c: Pick<Cotizacion, "productos">) => totales(c.productos).total;

/** Anticipo para apartar, redondeado a $10 (sin pasarse del total). */
export function anticipoDe(total: number, pct: number): number {
  if (!(total > 0) || !(pct > 0)) return 0;
  return Math.min(total, redondear10((total * pct) / 100));
}

export const pagado = (c: Pick<Cotizacion, "pagos">) => centavos(c.pagos.reduce((s, p) => s + p.monto, 0));
export const saldo = (c: Pick<Cotizacion, "pagos" | "productos">) => Math.max(0, centavos(totalDe(c) - pagado(c)));
export const anticipoPendiente = (c: Pick<Cotizacion, "pagos" | "productos" | "anticipoPct">) =>
  Math.max(0, centavos(anticipoDe(totalDe(c), c.anticipoPct) - pagado(c)));

// ------------------------------------------------------------------
// Fechas (hora de México)
// ------------------------------------------------------------------

export function hoyMx(ahora: Date = new Date()): string {
  return ahora.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
}

export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** "2026-12-09" → "9 dic" */
export function fmtDia(fecha: string | null): string {
  if (!fecha) return "—";
  const [, m, d] = fecha.slice(0, 10).split("-").map(Number);
  return `${d} ${MESES[(m ?? 1) - 1]}`;
}

/** Cotización que no aceptó a tiempo (los precios pudieron cambiar). */
export function vencida(c: Pick<Cotizacion, "estado" | "vigencia">, hoy: string): boolean {
  return c.estado === "cotizada" && c.vigencia !== null && c.vigencia < hoy;
}

// ------------------------------------------------------------------
// Alta, edición y validación
// ------------------------------------------------------------------

export interface PerfumeParaCotizar {
  presentacionId: number;
  marca: string;
  nombre: string;
  ml: number;
  precio: number;
  costo: number | null;
}

export function renglonDe(p: PerfumeParaCotizar, descuentoPct: number): ProductoCotizado {
  return {
    presentacionId: p.presentacionId,
    descripcion: `${p.marca} ${p.nombre} ${p.ml} ml`.slice(0, 160),
    precioLista: p.precio,
    costo: p.costo,
    precio: precioConDescuento(p.precio, descuentoPct),
    cantidad: 1,
  };
}

export function cotizacionNueva(hoy: string, clienteId: number | null, ultimos: Partial<typeof VALORES_INICIALES> = {}): CotizacionEditable {
  const v = { ...VALORES_INICIALES, ...ultimos };
  return {
    id: null,
    clienteId,
    descuentoPct: v.descuentoPct,
    anticipoPct: v.anticipoPct,
    vigencia: sumarDias(hoy, v.diasVigencia),
    entregaEstimada: null,
    notas: null,
    productos: [],
  };
}

export function aEditable(c: Cotizacion): CotizacionEditable {
  return {
    id: c.id,
    clienteId: c.clienteId,
    descuentoPct: c.descuentoPct,
    anticipoPct: c.anticipoPct,
    vigencia: c.vigencia,
    entregaEstimada: c.entregaEstimada,
    notas: c.notas,
    productos: c.productos.map((p) => ({ ...p })),
  };
}

/** La misma lista para otra persona o para re-cotizar una vencida. */
export function copiaDe(c: Cotizacion, hoy: string, clienteId: number | null = c.clienteId): CotizacionEditable {
  return { ...aEditable(c), id: null, clienteId, vigencia: sumarDias(hoy, VALORES_INICIALES.diasVigencia), entregaEstimada: null };
}

export function validarCotizacion(c: CotizacionEditable): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (!c.clienteId) p.push({ campo: "cliente", mensaje: "Elige a quién le cotizas, o créalo." });
  if (c.productos.length === 0) p.push({ campo: "productos", mensaje: "Agrega al menos un perfume." });
  if (c.productos.length > 60) p.push({ campo: "productos", mensaje: "Máximo 60 perfumes por cotización." });
  c.productos.forEach((x, i) => {
    if (!Number.isFinite(x.precio) || x.precio <= 0) p.push({ campo: `producto-${i}`, mensaje: "Pon el precio que le das." });
    else if (!Number.isInteger(x.cantidad) || x.cantidad < 1 || x.cantidad > 99) p.push({ campo: `producto-${i}`, mensaje: "Piezas: de 1 a 99." });
  });
  if (!(c.descuentoPct >= 0) || c.descuentoPct > 90) p.push({ campo: "descuentoPct", mensaje: "De 0 a 90 %." });
  if (!(c.anticipoPct >= 0) || c.anticipoPct > 100) p.push({ campo: "anticipoPct", mensaje: "De 0 a 100 %." });
  return p;
}

/** Renglones con precio por debajo de tu costo (aviso, no bloquea). */
export function bajoCosto(productos: ProductoCotizado[]): number[] {
  return productos.flatMap((p, i) => (p.costo !== null && p.precio < p.costo ? [i] : []));
}

// ------------------------------------------------------------------
// Lista
// ------------------------------------------------------------------

export type FiltroPreventa = "activas" | "cotizadas" | "preventas" | "terminadas";

export const FILTROS: { clave: FiltroPreventa; nombre: string }[] = [
  { clave: "activas", nombre: "Activas" },
  { clave: "cotizadas", nombre: "Cotizaciones" },
  { clave: "preventas", nombre: "Preventas" },
  { clave: "terminadas", nombre: "Terminadas" },
];

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filtrar(lista: Cotizacion[], filtro: FiltroPreventa, texto: string, nombreDe: (clienteId: number) => string): Cotizacion[] {
  const q = sinAcentos(texto.trim());
  return lista.filter((c) => {
    const terminada = c.estado === "entregada" || c.estado === "cancelada";
    if (filtro === "activas" && terminada) return false;
    if (filtro === "cotizadas" && c.estado !== "cotizada" && c.estado !== "aceptada") return false;
    if (filtro === "preventas" && (ESTADOS[c.estado].orden < 2 || terminada)) return false;
    if (filtro === "terminadas" && !terminada) return false;
    if (!q) return true;
    const donde = sinAcentos([`#${c.id}`, nombreDe(c.clienteId), ...c.productos.map((p) => p.descripcion)].join(" "));
    return q.split(/\s+/).every((t) => donde.includes(t));
  });
}

export interface ResumenPreventa {
  /** cotizaciones esperando respuesta (sin vencer) */
  porResponder: number;
  /** anticipos que faltan cobrar de las aceptadas */
  anticiposPorCobrar: number;
  /** con anticipo, falta pedirlas al proveedor */
  porPedir: number;
  /** pedidas o ya llegaron: falta entregar */
  porEntregar: number;
  /** lo que falta cobrar de preventas sin entregar */
  saldoPorCobrar: number;
  /** anticipos que ya tienes de preventas sin entregar */
  anticiposEnMano: number;
}

export function resumen(lista: Cotizacion[], hoy: string): ResumenPreventa {
  const r: ResumenPreventa = { porResponder: 0, anticiposPorCobrar: 0, porPedir: 0, porEntregar: 0, saldoPorCobrar: 0, anticiposEnMano: 0 };
  for (const c of lista) {
    if (c.estado === "cotizada" && !vencida(c, hoy)) r.porResponder++;
    if (c.estado === "aceptada") r.anticiposPorCobrar += anticipoPendiente(c);
    if (c.estado === "anticipo") r.porPedir++;
    if (c.estado === "pedida" || c.estado === "recibida") r.porEntregar++;
    const orden = ESTADOS[c.estado].orden;
    if (orden >= 2 && orden <= 4) {
      r.saldoPorCobrar += saldo(c);
      r.anticiposEnMano += pagado(c);
    }
  }
  r.saldoPorCobrar = centavos(r.saldoPorCobrar);
  r.anticiposPorCobrar = centavos(r.anticiposPorCobrar);
  r.anticiposEnMano = centavos(r.anticiposEnMano);
  return r;
}

// ------------------------------------------------------------------
// WhatsApp
// ------------------------------------------------------------------

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-MX")}`;
const primerNombre = (n: string) => n.trim().split(/\s+/)[0] ?? "";
const saludo = (n: string) => (primerNombre(n) ? `Hola ${primerNombre(n)}` : "Hola");

/** "tu Khamrah 100 ml" o "tus 5 perfumes" para los mensajes cortos. */
function queEs(productos: ProductoCotizado[]): string {
  const piezas = productos.reduce((s, p) => s + p.cantidad, 0);
  if (productos.length === 1 && piezas === 1) return `tu ${productos[0]!.descripcion}`;
  return `tus ${piezas} perfumes`;
}

/**
 * La cotización para mandar: cada perfume con su precio (y el de la
 * página si le das precio especial), total y anticipo. Nunca tu costo.
 */
export function mensajeCotizacion(c: Pick<Cotizacion, "id" | "productos" | "anticipoPct" | "vigencia" | "entregaEstimada">, nombre: string): string {
  const t = totales(c.productos);
  const lineas = [
    `${saludo(nombre)}, esta es tu cotización${c.id ? ` #${c.id}` : ""} de ${NOMBRE_TIENDA}:`,
    "",
    ...c.productos.map((p) => {
      const cuantos = p.cantidad > 1 ? `${p.cantidad} × ` : "";
      const especial = p.precioLista > p.precio ? ` (en la página ${pesos(p.precioLista)})` : "";
      return `• ${cuantos}${nombreParaCliente(p.descripcion)}: ${pesos(p.precio)}${p.cantidad > 1 ? " c/u" : ""}${especial}`;
    }),
    "",
    `Total: ${pesos(t.total)}${t.piezas > 1 ? ` por ${t.piezas} piezas` : ""}.`,
  ];
  if (t.ahorro > 0) lineas.push(`Te ahorras ${pesos(t.ahorro)}.`);
  const anticipo = anticipoDe(t.total, c.anticipoPct);
  if (anticipo > 0 && anticipo < t.total) lineas.push(`Para apartarlos: anticipo de ${pesos(anticipo)} y el resto (${pesos(t.total - anticipo)}) al entregar.`);
  if (c.entregaEstimada) lineas.push(`Te los entrego aprox. el ${fmtDia(c.entregaEstimada)}.`);
  if (c.vigencia) lineas.push(`Precios válidos hasta el ${fmtDia(c.vigencia)}.`);
  lineas.push("", "¿Te los aparto?");
  return lineas.join("\n");
}

/** Mensaje ya redactado para avisarle en cada paso. */
export function mensajeDeEstado(c: Cotizacion, nombre: string): string | null {
  const s = saludo(nombre);
  const que = queEs(c.productos);
  switch (c.estado) {
    case "cotizada":
      return mensajeCotizacion(c, nombre);
    case "aceptada": {
      const falta = anticipoPendiente(c);
      return falta > 0
        ? `${s}, ¡gracias! Para apartar ${que} necesito un anticipo de ${pesos(falta)}. ¿Te paso los datos para transferir?`
        : `${s}, ¡gracias! Te aviso en cuanto tenga ${que} listos para entregar.`;
    }
    case "anticipo":
      return `${s}, recibí tu anticipo de ${pesos(pagado(c))}. Ya quedan apartados ${que}. Te aviso cuando estén listos para entregar.`;
    case "pedida":
      return `${s}, ya pedí ${que} con mi proveedor.${c.entregaEstimada ? ` Llegan aprox. el ${fmtDia(c.entregaEstimada)}.` : ""} Te aviso en cuanto lleguen.`;
    case "recibida": {
      const falta = saldo(c);
      return `${s}, ¡ya llegaron ${que}!${falta > 0 ? ` Quedan ${pesos(falta)} por pagar.` : " Ya está pagado."} ¿Cuándo te los entrego?`;
    }
    case "entregada":
      return `${s}, gracias por tu compra en ${NOMBRE_TIENDA}. Cuando quieras otra cotización, aquí estoy.`;
    default:
      return null;
  }
}

export function enlaceWhatsApp(telefono: string | null, texto: string): string | null {
  if (!telefono) return null;
  return `https://wa.me/52${telefono}?text=${encodeURIComponent(texto)}`;
}

// ------------------------------------------------------------------
// Al entregar: cada pieza se vuelve una venta normal
// ------------------------------------------------------------------

/**
 * Una venta por pieza, repartiendo lo que ya pagó del primer perfume al
 * último. La que no queda cubierta se registra fiada (entregada con
 * saldo, como en "Me deben").
 */
export function ventasDeEntrega(c: Cotizacion, forma: FormaPagoPreventa | null): NuevoPedido[] {
  let resto = pagado(c);
  const ventas: NuevoPedido[] = [];
  for (const p of c.productos) {
    for (let i = 0; i < p.cantidad; i++) {
      const pago = centavos(Math.min(resto, p.precio));
      resto = centavos(resto - pago);
      const completa = pago >= p.precio;
      const lista = Math.max(p.precioLista, p.precio);
      ventas.push({
        clienteId: c.clienteId,
        presentacionId: p.presentacionId,
        precioLista: lista,
        descuento: centavos(lista - p.precio),
        pagoInicial: completa ? "venta-directa" : "fiado",
        anticipo: completa ? 0 : pago,
        formaPago: pago > 0 ? forma ?? "efectivo" : null,
        ciudadEntrega: "",
        notas: "",
        notaInterna: `Cotización #${c.id}`,
      });
    }
  }
  return ventas;
}

/** Cómo se registra una venta (lo pone servicios.ts: ServicioVentas.crearPedido). */
export type RegistrarVenta = (n: NuevoPedido) => Promise<number>;

// ------------------------------------------------------------------
// Casos de uso
// ------------------------------------------------------------------

export class ServicioPreventa {
  constructor(
    private readonly repo: RepositorioPreventa,
    private readonly registrarVenta: RegistrarVenta,
  ) {}

  listar(): Promise<Cotizacion[]> {
    return this.repo.listar();
  }

  async guardar(c: CotizacionEditable): Promise<number> {
    const problemas = validarCotizacion(c);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.guardar({ ...c, notas: c.notas?.trim() || null, productos: c.productos.map((p) => ({ ...p, precio: centavos(p.precio) })) });
  }

  /** Mueve de estado. Regla: sin anticipo no se pide al proveedor. Para entregar, usa entregar(). */
  async cambiarEstado(c: Cotizacion, cambio: CambioDeEstado): Promise<void> {
    if (cambio.estado === "entregada") throw new ErrorDeValidacion([{ campo: "estado", mensaje: "Usa «Entregar» para registrar las ventas." }]);
    if (c.estado === "entregada") throw new ErrorDeValidacion([{ campo: "estado", mensaje: "Esta preventa ya se entregó." }]);
    if (c.estado === "cancelada" && cambio.estado !== "cotizada") throw new ErrorDeValidacion([{ campo: "estado", mensaje: "Está cancelada: primero reábrela." }]);
    const orden = ESTADOS[cambio.estado].orden;
    if (cambio.estado !== "cancelada" && orden >= ESTADOS.pedida.orden && anticipoPendiente(c) > 0) {
      throw new ErrorDeValidacion([{ campo: "estado", mensaje: `Falta cobrar ${pesos(anticipoPendiente(c))} de anticipo antes de pedirlo.` }]);
    }
    await this.repo.cambiarEstado(c.id, cambio);
  }

  /**
   * Registra un anticipo o abono. Si con este pago queda cubierto el
   * anticipo de una cotizada o aceptada, pasa sola a "Anticipo".
   * Devuelve el estado en que quedó.
   */
  async registrarPago(c: Cotizacion, monto: number, forma: FormaPagoPreventa, nota: string): Promise<EstadoCotizacion> {
    if (c.estado === "cancelada" || c.estado === "entregada") throw new ErrorDeValidacion([{ campo: "monto", mensaje: "Esta cotización ya terminó." }]);
    if (!Number.isFinite(monto) || monto <= 0) throw new ErrorDeValidacion([{ campo: "monto", mensaje: "¿Cuánto te pagó?" }]);
    if (centavos(monto) > saldo(c)) throw new ErrorDeValidacion([{ campo: "monto", mensaje: `Es más de lo que debe (${pesos(saldo(c))}).` }]);
    if (nota.trim().length > 200) throw new ErrorDeValidacion([{ campo: "nota", mensaje: "Máximo 200 letras." }]);
    await this.repo.registrarPago(c.id, centavos(monto), forma, nota.trim() || null);
    const cubierto = pagado(c) + centavos(monto) >= anticipoDe(totalDe(c), c.anticipoPct);
    if (cubierto && (c.estado === "cotizada" || c.estado === "aceptada")) {
      await this.repo.cambiarEstado(c.id, { estado: "anticipo" });
      return "anticipo";
    }
    return c.estado;
  }

  borrarPago(pagoId: number): Promise<void> {
    return this.repo.borrarPago(pagoId);
  }

  borrar(id: number): Promise<void> {
    return this.repo.borrar(id);
  }

  /**
   * Entrega: registra cada pieza como venta (una por una) y marca la
   * cotización como entregada. Si algo falla a la mitad, guarda las que
   * sí se registraron; al reintentar sigue con las que faltan.
   * Devuelve las ventas (pedidos) que quedaron registradas, en orden.
   */
  async entregar(c: Cotizacion): Promise<number[]> {
    if (!puedeEntregar(c)) throw new ErrorDeValidacion([{ campo: "estado", mensaje: "Primero tiene que aceptar la cotización." }]);
    if (c.productos.some((p) => p.presentacionId === null)) {
      throw new ErrorDeValidacion([{ campo: "estado", mensaje: "Uno de los perfumes ya no está en el catálogo: edita la cotización o regístralo a mano." }]);
    }
    const ventas = ventasDeEntrega(c, c.pagos.at(-1)?.forma ?? null);
    const hechos = [...c.pedidos];
    for (let i = hechos.length; i < ventas.length; i++) {
      hechos.push(await this.registrarVenta(ventas[i]!));
      await this.repo.cambiarEstado(c.id, { estado: c.estado, pedidos: hechos });
    }
    await this.repo.cambiarEstado(c.id, { estado: "entregada", pedidos: hechos });
    return hechos;
  }
}

export function crearServicioPreventa(registrarVenta: RegistrarVenta) {
  return new ServicioPreventa(new RepositorioPreventaSupabase(), registrarVenta);
}

// ------------------------------------------------------------ imagen para el cliente
/** Siglas que se quedan en mayúsculas al acomodar nombres. */
const SIGLAS = new Set(["EDP", "EDT", "EDC", "CH", "CK", "DKNY", "YSL", "VIP", "NYC", "212", "PH", "XS", "L'HOMME"]);

/**
 * Nombre limpio para que lo vea el cliente: quita la marca repetida
 * ("Versace Versace Dylan Blue" → "Versace Dylan Blue") y baja las palabras
 * que vienen TODAS EN MAYÚSCULAS ("PERFUME JEAN PAUL GAULTIER LE MALE" → "Perfume Jean Paul Gaultier Le Male").
 */
export function nombreParaCliente(descripcion: string): string {
  let palabras = descripcion.trim().split(/\s+/).filter(Boolean);
  const igual = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" }) === 0;
  // la marca (1 a 4 palabras) aparece otra vez más adelante: se queda solo la segunda
  for (let k = Math.min(4, Math.floor(palabras.length / 2)); k >= 1; k--) {
    const marca = palabras.slice(0, k);
    const resto = palabras.slice(k);
    const en = resto.findIndex((_, i) => i <= 2 && marca.every((m, j) => resto[i + j] !== undefined && igual(m, resto[i + j]!)));
    if (en >= 0) {
      palabras = en === 0 ? resto : [...marca, ...resto.slice(0, en), ...resto.slice(en + k)];
      break;
    }
  }
  return palabras
    .map((p) => {
      const letras = p.replace(/[^\p{L}]/gu, "");
      if (letras.length < 2 || /\d/.test(p) || p !== p.toUpperCase() || SIGLAS.has(p.toUpperCase())) return p;
      return p.charAt(0) + p.slice(1).toLocaleLowerCase("es");
    })
    .join(" ");
}

export interface RenglonHoja {
  nombre: string;
  cantidad: number;
  /** Precio por pieza que le das. */
  precio: number;
  /** Precio por pieza en la página, solo si le das menos. */
  antes: number | null;
  /** precio × cantidad */
  importe: number;
  presentacionId: number | null;
}

/** Lo que va en la imagen de la cotización: nada de costos, ganancias ni existencias. */
export interface HojaCotizacion {
  titulo: string;
  para: string;
  renglones: RenglonHoja[];
  piezas: number;
  total: number;
  ahorro: number;
  /** Notas al pie: anticipo, entrega, vigencia. */
  condiciones: string[];
}

export function hojaCotizacion(
  c: Pick<Cotizacion, "id" | "productos" | "anticipoPct" | "vigencia" | "entregaEstimada">,
  nombre: string,
): HojaCotizacion {
  const t = totales(c.productos);
  const anticipo = anticipoDe(t.total, c.anticipoPct);
  const condiciones: string[] = [];
  if (anticipo > 0 && anticipo < t.total) condiciones.push(`Apartas con ${pesos(anticipo)} y el resto (${pesos(t.total - anticipo)}) al entregar.`);
  if (c.entregaEstimada) condiciones.push(`Entrega aprox. el ${fmtDia(c.entregaEstimada)}.`);
  if (c.vigencia) condiciones.push(`Precios válidos hasta el ${fmtDia(c.vigencia)}.`);
  return {
    titulo: c.id ? `Cotización #${c.id}` : "Cotización",
    para: nombre.trim(),
    renglones: c.productos.map((p) => ({
      nombre: nombreParaCliente(p.descripcion),
      cantidad: p.cantidad,
      precio: p.precio,
      antes: p.precioLista > p.precio ? p.precioLista : null,
      importe: centavos(p.precio * p.cantidad),
      presentacionId: p.presentacionId,
    })),
    piezas: t.piezas,
    total: t.total,
    ahorro: t.ahorro,
    condiciones,
  };
}
