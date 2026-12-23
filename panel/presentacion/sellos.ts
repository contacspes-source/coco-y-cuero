/**
 * Tarjeta de sellos en el panel: los 8 círculos, entregar el regalo,
 * anotar quién invitó y el aviso después de vender. Reglas en
 * negocio/lealtad.ts y en la migración 040.
 */
import "../sellos.css";
import { enlaceParaCuenta } from "../../compartido/enlace-cuenta";
import type { Regalo, TarjetaSellos } from "../../compartido/lealtad";
import type { ClienteAdmin, FormaPago, TarjetaDeCliente } from "../../compartido/tipos";
import { opcionesDeCliente, opcionesDePerfume, type PresentacionElegible } from "../negocio/busqueda";
import { fmtMl, frascoAbierto, precioDecant, tamanosActivos } from "../negocio/decants";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../negocio/errores";
import {
  diferenciaDeRegalo,
  mensajeDeContrasena,
  mensajeDeSellos,
  regalosDisponibles,
  regalosSinCuenta,
  resumenDeTarjeta,
} from "../negocio/lealtad";
import { enlaceWhatsApp, origenParaQr } from "../negocio/ventas";
import { crearBuscador } from "./buscador";
import { estado, recargarClientes, recargarDecants, servicios } from "./estado";
import { avisar, conBotonOcupado, fmtPesos, h, iconoWhatsApp, marcarErrores, vaciar } from "./ui";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "America/Mexico_City" });
const primero = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? nombre;

const TITULO_SELLO = { compra: "Compra", amigo: "Amigo invitado", cuenta: "Abrió su cuenta" } as const;

/** Los 8 círculos (llenos los que ya tiene). */
export function circulos(t: TarjetaSellos, clase = ""): HTMLElement {
  return h(
    "ol",
    { clase: `sellos ${clase}`.trim(), role: "img", "aria-label": `${t.sellos} de ${t.meta} sellos` },
    Array.from({ length: t.meta }, (_, i) => {
      const s = t.lista[i];
      const lleno = i < t.sellos;
      return h(
        "li",
        { clase: `sello${lleno ? " lleno" : ""}${s?.tipo === "amigo" ? " de-amigo" : ""}`, title: s ? [TITULO_SELLO[s.tipo], s.nombre, fecha.format(new Date(s.fecha))].filter(Boolean).join(" · ") : null },
        lleno ? "✓" : String(i + 1),
      );
    }),
  );
}

interface Opciones {
  alSesionVencida: () => void;
}

function atender(e: unknown, op: Opciones): void {
  avisar(mensajeDe(e), "error");
  if (esDeSesion(e)) op.alSesionVencida();
}

function abrirDialogo(titulo: string, ...cuerpo: (HTMLElement | null)[]): HTMLDialogElement {
  const dialogo = h("dialog", { clase: "dialogo sellos-dialogo", "aria-label": titulo }, h("h2", null, titulo), ...cuerpo);
  dialogo.addEventListener("close", () => dialogo.remove());
  document.body.append(dialogo);
  dialogo.showModal();
  return dialogo;
}

// ------------------------------------------------------------ ficha
/** Panel "Tarjeta de sellos" de la ficha del cliente. Se carga solo. */
export function panelDeSellos(c: ClienteAdmin, op: Opciones): HTMLElement {
  const cuerpo = h("div", null, h("p", { clase: "panel-ayuda" }, "Cargando…"));
  const cargar = async () => {
    try {
      const t = await servicios.lealtad.cargar(c.id);
      if (!t) {
        vaciar(cuerpo, h("p", { clase: "panel-ayuda" }, c.activo && c.rol === "cliente" ? "La tarjeta de sellos se activa al aplicar la migración 040 en Supabase." : "Este cliente no lleva tarjeta."));
        return;
      }
      vaciar(cuerpo, contenidoDeTarjeta(c, t, op, () => void cargar()));
    } catch (e) {
      vaciar(cuerpo, h("p", { clase: "panel-ayuda" }, `No se pudo cargar: ${mensajeDe(e)} `, h("button", { type: "button", clase: "enlace", al: { click: () => void cargar() } }, "Reintentar")));
      if (esDeSesion(e)) op.alSesionVencida();
    }
  };
  void cargar();
  return h("section", { clase: "panel" }, h("h2", null, "Tarjeta de sellos"), cuerpo);
}

function contenidoDeTarjeta(c: ClienteAdmin, t: TarjetaDeCliente, op: Opciones, recargar: () => void): HTMLElement {
  const regalo = regalosDisponibles(t.tarjeta)[0];
  const wa = t.tarjeta.conCuenta ? enlaceWhatsApp(c.telefono, mensajeDeSellos(c.nombre, t.tarjeta)) : null;
  return h(
    "div",
    { clase: "sellos-ficha" },
    regalo ? tiraDeRegalo(c, regalo, op, recargar) : null,
    circulos(t.tarjeta),
    h("p", { clase: "sellos-texto" }, resumenDeTarjeta(t.tarjeta), t.tarjeta.valor ? ` Su regalo va en ${fmtPesos(t.tarjeta.valor)}.` : ""),
    t.tarjeta.conCuenta ? null : h("p", { clase: "panel-ayuda" }, textoSinCuenta(t)),
    h(
      "p",
      { clase: "sellos-texto" },
      t.padrino ? `Lo invitó ${t.padrino}. ` : null,
      h("button", { type: "button", clase: "enlace", al: { click: () => abrirPadrino(c, t, op, recargar) } }, t.padrino ? "Cambiar" : "¿Quién lo invitó?"),
      t.invitados ? ` · Ha invitado a ${t.invitados}.` : null,
    ),
    wa ? h("a", { clase: "boton boton-fantasma boton-chico sellos-wa", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Contarle cómo va") : null,
    // entra con su teléfono: no tiene correo para recuperar la contraseña
    c.conCuenta && !c.correo
      ? h("button", { type: "button", clase: "enlace", al: { click: () => void abrirContrasena(c, op) } }, "Olvidó su contraseña")
      : null,
  );
}

function textoSinCuenta(t: TarjetaDeCliente): string {
  if (regalosDisponibles(t.alAbrir).length) return "Al abrir su cuenta ya puede usar un decant gratis.";
  return t.alAbrir.sellos > t.tarjeta.sellos ? `Al abrir su cuenta tendrá ${t.alAbrir.sellos} de ${t.alAbrir.meta} (cuentan sus compras desde el 4 de diciembre).` : "Necesita su cuenta para usar el regalo.";
}

function tiraDeRegalo(c: ClienteAdmin, regalo: Regalo, op: Opciones, alTerminar: () => void): HTMLElement {
  return h(
    "div",
    { clase: "sellos-regalo" },
    h("p", null, h("strong", null, `Tiene un decant gratis de hasta ${fmtPesos(regalo.valor)}`), regalo.venceEn ? h("span", null, `Vence el ${fecha.format(new Date(regalo.venceEn))}`) : null),
    h("button", { type: "button", clase: "boton boton-primario boton-chico", al: { click: () => void abrirRegalo(c, regalo, op, alTerminar) } }, "Entregar regalo"),
  );
}

// ------------------------------------------------------------ entregar regalo
export async function abrirRegalo(c: ClienteAdmin, regalo: Regalo, op: Opciones, alTerminar: () => void): Promise<void> {
  try {
    await recargarDecants();
  } catch (e) {
    atender(e, op);
    return;
  }
  let p: PresentacionElegible | null = null;
  let ml: number | null = null;
  let forma: FormaPago | null = null;

  const precio = () => (p && ml ? precioDecant(estado.decants, { perfumeId: p.perfumeId, precio: p.precio, ml: p.ml }, ml).precio : 0);
  const tamanos = h("div", { clase: "sellos-opciones", role: "group", "aria-label": "Tamaño" });
  const formas = h("div", { clase: "sellos-opciones", role: "group", "aria-label": "Cómo paga la diferencia" });
  const cuenta = h("p", { clase: "sellos-cuenta", "aria-live": "polite" });
  const guardar = h("button", { type: "button", clase: "boton boton-primario" }, "Entregar gratis");
  const opcion = (texto: string, activa: boolean, al: () => void, disabled = false) =>
    h("button", { type: "button", clase: `sellos-opcion${activa ? " activa" : ""}`, "aria-pressed": String(activa), disabled, al: { click: al } }, texto);

  function pintar() {
    const f = frascoAbierto(estado.decants, p?.presentacionId ?? null);
    vaciar(
      tamanos,
      ...(p
        ? tamanosActivos(estado.decants).map((t) => {
            const cuesta = precioDecant(estado.decants, { perfumeId: p!.perfumeId, precio: p!.precio, ml: p!.ml }, t.ml).precio;
            const alcanza = !!f && (f.sinMedir || t.ml <= f.mlRestante + 1e-9) && cuesta > 0;
            return opcion(`${fmtMl(t.ml)} · ${alcanza ? fmtPesos(cuesta) : "no alcanza"}`, ml === t.ml, () => { ml = t.ml; pintar(); }, !alcanza);
          })
        : []),
    );
    const paga = p && ml ? diferenciaDeRegalo(precio(), regalo) : 0;
    vaciar(
      formas,
      ...(paga > 0 ? (["efectivo", "transferencia"] as const).map((x) => opcion(x === "efectivo" ? "Efectivo" : "Transferencia", forma === x, () => { forma = x; pintar(); })) : []),
    );
    cuenta.textContent = !p || !ml ? "" : paga > 0 ? `Cuesta ${fmtPesos(precio())} y su regalo cubre ${fmtPesos(regalo.valor)}: paga ${fmtPesos(paga)}.` : "Su regalo lo cubre completo.";
    guardar.textContent = paga > 0 ? `Cobrar ${fmtPesos(paga)} y entregar` : "Entregar gratis";
    guardar.disabled = !p || !ml;
  }

  const buscador = crearBuscador<PresentacionElegible>({
    placeholder: "Perfume con frasco abierto…",
    fuente: () => opcionesDePerfume(estado.perfumes).filter((o) => frascoAbierto(estado.decants, o.dato.presentacionId)),
    sinResultados: "No hay un frasco abierto con ese nombre.",
    alElegir: (o) => { p = o?.dato ?? null; ml = null; forma = null; pintar(); },
  });
  const caja = h(
    "div",
    { clase: "sellos-form" },
    h("p", { clase: "panel-ayuda" }, `Cubre hasta ${fmtPesos(regalo.valor)}. Si elige uno más caro, paga la diferencia.`),
    h("div", { clase: "campo", dataset: { campo: "perfume" } }, buscador.elemento, h("p", { clase: "campo-error", role: "alert" })),
    h("div", { clase: "campo", dataset: { campo: "ml" } }, tamanos, h("p", { clase: "campo-error", role: "alert" })),
    cuenta,
    h("div", { clase: "campo", dataset: { campo: "forma" } }, formas, h("p", { clase: "campo-error", role: "alert" })),
  );
  const cancelar = h("button", { type: "button", clase: "boton boton-fantasma" }, "Cancelar");
  const dialogo = abrirDialogo(`Regalo de ${primero(c.nombre)}`, caja, h("div", { clase: "dialogo-acciones" }, cancelar, guardar));
  cancelar.addEventListener("click", () => dialogo.close());
  guardar.addEventListener("click", () =>
    void (async () => {
      marcarErrores(caja, []);
      try {
        const id = await conBotonOcupado(guardar, "Guardando…", () => servicios.lealtad.usarRegalo(c.id, regalo, { presentacionId: p?.presentacionId ?? null, ml, precioLista: precio(), forma }));
        dialogo.close();
        avisar(`Regalo entregado a ${primero(c.nombre)} (pedido #${id}).`, "exito");
        await Promise.all([recargarDecants(), recargarClientes()]).catch(() => {});
        alTerminar();
      } catch (e) {
        if (e instanceof ErrorDeValidacion) marcarErrores(caja, e.problemas);
        else atender(e, op);
      }
    })(),
  );
  pintar();
}

// ------------------------------------------------------------ quién lo invitó
export function abrirPadrino(c: ClienteAdmin, t: TarjetaDeCliente, op: Opciones, alTerminar: () => void): void {
  let elegido: number | null = null;
  const guardar = h("button", { type: "button", clase: "boton boton-primario", disabled: true }, "Guardar");
  const buscador = crearBuscador<ClienteAdmin>({
    placeholder: "Nombre o teléfono de quien lo invitó…",
    fuente: () => opcionesDeCliente(estado.clientes).filter((o) => o.dato.id !== c.id),
    sinResultados: "Nadie con ese nombre.",
    alElegir: (o) => { elegido = o?.dato.id ?? null; guardar.disabled = !elegido; },
  });
  const error = h("p", { clase: "campo-error", role: "alert" });
  const guardarPadrino = (boton: HTMLButtonElement, id: number | null) =>
    void (async () => {
      error.textContent = "";
      try {
        await conBotonOcupado(boton, "Guardando…", () => servicios.lealtad.guardarPadrino(c.id, id));
        dialogo.close();
        avisar(id ? "Anotado. Quien lo invitó gana un sello con su primer decant pagado." : "Quitado.", "exito");
        alTerminar();
      } catch (e) {
        error.textContent = mensajeDe(e);
        if (esDeSesion(e)) op.alSesionVencida();
      }
    })();
  const quitar = h("button", { type: "button", clase: "boton boton-fantasma", hidden: !t.padrinoId }, "Quitar");
  const cancelar = h("button", { type: "button", clase: "boton boton-fantasma" }, "Cancelar");
  const dialogo = abrirDialogo(
    `¿Quién invitó a ${primero(c.nombre)}?`,
    h("p", { clase: "panel-ayuda" }, "Solo cuentan amigos nuevos: que no hayan comprado antes de hoy y con WhatsApp anotado."),
    h("div", { clase: "campo" }, buscador.elemento, error),
    h("div", { clase: "dialogo-acciones" }, quitar, cancelar, guardar),
  );
  cancelar.addEventListener("click", () => dialogo.close());
  quitar.addEventListener("click", () => guardarPadrino(quitar, null));
  guardar.addEventListener("click", () => guardarPadrino(guardar, elegido));
}

// ------------------------------------------------------------ contraseña olvidada
async function abrirContrasena(c: ClienteAdmin, op: Opciones): Promise<void> {
  try {
    const r = await servicios.lealtad.crearEnlaceContrasena(c.id);
    const enlace = enlaceParaCuenta(origenParaQr(location.hostname, location.origin), r.codigo);
    const wa = enlaceWhatsApp(c.telefono, mensajeDeContrasena(c.nombre, enlace));
    const cerrar = h("button", { type: "button", clase: "boton boton-fantasma" }, "Listo");
    const copiar = h("button", { type: "button", clase: "boton boton-fantasma" }, "Copiar enlace");
    const dialogo = abrirDialogo(
      `Contraseña nueva para ${primero(c.nombre)}`,
      h("p", null, `Mándale este enlace solo a su WhatsApp (${c.telefono ?? "sin número"}): quien lo abra puede poner la contraseña. Sirve una vez y vence mañana.`),
      h("div", { clase: "dialogo-acciones" }, cerrar, copiar, wa ? h("a", { clase: "boton boton-primario sellos-wa", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Mandar") : null),
    );
    cerrar.addEventListener("click", () => dialogo.close());
    copiar.addEventListener("click", () => void navigator.clipboard.writeText(enlace).then(() => avisar("Enlace copiado.", "exito"), () => avisar(`El enlace es ${enlace}`, "info")));
  } catch (e) {
    atender(e, op);
  }
}

// ------------------------------------------------------------ en la venta
/**
 * Después de vender: cuántos sellos lleva, su regalo si ya ganó y quién
 * lo invitó. null si no aplica (mostrador) o falta la migración 040.
 */
export async function avisoDeSellos(clienteId: number, op: Opciones): Promise<HTMLElement | null> {
  const c = estado.clientes.find((x) => x.id === clienteId);
  if (!c) return null;
  const caja = h("div", { clase: "sellos-aviso" });
  const pintar = async (): Promise<boolean> => {
    const t = await servicios.lealtad.cargar(clienteId);
    if (!t) return false;
    const regalo = regalosDisponibles(t.tarjeta)[0];
    const espera = regalosSinCuenta(t.tarjeta).length > 0;
    const wa = t.tarjeta.conCuenta ? enlaceWhatsApp(c.telefono, mensajeDeSellos(c.nombre, t.tarjeta)) : null;
    vaciar(
      caja,
      regalo ? tiraDeRegalo(c, regalo, op, () => void pintar()) : null,
      circulos(t.tarjeta, "chicos"),
      h("p", { clase: "sellos-texto" }, h("strong", null, `${primero(c.nombre)}: `), espera ? "ya ganó un decant gratis. Falta que abra su cuenta para usarlo." : resumenDeTarjeta(t.tarjeta)),
      h(
        "div",
        { clase: "sellos-aviso-acciones" },
        wa ? h("a", { clase: "boton boton-fantasma boton-chico sellos-wa", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Contarle") : null,
        t.padrino
          ? h("span", { clase: "panel-ayuda" }, `Lo invitó ${t.padrino}`)
          : h("button", { type: "button", clase: "enlace", al: { click: () => abrirPadrino(c, t, op, () => void pintar()) } }, "¿Quién lo invitó?"),
      ),
    );
    return true;
  };
  return (await pintar()) ? caja : null;
}

/** Al elegir a un cliente en la venta: si tiene un regalo listo, se ofrece ahí mismo. */
export async function avisoDeRegalo(clienteId: number, op: Opciones & { alEntregar: () => void }): Promise<HTMLElement | null> {
  const c = estado.clientes.find((x) => x.id === clienteId);
  if (!c?.conCuenta) return null;
  const t = await servicios.lealtad.cargar(clienteId).catch(() => null);
  const regalo = t && regalosDisponibles(t.tarjeta)[0];
  return regalo ? tiraDeRegalo(c, regalo, op, op.alEntregar) : null;
}
