import type {
  Devolucion,
  NotaDeCliente,
  UnionDeClientes,
  CambiosDePedido,
  ClienteAdmin,
  ClienteEditable,
  FiltroPedidos,
  PaginaDePedidos,
  PedidoLigero,
  PedidosPendientes,
  EstadoPedido,
  FormaPago,
  NuevoPedido,
  PagoPedido,
  PedidoAdmin,
  Rol,
} from "../../compartido/tipos";
import type { RepositorioVentas } from "./contratos";
import { diaSiguiente, faltaEnEsquema, inicioDelDia, revisar, todasLasFilas } from "./consulta";
import { ErrorDeDatos, traducirError } from "./errores";
import { supabase } from "./supabase";
import { sinRepetir } from "../../compartido/sin-repetir";
import { unaVez } from "./una-vez";

const num = (v: unknown) => Number(v ?? 0);
const texto = (v: unknown) => (v === null || v === undefined ? null : String(v));

const ESTADOS_ACTIVOS: EstadoPedido[] = ["consultado", "apartado", "comprado"];
/** Cuántos pagos recientes se revisan al filtrar por forma de pago. */
const TOPE_PAGOS_POR_FORMA = 500;
const ORDEN: Record<FiltroPedidos["orden"], [string, boolean]> = {
  recientes: ["creado_en", false],
  antiguos: ["creado_en", true],
  precio: ["precio_pactado", false],
  saldo: ["saldo", false],
};

/**
 * Condición "o" de PostgREST para una palabra: aparece en el cliente, su
 * teléfono, la marca o el perfume; si es un número, también puede ser el
 * número de pedido o de cliente. El valor va entre comillas para que una
 * coma o un paréntesis escritos en el buscador no rompan la consulta.
 * Exportada para probarla sin red.
 */
export function condicionDeBusqueda(palabra: string): string {
  const limpio = palabra.replace(/[\\"%*]/g, "").replace(/^#/, "");
  const patron = `"*${limpio}*"`;
  const partes = ["cliente_nombre", "cliente_telefono", "marca", "perfume"].map((c) => `${c}.ilike.${patron}`);
  if (/^\d{1,9}$/.test(limpio)) partes.push(`id.eq.${limpio}`, `numero_cliente.eq.${limpio}`);
  return partes.join(",");
}

function aPedido(f: Record<string, unknown>): PedidoAdmin {
  return {
    id: num(f.id),
    estado: f.estado as EstadoPedido,
    precioPactado: num(f.precio_pactado),
    descuento: num(f.descuento),
    anticipo: num(f.anticipo),
    saldo: num(f.saldo),
    ciudadEntrega: texto(f.ciudad_entrega),
    direccionEnvio: texto(f.direccion_envio),
    costoReal: f.costo_real === null || f.costo_real === undefined ? null : num(f.costo_real),
    costoOrigen: (f.costo_origen as "catalogo" | "manual" | null | undefined) ?? null,
    notas: texto(f.notas),
    notaInterna: texto(f.nota_interna),
    creadoEn: String(f.creado_en),
    actualizadoEn: String(f.actualizado_en),
    clienteId: num(f.cliente_id),
    numeroCliente: f.numero_cliente === null ? null : num(f.numero_cliente),
    clienteNombre: texto(f.cliente_nombre),
    clienteTelefono: texto(f.cliente_telefono),
    presentacionId: num(f.presentacion_id),
    ml: f.ml === null ? null : num(f.ml),
    perfumeId: f.perfume_id === null ? null : num(f.perfume_id),
    perfume: texto(f.perfume),
    marca: texto(f.marca),
    imagenUrl: texto(f.imagen_url),
    historial: (f.historial as PedidoAdmin["historial"] | null) ?? [],
    decantMl: f.decant_ml === null || f.decant_ml === undefined ? null : num(f.decant_ml),
    pagos: ((f.pagos as Record<string, unknown>[] | null) ?? []).map(
      (x): PagoPedido => ({ id: num(x.id), monto: num(x.monto), forma: x.forma as FormaPago, nota: texto(x.nota), fecha: String(x.fecha) }),
    ),
  };
}

const FALTA_036 = new ErrorDeDatos("desconocido", "Los pedidos de decants se activan al aplicar la migración 036 en Supabase. Mientras tanto, véndelo en Decants → Venta rápida.");

export class RepositorioVentasSupabase implements RepositorioVentas {
  async listarClientes(): Promise<ClienteAdmin[]> {
    // por páginas: con más de 1 000 clientes Supabase cortaba la lista sin avisar
    const filas = await todasLasFilas<Record<string, unknown>>((desde, hasta) =>
      supabase().rpc("clientes_admin").order("numero_cliente", { ascending: false }).range(desde, hasta),
    ).catch((e) => { throw traducirError(e); });
    return filas.map((f) => ({
      id: num(f.id),
      numeroCliente: num(f.numero_cliente),
      nombre: String(f.nombre),
      telefono: texto(f.telefono),
      direccion: texto(f.direccion),
      ciudad: texto(f.ciudad),
      canal: texto(f.canal),
      canalDetalle: texto(f.canal_detalle),
      correo: texto(f.correo),
      rol: f.rol as Rol,
      conCuenta: Boolean(f.con_cuenta),
      activo: f.activo !== false,
      bajaEn: texto(f.baja_en),
      creadoEn: String(f.creado_en),
      pedidos: num(f.pedidos),
      pedidosActivos: num(f.pedidos_activos),
      totalEntregado: num(f.total_entregado),
      // columnas de la migración 035: si no está aplicada llegan sin definir
      entregados: f.entregados == null ? null : num(f.entregados),
      primeraCompra: texto(f.primera_compra),
      ultimaCompra: texto(f.ultima_compra),
      saldo: f.saldo == null ? null : num(f.saldo),
    }));
  }

  async notaDeCliente(clienteId: number): Promise<NotaDeCliente> {
    const { data, error } = await supabase().from("cliente_nota").select("nota, actualizado_en").eq("cliente_id", clienteId).maybeSingle();
    if (error) {
      if (faltaEnEsquema(error)) return { disponible: false, nota: "", actualizadoEn: null };
      throw traducirError(error);
    }
    const f = data as { nota?: unknown; actualizado_en?: unknown } | null;
    return { disponible: true, nota: texto(f?.nota) ?? "", actualizadoEn: texto(f?.actualizado_en) };
  }

  async guardarNotaDeCliente(clienteId: number, nota: string): Promise<void> {
    const consulta = nota
      ? supabase().from("cliente_nota").upsert({ cliente_id: clienteId, nota, actualizado_en: new Date().toISOString() }, { onConflict: "cliente_id" })
      : supabase().from("cliente_nota").delete().eq("cliente_id", clienteId);
    const { error } = await consulta;
    if (error) throw traducirError(error);
  }

  async guardarCliente(c: ClienteEditable): Promise<number> {
    const datos = {
      nombre: c.nombre,
      telefono: c.telefono || null,
      direccion: c.direccion || null,
      ciudad: c.ciudad || null,
      canal_id: c.canalId,
    };
    const db = supabase().from("cliente");
    const idDe = (r: Parameters<typeof revisar>[0]) => num((revisar(r) as { id: number }).id);
    if (c.id) return idDe(await db.update(datos).eq("id", c.id).select("id").single());
    return sinRepetir({
      huella: `cliente ${JSON.stringify(datos)}`,
      guardar: async () => idDe(await supabase().from("cliente").insert(datos).select("id").single()),
      buscar: async (desde) => {
        const iguales = supabase().from("cliente").select("id").eq("nombre", datos.nombre).gte("creado_en", desde);
        const r = await (datos.telefono ? iguales.eq("telefono", datos.telefono) : iguales.is("telefono", null)).order("id", { ascending: false });
        return (revisar(r) as { id: number }[]).map((x) => num(x.id));
      },
    });
  }

  async canales(): Promise<{ id: number; nombre: string }[]> {
    return revisar(await supabase().from("canal_origen").select("id, nombre").order("id"));
  }

  async darDeBajaCliente(clienteId: number): Promise<void> {
    revisar(await supabase().rpc("dar_de_baja_cliente", { p_cliente_id: clienteId }));
  }

  async reactivarCliente(clienteId: number): Promise<void> {
    revisar(await supabase().rpc("reactivar_cliente", { p_cliente_id: clienteId }));
  }

  async borrarCliente(clienteId: number): Promise<void> {
    revisar(await supabase().rpc("borrar_cliente", { p_cliente_id: clienteId }));
  }

  async unirClientes(sobraId: number, quedaId: number): Promise<UnionDeClientes> {
    const r = await supabase().rpc("unir_clientes", { p_sobra: sobraId, p_queda: quedaId });
    if (r.error && faltaEnEsquema(r.error)) {
      throw new ErrorDeDatos("desconocido", "Unir clientes se activa al aplicar la migración 037 en Supabase. Mientras tanto no se cambió nada.");
    }
    const j = (revisar(r) ?? {}) as Record<string, unknown>;
    return { pedidos: num(j.pedidos), cotizaciones: num(j.cotizaciones), boletos: num(j.boletos), pasoCuenta: j.paso_cuenta === true };
  }

  async crearEnlaceCuenta(clienteId: number): Promise<{ codigo: string; venceEn: string }> {
    const filas = revisar(await supabase().rpc("crear_enlace_cuenta", { p_cliente_id: clienteId })) as { codigo: string; vence_en: string }[];
    const f = filas[0];
    if (!f) throw new ErrorDeDatos("desconocido", "No se pudo generar el código. Inténtalo de nuevo.");
    return { codigo: f.codigo, venceEn: f.vence_en };
  }

  async listarPedidos(): Promise<PedidoAdmin[]> {
    const todas = await todasLasFilas<Record<string, unknown>>((desde, hasta) =>
      supabase().from("pedido_detalle").select("*").order("creado_en", { ascending: false }).order("id", { ascending: false }).range(desde, hasta),
    ).catch((e) => { throw traducirError(e); });
    return todas.map(aPedido);
  }

  async buscarPedidos(f: FiltroPedidos, desde: number, cuantos: number): Promise<PaginaDePedidos> {
    try {
      // La forma de pago vive en otra tabla (pedido_pago) y la vista no se
      // puede cruzar desde aquí: primero se piden los pedidos que tienen un
      // pago así (los más recientes) y luego se filtra por esos números.
      let ids: number[] | null = null;
      let parcial = false;
      if (f.forma) {
        const pagos = revisar(
          await supabase().from("pedido_pago").select("pedido_id").eq("forma", f.forma).order("pagado_en", { ascending: false }).limit(TOPE_PAGOS_POR_FORMA),
        ) as { pedido_id: number }[];
        parcial = pagos.length >= TOPE_PAGOS_POR_FORMA;
        ids = [...new Set(pagos.map((x) => num(x.pedido_id)))];
        if (ids.length === 0) return { filas: [], total: 0, parcial: false };
      }

      let q = supabase().from("pedido_detalle").select("*", { count: "exact" });
      if (f.vista === "activos") q = q.in("estado", ESTADOS_ACTIVOS);
      else if (f.vista !== "todos") q = q.eq("estado", f.vista);
      if (f.clienteId !== null) q = q.eq("cliente_id", f.clienteId);
      if (ids) q = q.in("id", ids);
      if (f.pago === "pagados") q = q.lte("saldo", 0);
      else if (f.pago === "con-saldo") q = q.gt("saldo", 0).neq("estado", "cancelado");
      if (f.desde) q = q.gte("creado_en", inicioDelDia(f.desde));
      if (f.hasta) q = q.lt("creado_en", inicioDelDia(diaSiguiente(f.hasta)));
      // cada palabra debe aparecer en algún campo (los .or se suman con "y")
      for (const palabra of f.palabras) q = q.or(condicionDeBusqueda(palabra));

      const [columna, ascendente] = ORDEN[f.orden];
      q = q.order(columna, { ascending: ascendente });
      if (columna !== "id") q = q.order("id", { ascending: false });
      const r = await q.range(desde, desde + cuantos - 1);
      // pedir una página más allá del final no es un error: es una lista vacía
      if (r.error && (r.error as { code?: string }).code === "PGRST103") return { filas: [], total: 0, parcial };
      const filas = revisar(r) as Record<string, unknown>[];
      return { filas: filas.map(aPedido), total: r.count ?? filas.length, parcial };
    } catch (e) {
      throw traducirError(e);
    }
  }

  async pedido(id: number): Promise<PedidoAdmin | null> {
    const filas = revisar(await supabase().from("pedido_detalle").select("*").eq("id", id).limit(1)) as Record<string, unknown>[];
    return filas[0] ? aPedido(filas[0]) : null;
  }

  async pedidosPendientes(): Promise<PedidosPendientes> {
    const db = supabase();
    const contar = (estado: EstadoPedido) => db.from("pedido").select("id", { count: "exact", head: true }).eq("estado", estado);
    try {
      const [abiertos, entregados, cancelados] = await Promise.all([
        // solo las columnas de la cuenta: así la base no arma historial ni pagos
        todasLasFilas<Record<string, unknown>>((desde, hasta) =>
          db
            .from("pedido_detalle")
            .select("id, estado, precio_pactado, anticipo, saldo, cliente_id")
            .or(`estado.in.(${ESTADOS_ACTIVOS.join(",")}),and(estado.eq.entregado,saldo.gt.0)`)
            .order("id")
            .range(desde, hasta),
        ),
        contar("entregado"),
        contar("cancelado"),
      ]);
      if (entregados.error) throw entregados.error;
      if (cancelados.error) throw cancelados.error;
      return {
        abiertos: abiertos.map(
          (f): PedidoLigero => ({
            id: num(f.id),
            estado: f.estado as EstadoPedido,
            precioPactado: num(f.precio_pactado),
            anticipo: num(f.anticipo),
            saldo: num(f.saldo),
            clienteId: num(f.cliente_id),
          }),
        ),
        entregados: entregados.count ?? 0,
        cancelados: cancelados.count ?? 0,
      };
    } catch (e) {
      throw traducirError(e);
    }
  }

  async entregarDecant(pedidoId: number, fiado: boolean): Promise<void> {
    const r = await supabase().rpc("entregar_decant", { p_pedido_id: pedidoId, p_fiado: fiado });
    if (r.error && faltaEnEsquema(r.error)) throw FALTA_036;
    revisar(r);
  }

  async crearPedido(p: NuevoPedido): Promise<number> {
    // pedido de un decant: se aparta sin tocar el frasco (migración 036)
    if (p.decantMl) {
      const r = await supabase().rpc("apartar_decant", {
        p_cliente_id: p.clienteId,
        p_presentacion_id: p.presentacionId,
        p_ml: p.decantMl,
        p_precio_lista: p.precioLista,
        p_descuento: p.descuento,
        p_pago: p.anticipo,
        p_forma: p.formaPago,
        p_ciudad: p.ciudadEntrega || null,
        p_notas: p.notas || null,
        p_nota_interna: p.notaInterna.trim() || null,
      });
      if (r.error && faltaEnEsquema(r.error)) throw FALTA_036;
      return num(revisar(r));
    }
    // una sola transacción en la base: pedido, pago inicial, costo y nota
    const id = revisar(
      await unaVez("crear_pedido_admin", {
        p_cliente_id: p.clienteId,
        p_presentacion_id: p.presentacionId,
        p_precio_lista: p.precioLista,
        p_descuento: p.descuento,
        p_pago: p.anticipo,
        p_forma: p.formaPago,
        p_entregado: p.pagoInicial === "venta-directa" || p.pagoInicial === "fiado",
        p_ciudad: p.ciudadEntrega || null,
        p_notas: p.notas || null,
        p_nota_interna: p.notaInterna.trim() || null,
        // solo se manda si es fiado: así las ventas normales siguen
        // funcionando aunque la migración 019 aún no esté aplicada
        ...(p.pagoInicial === "fiado" ? { p_fiado: true } : {}),
      }),
    );
    return num(id);
  }

  async registrarPago(pedidoId: number, monto: number, forma: FormaPago, nota: string): Promise<void> {
    revisar(await unaVez("registrar_pago", { p_pedido_id: pedidoId, p_monto: monto, p_forma: forma, p_nota: nota || null }));
  }

  async eliminarPago(pagoId: number): Promise<void> {
    revisar(await supabase().rpc("eliminar_pago", { p_pago_id: pagoId }));
  }

  async actualizarPedido(id: number, c: CambiosDePedido): Promise<void> {
    const datos: Record<string, unknown> = {};
    if (c.estado !== undefined) datos.estado = c.estado;
    if (c.descuento !== undefined) datos.descuento = c.descuento;
    if (c.precioPactado !== undefined) datos.precio_pactado = c.precioPactado;
    if (c.ciudadEntrega !== undefined) datos.ciudad_entrega = c.ciudadEntrega;
    if (c.notas !== undefined) datos.notas = c.notas;
    const r = await supabase().from("pedido").update(datos).eq("id", id).select("id");
    if ((revisar(r) as unknown[]).length === 0) throw traducirError({ code: "42501" });
  }

  async devolverVenta(pedidoId: number, motivo: string, reingreso: boolean): Promise<number> {
    const r = await supabase().rpc("devolver_venta", { p_pedido_id: pedidoId, p_motivo: motivo, p_reingreso: reingreso });
    if (r.error && faltaEnEsquema(r.error)) throw new ErrorDeDatos("desconocido", "Las devoluciones se activan al aplicar la migración 042 en Supabase.", "falta_migracion");
    return num(revisar(r));
  }

  async buscarDevolucion(pedidoId: number): Promise<Devolucion | null> {
    const r = await supabase().from("pedido_devolucion").select("motivo, reembolso, reingreso, creado_en").eq("pedido_id", pedidoId).maybeSingle();
    if (r.error && faltaEnEsquema(r.error)) return null;
    const f = revisar(r) as { motivo: string; reembolso: number; reingreso: boolean; creado_en: string } | null;
    return f ? { motivo: f.motivo, reembolso: num(f.reembolso), reingreso: f.reingreso, creadoEn: f.creado_en } : null;
  }

  async cambiarClienteDePedidos(ids: number[], clienteId: number): Promise<void> {
    const r = await supabase().from("pedido").update({ cliente_id: clienteId }).in("id", ids).select("id");
    if ((revisar(r) as unknown[]).length === 0) throw traducirError({ code: "42501" });
  }

  async renombrarBoletosDePedidos(ids: number[], nombre: string, telefono: string | null): Promise<void> {
    // los boletos de rifas ya sorteadas no cambian
    revisar(await supabase().rpc("renombrar_boletos", { p_pedidos: ids, p_nombre: nombre, p_telefono: telefono }));
  }

  async guardarNotaInterna(pedidoId: number, nota: string | null): Promise<void> {
    const tabla = supabase().from("pedido_nota_interna");
    const r = nota?.trim()
      ? await tabla.upsert({ pedido_id: pedidoId, nota: nota.trim(), actualizado_en: new Date().toISOString() })
      : await tabla.delete().eq("pedido_id", pedidoId);
    revisar(r);
  }

  async guardarCostoReal(pedidoId: number, costo: number | null): Promise<void> {
    const tabla = supabase().from("pedido_costo");
    const r =
      costo === null
        ? await tabla.delete().eq("pedido_id", pedidoId)
        : await tabla.upsert({ pedido_id: pedidoId, costo, origen: "manual", actualizado_en: new Date().toISOString() });
    revisar(r);
  }
}
