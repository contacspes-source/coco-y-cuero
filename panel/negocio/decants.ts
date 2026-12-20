/**
 * Reglas de los decants: precio sugerido, costo, frascos abiertos y la
 * venta en sí. La base repite las validaciones importantes
 * (vender_decant); aquí sirven para avisar antes de guardar.
 * Pruebas en pruebas/decants.test.ts.
 *
 * Cómo se calcula (lo pidió Jorge):
 *   precio = precio del frasco ÷ sus ml × ml del decant × (1 + % extra)
 *            redondeado a decenas. Ej. frasco de 100 ml a $900:
 *            10 ml → 90 × 1.20 = 108 → $110;  5 ml → 45 × 1.25 = 56 → $60
 *   costo  = lo que te costó el frasco ÷ sus ml × ml + atomizador
 */
import type {
  DatosDecants,
  FormaPago,
  FrascoDecant,
  LineaDecant,
  NuevaVentaDecant,
  NuevaVentaDecants,
  PedidoAdmin,
  TamanoDecant,
} from "../../compartido/tipos";
import type { RepositorioDecants } from "../datos/contratos";
import { RepositorioDecantsSupabase } from "../datos/repositorio-decants";
import { NOMBRE_MOSTRADOR } from "./busqueda";
import { ErrorDeValidacion, type ProblemaDeCampo } from "./errores";
import { redondearADecenas } from "./precios";
import { sinAcentos } from "../../compartido/texto";
import type { ClienteDeVenta, ServicioVentas } from "./ventas";
import { validarCliente } from "./ventas";

/** Formas de pago que se ofrecen en la venta de decants (Jorge: efectivo y transferencia). */
export const FORMAS_DECANT: readonly FormaPago[] = ["efectivo", "transferencia"];

/** % extra si el tamaño no está en la tabla de tamaños. */
export const RECARGO_POR_OMISION = 25;

const centavos = (n: number) => Math.round(n * 100) / 100;

export function precioSugeridoDecant(precioFrasco: number, mlFrasco: number, ml: number, recargo: number): number {
  if (!(precioFrasco > 0) || !(mlFrasco > 0) || !(ml > 0)) return 0;
  return redondearADecenas((precioFrasco / mlFrasco) * ml * (1 + Math.max(0, recargo) / 100));
}

export function costoDecant(frasco: Pick<FrascoDecant, "costo" | "mlInicial">, ml: number, costoEnvase = 0): number {
  if (!(frasco.mlInicial > 0) || !(ml > 0)) return 0;
  return centavos((frasco.costo / frasco.mlInicial) * ml + Math.max(0, costoEnvase));
}

export function tamanoDe(datos: Pick<DatosDecants, "tamanos">, ml: number): TamanoDecant | null {
  return datos.tamanos.find((t) => t.ml === ml) ?? null;
}

export const tamanosActivos = (datos: Pick<DatosDecants, "tamanos">) =>
  datos.tamanos.filter((t) => t.activo).sort((a, b) => a.ml - b.ml);

export function frascoAbierto(datos: Pick<DatosDecants, "frascos">, presentacionId: number | null): FrascoDecant | null {
  if (!presentacionId) return null;
  return datos.frascos.find((f) => f.presentacionId === presentacionId) ?? null;
}

/**
 * Precio para cobrar: el fijo si lo guardaste para ese perfume y tamaño,
 * si no el sugerido.
 */
export function precioDecant(
  datos: DatosDecants,
  p: { perfumeId: number; precio: number; ml: number },
  ml: number,
): { precio: number; fijo: boolean; sugerido: number } {
  const t = tamanoDe(datos, ml);
  const sugerido = precioSugeridoDecant(p.precio, p.ml, ml, t?.recargo ?? RECARGO_POR_OMISION);
  const fijo = datos.precios.find((x) => x.perfumeId === p.perfumeId && x.ml === ml);
  return fijo ? { precio: fijo.precio, fijo: true, sugerido } : { precio: sugerido, fijo: false, sugerido };
}

/** Cuántos decants de ese tamaño salen todavía del frasco. */
export const decantsQueSalen = (f: Pick<FrascoDecant, "mlRestante">, ml: number) => (ml > 0 ? Math.floor(f.mlRestante / ml + 1e-9) : 0);

/**
 * Tamaño real del frasco. Uno de tu colección guarda como ml iniciales lo
 * que le quedaba al abrirlo (p. ej. 100 de un frasco de 200), así que la
 * capacidad es el tamaño de la botella del catálogo si es mayor.
 */
export const capacidadFrasco = (f: Pick<FrascoDecant, "mlInicial">, mlBotella?: number | null) =>
  Math.max(f.mlInicial, mlBotella && mlBotella > 0 ? mlBotella : 0);

/** Porcentaje que le queda al frasco (0 a 1), para la barrita. */
export const nivelFrasco = (f: Pick<FrascoDecant, "mlRestante" | "mlInicial">, mlBotella?: number | null) => {
  const cap = capacidadFrasco(f, mlBotella);
  return cap > 0 ? Math.max(0, Math.min(1, f.mlRestante / cap)) : 0;
};

export const precioFinalDecant = (n: Pick<NuevaVentaDecant, "precioLista" | "descuento">) => n.precioLista - (n.descuento || 0);

/** Lo que se cobra al registrar. */
export const cobroDecant = (n: NuevaVentaDecant) =>
  n.pago === "pagado" ? precioFinalDecant(n) : Number.isFinite(n.abono) && n.abono > 0 ? n.abono : 0;

// ------------------------------------------------------------------
// Validación
// ------------------------------------------------------------------

/**
 * Un decant: perfume con frasco abierto, ml que le alcancen y precio.
 * `mlApartados` = ml de ese mismo frasco que ya van en la venta (varios
 * decants del mismo perfume).
 */
export function validarLineaDecant(
  l: Pick<NuevaVentaDecant, "presentacionId" | "ml" | "precioLista" | "descuento">,
  frasco: FrascoDecant | null,
  mlApartados = 0,
): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  const final = precioFinalDecant(l);
  if (!l.presentacionId) p.push({ campo: "presentacion", mensaje: "Elige el perfume." });
  else if (!frasco) p.push({ campo: "frasco", mensaje: "Abre un frasco de este perfume para sacar decants." });
  if (!Number.isInteger(l.ml) || l.ml <= 0 || l.ml > 100) p.push({ campo: "ml", mensaje: "Elige el tamaño (ml enteros, de 1 a 100)." });
  else if (frasco && !frasco.sinMedir && l.ml + mlApartados > frasco.mlRestante + 1e-9) {
    const quedan = Math.max(0, frasco.mlRestante - mlApartados);
    p.push({
      campo: "ml",
      mensaje: mlApartados > 0
        ? `Con los que ya llevas en esta venta, al frasco solo le quedan ${fmtMl(quedan)}.`
        : `Al frasco solo le quedan ${fmtMl(frasco.mlRestante)}. Corrige los ml del frasco o abre otro.`,
    });
  }
  if (!Number.isFinite(l.precioLista) || l.precioLista <= 0) p.push({ campo: "precio", mensaje: "El precio debe ser mayor que cero." });
  else if (!Number.isFinite(l.descuento) || l.descuento < 0) p.push({ campo: "descuento", mensaje: "El descuento no puede ser negativo." });
  else if (final <= 0) p.push({ campo: "descuento", mensaje: "El descuento no puede ser igual o mayor que el precio." });
  return p;
}

/** Quién y cómo pagó, sobre el total de la venta. */
function validarCobro(
  total: number,
  n: Pick<NuevaVentaDecant, "pago" | "abono" | "formaPago">,
  cobro: number,
  cliente: ClienteDeVenta,
): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (cliente.tipo === "existente" && !cliente.id) p.push({ campo: "cliente", mensaje: "Busca al cliente, créalo o elige \"Sin datos\"." });
  if (cliente.tipo === "nuevo") {
    for (const x of validarCliente({ nombre: cliente.nombre, telefono: cliente.telefono, direccion: "", ciudad: "", canalId: null })) {
      p.push({ campo: x.campo === "nombre" ? "cliente-nombre" : "cliente-telefono", mensaje: x.mensaje });
    }
  }
  if (n.pago === "fiado") {
    if (cliente.tipo === "mostrador") p.push({ campo: "pago", mensaje: "Para fiar escribe su nombre: sin datos no hay a quién cobrarle." });
    if (Number.isFinite(n.abono) && n.abono < 0) p.push({ campo: "abono", mensaje: "No puede ser negativo." });
    else if (total > 0 && n.abono >= total) p.push({ campo: "abono", mensaje: "Eso ya es el precio completo: elige \"Pagó\"." });
  }
  if (cobro > 0 && !n.formaPago) p.push({ campo: "forma", mensaje: "Elige cómo te pagó." });
  return p;
}

export function validarVentaDecant(n: NuevaVentaDecant, frasco: FrascoDecant | null, cliente: ClienteDeVenta): ProblemaDeCampo[] {
  return [...validarLineaDecant(n, frasco), ...validarCobro(precioFinalDecant(n), n, cobroDecant(n), cliente)];
}

// ------------------------------------------------------------------
// Varios decants en una venta
// ------------------------------------------------------------------

/** ml que ya van en la venta de ese perfume (mismo frasco). */
export const mlEnVenta = (lineas: readonly Pick<LineaDecant, "presentacionId" | "ml">[], presentacionId: number | null) =>
  presentacionId ? lineas.filter((l) => l.presentacionId === presentacionId).reduce((s, l) => s + l.ml, 0) : 0;

export const totalDecants = (lineas: readonly Pick<LineaDecant, "precioLista" | "descuento">[]) =>
  centavos(lineas.reduce((s, l) => s + precioFinalDecant(l), 0));

/** Lo que se cobra al registrar la venta completa. */
export const cobroDecants = (n: Pick<NuevaVentaDecants, "lineas" | "pago" | "abono">) =>
  n.pago === "pagado" ? totalDecants(n.lineas) : Number.isFinite(n.abono) && n.abono > 0 ? n.abono : 0;

/**
 * Revisa todos los decants (los del mismo perfume se suman contra su
 * frasco) y el cobro sobre el total.
 */
export function validarVentaDecants(
  n: NuevaVentaDecants,
  frascoDe: (presentacionId: number) => FrascoDecant | null,
  cliente: ClienteDeVenta,
): ProblemaDeCampo[] {
  if (n.lineas.length === 0) return [{ campo: "presentacion", mensaje: "Elige el perfume." }];
  const p: ProblemaDeCampo[] = [];
  n.lineas.forEach((l, i) => {
    for (const x of validarLineaDecant(l, frascoDe(l.presentacionId), mlEnVenta(n.lineas.slice(0, i), l.presentacionId))) {
      if (!p.some((y) => y.campo === x.campo)) p.push(x);
    }
  });
  return [...p, ...validarCobro(totalDecants(n.lineas), n, cobroDecants(n), cliente)];
}

export function validarTamano(t: TamanoDecant): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (!Number.isInteger(t.ml) || t.ml <= 0 || t.ml > 100) p.push({ campo: "ml", mensaje: "Los ml van de 1 a 100, enteros." });
  if (!Number.isFinite(t.recargo) || t.recargo < 0 || t.recargo > 500) p.push({ campo: "recargo", mensaje: "El % extra va de 0 a 500." });
  if (!Number.isFinite(t.costoEnvase) || t.costoEnvase < 0) p.push({ campo: "envase", mensaje: "El costo del atomizador no puede ser negativo." });
  return p;
}

export function validarFrasco(ml: number, costo: number): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (!Number.isFinite(ml) || ml <= 0 || ml > 5000) p.push({ campo: "ml", mensaje: "Escribe cuántos ml tiene (o le quedan)." });
  if (!Number.isFinite(costo) || costo < 0) p.push({ campo: "costo", mensaje: "El costo no puede ser negativo." });
  return p;
}

// ------------------------------------------------------------------
// Resumen del día (Jorge vende decants los domingos)
// ------------------------------------------------------------------

/** "AAAA-MM-DD" en hora de México. */
export function diaMexico(fecha: Date | string): string {
  return new Date(fecha).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
}

export interface ResumenDecants {
  ventas: number;
  ml: number;
  ingresos: number;
  costo: number;
  ganancia: number;
  efectivo: number;
  transferencia: number;
  otro: number;
  fiado: number;
  porPerfume: { nombre: string; ventas: number; ml: number; ingresos: number }[];
}

/** Decants vendidos en un día: cuánto entró, por qué medio y cuánto quedó fiado. */
export function resumenDecants(pedidos: PedidoAdmin[], dia: string): ResumenDecants {
  const del = pedidos.filter((p) => p.decantMl !== null && p.estado !== "cancelado" && diaMexico(p.creadoEn) === dia);
  const r: ResumenDecants = { ventas: 0, ml: 0, ingresos: 0, costo: 0, ganancia: 0, efectivo: 0, transferencia: 0, otro: 0, fiado: 0, porPerfume: [] };
  const porPerfume = new Map<string, ResumenDecants["porPerfume"][number]>();
  for (const p of del) {
    r.ventas++;
    r.ml += p.decantMl!;
    r.ingresos += p.precioPactado;
    r.costo += p.costoReal ?? 0;
    r.fiado += p.saldo;
    // solo lo cobrado ese mismo día cuenta en la caja del día
    for (const x of p.pagos) {
      if (diaMexico(x.fecha) !== dia) continue;
      if (x.forma === "efectivo") r.efectivo += x.monto;
      else if (x.forma === "transferencia") r.transferencia += x.monto;
      else r.otro += x.monto;
    }
    const nombre = `${p.marca ?? ""} ${p.perfume ?? "Perfume"}`.trim();
    const g = porPerfume.get(nombre) ?? { nombre, ventas: 0, ml: 0, ingresos: 0 };
    g.ventas++;
    g.ml += p.decantMl!;
    g.ingresos += p.precioPactado;
    porPerfume.set(nombre, g);
  }
  r.ganancia = centavos(r.ingresos - r.costo);
  r.costo = centavos(r.costo);
  r.porPerfume = [...porPerfume.values()].sort((a, b) => b.ingresos - a.ingresos || b.ventas - a.ventas);
  return r;
}

export function fmtMl(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)} ml`;
}

// ------------------------------------------------------------------
// Casos de uso
// ------------------------------------------------------------------

/** Frascos cuyo perfume coincide con lo escrito (sin acentos ni mayúsculas; todas las palabras). */
export function filtrarFrascos<T>(frascos: readonly T[], nombreDe: (f: T) => string, texto: string): T[] {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [...frascos];
  return frascos.filter((f) => {
    const pajar = sinAcentos(nombreDe(f));
    return palabras.every((p) => pajar.includes(p));
  });
}

export class ServicioDecants {
  constructor(
    private readonly repo: RepositorioDecants,
    private readonly ventas: Pick<ServicioVentas, "guardarCliente">,
  ) {}

  cargar = () => this.repo.cargar();

  async guardarTamano(t: TamanoDecant): Promise<void> {
    const problemas = validarTamano(t);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    await this.repo.guardarTamano({ ...t, recargo: centavos(t.recargo), costoEnvase: centavos(t.costoEnvase) });
  }

  borrarTamano = (ml: number) => this.repo.borrarTamano(ml);
  borrarPrecio = (perfumeId: number, ml: number) => this.repo.borrarPrecio(perfumeId, ml);

  /** Precio fijo de decant (Mi colección → Editar). */
  async guardarPrecio(perfumeId: number, ml: number, precio: number): Promise<void> {
    if (!Number.isFinite(precio) || precio <= 0 || precio > 100000) {
      throw new ErrorDeValidacion([{ campo: `decant-${ml}`, mensaje: "Escribe un precio mayor a $0." }]);
    }
    await this.repo.guardarPrecio(perfumeId, ml, centavos(precio));
  }

  marcarColeccion = (perfumeId: number, deColeccion: boolean) => this.repo.marcarColeccion(perfumeId, deColeccion);

  /** Vacío = volver al nombre del catálogo. */
  async guardarNombreEtiqueta(perfumeId: number, nombre: string): Promise<void> {
    const limpio = nombre.trim().replace(/\s+/g, " ").slice(0, 40);
    await this.repo.guardarNombreEtiqueta(perfumeId, limpio || null);
  }

  /**
   * Abre un frasco. `descontar` = es un frasco nuevo del inventario
   * (sale una pieza). Uno de tu colección: sin descontar, con los ml que
   * calcules que le quedan o `sinMedir` (cuenta lo vendido hasta que se
   * acabe; la base usa el tamaño y el costo del catálogo).
   */
  async abrirFrasco(presentacionId: number, ml: number, costo: number, descontar: boolean, sinMedir = false): Promise<number> {
    if (sinMedir) return this.repo.abrirFrasco(presentacionId, 0, 0, descontar, true);
    const problemas = validarFrasco(ml, costo);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.abrirFrasco(presentacionId, Math.round(ml * 10) / 10, centavos(costo), descontar, false);
  }

  async ajustarFrasco(f: FrascoDecant, mlRestante: number): Promise<void> {
    if (!Number.isFinite(mlRestante) || mlRestante < 0 || mlRestante > f.mlInicial) {
      throw new ErrorDeValidacion([{ campo: "ml", mensaje: `Le pueden quedar entre 0 y ${fmtMl(f.mlInicial)}.` }]);
    }
    await this.repo.ajustarFrasco(f.id, Math.round(mlRestante * 10) / 10, false);
  }

  /**
   * Corrige lo que costó el frasco completo. La base recalcula el costo
   * de los decants ya vendidos de ese frasco (no los corregidos a mano).
   */
  async corregirCostoDeFrasco(f: FrascoDecant, costo: number): Promise<number> {
    if (!Number.isFinite(costo) || costo < 0 || costo > 1_000_000) {
      throw new ErrorDeValidacion([{ campo: "costo", mensaje: "Escribe lo que te costó el frasco completo (0 o más)." }]);
    }
    return this.repo.corregirCostoDeFrasco(f.id, Math.round(costo * 100) / 100);
  }

  cerrarFrasco = (f: FrascoDecant) => this.repo.ajustarFrasco(f.id, null, true);

  /** Baja de una venta (p. ej. una de prueba): se borra y los ml regresan al frasco. */
  borrarVenta = (pedidoId: number) => this.repo.borrarVenta(pedidoId);

  /**
   * Registra la venta: crea al cliente si hace falta (nuevo o el de
   * mostrador) y luego la venta en una sola transacción de la base.
   */
  async vender(
    n: NuevaVentaDecant,
    frasco: FrascoDecant | null,
    c: ClienteDeVenta,
    alCrearCliente?: (id: number) => void,
  ): Promise<{ pedidoId: number; clienteId: number }> {
    const problemas = validarVentaDecant(n, frasco, c);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    const clienteId = await this.clienteDeVenta(c, alCrearCliente);
    const cobro = cobroDecant(n);
    const pedidoId = await this.repo.venderDecant({
      ...n,
      clienteId,
      abono: cobro,
      formaPago: cobro > 0 ? n.formaPago : null,
      notaInterna: n.notaInterna.trim(),
    });
    return { pedidoId, clienteId };
  }

  /**
   * Varios decants para el mismo cliente con un solo cobro. La base los
   * guarda todos en una transacción: o quedan todos o ninguno.
   */
  async venderVarios(
    n: NuevaVentaDecants,
    frascoDe: (presentacionId: number) => FrascoDecant | null,
    c: ClienteDeVenta,
    alCrearCliente?: (id: number) => void,
  ): Promise<{ pedidoIds: number[]; clienteId: number }> {
    const problemas = validarVentaDecants(n, frascoDe, c);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    const clienteId = await this.clienteDeVenta(c, alCrearCliente);
    const cobro = cobroDecants(n);
    const pedidoIds = await this.repo.venderDecants({
      ...n,
      clienteId,
      abono: cobro,
      formaPago: cobro > 0 ? n.formaPago : null,
      notaInterna: n.notaInterna.trim(),
    });
    return { pedidoIds, clienteId };
  }

  /** El id del cliente: el elegido, o lo crea (nuevo o el de mostrador). */
  private async clienteDeVenta(c: ClienteDeVenta, alCrearCliente?: (id: number) => void): Promise<number> {
    const id = c.tipo === "nuevo" ? null : c.id;
    if (id) return id;
    const nuevo = await this.ventas.guardarCliente(
      c.tipo === "nuevo"
        ? { nombre: c.nombre, telefono: c.telefono, direccion: "", ciudad: "", canalId: null }
        : { nombre: NOMBRE_MOSTRADOR, telefono: "", direccion: "", ciudad: "", canalId: null },
    );
    alCrearCliente?.(nuevo);
    return nuevo;
  }
}

export function crearServicioDecants(ventas: Pick<ServicioVentas, "guardarCliente">) {
  return new ServicioDecants(new RepositorioDecantsSupabase(), ventas);
}
