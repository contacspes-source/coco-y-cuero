/**
 * Catálogo "para enseñar": la pantalla que puedes voltear hacia el cliente.
 * Foto sin fondo blanco, marca, nombre y precio de venta por tamaño.
 * Nunca muestra costo, ganancia, margen ni existencia, y no lleva a editar
 * (el formulario sí enseña costos). Ver costos es un cambio a propósito.
 */
import {
  catalogoParaEnsenar,
  FILTROS_ENSENAR,
  precioDesde,
  type FiltrosEnsenar,
  type ModoCatalogo,
  type PerfumeParaCliente,
} from "../../negocio/modo-catalogo";
import { estado, nombreDe } from "../estado";
import { fmtPesos, h, urlDeFoto, vaciar } from "../ui";
import { botonesCompartir } from "./catalogo";
import "../../catalogo-ensenar.css";

/** Filtros de esta vista; viven mientras esté abierta la pestaña. */
let filtros: FiltrosEnsenar = { ...FILTROS_ENSENAR };

/** Selector "Para enseñar | Con costos" que va en la cabecera del catálogo. */
export function interruptorModo(modo: ModoCatalogo, alCambiar: (m: ModoCatalogo) => void): HTMLElement {
  const boton = (m: ModoCatalogo, texto: string, ayuda: string) =>
    h(
      "button",
      {
        type: "button",
        clase: `pestana${modo === m ? " activa" : ""}`,
        "aria-pressed": String(modo === m),
        title: ayuda,
        al: { click: () => modo !== m && alCambiar(m) },
      },
      texto,
    );
  return h(
    "div",
    { clase: "pestanas modo-catalogo", role: "group", "aria-label": "Qué enseñar en el catálogo" },
    boton("ensenar", "Para enseñar", "Solo precios de venta: lo puedes enseñar al cliente"),
    boton("costos", "Con costos", "Costo, ganancia y opciones para editar (solo para ti)"),
  );
}

function foto(url: string | null, alt: string, clase: string): HTMLElement {
  const src = urlDeFoto(url);
  return src
    ? h("img", { clase, src, alt, loading: "lazy", decoding: "async" })
    : h("div", { clase: `${clase} ens-sin-foto` }, "Coco & Cuero");
}

function listaDePrecios(p: PerfumeParaCliente, clase: string): HTMLElement {
  return h(
    "ul",
    { clase },
    ...p.precios.map((x) => h("li", null, h("span", { clase: "ens-ml" }, `${x.ml} ml`), h("span", { clase: "ens-precio" }, fmtPesos(x.precio)))),
  );
}

/** Ficha grande al tocar un perfume: para que el cliente lo vea bien. */
function abrirFicha(p: PerfumeParaCliente): void {
  const catalogos = estado.catalogos!;
  const notas = p.notas
    .map((id) => catalogos.notas.find((n) => n.id === id)?.nombre)
    .filter((n): n is string => Boolean(n));
  const cerrar = h("button", { type: "button", clase: "ens-cerrar", "aria-label": "Cerrar" }, "×");
  const dialogo = h(
    "dialog",
    { clase: "ens-ficha", "aria-label": `${p.marca} ${p.nombre}` },
    cerrar,
    h("div", { clase: "ens-ficha-foto" }, foto(p.imagenUrl, `${p.marca} ${p.nombre}`, "ens-ficha-img")),
    h(
      "div",
      { clase: "ens-ficha-texto" },
      h("p", { clase: "ens-marca" }, p.marca),
      h("h2", { clase: "ens-ficha-nombre" }, p.nombre),
      h(
        "p",
        { clase: "ens-detalle" },
        [p.tipo, nombreDe(catalogos.generos, p.generoId), nombreDe(catalogos.categorias, p.categoriaId)].filter(Boolean).join(" · "),
      ),
      listaDePrecios(p, "ens-ficha-precios"),
      notas.length ? h("div", { clase: "ens-notas" }, h("p", { clase: "ens-subtitulo" }, "Notas"), h("p", null, notas.join(" · "))) : null,
      p.descripcion ? h("p", { clase: "ens-descripcion" }, p.descripcion) : null,
      h("div", { clase: "ens-ficha-acciones" }, ...botonesCompartir(p, precioDesde(p))),
    ),
  );
  cerrar.addEventListener("click", () => dialogo.close());
  // tocar fuera de la ficha también cierra
  dialogo.addEventListener("click", (e) => e.target === dialogo && dialogo.close());
  dialogo.addEventListener("close", () => dialogo.remove());
  document.body.append(dialogo);
  dialogo.showModal();
  cerrar.focus();
}

function tarjeta(p: PerfumeParaCliente): HTMLElement {
  const catalogos = estado.catalogos!;
  return h(
    "button",
    {
      type: "button",
      clase: "ens-tarjeta",
      role: "listitem",
      dataset: { perfume: String(p.id) },
      "aria-label": `${p.marca} ${p.nombre}, ver precios`,
      al: { click: () => abrirFicha(p) },
    },
    h("div", { clase: "ens-foto" }, foto(p.imagenUrl, "", "ens-img")),
    h(
      "div",
      { clase: "ens-texto" },
      h("p", { clase: "ens-marca" }, p.marca),
      h("p", { clase: "ens-nombre" }, p.nombre),
      h("p", { clase: "ens-detalle" }, [p.tipo, nombreDe(catalogos.generos, p.generoId)].filter(Boolean).join(" · ")),
      listaDePrecios(p, "ens-precios"),
    ),
  );
}

export function vistaEnsenar(interruptor: HTMLElement): HTMLElement {
  const catalogos = estado.catalogos!;
  const rejilla = h("div", { clase: "ens-rejilla", role: "list" });
  const contador = h("p", { clase: "contador" });
  const chipsCategoria = h("div", { clase: "pestanas ens-chips" });
  const chipsGenero = h("div", { clase: "pestanas ens-chips" });

  const chips = (
    contenedor: HTMLElement,
    opciones: { id: number; nombre: string }[],
    actual: number | null,
    elegir: (id: number | null) => void,
    todos: string,
  ) =>
    vaciar(
      contenedor,
      ...[{ id: null as number | null, nombre: todos }, ...opciones].map((o) =>
        h(
          "button",
          {
            type: "button",
            clase: `pestana${actual === o.id ? " activa" : ""}`,
            "aria-pressed": String(actual === o.id),
            al: { click: () => elegir(o.id) },
          },
          o.nombre,
        ),
      ),
    );

  function pintar() {
    chips(chipsCategoria, catalogos.categorias, filtros.categoriaId, (id) => ((filtros.categoriaId = id), pintar()), "Todas");
    chips(chipsGenero, catalogos.generos, filtros.generoId, (id) => ((filtros.generoId = id), pintar()), "Todos");
    pintarRejilla();
  }

  function pintarRejilla() {
    const visibles = catalogoParaEnsenar(estado.perfumes, filtros);
    contador.textContent = `${visibles.length} ${visibles.length === 1 ? "perfume" : "perfumes"}`;
    vaciar(
      rejilla,
      ...(visibles.length
        ? visibles.map(tarjeta)
        : [
            h(
              "div",
              { clase: "vacio" },
              h("p", null, "Ningún perfume coincide."),
              h(
                "button",
                {
                  type: "button",
                  clase: "boton boton-fantasma",
                  al: {
                    click: () => {
                      filtros = { ...FILTROS_ENSENAR };
                      buscador.value = "";
                      pintar();
                    },
                  },
                },
                "Quitar filtros",
              ),
            ),
          ]),
    );
  }

  const buscador = h("input", {
    type: "search",
    clase: "buscador ens-buscador",
    placeholder: "Buscar marca o perfume…",
    "aria-label": "Buscar",
    value: filtros.texto,
    al: {
      input: () => {
        filtros.texto = buscador.value;
        pintarRejilla(); // solo la rejilla, para no perder el foco
      },
    },
  });

  const vista = h(
    "section",
    { clase: "vista vista-ensenar" },
    h(
      "header",
      { clase: "vista-cabecera ens-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Catálogo"), h("h1", null, "Nuestros perfumes")),
      interruptor,
    ),
    h(
      "div",
      { clase: "ens-barra" },
      buscador,
      h("div", { clase: "ens-filtros" }, chipsCategoria, chipsGenero),
    ),
    contador,
    rejilla,
  );
  pintar();
  return vista;
}
