/**
 * Rifas automáticas dentro de las ventas: el aviso de que hay una
 * abierta (y que por eso se piden los datos del cliente) y el boleto que
 * se da al registrar la venta.
 */
import type { Rifa, TipoRifaAutomatica } from "../../compartido/tipos";
import { mensajeDe } from "../negocio/errores";
import type { BoletoDeVenta } from "../../compartido/tipos";
import { NOMBRE_TIPO_AUTOMATICA, resumenRifa, boletosDe, rifaAutomaticaAbierta, textoBoletosDeVentas } from "../negocio/rifas";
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

/**
 * Después de registrar la venta: un boleto por cada venta (cada decant o
 * perfume), y lo avisa (también justo después de `despuesDe`, si se da).
 */
export async function darBoletoDeVenta(pedidoIds: number | number[], despuesDe?: Element | null): Promise<void> {
  const ids = Array.isArray(pedidoIds) ? pedidoIds : [pedidoIds];
  const res: (BoletoDeVenta | null)[] = [];
  try {
    for (const id of ids) {
      const b = await servicios.rifas.boletoPorVenta(id);
      res.push(b);
      if (b?.motivo === "llena") break;
    }
    // las que ya no alcanzaron cuentan como "llena"
    const llena = res.at(-1);
    if (llena?.motivo === "llena") for (let i = res.length; i < ids.length; i++) res.push(llena);
    const t = textoBoletosDeVentas(res);
    if (!t) return;
    avisar(t.texto, t.alerta ? "error" : "exito");
    despuesDe?.after(h("p", { clase: `rifa-aviso${t.alerta ? " alerta" : ""}` }, t.texto));
  } catch (e) {
    avisar(`La venta quedó, pero no se ${ids.length > 1 ? "dieron todos los boletos" : "dio el boleto"} de la rifa: ${mensajeDe(e)}. Apártalo a mano en Rifas.`, "error");
  }
}

/** Después de entregar un pedido (perfume o decant): su boleto, si no lo tenía, y lo avisa. */
export async function darBoletoAlEntregar(pedidoId: number): Promise<void> {
  try {
    const t = textoBoletosDeVentas([await servicios.rifas.boletoAlEntregar(pedidoId)]);
    if (t) avisar(t.texto, t.alerta ? "error" : "exito");
  } catch (e) {
    avisar(`El pedido quedó entregado, pero no se dio el boleto de la rifa: ${mensajeDe(e)}. Dáselo en Rifas → «Ver clientes que ya me compraron».`, "error");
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
