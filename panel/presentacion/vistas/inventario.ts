/**
 * Inventario: lo que tienes (piezas y frascos abiertos para decants), lo
 * que vendiste en los últimos 30/60/90 días y lo que conviene volver a
 * comprar. Pensado para revisarlo antes de ir a surtir.
 *
 * Pestañas para no ver todo a la vez: Para surtir · Lo que tengo ·
 * Abiertos · Lo que se vende. La lista para surtir se copia o se manda
 * por WhatsApp.
 */
import {
  DIAS_PERIODO,
  armarInventario,
  filtrarInventario,
  listaParaSurtir,
  resumirInventario,
  type FilaInventario,
  type VistaInventario,
} from "../../negocio/inventario";
import { fmtMl } from "../../negocio/decants";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { estado, recargarDecants } from "../estado";
import { avisar, cargando, fmtPesos, h, vaciar } from "../ui";
import { miniatura } from "./catalogo";

const fecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" });

// se recuerdan mientras el panel esté abierto
let vista: VistaInventario = "surtir";
let dias: (typeof DIAS_PERIODO)[number] = 30;
let busqueda = "";

export function vistaInventario(alSesionVencida: () => void): HTMLElement {
  const resumen = h("div", { clase: "tarjetas-resumen" });
  const pestanas = h("div", { clase: "pestanas", role: "tablist" });
  const periodo = h("div", { clase: "chips-pago", role: "group", "aria-label": "Periodo de ventas" });
  const acciones = h("div", { clase: "inventario-acciones" });
  const lista = h("div", { clase: "lista", role: "list" });
  const contador = h("p", { clase: "contador" });
  let filas: FilaInventario[] = [];

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar perfume…",
    "aria-label": "Buscar",
    value: busqueda,
    al: { input: () => { busqueda = buscador.value; pintarLista(); } },
  });

  function calcular() {
    const desde = new Date(Date.now() - dias * 86_400_000);
    filas = armarInventario(estado.perfumes, estado.decants.frascos, estado.pedidos, desde);
  }

  function renglon(f: FilaInventario): HTMLElement {
    const tengo =
      f.piezas === null && f.frasco
        ? null
        : f.piezas === null
        ? h("span", { clase: "chip-estado inv-sobre-pedido" }, "Sobre pedido")
        : h("span", { clase: `chip-estado ${f.piezas > 0 ? "e-entregado" : "e-fiado"}` }, f.piezas > 0 ? `${f.piezas} ${f.piezas === 1 ? "pieza" : "piezas"}` : "Agotado");
    const abierto = f.frasco
      ? h(
          "span",
          { clase: "chip-estado e-comprado" },
          f.frasco.sinMedir ? `Abierto · ${fmtMl(f.frasco.mlVendido)} vendidos` : `Abierto · quedan ${fmtMl(f.frasco.mlRestante)} de ${fmtMl(f.frasco.capacidad)}`,
        )
      : null;
    const vendido = [
      f.botellas ? `${f.botellas} ${f.botellas === 1 ? "botella" : "botellas"}` : null,
      f.decants ? `${f.decants} ${f.decants === 1 ? "decant" : "decants"} (${fmtMl(f.mlDecants)})` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return h(
      "article",
      { clase: `renglon renglon-inventario${f.surtir ? " inv-surtir" : ""}`, role: "listitem" },
      h("a", { clase: "renglon-foto", href: `#/perfume/${f.perfumeId}`, tabindex: -1, "aria-hidden": "true" }, miniatura(f.imagenUrl, "")),
      h(
        "div",
        { clase: "renglon-nombre" },
        h("p", { clase: "renglon-marca" }, `${f.marca}${f.publicado ? "" : " · de tu colección / oculto"}`),
        h("a", { clase: "renglon-titulo", href: `#/perfume/${f.perfumeId}` }, `${f.nombre} · ${f.ml} ml`),
        f.motivo ? h("p", { clase: "renglon-detalle inv-motivo" }, `Surtir: ${f.motivo}`) : null,
      ),
      h("div", { clase: "renglon-etiquetas" }, tengo, abierto),
      h(
        "dl",
        { clase: "renglon-cifras" },
        h("div", null, h("dt", null, `Vendido ${dias} días`), h("dd", null, vendido || "—")),
        h("div", null, h("dt", null, "Última venta"), h("dd", null, f.ultimaVenta ? fecha.format(new Date(f.ultimaVenta)) : "—")),
      ),
    );
  }

  function pintarLista() {
    const visibles = filtrarInventario(filas, vista, busqueda);
    contador.textContent = `${visibles.length} ${visibles.length === 1 ? "perfume" : "perfumes"}`;
    const vacio: Record<VistaInventario, string> = {
      surtir: "Nada urgente por surtir. Aquí salen los que se acabaron, los que se están acabando y los frascos de decants casi vacíos.",
      tengo: "No hay perfumes con piezas. Registra tu mercancía en Compras para que aparezca aquí.",
      abiertos: "No tienes frascos abiertos para decants.",
      vendido: `No hay ventas en los últimos ${dias} días.`,
    };
    vaciar(lista, ...(visibles.length ? visibles.map(renglon) : [h("div", { clase: "vacio" }, h("p", null, busqueda ? "Ningún perfume coincide." : vacio[vista]))]));
  }

  function pintarAcciones() {
    const texto = listaParaSurtir(filas);
    vaciar(
      acciones,
      ...(vista === "surtir" && texto
        ? [
            h(
              "button",
              {
                type: "button",
                clase: "boton boton-fantasma boton-chico",
                al: {
                  click: () =>
                    void navigator.clipboard
                      .writeText(texto)
                      .then(() => avisar("Lista copiada.", "exito"))
                      .catch(() => avisar("No se pudo copiar. Usa el botón de WhatsApp.", "error")),
                },
              },
              "Copiar lista para surtir",
            ),
            h("a", { clase: "boton boton-fantasma boton-chico", href: `https://wa.me/?text=${encodeURIComponent(texto)}`, target: "_blank", rel: "noopener" }, "Mandármela por WhatsApp"),
          ]
        : []),
    );
  }

  function pintar() {
    calcular();
    const r = resumirInventario(filas);
    const tarjeta = (titulo: string, valor: string, nota: string, v: VistaInventario, alerta = false) =>
      h(
        "button",
        { type: "button", clase: `tarjeta-resumen${alerta ? " alerta" : ""}`, al: { click: () => { vista = v; pintar(); } } },
        h("p", { clase: "tarjeta-titulo" }, titulo),
        h("p", { clase: "tarjeta-valor" }, valor),
        h("p", { clase: "tarjeta-nota" }, nota),
      );
    vaciar(
      resumen,
      tarjeta("Por surtir", String(r.porSurtir), "se acabaron o se están acabando", "surtir", r.porSurtir > 0),
      tarjeta("Piezas", String(r.piezas), `${r.perfumesConPiezas} ${r.perfumesConPiezas === 1 ? "perfume" : "perfumes"}`, "tengo"),
      tarjeta("Vale (a costo)", fmtPesos(r.valorCosto), "lo que tienes en piezas", "tengo"),
      tarjeta("Frascos abiertos", String(r.frascosAbiertos), "para decants", "abiertos"),
    );
    const opciones: [VistaInventario, string][] = [
      ["surtir", `Para surtir (${r.porSurtir})`],
      ["tengo", "Lo que tengo"],
      ["abiertos", `Abiertos (${r.frascosAbiertos})`],
      ["vendido", "Lo que se vende"],
    ];
    vaciar(
      pestanas,
      ...opciones.map(([v, t]) =>
        h(
          "button",
          { type: "button", role: "tab", clase: `pestana${vista === v ? " activa" : ""}`, "aria-selected": String(vista === v), al: { click: () => { vista = v; pintar(); } } },
          t,
        ),
      ),
    );
    vaciar(
      periodo,
      h("span", { clase: "inv-periodo-texto" }, "Ventas de los últimos"),
      ...DIAS_PERIODO.map((d) =>
        h(
          "button",
          { type: "button", clase: `chip-pago${dias === d ? " activa" : ""}`, "aria-pressed": String(dias === d), al: { click: () => { dias = d; pintar(); } } },
          `${d} días`,
        ),
      ),
    );
    pintarAcciones();
    pintarLista();
  }

  const cuerpo = h("div", null, cargando());
  const raiz = h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Negocio"), h("h1", null, "Inventario")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "boton boton-primario", href: "#/compras/mercancia" }, "+ Registrar compra")),
    ),
    cuerpo,
  );

  recargarDecants()
    .then(() => {
      vaciar(cuerpo, resumen, pestanas, periodo, h("div", { clase: "barra barra-sola" }, buscador), acciones, contador, lista);
      pintar();
    })
    .catch((e) => {
      vaciar(cuerpo, h("p", { clase: "campo-error" }, mensajeDe(e)));
      if (esDeSesion(e)) alSesionVencida();
    });
  return raiz;
}
