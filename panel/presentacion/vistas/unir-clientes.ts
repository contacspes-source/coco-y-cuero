/**
 * Unir dos clientes que son la misma persona (#/clientes/:id/unir).
 *
 * Tres pasos en una pantalla: con quién, cuál se queda y confirmar.
 * La unión la hace la base en una sola transacción (unir_clientes,
 * migración 037); aquí solo se elige y se explica qué va a pasar.
 */
import type { ClienteAdmin } from "../../../compartido/tipos";
import { sinAcentos } from "../../../compartido/texto";
import type { OpcionDeBusqueda } from "../../negocio/busqueda";
import { avisoAlUnir, posiblesDuplicados, problemaAlUnir, sePuedeUnir, sugerirElQueQueda } from "../../negocio/clientes";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { crearBuscador } from "../buscador";
import { estado, recargarClientes, servicios } from "../estado";
import { botonCancelar, enlaceVolver } from "../navegacion";
import { avisar, campo, conBotonOcupado, confirmar, fmtPesos, h, vaciar } from "../ui";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" });
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function vistaUnirClientes(idTexto: string, conTexto: string | undefined, navegar: (r: string) => void, alSesionVencida: () => void): HTMLElement {
  const a = estado.clientes.find((x) => x.id === Number(idTexto));
  if (!a) {
    return h("section", { clase: "vista" }, h("div", { clase: "vacio" }, h("p", null, "Ese cliente no existe."), enlaceVolver("#/clientes", "boton boton-fantasma")));
  }
  const regreso = `#/clientes/${a.id}`;
  if (!sePuedeUnir(a)) {
    return h(
      "section",
      { clase: "vista" },
      h("div", { clase: "vacio" }, h("p", null, a.rol === "admin" ? "Un administrador no se une con otro cliente." : "«Venta de mostrador» junta las ventas sin datos: no se une con nadie."), enlaceVolver(regreso, "boton boton-fantasma")),
    );
  }

  let b: ClienteAdmin | null = estado.clientes.find((x) => x.id === Number(conTexto) && x.id !== a.id && sePuedeUnir(x)) ?? null;
  let queda: ClienteAdmin = b ? sugerirElQueQueda(a, b) : a;

  const opciones = (): OpcionDeBusqueda<ClienteAdmin>[] =>
    estado.clientes
      .filter((c) => c.id !== a.id && sePuedeUnir(c))
      .sort((x, y) => x.nombre.localeCompare(y.nombre))
      .map((c) => ({
        clave: String(c.id),
        titulo: c.nombre,
        detalle: [`#${c.numeroCliente}`, c.telefono, c.ciudad, c.activo ? null : "de baja"].filter(Boolean).join(" · "),
        pajar: sinAcentos(`${c.nombre} ${c.telefono ?? ""} ${c.numeroCliente} #${c.numeroCliente} ${c.ciudad ?? ""} ${c.correo ?? ""}`),
        dato: c,
      }));

  const elegir = (c: ClienteAdmin | null) => {
    b = c;
    queda = b ? sugerirElQueQueda(a, b) : a;
    pintar();
  };

  const busca = crearBuscador<ClienteAdmin>({
    placeholder: "Nombre, teléfono o número del otro expediente…",
    fuente: opciones,
    sinResultados: "No hay otro cliente con ese nombre.",
    alElegir: (o) => elegir(o?.dato ?? null),
  });

  const parecidos = posiblesDuplicados(a, estado.clientes);
  const cajaParecidos = parecidos.length
    ? h(
        "div",
        { clase: "unir-parecidos" },
        h("span", { clase: "panel-ayuda" }, "Se parecen (mismo nombre o WhatsApp):"),
        parecidos.map((c) =>
          h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { busca.elegir(opciones().find((o) => o.dato.id === c.id) ?? null); elegir(c); } } }, `${c.nombre} · #${c.numeroCliente}`),
        ),
      )
    : null;

  const pasoDos = h("div");
  const pasoTres = h("div");

  function tarjeta(c: ClienteAdmin): HTMLElement {
    const esLaQueQueda = c.id === queda.id;
    const radio = h("input", { type: "radio", name: "queda", value: String(c.id), checked: esLaQueQueda });
    radio.addEventListener("change", () => {
      queda = c;
      pintar();
    });
    const dato = (titulo: string, valor: string) => h("div", { clase: "unir-dato" }, h("dt", null, titulo), h("dd", null, valor));
    return h(
      "label",
      { clase: `unir-tarjeta${esLaQueQueda ? " elegida" : ""}` },
      h("span", { clase: "unir-cabeza" }, radio, h("span", { clase: `etiqueta${esLaQueQueda ? "" : " etiqueta-suave"}` }, esLaQueQueda ? "Se queda" : "Se borra")),
      h("strong", { clase: "unir-nombre" }, c.nombre),
      h("span", { clase: "panel-ayuda" }, `Cliente #${c.numeroCliente}${c.activo ? "" : " · de baja"}`),
      h(
        "dl",
        { clase: "unir-datos" },
        dato("WhatsApp", c.telefono ?? "—"),
        dato("Ciudad", c.ciudad ?? "—"),
        dato("Cuenta en la página", c.conCuenta ? (c.correo ?? "sí") : "no tiene"),
        dato("Pedidos", `${c.pedidos}${c.pedidosActivos ? ` (${c.pedidosActivos} en curso)` : ""}`),
        dato("Total entregado", fmtPesos(c.totalEntregado)),
        dato("Alta", fecha.format(new Date(c.creadoEn))),
      ),
    );
  }

  async function unir(boton: HTMLButtonElement) {
    if (!b) return;
    const sobra = queda.id === a!.id ? b : a!;
    const aviso = avisoAlUnir(sobra, queda);
    const ok = await confirmar({
      titulo: `¿Unir a ${sobra.nombre} con ${queda.nombre}?`,
      texto: `Todo lo de #${sobra.numeroCliente} pasa a #${queda.numeroCliente} y el expediente #${sobra.numeroCliente} se borra. No se puede deshacer.${aviso ? ` ${aviso}` : ""}`,
      aceptar: "Sí, unir",
      peligro: true,
    });
    if (!ok) return;
    try {
      const r = await conBotonOcupado(boton, "Uniendo…", async () => {
        const r = await servicios.ventas.unirClientes(sobra, queda);
        await recargarClientes();
        return r;
      });
      const partes = [plural(r.pedidos, "pedido", "pedidos"), r.cotizaciones ? plural(r.cotizaciones, "cotización", "cotizaciones") : null].filter(Boolean).join(" y ");
      avisar(`Listo: ${queda.nombre} ya tiene todo junto (${partes} que pasaron).`, "exito");
      navegar(`#/clientes/${queda.id}`);
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  function pintar() {
    if (!b) {
      vaciar(pasoDos);
      vaciar(pasoTres);
      return;
    }
    const sobra = queda.id === a!.id ? b : a!;
    const problema = problemaAlUnir(sobra, queda);
    const aviso = problema ? null : avisoAlUnir(sobra, queda);
    vaciar(
      pasoDos,
      h(
        "section",
        { clase: "panel" },
        h("h2", null, "2. ¿Cuál se queda?"),
        h("p", { clase: "panel-ayuda" }, "Toca el expediente que quieres conservar. Se queda con su nombre y su número de cliente."),
        h("div", { clase: "unir-par", role: "radiogroup", "aria-label": "Expediente que se queda" }, tarjeta(a!), tarjeta(b)),
      ),
    );
    const faltantes = [
      !queda.telefono && sobra.telefono ? `WhatsApp (${sobra.telefono})` : null,
      !queda.ciudad && sobra.ciudad ? `ciudad (${sobra.ciudad})` : null,
      !queda.direccion && sobra.direccion ? "dirección" : null,
      !queda.canal && sobra.canal ? `cómo nos conoció (${sobra.canal})` : null,
    ].filter(Boolean);
    const boton = h("button", { type: "button", clase: "boton boton-peligro", disabled: Boolean(problema) }, "Unir clientes");
    boton.addEventListener("click", () => void unir(boton));
    vaciar(
      pasoTres,
      h(
        "section",
        { clase: "panel" },
        h("h2", null, "3. Esto es lo que va a pasar"),
        problema
          ? h("p", { clase: "aviso-reporte" }, problema, sobra.conCuenta && queda.conCuenta ? " Si de verdad es la misma persona, pídele que te diga con qué correo quiere quedarse y da de baja el otro." : "")
          : h(
              "ul",
              { clase: "unir-resumen" },
              h("li", null, h("strong", null, plural(sobra.pedidos, "pedido", "pedidos")), ` de #${sobra.numeroCliente} ${sobra.pedidos === 1 ? "pasa" : "pasan"} a ${queda.nombre}, con sus abonos, lo que debe y los boletos de rifa de cada venta.`),
              h("li", null, "Sus cotizaciones y su nota interna también pasan."),
              faltantes.length ? h("li", null, `A ${queda.nombre} se le completa: ${faltantes.join(", ")}. Lo que ya tenía no cambia.`) : null,
              sobra.conCuenta ? h("li", null, `La cuenta de la página (${sobra.correo ?? "su correo"}) pasa a ${queda.nombre}: la persona entra igual que siempre y ve todas sus compras.`) : null,
              h("li", null, h("strong", null, `El expediente #${sobra.numeroCliente} (${sobra.nombre}) se borra.`), " No se puede deshacer."),
            ),
        aviso ? h("p", { clase: "aviso-reporte" }, aviso) : null,
        h("div", { clase: "panel-pie" }, botonCancelar(regreso), boton),
      ),
    );
  }

  const vista = h(
    "section",
    { clase: "vista vista-unir" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, enlaceVolver(regreso), h("h1", null, "Unir clientes"), h("p", { clase: "vista-sub" }, "Para cuando la misma persona quedó dada de alta dos veces. Sus compras quedan en un solo expediente.")),
    ),
    h(
      "section",
      { clase: "panel" },
      h("h2", null, "1. ¿Con quién es la misma persona?"),
      h("p", { clase: "panel-ayuda" }, h("strong", null, a.nombre), ` · cliente #${a.numeroCliente}${a.telefono ? ` · ${a.telefono}` : ""}`),
      campo("El otro expediente", busca.elemento, { nombre: "cliente" }),
      cajaParecidos,
    ),
    pasoDos,
    pasoTres,
  );
  if (b) busca.elegir(opciones().find((o) => o.dato.id === b!.id) ?? null);
  pintar();
  return vista;
}
