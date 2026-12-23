/**
 * "¿Quién lo debe?": pasa uno o varios pedidos a otro cliente (se
 * registraron a nombre de quien no era). Se usa en "Me deben" y en la
 * ventana lateral de un pedido.
 */
import type { ClienteAdmin, PedidoAdmin } from "../../compartido/tipos";
import { opcionesDeCliente, puedeCrearCliente } from "../negocio/busqueda";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../negocio/errores";
import type { ClienteDeVenta } from "../negocio/ventas";
import { crearBuscador } from "./buscador";
import { asegurarClientes, estado, recargarClientes, servicios } from "./estado";
import { avisar, campo, conBotonOcupado, fmtPesos, h, marcarErrores, vaciar } from "./ui";

const nombreDe = (p: PedidoAdmin) => `${p.marca ?? ""} ${p.perfume ?? "Perfume"}${p.decantMl ? ` · decant ${p.decantMl} ml` : p.ml ? ` ${p.ml} ml` : ""}`.trim();

export function formularioCambiarCliente(opciones: {
  /** todos del mismo cliente */
  pedidos: PedidoAdmin[];
  alTerminar: () => Promise<void>;
  alCancelar: () => void;
  alSesionVencida: () => void;
}): HTMLElement {
  const { pedidos, alTerminar, alCancelar, alSesionVencida } = opciones;
  const actual = pedidos[0]!.clienteId;
  let destino: ClienteDeVenta = { tipo: "existente", id: null };

  const casillas = pedidos.map((p) => ({ p, casilla: h("input", { type: "checkbox", checked: true }) as HTMLInputElement }));
  const elegidos = () => (pedidos.length === 1 ? pedidos : casillas.filter((x) => x.casilla.checked).map((x) => x.p));

  const telefono = h("input", { type: "tel", inputmode: "tel", maxlength: 16, placeholder: "Opcional, 10 dígitos", autocomplete: "off" });
  const cajaNuevo = h("div", { clase: "cambiar-cliente-nuevo" });
  const pintarNuevo = () => {
    busca.elemento.hidden = destino.tipo === "nuevo";
    vaciar(
      cajaNuevo,
      ...(destino.tipo === "nuevo"
        ? [
            h("p", { clase: "panel-ayuda" }, "Cliente nuevo: ", h("strong", null, destino.nombre), " ", h("button", { type: "button", clase: "enlace", al: { click: () => { destino = { tipo: "existente", id: null }; pintarNuevo(); busca.enfocar(); } } }, "Buscar uno que ya existe")),
            campo("WhatsApp", telefono, { nombre: "cliente-telefono" }),
          ]
        : []),
    );
  };
  const busca = crearBuscador<ClienteAdmin>({
    placeholder: "Nombre o teléfono…",
    fuente: () => opcionesDeCliente(estado.clientes).filter((o) => o.dato.id !== actual),
    sinResultados: "Nadie más con ese nombre.",
    extra: (texto) =>
      puedeCrearCliente(texto, estado.clientes)
        ? { titulo: `Nuevo cliente: «${texto.trim()}»`, detalle: "Se da de alta al guardar", al: () => { destino = { tipo: "nuevo", nombre: texto.trim(), telefono: "" }; marcarErrores(form, []); pintarNuevo(); telefono.focus(); } }
        : null,
    alElegir: (o) => { destino = { tipo: "existente", id: o?.dato.id ?? null }; marcarErrores(form, []); },
  });
  // desde Inicio la lista de clientes puede no estar cargada todavía
  void asegurarClientes().catch((e) => { avisar(mensajeDe(e), "error"); if (esDeSesion(e)) alSesionVencida(); });

  const guardar = h("button", { type: "submit", clase: "boton boton-primario boton-chico" }, "Pasar a esta persona");
  const form: HTMLFormElement = h(
    "form",
    {
      clase: "cambiar-cliente",
      novalidate: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          const cliente: ClienteDeVenta = destino.tipo === "nuevo" ? { ...destino, telefono: telefono.value } : destino;
          const lista = elegidos();
          try {
            const r = await conBotonOcupado(guardar, "Guardando…", async () => {
              const r = await servicios.ventas.cambiarCliente(lista, cliente, estado.clientes, (id) => {
                // ya existe: si lo demás falla y reintentas, no se duplica
                destino = { tipo: "existente", id };
              });
              await recargarClientes().catch(() => {});
              return r;
            });
            avisar(`${lista.length === 1 ? "El pedido quedó" : `${lista.length} pedidos quedaron`} a nombre de ${r.nombre}.`, "exito");
            if (!r.boletosAlDia) avisar("Su boleto de la rifa sigue con el nombre anterior. Cámbialo en Rifas.", "error");
            await alTerminar();
          } catch (err) {
            if (destino.tipo === "existente" && destino.id && cliente.tipo === "nuevo") {
              const id = destino.id;
              await recargarClientes().catch(() => {});
              pintarNuevo();
              const o = opcionesDeCliente(estado.clientes).find((x) => x.dato.id === id);
              if (o) busca.elegir(o);
            }
            if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
            else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    h("div", { clase: "campo", dataset: { campo: "cliente" } }, h("label", null, "¿De quién es en realidad?"), busca.elemento, cajaNuevo, h("p", { clase: "campo-error", role: "alert" })),
    pedidos.length > 1
      ? h(
          "div",
          { clase: "campo", dataset: { campo: "pedidos" } },
          h("label", null, "¿Qué le pasas?"),
          casillas.map(({ p, casilla }) => h("label", { clase: "cambiar-cliente-pedido" }, casilla, h("span", null, nombreDe(p)), h("span", null, fmtPesos(p.saldo)))),
          h("p", { clase: "campo-error", role: "alert" }),
        )
      : null,
    h("p", { clase: "panel-ayuda" }, "Se van con sus abonos y su historial."),
    h("div", { clase: "cambiar-cliente-pie" }, h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: alCancelar } }, "Cancelar"), guardar),
  );
  return form;
}
