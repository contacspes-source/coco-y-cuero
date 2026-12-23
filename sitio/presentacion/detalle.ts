/** Contenido de la hoja de detalle de un perfume. */
import { h } from "../../compartido/dom";
import { urlDeFoto } from "../../compartido/texto";
import type { PerfumePublico } from "../../compartido/tipos";
import {
  CATEGORIAS,
  GENEROS,
  TIPO_LARGO,
  descripcionDe,
  mensajeWhatsAppDecant,
  decantListo,
  mensajeWhatsAppTamano,
  preciosDecant,
  precioDesde,
  similares,
  textoDisponibilidad,
  disponibilidad,
} from "../negocio/catalogo";
import { familiaPrincipal, notasPorFamilia } from "../negocio/aromas";
import { precioConBienvenida } from "../negocio/cuenta";
import { notasConFoto } from "../negocio/ingredientes";
import { piramideDe } from "../negocio/piramide";
import { DESCUENTO_BIENVENIDA, FORMAS_DE_ENTREGA, FORMAS_DE_PAGO, GARANTIA, PASOS_DE_COMPRA } from "../negocio/tienda";
import { linkWhatsApp } from "./config";
import { icono as iconoDeJuego, iconoFamilia, iconoWhatsApp } from "./iconos";
import { galeriaDeNotas, notaConImagen } from "./nota-visual";
import { conPiso } from "./piso";

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });

export interface AccionesDetalle {
  apartar: (p: PerfumePublico, presentacion: PerfumePublico["presentaciones"][number]) => void;
  abrirOtro: (p: PerfumePublico) => void;
  enlace: (p: PerfumePublico) => string;
  /** Para mostrar el 10 % de bienvenida (o invitar a crear cuenta). */
  bienvenida: () => "invitado" | "disponible" | "usado";
  crearCuenta: () => void;
}

/**
 * Lo que no cambia de un perfume a otro (cómo comprar, pagos, entrega)
 * va plegado: está a un toque, pero no alarga la hoja.
 */
function lista(titulo: string, elementos: readonly { titulo: string; texto: string }[], numerada = false): HTMLElement {
  return h(
    "details",
    { clase: "det-plegable" },
    h("summary", null, h("span", null, titulo), iconoDeJuego("abajo")),
    h(
      numerada ? "ol" : "ul",
      { clase: numerada ? "det-pasos" : "det-lista" },
      elementos.map((e) => h("li", null, h("strong", null, e.titulo), h("span", null, e.texto))),
    ),
  );
}

/** "¿Lo quieres probar?": decants de 5 y 10 ml con su precio y su botón de WhatsApp. */
function bloqueDecants(p: PerfumePublico): HTMLElement | null {
  const decants = preciosDecant(p);
  if (!decants.length) return null;
  // null = no sabemos (respaldo); true/false según el frasco abierto del panel
  const listo = (ml: number) => decantListo(p, ml);
  const sabe = listo(decants[0]!.ml) !== null;
  const hay = decants.some((d) => listo(d.ml));
  const aviso = !sabe
    ? null
    : hay
      ? h("p", { clase: "det-decants-aviso listo" }, "Hay frasco abierto: te lo preparamos hoy.")
      : h("p", { clase: "det-decants-aviso" }, "Por ahora no hay frasco abierto. Pídelo y te avisamos cuando lo abramos.");
  return h(
    "section",
    { clase: `det-decants${p.soloDecant ? " solo" : ""}`, "aria-label": "Decants" },
    h(
      "div",
      { clase: "det-decants-texto" },
      h("h3", null, p.soloDecant ? "Solo en decant" : "También en decant"),
      h(
        "p",
        null,
        p.soloDecant
          ? "De nuestra colección: este no lo vendemos en botella, solo en atomizador para que lo pruebes o lo traigas en la bolsa."
          : "El perfume original en atomizador, para probarlo o traerlo en la bolsa.",
      ),
      aviso,
    ),
    h(
      "div",
      { clase: "det-decants-opciones" },
      decants.map((d) =>
        h(
          "a",
          {
            clase: `det-decant${listo(d.ml) ? " listo" : ""}`,
            href: linkWhatsApp(mensajeWhatsAppDecant(p, d.ml)),
            target: "_blank",
            rel: "noopener",
            "aria-label": `Pedir decant de ${d.ml} ml por WhatsApp, ${pesos.format(d.precio)}`,
          },
          h("strong", null, `${d.ml} ml`, listo(d.ml) ? h("em", null, "Listo") : null),
          h("span", null, pesos.format(d.precio)),
          h("small", null, iconoWhatsApp(), "Pedir"),
        ),
      ),
    ),
  );
}

/**
 * Salida, corazón y fondo. Llega aparte del catálogo: la sección se
 * queda oculta hasta tener datos y, si el perfume no tiene pirámide
 * registrada, nunca aparece (no se inventa nada).
 */
function seccionPiramide(perfumeId: number): HTMLElement {
  const lista = h("div", { clase: "det-piramide" });
  const seccion = h("section", { clase: "det-seccion det-seccion-piramide", hidden: true }, h("h3", null, "Pirámide olfativa"), lista);
  void piramideDe(perfumeId).then((etapas) => {
    if (!etapas.length) return;
    lista.append(
      ...etapas.map((e) =>
        h(
          "div",
          { clase: "det-etapa" },
          h("p", { clase: "det-etapa-nombre" }, e.nombre, h("small", null, e.explica)),
          h("div", { clase: "det-etapa-notas" }, e.notas.map((n) => notaConImagen(n, "cuadro"))),
        ),
      ),
    );
    seccion.hidden = false;
  });
  return seccion;
}

export function vistaDetalle(p: PerfumePublico, todos: PerfumePublico[], acc: AccionesDetalle): HTMLElement {
  const foto = urlDeFoto(p.imagenUrl);
  const categoria = CATEGORIAS.find((c) => c.clave === p.categoria);
  const genero = GENEROS.find((g) => g.clave === p.genero)?.nombre;
  // abre en el primer tamaño que hay en existencia (si hay alguno)
  let elegida = p.presentaciones.find((x) => (x.piezas ?? 0) > 0) ?? p.presentaciones[0] ?? null;

  const precio = h("p", { clase: "det-precio" });
  const bienvenida = h("p", { clase: "det-bienvenida" });
  const porcentaje = `${Math.round(DESCUENTO_BIENVENIDA * 100)} %`;
  const whatsapp = h(
    "a",
    { clase: "boton boton-linea det-wa", target: "_blank", rel: "noopener" },
    iconoWhatsApp(),
    // en celulares angostos solo cabe "WhatsApp"
    h("span", null, h("span", { clase: "det-wa-pedir" }, "Pedir por "), "WhatsApp"),
  );
  const apartar = h(
    "button",
    { clase: "boton boton-oscuro det-apartar", type: "button", al: { click: () => elegida && acc.apartar(p, elegida) } },
    "Apartar",
  );

  const aviso = h("p", { clase: "det-aviso" });
  const tamanos = h("div", { clase: "det-tamanos", role: "radiogroup", "aria-label": "Tamaño" });
  function elegir(pr: typeof elegida) {
    elegida = pr;
    precio.textContent = pr ? pesos.format(pr.precio) : "Consultar";
    const estado = acc.bienvenida();
    bienvenida.hidden = !pr || estado === "usado";
    if (pr && estado === "disponible") {
      bienvenida.replaceChildren(
        h("strong", null, `Tu precio: ${pesos.format(precioConBienvenida(pr.precio))}`),
        ` · ${porcentaje} de bienvenida en tu primera compra`,
      );
    } else if (pr && estado === "invitado") {
      bienvenida.replaceChildren(
        `${porcentaje} de descuento en tu primera compra con cuenta. `,
        h("button", { type: "button", clase: "enlace", al: { click: acc.crearCuenta } }, "Crear cuenta"),
      );
    }
    whatsapp.setAttribute("href", linkWhatsApp(mensajeWhatsAppTamano(p, pr?.ml ?? 0)));
    const disp = disponibilidad(pr?.piezas);
    aviso.textContent = textoDisponibilidad(pr?.piezas);
    aviso.className = `det-aviso${disp === "disponible" || disp === "ultimas" ? " det-aviso-disponible" : ""}`;
    apartar.disabled = !pr;
    for (const b of tamanos.querySelectorAll<HTMLButtonElement>("button")) {
      const activo = Number(b.dataset.ml) === pr?.ml;
      b.classList.toggle("activo", activo);
      b.setAttribute("aria-checked", String(activo));
    }
  }
  for (const pr of p.presentaciones) {
    tamanos.append(
      h(
        "button",
        { type: "button", role: "radio", clase: "det-tamano", dataset: { ml: String(pr.ml) }, al: { click: () => elegir(pr) } },
        h("strong", null, `${pr.ml} ml`),
        h("span", null, pesos.format(pr.precio)),
        (pr.piezas ?? 0) > 0 ? h("small", { clase: "det-tamano-existencia" }, "Disponible") : null,
      ),
    );
  }

  // Dos botones: "Copiar enlace" (siempre) y "Compartir", que abre el menú
  // del celular (WhatsApp, Instagram…) y solo aparece donde existe.
  const textoCopiar = h("span", null, "Copiar enlace");
  const copiar = h(
    "button",
    {
      type: "button",
      clase: "det-compartir",
      title: acc.enlace(p),
      al: {
        click: async () => {
          const url = acc.enlace(p);
          try {
            await navigator.clipboard.writeText(url);
            textoCopiar.textContent = "¡Copiado!";
          } catch {
            // sin permiso de portapapeles: se muestra para copiarlo a mano
            textoCopiar.textContent = url.replace(/^https?:\/\//, "");
          }
          setTimeout(() => (textoCopiar.textContent = "Copiar enlace"), 2600);
        },
      },
    },
    icono(["M9 15l6-6", "M10.5 6.5l1.8-1.8a4 4 0 0 1 5.7 5.7l-1.8 1.8", "M13.5 17.5l-1.8 1.8a4 4 0 0 1-5.7-5.7l1.8-1.8"]),
    textoCopiar,
  );
  const compartir =
    typeof navigator.share === "function"
      ? h(
          "button",
          {
            type: "button",
            clase: "det-compartir",
            "aria-label": `Compartir ${p.nombre}`,
            al: {
              click: () =>
                void navigator.share({ title: `${p.nombre} · ${p.marca}`, text: "Mira este perfume en Coco & Cuero:", url: acc.enlace(p) }).catch(() => {
                  /* canceló el menú */
                }),
            },
          },
          icono(["M12 3v12", "M7 8l5-5 5 5", "M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"]),
          h("span", null, "Compartir"),
        )
      : null;

  const grupos = notasPorFamilia(p);
  const parecidos = similares(p, todos);

  const vista = h(
    "article",
    { clase: "detalle" },
    h(
      "div",
      { clase: "det-foto" },
      foto ? conPiso(h("img", { src: foto, alt: `${p.marca} ${p.nombre}`, width: 900, height: 900 })) : h("span", { clase: "ficha-inicial" }, p.nombre[0] ?? ""),
    ),
    h(
      "div",
      { clase: "det-info" },
      h("div", { clase: "det-encabezado" }, h("p", { clase: "ficha-marca" }, p.marca), h("div", { clase: "det-enlaces" }, copiar, compartir)),
      h("h2", { clase: "det-nombre" }, p.nombre),
      h("p", { clase: "det-ficha" }, [TIPO_LARGO[p.tipo] ?? p.tipo, genero, categoria?.nombre].filter(Boolean).join(" · ")),
      // solo decant (colección): sin botella, ni Apartar; el bloque de decants va arriba
      ...(p.soloDecant
        ? [bloqueDecants(p)]
        : [
            precio,
            bienvenida,
            p.presentaciones.length > 1
              ? tamanos
              : p.presentaciones[0]
                ? h("p", { clase: "det-un-tamano" }, `Presentación de ${p.presentaciones[0].ml} ml`)
                : null,
            h("div", { clase: "det-acciones" }, apartar, whatsapp),
            aviso,
            bloqueDecants(p),
          ]),

      h("section", { clase: "det-seccion" }, h("h3", null, "Descripción"), h("p", { clase: "det-descripcion" }, descripcionDe(p))),

      seccionPiramide(p.id),

      grupos.length
        ? h(
            "section",
            { clase: "det-seccion" },
            h("h3", null, "Notas olfativas"),
            galeriaDeNotas(notasConFoto(p, 5).map((n) => n.nota)),
            h(
              "div",
              { clase: "det-notas" },
              grupos.map((g) =>
                h(
                  "div",
                  { clase: `det-familia${g.clave === familiaPrincipal(p) ? " principal" : ""}` },
                  iconoFamilia(g.clave),
                  h("div", null, h("strong", null, g.familia), h("div", { clase: "det-familia-notas" }, g.notas.map((n) => notaConImagen(n)))),
                ),
              ),
            ),
          )
        : null,

      h(
        "div",
        { clase: "det-plegables" },
        lista("Cómo comprar", PASOS_DE_COMPRA, true),
        lista("Formas de pago", FORMAS_DE_PAGO),
        lista("Entrega", FORMAS_DE_ENTREGA),
      ),
      h("p", { clase: "det-garantia" }, iconoDeJuego("sello"), h("span", null, GARANTIA)),

      parecidos.length
        ? h(
            "section",
            { clase: "det-seccion" },
            h("h3", null, "También te puede gustar"),
            h(
              "div",
              { clase: "det-similares" },
              parecidos.map((o) => {
                const src = urlDeFoto(o.imagenUrl);
                const desde = precioDesde(o);
                return h(
                  "a",
                  {
                    clase: "det-similar",
                    href: acc.enlace(o),
                    al: { click: (e) => { e.preventDefault(); acc.abrirOtro(o); } },
                  },
                  h("span", { clase: "det-similar-foto" }, src ? conPiso(h("img", { src, alt: "", loading: "lazy", decoding: "async", width: 300, height: 300 })) : null),
                  h("span", { clase: "det-similar-marca" }, o.marca),
                  h("span", { clase: "det-similar-nombre" }, o.nombre),
                  h("span", { clase: "det-similar-precio" }, desde === null ? "" : pesos.format(desde)),
                );
              }),
            ),
          )
        : null,
    ),
  );

  elegir(elegida);
  return vista;
}

function icono(trazos: string[]): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of trazos) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
