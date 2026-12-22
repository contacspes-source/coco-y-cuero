/**
 * Etiquetas → Imprimir (módulo #/etiquetas): buscar las que necesitas e imprimirlas juntas.
 *
 * Una sola pantalla, sin bajar:
 *   - Arriba buscas (marca o nombre). Sin escribir nada salen tus frascos
 *     abiertos; con los chips ves lo que tienes en existencia o todo.
 *   - En cada perfume tocas "5 ml" o "10 ml": se suma 1 a la lista.
 *     Tocar otra vez suma otra. "＄ Precios" es la etiqueta con el precio
 *     de cada tamaño de decant; "Precios de cada uno" pone una de
 *     cada perfume que estás viendo. "🏷 Botella" es la de la botella
 *     sellada (precio del frasco); "Botellas en existencia" pone una por
 *     cada pieza que tienes.
 *     "Aa Solo nombre" lleva nada más el nombre del perfume.
 *   - A la derecha (en el teléfono, abajo) está la lista con − / + y el
 *     botón Imprimir. La lista se recuerda en este aparato.
 *   - "Qué lleva la etiqueta" está plegado: campos, fecha y los logos de
 *     marca (opcional; los subes una vez por marca).
 */
import type { Perfume } from "../../../compartido/tipos";
import { diaMexico, frascoAbierto, precioDecant, tamanosActivos } from "../../negocio/decants";
import { mensajeDe } from "../../negocio/errores";
import { CLASES, contarClases, esDeClase, esTester, type ClasePerfume } from "../../negocio/tester";
import {
  MAX_LOTE,
  ML_BOTELLA,
  ML_NOMBRE,
  ML_PRECIOS,
  NOMBRES_CAMPOS,
  MAX_NOMBRE_ETIQUETA,
  agregarAlLote,
  armarEtiqueta,
  coincide,
  etiquetasDelLote,
  mismaCantidad,
  precioDeBotella,
  preciosParaEtiqueta,
  tamanoEtiqueta,
  totalLote,
  type CamposEtiqueta,
  type DatosDeEtiqueta,
  type RenglonLote,
} from "../../negocio/etiquetas";
import {
  cargarLogosDeMarca,
  dibujarEtiqueta,
  guardarLogoDeMarca,
  guardarNombreDeEtiqueta,
  guardarPreferencias,
  imagenesListas,
  imprimirEtiqueta,
  imprimirLote,
  logoDeMarca,
  logoListoParaDibujar,
  logoSubido,
  nombreDeEtiqueta,
  preferencias,
  prepararLogoDeMarca,
  quitarLogoDeMarca,
} from "../etiqueta";
import { estado, servicios } from "../estado";
import { avisar, confirmar, conBotonOcupado, h, vaciar } from "../ui";
import { miniatura } from "./catalogo";
import "../../etiquetas.css";

const CLAVE_LOTE = "cyc-etiquetas-lote";
const MAX_TARJETAS = 60;

function leerLote(): RenglonLote[] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE_LOTE) ?? "[]") as RenglonLote[];
    return Array.isArray(x) ? x.filter((r) => Number.isInteger(r.presentacionId) && (r.ml > 0 || r.ml === ML_PRECIOS || r.ml === ML_BOTELLA || r.ml === ML_NOMBRE) && r.cantidad > 0) : [];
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
function buscar(presentacionId: number): { p: Perfume; precio: number; ml: number; existencia: number | null } | null {
  for (const p of estado.perfumes) {
    const pr = p.presentaciones.find((x) => x.id === presentacionId);
    if (pr) return { p, precio: pr.precioVenta, ml: pr.ml, existencia: pr.existencia ?? null };
  }
  return null;
}

/** Tamaños de decant que vendes (5 y 10 ml si no hay ajustes). */
function tamanosDecant(): number[] {
  const t = tamanosActivos(estado.decants).map((x) => x.ml);
  return t.length ? t : [5, 10];
}

/** Lo que va impreso para ese renglón (con el precio del decant de ese tamaño). */
function datosDe(r: { presentacionId: number; ml: number }): DatosDeEtiqueta | null {
  const x = buscar(r.presentacionId);
  if (!x) return null;
  if (r.ml === ML_NOMBRE) return { nombre: nombreDeEtiqueta(x.p.id, x.p.nombre), ml: x.ml, soloNombre: true };
  if (r.ml === ML_BOTELLA) {
    // botella sellada: el precio del frasco completo
    return {
      nombre: nombreDeEtiqueta(x.p.id, x.p.nombre),
      marca: x.p.marca,
      ml: x.ml,
      logoMarca: logoDeMarca(x.p.marca),
      precios: precioDeBotella(x.ml, x.precio, x.p.tipo, esTester(x.p.nombre)),
    };
  }
  if (r.ml === ML_PRECIOS) {
    // etiqueta de precios: un precio por cada tamaño de decant (sale del precio de la botella)
    const fuente = { perfumeId: x.p.id, precio: x.precio, ml: x.ml };
    const decants = tamanosDecant().map((ml) => ({ ml, precio: precioDecant(estado.decants, fuente, ml).precio }));
    return {
      nombre: nombreDeEtiqueta(x.p.id, x.p.nombre),
      marca: x.p.marca,
      tipo: x.p.tipo,
      ml: x.ml,
      logoMarca: logoDeMarca(x.p.marca),
      precios: preciosParaEtiqueta(decants),
    };
  }
  const { precio } = precioDecant(estado.decants, { perfumeId: x.p.id, precio: x.precio, ml: x.ml }, r.ml);
  return { nombre: nombreDeEtiqueta(x.p.id, x.p.nombre), marca: x.p.marca, tipo: x.p.tipo, ml: r.ml, precio, logoMarca: logoDeMarca(x.p.marca) };
}

/** Desde otra pestaña (p. ej. Mi colección): agrega a la lista para imprimir. */
export function agregarALaLista(r: RenglonLote): boolean {
  const lote = leerLote();
  if (totalLote(lote) + r.cantidad > MAX_LOTE) return false;
  guardarLote(agregarAlLote(lote, r));
  return true;
}

const EJEMPLO: DatosDeEtiqueta = { nombre: "Khamrah", marca: "Lattafa", tipo: "EDP", ml: 5, precio: 95 };

type Filtro = "abiertos" | "existencia" | "todos";

interface Opcion {
  presentacionId: number;
  p: Perfume;
  ml: number;
  /** precio de la botella (0 = sin precio: no hay etiqueta de precios) */
  precio: number;
  /** "Frasco abierto · quedan 62 ml", "3 en existencia" */
  motivo: string;
  abierto: boolean;
  existencia: number;
}

export function seccionEtiquetasLote(): HTMLElement {
  // renglones de perfumes que ya no están en el catálogo se quitan solos
  let lote = leerLote().filter((r) => buscar(r.presentacionId));
  let campos: CamposEtiqueta = preferencias().campos;
  const hoy = diaMexico(new Date());
  const fecha = h("input", { type: "date", value: hoy, "aria-label": "Fecha que se imprime" });
  const tamanos = tamanosDecant;

  // ================================================== buscar
  const opciones = (): Opcion[] => {
    const r: Opcion[] = [];
    for (const p of estado.perfumes) {
      for (const pr of p.presentaciones) {
        const f = frascoAbierto(estado.decants, pr.id);
        const existencia = pr.existencia ?? 0;
        r.push({
          presentacionId: pr.id,
          p,
          ml: pr.ml,
          precio: pr.precioVenta,
          abierto: !!f,
          existencia,
          motivo: f ? (f.sinMedir ? "Frasco abierto" : `Frasco abierto · quedan ${Math.round(f.mlRestante)} ml`) : existencia > 0 ? `${existencia} en existencia · ${pr.ml} ml` : `${pr.ml} ml`,
        });
      }
    }
    // abiertos primero, luego con existencia, luego lo demás; por nombre
    const peso = (o: Opcion) => (o.abierto ? 0 : o.existencia > 0 ? 1 : 2);
    return r.sort((a, b) => peso(a) - peso(b) || `${a.p.marca} ${a.p.nombre}`.localeCompare(`${b.p.marca} ${b.p.nombre}`, "es"));
  };
  const cuantosAbiertos = () => estado.decants.frascos.length;
  let clase: ClasePerfume = "todos";
  let filtro: Filtro = cuantosAbiertos() ? "abiertos" : "existencia";

  const caja = h("input", {
    type: "search",
    clase: "etq-buscar",
    placeholder: "Buscar perfume: khamrah, lattafa, 9pm…",
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: false,
    "aria-label": "Buscar perfume",
  });
  const clases = h("div", { clase: "pestanas pestanas-chicas etq-clases", role: "tablist", "aria-label": "Normales o tester" });
  const chips = h("div", { clase: "etq-filtros", role: "tablist", "aria-label": "Qué perfumes ver" });
  const rejilla = h("div", { clase: "etq-rejilla" });
  caja.addEventListener("input", pintarRejilla);

  function pintarClases() {
    const cuantos = contarClases(estado.perfumes.flatMap((p) => p.presentaciones.map(() => p.nombre)));
    vaciar(
      clases,
      ...(Object.entries(CLASES) as [ClasePerfume, string][]).map(([v, t]) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": String(clase === v),
            clase: `pestana${clase === v ? " activa" : ""}`,
            al: {
              click: () => {
                clase = v;
                // son pocos y casi siempre sellados: se ven todos de una vez
                if (v === "tester") filtro = "todos";
                pintarClases();
                pintarChips();
                pintarRejilla();
              },
            },
          },
          `${t} (${cuantos[v]})`,
        ),
      ),
    );
  }

  function pintarChips() {
    const abiertos = opciones().filter((o) => o.abierto && esDeClase(o.p.nombre, clase));
    const nombres: [Filtro, string][] = [
      ["abiertos", `Frascos abiertos (${abiertos.length})`],
      ["existencia", "Con existencia"],
      ["todos", "Todos"],
    ];
    vaciar(
      chips,
      ...nombres.map(([f, t]) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": String(filtro === f),
            clase: `chip-forma${filtro === f ? " elegida" : ""}`,
            al: { click: () => { filtro = f; caja.value = ""; pintarChips(); pintarRejilla(); } },
          },
          t,
        ),
      ),
      ...(abiertos.length > 1
        ? [h(
            "button",
            {
              type: "button",
              clase: "boton boton-fantasma boton-chico etq-todos",
              title: "Una etiqueta de cada tamaño de cada frasco abierto",
              al: {
                click: () => {
                  let nuevo = lote;
                  for (const o of abiertos) for (const ml of tamanos()) nuevo = agregarAlLote(nuevo, { presentacionId: o.presentacionId, ml, cantidad: 1 });
                  cambiarLote(nuevo);
                  avisar(`Agregadas ${abiertos.length * tamanos().length} etiquetas de los frascos abiertos.`, "exito");
                },
              },
            },
            "＋ 1 de cada abierto",
          )]
        : []),
    );
  }

  function pintarRejilla() {
    const texto = caja.value.trim();
    const todas = opciones().filter((o) => esDeClase(o.p.nombre, clase));
    const lista = texto
      ? todas.filter((o) => coincide(texto, o.p.marca, o.p.nombre, nombreDeEtiqueta(o.p.id, o.p.nombre), esTester(o.p.nombre) ? "tester" : null))
      : todas.filter((o) => (filtro === "abiertos" ? o.abierto : filtro === "existencia" ? o.abierto || o.existencia > 0 : true));
    chips.classList.toggle("tenue", !!texto);
    const conPrecio = lista.filter((o) => o.precio > 0);
    const selladas = lista.filter((o) => o.precio > 0 && o.existencia > 0);
    const piezas = selladas.reduce((s, o) => s + o.existencia, 0);
    const visibles = lista.slice(0, MAX_TARJETAS);
    const tarjetas = visibles.map((o) => {
      const enLista = lote.filter((r) => r.presentacionId === o.presentacionId).reduce((s, r) => s + r.cantidad, 0);
      return h(
        "article",
        { clase: `etq-tarjeta${enLista ? " en-lista" : ""}` },
        enLista ? h("span", { clase: "rapida-cuenta", "aria-label": `${enLista} en la lista` }, `×${enLista}`) : null,
        h(
          "div",
          { clase: "etq-cabeza" },
          miniatura(o.p.imagenUrl, "", "etq-foto"),
          h(
            "div",
            { clase: "rapida-nombre" },
            h("span", { clase: "rapida-marca" }, o.p.marca),
            h("strong", null, nombreDeEtiqueta(o.p.id, o.p.nombre)),
            h("span", { clase: `ac-detalle${o.abierto ? " etq-abierto" : ""}` }, esTester(o.p.nombre) ? h("span", { clase: "chip-tester" }, "Tester") : null, o.motivo),
          ),
        ),
        h(
          "div",
          { clase: "etq-tams" },
          ...tamanos().map((ml) => {
            const ya = lote.find((r) => r.presentacionId === o.presentacionId && r.ml === ml)?.cantidad ?? 0;
            return h(
              "button",
              {
                type: "button",
                clase: `rapida-tam etq-tam${ya ? " elegida" : ""}`,
                "aria-label": `Agregar etiqueta de ${o.p.nombre} ${ml} ml`,
                al: { click: () => agregar({ presentacionId: o.presentacionId, ml, cantidad: 1 }) },
              },
              h("span", { clase: "rapida-tam-ml" }, `${ml} ml`),
              ya ? h("span", { clase: "rapida-tam-precio" }, `${ya} en lista`) : null,
            );
          }),
          ...(o.precio > 0 ? [botonPrecios(o), botonBotella(o)] : []),
          botonNombre(o),
        ),
      );
    });
    const vacio = clase === "tester"
      ? `${texto ? `Ningún tester con «${texto}»` : "Aquí no hay ningún tester"}. Se agregan en Inventario → Precios con «＋ Tester».`
      : texto
      ? `Nada con «${texto}». Revisa cómo se escribe o búscalo por la marca.`
      : filtro === "abiertos"
        ? "No hay frascos abiertos. Busca arriba o toca «Con existencia»."
        : "Nada por aquí. Busca arriba el perfume.";
    // "una etiqueta de cada perfume, con sus precios": todos los que estás viendo de un toque
    const barraPrecios =
      lista.length > 1 || selladas.length
        ? h(
            "div",
            { clase: "etq-precios-todos" },
            h("span", null, lista.length === 1 ? "1 perfume aquí" : `${lista.length} perfumes aquí`),
            h(
              "button",
              {
                type: "button",
                clase: "boton boton-fantasma boton-chico",
                title: "Una etiqueta con solo el nombre de cada perfume que ves",
                al: {
                  click: () => {
                    // un perfume con varios tamaños lleva una sola etiqueta de nombre
                    const unicos = [...new Map(lista.map((o) => [o.p.id, o])).values()];
                    let nuevo = lote;
                    for (const o of unicos) nuevo = agregarAlLote(nuevo, { presentacionId: o.presentacionId, ml: ML_NOMBRE, cantidad: 1 });
                    const agregadas = totalLote(nuevo) - totalLote(lote);
                    cambiarLote(nuevo);
                    avisar(
                      agregadas < unicos.length
                        ? `Agregadas ${agregadas} etiquetas de nombre: ya no caben más (máximo ${MAX_LOTE} por impresión).`
                        : `Agregadas ${agregadas} etiquetas con solo el nombre, una de cada perfume.`,
                      agregadas < unicos.length ? "info" : "exito",
                    );
                  },
                },
              },
              "Aa Nombre de cada uno",
            ),
            h(
              "button",
              {
                type: "button",
                clase: "boton boton-fantasma boton-chico",
                title: "Una etiqueta con los precios de los decants de cada perfume que ves",
                al: {
                  click: () => {
                    let nuevo = lote;
                    for (const o of conPrecio) nuevo = agregarAlLote(nuevo, { presentacionId: o.presentacionId, ml: ML_PRECIOS, cantidad: 1 });
                    const agregadas = totalLote(nuevo) - totalLote(lote);
                    cambiarLote(nuevo);
                    avisar(
                      agregadas < conPrecio.length
                        ? `Agregadas ${agregadas} etiquetas de precios: ya no caben más (máximo ${MAX_LOTE} por impresión).`
                        : `Agregadas ${agregadas} etiquetas de precios, una de cada perfume.`,
                      agregadas < conPrecio.length ? "info" : "exito",
                    );
                  },
                },
              },
              "＄ Precios de cada uno",
            ),
            selladas.length
              ? h(
                  "button",
                  {
                    type: "button",
                    clase: "boton boton-fantasma boton-chico",
                    title: "Una etiqueta de botella por cada pieza sellada que tienes en existencia",
                    al: {
                      click: () => {
                        let nuevo = lote;
                        for (const o of selladas) nuevo = agregarAlLote(nuevo, { presentacionId: o.presentacionId, ml: ML_BOTELLA, cantidad: o.existencia });
                        const agregadas = totalLote(nuevo) - totalLote(lote);
                        cambiarLote(nuevo);
                        avisar(
                          agregadas < piezas
                            ? `Agregadas ${agregadas} etiquetas de botella: ya no caben más (máximo ${MAX_LOTE} por impresión).`
                            : `Agregadas ${agregadas} etiquetas de botella, una por pieza en existencia.`,
                          agregadas < piezas ? "info" : "exito",
                        );
                      },
                    },
                  },
                  `🏷 Botellas en existencia (${piezas})`,
                )
              : null,
          )
        : null;
    vaciar(
      rejilla,
      ...(barraPrecios ? [barraPrecios] : []),
      ...(tarjetas.length ? tarjetas : [h("p", { clase: "campo-ayuda rapida-vacio" }, vacio)]),
      ...(lista.length > MAX_TARJETAS ? [h("p", { clase: "campo-ayuda rapida-vacio" }, `Y ${lista.length - MAX_TARJETAS} más: escribe para encontrar el tuyo.`)] : []),
    );
  }

  /** En la tarjeta: la etiqueta con los precios de los decants de ese perfume. */
  function botonPrecios(o: Opcion): HTMLElement {
    const ya = lote.find((r) => r.presentacionId === o.presentacionId && r.ml === ML_PRECIOS)?.cantidad ?? 0;
    return h(
      "button",
      {
        type: "button",
        clase: `rapida-tam etq-tam etq-tam-precios${ya ? " elegida" : ""}`,
        title: "Etiqueta con el precio de cada decant (5 ml, 10 ml…)",
        "aria-label": `Agregar etiqueta de precios de ${o.p.nombre}`,
        al: { click: () => agregar({ presentacionId: o.presentacionId, ml: ML_PRECIOS, cantidad: 1 }) },
      },
      h("span", { clase: "rapida-tam-ml" }, "＄ Precios"),
      ya ? h("span", { clase: "rapida-tam-precio" }, `${ya} en lista`) : null,
    );
  }

  /** En la tarjeta: la etiqueta con nada más el nombre. */
  function botonNombre(o: Opcion): HTMLElement {
    const ya = lote.find((r) => r.presentacionId === o.presentacionId && r.ml === ML_NOMBRE)?.cantidad ?? 0;
    return h(
      "button",
      {
        type: "button",
        clase: `rapida-tam etq-tam etq-tam-precios etq-tam-nombre${ya ? " elegida" : ""}`,
        title: "Etiqueta con solo el nombre del perfume",
        "aria-label": `Agregar etiqueta con solo el nombre de ${o.p.nombre}`,
        al: { click: () => agregar({ presentacionId: o.presentacionId, ml: ML_NOMBRE, cantidad: 1 }) },
      },
      h("span", { clase: "rapida-tam-ml" }, "Aa Solo nombre"),
      ya ? h("span", { clase: "rapida-tam-precio" }, `${ya} en lista`) : null,
    );
  }

  /** En la tarjeta: etiqueta de la botella sellada (precio del frasco). */
  function botonBotella(o: Opcion): HTMLElement {
    const ya = lote.find((r) => r.presentacionId === o.presentacionId && r.ml === ML_BOTELLA)?.cantidad ?? 0;
    return h(
      "button",
      {
        type: "button",
        clase: `rapida-tam etq-tam etq-tam-precios${ya ? " elegida" : ""}`,
        title: `Etiqueta de la botella sellada de ${o.ml} ml con su precio`,
        "aria-label": `Agregar etiqueta de botella de ${o.p.nombre}`,
        al: { click: () => agregar({ presentacionId: o.presentacionId, ml: ML_BOTELLA, cantidad: 1 }) },
      },
      h("span", { clase: "rapida-tam-ml" }, "🏷 Botella"),
      ya ? h("span", { clase: "rapida-tam-precio" }, `${ya} en lista`) : null,
    );
  }

  // ================================================== la lista
  const listaUl = h("ul", { clase: "etq-renglones" });
  const cuenta = h("strong", { clase: "etq-cuenta" });
  const imprimir = h("button", { type: "button", clase: "boton boton-primario etq-imprimir" });
  const vaciarLista = h(
    "button",
    {
      type: "button",
      clase: "enlace",
      al: {
        click: async () => {
          if (totalLote(lote) > 3 && !(await confirmar({ titulo: "¿Vaciar la lista?", texto: `Se quitan las ${totalLote(lote)} etiquetas.`, aceptar: "Vaciar" }))) return;
          cambiarLote([]);
        },
      },
    },
    "Vaciar",
  );
  const ayudaImprimir = h("p", { clase: "campo-ayuda etq-ayuda" });
  // "10 de cada una": la misma cantidad a todas de un golpe
  const otraCantidad = h("input", { type: "number", min: 1, max: MAX_LOTE, step: 1, inputmode: "numeric", placeholder: "#", clase: "etq-n etq-todas-n", "aria-label": "Cuántas de cada una" });
  const ponerATodas = (n: number) => {
    if (!lote.length || !(n > 0)) return;
    const r = mismaCantidad(lote, n);
    cambiarLote(r.lote);
    otraCantidad.value = "";
    avisar(
      r.cantidad < Math.floor(n)
        ? `No caben ${Math.floor(n)} de cada una (máximo ${MAX_LOTE} por impresión): quedaron ${r.cantidad} de cada una.`
        : `${r.cantidad} de cada una · ${totalLote(lote)} etiquetas.`,
      r.cantidad < Math.floor(n) ? "info" : "exito",
    );
  };
  otraCantidad.addEventListener("keydown", (e) => { if (e.key === "Enter") ponerATodas(Number(otraCantidad.value)); });
  otraCantidad.addEventListener("change", () => ponerATodas(Number(otraCantidad.value)));
  const filaTodas = h(
    "div",
    { clase: "etq-todas", role: "group", "aria-label": "La misma cantidad para todas" },
    h("span", null, "De cada una:"),
    ...[1, 5, 10].map((n) => h("button", { type: "button", clase: "chip-forma etq-todas-chip", al: { click: () => ponerATodas(n) } }, String(n))),
    otraCantidad,
  );
  // en el teléfono la lista va plegada (solo total e Imprimir) para que se vean los perfumes
  const verLista = h("button", { type: "button", clase: "enlace etq-ver-lista", "aria-expanded": "false" });
  verLista.addEventListener("click", () => {
    const abierta = lado.classList.toggle("abierta");
    verLista.setAttribute("aria-expanded", String(abierta));
    pintarLista();
  });
  const previa = h("div", { clase: "etiqueta-previa etiqueta-previa-tienda etq-previa" });
  let editando: number | null = null;
  /** el ejemplo muestra la última que tocaste */
  let ultimo: { presentacionId: number; ml: number } | null = null;

  function agregar(r: RenglonLote) {
    if (totalLote(lote) >= MAX_LOTE) return avisar(`Máximo ${MAX_LOTE} etiquetas por impresión.`, "error");
    ultimo = { presentacionId: r.presentacionId, ml: r.ml };
    cambiarLote(agregarAlLote(lote, r));
  }

  function cambiarLote(nuevo: RenglonLote[]) {
    lote = nuevo.filter((r) => r.cantidad > 0);
    guardarLote(lote);
    pintarLista();
    pintarRejilla();
    pintarPrevia();
    pintarLogos();
  }

  function pintarLista() {
    const total = totalLote(lote);
    cuenta.textContent = total === 1 ? "1 etiqueta" : `${total} etiquetas`;
    imprimir.textContent = total === 0 ? "Imprimir" : total === 1 ? "Imprimir 1 etiqueta" : `Imprimir ${total} etiquetas`;
    imprimir.disabled = total === 0;
    vaciarLista.hidden = total === 0;
    filaTodas.hidden = lote.length === 0;
    verLista.textContent = lado.classList.contains("abierta") ? "Ocultar lista ▾" : `Ver lista (${lote.length}) ▴`;
    lado.classList.toggle("vacio", total === 0);
    const t = tamanoEtiqueta(preferencias().tamano);
    ayudaImprimir.textContent = t.tienda
      ? "Se abre la ventana de imprimir: elige la impresora de etiquetas y papel 2×1."
      : servicios.etiquetas.disponible()
        ? `Se mandan por Bluetooth (${t.nombre}). Para la de la tienda elige "51 × 25 mm" en Ajustes de impresora.`
        : 'Para imprimir aquí elige "51 × 25 mm · impresora de la tienda" en Ajustes de impresora.';
    vaciar(
      listaUl,
      ...(lote.length
        ? lote.map((r, i) => {
            const d = datosDe(r);
            const poner = (n: number) => {
              const resto = totalLote(lote) - r.cantidad;
              cambiarLote(lote.map((x, j) => (j === i ? { ...x, cantidad: Math.max(0, Math.min(Math.floor(n) || 0, MAX_LOTE - resto)) } : x)));
            };
            const nombre = h(
              "button",
              {
                type: "button",
                clase: "etq-renglon-nombre",
                title: "Cambiar el nombre que sale en la etiqueta",
                al: { click: () => { editando = editando === r.presentacionId ? null : r.presentacionId; ultimo = { presentacionId: r.presentacionId, ml: r.ml }; pintarLista(); pintarPrevia(); } },
              },
              h("strong", null, d?.nombre ?? "Perfume"),
              r.ml === ML_NOMBRE ? " · solo nombre" : r.ml === ML_PRECIOS ? " · precios" : r.ml === ML_BOTELLA ? esTester(buscar(r.presentacionId)?.p.nombre ?? "") ? " · tester" : " · botella" : ` ${r.ml} ml`,
              h("span", { clase: "etq-lapiz", "aria-hidden": "true" }, " ✎"),
            );
            return h(
              "li",
              null,
              h(
                "div",
                { clase: "etq-renglon" },
                nombre,
                h(
                  "div",
                  { clase: "etq-cantidad" },
                  h("button", { type: "button", clase: "rapida-quitar", "aria-label": "Una menos", al: { click: () => poner(r.cantidad - 1) } }, "−"),
                  cantidadEditable(r.cantidad, poner, d?.nombre ?? "Perfume", r.ml === ML_NOMBRE ? "solo nombre" : r.ml === ML_PRECIOS ? "precios" : r.ml === ML_BOTELLA ? "botella" : `${r.ml} ml`),
                  h("button", { type: "button", clase: "rapida-quitar", "aria-label": "Una más", al: { click: () => poner(r.cantidad + 1) } }, "+"),
                ),
              ),
              d && editando === r.presentacionId ? editorNombre(r.presentacionId, () => { editando = null; pintarLista(); pintarRejilla(); pintarPrevia(); }) : null,
            );
          })
        : [h("li", { clase: "rapida-ticket-vacio" }, "Toca 5 ml o 10 ml en un perfume para agregar su etiqueta, ＄ Precios para la de precios o Aa Solo nombre si quieres nada más el nombre.")]),
    );
  }

  /** Cuántas: se puede escribir el número (o usar − y +). */
  function cantidadEditable(n: number, poner: (n: number) => void, nombre: string, cual: string): HTMLInputElement {
    const entrada = h("input", { type: "number", min: 0, max: MAX_LOTE, step: 1, inputmode: "numeric", value: String(n), clase: "etq-n", "aria-label": `Cuántas etiquetas de ${nombre} ${cual}` });
    entrada.addEventListener("focus", () => entrada.select());
    entrada.addEventListener("change", () => poner(Number(entrada.value)));
    entrada.addEventListener("keydown", (e) => { if (e.key === "Enter") entrada.blur(); });
    return entrada;
  }

  /** Cambiar el nombre que sale impreso de ese perfume. */
  function editorNombre(presentacionId: number, alTerminar: () => void): HTMLElement {
    const x = buscar(presentacionId)!;
    const actual = nombreDeEtiqueta(x.p.id, x.p.nombre);
    const entrada = h("input", { type: "text", value: actual, maxlength: MAX_NOMBRE_ETIQUETA, "aria-label": "Nombre en la etiqueta", clase: "etiqueta-nombre-entrada" });
    const guardar = () => void guardarNombreDeEtiqueta(x.p.id, x.p.nombre, entrada.value).then(alTerminar, (e) => avisar(mensajeDe(e), "error"));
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
      h("button", { type: "button", clase: "boton boton-fantasma boton-chico", title: `Volver a "${x.p.nombre}"`, al: { click: () => { entrada.value = ""; guardar(); } } }, "Como en el catálogo"),
    );
  }

  function pintarPrevia() {
    const elegido = ultimo && lote.some((r) => r.presentacionId === ultimo!.presentacionId && r.ml === ultimo!.ml) ? datosDe(ultimo) : null;
    const primero = elegido ?? lote.map(datosDe).find(Boolean) ?? EJEMPLO;
    const texto = armarEtiqueta(primero, campos, fecha.value || hoy);
    const dibujar = () => previa.replaceChildren(dibujarEtiqueta(texto, tamanoEtiqueta(preferencias().tamano), 3));
    dibujar();
    if (texto.logo || texto.logoMarca) void imagenesListas([texto]).then(dibujar);
  }
  fecha.addEventListener("change", pintarPrevia);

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
          avisar('Elige "51 × 25 mm · impresora de la tienda" en Ajustes de impresora.', "error");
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

  // ================================================== qué lleva (plegado)
  const chipsCampos = h("div", { clase: "chips-forma etiqueta-campos", role: "group", "aria-label": "Qué lleva la etiqueta" });
  const campoFecha = h("label", { clase: "etq-fecha" }, "Fecha que se imprime ", fecha);
  const cajaLogos = h("div", { clase: "etq-logos" });

  function pintarCampos() {
    vaciar(
      chipsCampos,
      h("span", { clase: "chip-forma elegida chip-fijo", title: "El nombre siempre va" }, "Nombre"),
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
                pintarLogos();
              },
            },
          },
          c.nombre,
        ),
      ),
    );
    campoFecha.hidden = !campos.fecha;
  }

  /** Logos de las marcas de tu lista: subirlos una vez, cambiarlos o quitarlos. */
  function pintarLogos() {
    cajaLogos.hidden = !campos.logoMarca;
    if (!campos.logoMarca) return vaciar(cajaLogos);
    const marcas = [...new Set(lote.map((r) => buscar(r.presentacionId)?.p.marca).filter((m): m is string => !!m?.trim()))].sort((a, b) => a.localeCompare(b, "es"));
    vaciar(
      cajaLogos,
      h("p", { clase: "venta-etiqueta" }, "Logos de marca"),
      h(
        "p",
        { clase: "campo-ayuda" },
        "Se usan los mismos logos del filtro de marcas de la tienda. Si una marca no tiene, sale su nombre en mayúsculas; ahí puedes subir uno (PNG o JPG, en negro sobre fondo blanco o transparente).",
      ),
      marcas.length
        ? h(
            "ul",
            { clase: "etq-logos-lista" },
            marcas.map((m) => {
              const subido = logoSubido(m);
              const url = logoDeMarca(m);
              const archivo = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true });
              const subir = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => archivo.click() } }, subido ? "Cambiar" : "Subir logo");
              archivo.addEventListener("change", () => {
                const f = archivo.files?.[0];
                if (!f) return;
                void conBotonOcupado(subir, "Subiendo…", async () => {
                  try {
                    const { png } = await prepararLogoDeMarca(f);
                    await guardarLogoDeMarca(m, png);
                    avisar(`Logo de ${m} guardado.`, "exito");
                    pintarLogos();
                    pintarPrevia();
                  } catch (e) {
                    avisar(mensajeDe(e), "error");
                  }
                });
              });
              const quitar = subido
                ? h(
                    "button",
                    {
                      type: "button",
                      clase: "enlace",
                      al: {
                        click: async () => {
                          if (!(await confirmar({ titulo: `¿Quitar el logo de ${m}?`, texto: "Se usará el de la tienda (si hay) o el nombre de la marca en letras.", aceptar: "Quitar" }))) return;
                          try {
                            await quitarLogoDeMarca(m);
                            pintarLogos();
                            pintarPrevia();
                          } catch (e) {
                            avisar(mensajeDe(e), "error");
                          }
                        },
                      },
                    },
                    "Quitar",
                  )
                : null;
              return h(
                "li",
                null,
                h("span", { clase: "etq-logo-marca" }, m),
                vistaLogo(url, m),
                h("span", { clase: "etq-logo-acciones" }, subir, quitar, archivo),
              );
            }),
          )
        : h("p", { clase: "campo-ayuda" }, "Agrega etiquetas a la lista y aquí salen sus marcas."),
    );
  }

  /** El logo como saldrá (en negro); si esa marca no tiene, su nombre en letras. */
  function vistaLogo(url: string | null, marca: string): HTMLElement {
    const caja = h("span", { clase: "etq-logo-sin", title: "Sin logo: sale el nombre" }, marca.toUpperCase());
    if (url) {
      void logoListoParaDibujar(url).then((img) => {
        if (!img) return;
        const c = h("canvas", { width: 192, height: 64, clase: "etq-logo-img", "aria-label": `Logo de ${marca}` });
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 192, 64);
        const k = Math.min(56 / img.height, 184 / img.width);
        ctx.drawImage(img, (192 - img.width * k) / 2, (64 - img.height * k) / 2, img.width * k, img.height * k);
        caja.replaceWith(c);
      });
    }
    return caja;
  }

  const opcionesEtiqueta = h(
    "details",
    { clase: "etq-opciones" },
    h("summary", null, "Qué lleva la etiqueta"),
    chipsCampos,
    campoFecha,
    cajaLogos,
    h("p", { clase: "campo-ayuda" }, "Lo que elijas aquí también sale en la etiqueta al vender un decant."),
  );

  // ================================================== armar
  const lado: HTMLElement = h(
    "aside",
    { clase: "panel rapida-ticket etq-lado", "aria-label": "Etiquetas para imprimir" },
    h("div", { clase: "rapida-ticket-cabeza" }, h("h2", null, "Para imprimir"), verLista, vaciarLista),
    filaTodas,
    listaUl,
    previa,
    h("div", { clase: "etq-total" }, cuenta, imprimir),
    ayudaImprimir,
    opcionesEtiqueta,
  );

  pintarCampos();
  pintarClases();
  pintarChips();
  pintarLista();
  pintarRejilla();
  pintarPrevia();
  pintarLogos();
  // los logos de marca pueden llegar después: se vuelven a pintar
  void cargarLogosDeMarca().then(() => { pintarPrevia(); pintarLogos(); });

  return h(
    "div",
    { clase: "rapida etq" },
    h("section", { clase: "rapida-perfumes" }, h("div", { clase: "rapida-barra etq-barra" }, caja), clases, chips, rejilla),
    lado,
  );
}
