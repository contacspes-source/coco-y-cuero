/** Devolver una venta entregada: por qué, si la botella vuelve al inventario y cuánto dinero hay que regresar. */
import type { PedidoAdmin } from "../../compartido/tipos";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../negocio/errores";
import { sePuedeDevolver } from "../negocio/ventas";
import { servicios } from "./estado";
import { avisar, campo, conBotonOcupado, fmtPesos, h, marcarErrores } from "./ui";

/** Botón que se abre como formulario ahí mismo, o el motivo si el pedido ya se devolvió. null si no aplica. */
export function panelDevolucion(p: PedidoAdmin, alTerminar: () => Promise<void>, alSesionVencida: () => void): HTMLElement | null {
  if (p.estado === "cancelado") return motivoDeDevolucion(p.id);
  if (!sePuedeDevolver(p)) return null;

  const motivo = h("input", { type: "text", maxlength: 300, placeholder: "Por ejemplo: no le gustó el aroma", autocomplete: "off" });
  const reingreso = h("input", { type: "checkbox" }) as HTMLInputElement;
  const guardar = h("button", { type: "submit", clase: "boton boton-peligro boton-chico" }, "Registrar devolución");
  const abrir = h("button", { type: "button", clase: "boton boton-fantasma boton-chico boton-texto-peligro", al: { click: () => mostrar(true) } }, "Devolver");
  const form: HTMLFormElement = h(
    "form",
    {
      clase: "cajon-precio",
      novalidate: true,
      hidden: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          try {
            const reembolso = await conBotonOcupado(guardar, "Guardando…", () => servicios.ventas.devolver(p, motivo.value, reingreso.checked));
            avisar(reembolso > 0 ? `Pedido #${p.id} devuelto. Regrésale ${fmtPesos(reembolso)}.` : `Pedido #${p.id} devuelto.`, "exito");
            await alTerminar();
          } catch (err) {
            if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
            else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    campo("¿Por qué lo devolvió?", motivo, { nombre: "motivo" }),
    p.decantMl === null
      ? h("label", { clase: "devolucion-reingreso" }, reingreso, h("span", null, "La botella vuelve a mi inventario"))
      : h("p", { clase: "panel-ayuda" }, "El decant no vuelve al frasco."),
    h(
      "p",
      { clase: "panel-ayuda" },
      p.anticipo > 0 ? `Te pagó ${fmtPesos(p.anticipo)}: es lo que hay que regresarle. ` : "",
      "La venta sale de tus reportes, y se quitan su sello y su boleto de la rifa abierta. No se puede deshacer.",
    ),
    h("div", { clase: "cajon-acciones" }, guardar, h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => mostrar(false) } }, "Cancelar")),
  );
  motivo.addEventListener("input", () => marcarErrores(form, []));
  function mostrar(si: boolean) {
    form.hidden = !si;
    abrir.hidden = si;
    if (si) motivo.focus();
    else abrir.focus();
  }
  return h("div", { clase: "devolucion" }, abrir, form);
}

function motivoDeDevolucion(pedidoId: number): HTMLElement {
  const caja = h("p", { clase: "cajon-ayuda", hidden: true });
  void servicios.ventas
    .buscarDevolucion(pedidoId)
    .then((d) => {
      if (!d) return;
      caja.textContent = `Fue una devolución: ${d.motivo}.${d.reembolso > 0 ? ` Reembolso de ${fmtPesos(d.reembolso)}.` : ""}${d.reingreso ? " La botella volvió al inventario." : ""}`;
      caja.hidden = false;
    })
    .catch(() => {
      /* es solo un dato de más: el pedido se ve igual sin él */
    });
  return caja;
}
