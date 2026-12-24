/**
 * Reglas de la cuenta del cliente: validar el registro, explicar el
 * estado de cada pedido y armar su línea de tiempo. Lo puro se prueba
 * en pruebas/cuenta.test.ts; ServicioCuenta recibe su repositorio por
 * constructor para poder probarse con uno falso.
 */
import { ErrorDeDatos, ErrorDeValidacion, type ProblemaDeCampo } from "../../compartido/errores";
import type {
  DatosDeRegistro,
  EnlaceRevisado,
  EventoDeCuenta,
  MiTarjeta,
  PedidoPropio,
  Perfil,
  RepositorioCuenta,
  SesionActual,
} from "../datos/repositorio-cuenta";
import { DESCUENTO_BIENVENIDA, OTRA_CIUDAD } from "./tienda";

export { ErrorDeDatos, ErrorDeValidacion };
export type { DatosDeRegistro, EnlaceRevisado, EventoDeCuenta, MiTarjeta, PedidoPropio, Perfil, ProblemaDeCampo, SesionActual };

export { LARGO_MINIMO_CONTRASENA, LARGO_MAXIMO_CONTRASENA, problemaDeContrasena } from "../../compartido/contrasena";
import { problemaDeContrasena } from "../../compartido/contrasena";

/** Topes que también hace cumplir la base (migración 015). */
export const LARGO_MAXIMO_NOMBRE = 120;
export const LARGO_MAXIMO_NOTAS = 500;

/**
 * WhatsApp de México: 10 dígitos (lada + número). Acepta que lo escriban
 * con +52 (o el viejo +521 de celulares), espacios, guiones o paréntesis.
 * "+52 (33) 1234-5678" → "3312345678". Cualquier otra cosa → null: ni 9
 * dígitos, ni 11, ni un número que empiece en 0 o 1 (no existen en México).
 */
export function normalizarTelefono(texto: string): string | null {
  let d = texto.replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("521")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("52")) d = d.slice(2);
  return /^[2-9]\d{9}$/.test(d) ? d : null;
}

export const MENSAJE_TELEFONO = "Escribe tu WhatsApp a 10 dígitos (lada + número).";

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// ------------------------------------------------------------------
// Dirección de envío: solo se pide para envíos a otra ciudad de la
// república. En Guadalajara, Zamora y Morelia se entrega en un punto
// acordado por WhatsApp, así que no hace falta.
// ------------------------------------------------------------------

export interface Direccion {
  calle: string;
  colonia: string;
  cp: string;
  municipio: string;
  estado: string;
  referencias: string;
}

export const DIRECCION_VACIA: Direccion = { calle: "", colonia: "", cp: "", municipio: "", estado: "", referencias: "" };

export const ESTADOS_DE_MEXICO = [
  "Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas", "Chihuahua",
  "Ciudad de México", "Coahuila", "Colima", "Durango", "Estado de México", "Guanajuato", "Guerrero",
  "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit", "Nuevo León", "Oaxaca", "Puebla",
  "Querétaro", "Quintana Roo", "San Luis Potosí", "Sinaloa", "Sonora", "Tabasco", "Tamaulipas",
  "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas",
] as const;

export const LARGO_MAXIMO_DIRECCION = 300;
const SEPARADOR = " · ";

/**
 * Cómo se entrega: en Guadalajara, Zamora y Morelia en un punto acordado
 * o a domicilio; a otra ciudad, por paquetería.
 */
export type FormaDeEntrega = "punto" | "domicilio" | "envio";

export const formaDeEntrega = (ciudad: string | null, aDomicilio: boolean): FormaDeEntrega =>
  ciudad === OTRA_CIUDAD ? "envio" : aDomicilio ? "domicilio" : "punto";

/** Al APARTAR, la dirección hace falta para envío o entrega a domicilio. */
export const requiereDireccion = (ciudad: string | null, aDomicilio = false) =>
  formaDeEntrega(ciudad, aDomicilio) !== "punto";

/** ¿Dejó la dirección en blanco? (al registrarse es opcional) */
export const direccionVacia = (d: Direccion) =>
  [d.calle, d.colonia, d.cp, d.municipio, d.estado, d.referencias].every((x) => !x.trim());

/** Canal "Otro": el cliente debe decir cuál. */
export const CANAL_OTRO = "Otro";
export const LARGO_MAXIMO_CANAL_DETALLE = 80;
export const requiereDetalleDeCanal = (canal: string) => canal === CANAL_OTRO;

const limpio = (t: string) => t.trim().replace(/\s+/g, " ").replaceAll("·", "-");

export function validarDireccion(d: Direccion): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (limpio(d.calle).length < 4) p.push({ campo: "calle", mensaje: "Calle y número." });
  if (limpio(d.colonia).length < 2) p.push({ campo: "colonia", mensaje: "Escribe la colonia." });
  if (!/^\d{5}$/.test(d.cp.trim())) p.push({ campo: "cp", mensaje: "Código postal de 5 dígitos." });
  if (limpio(d.municipio).length < 2) p.push({ campo: "municipio", mensaje: "Ciudad o municipio." });
  if (!(ESTADOS_DE_MEXICO as readonly string[]).includes(d.estado)) p.push({ campo: "estado", mensaje: "Elige el estado." });
  if (!p.length && componerDireccion(d).length > LARGO_MAXIMO_DIRECCION) {
    p.push({ campo: "referencias", mensaje: "Acorta las referencias." });
  }
  return p;
}

/** "Av. Juárez 120 · Col. Centro · C.P. 72000 · Puebla, Puebla · Ref. portón negro" */
export function componerDireccion(d: Direccion): string {
  const partes = [
    limpio(d.calle),
    `Col. ${limpio(d.colonia)}`,
    `C.P. ${d.cp.trim()}`,
    `${limpio(d.municipio)}, ${d.estado}`,
  ];
  if (limpio(d.referencias)) partes.push(`Ref. ${limpio(d.referencias)}`);
  return partes.join(SEPARADOR);
}

/** El camino de regreso para editar. Un texto libre viejo cae completo en "calle". */
export function separarDireccion(texto: string | null): Direccion {
  if (!texto) return { ...DIRECCION_VACIA };
  const partes = texto.split(SEPARADOR);
  const col = partes[1]?.startsWith("Col. ") ? partes[1].slice(5) : null;
  const cp = partes[2]?.match(/^C\.P\. (\d{5})$/)?.[1] ?? null;
  const lugar = partes[3]?.match(/^(.*), ([^,]+)$/);
  if (col === null || cp === null || !lugar) return { ...DIRECCION_VACIA, calle: texto };
  return {
    calle: partes[0]!,
    colonia: col,
    cp,
    municipio: lugar[1]!,
    estado: lugar[2]!,
    referencias: partes[4]?.startsWith("Ref. ") ? partes[4].slice(5) : "",
  };
}

// ------------------------------------------------------------------
// Registro
// ------------------------------------------------------------------

/** Lo que llena el cliente; la dirección se compone antes de enviarse. */
export type FormularioRegistro = Omit<DatosDeRegistro, "direccion"> & {
  direccion: Direccion;
  /** la contraseña otra vez, para descartar un error de dedo */
  confirmacion: string;
  aceptaTerminos: boolean;
};

function validarCanal(canal: string, detalle: string): ProblemaDeCampo[] {
  if (!canal) return [{ campo: "canal", mensaje: "Cuéntanos cómo nos conociste." }];
  if (requiereDetalleDeCanal(canal)) {
    const d = detalle.trim();
    if (d.length < 2) return [{ campo: "canalDetalle", mensaje: "¿Dónde o con quién? Escríbelo aquí." }];
    if (d.length > LARGO_MAXIMO_CANAL_DETALLE) return [{ campo: "canalDetalle", mensaje: "Acórtalo un poco." }];
  }
  return [];
}

/**
 * Al crear la cuenta la dirección es OPCIONAL: se pide al apartar, solo
 * si es envío o entrega a domicilio. Si la escribe, debe ir completa
 * (una dirección a medias no sirve para mandar nada).
 */
export function validarRegistro(d: FormularioRegistro): ProblemaDeCampo[] {
  const p: ProblemaDeCampo[] = [];
  if (d.nombre.trim().length < 3) p.push({ campo: "nombre", mensaje: "Escribe tu nombre completo." });
  else if (d.nombre.trim().length > LARGO_MAXIMO_NOMBRE) p.push({ campo: "nombre", mensaje: "El nombre es demasiado largo." });
  if (!normalizarTelefono(d.telefono)) p.push({ campo: "telefono", mensaje: MENSAJE_TELEFONO });
  if (!CORREO.test(d.correo.trim()) || d.correo.trim().length > 254) p.push({ campo: "correo", mensaje: "Revisa tu correo." });
  const clave = problemaDeContrasena(d.contrasena);
  if (clave) p.push({ campo: "contrasena", mensaje: clave });
  else if (d.confirmacion !== d.contrasena) p.push({ campo: "confirmacion", mensaje: "Las contraseñas no coinciden." });
  if (!d.ciudad) p.push({ campo: "ciudad", mensaje: "Elige tu ciudad." });
  if (!direccionVacia(d.direccion)) p.push(...validarDireccion(d.direccion));
  p.push(...validarCanal(d.canal, d.canalDetalle));
  if (!d.aceptaTerminos) p.push({ campo: "terminos", mensaje: "Acepta los términos para crear tu cuenta." });
  return p;
}

export interface FormularioPerfil {
  nombre: string;
  telefono: string;
  ciudad: string;
  direccion: Direccion;
  canalId: number | null;
}

export function validarPerfil(p: Pick<FormularioPerfil, "nombre" | "telefono"> & Partial<FormularioPerfil>): ProblemaDeCampo[] {
  const r: ProblemaDeCampo[] = [];
  if (p.nombre.trim().length < 3) r.push({ campo: "nombre", mensaje: "Escribe tu nombre completo." });
  else if (p.nombre.trim().length > LARGO_MAXIMO_NOMBRE) r.push({ campo: "nombre", mensaje: "El nombre es demasiado largo." });
  if (!normalizarTelefono(p.telefono)) r.push({ campo: "telefono", mensaje: MENSAJE_TELEFONO });
  if (p.direccion && !direccionVacia(p.direccion)) r.push(...validarDireccion(p.direccion));
  return r;
}

// ------------------------------------------------------------------
// 10 % de bienvenida. El cobro real lo decide la base (redondea a
// decenas igual que aquí y nunca baja del costo); esto es para mostrar.
// ------------------------------------------------------------------

export function precioConBienvenida(precio: number, porcentaje = DESCUENTO_BIENVENIDA): number {
  return Math.round((precio * (1 - porcentaje)) / 10) * 10;
}

/** "Jorge Duarte López" → "Jorge"; sin nombre, la parte del correo antes de la @. */
export function primerNombre(nombre: string | null | undefined, correo = ""): string {
  const n = (nombre ?? "").trim().split(/\s+/)[0];
  if (n && n.length > 1) return n.length > 14 ? `${n.slice(0, 13)}…` : n;
  return correo.split("@")[0] || "";
}

// ------------------------------------------------------------------
// Estados del pedido, contados para el cliente
// ------------------------------------------------------------------

export const ETAPAS = ["consultado", "apartado", "comprado", "entregado"] as const;

export const ESTADO_CLIENTE: Record<string, { titulo: string; texto: string }> = {
  consultado: { titulo: "Solicitado", texto: "Recibimos tu solicitud. Te escribimos por WhatsApp para acordar la compra." },
  apartado: { titulo: "Apartado", texto: "Recibimos tu anticipo. Estamos comprando tu perfume." },
  comprado: { titulo: "En camino", texto: "Ya lo tenemos. Coordinamos contigo la entrega." },
  entregado: { titulo: "Entregado", texto: "¡Gracias por tu compra! Que lo disfrutes." },
  cancelado: { titulo: "Cancelado", texto: "Este pedido se canceló." },
};

export interface Etapa {
  estado: string;
  titulo: string;
  fecha: string | null;
  hecha: boolean;
  actual: boolean;
}

/** Línea de tiempo de 4 pasos con la fecha en que se cumplió cada uno. */
export function etapasDe(p: Pick<PedidoPropio, "estado" | "historial">): Etapa[] {
  const indice = ETAPAS.indexOf(p.estado as (typeof ETAPAS)[number]);
  const fecha = (e: string) => p.historial.find((h) => h.estado === e)?.fecha ?? null;
  return ETAPAS.map((e, i) => ({
    estado: e,
    titulo: ESTADO_CLIENTE[e]!.titulo,
    fecha: fecha(e),
    hecha: p.estado !== "cancelado" ? i <= indice : fecha(e) !== null,
    actual: i === indice,
  }));
}

export const sePuedeCancelar = (p: Pick<PedidoPropio, "estado">) => p.estado === "consultado";

export const esActivo = (p: Pick<PedidoPropio, "estado">) => ["consultado", "apartado", "comprado"].includes(p.estado);

export function pedidosActivos(lista: PedidoPropio[]): number {
  return lista.filter(esActivo).length;
}

/** Lo último que recibió, sin repetir perfume: para volver a pedirlo de un toque. */
export function paraPedirOtraVez(lista: PedidoPropio[], cuantos = 3): PedidoPropio[] {
  const vistos = new Set<string>();
  return lista
    .filter((p) => {
      if (p.estado !== "entregado" || !p.perfume) return false;
      const clave = `${p.marca} ${p.perfume}`;
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    })
    .slice(0, cuantos);
}

/** Qué ahorro explicarle: el regalo de su tarjeta, la bienvenida o un descuento. null = ninguno. */
export function textoDeAhorro(p: Pick<PedidoPropio, "descuento" | "precioPactado" | "decantMl">): "regalo" | "bienvenida" | "descuento" | null {
  if (!(p.descuento > 0)) return null;
  if (p.decantMl === null) return "bienvenida";
  return p.precioPactado === 0 ? "regalo" : "descuento";
}

/** "3310400001" → "33 1040 0001" */
export const telefonoLegible = (t: string): string => t.replace(/^(\d{2})(\d{4})(\d{4})$/, "$1 $2 $3");

/** Lo que escribió para entrar: su WhatsApp o su correo. null = ninguno de los dos. */
export function quienEntra(texto: string): { telefono: string } | { correo: string } | null {
  const t = texto.trim();
  if (CORREO.test(t)) return { correo: t.toLowerCase() };
  const telefono = /[a-z@]/i.test(t) ? null : normalizarTelefono(t);
  return telefono ? { telefono } : null;
}

// ------------------------------------------------------------------
// Casos de uso
// ------------------------------------------------------------------

type Repo = Pick<
  RepositorioCuenta,
  | "sesionActual"
  | "descuentoBienvenida"
  | "registrar"
  | "entrar"
  | "salir"
  | "recuperar"
  | "reenviarConfirmacion"
  | "cambiarContrasena"
  | "alCambiar"
  | "canales"
  | "perfil"
  | "guardarPerfil"
  | "misPedidos"
  | "solicitar"
  | "cancelar"
  | "actualizarNombreDeSesion"
  | "enlacePendiente"
  | "olvidarEnlace"
  | "revisarEnlace"
  | "enlazarMiCuenta"
  | "registrarConTelefono"
  | "cambiarContrasenaConEnlace"
  | "miTarjeta"
  | "invitacionPendiente"
  | "olvidarInvitacion"
  | "revisarInvitacion"
>;

export class ServicioCuenta {
  constructor(private readonly repo: Repo) {}

  sesionActual = () => this.repo.sesionActual();
  descuentoBienvenida = () => this.repo.descuentoBienvenida();
  perfil = () => this.repo.perfil();
  canales = () => this.repo.canales();
  misPedidos = () => this.repo.misPedidos();
  salir = () => this.repo.salir();
  alCambiar = (e: (x: EventoDeCuenta) => void) => this.repo.alCambiar(e);

  /**
   * `captcha`: token de Turnstile que entrega la pantalla. Se valida
   * aquí que exista (si el CAPTCHA está activo) para no gastar una
   * llamada a la red que Supabase va a rechazar de todas formas.
   */
  async registrar(d: FormularioRegistro, volverA: string, captcha: string) {
    const problemas = validarRegistro(d);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    // si vino de un QR de la tienda, la cuenta se queda con ese cliente
    const enlace = this.repo.enlacePendiente();
    const invita = this.repo.invitacionPendiente();
    const r = await this.repo.registrar(
      {
        nombre: d.nombre.trim().replace(/\s+/g, " "),
        telefono: normalizarTelefono(d.telefono)!,
        correo: d.correo.trim().toLowerCase(),
        contrasena: d.contrasena,
        ciudad: d.ciudad,
        canal: d.canal,
        canalDetalle: requiereDetalleDeCanal(d.canal) ? d.canalDetalle.trim().replace(/\s+/g, " ") : "",
        direccion: direccionVacia(d.direccion) ? "" : componerDireccion(d.direccion),
        enlace,
        invita,
      },
      volverA,
      captcha,
    );
    // la base ya lo usó (o ya no servía): no se vuelve a intentar
    if (enlace) this.repo.olvidarEnlace();
    if (invita) this.repo.olvidarInvitacion();
    return { ...r, conEnlace: Boolean(enlace) };
  }

  // ---------------------------------------------------------- QR de la tienda
  enlacePendiente = () => this.repo.enlacePendiente();
  olvidarEnlace = () => this.repo.olvidarEnlace();
  revisarEnlace = (codigo: string) => this.repo.revisarEnlace(codigo);

  /** Enlaza la cuenta abierta con el cliente del QR y olvida el código (sirva o no). */
  async enlazarMiCuenta(codigo: string) {
    try {
      const r = await this.repo.enlazarMiCuenta(codigo);
      this.repo.olvidarEnlace();
      return r;
    } catch (e) {
      if (e instanceof ErrorDeDatos && (e.pista === "enlace_vencido" || e.pista === "cuenta_admin")) this.repo.olvidarEnlace();
      throw e;
    }
  }

  /** Con el enlace de la tienda: solo pone una contraseña y queda con su teléfono. */
  async registrarConTelefono(codigo: string, r: Pick<EnlaceRevisado, "telefono" | "nombre">, contrasena: string, captcha: string) {
    const problema = problemaDeContrasena(contrasena);
    if (problema) throw new ErrorDeValidacion([{ campo: "contrasena", mensaje: problema }]);
    await this.repo.registrarConTelefono({ telefono: r.telefono!, nombre: r.nombre ?? "", contrasena, enlace: codigo, invita: this.repo.invitacionPendiente() }, captcha);
    this.repo.olvidarEnlace();
    this.repo.olvidarInvitacion();
  }

  /** Contraseña nueva con el enlace de la tienda; después entra solo. */
  async cambiarContrasenaConEnlace(codigo: string, telefono: string, nueva: string, captcha: string) {
    const problema = problemaDeContrasena(nueva);
    if (problema) throw new ErrorDeValidacion([{ campo: "contrasena", mensaje: problema }]);
    await this.repo.cambiarContrasenaConEnlace(codigo, nueva);
    this.repo.olvidarEnlace();
    await this.repo.entrar({ telefono }, nueva, captcha);
  }

  miTarjeta = () => this.repo.miTarjeta();
  invitacionPendiente = () => this.repo.invitacionPendiente();
  revisarInvitacion = (codigo: string) => this.repo.revisarInvitacion(codigo);

  async entrar(usuario: string, contrasena: string, captcha: string) {
    const quien = quienEntra(usuario);
    if (!quien || !contrasena) {
      throw new ErrorDeValidacion([{ campo: "correo", mensaje: "Escribe tu WhatsApp a 10 dígitos o tu correo." }]);
    }
    return this.repo.entrar(quien, contrasena, captcha);
  }

  async recuperar(correo: string, volverA: string, captcha: string) {
    if (!CORREO.test(correo.trim())) {
      throw new ErrorDeValidacion([{ campo: "correo", mensaje: "Escribe tu correo para mandarte el enlace." }]);
    }
    return this.repo.recuperar(correo.trim().toLowerCase(), volverA, captcha);
  }

  async reenviarConfirmacion(correo: string, volverA: string, captcha: string) {
    if (!CORREO.test(correo.trim())) {
      throw new ErrorDeValidacion([{ campo: "correo", mensaje: "Escribe tu correo para mandarte el enlace." }]);
    }
    return this.repo.reenviarConfirmacion(correo.trim().toLowerCase(), volverA, captcha);
  }

  async cambiarContrasena(nueva: string, confirmacion: string) {
    const problema = problemaDeContrasena(nueva);
    if (problema) throw new ErrorDeValidacion([{ campo: "contrasena", mensaje: problema }]);
    if (nueva !== confirmacion) throw new ErrorDeValidacion([{ campo: "confirmacion", mensaje: "No coinciden." }]);
    return this.repo.cambiarContrasena(nueva);
  }

  async guardarPerfil(p: FormularioPerfil) {
    const problemas = validarPerfil(p);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    const nombre = p.nombre.trim().replace(/\s+/g, " ");
    await this.repo.guardarPerfil({
      nombre,
      telefono: normalizarTelefono(p.telefono),
      direccion: direccionVacia(p.direccion) ? null : componerDireccion(p.direccion),
      ciudad: p.ciudad || null,
      canalId: p.canalId,
    });
    await this.repo.actualizarNombreDeSesion(nombre).catch(() => {});
    return nombre;
  }

  /** Envío o entrega a domicilio exigen dirección completa; en un punto acordado no se pide. */
  async apartar(presentacionId: number | null, ciudad: string | null, notas: string, direccion: Direccion | null = null, aDomicilio = false) {
    if (presentacionId === null) {
      throw new ErrorDeDatos("regla", "Este perfume no se puede apartar en línea. Pídelo por WhatsApp.");
    }
    let envio: string | null = null;
    if (requiereDireccion(ciudad, aDomicilio)) {
      const problemas = validarDireccion(direccion ?? DIRECCION_VACIA);
      if (problemas.length) throw new ErrorDeValidacion(problemas);
      envio = componerDireccion(direccion!);
    }
    const nota = notas.trim();
    if (nota.length > LARGO_MAXIMO_NOTAS) {
      throw new ErrorDeValidacion([{ campo: "notas", mensaje: `Acorta tus notas a ${LARGO_MAXIMO_NOTAS} caracteres.` }]);
    }
    return this.repo.solicitar(presentacionId, ciudad, nota || null, envio);
  }

  cancelar(pedidoId: number) {
    return this.repo.cancelar(pedidoId);
  }
}

/** Días en que una cuenta sigue siendo nueva para presentarle la tarjeta (p. ej. si confirmó su correo en otro aparato). */
const DIAS_DE_CUENTA_NUEVA = 7;

/** ¿Acaba de crear su cuenta? Se sabe por la fecha de su sello de bienvenida. */
export function tocaPresentarSellos(t: Pick<MiTarjeta, "lista">, ahora: Date): boolean {
  return t.lista.some((s) => s.tipo === "cuenta" && ahora.getTime() - Date.parse(s.fecha) < DIAS_DE_CUENTA_NUEVA * 86_400_000);
}
