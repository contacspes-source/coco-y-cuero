/**
 * Decants → Etiquetas: imprimir etiquetas por adelantado, varias a la vez.
 *
 * La impresora está en otro negocio, así que las etiquetas se dejan
 * impresas antes. Aquí eliges qué lleva la etiqueta (marca, ml, fecha,
 * precio…), te sugiere lo que tienes (frascos abiertos y existencia),
 * armas la lista con cuántas de cada una y se imprimen todas juntas.
 */
import type { Perfume } from "../../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { diaMexico, precioDecant, tamanosActivos } from "../../negocio/decants";
import { mensajeDe } from "../../negocio/errores";
import {
  MAX_LOTE,
  NOMBRES_CAMPOS,
  MAX_NOMBRE_ETIQUETA,
  agregarAlLote,
  armarEtiqueta,
  etiquetasDelLote,
  sugerenciasDeEtiquetas,
  tamanoEtiqueta,
  totalLote,
  type CamposEtiqueta,
  type DatosDeEtiqueta,
  type RenglonLote,
} from "../../negocio/etiquetas";
import { crearBuscador } from "../buscador";
import { dibujarEtiqueta, guardarNombreDeEtiqueta, guardarPreferencias, imprimirEtiqueta, imprimirLote, logoListo, nombreDeEtiqueta, preferencias } from "../etiqueta";
import { estado, servicios } from "../estado";
import { avisar, conBotonOcupado, h, vaciar } from "../ui";
import { miniatura } from "./catalogo";

const CLAVE_LOTE = "cyc-etiquetas-lote";

function leerLote(): RenglonLote[] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE_LOTE) ?? "[]") as RenglonLote[];
    return Array.isArray(x) ? x.filter((r) => Number.isInteger(r.presentacionId) && r.ml > 0 && r.cantidad > 0) : [];
  } catch {
    return [];
  }
}

function guardarLote(lote: RenglonLote[]) {
  try {
    localStorage.setItem(CLAVE_LOTE, JSON.stringify(lote));
  } catch {
    /* modo privado: la lista dura mientras el panel esté abierto */
  }
}

/** Busca el perfume y su presentación en el catálogo cargado. */
function buscar(presentacionId: number): { p: Perfume; precio: number; ml: number } | null {
  for (const p of estado.perfumes) {
    const pr = p.presentaciones.find((x) => x.id === presentacionId);
    if (pr) return { p, precio: pr.precioVenta, ml: pr.ml };
  }
  return null;
}

/** Lo que va impreso para ese renglón (con el precio del decant de ese tamaño). */
function datosDe(r: { presentacionId: number; ml: number }): DatosDeEtiqueta | null {
  const x = buscar(r.presentacionId);
  if (!x) return null;
  const { precio } = precioDecant(estado.decants, { perfumeId: x.p.id, precio: x.precio, ml: x.ml }, r.ml);
  return { nombre: nombreDeEtiqueta(x.p.id, x.p.nombre), marca: x.p.marca, tipo: x.p.tipo, ml: r.ml, precio };
}

/** Desde otra pestaña (p. ej. Mi colección): agrega a la lista para imprimir. */
export function agregarALaLista(r: RenglonLote): boolean {
  const lote = leerLote();
  if (totalLote(lote) + r.cantidad > MAX_LOTE) return false;
  guardarLote(agregarAlLote(lote, r));
  return true;
}

const EJEMPLO: DatosDeEtiqueta = { nombre: "Khamrah", marca: "Lattafa", tipo: "EDP", ml: 5, precio: 95 };

export function seccionEtiquetasLote(): HTMLElement {
  // renglones de perfumes que ya no están en el catálogo se quitan solos
  let lote = leerLote().filter((r) => buscar(r.presentacionId));
  let campos: CamposEtiqueta = preferencias().campos;
  const hoy = diaMexico(new Date());
  const fecha = h("input", { type: "date", value: hoy, "aria-label": "Fecha que se imprime" });
  const tamanos = () => {
    const t = tamanosActivos(estado.decants).map((x) => x.ml);
    return t.length ? t : [5, 10];
  };

  // ------------------------------------------------ 1. qué lleva
  const chipsCampos = h("div", { clase: "chips-forma etiqueta-campos", role: "group", "aria-label": "Qué lleva la etiqueta" });
  const campoFecha = h("div", { clase: "campo etiqueta-fecha" }, h("label", null, "Fecha que se imprime"), fecha, h("p", { clase: "campo-ayuda" }, "Si las imprimes antes, pon el día en que las vas a usar."));
  const previa = h("div", { clase: "etiqueta-previa etiqueta-previa-tienda" });

  function pintarCampos() {
    vaciar(
      chipsCampos,
      h("span", { clase: "chip-forma elegida chip-fijo", title: "El nombre siempre va" }, "Nombre del perfume"),
      ...NOMBRES_CAMPOS.map((c) =>
        h(
          "button",
          {
            type: "button",
            clase: `chip-forma${campos[c.clave] ? " elegida" : ""}`,
            "aria-pressed": String(campos[c.clave]),
            al: {
              click: () => {
                campos = { ...campos, [c.clave]: !campos[c.clave] };
                guardarPreferencias({ campos });
                pintarCampos();
                pintarPrevia();
              },
            },
          },
          c.nombre,
        ),
      ),
    );
    campoFecha.hidden = !campos.fecha;
  }

  function pintarPrevia() {
    const primero = lote.map(datosDe).find(Boolean) ?? EJEMPLO;
    const texto = armarEtiqueta(primero, campos, fecha.value || hoy);
    const dibujar = () => previa.replaceChildren(dibujarEtiqueta(texto, tamanoEtiqueta(preferencias().tamano), 3));
    dibujar();
    if (texto.logo) void logoListo().then(dibujar);
  }

  /** Cambiar el nombre que sale impreso de ese perfume (se recuerda en este aparato). */
  function editorNombre(presentacionId: number, alTerminar: () => void): HTMLElement {
    const x = buscar(presentacionId)!;
    const actual = nombreDeEtiqueta(x.p.id, x.p.nombre);
    const entrada = h("input", { type: "text", value: actual, maxlength: MAX_NOMBRE_ETIQUETA, "aria-label": "Nombre en la etiqueta", clase: "etiqueta-nombre-entrada" });
    const guardar = () =>
      void guardarNombreDeEtiqueta(x.p.id, x.p.nombre, entrada.value).then(alTerminar, (e) => avisar(mensajeDe(e), "error"));
    entrada.addEventListener("keydown", (e) => {
      if (e.key === "Enter") guardar();
      if (e.key === "Escape") alTerminar();
    });
    setTimeout(() => entrada.focus(), 0);
    return h(
      "div",
      { clase: "etiqueta-nombre-editor" },
      entrada,
      h("button", { type: "button", clase: "boton boton-primario boton-chico", al: { click: guardar } }, "Guardar"),
      h(
        "button",
        {
          type: "button",
          clase: "boton boton-fantasma boton-chico",
          title: `Volver a "${x.p.nombre}"`,
          al: { click: () => { entrada.value = ""; guardar(); } },
        },
        "Como en el catálogo",
      ),
      h("p", { clase: "campo-ayuda" }, `En el catálogo: ${x.p.nombre}. Vacío = el del catálogo. También sale así al vender${estado.decants.conColeccion ? " y en tus otros aparatos" : ""}.`),
    );
  }
  let editando: number | null = null;
  fecha.addEventListener("change", pintarPrevia);

  // ------------------------------------------------ 2. sugeridos
  const cajaSugeridos = h("div", { clase: "etiqueta-sugeridos" });

  const botonesMl = (presentacionId: number) =>
    h(
      "div",
      { clase: "etiqueta-mas" },
      tamanos().map((ml) =>
        h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => agregar({ presentacionId, ml, cantidad: 1 }) } }, `+ ${ml} ml`),
      ),
    );

  function pintarSugeridos() {
    const s = sugerenciasDeEtiquetas(estado.perfumes, estado.decants.frascos);
    const abiertos = s.filter((x) => x.abierto);
    const todos = h(
      "button",
      {
        type: "button",
        clase: "boton boton-primario boton-chico",
        al: {
          click: () => {
            let nuevo = lote;
            for (const x of abiertos) for (const ml of tamanos()) nuevo = agregarAlLote(nuevo, { presentacionId: x.presentacionId, ml, cantidad: 1 });
            cambiarLote(nuevo);
          },
        },
      },
      `Agregar 1 de cada tamaño de los ${abiertos.length} frascos abiertos`,
    );
    vaciar(
      cajaSugeridos,
      s.length
        ? h(
            "ul",
            { clase: "decant-lista" },
            s.map((x) =>
              h(
                "li",
                { clase: "etiqueta-renglon" },
                h("div", { clase: "decant-frasco-info" }, h("strong", null, `${x.marca} ${x.nombre}`), h("span", { clase: "ac-detalle" }, x.motivo)),
                botonesMl(x.presentacionId),
              ),
            ),
          )
        : h("p", { clase: "campo-ayuda" }, "No hay frascos abiertos ni perfumes con existencia. Busca abajo el que quieras."),
      ...(abiertos.length > 1 ? [todos] : []),
    );
  }

  // ------------------------------------------------ 3. otro perfume
  const elegidoCaja = h("div");
  const buscador = crearBuscador<PresentacionElegible>({
    placeholder: "Otro perfume: khamrah, asad, 9pm…",
    fuente: () => opcionesDePerfume(estado.perfumes),
    foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
    sinResultados: "No está en el catálogo.",
    alElegir: (o) => {
      if (!o) {
        vaciar(elegidoCaja);
        return;
      }
      vaciar(
        elegidoCaja,
        h(
          "div",
          { clase: "etiqueta-renglon etiqueta-elegido" },
          h("div", { clase: "decant-frasco-info" }, h("strong", null, o.titulo), h("span", { clase: "ac-detalle" }, o.detalle)),
          botonesMl(o.dato.presentacionId),
        ),
      );
    },
  });

  // ------------------------------------------------ 4. la lista
  const cajaLote = h("div", { clase: "etiqueta-lote" });
  const titulo = h("h2");
  const imprimir = h("button", { type: "button", clase: "boton boton-primario chip-grande" });
  const vaciarLista = h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => cambiarLote([]) } }, "Vaciar lista");
  const ayudaImprimir = h("p", { clase: "campo-ayuda" });

  function agregar(r: RenglonLote) {
    if (totalLote(lote) >= MAX_LOTE) return avisar(`Máximo ${MAX_LOTE} etiquetas por impresión.`, "error");
    cambiarLote(agregarAlLote(lote, r));
    const d = datosDe(r);
    if (d) avisar(`Agregada: ${d.nombre} ${r.ml} ml`, "exito");
  }

  function cambiarLote(nuevo: RenglonLote[]) {
    lote = nuevo.filter((r) => r.cantidad > 0);
    guardarLote(lote);
    pintarLote();
    pintarPrevia();
  }

  function pintarLote() {
    const total = totalLote(lote);
    titulo.textContent = `Para imprimir (${total})`;
    imprimir.textContent = total === 1 ? "Imprimir 1 etiqueta" : `Imprimir ${total} etiquetas`;
    imprimir.disabled = total === 0;
    vaciarLista.hidden = total === 0;
    const t = tamanoEtiqueta(preferencias().tamano);
    ayudaImprimir.textContent = t.tienda
      ? "Se abre la ventana de imprimir con una página por etiqueta: elige la impresora de etiquetas y papel 2×1."
      : servicios.etiquetas.disponible()
        ? `Se mandan por Bluetooth a la impresora de ${t.nombre}. Para la de la tienda, elige "51 × 25 mm" en Ajustes.`
        : 'Para imprimir aquí elige "51 × 25 mm · impresora de la tienda" en Ajustes.';
    vaciar(
      cajaLote,
      lote.length
        ? h(
            "ul",
            { clase: "decant-lista" },
            lote.map((r, i) => {
              const d = datosDe(r);
              const cantidad = h("input", { type: "number", min: 0, max: MAX_LOTE, step: 1, inputmode: "numeric", value: String(r.cantidad), clase: "etiqueta-copias", "aria-label": "Cuántas" });
              const poner = (n: number) => {
                const resto = totalLote(lote) - r.cantidad;
                cambiarLote(lote.map((x, j) => (j === i ? { ...x, cantidad: Math.max(0, Math.min(Math.floor(n) || 0, MAX_LOTE - resto)) } : x)));
              };
              cantidad.addEventListener("change", () => poner(Number(cantidad.value)));
              const terminar = () => { editando = null; pintarLote(); pintarPrevia(); };
              return h(
                "li",
                { clase: "etiqueta-renglon" },
                h(
                  "div",
                  { clase: "decant-frasco-info" },
                  h("strong", null, d ? `${d.marca} ${d.nombre}` : "Perfume"),
                  h("span", { clase: "ac-detalle" }, d ? armarEtiqueta(d, { ...campos, ml: true }, fecha.value || hoy).detalle : ""),
                  d && editando !== r.presentacionId
                    ? h(
                        "button",
                        { type: "button", clase: "enlace-boton", al: { click: () => { editando = r.presentacionId; pintarLote(); } } },
                        "✎ Cambiar nombre en la etiqueta",
                      )
                    : null,
                  d && editando === r.presentacionId ? editorNombre(r.presentacionId, terminar) : null,
                ),
                h(
                  "div",
                  { clase: "etiqueta-cantidad" },
                  h("button", { type: "button", clase: "boton boton-fantasma boton-chico", "aria-label": "Una menos", al: { click: () => poner(r.cantidad - 1) } }, "−"),
                  cantidad,
                  h("button", { type: "button", clase: "boton boton-fantasma boton-chico", "aria-label": "Una más", al: { click: () => poner(r.cantidad + 1) } }, "+"),
                  h("button", { type: "button", clase: "boton boton-fantasma boton-chico", "aria-label": "Quitar", al: { click: () => poner(0) } }, "Quitar"),
                ),
              );
            }),
          )
        : h("p", { clase: "campo-ayuda" }, "Vacía. Toca + 5 ml o + 10 ml en los sugeridos o busca un perfume."),
    );
  }

  imprimir.addEventListener("click", () =>
    void conBotonOcupado(imprimir, "Preparando…", async () => {
      const textos = etiquetasDelLote(lote, datosDe, campos, fecha.value || hoy);
      const t = tamanoEtiqueta(preferencias().tamano);
      try {
        if (t.tienda) {
          await imprimirLote(textos, t);
          return;
        }
        if (!servicios.etiquetas.disponible()) {
          avisar('Elige "51 × 25 mm · impresora de la tienda" en Ajustes.', "error");
          return;
        }
        if (!servicios.etiquetas.conectada()) await servicios.etiquetas.conectar();
        for (const x of textos) await imprimirEtiqueta(x);
        avisar(`${textos.length} etiquetas enviadas.`, "exito");
      } catch (e) {
        if ((e as { name?: string }).name !== "NotFoundError") avisar(mensajeDe(e), "error");
      }
    }),
  );

  pintarCampos();
  pintarSugeridos();
  pintarLote();
  pintarPrevia();

  return h(
    "div",
    { clase: "etiquetas-lote" },
    h(
      "section",
      { clase: "panel panel-angosto" },
      h("h2", null, "¿Qué lleva la etiqueta?"),
      chipsCampos,
      campoFecha,
      previa,
      h("p", { clase: "campo-ayuda" }, "Lo que elijas aquí también sale en la etiqueta al vender un decant."),
    ),
    h(
      "section",
      { clase: "panel panel-angosto" },
      h("h2", null, "Sugeridos: lo que tienes"),
      h("p", { clase: "campo-ayuda" }, "Primero los frascos abiertos para decants, luego los perfumes con existencia."),
      cajaSugeridos,
      h("h3", { clase: "etiqueta-subtitulo" }, "Otro perfume"),
      buscador.elemento,
      elegidoCaja,
    ),
    h("section", { clase: "panel panel-angosto" }, titulo, cajaLote, h("div", { clase: "etiqueta-acciones" }, imprimir, vaciarLista), ayudaImprimir),
  );
}
