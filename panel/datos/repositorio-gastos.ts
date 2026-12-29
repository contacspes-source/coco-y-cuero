/**
 * Compras de mercancía y gastos operativos (migración 022). Las compras
 * pasan por registrar_compra() porque tocan el inventario y el costo;
 * los gastos van directo a su tabla (la RLS deja solo al admin).
 */
import type { CategoriaGasto, Compra, FormaPago, Gasto, NuevaCompra, NuevoGasto, ResumenGastos } from "../../compartido/tipos";
import { sinRepetir } from "../../compartido/sin-repetir";
import type { RepositorioGastos } from "./contratos";
import { traducirError } from "./errores";
import { supabase } from "./supabase";

type Crudo = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0) || 0;
const texto = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

function revisar<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw traducirError(r.error);
  return r.data as T;
}

/** Exportada para probar la traducción sin red. */
export function aCompra(f: Crudo): Compra {
  const prov = f.proveedor as Crudo | null;
  const renglones = Array.isArray(f.compra_renglon) ? (f.compra_renglon as Crudo[]) : [];
  return {
    id: n(f.id),
    fecha: String(f.fecha),
    proveedor: texto(prov?.nombre),
    notas: texto(f.notas),
    total: n(f.total),
    piezas: n(f.piezas),
    renglones: renglones
      .map((r) => {
        const pr = (r.presentacion ?? null) as Crudo | null;
        const pe = (pr?.perfume ?? null) as Crudo | null;
        const marca = texto((pe?.marca as Crudo | null)?.nombre);
        return {
          presentacionId: n(r.presentacion_id),
          piezas: n(r.piezas),
          costo: n(r.costo_unitario),
          perfume: [marca, texto(pe?.nombre)].filter(Boolean).join(" ") || "Perfume",
          ml: pr?.ml === undefined || pr?.ml === null ? null : n(pr.ml),
        };
      })
      .sort((a, b) => a.perfume.localeCompare(b.perfume)),
  };
}

export function aResumenGastos(d: Crudo): ResumenGastos {
  const comp = (d.compras ?? {}) as Crudo;
  return {
    total: n(d.total),
    porCategoria: (Array.isArray(d.por_categoria) ? (d.por_categoria as Crudo[]) : []).map((c) => ({
      categoria: String(c.categoria) as CategoriaGasto,
      total: n(c.total),
      gastos: n(c.gastos),
    })),
    compras: { compras: n(comp.compras), total: n(comp.total), piezas: n(comp.piezas) },
  };
}

export class RepositorioGastosSupabase implements RepositorioGastos {
  async listarCompras(desde: string, hasta: string): Promise<Compra[]> {
    try {
      const r = await supabase()
        .from("compra")
        .select("id, fecha, notas, total, piezas, proveedor(nombre), compra_renglon(presentacion_id, piezas, costo_unitario, presentacion(ml, perfume(nombre, marca(nombre))))")
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("fecha", { ascending: false })
        .order("id", { ascending: false });
      return (revisar(r) as unknown as Crudo[]).map(aCompra);
    } catch (e) {
      throw traducirError(e);
    }
  }

  async registrarCompra(c: NuevaCompra): Promise<number> {
    try {
      const datos = {
        p_renglones: c.renglones.map((x) => ({ presentacion_id: x.presentacionId, piezas: x.piezas, costo: x.costo })),
        p_proveedor: c.proveedor.trim() || null,
        p_fecha: c.fecha || null,
        p_notas: c.notas.trim() || null,
        p_actualizar_costo: c.actualizarCosto,
      };
      const firma = (r: { id: number; piezas: number }[]) => r.map((x) => `${x.id}x${x.piezas}`).sort().join();
      const esta = firma(c.renglones.map((x) => ({ id: x.presentacionId, piezas: x.piezas })));
      return await sinRepetir({
        huella: `registrar_compra ${JSON.stringify(datos)}`,
        guardar: async () => Number(revisar(await supabase().rpc("registrar_compra", datos))),
        buscar: async (desde) => {
          const r = await supabase().from("compra").select("id, compra_renglon(presentacion_id, piezas)").gte("creado_en", desde).order("id", { ascending: false });
          return (revisar(r) as unknown as Crudo[])
            .filter((x) => firma((x.compra_renglon as Crudo[]).map((y) => ({ id: n(y.presentacion_id), piezas: n(y.piezas) }))) === esta)
            .map((x) => n(x.id));
        },
      });
    } catch (e) {
      throw traducirError(e);
    }
  }

  async borrarCompra(id: number): Promise<void> {
    try {
      revisar(await supabase().rpc("borrar_compra", { p_compra_id: id }));
    } catch (e) {
      throw traducirError(e);
    }
  }

  async proveedores(): Promise<string[]> {
    try {
      const r = await supabase().from("proveedor").select("nombre").order("nombre");
      return (revisar(r) as { nombre: string }[]).map((p) => p.nombre);
    } catch (e) {
      throw traducirError(e);
    }
  }

  async listarGastos(desde: string, hasta: string): Promise<Gasto[]> {
    try {
      const r = await supabase()
        .from("gasto")
        .select("id, fecha, categoria, concepto, monto, forma")
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("fecha", { ascending: false })
        .order("id", { ascending: false });
      return (revisar(r) as Crudo[]).map((g) => ({
        id: n(g.id),
        fecha: String(g.fecha),
        categoria: String(g.categoria) as CategoriaGasto,
        concepto: String(g.concepto ?? ""),
        monto: n(g.monto),
        forma: (texto(g.forma) as FormaPago | null) ?? null,
      }));
    } catch (e) {
      throw traducirError(e);
    }
  }

  async registrarGasto(g: NuevoGasto): Promise<number> {
    try {
      const datos = { fecha: g.fecha, categoria: g.categoria, concepto: g.concepto.trim(), monto: g.monto, forma: g.forma };
      return await sinRepetir({
        huella: `gasto ${JSON.stringify(datos)}`,
        guardar: async () => n((revisar(await supabase().from("gasto").insert(datos).select("id").single()) as Crudo).id),
        buscar: async (desde) => {
          const r = await supabase().from("gasto").select("id").eq("fecha", datos.fecha).eq("concepto", datos.concepto).eq("monto", datos.monto).gte("creado_en", desde).order("id", { ascending: false });
          return (revisar(r) as Crudo[]).map((x) => n(x.id));
        },
      });
    } catch (e) {
      throw traducirError(e);
    }
  }

  async borrarGasto(id: number): Promise<void> {
    try {
      const r = await supabase().from("gasto").delete().eq("id", id).select("id");
      if ((revisar(r) as unknown[]).length === 0) throw traducirError({ code: "P0002", message: "Ese gasto ya no existe." });
    } catch (e) {
      throw traducirError(e);
    }
  }

  async resumen(desde: string, hasta: string): Promise<ResumenGastos> {
    try {
      const r = await supabase().rpc("resumen_gastos", { p_desde: desde, p_hasta: hasta });
      return aResumenGastos((revisar(r) ?? {}) as Crudo);
    } catch (e) {
      throw traducirError(e);
    }
  }
}
