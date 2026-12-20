/**
 * Compras → Resumen (#/compras): el tablero del negocio.
 *
 *   1. ¿Cuánto me quedó?         vendiste − costo − gastos = te quedó
 *   2. Para no perder            punto de equilibrio del mes, con barra
 *   3. Cuatro números            compras, gastos, frascos y decants
 *   4. Mes por mes               ganancia de ventas contra gastos
 *   5. ¿En qué se va el dinero?  gastos por categoría
 *   6. Tu dinero ahorita         mercancía en mano, fiados, por cobrar
 *   7. ¿Qué significa…?          explicación de cada número
 *
 * No hay consultas nuevas en la base: usa reporte_ventas, resumen_gastos
 * y las listas de gastos y compras que ya existían. Lo único nuevo que
 * se guarda es "cuánto gastas al mes" si Jorge lo escribe (en el aparato).
 */
import type { Reporte, ResumenGastos } from "../../../compartido/tipos";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { nombreCategoria, valorInventario } from "../../negocio/gastos";
import { etiquetaRango, fechaISO, margenPorcentaje, nombreMes, variacion, type Rango } from "../../negocio/reportes";
import {
  PERIODOS_TABLERO,
  comprasPorMes,
  gastoMensual,
  gastosPorMes,
  hayEquilibrio,
  inicioDeMeses,
  leerGastoPropio,
  mesesDelRango,
  proyeccionDelMes,
  puntoDeEquilibrio,
  rangoAnterior,
  rangoTablero,
  ultimosMeses,
  type Equilibrio,
  type GastoMensual,
  type PeriodoTablero,
  type SinEquilibrio,
} from "../../negocio/tablero";
import { estado, servicios } from "../estado";
import { avisar, cargando, fmtPesos, fmtPorcentaje, h, vaciar } from "../ui";
import { renglones } from "./decants-resumen";
import type { PedidoAdmin } from "../../../compartido/tipos";
import type { ResumenCobrado } from "../../negocio/cobrado";
import { calcularCobrado, cargarPedidosParaCobros } from "./cobrado";
import "../../decants-rapida.css";
import "../../tablero.css";

const CLAVE_GASTO = "cyc-gasto-mensual";
const enteros = new Intl.NumberFormat("es-MX");
let periodo: PeriodoTablero = "mes"; // se recuerda mientras el panel esté abierto

function gastoPropio(): number | null {
  try {
    return leerGastoPropio(localStorage.getItem(CLAVE_GASTO));
  } catch {
    return null;
  }
}
function guardarGastoPropio(n: number | null) {
  try {
    if (n === null) localStorage.removeItem(CLAVE_GASTO);
    else localStorage.setItem(CLAVE_GASTO, String(n));
  } catch {
    /* modo privado: no pasa nada, se usa el promedio */
  }
}

const plural = (n: number, uno: string, varios: string) => `${enteros.format(n)} ${n === 1 ? uno : varios}`;
const listaMeses = (meses: string[]) => meses.map((m) => nombreMes(m)).join(", ").replace(/, ([^,]*)$/, " y $1");

function cambio(actual: number, anterior: number | null, alReves = false): HTMLElement | null {
  if (anterior === null) return null;
  const v = variacion(actual, anterior);
  if (v === null) return h("span", { clase: "tb-cambio neutro" }, "sin periodo anterior para comparar");
  const sube = v > 0.0005;
  const baja = v < -0.0005;
  // en gastos, subir es malo
  const bueno = alReves ? baja : sube;
  const malo = alReves ? sube : baja;
  return h(
    "span",
    { clase: `tb-cambio ${bueno ? "bien" : malo ? "mal" : "neutro"}` },
    `${sube ? "▲" : baja ? "▼" : "="} ${fmtPorcentaje(Math.abs(v))} vs. periodo anterior (${fmtPesos(anterior)})`,
  );
}

function tile(titulo: string, valor: string, nota: string | null, extra: HTMLElement | null = null, href?: string): HTMLElement {
  const hijos = [h("p", { clase: "tarjeta-titulo" }, titulo), h("p", { clase: "tb-valor" }, valor), nota ? h("p", { clase: "tarjeta-nota" }, nota) : null, extra];
  return href ? h("a", { clase: "tb-tile tb-tile-enlace", href }, ...hijos) : h("div", { clase: "tb-tile" }, ...hijos);
}

// ------------------------------------------------------------ 1. resultado
function tarjetaResultado(r: Reporte, g: ResumenGastos, gAnt: ResumenGastos | null, cob: ResumenCobrado | null): HTMLElement {
  const s = r.resumen;
  const neto = s.margen - g.total;
  const netoAnt = gAnt ? r.anterior.margen - gAnt.total : null;
  const pct = margenPorcentaje(s);
  const pt = r.porTipo;
  const linea = (signo: string, nombre: string, valor: number, nota?: string, clase = "") =>
    h(
      "div",
      { clase: `tb-linea ${clase}`.trim() },
      h("span", { clase: "tb-signo", "aria-hidden": "true" }, signo),
      h("span", { clase: "tb-nombre" }, nombre, nota ? h("small", null, nota) : null),
      h("span", { clase: "tb-monto" }, fmtPesos(valor)),
    );
  return h(
    "section",
    { clase: "panel tb-resultado" },
    h("h2", null, "¿Cuánto me quedó?"),
    h("p", { clase: `tb-grande${neto < 0 ? " perdida" : ""}` }, fmtPesos(neto)),
    h("p", { clase: "tb-sub" }, neto < 0 ? "Perdiste dinero en este periodo: los gastos fueron más que la ganancia de tus ventas." : "Lo que de verdad te queda después de pagar la mercancía vendida y los gastos.", " ", cambio(neto, netoAnt)),
    h(
      "div",
      { clase: "tb-cuenta" },
      linea(
        "",
        "Vendiste",
        s.ingresos,
        pt ? `${plural(pt.frascos.ventas, "frasco", "frascos")} · ${plural(pt.decants.ventas, "decant", "decants")}` : plural(s.ventas, "venta", "ventas"),
      ),
      linea("−", "Lo que te costó lo vendido", s.costo, "Lo que pagaste por esos perfumes"),
      linea("=", "Ganancia de tus ventas", s.margen, pct === null ? undefined : `De cada $100 te quedan $${Math.round(pct * 100)}`, "subtotal"),
      ...(cob && cob.ventas > 0
        ? [
            linea("", "· ya cobrada", cob.gananciaYaCobrada, `Te pagaron ${fmtPesos(cob.vendidoCobrado)} de lo que vendiste`, "detalle cobrada"),
            linea(
              "",
              "· por cobrar",
              cob.gananciaPorCobrar,
              cob.vendidoPorCobrar > 0 ? `Te deben ${fmtPesos(cob.vendidoPorCobrar)} (fiado)` : "Nadie te debe de este periodo",
              `detalle${cob.gananciaPorCobrar > 0 ? " pendiente" : ""}`,
            ),
          ]
        : []),
      linea("−", "Gastos operativos", g.total, g.porCategoria.length ? g.porCategoria.slice(0, 3).map((c) => nombreCategoria(c.categoria)).join(", ") : "Uber, jeringas, bolsas…"),
      linea("=", "Te quedó", neto, "Ganancia neta", `total${neto < 0 ? " perdida" : ""}`),
    ),
    cob ? cuentaCobrada(cob, g) : null,
  );
}

/** Lo mismo pero solo con el dinero que de verdad te entró (lo que debe cuadrar con tu caja). */
function cuentaCobrada(cob: ResumenCobrado, g: ResumenGastos): HTMLElement {
  const neto = cob.gananciaCobrada - g.total;
  const extra = [
    cob.cobradoDeAntes > 0 ? `${fmtPesos(cob.cobradoDeAntes)} de abonos de ventas de antes` : "",
    cob.cobradoAnticipos > 0 ? `${fmtPesos(cob.cobradoAnticipos)} de anticipos` : "",
  ].filter(Boolean);
  const renglon = (signo: string, nombre: string, valor: number, nota: string | null, clase = "") =>
    h(
      "div",
      { clase: `tb-linea ${clase}`.trim() },
      h("span", { clase: "tb-signo", "aria-hidden": "true" }, signo),
      h("span", { clase: "tb-nombre" }, nombre, nota ? h("small", null, nota) : null),
      h("span", { clase: "tb-monto" }, fmtPesos(valor)),
    );
  return h(
    "div",
    { clase: "tb-cobrado" },
    h("p", { clase: "tb-cobrado-titulo" }, "Con lo que ya te pagaron"),
    h(
      "div",
      { clase: "tb-cuenta" },
      renglon("", "Te pagaron", cob.cobrado, `${plural(cob.pagos, "pago", "pagos")}${extra.length ? ` · incluye ${extra.join(" y ")}` : ""}`),
      renglon("", "De eso es ganancia", cob.gananciaCobrada, "Lo demás regresa lo que te costó la mercancía", "subtotal"),
      renglon("−", "Gastos operativos", g.total, null),
      renglon("=", "Te quedó en la bolsa", neto, "Ganancia cobrada menos gastos", `total${neto < 0 ? " perdida" : ""}`),
    ),
    h("a", { clase: "enlace", href: "#/reportes" }, "Ver día por día en Reportes →"),
  );
}

// ------------------------------------------------------------ 2. punto de equilibrio
function explicarGasto(gm: GastoMensual): string {
  switch (gm.origen) {
    case "tuyo":
      return `${fmtPesos(gm.monto)} al mes, el número que escribiste.`;
    case "promedio":
      return `${fmtPesos(gm.monto)} al mes: el promedio de lo que registraste en ${listaMeses(gm.meses)}.`;
    case "este-mes":
      return `${fmtPesos(gm.monto)}: lo que llevas registrado este mes (aún no hay meses anteriores para sacar promedio).`;
    case "nada":
      return "Todavía no registras gastos operativos.";
  }
}

function tarjetaEquilibrio(op: {
  periodo: PeriodoTablero;
  e: Equilibrio | SinEquilibrio;
  gm: GastoMensual;
  registrado: number;
  meta: number;
  r: Reporte;
  alCambiarGasto: () => void;
}): HTMLElement {
  const { e, gm, registrado, meta, r } = op;
  const delMes = op.periodo !== "anio";
  const titulo = h("h2", null, "Cuánto debo vender para no perder");
  const editar = formularioGasto(gm, op.alCambiarGasto);

  if (!hayEquilibrio(e)) {
    const texto =
      e.motivo === "sin-gastos"
        ? "Registra tus gastos operativos (Uber, jeringas, bolsas…) o escribe cuánto gastas al mes, y aquí te digo cuánto tienes que vender para no perder."
        : e.motivo === "sin-ventas"
          ? "Cuando registres ventas, aquí te digo cuánto tienes que vender para cubrir tus gastos."
          : "Estás vendiendo sin ganancia (precio igual o menor al costo). Revisa tus precios en Panel → Precios.";
    return h("section", { clase: "panel tb-equilibrio" }, titulo, h("p", { clase: "tb-sub" }, texto), editar);
  }

  const barra = h("div", { clase: `tb-barra${e.falta ? "" : " lleno"}`, role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(Math.min(1, e.avance) * 100)) });
  const relleno = h("span", { clase: "tb-barra-relleno" });
  relleno.style.width = `${Math.min(100, e.avance * 100)}%`; // CSSOM: la CSP no deja style="…"
  barra.append(relleno);

  const proy = op.periodo === "mes" ? proyeccionDelMes(r.resumen.ingresos, r.resumen.margen, new Date()) : null;
  const cuando = op.periodo === "mes" ? "este mes" : op.periodo === "mes-pasado" ? "el mes pasado" : "este año";

  const estadoTexto = e.falta
    ? h(
        "p",
        { clase: "tb-estado falta" },
        h("strong", null, `Te faltan ${fmtPesos(e.falta.ventas)} en ventas`),
        ` (unas ${plural(e.falta.piezas, "venta", "ventas")} más) para cubrir tus gastos ${cuando}.`,
      )
    : h("p", { clase: "tb-estado listo" }, h("strong", null, "¡Ya cubriste tus gastos!"), ` Te sobran ${fmtPesos(e.sobra)}: desde aquí, cada venta es ganancia.`);

  const metaTexto =
    op.periodo === "mes"
      ? registrado > gm.monto
        ? `Gastos a cubrir: ${fmtPesos(meta)}, lo que ya llevas este mes (es más que tu mes normal de ${fmtPesos(gm.monto)}).`
        : `Gastos a cubrir: ${explicarGasto(gm)}${registrado > 0 ? ` Llevas ${fmtPesos(registrado)} registrados este mes.` : ""}`
      : `Gastos a cubrir: ${fmtPesos(meta)}, lo que registraste ${cuando}.`;

  return h(
    "section",
    { clase: "panel tb-equilibrio" },
    titulo,
    h(
      "p",
      { clase: "tb-grande" },
      fmtPesos(e.ventasNecesarias),
      h("span", { clase: "tb-grande-sub" }, delMes ? " al mes" : " en el año"),
    ),
    h("p", { clase: "tb-sub" }, `Unas ${plural(e.piezasNecesarias, "venta", "ventas")}. Con eso la ganancia de tus ventas alcanza justo para pagar tus gastos: ni ganas ni pierdes.`),
    barra,
    h("p", { clase: "tb-barra-texto" }, `Ganancia de tus ventas: ${fmtPesos(r.resumen.margen)} de ${fmtPesos(e.meta)} que necesitas (${fmtPorcentaje(Math.min(9.99, e.avance))})`),
    estadoTexto,
    proy
      ? h(
          "p",
          { clase: "tb-proyeccion" },
          `Al ritmo que vas (día ${proy.dia} de ${proy.diasDelMes}) cerrarías el mes con unos ${fmtPesos(proy.ingresos)} vendidos`,
          proy.ingresos >= e.ventasNecesarias ? ": alcanzas. 👍" : `: te quedarías ${fmtPesos(e.ventasNecesarias - proy.ingresos)} abajo.`,
        )
      : null,
    h(
      "details",
      { clase: "tb-como" },
      h("summary", null, "¿Cómo lo calculé?"),
      h("p", null, metaTexto),
      h("p", null, `De cada $100 que vendes, $${Math.round(e.margen * 100)} son ganancia (tu margen${r.resumen.ventas ? "" : " de los últimos 12 meses"}). Para que esa ganancia sume ${fmtPesos(e.meta)}, necesitas vender ${fmtPesos(e.ventasNecesarias)}.`),
      h("p", null, `Cada venta te deja en promedio ${fmtPesos(e.gananciaPorVenta)} de ganancia: ${fmtPesos(e.meta)} ÷ ${fmtPesos(e.gananciaPorVenta)} ≈ ${plural(e.piezasNecesarias, "venta", "ventas")}.`),
      editar,
    ),
  );
}

function formularioGasto(gm: GastoMensual, alCambiar: () => void): HTMLElement {
  const propio = gm.origen === "tuyo";
  const input = h("input", { type: "number", inputmode: "decimal", min: "1", step: "1", placeholder: gm.monto > 0 && !propio ? String(Math.round(gm.monto)) : "p. ej. 2500", value: propio ? String(gm.monto) : "", "aria-label": "Cuánto gastas al mes" });
  return h(
    "form",
    {
      clase: "tb-gasto-form",
      al: {
        submit: (ev) => {
          ev.preventDefault();
          guardarGastoPropio(leerGastoPropio(input.value));
          alCambiar();
        },
      },
    },
    h("label", null, "¿Cuánto gastas al mes en operar? ", h("small", null, "Opcional. Si pagas algo fijo (renta, internet, sueldo) súmalo aquí. Si lo dejas vacío uso tus gastos registrados.")),
    h(
      "div",
      { clase: "tb-gasto-fila" },
      h("span", { clase: "tb-pesos", "aria-hidden": "true" }, "$"),
      input,
      h("button", { type: "submit", clase: "boton boton-primario boton-chico" }, "Usar"),
      propio
        ? h(
            "button",
            {
              type: "button",
              clase: "boton boton-fantasma boton-chico",
              al: {
                click: () => {
                  guardarGastoPropio(null);
                  alCambiar();
                },
              },
            },
            "Usar mis gastos registrados",
          )
        : null,
    ),
  );
}

// ------------------------------------------------------------ 4. mes por mes
function graficaMeses(meses: string[], ganancia: number[], gastos: number[], compras: number[]): HTMLElement {
  const max = Math.max(0, ...ganancia, ...gastos);
  const alto = (v: number) => `${max > 0 ? Math.max(v > 0 ? 3 : 0, (Math.max(0, v) / max) * 100) : 0}%`;
  const anio = Number(meses[meses.length - 1]!.slice(0, 4));
  return h(
    "div",
    { clase: "tb-pares-caja" },
    h(
      "div",
      { clase: "tb-pares", role: "list", "aria-label": "Ganancia de ventas contra gastos, por mes" },
      ...meses.map((m, i) => {
        const gan = ganancia[i] ?? 0;
        const gas = gastos[i] ?? 0;
        const neto = gan - gas;
        const b1 = h("span", { clase: "tb-par-barra ganancia" });
        const b2 = h("span", { clase: "tb-par-barra gasto" });
        b1.style.height = alto(gan);
        b2.style.height = alto(gas);
        const detalle = `${nombreMes(m, anio)}: ganancia de ventas ${fmtPesos(gan)}, gastos ${fmtPesos(gas)}, te quedó ${fmtPesos(neto)}${compras[i] ? `, compraste ${fmtPesos(compras[i]!)} de mercancía` : ""}`;
        return h(
          "div",
          { clase: "tb-par", role: "listitem", title: detalle, "aria-label": detalle },
          h("span", { clase: `tb-par-neto${neto < 0 ? " perdida" : ""}` }, gan || gas ? `${neto < 0 ? "−" : ""}$${compactoPesos(Math.abs(neto))}` : ""),
          h("span", { clase: "tb-par-pista" }, b1, b2),
          h("span", { clase: "tb-par-mes" }, nombreMes(m, anio)),
        );
      }),
    ),
    h(
      "p",
      { clase: "tb-leyenda" },
      h("span", { clase: "tb-punto ganancia" }),
      "Ganancia de ventas ",
      h("span", { clase: "tb-punto gasto" }),
      "Gastos operativos · arriba, lo que te quedó",
    ),
  );
}

function compactoPesos(v: number): string {
  if (v >= 10_000) return `${Math.round(v / 1000)}K`;
  if (v >= 1_000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(v));
}

// ------------------------------------------------------------ 7. glosario
function glosario(): HTMLElement {
  const termino = (t: string, d: string) => [h("dt", null, t), h("dd", null, d)];
  return h(
    "details",
    { clase: "panel tb-glosario" },
    h("summary", null, "¿Qué significa cada número?"),
    h(
      "dl",
      null,
      ...termino("Vendiste", "Todo lo que te pagaron por ventas entregadas en el periodo (frascos y decants)."),
      ...termino("Lo que te costó lo vendido", "Lo que pagaste al proveedor por los perfumes que vendiste. En decants, la parte del frasco que usaste."),
      ...termino("Ganancia de tus ventas", "Vendiste menos lo que te costó. También se llama ganancia bruta o margen."),
      ...termino("Gastos operativos", "Lo que gastas para poder vender y que no es mercancía: Uber, jeringas, atomizadores, bolsas, publicidad, ayuda."),
      ...termino("Te quedó (ganancia neta)", "La ganancia de tus ventas menos los gastos operativos. Es tu ganancia real."),
      ...termino("Compraste mercancía", "Dinero que pusiste en perfumes para vender. No se resta como gasto: se resta poco a poco, como “lo que te costó lo vendido”, cuando vendes cada pieza. Si se restara al comprar, contaría dos veces."),
      ...termino("Cuánto debo vender para no perder", "El punto de equilibrio: lo que tienes que vender para que la ganancia de tus ventas pague justo tus gastos. Si vendes menos, pierdes; si vendes más, todo lo de arriba es ganancia."),
      ...termino("Margen", "De cada $100 que vendes, cuántos son ganancia. Si subes precios o compras más barato, sube el margen y necesitas vender menos para no perder."),
      ...termino("Mercancía en mano", "Los perfumes que tienes guardados, con lo que te costaron. Es dinero tuyo que todavía no regresa: se vuelve dinero cuando los vendes."),
      ...termino("Te deben", "Ventas que ya entregaste pero no te han pagado completas (fiado)."),
      ...termino("Ganancia ya cobrada / por cobrar", "La ganancia de una venta fiada se reparte según lo que te han pagado. Si te pagaron la mitad, ya cobraste la mitad de su ganancia y la otra mitad está por cobrar."),
      ...termino("Te quedó en la bolsa", "La ganancia del dinero que de verdad te entró en el periodo (ventas, abonos y anticipos) menos los gastos. Es el número que debe cuadrar con tu caja y tu banco."),
    ),
  );
}

// ------------------------------------------------------------ vista
export function seccionResumenCompras(alSesionVencida: () => void): HTMLElement {
  const cuerpo = h("div", { clase: "tablero" });
  const etiqueta = h("p", { clase: "tb-rango" });
  const selector = h("div", { clase: "pestanas pestanas-chicas", role: "tablist", "aria-label": "Periodo" });

  function pintarSelector() {
    vaciar(
      selector,
      ...PERIODOS_TABLERO.map((p) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana${p.clave === periodo ? " activa" : ""}`,
            "aria-selected": String(p.clave === periodo),
            al: {
              click: () => {
                if (periodo === p.clave) return;
                periodo = p.clave;
                pintarSelector();
                void cargar();
              },
            },
          },
          p.nombre,
        ),
      ),
    );
  }

  // los pedidos (con sus pagos) se piden una vez por visita; cambiar de periodo solo recalcula
  let pedidos: Promise<PedidoAdmin[] | null> | null = null;
  const pedidosConPagos = () => (pedidos ??= cargarPedidosParaCobros().catch((e) => {
    // se dice: antes fallaba en silencio y la parte de "cobrado" simplemente no salía
    avisar(`No se pudo calcular lo cobrado: ${mensajeDe(e)}`, "error");
    pedidos = null;
    return null;
  }));

  let turno = 0;
  async function cargar() {
    const mio = ++turno;
    const hoy = new Date();
    const rango = rangoTablero(periodo, hoy);
    const anterior = rangoAnterior(rango);
    const meses = ultimosMeses(rango.hasta, Math.max(6, periodo === "anio" ? mesesDelRango(rango) : 6));
    etiqueta.textContent = etiquetaRango(rango);
    vaciar(cuerpo, cargando("Sumando tus números…"));
    try {
      const [r, g, gAnt, listaGastos, listaCompras, lista] = await Promise.all([
        servicios.reportes.obtener(rango, "todo"),
        servicios.gastos.resumen(rango.desde, rango.hasta),
        servicios.gastos.resumen(anterior.desde, anterior.hasta),
        // sin .catch: si fallan, el tablero lo dice (antes se pintaba con gastos en $0, una ganancia falsa)
        servicios.gastos.listarGastos(inicioDeMeses(meses), rango.hasta),
        servicios.gastos.listarCompras(inicioDeMeses(meses), rango.hasta),
        pedidosConPagos(),
      ]);
      if (mio !== turno) return;
      const cob = lista ? calcularCobrado(lista, rango, "todo") : null;
      pintar({ rango, meses, r, g, gAnt, cob, gastosMes: gastosPorMes(listaGastos, meses), comprasMes: comprasPorMes(listaCompras, meses) });
    } catch (e) {
      if (mio !== turno) return;
      vaciar(cuerpo, h("div", { clase: "vacio" }, h("p", null, mensajeDe(e)), h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void cargar() } }, "Reintentar")));
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  function pintar(d: { rango: Rango; meses: string[]; r: Reporte; g: ResumenGastos; gAnt: ResumenGastos | null; cob: ResumenCobrado | null; gastosMes: number[]; comprasMes: number[] }) {
    const { r, g, gAnt, meses } = d;
    const s = r.resumen;

    // ---- punto de equilibrio: el mes en curso usa tu mes normal (o lo registrado, si ya es más)
    const mesDeHoy = fechaISO(new Date()).slice(0, 7);
    const gm = gastoMensual(meses, d.gastosMes, mesDeHoy, gastoPropio());
    const meta = periodo === "mes" ? Math.max(g.total, gm.monto) : g.total;
    const base12 = r.porMes.reduce((x, m) => ({ ingresos: x.ingresos + m.ingresos, margen: x.margen + m.margen, ventas: x.ventas + m.ventas }), { ingresos: 0, margen: 0, ventas: 0 });
    const e = puntoDeEquilibrio(meta, { ingresos: s.ingresos, margen: s.margen, ventas: s.ventas }, base12);

    // ---- mes por mes: la ganancia sale del reporte (últimos 12 meses)
    const gananciaMes = meses.map((m) => r.porMes.find((x) => x.mes === m)?.margen ?? 0);

    const pt = r.porTipo;
    const inv = valorInventario(estado.perfumes);
    const p = r.pendiente;

    vaciar(
      cuerpo,
      ...(s.ventas === 0 && g.total === 0
        ? [h("div", { clase: "aviso-reporte aviso-suave" }, h("strong", null, "Todavía no hay ventas ni gastos en este periodo. "), "Se llena solo cuando vendes y registras tus gastos.")]
        : []),
      h(
        "div",
        { clase: "tb-fila-2" },
        tarjetaResultado(r, g, gAnt, d.cob),
        tarjetaEquilibrio({ periodo, e, gm, registrado: g.total, meta, r, alCambiarGasto: () => void cargar() }),
      ),
      h(
        "div",
        { clase: "tb-tiles" },
        tile(
          "Compraste mercancía",
          fmtPesos(g.compras.total),
          g.compras.compras ? `${plural(g.compras.piezas, "pieza", "piezas")} en ${plural(g.compras.compras, "compra", "compras")}` : "Sin compras en el periodo",
          null,
          "#/inventario/ajustes/recepcion",
        ),
        tile("Gastos operativos", fmtPesos(g.total), g.porCategoria.length ? `${plural(g.porCategoria.reduce((n, c) => n + c.gastos, 0), "gasto", "gastos")}` : "Sin gastos registrados", cambio(g.total, gAnt?.total ?? null, true), "#/compras/gastos"),
        tile("Frascos", fmtPesos(pt?.frascos.ingresos ?? 0), pt ? `${plural(pt.frascos.ventas, "vendido", "vendidos")} · ganaste ${fmtPesos(pt.frascos.margen)}` : null),
        tile("Decants", fmtPesos(pt?.decants.ingresos ?? 0), pt ? `${plural(pt.decants.ventas, "vendido", "vendidos")} · ganaste ${fmtPesos(pt.decants.margen)}` : null),
      ),
      h(
        "div",
        { clase: "tb-fila-graficas" },
        h(
          "section",
          { clase: "panel" },
          h("h2", null, "Mes por mes"),
          h("p", { clase: "panel-ayuda" }, "Si la barra oscura (ganancia) es más alta que la clara (gastos), ese mes ganaste."),
          graficaMeses(meses, gananciaMes, d.gastosMes, d.comprasMes),
        ),
        h(
          "section",
          { clase: "panel" },
          h("div", { clase: "panel-cabecera" }, h("h2", null, "¿En qué se va el dinero?"), h("a", { clase: "enlace", href: "#/compras/gastos" }, "Registrar →")),
          h("p", { clase: "panel-ayuda" }, "Tus gastos operativos del periodo."),
          g.porCategoria.length
            ? renglones(
                g.porCategoria.map((c) => ({ nombre: nombreCategoria(c.categoria), valor: c.total, texto: fmtPesos(c.total), nota: g.total > 0 ? fmtPorcentaje(c.total / g.total) : undefined })),
                "Gastos por categoría",
              )
            : h("p", { clase: "reporte-vacio" }, "Sin gastos en este periodo."),
        ),
      ),
      h(
        "section",
        { clase: "tb-ahorita" },
        h("h2", null, "Tu dinero ahorita", h("small", null, " · hoy, sin importar el periodo")),
        h(
          "div",
          { clase: "tb-tiles" },
          tile("Mercancía en mano", fmtPesos(inv.costo), `${plural(inv.piezas, "pieza", "piezas")} · valen ${fmtPesos(inv.venta)} a precio de venta`, null, "#/inventario"),
          tile("Te deben (fiado)", fmtPesos(p.fiado), p.deudores ? plural(p.deudores, "persona", "personas") : "Nadie te debe", null, "#/deudores"),
          tile("Por cobrar en pedidos", fmtPesos(p.porCobrar), `${plural(p.enCurso, "pedido en curso", "pedidos en curso")}`, null, "#/pedidos"),
          tile("Anticipos recibidos", fmtPesos(p.anticipos), "De pedidos que aún no entregas", null, "#/preventa"),
        ),
      ),
      glosario(),
      h("p", { clase: "tb-pie" }, h("a", { clase: "enlace", href: "#/reportes" }, "Más detalle (más vendidos, clientes, ciudades) en Reportes →")),
    );
  }

  pintarSelector();
  void cargar();
  return h("div", { clase: "tb-contenedor" }, h("div", { clase: "tb-controles" }, selector, etiqueta), cuerpo);
}
