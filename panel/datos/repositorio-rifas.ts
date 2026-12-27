import type { ActaSorteo, BoletoDeVenta, BoletoRifa, CompraDeBoleto, DatosRifas, EventoRifa, Rifa, RifaEditable } from "../../compartido/tipos";
import type { PasoDelGanador, RepositorioRifas } from "./contratos";
import { faltaEnEsquema, filasSiExiste, todasLasFilas } from "./consulta";
import { ErrorDeDatos, traducirError } from "./errores";
import { supabase } from "./supabase";

const FALTA_025 = new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración de rifas (025, ver el PR).", "falta_migracion");

const FALTA_043 = new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración de la rifa de body mist (043, ver el PR).", "falta_migracion");

const FALTA_045 = new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración del acta del sorteo (045, ver el PR).", "falta_migracion");

const FALTA_048 = new ErrorDeDatos("desconocido", "Falta aplicar en Supabase la migración del seguimiento del ganador (048, ver el PR).", "falta_migracion");

/** Para lo que nació con la 045: si no está, lo dice con su número. */
function revisar045<T>(r: { data: T | null; error: unknown }): T {
  if (r.error && faltaEnEsquema(r.error)) throw FALTA_045;
  return revisar(r);
}

function revisar<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) {
    const code = (r.error as { code?: string }).code;
    if (code === "PGRST205" || code === "PGRST202" || code === "42P01") throw FALTA_025;
    // número repetido: alguien más lo apartó mientras tanto
    if (code === "23505") throw new ErrorDeDatos("duplicado", "Alguno de esos números ya estaba apartado. Recarga y elige otros.");
    // la regla de la base: rifa ya sorteada o número fuera del rango
    if (code === "42501") throw new ErrorDeDatos("regla", "Esa rifa ya se sorteó o el número no existe; ya no se pueden mover sus boletos.");
    throw traducirError(r.error);
  }
  return r.data as T;
}

const num = (v: unknown) => Number(v ?? 0);
const texto = (v: unknown) => (v === null || v === undefined ? null : String(v));

export function aRifa(x: Record<string, unknown>): Rifa {
  return {
    id: num(x.id),
    nombre: String(x.nombre),
    premio: String(x.premio),
    presentacionId: x.presentacion_id === null || x.presentacion_id === undefined ? null : num(x.presentacion_id),
    costoPremio: num(x.costo_premio),
    precioBoleto: num(x.precio_boleto),
    boletos: num(x.boletos),
    fechaSorteo: texto(x.fecha_sorteo),
    notas: texto(x.notas),
    estado: x.estado === "sorteada" || x.estado === "cancelada" ? x.estado : "abierta",
    ganador: x.ganador === null || x.ganador === undefined ? null : num(x.ganador),
    sorteadaEn: texto(x.sorteada_en),
    creadaEn: String(x.creada_en),
    automatica: x.automatica === "decant" || x.automatica === "frasco" || x.automatica === "body_mist" ? x.automatica : null,
    canceladaEn: texto(x.cancelada_en),
    cancelacionMotivo: texto(x.cancelacion_motivo),
    archivadaEn: texto(x.archivada_en),
    ganadorAvisadoEn: texto(x.ganador_avisado_en),
    premioEntregadoEn: texto(x.premio_entregado_en),
  };
}

export function aBoleto(x: Record<string, unknown>): BoletoRifa {
  return {
    rifaId: num(x.rifa_id),
    numero: num(x.numero),
    nombre: String(x.nombre),
    telefono: texto(x.telefono),
    pagado: x.pagado === true,
    apartadoEn: String(x.apartado_en),
    pagadoEn: texto(x.pagado_en),
    pedidoId: x.pedido_id === null || x.pedido_id === undefined ? null : num(x.pedido_id),
    clienteId: x.cliente_id === null || x.cliente_id === undefined ? null : num(x.cliente_id),
  };
}

export function aCompraDeBoleto(x: Record<string, unknown>): CompraDeBoleto {
  const numero = (v: unknown) => (v === null || v === undefined ? null : num(v));
  return {
    id: num(x.id),
    clienteId: num(x.cliente_id),
    estado: x.estado as CompraDeBoleto["estado"],
    precioPactado: num(x.precio_pactado),
    saldo: num(x.saldo),
    marca: texto(x.marca),
    perfume: texto(x.perfume),
    ml: numero(x.ml),
    decantMl: numero(x.decant_ml),
    imagenUrl: texto(x.imagen_url),
    creadoEn: String(x.creado_en),
  };
}

const lista = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

export function aActa(x: Record<string, unknown>): ActaSorteo {
  return {
    rifaId: num(x.rifa_id),
    modalidad: x.modalidad === "externo" ? "externo" : "azar",
    numero: num(x.numero),
    ganador: String(x.ganador_nombre),
    telefono: texto(x.ganador_telefono),
    premio: String(x.premio),
    rifa: String(x.rifa_nombre),
    boletos: num(x.boletos),
    participantes: lista(x.participantes).map((p) => ({ numero: num(p.numero), nombre: String(p.nombre) })),
    fuera: lista(x.fuera).map((p) => ({ numero: num(p.numero), nombre: String(p.nombre), motivo: p.motivo as ActaSorteo["fuera"][number]["motivo"] })),
    semilla: texto(x.semilla),
    evidencia: texto(x.evidencia),
    sorteadoEn: String(x.sorteado_en),
    hechoPor: texto(x.hecho_por_correo),
  };
}

/** Renglones de la bitácora que se enseñan. */
const EVENTOS_A_LA_VISTA = 200;

/** Ventas por consulta: los números viajan en la dirección y no debe crecer de más. */
const VENTAS_POR_CONSULTA = 200;

export function aBoletoDeVenta(x: Record<string, unknown>): BoletoDeVenta {
  switch (x.motivo) {
    case "boleto":
    case "ya_tenia":
      return { motivo: x.motivo, rifaId: num(x.rifa_id), rifa: String(x.rifa), premio: String(x.premio), numero: num(x.numero), boletos: num(x.boletos), libres: num(x.libres), siguiente: texto(x.siguiente) };
    case "llena":
      return { motivo: "llena", rifaId: num(x.rifa_id), rifa: String(x.rifa) };
    case "mostrador":
    case "cancelada":
    case "no_participa":
    case "ya_participo":
    case "regalo":
      return { motivo: x.motivo };
    default:
      return { motivo: "sin_rifa" };
  }
}

export class RepositorioRifasSupabase implements RepositorioRifas {
  async cargar(): Promise<DatosRifas> {
    const db = supabase();
    // por páginas: con varias rifas los boletos pasan de 1 000 y Supabase
    // cortaba la lista sin avisar (un boleto apartado se veía libre)
    const leer = (tabla: string, orden: string[]) =>
      todasLasFilas<Record<string, unknown>>((desde, hasta) => {
        let q = db.from(tabla).select("*");
        for (const columna of orden) q = q.order(columna, { ascending: columna !== "creada_en" });
        return q.range(desde, hasta);
      }).catch((e) => revisar<Record<string, unknown>[]>({ data: null, error: e }));
    const [r, b] = await Promise.all([leer("rifa", ["creada_en", "id"]), leer("rifa_boleto", ["rifa_id", "numero"])]);
    return { rifas: r.map(aRifa), boletos: b.map(aBoleto) };
  }

  async comprasDeBoletos(pedidoIds: number[]): Promise<CompraDeBoleto[]> {
    const grupos: number[][] = [];
    for (let i = 0; i < pedidoIds.length; i += VENTAS_POR_CONSULTA) grupos.push(pedidoIds.slice(i, i + VENTAS_POR_CONSULTA));
    const filas = await Promise.all(
      grupos.map(async (ids) =>
        revisar(
          await supabase().from("pedido_detalle").select("id, cliente_id, estado, precio_pactado, saldo, marca, perfume, ml, decant_ml, imagen_url, creado_en").in("id", ids),
        ) as Record<string, unknown>[],
      ),
    );
    return filas.flat().map(aCompraDeBoleto);
  }

  async guardar(rifa: RifaEditable): Promise<number> {
    const r = await supabase().rpc("guardar_rifa", {
      p_id: rifa.id,
      p_nombre: rifa.nombre,
      p_premio: rifa.premio,
      p_presentacion_id: rifa.presentacionId,
      p_costo_premio: rifa.costoPremio,
      p_precio_boleto: rifa.precioBoleto,
      p_boletos: rifa.boletos,
      p_fecha_sorteo: rifa.fechaSorteo,
      p_notas: rifa.notas,
      // solo si es automática: así sigue sirviendo sin la migración 026
      ...(rifa.automatica ? { p_automatica: rifa.automatica } : {}),
    });
    // la base todavía no conoce ese tipo de rifa
    if (rifa.automatica === "body_mist" && r.error?.message.includes("Tipo de rifa automática desconocido")) throw FALTA_043;
    return num(revisar(r));
  }

  async borrar(rifaId: number): Promise<void> {
    revisar(await supabase().from("rifa").delete().eq("id", rifaId));
  }

  async cancelar(rifaId: number, motivo: string): Promise<void> {
    revisar045(await supabase().rpc("cancelar_rifa", { p_rifa_id: rifaId, p_motivo: motivo }));
  }

  async archivar(rifaId: number, archivar: boolean): Promise<void> {
    revisar045(await supabase().rpc("archivar_rifa", { p_rifa_id: rifaId, p_archivar: archivar }));
  }

  async marcarGanador(rifaId: number, paso: PasoDelGanador, hecho: boolean): Promise<void> {
    const r = await supabase().rpc("marcar_ganador", { p_rifa_id: rifaId, p_paso: paso, p_hecho: hecho });
    if (r.error && faltaEnEsquema(r.error)) throw FALTA_048;
    revisar(r);
  }

  async acta(rifaId: number): Promise<ActaSorteo | null> {
    const r = await supabase().from("rifa_sorteo").select("*").eq("rifa_id", rifaId).order("lugar").limit(1);
    if (r.error && faltaEnEsquema(r.error)) return null;
    const x = (revisar(r) as Record<string, unknown>[])[0];
    return x ? aActa(x) : null;
  }

  async historial(rifaId: number): Promise<EventoRifa[]> {
    const r = await supabase().from("rifa_evento").select("id, tipo, numero, motivo, detalle, creado_en").eq("rifa_id", rifaId).order("id", { ascending: false }).limit(EVENTOS_A_LA_VISTA);
    return (revisar(r) as Record<string, unknown>[]).map((x) => ({
      id: num(x.id),
      tipo: String(x.tipo),
      numero: x.numero === null ? null : num(x.numero),
      nombre: x.numero === null ? null : texto((x.detalle as Record<string, unknown> | null)?.nombre),
      motivo: texto(x.motivo),
      creadoEn: String(x.creado_en),
    }));
  }

  async ventasSinBoleto(): Promise<Map<number, number>> {
    const r = await supabase().rpc("ventas_sin_boleto");
    if (r.error && faltaEnEsquema(r.error)) return new Map();
    return new Map((revisar(r) as Record<string, unknown>[]).map((x) => [num(x.rifa_id), num(x.ventas)]));
  }

  async apartar(rifaId: number, numeros: number[], nombre: string, telefono: string | null, pagado: boolean): Promise<void> {
    revisar045(await supabase().rpc("apartar_boletos", { p_rifa_id: rifaId, p_numeros: numeros, p_nombre: nombre, p_telefono: telefono, p_pagado: pagado }));
  }

  async cambiarPagado(rifaId: number, numeros: number[], pagado: boolean, motivo: string | null): Promise<void> {
    revisar045(await supabase().rpc("cobrar_boletos", { p_rifa_id: rifaId, p_numeros: numeros, p_pagado: pagado, p_motivo: motivo }));
  }

  async liberar(rifaId: number, numeros: number[], motivo: string): Promise<void> {
    revisar045(await supabase().rpc("liberar_boletos", { p_rifa_id: rifaId, p_numeros: numeros, p_motivo: motivo }));
  }

  async boletoPorVenta(pedidoId: number): Promise<BoletoDeVenta | null> {
    const r = await supabase().rpc("boleto_por_venta", { p_pedido_id: pedidoId });
    // sin la 026 no hay rifas automáticas: la venta sigue igual
    if (r.error && ["PGRST202", "PGRST205", "42883"].includes((r.error as { code?: string }).code ?? "")) return null;
    return aBoletoDeVenta(revisar(r) as Record<string, unknown>);
  }

  async marcarSinRifa(pedidoIds: number[], sinRifa: boolean): Promise<boolean> {
    const r = await supabase().rpc("marcar_sin_rifa", { p_pedido_ids: pedidoIds, p_sin_rifa: sinRifa });
    if (r.error && faltaEnEsquema(r.error)) return false;
    revisar(r);
    return true;
  }

  async ventasQueNoParticipan(): Promise<{ noQuiso: number[]; regalo: number[] }> {
    const db = supabase();
    const [noQuiso, regalo] = await Promise.all([
      // null = falta la migración (044 o 040): no hay ninguna anotada
      filasSiExiste<{ id: number }>((desde, hasta) => db.from("pedido").select("id").eq("sin_rifa", true).order("id").range(desde, hasta)),
      filasSiExiste<{ pedido_id: number }>((desde, hasta) => db.from("regalo_uso").select("pedido_id").order("pedido_id").range(desde, hasta)),
    ]).catch((e) => revisar<never>({ data: null, error: e }));
    return { noQuiso: (noQuiso ?? []).map((x) => num(x.id)), regalo: (regalo ?? []).map((x) => num(x.pedido_id)) };
  }

  async sortear(rifaId: number, numero: number | null, evidencia: string | null): Promise<number> {
    return num(revisar045(await supabase().rpc("sortear_rifa", { p_rifa_id: rifaId, p_numero: numero, p_evidencia: evidencia })));
  }
}
