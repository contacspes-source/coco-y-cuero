/**
 * Compras y gastos, en dos pestañas:
 *
 *   #/compras         Resumen: tablero del negocio (ver tablero-compras.ts):
 *                     cuánto te quedó, punto de equilibrio, gastos, fiados.
 *   (Mercancía se movió a Precios e inventario → Ajustes → Recepción:
 *    #/compras/mercancia lleva ahí.)
 *   #/compras/gastos  Gastos operativos: Uber, jeringas, atomizadores,
 *                     empaque, publicidad, mano de obra…
 *
 * Pensada para el iPad y el teléfono: botones grandes, buscador en vez
 * de listas y teclado numérico en los montos. Lo último que agregas queda
 * arriba, junto al buscador; un perfume que no está en el catálogo se da
 * de alta ahí mismo ("＋ Dar de alta…" en el buscador).
 */
import type { CategoriaGasto, FormaPago, Gasto } from "../../../compartido/tipos";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { CATEGORIAS_GASTO, nombreCategoria, totalesPorCategoria } from "../../negocio/gastos";
import { leerNumero } from "../../negocio/precios-costos";
import { etiquetaRango, rangoDe } from "../../negocio/reportes";
import { FORMAS_PAGO } from "../../negocio/ventas";
import { servicios } from "../estado";
import { avisar, cargando, confirmar, conBotonOcupado, fmtPesos, h, marcarErrores, vaciar } from "../ui";
import { seccionResumenCompras } from "./tablero-compras";

export type PestanaCompras = "resumen" | "gastos";

type PeriodoLista = "mes" | "mes-pasado" | "anio";
const PERIODOS_LISTA: { clave: PeriodoLista; nombre: string }[] = [
  { clave: "mes", nombre: "Este mes" },
  { clave: "mes-pasado", nombre: "Mes pasado" },
  { clave: "anio", nombre: "Este año" },
];
// se recuerdan mientras el panel esté abierto
let periodoGastos: PeriodoLista = "mes";

const fechaCorta = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" });
const deISO = (s: string) => {
  const [a, m, d] = s.split("-").map(Number);
  return new Date(a!, m! - 1, d!);
};

function selectorPeriodo(actual: PeriodoLista, alElegir: (p: PeriodoLista) => void): HTMLElement {
  return h(
    "div",
    { clase: "pestanas pestanas-chicas", role: "tablist" },
    PERIODOS_LISTA.map((p) =>
      h(
        "button",
        { type: "button", role: "tab", clase: `pestana${p.clave === actual ? " activa" : ""}`, "aria-selected": String(p.clave === actual), al: { click: () => alElegir(p.clave) } },
        p.nombre,
      ),
    ),
  );
}

function tarjeta(titulo: string, valor: string, notaTexto: string, clase = ""): HTMLElement {
  return h("div", { clase: `tarjeta-resumen ${clase}`.trim() }, h("p", { clase: "tarjeta-titulo" }, titulo), h("p", { clase: "tarjeta-valor" }, valor), h("p", { clase: "tarjeta-nota" }, notaTexto));
}

function errorCargando(caja: HTMLElement, e: unknown, reintentar: () => void, alSesionVencida: () => void) {
  vaciar(caja, h("div", { clase: "vacio" }, h("p", null, mensajeDe(e)), h("button", { type: "button", clase: "boton boton-fantasma", al: { click: reintentar } }, "Reintentar")));
  if (esDeSesion(e)) alSesionVencida();
}

export function vistaCompras(pestana: PestanaCompras, alSesionVencida: () => void): HTMLElement {
  const pestana_ = (ruta: string, clave: PestanaCompras, nombre: string) =>
    h("a", { href: ruta, role: "tab", clase: `pestana${pestana === clave ? " activa" : ""}`, "aria-selected": String(pestana === clave) }, nombre);
  const pestanas = h(
    "div",
    { clase: "pestanas", role: "tablist" },
    pestana_("#/compras", "resumen", "Resumen"),
    // la mercancía se registra en Precios e inventario → Ajustes → Recepción
    h("a", { href: "#/inventario/ajustes/recepcion", clase: "pestana pestana-salto" }, "Recibir mercancía →"),
    pestana_("#/compras/gastos", "gastos", "Gastos operativos"),
  );
  return h(
    "section",
    { clase: "vista vista-compras" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Negocio"), h("h1", null, pestana === "resumen" ? "Cómo va el negocio" : "Compras y gastos")),
    ),
    pestanas,
    pestana === "resumen" ? seccionResumenCompras(alSesionVencida) : gastos(alSesionVencida),
  );
}

// =================================================================
// Gastos operativos
// =================================================================

function gastos(alSesionVencida: () => void): HTMLElement {
  const hoy = servicios.gastos.hoyISO();
  let categoria: CategoriaGasto | null = null;
  let forma: FormaPago | null = "efectivo";

  const monto = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$0", clase: "gasto-monto" });
  const concepto = h("input", { maxlength: 120, autocomplete: "off", placeholder: "En qué fue" });
  const fecha = h("input", { type: "date", value: hoy, max: hoy });
  const guardar = h("button", { type: "submit", clase: "boton boton-primario" }, "Guardar gasto");

  const botonesCategoria = new Map<CategoriaGasto, HTMLButtonElement>();
  const chipsCategoria = h(
    "div",
    { clase: "chips-forma chips-categoria", role: "radiogroup", "aria-label": "Categoría" },
    CATEGORIAS_GASTO.map((c) => {
      const b = h(
        "button",
        { type: "button", clase: "chip-forma", role: "radio", title: c.ejemplos, al: { click: () => { categoria = c.clave; refrescarChips(); concepto.focus(); } } },
        c.nombre,
      );
      botonesCategoria.set(c.clave, b);
      return b;
    }),
  );
  const botonesForma = new Map<FormaPago, HTMLButtonElement>();
  const chipsForma = h(
    "div",
    { clase: "chips-forma", role: "radiogroup", "aria-label": "Cómo pagaste" },
    (["efectivo", "transferencia", "tarjeta"] as FormaPago[]).map((v) => {
      const b = h("button", { type: "button", clase: "chip-forma", role: "radio", al: { click: () => { forma = forma === v ? null : v; refrescarChips(); } } }, FORMAS_PAGO[v]);
      botonesForma.set(v, b);
      return b;
    }),
  );
  function refrescarChips() {
    for (const [v, b] of botonesCategoria) {
      b.classList.toggle("elegida", v === categoria);
      b.setAttribute("aria-checked", String(v === categoria));
    }
    for (const [v, b] of botonesForma) {
      b.classList.toggle("elegida", v === forma);
      b.setAttribute("aria-checked", String(v === forma));
    }
    const c = CATEGORIAS_GASTO.find((x) => x.clave === categoria);
    concepto.placeholder = c ? `Ej. ${c.ejemplos}` : "En qué fue";
  }

  const form: HTMLFormElement = h(
    "form",
    {
      clase: "panel panel-angosto gasto-form",
      novalidate: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          const m = leerNumero(monto.value);
          try {
            await conBotonOcupado(guardar, "Guardando…", () =>
              servicios.gastos.registrarGasto({ fecha: fecha.value, categoria, concepto: concepto.value, monto: m ?? Number.NaN, forma }),
            );
            avisar(`Gasto de ${fmtPesos(m)} guardado.`, "exito");
            monto.value = "";
            concepto.value = "";
            categoria = null;
            refrescarChips();
            void cargarLista();
          } catch (err) {
            if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
            else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    h("h2", null, "Registrar gasto"),
    h("p", { clase: "panel-ayuda" }, "Todo lo que pagas para operar y no es perfume: Uber, jeringas, atomizadores, bolsas, guías, anuncios, mano de obra. En Reportes se resta de la ganancia."),
    h("div", { clase: "campo", dataset: { campo: "monto" } }, h("label", { for: "gasto-monto" }, "¿Cuánto?"), Object.assign(monto, { id: "gasto-monto" }), h("p", { clase: "campo-error", role: "alert" })),
    h("div", { clase: "campo", dataset: { campo: "categoria" } }, h("label", null, "¿En qué?"), chipsCategoria, h("p", { clase: "campo-error", role: "alert" })),
    h("div", { clase: "campo", dataset: { campo: "concepto" } }, h("label", { for: "gasto-concepto" }, "Detalle"), Object.assign(concepto, { id: "gasto-concepto" }), h("p", { clase: "campo-ayuda" }, "Si lo dejas vacío se guarda con el nombre de la categoría."), h("p", { clase: "campo-error", role: "alert" })),
    h(
      "div",
      { clase: "campos-2" },
      h("div", { clase: "campo", dataset: { campo: "forma" } }, h("label", null, "¿Cómo pagaste?"), chipsForma),
      h("div", { clase: "campo", dataset: { campo: "fecha" } }, h("label", { for: "gasto-fecha" }, "Fecha"), Object.assign(fecha, { id: "gasto-fecha" }), h("p", { clase: "campo-error", role: "alert" })),
    ),
    h("div", { clase: "panel-pie" }, guardar),
  );
  refrescarChips();

  // ---------------------------------------------------- gastos del periodo
  const resumen = h("div", { clase: "tarjetas-resumen tarjetas-3" });
  const cabeceraLista = h("div", { clase: "panel-cabecera" });
  const cajaLista = h("div");

  async function borrar(g: Gasto) {
    const ok = await confirmar({ titulo: "¿Borrar este gasto?", texto: `${g.concepto} · ${fmtPesos(g.monto)}`, aceptar: "Borrar", peligro: true });
    if (!ok) return;
    try {
      await servicios.gastos.borrarGasto(g.id);
      avisar("Gasto borrado.", "exito");
      void cargarLista();
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  let turno = 0;
  async function cargarLista() {
    const mio = ++turno;
    const r = rangoDe(periodoGastos, new Date());
    vaciar(cabeceraLista, h("h2", null, "Gastos"), selectorPeriodo(periodoGastos, (p) => { periodoGastos = p; void cargarLista(); }));
    vaciar(cajaLista, cargando());
    try {
      const lista = await servicios.gastos.listarGastos(r.desde, r.hasta);
      if (mio !== turno) return;
      const total = lista.reduce((s, g) => s + g.monto, 0);
      const porCat = totalesPorCategoria(lista);
      const mayor = porCat[0];
      const manoObra = porCat.find((c) => c.categoria === "mano_obra");
      vaciar(
        resumen,
        tarjeta("Gastos del periodo", fmtPesos(total), `${lista.length} ${lista.length === 1 ? "gasto" : "gastos"} · ${etiquetaRango(r)}`),
        tarjeta("Donde más gastas", mayor ? nombreCategoria(mayor.categoria) : "—", mayor ? `${fmtPesos(mayor.total)} (${Math.round((mayor.total / (total || 1)) * 100)} %)` : "Sin gastos todavía"),
        tarjeta("Mano de obra", fmtPesos(manoObra?.total ?? 0), manoObra ? `${manoObra.gastos} ${manoObra.gastos === 1 ? "pago" : "pagos"}` : "Cuando contrates a alguien, regístralo aquí"),
      );
      vaciar(
        cajaLista,
        ...(porCat.length
          ? [h(
              "ul",
              { clase: "gasto-categorias" },
              porCat.map((c) => h("li", null, h("span", { clase: "chip-estado e-consultado" }, nombreCategoria(c.categoria)), h("strong", null, fmtPesos(c.total)))),
            )]
          : []),
        lista.length
          ? h(
              "div",
              { clase: "lista gasto-lista", role: "list" },
              lista.map((g) =>
                h(
                  "div",
                  { clase: "gasto-renglon", role: "listitem" },
                  h("span", { clase: "compra-fecha" }, fechaCorta.format(deISO(g.fecha))),
                  h("span", { clase: "compra-quien" }, h("strong", null, g.concepto), h("span", { clase: "ac-detalle" }, [nombreCategoria(g.categoria), g.forma ? FORMAS_PAGO[g.forma] : null].filter(Boolean).join(" · "))),
                  h("strong", { clase: "compra-total" }, fmtPesos(g.monto)),
                  h("button", { type: "button", clase: "boton-quitar", "aria-label": `Borrar ${g.concepto}`, title: "Borrar", al: { click: () => void borrar(g) } }, "×"),
                ),
              ),
            )
          : h("p", { clase: "reporte-vacio" }, "Sin gastos en este periodo."),
      );
    } catch (e) {
      if (mio !== turno) return;
      vaciar(resumen);
      errorCargando(cajaLista, e, () => void cargarLista(), alSesionVencida);
    }
  }

  void cargarLista();
  if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => monto.focus(), 0);
  return h("div", { clase: "gastos-dos" }, form, h("div", null, resumen, h("section", { clase: "panel" }, cabeceraLista, cajaLista)));
}
