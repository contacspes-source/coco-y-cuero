import type { DatosDecants, NuevaVentaDecant, NuevaVentaDecants, TamanoDecant } from "../../compartido/tipos";
import { EXTRA_POR_OMISION } from "../../compartido/decants";
import type { RepositorioDecants } from "./contratos";
import { faltaEnEsquema, filasSiExiste, todasLasFilas } from "./consulta";
import { ErrorDeDatos, traducirError } from "./errores";
import { supabase } from "./supabase";
import { unaVez } from "./una-vez";

/** La tabla no existe: falta aplicar la migración 021. */
function aErrorDeDecants(error: unknown): ErrorDeDatos {
  const code = (error as { code?: string } | null)?.code;
  if (code === "PGRST205" || code === "42P01") {
    return new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración de decants (021, ver el PR).", "falta_migracion");
  }
  return traducirError(error);
}

function revisar<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw aErrorDeDecants(r.error);
  return r.data as T;
}

const num = (v: unknown) => Number(v ?? 0);

export class RepositorioDecantsSupabase implements RepositorioDecants {
  async cargar(): Promise<DatosDecants> {
    const db = supabase();
    const frascos = (columnas: string) => db.from("decant_frasco").select(columnas).is("cerrado_en", null).order("abierto_en");
    const tamanos = (columnas: string) => db.from("decant_tamano").select(columnas).order("ml");
    const [t0, precios, f0, filasPanel] = await Promise.all([
      tamanos("ml, extra, costo_envase, activo"),
      // por páginas: un renglón por perfume y tamaño, pasa de 1 000 pronto
      todasLasFilas<Record<string, unknown>>((desde, hasta) =>
        db.from("decant_precio").select("perfume_id, ml, precio").order("perfume_id").order("ml").range(desde, hasta),
      ).catch((e) => { throw aErrorDeDecants(e); }),
      frascos("id, presentacion_id, ml_inicial, ml_restante, costo, abierto_en, sin_medir, ml_vendido"),
      // sin la migración 028 la tabla no existe (null): Decants funciona igual, sin
      // colección compartida. Cualquier otro error se muestra.
      filasSiExiste<Record<string, unknown>>((desde, hasta) =>
        db.from("perfume_panel").select("perfume_id, de_coleccion, nombre_etiqueta").order("perfume_id").range(desde, hasta),
      ).catch((e) => { throw traducirError(e); }),
    ]);
    // sin la migración 039 no existe la columna extra: todos con los $10 de siempre
    const t = t0.error && faltaEnEsquema(t0.error) ? await tamanos("ml, costo_envase, activo") : t0;
    // sin la migración 023 no existen sin_medir ni ml_vendido: se leen sin ellas
    const f = f0.error && ["42703", "PGRST204"].includes((f0.error as { code?: string }).code ?? "")
      ? await frascos("id, presentacion_id, ml_inicial, ml_restante, costo, abierto_en")
      : f0;
    return {
      tamanos: (revisar(t) as unknown as Record<string, unknown>[]).map((x) => ({
        ml: num(x.ml),
        extra: x.extra == null ? EXTRA_POR_OMISION : num(x.extra),
        costoEnvase: num(x.costo_envase),
        activo: x.activo !== false,
      })),
      precios: precios.map((x) => ({ perfumeId: num(x.perfume_id), ml: num(x.ml), precio: num(x.precio) })),
      frascos: (revisar(f) as unknown as Record<string, unknown>[]).map((x) => ({
        id: num(x.id),
        presentacionId: num(x.presentacion_id),
        mlInicial: num(x.ml_inicial),
        mlRestante: num(x.ml_restante),
        costo: num(x.costo),
        abiertoEn: String(x.abierto_en),
        sinMedir: x.sin_medir === true,
        mlVendido: num(x.ml_vendido),
      })),
      coleccion: (filasPanel ?? []).filter((x) => x.de_coleccion === true).map((x) => num(x.perfume_id)),
      nombresEtiqueta: Object.fromEntries(
        (filasPanel ?? []).filter((x) => typeof x.nombre_etiqueta === "string" && x.nombre_etiqueta.trim()).map((x) => [String(num(x.perfume_id)), String(x.nombre_etiqueta).trim()]),
      ),
      conColeccion: filasPanel !== null,
    };
  }

  private async panel(perfumeId: number, cambios: { de_coleccion?: boolean; nombre_etiqueta?: string | null }): Promise<void> {
    const r = await supabase()
      .from("perfume_panel")
      .upsert({ perfume_id: perfumeId, ...cambios, actualizado_en: new Date().toISOString() }, { onConflict: "perfume_id" })
      .select("perfume_id");
    if (r.error && ["PGRST205", "42P01"].includes((r.error as { code?: string }).code ?? "")) {
      throw new ErrorDeDatos("desconocido", "Para guardar tu colección falta aplicar en Supabase la migración 028 (ver el PR).", "falta_migracion");
    }
    revisar(r);
  }

  marcarColeccion(perfumeId: number, deColeccion: boolean): Promise<void> {
    return this.panel(perfumeId, { de_coleccion: deColeccion });
  }

  guardarNombreEtiqueta(perfumeId: number, nombre: string | null): Promise<void> {
    return this.panel(perfumeId, { nombre_etiqueta: nombre });
  }

  async guardarPrecio(perfumeId: number, ml: number, precio: number): Promise<void> {
    revisar(
      await supabase()
        .from("decant_precio")
        .upsert({ perfume_id: perfumeId, ml, precio, actualizado_en: new Date().toISOString() }, { onConflict: "perfume_id,ml" })
        .select("perfume_id"),
    );
  }

  async guardarTamano(t: TamanoDecant): Promise<void> {
    const r = await supabase()
      .from("decant_tamano")
      .upsert({ ml: t.ml, extra: t.extra, costo_envase: t.costoEnvase, activo: t.activo })
      .select("ml");
    if (r.error && ["42703", "PGRST204"].includes((r.error as { code?: string }).code ?? "")) {
      throw new ErrorDeDatos("desconocido", "Cambiar los tamaños se activa al aplicar la migración 039 en Supabase. No se cambió nada.", "falta_migracion");
    }
    revisar(r);
  }

  async borrarTamano(ml: number): Promise<void> {
    revisar(await supabase().from("decant_tamano").delete().eq("ml", ml));
  }

  async borrarPrecio(perfumeId: number, ml: number): Promise<void> {
    revisar(await supabase().from("decant_precio").delete().eq("perfume_id", perfumeId).eq("ml", ml));
  }

  async abrirFrasco(presentacionId: number, ml: number, costo: number, descontar: boolean, sinMedir: boolean): Promise<number> {
    return num(
      revisar(
        await supabase().rpc("abrir_frasco_decant", {
          p_presentacion_id: presentacionId,
          p_ml: ml,
          p_costo: costo,
          p_descontar: descontar,
          // solo se manda si aplica: así lo demás funciona aunque falte la migración 023
          ...(sinMedir ? { p_sin_medir: true } : {}),
        }),
      ),
    );
  }

  async ajustarFrasco(frascoId: number, mlRestante: number | null, cerrar: boolean): Promise<void> {
    revisar(await supabase().rpc("ajustar_frasco_decant", { p_frasco_id: frascoId, p_ml_restante: mlRestante, p_cerrar: cerrar }));
  }

  async corregirCostoDeFrasco(frascoId: number, costo: number): Promise<number> {
    const r = await supabase().rpc("corregir_costo_frasco", { p_frasco_id: frascoId, p_costo: costo });
    if (r.error && faltaEnEsquema(r.error)) {
      throw new ErrorDeDatos("desconocido", "Corregir el costo de un frasco se activa al aplicar la migración 038 en Supabase. No se cambió nada.", "falta_migracion");
    }
    return Number(revisar(r) ?? 0);
  }

  async borrarVenta(pedidoId: number): Promise<void> {
    const r = await supabase().rpc("borrar_venta_decant", { p_pedido_id: pedidoId });
    if (r.error && (r.error as { code?: string }).code === "PGRST202") {
      throw new ErrorDeDatos("desconocido", "Para borrar ventas falta aplicar en Supabase la migración 024 (ver el PR).", "falta_migracion");
    }
    revisar(r);
  }

  async venderDecant(v: NuevaVentaDecant): Promise<number> {
    return num(
      revisar(
        await unaVez("vender_decant", {
          p_cliente_id: v.clienteId,
          p_presentacion_id: v.presentacionId,
          p_ml: v.ml,
          p_precio_lista: v.precioLista,
          p_descuento: v.descuento,
          p_pago: v.abono,
          p_forma: v.formaPago,
          p_fiado: v.pago === "fiado",
          p_notas: null,
          p_nota_interna: v.notaInterna || null,
          p_recordar_precio: v.recordarPrecio,
        }),
      ),
    );
  }

  async venderDecants(v: NuevaVentaDecants): Promise<number[]> {
    const r = await unaVez("vender_decants", {
      p_cliente_id: v.clienteId,
      p_lineas: v.lineas.map((l) => ({
        presentacion_id: l.presentacionId,
        ml: l.ml,
        precio_lista: l.precioLista,
        descuento: l.descuento,
        recordar_precio: l.recordarPrecio,
      })),
      p_pago: v.abono,
      p_forma: v.formaPago,
      p_fiado: v.pago === "fiado",
      p_nota_interna: v.notaInterna || null,
    });
    if (r.error && (r.error as { code?: string }).code === "PGRST202") {
      throw new ErrorDeDatos("desconocido", "Para vender varios decants juntos falta aplicar en Supabase la migración 027 (ver el PR).", "falta_migracion");
    }
    return (revisar(r) as unknown[]).map(num);
  }
}
