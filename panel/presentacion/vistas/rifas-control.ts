/**
 * Centro de control de Rifas (#/rifas): arriba lo que falta hacer, luego
 * las rifas con búsqueda y filtros, y al final las cuentas. Aquí solo se
 * pinta: las reglas viven en negocio/rifas-control.ts.
 */
import type { CompraDeBoleto, DatosRifas, Rifa } from "../../../compartido/tipos";
import { boletosDe, esperaA, fmtFechaSorteo, fmtNumero, NOMBRE_TIPO_AUTOMATICA, repartirRifas, resumenRifa } from "../../negocio/rifas";
import { buscarEnRifas, cuentasDeRifas, hoyEnMexico, pendientesDeRifas, situacionDe, textoEncontrados, type Encontrada, type Pendiente, type Situacion } from "../../negocio/rifas-control";
import { estado } from "../estado";
import { fmtPesos, h, vaciar } from "../ui";
import { miniatura } from "./catalogo";

type Filtro = "todas" | Situacion;
const FILTROS: { clave: Filtro; nombre: string }[] = [
  { clave: "todas", nombre: "Todas" },
  { clave: "lista", nombre: "Listas para sortear" },
  { clave: "proxima", nombre: "Próximas" },
  { clave: "abierta", nombre: "Abiertas" },
  { clave: "cerrada", nombre: "Cerradas" },
];
const ROTULO: Record<Situacion, string> = { lista: "Lista para sortear", proxima: "Próxima a sortear", abierta: "Abierta", cerrada: "Sorteada" };

/** Pendientes a la vista; el resto se abre con "Ver todos". */
const PENDIENTES_A_LA_VISTA = 5;

// se recuerdan mientras el panel esté abierto: al regresar de una rifa sigue tu búsqueda
let filtro: Filtro = "todas";
let busqueda = "";

/** "boleto $50" o "1 boleto por cada decant vendido" */
export const comoEntran = (r: Pick<Rifa, "automatica" | "precioBoleto">) =>
  r.automatica ? `1 boleto por ${NOMBRE_TIPO_AUTOMATICA[r.automatica].cada}` : `boleto ${fmtPesos(r.precioBoleto)}`;

export function fotoPremio(r: Pick<Rifa, "presentacionId">, clase = "mini"): HTMLElement | null {
  if (r.presentacionId === null) return null;
  const p = estado.perfumes.find((x) => x.presentaciones.some((pr) => pr.id === r.presentacionId));
  return p ? miniatura(p.imagenUrl, "", clase) : null;
}

/** La CSP no deja usar style="…": el ancho se pone por CSSOM. */
function ancho(el: HTMLElement, valor: string): HTMLElement {
  el.style.width = valor;
  return el;
}

/** barra de avance: pagados (oscuro) + apartados sin pagar (claro) */
function barra(pagados: number, apartados: number, total: number): HTMLElement {
  const pct = (n: number) => `${Math.min(100, (n / total) * 100).toFixed(1)}%`;
  return h(
    "div",
    { clase: "rifa-barra", role: "img", "aria-label": `${apartados} de ${total} apartados, ${pagados} pagados` },
    ancho(h("span", { clase: "rifa-barra-pagado" }), pct(pagados)),
    ancho(h("span", { clase: "rifa-barra-apartado" }), pct(apartados - pagados)),
  );
}

export interface OpcionesDeControl {
  datos: DatosRifas;
  /** null = no se pudieron leer: la pantalla sirve sin ellas */
  compras: ReadonlyMap<number, CompraDeBoleto> | null;
  faltantes: ReadonlyMap<number, number>;
  nueva: () => void;
  /** `numero`: ese boleto se abre ya elegido */
  abrir: (rifaId: number, pestana: Pendiente["pestana"], numero?: number) => void;
}

export function pantallaControl({ datos, compras, faltantes, nueva, abrir }: OpcionesDeControl): (HTMLElement | null)[] {
  const hoy = hoyEnMexico();
  const { aLaVista, archivadas } = repartirRifas(datos.rifas);
  const situacion = new Map(datos.rifas.map((r) => [r.id, situacionDe(r, boletosDe(datos, r.id), hoy)]));
  const botonNueva = (texto: string) => h("button", { type: "button", clase: "boton boton-primario", al: { click: nueva } }, texto);

  const cabecera = h(
    "header",
    { clase: "vista-cabecera" },
    h("div", null, h("h1", null, "Rifas"), h("p", { clase: "vista-sub" }, "Lo que falta hacer, tus rifas y sus cuentas.")),
    h("div", { clase: "vista-acciones" }, datos.boletos.length ? h("a", { clase: "boton boton-fantasma", href: "#/rifas/participantes" }, "Participantes") : null, botonNueva("＋ Nueva rifa")),
  );
  if (!datos.rifas.length) {
    return [
      cabecera,
      h(
        "div",
        { clase: "vacio" },
        h("p", null, "Aún no tienes rifas."),
        h("p", { clase: "panel-ayuda" }, "Crea una con el premio, el precio del boleto y cuántos números hay. Después vas apartando números a nombre de cada quien."),
        botonNueva("＋ Crear mi primera rifa"),
      ),
    ];
  }

  // ---------------------------------------------------------- por hacer
  function seccionPendientes(): HTMLElement {
    const pendientes = pendientesDeRifas(datos, compras, faltantes, hoy);
    const lista = h("ul", { clase: "rifa-pendientes" });
    const pintar = (todos: boolean) => {
      vaciar(
        lista,
        ...pendientes.slice(0, todos ? undefined : PENDIENTES_A_LA_VISTA).map((p) =>
          h(
            "li",
            null,
            h(
              "button",
              { type: "button", clase: `rifa-pendiente${p.urgente ? " urgente" : ""}`, al: { click: () => abrir(p.rifaId, p.pestana) } },
              h("span", { clase: "rifa-pendiente-rifa" }, p.rifa),
              h("span", { clase: "rifa-pendiente-texto" }, p.texto),
              h("span", { clase: "rifa-pendiente-ir", "aria-hidden": "true" }, "→"),
            ),
          ),
        ),
      );
      if (!todos && pendientes.length > PENDIENTES_A_LA_VISTA) {
        lista.append(h("li", null, h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => pintar(true) } }, `Ver los ${pendientes.length}`)));
      }
    };
    pintar(false);
    return h("section", { clase: "panel rifa-por-hacer" }, h("h2", null, "Por hacer"), pendientes.length ? lista : h("p", { clase: "panel-ayuda" }, "Todo al día: no hay nada pendiente en tus rifas."));
  }

  // ---------------------------------------------------------- rifas
  function tarjeta({ rifa: r, boletos: hallados }: Encontrada): HTMLElement {
    const b = boletosDe(datos, r.id);
    const s = resumenRifa(r, b);
    const fecha = fmtFechaSorteo(r.fechaSorteo);
    const ganador = r.ganador !== null ? b.find((x) => x.numero === r.ganador) : undefined;
    const sit = situacion.get(r.id)!;
    const espera = esperaA(datos, r);
    const uno = hallados.length === 1 ? hallados[0]!.numero : undefined;
    return h(
      "button",
      { type: "button", clase: `rifa-tarjeta${sit === "cerrada" ? " sorteada" : ""}`, al: { click: () => abrir(r.id, r.estado === "sorteada" && !hallados.length ? "sorteo" : "boletos", uno) } },
      fotoPremio(r) ?? h("div", { clase: "mini rifa-icono", "aria-hidden": "true" }, "🎟️"),
      h(
        "div",
        { clase: "rifa-tarjeta-texto" },
        h("p", { clase: `renglon-marca${sit === "lista" ? " rifa-lista-ya" : ""}` }, r.estado === "cancelada" ? "Cancelada" : espera ? `Sigue de la ${espera.nombre}` : ROTULO[sit], fecha && r.estado === "abierta" ? ` · ${fecha}` : ""),
        h("p", { clase: "renglon-titulo" }, r.nombre),
        h(
          "p",
          { clase: "renglon-detalle" },
          r.estado === "sorteada" && r.ganador !== null
            ? `Ganó el ${fmtNumero(r.ganador, r.boletos)}${ganador ? ` · ${ganador.nombre}` : ""}`
            : (r.cancelacionMotivo ?? `${r.premio} · ${comoEntran(r)}`),
        ),
        hallados.length ? h("p", { clase: "rifa-hallados" }, textoEncontrados(r, hallados)) : null,
        barra(s.pagados, s.apartados, r.boletos),
      ),
      h(
        "div",
        { clase: "rifa-tarjeta-cifras" },
        h("strong", null, `${s.apartados}/${r.boletos}`),
        h("span", null, r.automatica ? `automática · ${NOMBRE_TIPO_AUTOMATICA[r.automatica].plural}` : `${fmtPesos(s.recaudado)} cobrado`),
      ),
    );
  }

  const caja = h("div");
  const guardadas = h("div");
  const chips = h("div", { clase: "chips-forma rifa-filtros", role: "group", "aria-label": "Filtrar rifas" });
  const buscador = h("input", { type: "search", clase: "buscador", placeholder: "Rifa, persona, WhatsApp o número", "aria-label": "Buscar en rifas", value: busqueda });

  function pintarRifas() {
    const halladas = buscarEnRifas(datos, aLaVista, busqueda);
    const de = (f: Filtro) => (f === "todas" ? halladas : halladas.filter((x) => situacion.get(x.rifa.id) === f));
    vaciar(
      chips,
      // solo los filtros que tienen algo, y el que está puesto
      ...FILTROS.filter((f) => f.clave === "todas" || f.clave === filtro || de(f.clave).length).map((f) =>
        h("button", { type: "button", clase: `chip-forma${filtro === f.clave ? " elegida" : ""}`, "aria-pressed": String(filtro === f.clave), al: { click: () => { filtro = f.clave; pintarRifas(); } } }, `${f.nombre} (${de(f.clave).length})`),
      ),
    );
    const visibles = de(filtro);
    vaciar(
      caja,
      visibles.length
        ? h("div", { clase: "rifa-lista" }, visibles.map(tarjeta))
        : h("div", { clase: "vacio" }, h("p", null, busqueda.trim() ? `Nada coincide con «${busqueda.trim()}» en estas rifas.` : aLaVista.length ? "No hay rifas en este grupo." : "No tienes rifas abiertas.")),
    );
    const viejas = buscarEnRifas(datos, archivadas, busqueda);
    vaciar(
      guardadas,
      viejas.length
        ? h("details", { clase: "rifa-archivadas", open: Boolean(busqueda.trim()) }, h("summary", null, `Archivadas (${viejas.length})`), h("div", { clase: "rifa-lista" }, viejas.map(tarjeta)))
        : null,
    );
  }
  buscador.addEventListener("input", () => {
    busqueda = buscador.value;
    pintarRifas();
  });
  pintarRifas();

  // ---------------------------------------------------------- cuentas
  const dato = (titulo: string, valor: string, nota: string, alerta = false) =>
    h("div", { clase: `indicador-dato${alerta ? " alerta" : ""}` }, h("span", { clase: "indicador-titulo" }, titulo), h("span", { clase: "indicador-valor" }, valor), h("span", { clase: "indicador-nota" }, nota));
  const { gratuitas: g, dePaga: p } = cuentasDeRifas(datos, compras);
  const rifasDe = (n: number) => `en ${n} ${n === 1 ? "rifa" : "rifas"}`;
  const porciento = (parte: number, total: number) => (total ? `${Math.round((parte / total) * 100)} %` : "0 %");

  return [
    cabecera,
    seccionPendientes(),
    h("div", { clase: "herramientas" }, buscador, chips),
    caja,
    guardadas,
    g
      ? h(
          "section",
          { clase: "rifa-cuentas" },
          h("h2", null, "Rifas gratuitas con la compra"),
          h(
            "div",
            { clase: "indicadores" },
            dato("Participantes", String(g.participantes), rifasDe(g.rifas)),
            dato("Boletos dados", String(g.boletos), "uno por pieza vendida"),
            compras ? dato("Volvieron a comprar", String(g.repiten), `${porciento(g.repiten, g.participantes)} compró en dos días o más`) : null,
            compras ? dato("Vendido con boleto", fmtPesos(g.vendido), "suma de esas compras") : null,
            dato("Te cuestan los premios", fmtPesos(g.costoPremios), g.costoPremios ? "según lo que anotaste" : "sin costo anotado"),
          ),
        )
      : null,
    p
      ? h(
          "section",
          { clase: "rifa-cuentas" },
          h("h2", null, "Rifas que se venden"),
          h(
            "div",
            { clase: "indicadores" },
            dato("Participantes", String(p.participantes), rifasDe(p.rifas)),
            dato("Cobrado", fmtPesos(p.recaudado), `${p.pagados} de ${p.apartados} apartados ya pagaron (${porciento(p.pagados, p.apartados)})`),
            dato("Por cobrar", fmtPesos(p.porCobrar), `${p.apartados - p.pagados} ${p.apartados - p.pagados === 1 ? "boleto" : "boletos"} sin pagar`, p.porCobrar > 0),
            dato("Te cuestan los premios", fmtPesos(p.costoPremios), p.costoPremios ? "según lo que anotaste" : "sin costo anotado"),
            dato("Resultado", fmtPesos(p.resultado), "cobrado menos premios", p.resultado < 0),
          ),
        )
      : null,
  ];
}
