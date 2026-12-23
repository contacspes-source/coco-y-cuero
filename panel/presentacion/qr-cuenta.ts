/**
 * QR para que un cliente del panel cree su cuenta en la página (o una
 * con la que ya tiene) y quede unida a SU expediente: mismo número de
 * cliente y sus compras a la vista en "Mi cuenta".
 *
 * El QR solo lleva un código de un solo uso que vence en 7 días; quién
 * es el cliente lo decide la base (migración 031). Generar otro anula el
 * anterior.
 */
import "../qr-cuenta.css";
import { enlaceParaCuenta } from "../../compartido/enlace-cuenta";
import type { ClienteAdmin } from "../../compartido/tipos";
import { mensajeDeEnlaceConSellos } from "../negocio/lealtad";
import { esDeSesion, mensajeDe } from "../negocio/errores";
import { enlaceWhatsApp, mensajeEnlaceCuenta, origenParaQr, puedeEnlazarCuenta } from "../negocio/ventas";
import { estado, recargarClientes, servicios } from "./estado";
import { svgQr } from "./qr";
import { avisar, conBotonOcupado, h, iconoWhatsApp, vaciar } from "./ui";

const fechaVence = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long" });

/** Botón "QR para su cuenta" (o nada si el cliente ya tiene cuenta, es admin, mostrador o está de baja). */
export function botonQrCuenta(
  c: ClienteAdmin | null | undefined,
  opciones: { clase?: string; texto?: string; alSesionVencida?: () => void; alCerrar?: () => void } = {},
): HTMLButtonElement | null {
  if (!c || !puedeEnlazarCuenta(c)) return null;
  const cliente = c;
  return h(
    "button",
    {
      type: "button",
      clase: opciones.clase ?? "boton boton-fantasma",
      title: "Que escanee el QR con su celular para crear su cuenta en la página",
      al: { click: () => void abrirQrCuenta(cliente, opciones) },
    },
    opciones.texto ?? "QR para su cuenta",
  );
}

export async function abrirQrCuenta(c: ClienteAdmin, opciones: { alSesionVencida?: () => void; alCerrar?: () => void } = {}): Promise<void> {
  const primero = c.nombre.trim().split(/\s+/)[0] ?? c.nombre;
  const cuerpo = h("div", { clase: "qrc-cuerpo" }, h("p", { clase: "qrc-cargando" }, "Generando código…"));
  const cerrar = h("button", { type: "button", clase: "boton boton-primario", value: "listo" }, "Listo");
  const dialogo = h(
    "dialog",
    { clase: "dialogo qrc-dialogo", "aria-label": `QR para la cuenta de ${c.nombre}` },
    h(
      "div",
      { clase: "qrc-cabeza" },
      h("p", { clase: "rotulo" }, `Cliente #${c.numeroCliente}`),
      h("h2", null, `Que ${primero} cree su cuenta`),
    ),
    cuerpo,
    h("div", { clase: "dialogo-acciones" }, cerrar),
  );
  cerrar.addEventListener("click", () => dialogo.close());
  dialogo.addEventListener("close", () => {
    dialogo.remove();
    // si ya se registró, en la lista aparece "Con cuenta"
    void recargarClientes()
      .catch(() => {})
      .then(() => opciones.alCerrar?.());
  });
  document.body.append(dialogo);
  dialogo.showModal();

  async function generar(): Promise<void> {
    vaciar(cuerpo, h("p", { clase: "qrc-cargando" }, "Generando código…"));
    let enlace: string;
    let vence: Date;
    // sus sellos son la mejor razón para abrir la cuenta; sin ellos (o sin la 040) va el mensaje de siempre
    const tarjeta = await servicios.lealtad.cargar(c.id).catch(() => null);
    try {
      const r = await servicios.ventas.crearEnlaceCuenta(c.id);
      enlace = enlaceParaCuenta(origenParaQr(location.hostname, location.origin), r.codigo);
      vence = new Date(r.venceEn);
    } catch (e) {
      vaciar(
        cuerpo,
        h("p", { clase: "qrc-error", role: "alert" }, mensajeDe(e)),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void generar() } }, "Intentar de nuevo"),
      );
      if (esDeSesion(e)) {
        dialogo.close();
        opciones.alSesionVencida?.();
      }
      return;
    }

    const wa = enlaceWhatsApp(c.telefono, tarjeta ? mensajeDeEnlaceConSellos(c.nombre, tarjeta.alAbrir, enlace) : mensajeEnlaceCuenta(c.nombre, enlace));
    const copiar = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "Copiar enlace");
    copiar.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(enlace);
        avisar("Enlace copiado.", "exito");
      } catch {
        avisar(`No se pudo copiar. El enlace es ${enlace}`, "info");
      }
    });
    const otro = h("button", { type: "button", clase: "enlace qrc-otro" }, "Generar otro");
    otro.addEventListener("click", () => void generar());
    const revisar = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "¿Ya se registró?");
    revisar.addEventListener("click", () =>
      void conBotonOcupado(revisar, "Revisando…", async () => {
        await recargarClientes();
        const ahora = estado.clientes.find((x) => x.id === c.id);
        if (ahora?.conCuenta) {
          vaciar(
            cuerpo,
            h(
              "div",
              { clase: "qrc-listo" },
              h("p", { clase: "qrc-listo-icono", "aria-hidden": "true" }, "✓"),
              h("p", null, h("strong", null, `${primero} ya tiene su cuenta`), ahora.correo ? ` (${ahora.correo}).` : "."),
              h("p", { clase: "qrc-nota" }, "Ya ve sus compras en «Mi cuenta» de la página."),
            ),
          );
        } else {
          avisar(`Todavía no. Si se registró con correo, falta que lo confirme.`, "info");
        }
      }),
    );

    vaciar(
      cuerpo,
      h("p", { clase: "qrc-instruccion" }, "Pídele que lo escanee con la cámara de su celular. Pone una contraseña y desde entonces entra con su WhatsApp: ve sus sellos y sus compras."),
      h("figure", { clase: "qrc-figura" }, svgQr(enlace, "qr-codigo qrc-codigo")),
      h("p", { clase: "qrc-nota" }, `Sirve una sola vez · vence el ${fechaVence.format(vence)}.`),
      h(
        "div",
        { clase: "qrc-botones" },
        wa
          ? h("a", { clase: "boton boton-fantasma boton-chico qrc-wa", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Mandárselo por WhatsApp")
          : null,
        copiar,
        revisar,
      ),
      otro,
    );
  }

  await generar();
}

/**
 * Franja "todavía no tiene cuenta" con el botón del QR. Se pone arriba
 * del pedido recién vendido y en la ficha del cliente.
 */
export function avisoQrCuenta(
  c: ClienteAdmin | null | undefined,
  opciones: { texto?: string; alSesionVencida?: () => void; alCerrar?: () => void } = {},
): HTMLElement | null {
  const boton = botonQrCuenta(c, { alSesionVencida: opciones.alSesionVencida, alCerrar: opciones.alCerrar, clase: "boton boton-primario boton-chico", texto: "Mostrar QR" });
  if (!c || !boton) return null;
  const primero = c.nombre.trim().split(/\s+/)[0] ?? c.nombre;
  return h(
    "div",
    { clase: "qrc-aviso" },
    h(
      "p",
      null,
      h("strong", null, `${primero} todavía no tiene cuenta en la página.`),
      " ",
      opciones.texto ?? "Enséñale el QR: la crea en un minuto y ve sus compras.",
    ),
    boton,
  );
}

/** La franja del QR para el cliente de una venta recién hecha (busca el pedido ya recargado). */
export function avisoQrDeVenta(pedidoId: number | undefined, opciones: { alSesionVencida?: () => void } = {}): HTMLElement | null {
  const p = estado.pedidos.find((x) => x.id === pedidoId);
  return p ? avisoQrCuenta(estado.clientes.find((x) => x.id === p.clienteId), opciones) : null;
}
