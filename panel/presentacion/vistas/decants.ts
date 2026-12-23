/**
 * Decants: el punto de venta de los domingos (pensado para el iPad).
 *
 * Todo va en pestañas para no tener todo abierto a la vez:
 *   Venta rápida (tocar tamaño y cobrar; ver decants-rapida.ts) ·
 *   Ventas (resumen con gráficas, consultar y borrar; decants-resumen.ts) ·
 *   Mi colección · Frascos (abrir, corregir y cerrar) · Ajustes (tamaños y precios)
 *
 * Las etiquetas (imprimir por lote y la impresora) son un módulo aparte:
 * #/etiquetas (vistas/etiquetas.ts). La etiqueta al cobrar sigue aquí.
 *
 * La pestaña "Con detalle" (venta paso a paso) se quitó: fiado con
 * anticipo, nota y precio a mano ya están en Venta rápida.
 */
import type { FrascoDecant } from "../../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { EXTRA_POR_OMISION } from "../../../compartido/decants";
import { filtrarFrascos, fmtMl, frascoAbierto, capacidadFrasco } from "../../negocio/decants";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { crearBuscador } from "../buscador";
import { cargarLogosDeMarca, subirNombresDeEsteAparato } from "../etiqueta";
import { estado, recargar, recargarDecants, servicios } from "../estado";
import { avisar, cargando, confirmar, conBotonOcupado, fmtPesos, h, vaciar } from "../ui";
import { miniatura } from "./catalogo";
import { seccionColeccion } from "./coleccion";
import { barraFrasco, formularioAbrirFrasco } from "../abrir-frasco";
import { seccionVentaRapida } from "./decants-rapida";
import { seccionResumenDecants } from "./decants-resumen";

const leer = (v: string) => (v.trim() === "" ? Number.NaN : Number(v.replace(",", ".")));

type Pestana = "rapida" | "ventas" | "coleccion" | "frascos" | "ajustes";
const PESTANAS: { clave: Pestana; nombre: string }[] = [
  { clave: "rapida", nombre: "Venta rápida" },
  { clave: "ventas", nombre: "Ventas" },
  { clave: "coleccion", nombre: "Mi colección" },
  { clave: "frascos", nombre: "Frascos" },
  { clave: "ajustes", nombre: "Ajustes" },
];
// se recuerda mientras el panel esté abierto
let pestana: Pestana = "rapida";

export function vistaDecants(alSesionVencida: () => void): HTMLElement {
  const raiz = h("div", { clase: "vista vista-decants" });
  vaciar(raiz, cargando("Cargando decants…"));

  const fallo = (e: unknown) => {
    avisar(mensajeDe(e), "error");
    if (esDeSesion(e)) alSesionVencida();
  };

  Promise.all([recargarDecants(), estado.perfumes.length ? Promise.resolve() : recargar()])
    .then(() => {
      pintar();
      // nombres de etiqueta guardados antes solo en este aparato → a la base (migración 028)
      void subirNombresDeEsteAparato();
      // logos de marca (opcional) para las etiquetas
      void cargarLogosDeMarca();
    })
    .catch((e) => {
      vaciar(raiz, h("div", { clase: "vacio" }, h("p", null, mensajeDe(e))));
      if (esDeSesion(e)) alSesionVencida();
    });

  /** la venta en curso se conserva al cambiar de pestaña */
  let zonaRapida: HTMLElement | null = null;
  /** lo que buscabas en la venta rápida al tocar "Abrir frasco" */
  let buscarFrasco = "";
  /** lo escrito en el buscador de frascos abiertos: sobrevive a los repintados */
  let filtroFrascos = "";
  const pestanas = h("div", { clase: "pestanas pestanas-decants", role: "tablist", "aria-label": "Secciones de decants" });
  const cuerpo = h("div", { clase: "decant-cuerpo" });

  function pintarPestanas() {
    vaciar(
      pestanas,
      ...PESTANAS.map((p) => {
        const extra = p.clave === "frascos" && estado.decants.frascos.length ? ` (${estado.decants.frascos.length})` : "";
        return h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana${pestana === p.clave ? " activa" : ""}`,
            "aria-selected": String(pestana === p.clave),
            al: { click: () => { pestana = p.clave; mostrar(); } },
          },
          p.nombre + extra,
        );
      }),
    );
  }

  function mostrar() {
    pintarPestanas();
    raiz.classList.toggle("decants-ancho", pestana === "rapida" || pestana === "ventas");
    switch (pestana) {
      case "rapida":
        zonaRapida ??= seccionVentaRapida({
          alSesionVencida,
          alCambiarFrascos: () => pintarPestanas(),
          irAFrascos: (texto) => { buscarFrasco = texto ?? ""; pestana = "frascos"; mostrar(); window.scrollTo({ top: 0, behavior: "smooth" }); },
          irAVentas: () => { pestana = "ventas"; mostrar(); window.scrollTo({ top: 0, behavior: "smooth" }); },
        });
        vaciar(cuerpo, zonaRapida);
        break;
      case "ventas":
        vaciar(cuerpo, seccionResumenDecants({ alCambiarFrascos: frascosCambiaron, fallo }));
        break;
      case "coleccion":
        vaciar(
          cuerpo,
          seccionColeccion({
            alSesionVencida,
            alCambiarFrascos: frascosCambiaron,
            irAEtiquetas: () => { location.hash = "#/etiquetas"; },
          }),
        );
        break;
      case "frascos":
        vaciar(cuerpo, seccionFrascos());
        break;
      case "ajustes":
        vaciar(
          cuerpo,
          seccionTamanos(),
          h("p", { clase: "campo-ayuda decant-ir-etiquetas" }, "La impresora de etiquetas ahora está en ", h("a", { href: "#/etiquetas/ajustes" }, "Etiquetas → Ajustes de impresora"), "."),
        );
        break;
    }
  }

  /** abriste, cerraste o regresaron ml a un frasco: la venta se arma con los datos nuevos */
  function frascosCambiaron() {
    zonaRapida = null;
    pintarPestanas();
  }

  function pintar() {
    zonaRapida = null; // cambiaron tamaños o precios: la venta se arma de nuevo
    vaciar(
      raiz,
      h(
        "header",
        { clase: "vista-cabecera" },
        h("div", null, h("h1", null, "Decants"), h("p", { clase: "vista-sub" }, "Vende por ml, descuenta del frasco e imprime la etiqueta.")),
        h("div", { clase: "vista-acciones" }, h("a", { href: "#/etiquetas", clase: "boton boton-fantasma boton-chico decant-a-etiquetas" }, "🏷 Etiquetas")),
      ),
      pestanas,
      cuerpo,
    );
    mostrar();
  }

  // ================================================================ frascos abiertos
  function seccionFrascos(): HTMLElement {
    const frascos = estado.decants.frascos;
    const mlBotella = (f: FrascoDecant) => {
      for (const p of estado.perfumes) {
        const pr = p.presentaciones.find((x) => x.id === f.presentacionId);
        if (pr) return pr.ml;
      }
      return null;
    };
    const nombreDe = (f: FrascoDecant) => {
      for (const p of estado.perfumes) {
        const pr = p.presentaciones.find((x) => x.id === f.presentacionId);
        if (pr) return `${p.marca} ${p.nombre} · ${pr.ml} ml`;
      }
      return "Perfume";
    };
    const repintar = () => {
      raiz.querySelector(".decant-frascos")?.replaceWith(seccionFrascos());
      frascosCambiaron();
    };

    function renglon(f: FrascoDecant): HTMLElement {
      const ml = h("input", { type: "number", min: 0, max: f.mlInicial, step: 0.5, inputmode: "decimal", value: String(f.mlRestante), clase: "decant-ml-input", "aria-label": "ml que le quedan" });
      const guardar = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "Corregir");
      const cerrar = h("button", { type: "button", clase: `boton ${f.sinMedir ? "boton-primario" : "boton-fantasma"} boton-chico` }, f.sinMedir ? "Se acabó" : "Cerrar");
      guardar.addEventListener("click", () =>
        void conBotonOcupado(guardar, "…", async () => {
          try {
            await servicios.decants.ajustarFrasco(f, leer(ml.value));
            await recargarDecants();
            avisar("ml del frasco corregidos.", "exito");
            repintar();
          } catch (e) {
            fallo(e);
          }
        }),
      );
      cerrar.addEventListener("click", async () => {
        if (!(await confirmar(
          f.sinMedir
            ? { titulo: "¿Se acabó este frasco?", texto: `${nombreDe(f)}: salieron ${fmtMl(f.mlVendido)} en decants. Ya no saldrán más de él.`, aceptar: "Sí, se acabó" }
            : { titulo: "¿Cerrar este frasco?", texto: `${nombreDe(f)}: ya no saldrán decants de él. Si le quedan ml, se pierden de la cuenta.`, aceptar: "Cerrar frasco" },
        ))) return;
        try {
          await servicios.decants.cerrarFrasco(f);
          await recargarDecants();
          repintar();
        } catch (e) {
          fallo(e);
        }
      });

      // costo del frasco: se lee en el renglón y se corrige ahí mismo
      const cajaCosto = h("span", { clase: "decant-costo" });
      const verCosto = () => {
        const texto = f.sinMedir ? `costo ${fmtPesos(Math.round((f.costo / f.mlInicial) * 100) / 100)} por ml` : `costo ${fmtPesos(f.costo)}`;
        vaciar(cajaCosto, h("span", null, `${texto} `), h("button", { type: "button", clase: "enlace decant-costo-editar", "aria-label": `Corregir el costo de ${nombreDe(f)}`, al: { click: editarCosto } }, "Corregir costo"));
      };
      function editarCosto() {
        const entrada = h("input", { type: "number", min: 0, step: 1, inputmode: "decimal", value: String(f.costo), clase: "decant-costo-input", "aria-label": "Lo que te costó el frasco completo" });
        const ok = h("button", { type: "submit", clase: "boton boton-primario boton-chico" }, "Guardar");
        const form = h(
          "form",
          {
            clase: "decant-costo-form",
            novalidate: true,
            al: {
              submit: (e: Event) => {
                e.preventDefault();
                void conBotonOcupado(ok, "…", async () => {
                  try {
                    const ventas = await servicios.decants.corregirCostoDeFrasco(f, leer(entrada.value));
                    await recargarDecants();
                    avisar(ventas ? `Costo corregido. Se recalculó la ganancia de ${ventas} ${ventas === 1 ? "venta" : "ventas"} de este frasco.` : "Costo corregido.", "exito");
                    repintar();
                  } catch (err) {
                    fallo(err);
                  }
                });
              },
            },
          },
          h("label", null, "Costo del frasco completo $", entrada),
          ok,
          h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: verCosto } }, "Cancelar"),
        );
        vaciar(cajaCosto, form);
        entrada.focus();
        entrada.select();
      }
      verCosto();

      const detalle = f.sinMedir
        ? h("span", { clase: "ac-detalle" }, `De tu colección, sin medir · llevas ${fmtMl(f.mlVendido)} vendidos · `, cajaCosto)
        : h("span", { clase: "ac-detalle" }, `Quedan ${fmtMl(f.mlRestante)} de ${fmtMl(capacidadFrasco(f, mlBotella(f)))}${f.mlVendido ? ` · vendidos ${fmtMl(f.mlVendido)}` : ""} · `, cajaCosto);
      return h(
        "li",
        { clase: "decant-frasco-renglon" },
        h("div", { clase: "decant-frasco-info" }, h("strong", null, nombreDe(f)), f.sinMedir ? null : barraFrasco(f, mlBotella(f)), detalle),
        h("div", { clase: "decant-frasco-acciones" }, f.sinMedir ? null : ml, f.sinMedir ? null : guardar, cerrar),
      );
    }

    // buscador: con 40 frascos abiertos ya no se encuentra uno a ojo
    const lista = h("ul", { clase: "decant-lista" });
    const cuenta = h("span", { clase: "campo-ayuda", "aria-live": "polite" });
    const pintarLista = () => {
      const visibles = filtrarFrascos(frascos, nombreDe, filtroFrascos);
      vaciar(lista, ...(visibles.length ? visibles.map(renglon) : [h("li", { clase: "decant-sin-resultados" }, `Ningún frasco abierto coincide con «${filtroFrascos.trim()}».`)]));
      cuenta.textContent = filtroFrascos.trim() ? `${visibles.length} de ${frascos.length}` : `${frascos.length} ${frascos.length === 1 ? "frasco" : "frascos"}`;
    };
    const buscador = h("input", { type: "search", clase: "decant-buscar-frasco", placeholder: "Buscar un frasco abierto: asad, lattafa…", autocomplete: "off", spellcheck: false, "aria-label": "Buscar entre los frascos abiertos" });
    buscador.value = filtroFrascos;
    buscador.addEventListener("input", () => {
      filtroFrascos = buscador.value;
      pintarLista();
    });
    if (frascos.length) pintarLista();

    return h(
      "section",
      { clase: "panel panel-angosto decant-frascos" },
      abrirUnFrasco(),
      h("div", { clase: "decant-frascos-cabeza" }, h("h2", null, "Frascos abiertos"), frascos.length ? cuenta : null),
      frascos.length ? buscador : null,
      frascos.length ? lista : h("p", { clase: "campo-ayuda" }, "Ninguno todavía. Ábrelo arriba (o al elegir un perfume en la venta)."),
    );
  }

  /** Abrir un frasco sin pasar por la venta: buscas el perfume y lo abres. */
  function abrirUnFrasco(): HTMLElement {
    const caja = h("div", { clase: "decant-abrir-aqui" });
    const busca = crearBuscador<PresentacionElegible>({
      placeholder: "¿De qué perfume? khamrah, asad…",
      fuente: () =>
        opcionesDePerfume(estado.perfumes).map((o) => {
          const f = frascoAbierto(estado.decants, o.dato.presentacionId);
          return f ? { ...o, detalle: `Ya tiene frasco abierto · ${o.detalle}`, tenue: true } : o;
        }),
      foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
      sinResultados: "No está en el catálogo. Agrégalo en Mi colección.",
      alElegir: (o) => {
        if (!o) return vaciar(caja);
        const f = frascoAbierto(estado.decants, o.dato.presentacionId);
        if (f) {
          vaciar(caja, h("p", { clase: "campo-ayuda" }, `${o.titulo} ya tiene un frasco abierto (${f.sinMedir ? `de tu colección, ${fmtMl(f.mlVendido)} vendidos` : `quedan ${fmtMl(f.mlRestante)}`}). Ciérralo abajo si quieres abrir otro.`));
          return;
        }
        vaciar(
          caja,
          formularioAbrirFrasco(o.dato, alSesionVencida, async () => {
            await recargarDecants();
            await recargar().catch(() => {});
            raiz.querySelector(".decant-frascos")?.replaceWith(seccionFrascos());
            frascosCambiaron();
          }, { titulo: `${o.titulo} · ${o.dato.ml} ml.` }),
        );
      },
    });
    const sec = h(
      "div",
      { clase: "decant-abrir-bloque" },
      h("h2", null, "Abrir un frasco"),
      h("p", { clase: "campo-ayuda" }, "Déjalo listo antes de que llegue la gente: luego sale en Venta rápida."),
      busca.elemento,
      caja,
    );
    if (buscarFrasco) {
      busca.entrada.value = buscarFrasco;
      buscarFrasco = "";
      setTimeout(() => { busca.entrada.dispatchEvent(new Event("input")); busca.enfocar(); }, 0);
    }
    return sec;
  }

  // ================================================================ tamaños y precios
  function seccionTamanos(): HTMLElement {
    const renglon = (t: { ml: number; extra: number; costoEnvase: number; activo: boolean } | null) => {
      const ml = h("input", { type: "number", min: 1, max: 100, step: 1, inputmode: "numeric", value: t ? String(t.ml) : "", disabled: !!t, "aria-label": "ml" });
      const extra = h("input", { type: "number", min: 0, max: 1000, step: 1, inputmode: "numeric", value: t ? String(t.extra) : String(EXTRA_POR_OMISION), "aria-label": "Pesos extra" });
      const envase = h("input", { type: "number", min: 0, step: 1, inputmode: "decimal", value: t ? String(t.costoEnvase) : "0", "aria-label": "Costo del atomizador" });
      const activo = h("input", { type: "checkbox", checked: t ? t.activo : true, "aria-label": "Se vende" });
      const guardar = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, t ? "Guardar" : "Agregar");
      guardar.addEventListener("click", () =>
        void conBotonOcupado(guardar, "…", async () => {
          try {
            await servicios.decants.guardarTamano({ ml: leer(ml.value), extra: leer(extra.value), costoEnvase: envase.value === "" ? 0 : leer(envase.value), activo: activo.checked });
            await recargarDecants();
            avisar("Tamaño guardado.", "exito");
            pintar();
          } catch (e) {
            if (e instanceof ErrorDeValidacion) avisar(e.message, "error");
            else fallo(e);
          }
        }),
      );
      return h("tr", null, h("td", null, ml), h("td", null, extra), h("td", null, envase), h("td", { clase: "centro" }, activo), h("td", null, guardar));
    };

    const precios = estado.decants.precios
      .map((x) => {
        const p = estado.perfumes.find((y) => y.id === x.perfumeId);
        return { ...x, nombre: p ? `${p.marca} ${p.nombre}` : "Perfume" };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre) || a.ml - b.ml);

    return h(
      "section",
      { clase: "panel panel-angosto decant-tamanos" },
      h("h2", null, "Tamaños y precios"),
      h("p", { clase: "campo-ayuda" }, "Precio sugerido = precio del frasco ÷ sus ml × ml del decant + los pesos extra, redondeado a decenas. El atomizador se suma al costo (no al precio)."),
      h(
        "div",
        { clase: "decant-tabla-envoltura" },
        h(
          "table",
          { clase: "tabla-reporte decant-tabla" },
          h("thead", null, h("tr", null, h("th", null, "ml"), h("th", null, "Extra $"), h("th", null, "Atomizador $"), h("th", null, "Se vende"), h("th", null, ""))),
          h("tbody", null, ...estado.decants.tamanos.map((t) => renglon(t)), renglon(null)),
        ),
      ),
      precios.length
        ? h(
            "div",
            null,
            h("p", { clase: "venta-etiqueta" }, "Precios guardados por perfume"),
            h(
              "ul",
              { clase: "decant-lista" },
              precios.map((x) =>
                h(
                  "li",
                  null,
                  h("span", null, `${x.nombre} · ${x.ml} ml`),
                  h("span", null, fmtPesos(x.precio), " ", h("button", {
                    type: "button",
                    clase: "enlace",
                    al: {
                      click: async () => {
                        try {
                          await servicios.decants.borrarPrecio(x.perfumeId, x.ml);
                          await recargarDecants();
                          pintar();
                        } catch (e) {
                          fallo(e);
                        }
                      },
                    },
                  }, "usar el sugerido")),
                ),
              ),
            ),
          )
        : null,
    );
  }

  return raiz;
}
