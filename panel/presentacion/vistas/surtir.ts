/**
 * Qué surtir (#/surtir): sugerencias de compra con el porqué, cuántas
 * piezas y cuánto cuestan. Escribes cuánto traes para invertir y «Tu
 * lista» se arma sola; con tu primer cambio (piezas, quitar, agregar
 * cualquier perfume) se vuelve tuya y se guarda en el aparato. Se la
 * mandas al proveedor y, cuando llega la mercancía, la pasas a Recepción
 * de productos. Las reglas están en negocio/surtir.ts.
 */
import type { Cotizacion } from "../../../compartido/preventa";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { rutaAjuste } from "../../negocio/navegacion";
import { leerNumero } from "../../negocio/precios-costos";
import { guardarBorrador, leerBorrador } from "../../negocio/recepcion";
import {
  CLAVE_LISTA,
  CLAVE_SURTIR,
  COBERTURAS,
  DIAS_VENTAS,
  MAX_PIEZAS,
  aBorrador,
  leerLista,
  leerPreferencias,
  planALista,
  planear,
  ponerEnLista,
  renglonesDeCompra,
  resumirSurtido,
  sugerirSurtido,
  textoParaProveedor,
  type Articulo,
  type EnLista,
  type ListaPropia,
  type NivelSurtir,
  type RenglonCompra,
  type Sugerencia,
} from "../../negocio/surtir";
import { crearBuscador } from "../buscador";
import { estado, recargarDecants, servicios } from "../estado";
import { avisar, cargando, fmtPesos, h, vaciar } from "../ui";
import { miniatura } from "./catalogo";
import "../../surtir.css";

const GRUPOS: [NivelSurtir, string, string][] = [
  ["pedido", "Ya te los pidieron", "Están en Pedidos o en una cotización aceptada y no tienes piezas suficientes."],
  ["reponer", "Se venden y se acaban", "Vendiste 2 o más, o tu frasco para decants no va a alcanzar."],
  ["conviene", "Conviene tener", "Se vendió uno, o gusta en decant y no tienes el frasco completo."],
  ["probar", "Para probar algo nuevo", "Nunca los has tenido, pero huelen parecido a lo que más vendes. Tú decides cuáles."],
];

const almacen = (() => {
  try {
    return localStorage;
  } catch {
    return null;
  }
})();
const FECHA = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "America/Mexico_City" });
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function vistaSurtir(alSesionVencida: () => void): HTMLElement {
  const prefs = leerPreferencias(almacen);
  let cotizaciones: Cotizacion[] = [];
  let sugerencias: Sugerencia[] = [];
  /** null = se arma sola; con tu primer cambio se vuelve tuya */
  let propia: ListaPropia | null = leerLista(almacen);
  /** la que tenías antes de vaciarla o volver a lo sugerido, por si te arrepientes */
  let previa: { propia: ListaPropia | null } | null = null;
  let compra: RenglonCompra[] = [];
  const avisoCotizaciones = h("p", { clase: "aviso-reporte", hidden: true }, "No se pudieron leer las cotizaciones: esta lista no las toma en cuenta.");

  const recordar = () => {
    try {
      almacen?.setItem(CLAVE_SURTIR, JSON.stringify(prefs));
    } catch {
      /* modo privado: solo no se recuerda */
    }
  };

  const guardarLista = () => {
    try {
      if (propia) almacen?.setItem(CLAVE_LISTA, JSON.stringify(propia));
      else almacen?.removeItem(CLAVE_LISTA);
    } catch {
      /* modo privado: dura mientras no recargues */
    }
  };

  const presupuesto = h("input", {
    type: "text",
    id: "surtir-presupuesto",
    inputmode: "decimal",
    autocomplete: "off",
    placeholder: "Ej. 10000",
    value: prefs.presupuesto === null ? "" : String(prefs.presupuesto),
    al: {
      input: () => {
        const n = leerNumero(presupuesto.value);
        prefs.presupuesto = n !== null && Number.isFinite(n) && n > 0 ? n : null;
        recordar();
        pintar();
      },
    },
  });
  const opciones = h("div", { clase: "surtir-opciones" });
  const resumen = h("div", { clase: "surtir-resumen", "aria-live": "polite" });
  const acciones = h("div", { clase: "surtir-acciones" });
  const tuya = h("section", { clase: "surtir-grupo surtir-tuya" });
  const cabeceraTuya = h("header");
  const renglonesTuyos = h("div", { role: "list", clase: "surtir-lista" });
  const lista = h("div", { clase: "surtir-grupos" });

  const buscador = crearBuscador<PresentacionElegible>({
    placeholder: "Agregar otro perfume a tu lista…",
    fuente: () => opcionesDePerfume(estado.perfumes),
    foto: (d) => miniatura(d.imagenUrl, "", "mini"),
    sinResultados: "No está en tu catálogo. Dalo de alta en Catálogo y aquí aparecerá.",
    alElegir: (o) => {
      if (!o) return;
      const { presentacionId, nombre } = o.dato;
      const van = enLista().find((x) => x.presentacionId === presentacionId)?.piezas ?? 0;
      buscador.elegir(null);
      buscador.entrada.value = "";
      cambiar(ponerEnLista(enLista(), presentacionId, van + 1));
      avisar(van ? `${nombre} ya estaba en tu lista: ahora van ${Math.min(MAX_PIEZAS, van + 1)}.` : `${nombre} quedó en tu lista.`, "exito");
      buscador.enfocar();
    },
  });
  buscador.entrada.setAttribute("aria-label", "Agregar otro perfume a tu lista");

  function calcular() {
    sugerencias = sugerirSurtido(
      { perfumes: estado.perfumes, pedidos: estado.pedidos, frascos: estado.decants.frascos, cotizaciones, notas: estado.catalogos?.notas ?? [] },
      { ahora: new Date(), dias: prefs.dias, cobertura: prefs.cobertura },
    );
  }

  /** Lo que hay en la lista ahora, sea tuya o la que se arma sola. */
  const enLista = (): EnLista[] => propia?.renglones ?? planALista(sugerencias, planear(sugerencias, prefs.presupuesto));

  function cambiar(renglones: EnLista[]) {
    propia = { renglones, desde: propia?.desde ?? new Date().toISOString(), recibida: false };
    previa = null;
    guardarLista();
    pintar();
  }

  /** Cambia la lista entera, dejando a la mano la anterior. */
  function reemplazar(nueva: ListaPropia | null) {
    previa = { propia };
    propia = nueva;
    guardarLista();
    pintar();
  }

  const enfocar = (foco: string) => tuya.querySelector<HTMLElement>(`[data-foco="${foco}"]`)?.focus({ preventScroll: true });

  const datos = (a: Articulo) => [
    miniatura(a.imagenUrl, "", "mini surtir-foto"),
    h(
      "div",
      { clase: "surtir-texto" },
      h("p", { clase: "renglon-marca" }, a.marca),
      h("a", { clase: "surtir-nombre", href: `#/perfume/${a.perfumeId}` }, `${a.nombre} · ${a.ml} ml`),
      ...(a.motivos.length ? a.motivos : a.pedidos.length ? [] : [`No está entre las sugerencias${a.tienes ? `: ya tienes ${plural(a.tienes, "pieza", "piezas")}` : ""}`]).map((m) => h("p", { clase: "surtir-motivo" }, m)),
      a.pedidos.length
        ? h(
            "p",
            { clase: "surtir-pedidos" },
            ...a.pedidos.map((p) => h("a", { href: p.ruta, clase: `chip-estado ${p.conAnticipo ? "e-apartado" : "e-consultado"}` }, `${p.texto}${p.conAnticipo ? "" : " · sin anticipo"}`)),
          )
        : null,
    ),
    h(
      "div",
      { clase: "surtir-dinero" },
      h("p", { clase: "surtir-costo" }, a.costo === null ? "Sin costo" : `${fmtPesos(a.costo)} c/u`),
      h("p", { clase: "surtir-ganas" }, a.costo === null ? `Se vende en ${fmtPesos(a.precio)}` : `ganas ${fmtPesos(a.precio - a.costo)} c/u`),
    ),
  ];

  function renglonTuyo({ articulo: a, piezas: n }: RenglonCompra): HTMLElement {
    const id = a.presentacionId;
    const nombre = `${a.marca} ${a.nombre}`;
    const boton = (texto: string, etiqueta: string, foco: string, apagado: boolean, piezas: number) =>
      h(
        "button",
        {
          type: "button",
          clase: `surtir-mas${foco === "quitar" ? " surtir-quitar" : ""}`,
          "aria-label": etiqueta,
          title: etiqueta,
          disabled: apagado,
          dataset: { foco: `${foco}-${id}` },
          al: {
            click: () => {
              cambiar(ponerEnLista(enLista(), id, piezas));
              // la lista se vuelve a pintar: el foco regresa al mismo botón
              if (piezas) enfocar(`${piezas === 1 && foco === "menos" ? "mas" : foco}-${id}`);
            },
          },
        },
        texto,
      );
    return h(
      "article",
      { clase: "surtir-renglon elegido", role: "listitem" },
      ...datos(a),
      h(
        "div",
        { clase: "surtir-piezas", role: "group", "aria-label": `Piezas de ${nombre}` },
        boton("−", `Una pieza menos de ${nombre}`, "menos", n <= 1, n - 1),
        h("strong", null, String(n)),
        boton("＋", `Una pieza más de ${nombre}`, "mas", n >= MAX_PIEZAS, n + 1),
        boton("✕", `Quitar ${nombre} de tu lista`, "quitar", false, 0),
      ),
    );
  }

  function renglonSugerido(s: Sugerencia): HTMLElement {
    const agregar = () => {
      // tu lista crece arriba: se recorre la pantalla para que no brinque lo que estás viendo
      const antes = tuya.offsetHeight;
      cambiar(ponerEnLista(enLista(), s.presentacionId, s.piezas));
      window.scrollBy({ top: tuya.offsetHeight - antes, behavior: "instant" });
      avisar(`${s.nombre} quedó en tu lista.`, "exito");
    };
    return h(
      "article",
      { clase: "surtir-renglon", role: "listitem" },
      ...datos(s),
      h("button", { type: "button", clase: "boton boton-fantasma surtir-agregar", "aria-label": `Agregar ${plural(s.piezas, "pieza", "piezas")} de ${s.marca} ${s.nombre} a tu lista`, al: { click: agregar } }, `Agregar ${s.piezas}`),
    );
  }

  function pintarTuya() {
    const enlace = (texto: string, al: () => void) => h("button", { type: "button", clase: "surtir-reiniciar", al: { click: al } }, texto);
    vaciar(
      cabeceraTuya,
      h("h2", null, "Tu lista", h("span", { clase: "surtir-cuantos" }, String(compra.length))),
      h(
        "p",
        null,
        propia?.recibida
          ? "Ya la pasaste a Recepción. Si vas a surtir otra vez, empieza una nueva con «Volver a lo sugerido»."
          : propia
            ? `La modificaste tú: está guardada en este aparato desde el ${FECHA.format(new Date(propia.desde))} y no cambia sola.`
            : "Se armó con las sugerencias. Cámbiala como te convenga: desde tu primer cambio se guarda y ya no se mueve sola.",
      ),
      h(
        "div",
        { clase: "surtir-enlaces" },
        previa ? enlace("Deshacer", () => { propia = previa!.propia; previa = null; guardarLista(); pintar(); }) : null,
        propia ? enlace("Volver a lo sugerido", () => reemplazar(null)) : null,
        compra.length ? enlace("Vaciar lista", () => reemplazar({ renglones: [], desde: new Date().toISOString(), recibida: false })) : null,
      ),
    );
    vaciar(renglonesTuyos, ...(compra.length ? compra.map(renglonTuyo) : [h("p", { clase: "surtir-vacia" }, "Tu lista está vacía. Busca un perfume o agrega alguna de las sugerencias de abajo.")]));
  }

  function pintarOpciones() {
    const chips = <T extends number>(titulo: string, valores: readonly { dias: T; texto: string }[], actual: number, elegir: (d: T) => void) =>
      h(
        "div",
        { clase: "surtir-opcion", role: "group", "aria-label": titulo },
        h("span", { clase: "surtir-etiqueta" }, titulo),
        h(
          "div",
          { clase: "surtir-chips" },
          ...valores.map((v) =>
            h("button", { type: "button", clase: `surtir-chip${v.dias === actual ? " activo" : ""}`, "aria-pressed": String(v.dias === actual), al: { click: () => { elegir(v.dias); recordar(); pintarOpciones(); calcular(); pintar(); } } }, v.texto),
          ),
        ),
      );
    vaciar(
      opciones,
      chips("Que me alcance para", COBERTURAS, prefs.cobertura, (d) => { prefs.cobertura = d; }),
      chips("Según lo vendido en", DIAS_VENTAS.map((d) => ({ dias: d, texto: `${d} días` })), prefs.dias, (d) => { prefs.dias = d; }),
    );
  }

  function pintar() {
    compra = renglonesDeCompra(enLista(), sugerencias, estado.perfumes);
    pintarTuya();
    const r = resumirSurtido(compra);
    const dato = (titulo: string, valor: string, nota: string, clase = "") =>
      h("div", { clase: `surtir-dato ${clase}` }, h("span", { clase: "surtir-etiqueta" }, titulo), h("strong", null, valor), h("span", { clase: "surtir-nota" }, nota));
    const resto = prefs.presupuesto === null ? null : prefs.presupuesto - r.inversion;
    vaciar(
      resumen,
      dato("Llevas", plural(r.piezas, "pieza", "piezas"), `de ${plural(r.perfumes, "perfume", "perfumes")}`),
      dato(
        "Inviertes",
        fmtPesos(r.inversion),
        r.sinCosto ? `faltan ${plural(r.sinCosto, "pieza", "piezas")} sin costo` : resto === null ? "a tu último costo" : resto < 0 ? `te pasas por ${fmtPesos(-resto)}` : `te sobran ${fmtPesos(resto)}`,
        resto !== null && resto < 0 ? "pasado" : "",
      ),
      dato("Ganarías", fmtPesos(r.ganancia), "si se vende todo a tu precio"),
    );
    const texto = textoParaProveedor(compra);
    vaciar(
      acciones,
      ...(texto
        ? [
            h("a", { clase: "boton boton-primario", href: `https://wa.me/?text=${encodeURIComponent(texto)}`, target: "_blank", rel: "noopener" }, "Mandar lista por WhatsApp"),
            h(
              "button",
              {
                type: "button",
                clase: "boton boton-fantasma",
                al: { click: () => void navigator.clipboard.writeText(texto).then(() => avisar("Lista copiada, sin costos ni clientes.", "exito")).catch(() => avisar("No se pudo copiar. Usa el botón de WhatsApp.", "error")) },
              },
              "Copiar",
            ),
            h("button", { type: "button", clase: "boton boton-fantasma", al: { click: pasarARecepcion } }, "Ya llegó: recibirla"),
          ]
        : []),
    );
    const ya = new Set(compra.map((x) => x.articulo.presentacionId));
    const grupos = GRUPOS.flatMap(([nivel, titulo, ayuda]) => {
      const suyas = sugerencias.filter((s) => s.nivel === nivel && !ya.has(s.presentacionId));
      if (!suyas.length) return [];
      return [
        h(
          "section",
          { clase: `surtir-grupo surtir-${nivel}` },
          h("header", null, h("h3", null, titulo, h("span", { clase: "surtir-cuantos" }, String(suyas.length))), h("p", null, ayuda)),
          h("div", { role: "list", clase: "surtir-lista" }, ...suyas.map(renglonSugerido)),
        ),
      ];
    });
    vaciar(
      lista,
      h("h2", { clase: "surtir-titulo" }, "Más sugerencias"),
      ...(grupos.length ? grupos : [h("p", { clase: "surtir-vacia" }, sugerencias.length ? "Ya tienes todas las sugerencias en tu lista." : "Por ahora no hace falta surtir nada: lo que tienes alcanza para lo que vendes y lo que te han pedido.")]),
    );
  }

  /** Lo de la lista queda como borrador en Recepción: ahí se corrige lo que de verdad llegó. */
  function pasarARecepcion() {
    const existe = (id: number) => estado.perfumes.some((p) => p.presentaciones.some((x) => x.id === id));
    guardarBorrador(almacen, aBorrador(compra, leerBorrador(almacen, existe)));
    // se conserva por si falta mandarla, pero avisa que esa compra ya quedó
    propia = { renglones: enLista(), desde: propia?.desde ?? new Date().toISOString(), recibida: true };
    guardarLista();
    location.hash = rutaAjuste("recepcion");
  }

  tuya.append(cabeceraTuya, h("div", { clase: "surtir-buscador" }, buscador.elemento), renglonesTuyos);
  const cuerpo = h("div", null, cargando("Revisando pedidos, ventas y existencia…"));
  Promise.all([
    recargarDecants(),
    servicios.preventa
      .listar()
      .then((c) => { cotizaciones = c; })
      .catch((e) => {
        if (esDeSesion(e)) throw e;
        avisoCotizaciones.hidden = false;
      }),
  ])
    .then(() => {
      vaciar(
        cuerpo,
        h(
          "section",
          { clase: "surtir-panel" },
          h(
            "div",
            { clase: "surtir-controles" },
            h("div", { clase: "surtir-opcion" }, h("label", { clase: "surtir-etiqueta", for: "surtir-presupuesto" }, "¿Cuánto traes para surtir?"), h("div", { clase: "surtir-pesos" }, h("span", { "aria-hidden": "true" }, "$"), presupuesto)),
            opciones,
          ),
          resumen,
          acciones,
        ),
        avisoCotizaciones,
        tuya,
        lista,
      );
      pintarOpciones();
      calcular();
      pintar();
    })
    .catch((e) => {
      vaciar(cuerpo, h("p", { clase: "campo-error" }, mensajeDe(e)));
      if (esDeSesion(e)) alSesionVencida();
    });

  return h(
    "section",
    { clase: "vista vista-surtir" },
    h("header", { clase: "vista-cabecera" }, h("div", null, h("p", { clase: "rotulo" }, "Negocio"), h("h1", null, "Qué surtir"))),
    cuerpo,
  );
}
