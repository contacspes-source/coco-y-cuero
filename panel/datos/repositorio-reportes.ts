/**
 * Reportes: una sola llamada a reporte_ventas(), que valida en la base
 * que quien pregunta es admin. Aquí solo se traduce de snake_case a los
 * tipos del panel.
 */
import type { FilaReporte, Reporte, ResumenVentas, TipoReporte, VentaLigera } from "../../compartido/tipos";
import type { RepositorioReportes } from "./contratos";
import { diaDeMexico, diaSiguiente, inicioDelDia, todasLasFilas } from "./consulta";
import { ErrorDeDatos, traducirError } from "./errores";
import { supabase } from "./supabase";

type Crudo = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0) || 0;
const lista = (v: unknown): Crudo[] => (Array.isArray(v) ? (v as Crudo[]) : []);
const obj = (v: unknown): Crudo => (v && typeof v === "object" ? (v as Crudo) : {});

function resumen(v: unknown): ResumenVentas {
  const r = obj(v);
  return {
    ventas: n(r.ventas),
    ingresos: n(r.ingresos),
    costo: n(r.costo),
    margen: n(r.margen),
    descuentos: n(r.descuentos),
    costoEstimado: n(r.costo_estimado),
  };
}

function fila(f: Crudo): FilaReporte {
  return {
    nombre: String(f.nombre ?? "—"),
    ventas: n(f.ventas),
    ingresos: n(f.ingresos),
    margen: f.margen === undefined || f.margen === null ? null : n(f.margen),
  };
}

/** Exportada para probar la traducción sin red. */
export function aReporte(d: Crudo): Reporte {
  const emb = obj(d.embudo);
  const pen = obj(d.pendiente);
  const cli = obj(d.clientes);
  const pt = d.por_tipo ? obj(d.por_tipo) : null;
  const dec = d.decants ? obj(d.decants) : null;
  return {
    desde: String(d.desde),
    hasta: String(d.hasta),
    tipo: d.tipo === "frascos" || d.tipo === "decants" ? d.tipo : "todo",
    porTipo: pt ? { frascos: resumen(pt.frascos), decants: resumen(pt.decants) } : null,
    decants: dec
      ? {
          ml: n(dec.ml),
          porTamano: lista(dec.por_tamano).map((t) => ({ ml: n(t.ml), ventas: n(t.ventas), ingresos: n(t.ingresos), margen: n(t.margen) })),
          porDia: lista(dec.por_dia).map((t) => ({ fecha: String(t.fecha), ventas: n(t.ventas), ml: n(t.ml), ingresos: n(t.ingresos), margen: n(t.margen) })),
        }
      : null,
    resumen: resumen(d.resumen),
    anterior: resumen(d.anterior),
    porMes: lista(d.por_mes).map((m) => ({ mes: String(m.mes), ventas: n(m.ventas), ingresos: n(m.ingresos), margen: n(m.margen) })),
    topPerfumes: lista(d.top_perfumes).map((t) => ({
      ...fila({ ...t, nombre: t.perfume }),
      perfumeId: n(t.perfume_id),
      marca: String(t.marca ?? ""),
    })),
    porCategoria: lista(d.por_categoria).map(fila),
    porGenero: lista(d.por_genero).map(fila),
    porCiudad: lista(d.por_ciudad).map(fila),
    porCanal: lista(d.por_canal).map((c) => ({
      nombre: String(c.nombre ?? "Sin dato"),
      clientesNuevos: n(c.clientes_nuevos),
      ventas: n(c.ventas),
      ingresos: n(c.ingresos),
    })),
    clientes: { nuevos: n(cli.nuevos), compradores: n(cli.compradores), recurrentes: n(cli.recurrentes) },
    embudo: {
      creados: n(emb.creados),
      consultado: n(emb.consultado),
      apartado: n(emb.apartado),
      comprado: n(emb.comprado),
      entregado: n(emb.entregado),
      cancelado: n(emb.cancelado),
    },
    pendiente: { enCurso: n(pen.en_curso), porCobrar: n(pen.por_cobrar), anticipos: n(pen.anticipos), invertido: n(pen.invertido), fiado: n(pen.fiado), deudores: n(pen.deudores) },
  };
}

/**
 * De renglones de pedido_evento (estado = entregado) con su pedido a
 * ventas ligeras. Si un pedido tuviera dos eventos de entrega, cuenta el
 * último (igual que reporte_ventas). Exportada para probarla sin red.
 */
export function aVentasLigeras(filas: Crudo[]): VentaLigera[] {
  const porPedido = new Map<number, VentaLigera>();
  for (const f of filas) {
    const p = obj(Array.isArray(f.pedido) ? f.pedido[0] : f.pedido);
    if (!p.id) continue;
    const c = Array.isArray(p.pedido_costo) ? p.pedido_costo[0] : p.pedido_costo;
    const costo = c && typeof c === "object" ? (c as Crudo).costo : null;
    const v: VentaLigera = {
      pedidoId: n(p.id),
      fecha: diaDeMexico(String(f.creado_en)),
      precio: n(p.precio_pactado),
      descuento: n(p.descuento),
      presentacionId: n(p.presentacion_id),
      decantMl: p.decant_ml === null || p.decant_ml === undefined ? null : n(p.decant_ml),
      clienteId: n(p.cliente_id),
      costoReal: costo === null || costo === undefined ? null : n(costo),
    };
    const previa = porPedido.get(v.pedidoId);
    if (!previa || previa.fecha < v.fecha) porPedido.set(v.pedidoId, v);
  }
  return [...porPedido.values()].sort((a, b) => (a.fecha === b.fecha ? a.pedidoId - b.pedidoId : a.fecha < b.fecha ? -1 : 1));
}

export class RepositorioReportesSupabase implements RepositorioReportes {
  async reporte(desde: string, hasta: string, tipo: TipoReporte = "todo"): Promise<Reporte> {
    // "todo" va sin p_tipo: así funciona aunque falte la migración 024
    const r = await supabase().rpc("reporte_ventas", { p_desde: desde, p_hasta: hasta, ...(tipo === "todo" ? {} : { p_tipo: tipo }) });
    if (r.error) {
      if ((r.error as { code?: string }).code === "PGRST202") {
        throw new ErrorDeDatos("desconocido", "Para ver frascos y decants por separado falta aplicar en Supabase la migración 024 (ver el PR).", "falta_migracion");
      }
      throw traducirError(r.error);
    }
    return aReporte(obj(r.data));
  }

  async ventasEntregadas(desde: string, hasta: string): Promise<VentaLigera[]> {
    try {
      // Una consulta chica y acotada por fechas: el evento de entrega con
      // cinco columnas del pedido y su costo. No arma historial ni pagos.
      const filas = await todasLasFilas<Crudo>((d, h) =>
        supabase()
          .from("pedido_evento")
          .select("creado_en, pedido!inner(id, estado, precio_pactado, descuento, presentacion_id, decant_ml, cliente_id, pedido_costo(costo))")
          .eq("estado", "entregado")
          .eq("pedido.estado", "entregado")
          .gte("creado_en", inicioDelDia(desde))
          .lt("creado_en", inicioDelDia(diaSiguiente(hasta)))
          .order("creado_en")
          .order("id")
          .range(d, h),
      );
      return aVentasLigeras(filas);
    } catch (e) {
      throw traducirError(e);
    }
  }
}
