/**
 * Qué surtir (#/surtir): sugerencias de compra con el porqué, cuántas
 * piezas y cuánto cuestan. Escribes cuánto traes para invertir y se arma
 * la lista; la ajustas, se la mandas al proveedor y, cuando llega la
 * mercancía, la pasas a Recepción de productos. Las reglas están en
 * negocio/surtir.ts.
 */
import type { Cotizacion } from "../../../compartido/preventa";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { rutaAjuste } from "../../negocio/navegacion";
import { leerNumero } from "../../negocio/precios-costos";
import { guardarBorrador, leerBorrador } from "../../negocio/recepcion";
import {
  CLAVE_SURTIR,
  COBERTURAS,
  DIAS_VENTAS,
  aBorrador,
  leerPreferencias,
  planear,
  resumirSurtido,
  sugerirSurtido,
  textoParaProveedor,
  type NivelSurtir,
  type Sugerencia,
} from "../../negocio/surtir";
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
/** lo que cambiaste a mano; se conserva mientras el panel esté abierto */
const manual = new Map<number, number>();
const MAX_PIEZAS = 99;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function vistaSurtir(alSesionVencida: () => void): HTMLElement {
  const prefs = leerPreferencias(almacen);
  let cotizaciones: Cotizacion[] = [];
  let sugerencias: Sugerencia[] = [];
  let plan = new Map<number, number>();
  const avisoCotizaciones = h("p", { clase: "aviso-reporte", hidden: true }, "No se pudieron leer las cotizaciones: esta lista no las toma en cuenta.");

  const recordar = () => {
    try {
      almacen?.setItem(CLAVE_SURTIR, JSON.stringify(prefs));
    } catch {
      /* modo privado: solo no se recuerda */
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
  const lista = h("div", { clase: "surtir-grupos" });

  function calcular() {
    sugerencias = sugerirSurtido(
      { perfumes: estado.perfumes, pedidos: estado.pedidos, frascos: estado.decants.frascos, cotizaciones, notas: estado.catalogos?.notas ?? [] },
      { ahora: new Date(), dias: prefs.dias, cobertura: prefs.cobertura },
    );
  }

  function poner(s: Sugerencia, n: number, foco: string) {
    manual.set(s.presentacionId, Math.min(MAX_PIEZAS, Math.max(0, n)));
    pintar();
    // la lista se vuelve a pintar: el foco regresa al mismo botón
    lista.querySelector<HTMLElement>(`[data-foco="${foco}-${s.presentacionId}"]`)?.focus({ preventScroll: true });
  }

  function renglon(s: Sugerencia): HTMLElement {
    const n = plan.get(s.presentacionId) ?? 0;
    const nombre = `${s.marca} ${s.nombre}`;
    const casilla = h("input", {
      type: "checkbox",
      checked: n > 0,
      "aria-label": `Comprar ${nombre}`,
      dataset: { foco: `casilla-${s.presentacionId}` },
      al: { change: () => poner(s, casilla.checked ? s.piezas : 0, "casilla") },
    });
    const boton = (texto: string, etiqueta: string, cambio: number, foco: string) =>
      h(
        "button",
        { type: "button", clase: "surtir-mas", "aria-label": `${etiqueta} de ${nombre}`, disabled: n + cambio < 0 || n + cambio > MAX_PIEZAS, dataset: { foco: `${foco}-${s.presentacionId}` }, al: { click: () => poner(s, n + cambio, foco) } },
        texto,
      );
    const fueraDePresupuesto = n === 0 && s.marcada && prefs.presupuesto !== null && !manual.has(s.presentacionId);
    return h(
      "article",
      { clase: `surtir-renglon${n > 0 ? " elegido" : ""}`, role: "listitem" },
      h("label", { clase: "surtir-casilla" }, casilla),
      miniatura(s.imagenUrl, "", "mini surtir-foto"),
      h(
        "div",
        { clase: "surtir-texto" },
        h("p", { clase: "renglon-marca" }, s.marca),
        h("a", { clase: "surtir-nombre", href: `#/perfume/${s.perfumeId}` }, `${s.nombre} · ${s.ml} ml`),
        ...s.motivos.map((m) => h("p", { clase: "surtir-motivo" }, m)),
        s.pedidos.length
          ? h(
              "p",
              { clase: "surtir-pedidos" },
              ...s.pedidos.map((p) => h("a", { href: p.ruta, clase: `chip-estado ${p.conAnticipo ? "e-apartado" : "e-consultado"}` }, `${p.texto}${p.conAnticipo ? "" : " · sin anticipo"}`)),
            )
          : null,
        fueraDePresupuesto ? h("p", { clase: "surtir-fuera" }, s.costo === null ? "Sin costo registrado: agrégalo a mano" : "Ya no alcanzó el presupuesto") : null,
      ),
      h(
        "div",
        { clase: "surtir-dinero" },
        h("p", { clase: "surtir-costo" }, s.costo === null ? "Sin costo" : `${fmtPesos(s.costo)} c/u`),
        h("p", { clase: "surtir-ganas" }, s.costo === null ? `Se vende en ${fmtPesos(s.precio)}` : `ganas ${fmtPesos(s.precio - s.costo)} c/u`),
      ),
      h("div", { clase: "surtir-piezas", role: "group", "aria-label": `Piezas de ${nombre}` }, boton("−", "Una pieza menos", -1, "menos"), h("strong", null, String(n)), boton("＋", "Una pieza más", 1, "mas")),
    );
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
    plan = planear(sugerencias, prefs.presupuesto, manual);
    const r = resumirSurtido(sugerencias, plan);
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
    const texto = textoParaProveedor(sugerencias, plan);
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
      manual.size ? h("button", { type: "button", clase: "surtir-reiniciar", al: { click: () => { manual.clear(); pintar(); } } }, "Volver a lo sugerido") : null,
    );
    const grupos = GRUPOS.flatMap(([nivel, titulo, ayuda]) => {
      const suyas = sugerencias.filter((s) => s.nivel === nivel);
      if (!suyas.length) return [];
      return [
        h(
          "section",
          { clase: `surtir-grupo surtir-${nivel}` },
          h("header", null, h("h2", null, titulo, h("span", { clase: "surtir-cuantos" }, String(suyas.length))), h("p", null, ayuda)),
          h("div", { role: "list", clase: "surtir-lista" }, ...suyas.map(renglon)),
        ),
      ];
    });
    vaciar(lista, ...(grupos.length ? grupos : [h("div", { clase: "vacio" }, h("p", null, "Por ahora no hace falta surtir nada: lo que tienes alcanza para lo que vendes y lo que te han pedido."))]));
  }

  /** Lo de la lista queda como borrador en Recepción: ahí se corrige lo que de verdad llegó. */
  function pasarARecepcion() {
    const existe = (id: number) => estado.perfumes.some((p) => p.presentaciones.some((x) => x.id === id));
    guardarBorrador(almacen, aBorrador(sugerencias, plan, leerBorrador(almacen, existe)));
    location.hash = rutaAjuste("recepcion");
  }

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
