/**
 * Reglas de pedidos y clientes del panel. Las transiciones de estado
 * repiten a propósito las de la base (validar_transicion_pedido): aquí
 * deciden qué botones mostrar; allá, qué se permite de verdad.
 * Pruebas en pruebas/ventas.test.ts.
 */
import type { Devolucion, FiltroPedidos, PaginaDePedidos, UnionDeClientes } from "../../compartido/tipos";
import { PEDIDOS_POR_PAGINA, normalizarFiltro, resumenDePendientes } from "./pedidos-consulta";
import type {
  CambiosDePedido,
  ClienteAdmin,
  ClienteEditable,
  EstadoPedido,
  FormaPago,
  NuevoPedido,
  PagoInicial,
  PedidoAdmin,
} from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import type { RepositorioVentas } from "../datos/contratos";
import { RepositorioVentasSupabase } from "../datos/repositorio-ventas";
import { ErrorDeValidacion, type ProblemaDeCampo } from "./errores";
import { NOMBRE_MOSTRADOR } from "./busqueda";
import { redondearADecenas } from "./precios";

// ------------------------------------------------------------------
// Estados
// ------------------------------------------------------------------

export const ESTADOS: Record<EstadoPedido, { nombre: string; accion: string; ayuda: string }> = {
  consultado: { nombre: "Solicitado", accion: "", ayuda: "El cliente preguntó o apartó en la página. Falta confirmar existencia y anticipo." },
  apartado: { nombre: "Apartado", accion: "Marcar apartado", ayuda: "Ya pagó anticipo. Toca comprarlo al proveedor." },
  comprado: { nombre: "Comprado", accion: "Marcar comprado", ayuda: "Ya lo tienes. Falta entregarlo y cobrar el saldo." },
  entregado: { nombre: "Entregado", accion: "Marcar entregado", ayuda: "Venta cerrada." },
  cancelado: { nombre: "Cancelado", accion: "Cancelar pedido", ayuda: "Se canceló o se devolvió." },
};

const SIGUIENTE: Partial<Record<EstadoPedido, EstadoPedido>> = {
  consultado: "apartado",
  apartado: "comprado",
  comprado: "entregado",
};

export const siguienteEstado = (e: EstadoPedido): EstadoPedido | null => SIGUIENTE[e] ?? null;

/** Lo entregado no se cancela: se devuelve, y queda escrito por qué. */
export const sePuedeDevolver = (p: Pick<PedidoAdmin, "estado">) => p.estado === "entregado";

export const esFinal = (e: EstadoPedido) => e === "entregado" || e === "cancelado";
export const esActivo = (e: EstadoPedido) => !esFinal(e);

export function transicionesDe(e: EstadoPedido): EstadoPedido[] {
  if (esFinal(e)) return [];
  const sig = siguienteEstado(e);
  return sig ? [sig, "cancelado"] : ["cancelado"];
}

/** Lo que conviene revisar antes de avanzar (no bloquea; la persona decide). */
export function advertenciaAlAvanzar(p: Pick<PedidoAdmin, "anticipo" | "saldo">, a: EstadoPedido): string | null {
  if (a === "apartado" && p.anticipo <= 0) return "Este pedido no tiene pagos registrados. Anota el anticipo en Pagos antes de marcarlo apartado.";
  if (a === "entregado" && p.saldo > 0) return `Queda un saldo de ${pesos(p.saldo)}. Si ya te pagó, regístralo en Pagos ("Pagó todo"). Si no, al entregarlo queda como fiado y lo verás en "Me deben".`;
  return null;
}

// ------------------------------------------------------------------
// Anticipo y mensajes
// ------------------------------------------------------------------

/** Porcentaje del precio que se pide de anticipo. Cámbialo aquí. */
export const PORCENTAJE_ANTICIPO = 0.5;

export function anticipoSugerido(precio: number): number {
  return Math.min(precio, redondearADecenas(precio * PORCENTAJE_ANTICIPO));
}

// ------------------------------------------------------------------
// Descuento de bienvenida y pagos
// ------------------------------------------------------------------

/** El mismo 10 % que aplica la página (privado.porcentaje_bienvenida). */
export const PORCENTAJE_BIENVENIDA = 0.1;

/** Pesos de descuento: el precio final se redondea a decenas, igual que en la página. */
export function descuentoBienvenida(precioLista: number): number {
  if (!Number.isFinite(precioLista) || precioLista <= 0) return 0;
  return precioLista - redondearADecenas(precioLista * (1 - PORCENTAJE_BIENVENIDA));
}

/** ¿Le toca la bienvenida? Sí, si no tiene otro pedido que no esté cancelado. */
export function esPrimeraCompra(clienteId: number | null, pedidos: PedidoAdmin[], salvo?: number): boolean {
  if (!clienteId) return false;
  return !pedidos.some((p) => p.clienteId === clienteId && p.id !== salvo && p.estado !== "cancelado");
}

/**
 * ¿Ya tiene algún pedido que no esté cancelado? Sale de las cuentas que
 * ya trae la lista de clientes (en curso o entregado), sin recorrer pedidos.
 */
export function yaCompro(c: Pick<ClienteAdmin, "pedidosActivos" | "totalEntregado"> | null | undefined): boolean {
  return Boolean(c && (c.pedidosActivos > 0 || c.totalEntregado > 0));
}

export const FORMAS_PAGO: Record<FormaPago, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  deposito: "Depósito",
  otro: "Otro",
};

/** Lo que falta por pagar si se aplica un precio nuevo. */
export function saldoCon(precioFinal: number, pagado: number): number {
  return Math.max(0, precioFinal - pagado);
}

export function validarPago(p: Pick<PedidoAdmin, "estado" | "saldo">, monto: number, forma: FormaPago | null): { campo: string; mensaje: string }[] {
  const r: { campo: string; mensaje: string }[] = [];
  if (p.estado === "cancelado") r.push({ campo: "monto", mensaje: "El pedido está cancelado." });
  else if (!Number.isFinite(monto) || monto <= 0) r.push({ campo: "monto", mensaje: "Escribe cuánto te pagó." });
  else if (monto > p.saldo) r.push({ campo: "monto", mensaje: `Es más de lo que falta por pagar (${pesos(p.saldo)}).` });
  if (!forma) r.push({ campo: "forma", mensaje: "Elige cómo te pagó." });
  return r;
}

const pesos = (n: number) => `$${n.toLocaleString("es-MX")}`;

/** Mensaje de WhatsApp listo para mandar según el estado del pedido. */
export function mensajeParaCliente(p: PedidoAdmin): string {
  const nombre = p.clienteNombre?.split(" ")[0] ?? "";
  const perfume = `${p.marca ?? ""} ${p.perfume ?? "tu perfume"}${p.ml ? ` de ${p.ml} ml` : ""}`.trim();
  switch (p.estado) {
    case "consultado":
      return `Hola ${nombre}, gracias por tu pedido #${p.id} de ${perfume} en Coco & Cuero. ¡Sí lo tenemos! El precio es ${pesos(p.precioPactado)}. Para apartarlo necesitamos un anticipo de ${pesos(anticipoSugerido(p.precioPactado))}. ¿Te paso los datos para transferir?`;
    case "apartado":
      return `Hola ${nombre}, recibimos tu anticipo de ${pesos(p.anticipo)} para el pedido #${p.id} (${perfume}). Ya lo estamos pidiendo; te aviso en cuanto lo tenga.`;
    case "comprado":
      return `Hola ${nombre}, ¡ya tenemos tu ${perfume}! (pedido #${p.id}). Quedan ${pesos(p.saldo)} por liquidar. ¿Cuándo y dónde te queda mejor la entrega${p.ciudadEntrega ? ` en ${p.ciudadEntrega}` : ""}?`;
    case "entregado":
      return `Hola ${nombre}, gracias por tu compra en Coco & Cuero. Esperamos que disfrutes tu ${perfume}. Si te gustó, nos ayudaría mucho que nos recomendaras.`;
    case "cancelado":
      return `Hola ${nombre}, sobre tu pedido #${p.id} (${perfume}): quedó cancelado. Si quieres otro perfume, aquí estoy para ayudarte.`;
  }
}

export function enlaceWhatsApp(telefono: string | null, texto: string): string | null {
  if (!telefono) return null;
  return `https://wa.me/52${telefono}?text=${encodeURIComponent(texto)}`;
}

// ------------------------------------------------------------------
// QR para que el cliente cree (o enlace) su cuenta de la página
// ------------------------------------------------------------------

/** La página pública: el QR siempre manda ahí (el CAPTCHA solo acepta ese dominio o localhost). */
export const PAGINA = "https://cocoycuero.com";

/** Origen para el enlace del QR: la página real, salvo cuando pruebas en tu compu. */
export function origenParaQr(hostname: string, origin: string): string {
  return /^(localhost|127\.|\[::1\])/.test(hostname) ? origin : PAGINA;
}

/** Solo clientes de verdad, activos y sin cuenta (ni admin ni "Venta de mostrador"). */
export function puedeEnlazarCuenta(c: Pick<ClienteAdmin, "activo" | "conCuenta" | "rol" | "nombre"> | null | undefined): boolean {
  return Boolean(c && c.activo && !c.conCuenta && c.rol === "cliente" && c.nombre !== NOMBRE_MOSTRADOR);
}

/** Mensaje para mandarle el enlace por WhatsApp si no está enfrente. */
export function mensajeEnlaceCuenta(nombre: string, enlace: string): string {
  const primero = nombre.trim().split(/\s+/)[0] ?? "";
  return `Hola ${primero}, gracias por tu compra en Coco & Cuero. Crea tu cuenta con este enlace y verás tus compras y tu número de cliente: ${enlace}\n(Sirve una sola vez y vence en 7 días.)`;
}

// ------------------------------------------------------------------
// Validación
// ------------------------------------------------------------------

/** Igual que en la página: 10 dígitos de México, con o sin +52 / +521. */
export function normalizarTelefono(t: string): string | null {
  let d = t.replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("521")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("52")) d = d.slice(2);
  return /^[2-9]\d{9}$/.test(d) ? d : null;
}

/** El cliente activo que ya usa ese WhatsApp, escrito como sea (+52, espacios…). */
export function clienteConTelefono<C extends Pick<ClienteAdmin, "telefono" | "activo">>(clientes: C[], telefono: string | null | undefined): C | undefined {
  const t = normalizarTelefono(telefono ?? "");
  return t ? clientes.find((c) => c.activo && c.telefono && normalizarTelefono(c.telefono) === t) : undefined;
}

/**
 * Clientes que comparten WhatsApp con otro (p. ej. lo diste de alta tú
 * y luego creó su cuenta en la página). No se unen solos: cualquiera
 * podría escribir el teléfono de otra persona. Solo se avisa.
 * Devuelve, por id de cliente, los números de cliente con los que choca.
 */
export function duplicadosPorTelefono(clientes: Pick<ClienteAdmin, "id" | "numeroCliente" | "telefono" | "activo">[]): Map<number, string[]> {
  const porTel = new Map<string, Pick<ClienteAdmin, "id" | "numeroCliente">[]>();
  for (const c of clientes) {
    // los dados de baja no cuentan: ya se resolvió
    const t = c.activo && c.telefono ? normalizarTelefono(c.telefono) : null;
    if (!t) continue;
    porTel.set(t, [...(porTel.get(t) ?? []), c]);
  }
  const r = new Map<number, string[]>();
  for (const grupo of porTel.values()) {
    if (grupo.length < 2) continue;
    for (const c of grupo) r.set(c.id, grupo.filter((o) => o.id !== c.id).map((o) => `#${o.numeroCliente}`));
  }
  return r;
}

export function validarCliente(c: ClienteEditable): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (c.nombre.trim().length < 2) p.push({ campo: "nombre", mensaje: "Escribe el nombre." });
  if (c.telefono.trim() && !normalizarTelefono(c.telefono)) p.push({ campo: "telefono", mensaje: "WhatsApp de 10 dígitos (lada + número), sin el +52." });
  if (c.direccion.length > 200) p.push({ campo: "direccion", mensaje: "Dirección demasiado larga." });
  return p;
}

/** Precio final del alta (lista menos descuento). */
export const precioFinalDe = (n: Pick<NuevoPedido, "precioLista" | "descuento">) => n.precioLista - (n.descuento || 0);

/** Lo que se cobra al registrar, según la opción elegida. */
export function pagoInicialDe(n: NuevoPedido): number {
  const final = precioFinalDe(n);
  if (n.pagoInicial === "completo" || n.pagoInicial === "venta-directa") return final;
  if (n.pagoInicial === "anticipo") return n.anticipo;
  if (n.pagoInicial === "fiado") return Number.isFinite(n.anticipo) ? n.anticipo : 0;
  return 0;
}

export function validarNuevoPedido(n: NuevoPedido): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  const final = precioFinalDe(n);
  if (!n.clienteId) p.push({ campo: "cliente", mensaje: "Elige el cliente." });
  if (!n.presentacionId) p.push({ campo: "presentacion", mensaje: "Elige el perfume y tamaño." });
  if (!Number.isFinite(n.precioLista) || n.precioLista <= 0) p.push({ campo: "precio", mensaje: "El precio debe ser mayor que cero." });
  else if (!Number.isFinite(n.descuento) || n.descuento < 0) p.push({ campo: "descuento", mensaje: "El descuento no puede ser negativo." });
  else if (final <= 0) p.push({ campo: "descuento", mensaje: "El descuento no puede ser igual o mayor que el precio." });
  if (n.pagoInicial === "anticipo") {
    if (!Number.isFinite(n.anticipo) || n.anticipo <= 0) p.push({ campo: "anticipo", mensaje: "Escribe cuánto dejó de anticipo." });
    else if (final > 0 && n.anticipo >= final) p.push({ campo: "anticipo", mensaje: "Eso ya es el precio completo: elige \"Pagó completo\"." });
  }
  if (n.pagoInicial === "fiado" && Number.isFinite(n.anticipo) && n.anticipo !== 0) {
    if (n.anticipo < 0) p.push({ campo: "anticipo", mensaje: "No puede ser negativo." });
    else if (final > 0 && n.anticipo >= final) p.push({ campo: "anticipo", mensaje: "Eso ya es el precio completo: elige \"Pagó y se lo llevó\"." });
  }
  if (pagoInicialDe(n) > 0 && !n.formaPago) p.push({ campo: "forma", mensaje: "Elige cómo te pagó." });
  if (n.decantMl !== undefined && n.decantMl !== null) {
    if (!Number.isInteger(n.decantMl) || n.decantMl <= 0 || n.decantMl > 100) p.push({ campo: "tamano", mensaje: "Elige de cuántos ml es el decant." });
    // el decant que se lleva en el momento ya tiene su pantalla (descuenta el frasco al instante)
    if (n.pagoInicial === "venta-directa" || n.pagoInicial === "fiado") {
      p.push({ campo: "pago", mensaje: "Si se lo lleva ahora, véndelo en Decants → Venta rápida. Aquí es para apartarlo y entregarlo después." });
    }
  }
  return p;
}

/** Pedido de un decant que todavía no se entrega. */
export const esDecantPorEntregar = (p: Pick<PedidoAdmin, "decantMl" | "estado">): boolean => p.decantMl !== null && esActivo(p.estado);

// ------------------------------------------------------------------
// Venta rápida: el cliente se elige, se crea ahí mismo o es "mostrador"
// ------------------------------------------------------------------

export type ClienteDeVenta =
  | { tipo: "existente"; id: number | null }
  | { tipo: "nuevo"; nombre: string; telefono: string }
  /** id null si todavía no existe el cliente genérico: se crea al guardar */
  | { tipo: "mostrador"; id: number | null };

/** Con "mostrador" no hay a quién cobrarle después: debe quedar pagado. */
export const PAGOS_SIN_DATOS: readonly PagoInicial[] = ["venta-directa", "completo"];

export function validarVentaRapida(n: NuevoPedido, c: ClienteDeVenta): ProblemaDeCampo[] {
  // el cliente se revisa aquí; el resto, con las reglas de siempre
  const p = validarNuevoPedido({ ...n, clienteId: 1 });
  if (c.tipo === "existente" && !c.id) p.unshift({ campo: "cliente", mensaje: "Busca al cliente, créalo o elige \"Sin datos\"." });
  if (c.tipo === "nuevo") {
    for (const x of validarCliente({ nombre: c.nombre, telefono: c.telefono, direccion: "", ciudad: "", canalId: null })) {
      p.unshift({ campo: x.campo === "nombre" ? "cliente-nombre" : "cliente-telefono", mensaje: x.mensaje });
    }
  }
  if (c.tipo === "mostrador" && !PAGOS_SIN_DATOS.includes(n.pagoInicial)) {
    p.push({ campo: "pago", mensaje: "Sin datos del cliente no hay a quién cobrarle después: debe quedar pagado. Para fiar o dejar saldo, escribe su nombre." });
  }
  return p;
}

export function validarCambios(p: Pick<PedidoAdmin, "precioPactado" | "anticipo">, c: CambiosDePedido): ProblemaDeCampo[] {
  const r: ProblemaDeCampo[] = [];
  const precio = c.precioPactado ?? p.precioPactado;
  if (c.descuento !== undefined && (!Number.isFinite(c.descuento) || c.descuento < 0)) {
    r.push({ campo: "descuento", mensaje: "El descuento no puede ser negativo." });
  }
  if (!Number.isFinite(precio) || precio <= 0) r.push({ campo: "precio", mensaje: "El precio final debe ser mayor que cero." });
  else if (precio < p.anticipo) r.push({ campo: "precio", mensaje: `Ya te pagó ${pesos(p.anticipo)}; el precio no puede quedar por debajo.` });
  return r;
}

/** Pasar pedidos a otro cliente: a alguien con nombre y distinto del que ya tienen. */
export function validarCambioDeCliente(pedidos: Pick<PedidoAdmin, "clienteId" | "estado">[], destino: ClienteDeVenta): ProblemaDeCampo[] {
  const r: ProblemaDeCampo[] = [];
  if (!pedidos.length) r.push({ campo: "pedidos", mensaje: "Elige al menos un perfume." });
  if (pedidos.some((p) => p.estado === "cancelado")) r.push({ campo: "pedidos", mensaje: "Un pedido cancelado ya no cambia de cliente." });
  if (destino.tipo === "nuevo") r.push(...validarCliente({ nombre: destino.nombre, telefono: destino.telefono, direccion: "", ciudad: "", canalId: null }).map((x) => (x.campo === "telefono" ? { ...x, campo: "cliente-telefono" } : { ...x, campo: "cliente" })));
  else if (destino.tipo === "mostrador" || !destino.id) r.push({ campo: "cliente", mensaje: "Elige a la persona o escribe su nombre para darla de alta." });
  else if (pedidos.some((p) => p.clienteId === destino.id)) r.push({ campo: "cliente", mensaje: "Ya está a nombre de esa persona." });
  return r;
}

/** El precio se puede cambiar mientras el pedido siga abierto o, ya entregado, mientras deba (fiado). */
export const puedeCambiarPrecio = (p: Pick<PedidoAdmin, "estado" | "saldo">): boolean => esActivo(p.estado) || esFiado(p);

/**
 * "Le di otro precio": lo que cambia en el pedido si queda en `nuevo`.
 * Por debajo del precio de lista, la diferencia queda como descuento;
 * igual o por encima, es el precio nuevo sin descuento.
 */
export function cambioDePrecio(p: Pick<PedidoAdmin, "precioPactado" | "descuento">, nuevo: number): { precioPactado: number; descuento: number } {
  const lista = p.precioPactado + p.descuento;
  const descuento = nuevo < lista ? Math.round((lista - nuevo) * 100) / 100 : 0;
  return { precioPactado: nuevo, descuento };
}

// ------------------------------------------------------------------
// Listas
// ------------------------------------------------------------------

export type VistaPedidos = "activos" | EstadoPedido | "todos";

export function filtrarPedidos(lista: PedidoAdmin[], vista: VistaPedidos, texto: string): PedidoAdmin[] {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  return lista.filter((p) => {
    if (vista === "activos" && !esActivo(p.estado)) return false;
    if (vista !== "activos" && vista !== "todos" && p.estado !== vista) return false;
    if (!palabras.length) return true;
    const pajar = sinAcentos(`#${p.id} ${p.clienteNombre ?? ""} ${p.numeroCliente ?? ""} ${p.clienteTelefono ?? ""} ${p.marca ?? ""} ${p.perfume ?? ""}`);
    return palabras.every((w) => pajar.includes(w));
  });
}

/** Dentro de Entregados: los que ya pagaron todo o los que deben (fiado). */
export type PagoEntregados = "todos" | "pagados" | "fiados";

export function filtrarPorPago(lista: PedidoAdmin[], pago: PagoEntregados): PedidoAdmin[] {
  if (pago === "todos") return lista;
  return lista.filter((p) => (pago === "fiados" ? esFiado(p) : p.estado === "entregado" && p.saldo <= 0));
}

export function contarPorPago(lista: PedidoAdmin[]): Record<PagoEntregados, number> {
  const entregados = lista.filter((p) => p.estado === "entregado");
  const fiados = entregados.filter(esFiado).length;
  return { todos: entregados.length, pagados: entregados.length - fiados, fiados };
}

export function resumirPedidos(lista: PedidoAdmin[]) {
  const de = (e: EstadoPedido) => lista.filter((p) => p.estado === e);
  const activos = lista.filter((p) => esActivo(p.estado));
  return {
    solicitados: de("consultado").length,
    apartados: de("apartado").length,
    comprados: de("comprado").length,
    porCobrar: activos.filter((p) => p.estado !== "consultado").reduce((s, p) => s + p.saldo, 0),
    fiado: lista.filter(esFiado).reduce((s, p) => s + p.saldo, 0),
    deudores: new Set(lista.filter(esFiado).map((p) => p.clienteId)).size,
    anticiposEnCurso: activos.reduce((s, p) => s + p.anticipo, 0),
    conteo: Object.fromEntries((["consultado", "apartado", "comprado", "entregado", "cancelado"] as EstadoPedido[]).map((e) => [e, de(e).length])) as Record<EstadoPedido, number>,
  };
}

export function filtrarClientes(lista: ClienteAdmin[], texto: string): ClienteAdmin[] {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return lista;
  return lista.filter((c) => {
    const pajar = sinAcentos(`#${c.numeroCliente} ${c.numeroCliente} ${c.nombre} ${c.telefono ?? ""} ${c.correo ?? ""} ${c.ciudad ?? ""}`);
    return palabras.every((w) => pajar.includes(w));
  });
}

// ------------------------------------------------------------------
// Fiados: ventas entregadas que todavía tienen saldo
// ------------------------------------------------------------------

/** Ya se lo llevó y todavía debe algo. */
export const esFiado = (p: Pick<PedidoAdmin, "estado" | "saldo">) => p.estado === "entregado" && p.saldo > 0;

export interface Deudor {
  clienteId: number;
  nombre: string;
  numeroCliente: number | null;
  telefono: string | null;
  /** lo que debe en total */
  debe: number;
  /** sus fiados, del más viejo al más nuevo */
  pedidos: PedidoAdmin[];
  /** fecha del fiado más viejo (cuándo se llevó lo primero que debe) */
  desde: string;
  /** último abono que hizo a lo que debe, si hizo alguno */
  ultimoAbono: { monto: number; fecha: string } | null;
}

/** Cuándo se entregó (cuenta desde ahí lo que lleva debiendo). */
function fechaEntrega(p: PedidoAdmin): string {
  return [...p.historial].reverse().find((e) => e.estado === "entregado")?.fecha ?? p.creadoEn;
}

/** Quién te debe, el que más debe primero. */
export function deudores(pedidos: PedidoAdmin[]): Deudor[] {
  const porCliente = new Map<number, PedidoAdmin[]>();
  for (const p of pedidos) if (esFiado(p)) porCliente.set(p.clienteId, [...(porCliente.get(p.clienteId) ?? []), p]);
  return [...porCliente.values()]
    .map((ps): Deudor => {
      const orden = [...ps].sort((a, b) => fechaEntrega(a).localeCompare(fechaEntrega(b)) || a.id - b.id);
      const abonos = orden.flatMap((p) => p.pagos).sort((a, b) => a.fecha.localeCompare(b.fecha));
      const ultimo = abonos.at(-1);
      const p0 = orden[0]!;
      return {
        clienteId: p0.clienteId,
        nombre: p0.clienteNombre ?? "Cliente",
        numeroCliente: p0.numeroCliente,
        telefono: p0.clienteTelefono,
        debe: orden.reduce((s, p) => s + p.saldo, 0),
        pedidos: orden,
        desde: fechaEntrega(p0),
        ultimoAbono: ultimo ? { monto: ultimo.monto, fecha: ultimo.fecha } : null,
      };
    })
    .sort((a, b) => b.debe - a.debe || a.desde.localeCompare(b.desde));
}

/** Días completos desde una fecha (para "lleva 12 días debiendo"). */
export function diasDesde(fechaIso: string, hoy = new Date()): number {
  return Math.max(0, Math.floor((hoy.getTime() - new Date(fechaIso).getTime()) / 86_400_000));
}

/**
 * Un abono se reparte del fiado más viejo al más nuevo: primero se
 * liquida lo que lleva más tiempo. Devuelve [pedido, monto] por pago.
 */
export function repartirAbono(pedidos: Pick<PedidoAdmin, "id" | "saldo">[], monto: number): [number, number][] {
  const r: [number, number][] = [];
  let resta = Math.round(monto * 100) / 100;
  for (const p of pedidos) {
    if (resta <= 0) break;
    const parte = Math.min(p.saldo, resta);
    if (parte > 0) r.push([p.id, parte]);
    resta = Math.round((resta - parte) * 100) / 100;
  }
  return r;
}

export function validarAbono(d: Pick<Deudor, "debe">, monto: number, forma: FormaPago | null): ProblemaDeCampo[] {
  const r: ProblemaDeCampo[] = [];
  if (!Number.isFinite(monto) || monto <= 0) r.push({ campo: "monto", mensaje: "Escribe cuánto te pagó." });
  else if (monto > d.debe) r.push({ campo: "monto", mensaje: `Es más de lo que debe (${pesos(d.debe)}).` });
  if (!forma) r.push({ campo: "forma", mensaje: "Elige cómo te pagó." });
  return r;
}

/** Recordatorio amable por WhatsApp con lo que debe. */
export function mensajeRecordatorio(d: Deudor): string {
  const nombre = d.nombre.split(" ")[0] ?? "";
  const cosas = d.pedidos.map((p) => `${p.marca ?? ""} ${p.perfume ?? "perfume"}`.trim());
  const lista = cosas.length === 1 ? `tu ${cosas[0]}` : `tus perfumes (${cosas.join(", ")})`;
  return `Hola ${nombre}, ¿cómo estás? Te escribo de Coco & Cuero para recordarte que quedan ${pesos(d.debe)} pendientes de ${lista}. Cuando puedas me avisas y te paso los datos para transferir, o me dices si prefieres pagar en efectivo. ¡Gracias!`;
}

// ------------------------------------------------------------------
// Casos de uso
// ------------------------------------------------------------------

export function validarCostoReal(costo: number | null, precio: number): ProblemaDeCampo[] {
  if (costo === null) return [];
  if (!Number.isFinite(costo) || costo < 0) return [{ campo: "costo", mensaje: "Escribe lo que pagaste, en pesos." }];
  if (costo > precio * 3 && precio > 0) return [{ campo: "costo", mensaje: "Revisa el costo: es más del triple del precio." }];
  return [];
}

/** Ganancia de un pedido: precio menos costo real. null si aún no hay costo. */
export function gananciaDe(p: Pick<PedidoAdmin, "precioPactado" | "costoReal">): number | null {
  return p.costoReal === null ? null : p.precioPactado - p.costoReal;
}
import { LARGO_DE_NOTA_DE_CLIENTE, problemaAlUnir } from "./clientes";

export class ServicioVentas {
  constructor(private readonly repo: RepositorioVentas) {}

  listarClientes = () => this.repo.listarClientes();
  darDeBajaCliente = (id: number) => this.repo.darDeBajaCliente(id);
  reactivarCliente = (id: number) => this.repo.reactivarCliente(id);
  borrarCliente = (id: number) => this.repo.borrarCliente(id);
  /** Une dos expedientes de la misma persona. No se puede deshacer: la pantalla confirma antes. */
  async unirClientes(sobra: ClienteAdmin, queda: ClienteAdmin): Promise<UnionDeClientes> {
    const problema = problemaAlUnir(sobra, queda);
    if (problema) throw new ErrorDeValidacion([{ campo: "cliente", mensaje: problema }]);
    return this.repo.unirClientes(sobra.id, queda.id);
  }
  notaDeCliente = (id: number) => this.repo.notaDeCliente(id);
  /** Nota interna del cliente: solo la ve el admin. Vacía = se borra. */
  async guardarNotaDeCliente(id: number, nota: string): Promise<void> {
    const limpia = nota.trim();
    if (limpia.length > LARGO_DE_NOTA_DE_CLIENTE) {
      throw new ErrorDeValidacion([{ campo: "nota", mensaje: `La nota no puede pasar de ${LARGO_DE_NOTA_DE_CLIENTE} caracteres` }]);
    }
    await this.repo.guardarNotaDeCliente(id, limpia);
  }
  /** Genera el código del QR (anula los anteriores de ese cliente). */
  crearEnlaceCuenta = (id: number) => this.repo.crearEnlaceCuenta(id);
  listarPedidos = () => this.repo.listarPedidos();
  /** Una página de la lista, filtrada y ordenada en la base. `pagina` empieza en 1. */
  buscarPedidos = (f: FiltroPedidos, pagina: number, porPagina = PEDIDOS_POR_PAGINA): Promise<PaginaDePedidos> =>
    this.repo.buscarPedidos(normalizarFiltro(f), (Math.max(1, Math.floor(pagina)) - 1) * porPagina, porPagina);
  pedido = (id: number) => this.repo.pedido(id);
  /** Los contadores de arriba de Pedidos, sin bajar la lista completa. */
  resumenDePendientes = async () => resumenDePendientes(await this.repo.pedidosPendientes());
  canales = () => this.repo.canales();

  async guardarCliente(c: ClienteEditable): Promise<number> {
    const problemas = validarCliente(c);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.guardarCliente({
      ...c,
      nombre: c.nombre.trim().replace(/\s+/g, " "),
      telefono: c.telefono.trim() ? normalizarTelefono(c.telefono)! : "",
      direccion: c.direccion.trim(),
      ciudad: c.ciudad.trim(),
    });
  }

  async crearPedido(n: NuevoPedido): Promise<number> {
    const problemas = validarNuevoPedido(n);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.crearPedido({
      ...n,
      anticipo: pagoInicialDe(n),
      formaPago: pagoInicialDe(n) > 0 ? n.formaPago : null,
      ciudadEntrega: n.ciudadEntrega.trim(),
      notas: n.notas.trim(),
    });
  }

  /**
   * Venta rápida en un paso: crea al cliente si hace falta (nuevo o el
   * genérico de mostrador) y luego registra la venta. Todo se valida
   * antes de guardar nada. Si el cliente se creó pero la venta falla,
   * `alCrearCliente` avisa su id para no duplicarlo al reintentar.
   */
  async registrarVenta(n: NuevoPedido, c: ClienteDeVenta, alCrearCliente?: (id: number) => void): Promise<{ pedidoId: number; clienteId: number }> {
    const problemas = validarVentaRapida(n, c);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    let clienteId = c.tipo === "nuevo" ? null : c.id;
    if (!clienteId) {
      clienteId = await this.guardarCliente(
        c.tipo === "nuevo"
          ? { nombre: c.nombre, telefono: c.telefono, direccion: "", ciudad: n.ciudadEntrega, canalId: null }
          : { nombre: NOMBRE_MOSTRADOR, telefono: "", direccion: "", ciudad: "", canalId: null },
      );
      alCrearCliente?.(clienteId);
    }
    const pedidoId = await this.crearPedido({ ...n, clienteId });
    return { pedidoId, clienteId };
  }

  async registrarPago(p: PedidoAdmin, monto: number, forma: FormaPago | null, nota = ""): Promise<void> {
    const problemas = validarPago(p, monto, forma);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    await this.repo.registrarPago(p.id, monto, forma!, nota.trim());
  }

  /** "Pagó todo": registra lo que falta. */
  liquidar = (p: PedidoAdmin, forma: FormaPago | null) => this.registrarPago(p, p.saldo, forma);

  eliminarPago = (pagoId: number) => this.repo.eliminarPago(pagoId);

  /**
   * Abono de un deudor: se reparte del fiado más viejo al más nuevo y se
   * registra un pago por pedido. Devuelve cuántos pedidos quedaron saldados.
   */
  async abonar(d: Deudor, monto: number, forma: FormaPago | null, nota = ""): Promise<number> {
    const problemas = validarAbono(d, monto, forma);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    let saldados = 0;
    for (const [id, parte] of repartirAbono(d.pedidos, monto)) {
      await this.repo.registrarPago(id, parte, forma!, nota.trim());
      if (parte >= (d.pedidos.find((p) => p.id === id)?.saldo ?? 0)) saldados++;
    }
    return saldados;
  }

  async guardarCambios(p: PedidoAdmin, c: CambiosDePedido, notaInterna?: string | null): Promise<void> {
    const problemas = validarCambios(p, c);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    if (Object.keys(c).length) await this.repo.actualizarPedido(p.id, c);
    if (notaInterna !== undefined && (notaInterna ?? "") !== (p.notaInterna ?? "")) {
      await this.repo.guardarNotaInterna(p.id, notaInterna);
    }
  }

  /** Deshace una venta entregada. Devuelve cuánto dinero hay que regresarle. */
  async devolver(p: Pick<PedidoAdmin, "id" | "estado" | "decantMl">, motivo: string, reingreso: boolean): Promise<number> {
    if (!sePuedeDevolver(p)) throw new ErrorDeValidacion([{ campo: "motivo", mensaje: "Solo se devuelve una venta entregada." }]);
    const texto = motivo.trim();
    if (texto.length < 3) throw new ErrorDeValidacion([{ campo: "motivo", mensaje: "Escribe por qué lo devolvió." }]);
    return this.repo.devolverVenta(p.id, texto.slice(0, 300), reingreso && p.decantMl === null);
  }

  buscarDevolucion(pedidoId: number): Promise<Devolucion | null> {
    return this.repo.buscarDevolucion(pedidoId);
  }

  /**
   * El pedido se registró a nombre de quien no era: pasa a otro cliente
   * con sus abonos e historial. `clientes` son los ya cargados. Si solo
   * falla el nombre del boleto de la rifa, el cambio queda y se avisa.
   */
  async cambiarCliente(
    pedidos: Pick<PedidoAdmin, "id" | "clienteId" | "estado">[],
    destino: ClienteDeVenta,
    clientes: ClienteAdmin[],
    alCrearCliente?: (id: number) => void,
  ): Promise<{ clienteId: number; nombre: string; boletosAlDia: boolean }> {
    const problemas = validarCambioDeCliente(pedidos, destino);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    let quien: { id: number; nombre: string; telefono: string | null };
    if (destino.tipo === "nuevo") {
      const id = await this.guardarCliente({ nombre: destino.nombre, telefono: destino.telefono, direccion: "", ciudad: "", canalId: null });
      alCrearCliente?.(id);
      quien = { id, nombre: destino.nombre.trim(), telefono: destino.telefono.trim() ? normalizarTelefono(destino.telefono) : null };
    } else {
      const c = clientes.find((x) => x.id === destino.id);
      if (!c) throw new ErrorDeValidacion([{ campo: "cliente", mensaje: "Ese cliente ya no existe. Elige otro." }]);
      quien = c;
    }
    const ids = pedidos.map((p) => p.id);
    await this.repo.cambiarClienteDePedidos(ids, quien.id);
    const boletosAlDia = await this.repo.renombrarBoletosDePedidos(ids, quien.nombre, quien.telefono).then(() => true, () => false);
    return { clienteId: quien.id, nombre: quien.nombre, boletosAlDia };
  }

  /**
   * Lo que realmente pagaste por el perfume. Texto vacío = borrar (vuelve
   * a usarse el costo de catálogo en los reportes).
   */
  async guardarCostoReal(p: PedidoAdmin, texto: string): Promise<void> {
    const limpio = texto.trim();
    const costo = limpio === "" ? null : Number(limpio);
    const problemas = validarCostoReal(costo, p.precioPactado);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    if (costo === p.costoReal) return;
    await this.repo.guardarCostoReal(p.id, costo);
  }

  /**
   * Entrega un pedido de decant. Con saldo pendiente solo sale si se
   * acepta como fiado. La base descuenta los ml del frasco abierto.
   */
  async entregarDecant(p: PedidoAdmin, fiado = false): Promise<void> {
    const problemas: { campo: string; mensaje: string }[] = [];
    if (p.decantMl === null) problemas.push({ campo: "estado", mensaje: "Ese pedido no es de un decant." });
    else if (!esActivo(p.estado)) problemas.push({ campo: "estado", mensaje: `El pedido ya está ${ESTADOS[p.estado].nombre}.` });
    else if (p.saldo > 0 && !fiado) problemas.push({ campo: "pago", mensaje: `Le faltan ${pesos(p.saldo)}. Registra el pago o entrégalo como fiado.` });
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    await this.repo.entregarDecant(p.id, fiado);
  }

  async cambiarEstado(p: PedidoAdmin, a: EstadoPedido): Promise<void> {
    // un decant no se "compra": al entregarlo hay que descontar el frasco y fijar su costo
    if (p.decantMl !== null && (a === "comprado" || a === "entregado")) {
      throw new ErrorDeValidacion([{ campo: "estado", mensaje: "Es un decant: usa «Entregar decant» para que se descuenten los ml del frasco." }]);
    }
    if (!transicionesDe(p.estado).includes(a)) {
      throw new ErrorDeValidacion([{ campo: "estado", mensaje: `No se puede pasar de ${ESTADOS[p.estado].nombre} a ${ESTADOS[a].nombre}.` }]);
    }
    await this.repo.actualizarPedido(p.id, { estado: a });
  }
}

export function crearServicioVentas() {
  return new ServicioVentas(new RepositorioVentasSupabase());
}
