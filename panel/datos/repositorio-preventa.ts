import type {
  CambioDeEstado,
  Cotizacion,
  CotizacionEditable,
  EstadoCotizacion,
  EventoCotizacion,
  FormaPagoPreventa,
  PagoPreventa,
  ProductoCotizado,
} from "../../compartido/preventa";
import type { RepositorioPreventa } from "./contratos";
import { todasLasFilas } from "./consulta";
import { ErrorDeDatos, traducirError } from "./errores";
import { supabase } from "./supabase";

const FALTA_029 = new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración de preventa (029, ver el PR).", "falta_migracion");

function revisar<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) {
    const e = r.error as { code?: string; message?: string; hint?: string };
    if (e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42P01") throw FALTA_029;
    // reglas de guardar_cotizacion (vienen con su mensaje en español)
    if (e.code === "P0001") throw new ErrorDeDatos("regla", e.message ?? "No se pudo guardar.", e.hint ?? undefined);
    throw traducirError(r.error);
  }
  return r.data as T;
}

const num = (v: unknown) => Number(v ?? 0);
const texto = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const ESTADOS: EstadoCotizacion[] = ["cotizada", "aceptada", "anticipo", "pedida", "recibida", "entregada", "cancelada"];
const estadoDe = (v: unknown): EstadoCotizacion => (ESTADOS.includes(v as EstadoCotizacion) ? (v as EstadoCotizacion) : "cotizada");

type Fila = Record<string, unknown>;

export function aProducto(x: Fila): ProductoCotizado {
  return {
    presentacionId: x.presentacion_id === null || x.presentacion_id === undefined ? null : num(x.presentacion_id),
    descripcion: String(x.descripcion),
    precioLista: num(x.precio_lista),
    costo: x.costo === null || x.costo === undefined ? null : num(x.costo),
    precio: num(x.precio),
    cantidad: num(x.cantidad) || 1,
  };
}

export function aPago(x: Fila): PagoPreventa {
  return { id: num(x.id), monto: num(x.monto), forma: String(x.forma) as FormaPagoPreventa, nota: texto(x.nota), creadoEn: String(x.creado_en) };
}

export function aCotizacion(x: Fila, productos: Fila[], pagos: Fila[], eventos: Fila[]): Cotizacion {
  return {
    id: num(x.id),
    clienteId: num(x.cliente_id),
    descuentoPct: num(x.descuento_pct),
    anticipoPct: num(x.anticipo_pct),
    vigencia: texto(x.vigencia),
    entregaEstimada: texto(x.entrega_estimada),
    estado: estadoDe(x.estado),
    notas: texto(x.notas),
    pedidos: Array.isArray(x.pedidos) ? (x.pedidos as unknown[]).map(num) : [],
    creadaEn: String(x.creada_en),
    actualizadaEn: String(x.actualizada_en ?? x.creada_en),
    productos: productos.map(aProducto),
    pagos: pagos.map(aPago),
    eventos: eventos.map((e): EventoCotizacion => ({ estado: estadoDe(e.estado), creadoEn: String(e.creado_en) })),
  };
}

/** Agrupa renglones hijos por cotizacion_id. */
function porCotizacion(filas: Fila[]): Map<number, Fila[]> {
  const m = new Map<number, Fila[]>();
  for (const f of filas) {
    const id = num(f.cotizacion_id);
    const lista = m.get(id);
    if (lista) lista.push(f);
    else m.set(id, [f]);
  }
  return m;
}

export class RepositorioPreventaSupabase implements RepositorioPreventa {
  async listar(): Promise<Cotizacion[]> {
    const db = supabase();
    // por páginas: productos, pagos e historial crecen más rápido que las
    // cotizaciones y Supabase corta en 1 000 renglones sin avisar
    const leer = (tabla: string, orden: string, ascendente = true) =>
      todasLasFilas<Fila>((desde, hasta) => db.from(tabla).select("*").order(orden, { ascending: ascendente }).order("id").range(desde, hasta)).catch((error) =>
        revisar<Fila[]>({ data: null, error }),
      );
    const [c, p, g, e] = await Promise.all([
      leer("cotizacion", "creada_en", false),
      leer("cotizacion_producto", "orden"),
      leer("cotizacion_pago", "creado_en"),
      leer("cotizacion_evento", "creado_en"),
    ]);
    const productos = porCotizacion(p);
    const pagos = porCotizacion(g);
    const eventos = porCotizacion(e);
    return c.map((x) => {
      const id = num(x.id);
      return aCotizacion(x, productos.get(id) ?? [], pagos.get(id) ?? [], eventos.get(id) ?? []);
    });
  }

  async guardar(c: CotizacionEditable): Promise<number> {
    return num(
      revisar(
        await supabase().rpc("guardar_cotizacion", {
          p_id: c.id,
          p_datos: {
            cliente_id: c.clienteId,
            descuento_pct: c.descuentoPct,
            anticipo_pct: c.anticipoPct,
            vigencia: c.vigencia,
            entrega_estimada: c.entregaEstimada,
            notas: c.notas,
          },
          p_productos: c.productos.map((p) => ({
            presentacion_id: p.presentacionId,
            descripcion: p.descripcion,
            precio_lista: p.precioLista,
            costo: p.costo,
            precio: p.precio,
            cantidad: p.cantidad,
          })),
        }),
      ),
    );
  }

  async cambiarEstado(id: number, cambio: CambioDeEstado): Promise<void> {
    const datos: Fila = { estado: cambio.estado };
    if (cambio.pedidos !== undefined) datos.pedidos = cambio.pedidos;
    if (cambio.entregaEstimada !== undefined) datos.entrega_estimada = cambio.entregaEstimada;
    const filas = revisar(await supabase().from("cotizacion").update(datos).eq("id", id).select("id")) as unknown[];
    if (filas.length === 0) throw new ErrorDeDatos("no-existe", "Esa cotización ya no existe. Recarga la lista.");
  }

  async registrarPago(id: number, monto: number, forma: FormaPagoPreventa, nota: string | null): Promise<void> {
    revisar(await supabase().from("cotizacion_pago").insert({ cotizacion_id: id, monto, forma, nota }).select("id"));
  }

  async borrarPago(pagoId: number): Promise<void> {
    revisar(await supabase().from("cotizacion_pago").delete().eq("id", pagoId));
  }

  async borrar(id: number): Promise<void> {
    revisar(await supabase().from("cotizacion").delete().eq("id", id));
  }
}
