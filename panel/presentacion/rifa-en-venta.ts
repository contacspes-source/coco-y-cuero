/**
 * Rifas automáticas dentro de las ventas: el aviso de que hay una
 * abierta (y que por eso se piden los datos del cliente) y el boleto que
 * se da al registrar la venta.
 */
import type { Rifa, TipoRifaAutomatica } from "../../compartido/tipos";
import { mensajeDe } from "../negocio/errores";
import { NOMBRE_TIPO_AUTOMATICA, resumenRifa, boletosDe, rifaAutomaticaAbierta, textoBoletoDeVenta } from "../negocio/rifas";
import { servicios } from "./estado";
import { avisar, h } from "./ui";

/** La rifa automática abierta de ese tipo, con su aviso. Si algo falla (p. ej. sin la 026), no hay rifa. */
export async function cargarRifaAbierta(tipo: TipoRifaAutomatica): Promise<{ rifa: Rifa; libres: number } | null> {
  try {
    const d = await servicios.rifas.cargar();
    const rifa = rifaAutomaticaAbierta(d, tipo);
    return rifa ? { rifa, libres: resumenRifa(rifa, boletosDe(d, rifa.id)).libres } : null;
  } catch {
    return null;
  }
}

/** "🎟️ Rifa de decants abierta: pon nombre y WhatsApp del cliente para darle su boleto (quedan 43)." */
export function avisoRifa(a: { rifa: Rifa; libres: number }): HTMLElement {
  const tipo = NOMBRE_TIPO_AUTOMATICA[a.rifa.automatica ?? "decant"];
  return h(
    "p",
    { clase: `rifa-aviso${a.libres === 0 ? " alerta" : ""}` },
    a.libres === 0
      ? `🎟️ La ${a.rifa.nombre} ya está llena: sortéala en Rifas y abre la siguiente.`
      : `🎟️ ${a.rifa.nombre} abierta (${a.rifa.premio}): pon el nombre y WhatsApp del cliente y entra solo con su boleto. Quedan ${a.libres} de ${a.rifa.boletos}. Cuenta ${tipo.cada}.`,
  );
}

/** Después de registrar la venta: le da su boleto y lo avisa (también justo después de `despuesDe`, si se da). */
export async function darBoletoDeVenta(pedidoId: number, despuesDe?: Element | null): Promise<void> {
  try {
    const t = textoBoletoDeVenta(await servicios.rifas.boletoPorVenta(pedidoId));
    if (!t) return;
    avisar(t.texto, t.alerta ? "error" : "exito");
    despuesDe?.after(h("p", { clase: `rifa-aviso${t.alerta ? " alerta" : ""}` }, t.texto));
  } catch (e) {
    avisar(`La venta quedó, pero no se dio el boleto de la rifa: ${mensajeDe(e)}. Apártalo a mano en Rifas.`, "error");
  }
}

/**
 * "No entra a la rifa": para quien no tiene WhatsApp o no quiere
 * participar. Marcada, la venta se registra como si no hubiera rifa
 * (se puede vender "sin datos" y no se pide teléfono) y no se da boleto.
 */
export function casillaSinRifa(alCambiar: (sinRifa: boolean) => void): { elemento: HTMLElement; marcada: () => boolean; quitar: () => void } {
  const casilla = h("input", { type: "checkbox", al: { change: () => alCambiar(casilla.checked) } }) as HTMLInputElement;
  return {
    elemento: h(
      "label",
      { clase: "rifa-sin" },
      casilla,
      h("span", null, h("strong", null, "No entra a la rifa"), h("span", { clase: "ac-detalle" }, " · no tiene WhatsApp o no quiere participar")),
    ),
    marcada: () => casilla.checked,
    quitar: () => { casilla.checked = false; },
  };
}
