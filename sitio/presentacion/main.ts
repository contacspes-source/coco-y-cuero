/**
 * Pantalla del sitio público: pinta controles y tarjetas y traduce
 * clics a cambios de filtros. Las reglas viven en ../negocio.
 */
import "../estilos.css";
import { abrirConFoto, cerrarConFoto, animarEntrada, escucharToques, revelarAlBajar } from "./movimiento";
import { h, vaciar } from "../../compartido/dom";
import { SUPABASE_URL } from "../../compartido/config";
import { nombresDeEnlace, perfumeDeRuta, rutaDePerfume, urlDeFoto, urlDirectaDeFoto, usarFotosPorNuestroDominio } from "../../compartido/texto";
import type { ClaveCategoria, PerfumePublico } from "../../compartido/tipos";
import {
  CATEGORIAS,
  CONCENTRACIONES,
  PRESENTACIONES,
  RANGOS_PRECIO,
  TIPO_LARGO,
  claveDeTipo,
  marcasDe,
  GENEROS,
  SIN_FILTROS,
  conFamilias,
  conteos,
  escribirFiltros,
  esEstuche,
  filtrar,
  hayFiltros,
  letreroExistencia,
  leerFiltros,
  mensajeWhatsApp,
  precioDesde,
  preciosDecant,
  mensajeWhatsAppDecant,
  hayDecantListo,
  sabeDecants,
  conPerfume,
  leerPerfumeAbierto,
  filtrosActivos,
  quitarFiltro,
  sugerenciasDeBusqueda,
  POR_PAGINA,
  opcionesDeFamilia,
  porPartes,
  textoVerMas,
  protagonistas,
  semillaDelDia,
  type Filtros,
  type Orden,
} from "../negocio/catalogo";
import { FAMILIAS, SENSACIONES, familiaPorClave, ideasDeAroma, notasDeFamilia, type IdeaDeAroma } from "../negocio/aromas";
import { cargarCatalogo, conviene } from "../negocio/servicio";
import { DESCUENTO_BIENVENIDA, FORMAS_DE_ENTREGA, FORMAS_DE_PAGO } from "../negocio/tienda";
import { CONFIG, linkSpes, linkWhatsApp } from "./config";
import { iniciarAromas } from "./aromas";
import { icono } from "./iconos";
import { PIDE_ENLACE, abrirApartar, abrirRegistro, estadoBienvenida, iniciarCuenta } from "./cuenta";
import { vistaDetalle } from "./detalle";
import { iniciarFiltros, type GrupoFiltro } from "./filtros";
import { iniciarMenu } from "./menu";
import { conPiso } from "./piso";
import { iniciarPortada } from "./portada";
import { entradaParaAtras } from "./atras";
import { abrirHoja, cerrarHoja, hojaAbierta } from "./hoja";
import { medirClicsFacebook, medirClicsInstagram, medirClicsSpes, medirClicsWhatsApp, medirVerPerfume } from "./medicion";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const rejilla = $("rejilla");
const vacio = $("vacio");
const vacioTitulo = $("vacio-titulo");
const vacioTexto = $("vacio-texto");
const vacioLimpiar = $<HTMLButtonElement>("vacio-limpiar");
const waVacio = $<HTMLAnchorElement>("wa-vacio");
const waVacioTexto = $("wa-vacio-texto");
const conteo = $("conteo");
const resumen = $("resumen");
const buscador = $<HTMLInputElement>("buscador");
const buscadorBorrar = $<HTMLButtonElement>("buscador-borrar");
const buscadorIdeas = $("buscador-ideas");
// en el teléfono el campo es angosto: el texto de ayuda se acorta
const telefono = matchMedia("(max-width: 620px)");
const ajustarAyudaDelBuscador = (): void => {
  buscador.placeholder = telefono.matches ? "Buscar perfume" : "Busca por nombre, marca o nota";
};
ajustarAyudaDelBuscador();
telefono.addEventListener("change", ajustarAyudaDelBuscador);
const orden = $<HTMLSelectElement>("orden");
const limpiar = $<HTMLButtonElement>("limpiar");
const soloDisponibles = $<HTMLButtonElement>("solo-disponibles");
const soloDecants = $<HTMLButtonElement>("solo-decants");
const sugerencias = $("sugerencias");
const activos = $("activos");
const barra = $("barra");
const filtrosNum = $("filtros-num");
const filtrosNumLado = $("filtros-num-lado");
const filtrosLimpiar = $<HTMLButtonElement>("filtros-limpiar");
const filtrosVer = $<HTMLButtonElement>("filtros-ver");
const verMas = $("ver-mas");
const verMasBoton = $<HTMLButtonElement>("ver-mas-boton");
const verMasTexto = $("ver-mas-texto");
const verMasAvance = $("ver-mas-avance");

let perfumes: PerfumePublico[] = [];
/** id → nombre en el enlace ("lattafa-asad"); se arma al llegar el catálogo. */
let nombresEnlace = new Map<number, string>();

let filtros: Filtros = leerFiltros(location.search);

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
const nombreGenero = (clave: string) => GENEROS.find((g) => g.clave === clave)?.nombre ?? "";
const cuantos = (n: number) => (n === 1 ? "1 perfume" : `${n} perfumes`);
const sinPrisa = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------ detalle
// Cada perfume tiene su dirección con el nombre: /p/lattafa-asad. Se ve en
// la barra del navegador al abrirlo, así que se puede copiar de ahí o con
// el botón "Copiar enlace". Los filtros que tenga puestos se conservan.
const nombreEnlaceDe = (p: PerfumePublico) => nombresEnlace.get(p.id) ?? String(p.id);
const enlaceDe = (p: PerfumePublico) => `${rutaDePerfume(nombreEnlaceDe(p))}${conPerfume(location.search, null)}`;
const enlaceCompleto = (p: PerfumePublico) => `${location.origin}${rutaDePerfume(nombreEnlaceDe(p))}`;
const tiendaSinPerfume = () => `/${conPerfume(location.search, null)}${location.hash}`;

/** El perfume que pide la dirección: /p/<nombre> o el viejo ?perfume=12. */
function perfumeEnLaDireccion(): PerfumePublico | undefined {
  const id = perfumeDeRuta(location.pathname, nombresEnlace) ?? leerPerfumeAbierto(location.search);
  return id === null ? undefined : perfumes.find((x) => x.id === id);
}

function abrirDetalle(p: PerfumePublico, empujar = true) {
  const ruta = enlaceDe(p);
  if (empujar && `${location.pathname}${location.search}` !== ruta) history.pushState({ perfume: p.id }, "", ruta);
  else if (!empujar && location.pathname !== rutaDePerfume(nombreEnlaceDe(p))) history.replaceState({ perfume: p.id }, "", ruta);
  const hoja = abrirHoja({
    etiqueta: `${p.marca} ${p.nombre}`,
    clase: "hoja-detalle",
    conDireccion: true,
    // la foto regresa volando a su tarjeta (si está a la vista)
    cerrarCon: (cerrarYa) => cerrarConFoto(tarjetasPorId.get(p.id)?.querySelector<HTMLElement>(".ficha-foto img") ?? null, cerrarYa),
    alCerrar: () => {
      if (location.pathname.startsWith("/p/") || leerPerfumeAbierto(location.search) !== null) {
        history.replaceState(null, "", tiendaSinPerfume());
      }
      document.title = TITULO;
    },
  });
  document.title = `${p.nombre} · ${p.marca} · Coco & Cuero`;
  medirVerPerfume(p);
  hoja.pintar(
    vistaDetalle(p, perfumes, {
      apartar: (perfume, presentacion) => void abrirApartar(perfume, presentacion, () => abrirDetalle(perfume, false)),
      abrirOtro: (otro) => abrirDetalle(otro),
      enlace: enlaceCompleto,
      bienvenida: estadoBienvenida,
      crearCuenta: () => void abrirRegistro(() => abrirDetalle(p, false)),
    }),
  );
}

const TITULO = document.title;

// atrás/adelante del navegador abre o cierra el detalle
window.addEventListener("popstate", () => {
  const p = perfumeEnLaDireccion();
  if (p) {
    abrirDetalle(p, false);
    return;
  }
  // un registro a medias que decidió no perder: la hoja sigue y Atrás también
  if (hojaAbierta() && !cerrarHoja()) entradaParaAtras();
  panel.cerrar();
  menu.cerrar();
  // la entrada anterior tiene los filtros de antes de abrir la hoja
  if (location.pathname === "/") history.replaceState(history.state, "", `/${escribirFiltros(filtros)}${location.hash}`);
});

// ------------------------------------------------------------ tarjeta
/** La tarjeta de cada perfume en la rejilla (para que la foto regrese a ella). */
const tarjetasPorId = new Map<number, HTMLElement>();

/** "100 ml", "60 / 100 ml", "Estuche", "Solo en decant". */
function textoPresentacion(p: PerfumePublico): string {
  if (p.soloDecant) return "Solo en decant";
  const ml = [...new Set(p.presentaciones.map((x) => x.ml))].sort((a, b) => a - b);
  const tamanos = ml.length ? `${ml.join(" / ")} ml` : "";
  return esEstuche(p) ? ["Estuche", tamanos].filter(Boolean).join(" · ") : tamanos;
}

/**
 * Jerarquía de la tarjeta: foto → marca → nombre → concentración y
 * tamaño → precio. Encima de la foto, solo lo que ayuda a decidir hoy:
 * si hay pieza en mano y si hay decant listo.
 */
function tarjeta(p: PerfumePublico): HTMLElement {
  const foto = urlDeFoto(p.imagenUrl);
  const desde = precioDesde(p);
  const existencia = letreroExistencia(p);
  const decant = preciosDecant(p)[0];
  const decantListo = hayDecantListo(p);
  const variosPrecios = new Set(p.presentaciones.map((x) => x.precio)).size > 1;
  const tipo = TIPO_LARGO[p.tipo] ?? p.tipo;

  const ficha = h(
    "article",
    { clase: "ficha" },
    h(
      "div",
      { clase: "ficha-foto" },
      foto
        ? conPiso(h("img", { src: foto, alt: `${p.marca} ${p.nombre}`, loading: "lazy", decoding: "async", width: 600, height: 600 }))
        : h("span", { clase: "ficha-inicial", "aria-hidden": "true" }, p.nombre.split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase()),
      existencia || decantListo
        ? h(
            "p",
            { clase: "ficha-sellos" },
            existencia ? h("span", { clase: "sello sello-mano" }, existencia) : null,
            decantListo ? h("span", { clase: "sello" }, "Decant listo") : null,
          )
        : null,
    ),
    h(
      "div",
      { clase: "ficha-cuerpo" },
      h("p", { clase: "ficha-marca" }, p.marca),
      h(
        "h3",
        { clase: "ficha-nombre" },
        h(
          "a",
          {
            clase: "ficha-enlace",
            href: enlaceDe(p),
            al: {
              click: (e) => {
                e.preventDefault();
                // la foto de la tarjeta "vuela" al detalle
                const foto = (e.currentTarget as Element).closest(".ficha")?.querySelector<HTMLElement>(".ficha-foto img") ?? null;
                abrirConFoto(foto, () => abrirDetalle(p));
              },
            },
          },
          p.nombre,
        ),
      ),
      h("p", { clase: "ficha-detalle" }, [tipo, textoPresentacion(p)].filter(Boolean).join(" · ")),
      h(
        "div",
        { clase: "ficha-pie" },
        h(
          "div",
          { clase: "ficha-precios" },
          h(
            "p",
            { clase: "precio" },
            p.soloDecant ? h("small", null, "Decant desde ") : variosPrecios ? h("small", null, "Desde ") : null,
            desde === null ? "Consultar" : pesos.format(desde),
          ),
          decant && !p.soloDecant ? h("p", { clase: "ficha-decant" }, `Decant ${decant.ml} ml · ${pesos.format(decant.precio)}`) : null,
        ),
        h(
          "a",
          {
            clase: "ficha-wa",
            href: linkWhatsApp(p.soloDecant && decant ? mensajeWhatsAppDecant(p, decant.ml) : mensajeWhatsApp(p)),
            target: "_blank",
            rel: "noopener",
            "aria-label": `Pedir ${p.nombre} por WhatsApp`,
            title: "Pedir por WhatsApp",
          },
          icono("whatsapp"),
        ),
      ),
    ),
  );
  tarjetasPorId.set(p.id, ficha);
  return ficha;
}

function esqueleto(): HTMLElement[] {
  return Array.from({ length: 8 }, () =>
    h(
      "div",
      { clase: "ficha ficha-esqueleto", "aria-hidden": "true" },
      h("div", { clase: "ficha-foto" }),
      h("div", { clase: "ficha-cuerpo" }, h("span"), h("span"), h("span"), h("span")),
    ),
  );
}

// ------------------------------------------------------------ controles
/** Hasta que llega el catálogo no se pinta nada (si no, se verían ceros). */
let cargado = false;

/**
 * Cuántos perfumes se ven. En celular, cientos juntos son decenas de
 * pantallas; se muestran de 24 en 24 con "Ver más". Cambiar un filtro
 * o el orden vuelve a empezar.
 */
let mostrar = POR_PAGINA;

function cambiar(parcial: Partial<Filtros>) {
  filtros = { ...filtros, ...parcial };
  mostrar = POR_PAGINA;
  history.replaceState(history.state, "", `${location.pathname}${escribirFiltros(filtros)}${location.hash}`);
  if (cargado) pintar();
}

function limpiarTodo() {
  buscador.value = "";
  panel.limpiarBusquedas();
  cambiar({ ...SIN_FILTROS, orden: filtros.orden });
}

// ------------------------------------------------------------ filtros
// El panel (al lado en computadora, en hoja desde abajo en teléfono)
// lo dibuja filtros.ts; aquí se decide qué opciones hay y qué hacen.
const panel = iniciarFiltros({
  panel: $("filtros"),
  grupos: $("filtros-grupos"),
  lado: $("filtros-lado"),
  hoja: $<HTMLDialogElement>("filtros-hoja"),
  abrir: $<HTMLButtonElement>("filtros-abrir"),
  cerrar: $<HTMLButtonElement>("filtros-cerrar"),
  ver: filtrosVer,
});

function gruposDeFiltros(c: ReturnType<typeof conteos>): GrupoFiltro[] {
  const listaMarcas = marcasDe(perfumes);
  const tiposEnCatalogo = new Set(perfumes.map((p) => claveDeTipo(p.tipo)));
  const conDecants = sabeDecants(perfumes) || filtros.decants;

  return [
    {
      clave: "existencia",
      nombre: "Existencia",
      ayuda: "Lo que ya tenemos en mano, para entrega inmediata.",
      varias: false,
      abierto: true,
      valor: filtros.disponible ? "Disponible ya" : filtros.decants ? "Decant listo" : "",
      opciones: [
        { clave: "", nombre: "Todo el catálogo", n: c.todoElCatalogo, activa: !filtros.disponible && !filtros.decants, alClic: () => cambiar({ disponible: false, decants: false }) },
        {
          clave: "disponible",
          nombre: "Disponible ya",
          n: c.disponibles,
          activa: filtros.disponible,
          desactivada: c.disponibles === 0,
          alClic: () => cambiar({ disponible: !filtros.disponible, decants: false }),
        },
        // decants con frasco abierto (solo si la base ya manda el dato, migración 033)
        ...(conDecants
          ? [
              {
                clave: "decants",
                nombre: "Decant listo",
                n: c.decantsListos,
                activa: filtros.decants,
                desactivada: c.decantsListos === 0,
                alClic: () => cambiar({ decants: !filtros.decants, disponible: false }),
              },
            ]
          : []),
      ],
    },
    {
      clave: "generos",
      nombre: "Tipo",
      varias: false,
      abierto: filtros.genero !== null,
      valor: filtros.genero ? nombreGenero(filtros.genero) : "",
      opciones: [
        { clave: "", nombre: "Todos", n: c.generos.todos ?? 0, activa: filtros.genero === null, alClic: () => cambiar({ genero: null }) },
        ...GENEROS.map((g) => ({
          clave: g.clave,
          nombre: g.nombre,
          n: c.generos[g.clave] ?? 0,
          activa: filtros.genero === g.clave,
          desactivada: (c.generos[g.clave] ?? 0) === 0,
          alClic: () => cambiar({ genero: filtros.genero === g.clave ? null : g.clave }),
        })),
      ],
    },
    {
      clave: "categorias",
      nombre: "Categoría",
      varias: false,
      abierto: filtros.categoria !== null,
      valor: CATEGORIAS.find((x) => x.clave === filtros.categoria)?.nombre ?? "",
      opciones: [
        { clave: "", nombre: "Todas", n: c.categorias.todas ?? 0, activa: filtros.categoria === null, alClic: () => cambiar({ categoria: null }) },
        // las vacías no se muestran (aparecen solas cuando haya)
        ...CATEGORIAS.filter((cat) => (c.categorias[cat.clave] ?? 0) > 0 || filtros.categoria === cat.clave).map((cat) => ({
          clave: cat.clave,
          nombre: cat.nombre,
          n: c.categorias[cat.clave] ?? 0,
          activa: filtros.categoria === cat.clave,
          alClic: () => cambiar({ categoria: filtros.categoria === cat.clave ? null : cat.clave }),
        })),
      ],
    },
    {
      clave: "aromas",
      nombre: "Aroma",
      ayuda: "Familia olfativa · puedes elegir varias",
      varias: true,
      abierto: filtros.aromas.length > 0,
      valor: filtros.aromas.length
        ? `${familiaPorClave(filtros.aromas[0])?.corto ?? ""}${filtros.aromas.length > 1 ? ` +${filtros.aromas.length - 1}` : ""}`
        : "",
      opciones: FAMILIAS.map((f) => {
        const activa = filtros.aromas.includes(f.clave);
        return { clave: f.clave, nombre: f.nombre, n: c.aromas[f.clave] ?? 0, activa, desactivada: (c.aromas[f.clave] ?? 0) === 0, alClic: () => alternarAroma(f.clave) };
      }),
    },
    {
      clave: "sensaciones",
      nombre: "Sensación",
      ayuda: "Lo que más se percibe al olerlo",
      varias: false,
      abierto: filtros.sensacion !== null,
      valor: SENSACIONES.find((s) => s.clave === filtros.sensacion)?.nombre ?? "",
      opciones: [
        { clave: "", nombre: "Cualquiera", n: null, activa: filtros.sensacion === null, alClic: () => cambiar({ sensacion: null }) },
        ...SENSACIONES.map((s) => ({
          clave: s.clave,
          nombre: s.nombre,
          n: c.sensaciones[s.clave] ?? 0,
          activa: filtros.sensacion === s.clave,
          desactivada: (c.sensaciones[s.clave] ?? 0) === 0,
          alClic: () => cambiar({ sensacion: alternar(filtros.sensacion, s.clave) }),
        })),
      ],
    },
    {
      clave: "precios",
      nombre: "Precio",
      ayuda: "En pesos mexicanos",
      varias: false,
      abierto: filtros.precio !== null,
      valor: RANGOS_PRECIO.find((x) => x.clave === filtros.precio)?.corto ?? "",
      opciones: [
        { clave: "", nombre: "Cualquiera", n: null, activa: filtros.precio === null, alClic: () => cambiar({ precio: null }) },
        ...RANGOS_PRECIO.map((r) => ({
          clave: r.clave,
          nombre: r.nombre,
          n: c.precios[r.clave] ?? 0,
          activa: filtros.precio === r.clave,
          desactivada: (c.precios[r.clave] ?? 0) === 0,
          alClic: () => cambiar({ precio: filtros.precio === r.clave ? null : r.clave }),
        })),
      ],
    },
    {
      clave: "presentaciones",
      nombre: "Presentación",
      ayuda: "Formato del perfume",
      varias: false,
      abierto: filtros.presentacion !== null,
      valor: PRESENTACIONES.find((x) => x.clave === filtros.presentacion)?.corto ?? "",
      opciones: [
        { clave: "", nombre: "Todas", n: null, activa: filtros.presentacion === null, alClic: () => cambiar({ presentacion: null }) },
        ...PRESENTACIONES.filter((x) => (c.presentaciones[x.clave] ?? 0) > 0 || filtros.presentacion === x.clave).map((x) => ({
          clave: x.clave,
          nombre: x.nombre,
          n: c.presentaciones[x.clave] ?? 0,
          activa: filtros.presentacion === x.clave,
          alClic: () => cambiar({ presentacion: filtros.presentacion === x.clave ? null : x.clave }),
        })),
      ],
    },
    {
      clave: "tipos",
      nombre: "Concentración",
      ayuda: "Intensidad y duración · puedes elegir varias",
      varias: true,
      abierto: filtros.tipos.length > 0,
      valor: filtros.tipos.map((t) => CONCENTRACIONES.find((x) => x.clave === t)?.corto ?? t).join(", "),
      opciones: CONCENTRACIONES.filter((t) => tiposEnCatalogo.has(t.clave) || filtros.tipos.includes(t.clave)).map((t) => {
        const activa = filtros.tipos.includes(t.clave);
        return {
          clave: t.clave,
          nombre: t.nombre,
          n: c.tipos[t.clave] ?? 0,
          activa,
          desactivada: (c.tipos[t.clave] ?? 0) === 0,
          alClic: () => cambiar({ tipos: activa ? filtros.tipos.filter((x) => x !== t.clave) : [...filtros.tipos, t.clave] }),
        };
      }),
    },
    {
      clave: "marcas",
      nombre: "Marca",
      varias: false,
      buscable: "Busca una marca",
      abierto: filtros.marca !== null,
      valor: listaMarcas.find((m) => m.clave === filtros.marca)?.nombre ?? "",
      opciones: [
        { clave: "", nombre: "Todas las marcas", n: null, activa: filtros.marca === null, alClic: () => cambiar({ marca: null }) },
        ...listaMarcas.map((m) => ({
          clave: m.clave,
          nombre: m.nombre,
          n: c.marcas[m.clave] ?? 0,
          activa: filtros.marca === m.clave,
          desactivada: (c.marcas[m.clave] ?? 0) === 0,
          alClic: () => cambiar({ marca: filtros.marca === m.clave ? null : m.clave }),
        })),
      ],
    },
  ];
}

// ---- «Encuentra tu aroma»: atajos a los filtros de aroma
const alternar = <T>(actual: T | null, nuevo: T): T | null => (actual === nuevo ? null : nuevo);
/** Pone una sola familia (si ya era la elegida, conserva lo que la afinaba). */
const soloFamilia = (clave: string) => conFamilias(filtros, [clave]);

const aromas = iniciarAromas(
  { sensaciones: $("aroma-sensaciones"), indice: $("aroma-indice"), escena: $("aroma-escena") },
  {
    elegir: (clave) => {
      const yaEstaba = filtros.aromas.length === 1 && filtros.aromas[0] === clave;
      cambiar(conFamilias(filtros, yaEstaba ? [] : [clave]));
      aromas.acercar(clave);
    },
    afinar: (clave, sub) => {
      const f = soloFamilia(clave);
      cambiar({ ...f, subfamilia: alternar(f.subfamilia, sub) });
    },
    combinar: (clave, otra) => {
      const f = soloFamilia(clave);
      cambiar({ ...f, con: alternar(f.con, otra) });
    },
    sentir: (clave) => cambiar({ sensacion: alternar(filtros.sensacion, clave) }),
    verPerfumes: (clave) => {
      if (!(filtros.aromas.length === 1 && filtros.aromas[0] === clave)) cambiar(soloFamilia(clave));
      irAResultados();
    },
  },
);

/** En el panel de filtros sí se pueden sumar varias familias. */
function alternarAroma(clave: string) {
  const activo = filtros.aromas.includes(clave);
  cambiar(conFamilias(filtros, activo ? filtros.aromas.filter((a) => a !== clave) : [...filtros.aromas, clave]));
}

function pintarControles() {
  const c = conteos(perfumes, filtros);
  panel.pintar(gruposDeFiltros(c));

  aromas.pintar({ filtros, familias: c.aromas, sensaciones: c.sensaciones, opciones: (clave) => opcionesDeFamilia(perfumes, filtros, clave), notas: (clave) => notasDeFamilia(perfumes, clave) });

  // cuántos filtros hay puestos (la búsqueda no cuenta: se ve en su caja)
  const elegidos = filtrosActivos(filtros, marcasDe(perfumes));
  const llenos = elegidos.filter((f) => f.tipo !== "texto").length;
  filtrosNum.textContent = llenos ? String(llenos) : "";
  filtrosNumLado.textContent = llenos ? String(llenos) : "";
  filtrosLimpiar.hidden = llenos === 0;

  if (buscador.value !== filtros.texto && document.activeElement !== buscador) buscador.value = filtros.texto;
  buscadorBorrar.hidden = buscador.value === "";
  orden.value = filtros.orden;
  limpiar.hidden = !hayFiltros(filtros);

  // Atajos junto a los resultados cuando el panel no está a la vista
  // (teléfono): también están en Filtros → Existencia.
  soloDisponibles.hidden = filtros.disponible || c.disponibles === 0;
  soloDisponibles.textContent = `Disponible ya (${c.disponibles})`;
  soloDisponibles.setAttribute("aria-pressed", String(filtros.disponible));
  soloDecants.hidden = filtros.decants || c.decantsListos === 0;
  soloDecants.textContent = `Decant listo (${c.decantsListos})`;
  soloDecants.setAttribute("aria-pressed", String(filtros.decants));

  // filtros activos como etiquetas que se quitan con un toque
  vaciar(
    activos,
    ...elegidos.map((f) =>
      h(
        "button",
        { type: "button", clase: "chip-activo", "aria-label": `Quitar filtro ${f.etiqueta}`, al: { click: () => quitar(f) } },
        f.etiqueta,
        icono("cerrar"),
      ),
    ),
  );
}

function quitar(f: ReturnType<typeof filtrosActivos>[number]) {
  if (f.tipo === "texto") buscador.value = "";
  cambiar(quitarFiltro(filtros, f));
}

function irAResultados() {
  barra.scrollIntoView({ behavior: sinPrisa() ? "auto" : "smooth", block: "start" });
}

function pintar() {
  pintarControles();
  const visibles = filtrar(perfumes, filtros);
  rejilla.setAttribute("aria-busy", "false");
  const parte = porPartes(visibles, mostrar);
  const nuevas = parte.visibles.map(tarjeta);
  vaciar(rejilla, ...nuevas);
  animarEntrada(nuevas);
  pintarVerMas(parte.visibles.length, parte.faltan);

  const n = visibles.length;
  const texto = filtros.texto.trim();
  conteo.textContent = `· ${cuantos(conteos(perfumes, SIN_FILTROS).todoElCatalogo)}`;
  resumen.textContent = texto ? `${cuantos(n)} para “${texto}”` : cuantos(n);
  // sin resultados lo dice el aviso de abajo, no hace falta repetirlo
  resumen.hidden = n === 0;
  filtrosVer.textContent = n === 0 ? "Sin resultados" : `Ver ${cuantos(n)}`;

  vacio.hidden = n > 0;
  if (n === 0) pintarVacio(texto);
}

/** Sin resultados: dice por qué y ofrece salidas (otra búsqueda, limpiar, WhatsApp). */
function pintarVacio(texto: string) {
  const conFiltros = filtrosActivos(filtros).some((f) => f.tipo !== "texto");
  vacioTitulo.textContent = texto ? `No encontramos “${texto}”` : "Ningún perfume con esos filtros";
  vacioTexto.textContent = texto
    ? conFiltros
      ? "Revisa cómo está escrito o quita algún filtro. Si no lo tenemos en el catálogo, lo conseguimos."
      : "Revisa cómo está escrito. Si no lo tenemos en el catálogo todavía, lo conseguimos."
    : "Quita alguno para ver más perfumes, o dinos qué buscas y lo conseguimos.";
  vacioLimpiar.hidden = false;
  vacioLimpiar.textContent = conFiltros || !texto ? "Limpiar filtros" : "Borrar búsqueda";
  const ideas = texto ? sugerenciasDeBusqueda(perfumes, 4) : [];
  sugerencias.hidden = ideas.length === 0;
  vaciar(
    sugerencias,
    h("span", null, "Prueba con"),
    ...ideas.map((t) =>
      h("button", { type: "button", clase: "sugerencia", al: { click: () => { buscador.value = t; cambiar({ ...SIN_FILTROS, orden: filtros.orden, texto: t }); } } }, t),
    ),
  );
  waVacio.classList.replace("boton-linea", "boton-oscuro");
  waVacioTexto.textContent = "Pedirlo por WhatsApp";
  waVacio.href = linkWhatsApp(
    texto ? `Hola, vengo de la página de Coco & Cuero. Busco “${texto}” y no lo encontré en el catálogo. ¿Lo pueden conseguir?` : saludo,
  );
}

function pintarVerMas(vistos: number, faltan: number) {
  const total = vistos + faltan;
  verMas.hidden = faltan === 0;
  verMasBoton.textContent = textoVerMas(faltan);
  verMasTexto.textContent = `Viendo ${vistos} de ${total}`;
  verMasAvance.style.width = total ? `${Math.round((vistos / total) * 100)}%` : "0";
}

// "Ver más" agrega tarjetas al final sin volver a pintar las de arriba,
// así la página no brinca y el foco sigue en el botón.
verMasBoton.addEventListener("click", () => {
  const visibles = filtrar(perfumes, filtros);
  const antes = Math.min(mostrar, visibles.length);
  mostrar += POR_PAGINA;
  const parte = porPartes(visibles, mostrar);
  const nuevas = parte.visibles.slice(antes).map(tarjeta);
  rejilla.append(...nuevas);
  animarEntrada(nuevas);
  pintarVerMas(parte.visibles.length, parte.faltan);
});

// ------------------------------------------------------------ eventos
let espera: number | undefined;
buscador.addEventListener("input", () => {
  buscadorBorrar.hidden = buscador.value === "";
  clearTimeout(espera);
  espera = window.setTimeout(() => {
    cambiar({ texto: buscador.value });
    pintarIdeas();
  }, 180);
});

// Al escribir se ofrecen familias, subfamilias y notas que coinciden:
// «vainilla» como subfamilia (donde se siente) no es lo mismo que como nota.
function pintarIdeas() {
  const ideas = document.activeElement === buscador ? ideasDeAroma(perfumes, buscador.value) : [];
  buscadorIdeas.hidden = ideas.length === 0;
  vaciar(
    buscadorIdeas,
    ...ideas.map((i) => h("button", { type: "button", al: { click: (e) => { e.preventDefault(); elegirIdea(i); } } }, i.etiqueta, h("small", null, i.detalle))),
  );
}
function elegirIdea(i: IdeaDeAroma) {
  clearTimeout(espera);
  buscadorIdeas.hidden = true;
  buscador.value = i.tipo === "nota" ? i.etiqueta.toLowerCase() : "";
  cambiar(i.familia ? { ...conFamilias(filtros, [i.familia]), subfamilia: i.subfamilia ?? null, con: null, texto: "" } : { texto: buscador.value });
  if (i.familia) aromas.acercar(i.familia);
  irAResultados();
}
buscador.addEventListener("focus", () => cargado && pintarIdeas());
document.addEventListener("pointerdown", (e) => {
  if (!(e.target as Element).closest(".buscador")) buscadorIdeas.hidden = true;
});
barra.addEventListener("focusout", (e) => {
  if (!(e.relatedTarget as Element | null)?.closest(".buscador")) buscadorIdeas.hidden = true;
});
barra.addEventListener("keydown", (e) => {
  if (e.key === "Escape") buscadorIdeas.hidden = true;
});
buscador.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    clearTimeout(espera);
    cambiar({ texto: buscador.value });
    buscadorIdeas.hidden = true;
    irAResultados();
    // en el teléfono, Enter guarda el teclado para ver los resultados
    if (matchMedia("(pointer: coarse)").matches) buscador.blur();
  }
});
buscadorBorrar.addEventListener("click", () => {
  clearTimeout(espera);
  buscador.value = "";
  cambiar({ texto: "" });
  buscadorIdeas.hidden = true;
  buscador.focus();
});
orden.addEventListener("change", () => cambiar({ orden: orden.value as Orden }));
soloDisponibles.addEventListener("click", () => cambiar({ disponible: !filtros.disponible, decants: false }));
soloDecants.addEventListener("click", () => cambiar({ decants: !filtros.decants, disponible: false }));
limpiar.addEventListener("click", limpiarTodo);
filtrosLimpiar.addEventListener("click", limpiarTodo);
vacioLimpiar.addEventListener("click", () => {
  limpiarTodo();
  buscador.focus({ preventScroll: true });
});

// enlaces generales
const saludo = "Hola, vengo de la página de Coco & Cuero. Quisiera preguntar por un perfume.";
// botón flotante: siempre a la mano, salvo con el detalle abierto (ahí ya hay uno)
$<HTMLAnchorElement>("wa-flotante").href = linkWhatsApp("Hola, vengo de la página de Coco & Cuero. ¿Me ayudan a elegir un perfume?");
medirClicsWhatsApp();
$<HTMLAnchorElement>("ig-flotante").href = CONFIG.instagram;
medirClicsInstagram();
$<HTMLAnchorElement>("fb-flotante").href = CONFIG.facebook;
medirClicsFacebook();
// Spes Systems (pie y flotante): "¿Te interesa una página como esta?" → WhatsApp de Spes
$<HTMLAnchorElement>("spes-pie").href = linkSpes();
$<HTMLAnchorElement>("spes-flotante").href = linkSpes();
medirClicsSpes();

const afuera = (a: HTMLAnchorElement | null, href: string) => {
  if (!a) return;
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
};
for (const id of ["wa-cabecera", "wa-menu", "wa-pedido", "wa-originales", "wa-pie", "wa-vacio"]) {
  afuera(document.getElementById(id) as HTMLAnchorElement | null, linkWhatsApp(saludo));
}
// quien ya compró no se registra: pide su enlace y encuentra ahí sus sellos
afuera($<HTMLAnchorElement>("wa-sellos"), linkWhatsApp(PIDE_ENLACE));
for (const id of ["ig-pie", "ig-menu"]) afuera(document.getElementById(id) as HTMLAnchorElement | null, CONFIG.instagram);
for (const id of ["fb-pie", "fb-menu"]) afuera(document.getElementById(id) as HTMLAnchorElement | null, CONFIG.facebook);
$("anio").textContent = String(new Date().getFullYear());

// ------------------------------------------------------------ cómo pedir
// Formas de pago y de entrega: las mismas que se ven en cada perfume
// (negocio/tienda.ts), para que cambien en un solo lugar.
const listaDatos = (titulo: string, datos: readonly { titulo: string; texto: string }[]) =>
  h("div", { clase: "pedido-dato" }, h("h3", null, titulo), h("dl", null, datos.map((d) => h("div", null, h("dt", null, d.titulo), h("dd", null, d.texto)))));
vaciar($("pedido-datos"), listaDatos("Formas de pago", FORMAS_DE_PAGO), listaDatos("Entrega", FORMAS_DE_ENTREGA));
// el porcentaje de bienvenida sale de un solo lugar (negocio/tienda.ts)
for (const e of document.querySelectorAll("[data-porcentaje]")) e.textContent = `${Math.round(DESCUENTO_BIENVENIDA * 100)} %`;

// ------------------------------------------------------------ portada
// Las categorías abren el catálogo ya filtrado; el perfume protagonista abre su detalle.
const portada = iniciarPortada(
  { categorias: $("portada-cats"), escena: $("escena") },
  {
    alElegir: (categoria: ClaveCategoria) => {
      cambiar({ categoria });
      $("catalogo").scrollIntoView({ behavior: sinPrisa() ? "auto" : "smooth", block: "start" });
    },
    enlace: (p) => enlaceDe(p),
    abrir: (p, foto) => abrirConFoto(foto, () => abrirDetalle(p)),
  },
);

// ------------------------------------------------------------ menú del teléfono
const cuentaBoton = $<HTMLButtonElement>("cuenta-boton");
const cuentaCrear = document.getElementById("cuenta-crear") as HTMLButtonElement | null;
const menuEntrar = $<HTMLButtonElement>("menu-entrar");
const menuCrear = $<HTMLButtonElement>("menu-crear");
const menu = iniciarMenu({ abrir: $<HTMLButtonElement>("menu-abrir"), menu: $<HTMLDialogElement>("menu"), cerrar: $<HTMLButtonElement>("menu-cerrar") });
// los botones del menú hacen lo mismo que los del encabezado
menuEntrar.addEventListener("click", () => setTimeout(() => cuentaBoton.click(), 220));
menuCrear.addEventListener("click", () => setTimeout(() => cuentaCrear?.click(), 220));
$<HTMLButtonElement>("sellos-ver").addEventListener("click", () => cuentaBoton.click());
function sincronizarMenu() {
  const conSesion = cuentaBoton.classList.contains("con-sesion");
  menuEntrar.textContent = conSesion ? "Mi cuenta" : "Entrar";
  menuCrear.hidden = conSesion;
}

// ------------------------------------------------------------ arranque
// Fotos de Supabase por nuestro dominio (/fotos/…), salvo en `npm run dev`.
// Si alguna no llega por ahí, se intenta directo una vez; las del sitio se piden de nuevo una vez.
usarFotosPorNuestroDominio(!/^(localhost|127\.|\[::1\])/.test(location.hostname));
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.reintento) return;
    const actual = img.currentSrc || img.src;
    const directa = urlDirectaDeFoto(actual, SUPABASE_URL);
    img.dataset.reintento = "1";
    if (directa) {
      img.src = directa;
      return;
    }
    // una falla de red de un momento (por ejemplo justo al publicar una versión nueva)
    // no debe dejar la ficha en blanco: se pide una vez más, saltando la copia guardada
    setTimeout(() => {
      if (!img.isConnected || (img.complete && img.naturalWidth)) return;
      const url = new URL(actual, location.href);
      url.searchParams.set("r", String(Date.now()));
      img.src = url.toString();
    }, 1200);
  },
  true,
);

let revelando = false;
function cargar() {
  vaciar(rejilla, ...esqueleto());
  rejilla.setAttribute("aria-busy", "true");
  vacio.hidden = true;
  conteo.textContent = "· cargando…";
  cargarCatalogo()
    .then(({ perfumes: lista, origen }) => {
      perfumes = lista;
      nombresEnlace = nombresDeEnlace(perfumes);
      cargado = true;
      // una marca que ya no está en el catálogo (enlace viejo) se ignora
      if (filtros.marca && !marcasDe(perfumes).some((m) => m.clave === filtros.marca)) filtros = { ...filtros, marca: null };
      portada.conCuentas(conteos(perfumes, SIN_FILTROS).categorias);
      portada.conPerfumes(protagonistas(perfumes, semillaDelDia(new Date())));
      pintar();
      // con los perfumes ya en su lugar, lo de abajo aparece al llegar a ello
      if (!revelando) {
        revelando = true;
        requestAnimationFrame(() => revelarAlBajar(".seccion-cabeza, .pasos li, .pedido-dato, .pedido-cta, .originales-texto, .originales-datos"));
      }
      // abre el perfume del enlace; un enlace viejo (?perfume=12 o /p/12-…) se
      // cambia en la barra por el de nombre
      const p = perfumeEnLaDireccion();
      if (p) abrirDetalle(p, false);
      else if (location.pathname.startsWith("/p/")) history.replaceState(null, "", tiendaSinPerfume());
      document.querySelector(".aviso-respaldo")?.remove();
      if (origen === "respaldo") {
        rejilla.before(
          h("p", { clase: "aviso-respaldo", role: "status" }, "Mostramos el catálogo guardado mientras se restablece la conexión. Confirma precio y disponibilidad por WhatsApp."),
        );
      }
    })
    .catch((e: unknown) => {
      rejilla.setAttribute("aria-busy", "false");
      vaciar(rejilla);
      resumen.textContent = "";
      conteo.textContent = "· sin conexión";
      vacio.hidden = false;
      verMas.hidden = true;
      sugerencias.hidden = true;
      vacioLimpiar.hidden = true;
      // sin catálogo, WhatsApp es la otra forma de preguntar (Reintentar es la principal)
      waVacio.classList.replace("boton-oscuro", "boton-linea");
      waVacioTexto.textContent = "Preguntar por WhatsApp";
      waVacio.href = linkWhatsApp("Hola, vengo de la página de Coco & Cuero. No me cargó el catálogo y quisiera preguntar por un perfume.");
      vacioTitulo.textContent = "No pudimos cargar el catálogo";
      const detalles = (e as { detalles?: string[] }).detalles ?? [];
      vaciar(
        vacioTexto,
        document.createTextNode("Revisa tu conexión a internet e inténtalo de nuevo."),
        h("button", { type: "button", clase: "boton boton-oscuro boton-reintentar", al: { click: cargar } }, "Reintentar"),
        // pista para nosotros si nos mandan captura
        ...(detalles.length ? [h("small", { clase: "detalle-error" }, detalles.join(" · "))] : []),
      );
      vacio.scrollIntoView({ block: "nearest" });
    });
}
cargar();

// ------------------------------------------------------------ encabezado y barra del catálogo
// El encabezado se queda arriba. En pantallas chicas se esconde al bajar
// (más espacio para perfumes) y regresa en cuanto subes un poco; la
// barra de buscar y filtrar del catálogo se queda siempre a la mano.
const encabezado = $("encabezado");
const pantallaChica = matchMedia("(max-width: 1023px)");
let ultimaY = window.scrollY;
window.addEventListener(
  "scroll",
  () => {
    const y = window.scrollY;
    encabezado.classList.toggle("con-linea", y > 8);
    if (Math.abs(y - ultimaY) < 6) return; // ignora temblores del dedo
    const bajando = y > ultimaY;
    document.documentElement.classList.toggle("encabezado-oculto", pantallaChica.matches && bajando && y > 160);
    ultimaY = y;
  },
  { passive: true },
);
// la barra dice cuándo quedó pegada arriba (para ponerle su línea)
new IntersectionObserver(([e]) => barra.classList.toggle("pegada", e!.intersectionRatio < 1), { threshold: 1, rootMargin: "-65px 0px 0px 0px" }).observe(barra);

// ------------------------------------------------------------ cuenta
void iniciarCuenta(cuentaBoton, cuentaCrear, document.getElementById("promo"), conviene.cargarCuentaAlInicio(), sincronizarMenu);
sincronizarMenu();

// ------------------------------------------------------------ movimiento
escucharToques();
