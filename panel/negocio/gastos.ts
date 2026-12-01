/**
 * Compras de mercancía y gastos operativos.
 *
 * - Compra (surtido): perfumes, piezas y costo por pieza. Al guardarla,
 *   la base suma las piezas al inventario y actualiza el costo.
 * - Gasto: lo que cuesta operar y no es mercancía (Uber, jeringas,
 *   atomizadores, empaque, publicidad, mano de obra…).
 * - Ganancia neta = ganancia de las ventas − gastos operativos.
 *   La mercancía comprada NO se resta aquí: se resta como costo cuando
 *   la vendes (si no, contaría dos veces). Se muestra aparte como
 *   "dinero invertido en mercancía".
 *
 * Todo lo puro se prueba en pruebas/gastos.test.ts.
 */
import type { CategoriaGasto, Compra, Gasto, NuevaCompra, NuevoGasto, Perfume, ResumenGastos } from "../../compartido/tipos";
import type { RepositorioGastos } from "../datos/contratos";
import { RepositorioGastosSupabase } from "../datos/repositorio-gastos";
import { ErrorDeValidacion, type ProblemaDeCampo } from "./errores";
import { fechaISO } from "./reportes";

export const CATEGORIAS_GASTO: { clave: CategoriaGasto; nombre: string; ejemplos: string }[] = [
  { clave: "transporte", nombre: "Transporte", ejemplos: "Uber, gasolina, camión" },
  { clave: "decants", nombre: "Decants", ejemplos: "Jeringas, atomizadores, frasquitos" },
  { clave: "material", nombre: "Material", ejemplos: "Bolsas, cajas, etiquetas, papel" },
  { clave: "envios", nombre: "Envíos", ejemplos: "Paquetería, guías" },
  { clave: "publicidad", nombre: "Publicidad", ejemplos: "Anuncios, giveaways, Canva" },
  { clave: "mano_obra", nombre: "Mano de obra", ejemplos: "Pago a quien te ayude" },
  { clave: "otro", nombre: "Otro", ejemplos: "Lo que no entre arriba" },
];

export function nombreCategoria(c: CategoriaGasto): string {
  return CATEGORIAS_GASTO.find((x) => x.clave === c)?.nombre ?? "Otro";
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAXIMO = 1_000_000;

function validarFecha(fecha: string, hoy: Date, p: ProblemaDeCampo[]) {
  if (!FECHA.test(fecha)) p.push({ campo: "fecha", mensaje: "Elige la fecha." });
  else if (fecha > fechaISO(hoy)) p.push({ campo: "fecha", mensaje: "La fecha no puede ser futura." });
}

export function validarGasto(g: NuevoGasto, hoy: Date): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (!Number.isFinite(g.monto) || g.monto <= 0) p.push({ campo: "monto", mensaje: "Escribe cuánto gastaste." });
  else if (g.monto > MAXIMO) p.push({ campo: "monto", mensaje: "Ese monto parece un error de dedo." });
  if (!g.categoria) p.push({ campo: "categoria", mensaje: "Elige en qué fue el gasto." });
  if (!g.concepto.trim()) p.push({ campo: "concepto", mensaje: "Escribe en qué fue (p. ej. «Uber al proveedor»)." });
  else if (g.concepto.trim().length > 120) p.push({ campo: "concepto", mensaje: "Máximo 120 letras." });
  validarFecha(g.fecha, hoy, p);
  return p;
}

/** Si no escribes concepto, se usa el nombre de la categoría. */
export function conConceptoPorDefecto(g: NuevoGasto): NuevoGasto {
  return g.concepto.trim() || !g.categoria ? g : { ...g, concepto: nombreCategoria(g.categoria) };
}

export function validarCompra(c: NuevaCompra, hoy: Date): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (!c.renglones.length) p.push({ campo: "renglones", mensaje: "Agrega al menos un perfume." });
  c.renglones.forEach((r, i) => {
    if (!Number.isInteger(r.piezas) || r.piezas < 1 || r.piezas > 10_000) p.push({ campo: `renglon.${i}.piezas`, mensaje: "Piezas: un número entero desde 1." });
    if (!Number.isFinite(r.costo) || r.costo < 0) p.push({ campo: `renglon.${i}.costo`, mensaje: "Escribe lo que te costó cada pieza." });
    else if (r.costo > MAXIMO) p.push({ campo: `renglon.${i}.costo`, mensaje: "Ese costo parece un error de dedo." });
  });
  const ids = c.renglones.map((r) => r.presentacionId);
  if (new Set(ids).size !== ids.length) p.push({ campo: "renglones", mensaje: "Un perfume está repetido: junta sus piezas en un solo renglón." });
  if (c.proveedor.trim().length > 80) p.push({ campo: "proveedor", mensaje: "Máximo 80 letras." });
  if (c.notas.trim().length > 500) p.push({ campo: "notas", mensaje: "Máximo 500 letras." });
  validarFecha(c.fecha, hoy, p);
  return p;
}

export function totalCompra(renglones: { piezas: number; costo: number }[]): { piezas: number; total: number } {
  return renglones.reduce(
    (s, r) => ({
      piezas: s.piezas + (Number.isFinite(r.piezas) ? r.piezas : 0),
      total: s.total + (Number.isFinite(r.piezas) && Number.isFinite(r.costo) ? r.piezas * r.costo : 0),
    }),
    { piezas: 0, total: 0 },
  );
}

/** Suma por categoría (para la lista de gastos del periodo), de mayor a menor. */
export function totalesPorCategoria(gastos: Gasto[]): { categoria: CategoriaGasto; total: number; gastos: number }[] {
  const m = new Map<CategoriaGasto, { total: number; gastos: number }>();
  for (const g of gastos) {
    const x = m.get(g.categoria) ?? { total: 0, gastos: 0 };
    x.total += g.monto;
    x.gastos += 1;
    m.set(g.categoria, x);
  }
  return [...m.entries()].map(([categoria, x]) => ({ categoria, ...x })).sort((a, b) => b.total - a.total);
}

/** Ganancia de las ventas menos gastos operativos. */
export function gananciaNeta(margenVentas: number, gastos: ResumenGastos): number {
  return margenVentas - gastos.total;
}

/**
 * Lo que tienes en mano: piezas, cuánto te costaron (con el costo del
 * catálogo) y cuánto valen a precio de venta. Las presentaciones sin
 * costo cuentan en piezas pero no en el valor a costo.
 */
export function valorInventario(perfumes: Perfume[]): { piezas: number; perfumes: number; costo: number; venta: number; sinCosto: number } {
  let piezas = 0;
  let costo = 0;
  let venta = 0;
  let sinCosto = 0;
  const conPiezas = new Set<number>();
  for (const p of perfumes) {
    for (const pr of p.presentaciones) {
      const n = pr.existencia ?? 0;
      if (n <= 0) continue;
      piezas += n;
      conPiezas.add(p.id);
      venta += n * pr.precioVenta;
      if (pr.costo === null) sinCosto += n;
      else costo += n * pr.costo;
    }
  }
  return { piezas, perfumes: conPiezas.size, costo, venta, sinCosto };
}

/** Texto para el renglón de una compra: "3 perfumes · 12 piezas". */
export function detalleCompra(c: Compra): string {
  const perfumes = c.renglones.length;
  return `${perfumes} ${perfumes === 1 ? "perfume" : "perfumes"} · ${c.piezas} ${c.piezas === 1 ? "pieza" : "piezas"}`;
}

// ------------------------------------------------------------------
// Caso de uso
// ------------------------------------------------------------------

export class ServicioGastos {
  constructor(
    private readonly repo: RepositorioGastos,
    private readonly hoy: () => Date = () => new Date(),
  ) {}

  hoyISO(): string {
    return fechaISO(this.hoy());
  }

  listarCompras(desde: string, hasta: string): Promise<Compra[]> {
    return this.repo.listarCompras(desde, hasta);
  }

  async registrarCompra(c: NuevaCompra): Promise<number> {
    const problemas = validarCompra(c, this.hoy());
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.registrarCompra({ ...c, renglones: c.renglones.map((r) => ({ ...r, costo: Math.round(r.costo * 100) / 100 })) });
  }

  borrarCompra(id: number): Promise<void> {
    return this.repo.borrarCompra(id);
  }

  proveedores(): Promise<string[]> {
    return this.repo.proveedores();
  }

  listarGastos(desde: string, hasta: string): Promise<Gasto[]> {
    return this.repo.listarGastos(desde, hasta);
  }

  async registrarGasto(g: NuevoGasto): Promise<number> {
    const listo = conConceptoPorDefecto(g);
    const problemas = validarGasto(listo, this.hoy());
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.registrarGasto({ ...listo, monto: Math.round(listo.monto * 100) / 100 });
  }

  borrarGasto(id: number): Promise<void> {
    return this.repo.borrarGasto(id);
  }

  resumen(desde: string, hasta: string): Promise<ResumenGastos> {
    return this.repo.resumen(desde, hasta);
  }
}

export function crearServicioGastos() {
  return new ServicioGastos(new RepositorioGastosSupabase());
}
