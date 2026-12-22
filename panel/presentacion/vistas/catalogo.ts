/** Consulta del catálogo: resumen, filtros, lista y baja/alta rápida. */
import type { Perfume } from "../../../compartido/tipos";
import { CLASES, type ClasePerfume } from "../../negocio/tester";
import { filtrarPerfumes, FILTROS_INICIALES, resumir, semaforoDe, type FiltrosCatalogo } from "../../negocio/catalogo";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { margen, semaforo, type Semaforo } from "../../negocio/precios";
import { guardarModo, leerModo, type ModoCatalogo } from "../../negocio/modo-catalogo";
import { estado, nombreDe, recargar, servicios } from "../estado";
import { interruptorModo, vistaEnsenar } from "./catalogo-ensenar";
import { prepararFoto } from "../foto";
import { nombresDeEnlace, rutaDePerfume } from "../../../compartido/texto";
import { avisar, confirmar, fmtPesos, fmtPorcentaje, h, iconoWhatsApp, selector, urlDeFoto, vaciar } from "../ui";

// ------------------------------------------------------------ compartir
/**
 * Enlace de la tienda con el nombre del perfume (/p/lattafa-asad) y vista
 * previa al pegarlo. Se calcula sobre lo PUBLICADO, igual que la tienda,
 * para que los dos den la misma dirección.
 */
let nombresCache: { de: Perfume[]; nombres: Map<number, string> } | null = null;
export function enlaceDeTienda(p: Pick<Perfume, "id">): string {
  if (nombresCache?.de !== estado.perfumes) {
    nombresCache = { de: estado.perfumes, nombres: nombresDeEnlace(estado.perfumes.filter((x) => x.publicado)) };
  }
  return `${location.origin}${rutaDePerfume(nombresCache.nombres.get(p.id) ?? String(p.id))}`;
}

/** Copiar enlace y mandarlo por WhatsApp (eliges el chat en WhatsApp). */
export function botonesCompartir(p: Pick<Perfume, "id" | "nombre" | "marca">, desde: number | null): HTMLElement[] {
  const url = enlaceDeTienda(p);
  const texto = `${p.nombre} de ${p.marca}${desde ? ` desde ${fmtPesos(desde)}` : ""}. Míralo aquí: ${url}`;
  const copiar = h(
    "button",
    {
      type: "button",
      clase: "boton boton-fantasma boton-chico",
      title: url,
      al: {
        click: async () => {
          try {
            await navigator.clipboard.writeText(url);
            avisar(`Enlace de ${p.nombre} copiado.`, "exito");
          } catch {
            // sin permiso de portapapeles: se muestra para copiarlo a mano
            window.prompt("Copia el enlace:", url);
          }
        },
      },
    },
    "Copiar enlace",
  );
  const wa = h(
    "a",
    {
      clase: "boton-wa",
      href: `https://wa.me/?text=${encodeURIComponent(texto)}`,
      target: "_blank",
      rel: "noopener",
      title: "Mandar por WhatsApp",
      "aria-label": `Mandar ${p.nombre} por WhatsApp`,
    },
    iconoWhatsApp(),
  );
  return [copiar, wa];
}

export const TEXTO_SEMAFORO: Record<Semaforo, string> = {
  "sin-costo": "Sin costo",
  perdida: "Pérdida",
  bajo: "Bajo",
  justo: "Justo",
  sano: "Sano",
};

export function chipMargen(precio: number, costo: number | null): HTMLElement {
  const s = semaforo(precio, costo);
  const m = margen(precio, costo);
  return h(
    "span",
    { clase: `chip-margen m-${s}`, title: TEXTO_SEMAFORO[s] },
    m === null ? "Sin costo" : fmtPorcentaje(m),
  );
}

export function miniatura(url: string | null, alt: string, clase = "mini"): HTMLElement {
  const src = urlDeFoto(url);
  return src
    ? h("img", { clase, src, alt, loading: "lazy", decoding: "async" })
    : h("div", { clase: `${clase} mini-vacia`, title: "Sin foto" }, "Sin foto");
}

const precioMinimo = (p: Perfume) =>
  p.presentaciones.length ? Math.min(...p.presentaciones.map((x) => x.precioVenta)) : null;

/**
 * Catálogo con dos modos: "para enseñar" (por omisión, sin costos) y
 * "con costos" (el de siempre, para editar). Ver negocio/modo-catalogo.ts.
 */
export function vistaCatalogo(alSesionVencida: () => void): HTMLElement {
  const modo = leerModo(almacenDeSesion());
  const cambiar = (m: ModoCatalogo) => {
    guardarModo(almacenDeSesion(), m);
    vista.replaceWith(vistaCatalogo(alSesionVencida));
    window.scrollTo({ top: 0 });
  };
  const vista = modo === "ensenar" ? vistaEnsenar(interruptorModo(modo, cambiar)) : vistaConCostos(alSesionVencida, interruptorModo(modo, cambiar));
  return vista;
}

function almacenDeSesion(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function vistaConCostos(alSesionVencida: () => void, interruptor: HTMLElement): HTMLElement {
  const catalogos = estado.catalogos!;
  const lista = h("div", { clase: "lista", role: "list" });
  const contador = h("p", { clase: "contador" });
  const tarjetas = h("div", { clase: "tarjetas-resumen" });

  const filtrar = (cambio: Partial<FiltrosCatalogo>) => {
    estado.filtros = { ...estado.filtros, ...cambio };
    pintar();
  };

  // reencuadra en lote las fotos que se subieron antes del ajuste automático
  const pendientes = servicios.catalogo.fotosParaAjustar(estado.perfumes).length;
  const botonFotos = h(
    "button",
    { type: "button", clase: "boton boton-fantasma", hidden: pendientes === 0, title: "Centra cada perfume con el mismo margen" },
    "Ajustar fotos",
  );
  botonFotos.addEventListener("click", async () => {
    const total = servicios.catalogo.fotosParaAjustar(estado.perfumes).length;
    const ok = await confirmar({
      titulo: `¿Ajustar ${total} ${total === 1 ? "foto" : "fotos"}?`,
      texto: "Se quita el blanco sobrante y cada perfume queda centrado con el mismo margen, para que ninguno se vea recortado en el sitio. Tarda unos segundos por foto; no cierres la página.",
      aceptar: "Ajustar",
    });
    if (!ok) return;
    botonFotos.disabled = true;
    try {
      const r = await servicios.catalogo.ajustarFotos(
        estado.perfumes,
        async (url) => {
          const resp = await fetch(url);
          if (!resp.ok) throw new Error("No se pudo leer la foto");
          return prepararFoto(await resp.blob());
        },
        (hechas, t) => (botonFotos.textContent = hechas < t ? `Ajustando ${hechas + 1} de ${t}…` : "Ajustar fotos"),
      );
      await recargar();
      pintar();
      avisar(
        r.fallidas.length
          ? `${r.ajustadas} fotos ajustadas. No se pudieron: ${r.fallidas.join(", ")}.`
          : `${r.ajustadas} ${r.ajustadas === 1 ? "foto ajustada" : "fotos ajustadas"}. Ya se ven así en el sitio.`,
        r.fallidas.length ? "error" : "exito",
      );
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    } finally {
      botonFotos.disabled = false;
      botonFotos.textContent = "Ajustar fotos";
      botonFotos.hidden = servicios.catalogo.fotosParaAjustar(estado.perfumes).length === 0;
    }
  });

  async function cambiarPublicado(p: Perfume) {
    if (p.publicado) {
      const ok = await confirmar({
        titulo: `¿Dar de baja ${p.nombre}?`,
        texto: "Deja de verse en el sitio, pero no se borra: conserva sus precios, costos y pedidos, y lo puedes reactivar cuando quieras.",
        aceptar: "Dar de baja",
        peligro: true,
      });
      if (!ok) return;
    }
    try {
      if (p.publicado) await servicios.catalogo.darDeBaja(p.id);
      else await servicios.catalogo.reactivar(p.id);
      await recargar();
      avisar(p.publicado ? `${p.nombre} ya no se ve en el sitio.` : `${p.nombre} vuelve a estar a la venta.`, "exito");
      pintar();
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  async function eliminar(p: Perfume) {
    const ok = await confirmar({
      titulo: `¿Borrar ${p.nombre} para siempre?`,
      texto: "Se borran el perfume, sus presentaciones, precios, costos y notas. No se puede deshacer. Si tiene pedidos, la base lo va a rechazar: en ese caso déjalo de baja.",
      aceptar: "Borrar para siempre",
      peligro: true,
    });
    if (!ok) return;
    try {
      await servicios.catalogo.eliminar(p.id);
      await recargar();
      avisar(`${p.nombre} se borró.`, "exito");
      pintar();
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  function renglon(p: Perfume): HTMLElement {
    const principal = p.presentaciones[0];
    const s = semaforoDe(p);
    const etiquetaGenero = nombreDe(catalogos.generos, p.generoId);
    const etiquetaCategoria = nombreDe(catalogos.categorias, p.categoriaId);
    return h(
      "article",
      { clase: `renglon${p.publicado ? "" : " de-baja"}`, role: "listitem", dataset: { perfume: String(p.id) } },
      h("a", { clase: "renglon-foto", href: `#/perfume/${p.id}`, tabindex: -1, "aria-hidden": "true" }, miniatura(p.imagenUrl, "")),
      h(
        "div",
        { clase: "renglon-nombre" },
        h("p", { clase: "renglon-marca" }, p.marca),
        h("a", { clase: "renglon-titulo", href: `#/perfume/${p.id}` }, p.nombre),
        h(
          "p",
          { clase: "renglon-detalle" },
          `${p.tipo} · ${p.presentaciones.map((x) => `${x.ml} ml`).join(", ") || "sin presentación"}`,
        ),
      ),
      h(
        "div",
        { clase: "renglon-etiquetas" },
        h("span", { clase: "etiqueta" }, etiquetaCategoria),
        h("span", { clase: "etiqueta etiqueta-suave" }, etiquetaGenero),
      ),
      h(
        "dl",
        { clase: "renglon-cifras" },
        h("div", null, h("dt", null, "Costo"), h("dd", null, fmtPesos(principal?.costo ?? null))),
        h("div", null, h("dt", null, "Precio"), h("dd", { clase: "precio" }, fmtPesos(principal?.precioVenta ?? null))),
        h(
          "div",
          null,
          h("dt", null, "Margen"),
          h("dd", null, principal ? chipMargen(principal.precioVenta, principal.costo) : h("span", { clase: `chip-margen m-${s}` }, "—")),
        ),
      ),
      h(
        "div",
        { clase: "renglon-acciones" },
        h(
          "label",
          { clase: "interruptor", title: p.publicado ? "Publicado en el sitio" : "Dado de baja" },
          h("input", {
            type: "checkbox",
            role: "switch",
            checked: p.publicado,
            "aria-label": `${p.nombre}: ${p.publicado ? "publicado" : "de baja"}`,
            al: {
              change: (e) => {
                (e.target as HTMLInputElement).checked = p.publicado; // se actualiza al confirmar
                void cambiarPublicado(p);
              },
            },
          }),
          h("span", { clase: "interruptor-pista", "aria-hidden": "true" }),
          h("span", { clase: "interruptor-texto" }, p.publicado ? "En venta" : "De baja"),
        ),
        // solo lo publicado tiene página en la tienda
        ...(p.publicado ? botonesCompartir(p, precioMinimo(p)) : []),
        h("a", { clase: "boton boton-fantasma boton-chico", href: `#/perfume/${p.id}` }, "Editar"),
        // borrar solo se ofrece cuando ya está de baja: dos pasos, cero accidentes
        p.publicado
          ? null
          : h("button", { type: "button", clase: "boton boton-peligro boton-chico", title: "Borrar para siempre", al: { click: () => void eliminar(p) } }, "Borrar"),
      ),
    );
  }

  function pintar() {
    const r = resumir(estado.perfumes);
    const tarjeta = (titulo: string, valor: string, nota: string, filtro?: Partial<FiltrosCatalogo>, alerta = false) =>
      h(
        filtro ? "button" : "div",
        {
          clase: `tarjeta-resumen${alerta ? " alerta" : ""}`,
          type: filtro ? "button" : undefined,
          al: filtro ? { click: () => filtrar({ ...FILTROS_INICIALES, ...filtro, texto: buscador.value }) } : undefined,
        },
        h("p", { clase: "tarjeta-titulo" }, titulo),
        h("p", { clase: "tarjeta-valor" }, valor),
        h("p", { clase: "tarjeta-nota" }, nota),
      );
    vaciar(
      tarjetas,
      tarjeta("En venta", String(r.publicados), `${r.deBaja} de baja · ${r.total} en total`, { estado: "publicados" }),
      tarjeta("Margen promedio", fmtPorcentaje(r.margenPromedio), "de cada peso que cobras"),
      tarjeta("Margen bajo", String(r.conMargenBajo), "menos de 20 % de margen", { alerta: "margen-bajo" }, r.conMargenBajo > 0),
      tarjeta("Sin foto", String(r.sinFoto), `${r.sinCosto} presentaciones sin costo`, { alerta: "sin-foto" }, r.sinFoto > 0),
    );

    const visibles = filtrarPerfumes(estado.perfumes, estado.filtros);
    contador.textContent =
      visibles.length === estado.perfumes.length
        ? `${visibles.length} perfumes`
        : `${visibles.length} de ${estado.perfumes.length} perfumes`;

    if (visibles.length === 0) {
      vaciar(
        lista,
        h(
          "div",
          { clase: "vacio" },
          h("p", null, "Ningún perfume coincide con los filtros."),
          h(
            "button",
            {
              clase: "boton boton-fantasma",
              al: {
                click: () => {
                  buscador.value = "";
                  estado.filtros = { ...FILTROS_INICIALES };
                  vaciar(barra, ...controles());
                  pintar();
                },
              },
            },
            "Quitar filtros",
          ),
        ),
      );
    } else {
      vaciar(lista, ...visibles.map(renglon));
    }
    vaciar(barra, ...controles());
  }

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar marca o perfume…",
    "aria-label": "Buscar",
    value: estado.filtros.texto,
    al: { input: () => { estado.filtros.texto = buscador.value; pintarSoloLista(); } },
  });

  // al teclear solo se repinta la lista, para no perder el foco del buscador
  function pintarSoloLista() {
    const visibles = filtrarPerfumes(estado.perfumes, estado.filtros);
    contador.textContent = `${visibles.length} de ${estado.perfumes.length} perfumes`;
    vaciar(lista, ...(visibles.length ? visibles.map(renglon) : [h("div", { clase: "vacio" }, h("p", null, "Ningún perfume coincide."))]));
  }

  const barra = h("div", { clase: "filtros" });
  function controles(): Node[] {
    const f = estado.filtros;
    const num = (v: string) => (v === "" ? null : Number(v));
    const alerta = f.alerta !== "todas";
    return [
      selector(
        [{ valor: "", texto: "Todos los géneros" }, ...catalogos.generos.map((g) => ({ valor: String(g.id), texto: g.nombre }))],
        f.generoId === null ? "" : String(f.generoId),
        (v) => filtrar({ generoId: num(v) }),
        { "aria-label": "Género" },
      ),
      selector(
        [{ valor: "", texto: "Todas las categorías" }, ...catalogos.categorias.map((c) => ({ valor: String(c.id), texto: c.nombre }))],
        f.categoriaId === null ? "" : String(f.categoriaId),
        (v) => filtrar({ categoriaId: num(v) }),
        { "aria-label": "Categoría" },
      ),
      selector(
        [
          { valor: "todos", texto: "En venta y de baja" },
          { valor: "publicados", texto: "Solo en venta" },
          { valor: "baja", texto: "Solo de baja" },
        ],
        f.estado,
        (v) => filtrar({ estado: v as FiltrosCatalogo["estado"] }),
        { "aria-label": "Estado" },
      ),
      selector(
        (Object.entries(CLASES) as [ClasePerfume, string][]).map(([valor, texto]) => ({ valor, texto: valor === "todos" ? "Normales y tester" : `Solo ${texto.toLowerCase()}` })),
        f.clase,
        (v) => filtrar({ clase: v as ClasePerfume }),
        { "aria-label": "Normales o tester" },
      ),
      selector(
        [
          { valor: "todas", texto: "Sin alertas" },
          { valor: "margen-bajo", texto: "Margen bajo" },
          { valor: "sin-costo", texto: "Sin costo" },
          { valor: "sin-foto", texto: "Sin foto" },
        ],
        f.alerta,
        (v) => filtrar({ alerta: v as FiltrosCatalogo["alerta"] }),
        { "aria-label": "Alertas", clase: alerta ? "activo" : undefined },
      ),
    ];
  }

  const vista = h(
    "section",
    { clase: "vista" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Inventario"), h("h1", null, "Catálogo")),
      h(
        "div",
        { clase: "vista-acciones" },
        interruptor,
        botonFotos,
        h("a", { clase: "boton boton-fantasma", href: "#/inventario/precios" }, "Precios y costos"),
        h("a", { clase: "boton boton-primario", href: "#/perfume/nuevo" }, "+ Nuevo perfume"),
      ),
    ),
    tarjetas,
    h("div", { clase: "barra" }, buscador, barra),
    contador,
    lista,
  );
  pintar();
  return vista;
}
