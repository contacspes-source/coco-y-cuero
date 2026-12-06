/**
 * Tianguis → Conteo (#/vitrina/conteo): cuentas lo que te llevas al salir
 * y lo que traes al regresar. El panel resta lo vendido en botella desde
 * la salida y dice si falta o sobra algo.
 *
 * Se guarda en este aparato (localStorage): haz la salida y el regreso
 * en el mismo iPad o teléfono. Lo puro está en negocio/conteo.ts.
 */
import {
  articulosParaContar,
  filtrarArticulos,
  leerConteo,
  nuevoConteo,
  renglonesDeRegreso,
  resultadoConteo,
  resumenConteo,
  totalLlevado,
  type ArticuloConteo,
  type Conteo,
  type RenglonRegreso,
} from "../../negocio/conteo";
import { fmtMl } from "../../negocio/decants";
import { sinAcentos } from "../../../compartido/texto";
import { estado } from "../estado";
import { avisar, confirmar, h, vaciar } from "../ui";
import { miniatura } from "./catalogo";

const CLAVE = "cyc-conteo-tianguis";
const hora = new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const fecha = (iso: string) => hora.format(new Date(iso));

function leer(): Conteo | null {
  try {
    return leerConteo(JSON.parse(localStorage.getItem(CLAVE) ?? "null"));
  } catch {
    return null;
  }
}
function guardar(c: Conteo | null) {
  try {
    if (c) localStorage.setItem(CLAVE, JSON.stringify(c));
    else localStorage.removeItem(CLAVE);
  } catch {
    avisar("No se pudo guardar en este aparato (¿modo privado?).", "error");
  }
}

/** − n + grande para dedos. */
function contador(valor: number | null, max: number | null, alCambiar: (n: number) => void): HTMLElement {
  const cifra = h("span", { clase: "conteo-cifra" }, valor === null ? "—" : String(valor));
  const cambiar = (d: number) => {
    const actual = valor ?? 0;
    const n = Math.max(0, max === null ? actual + d : Math.min(max, actual + d));
    alCambiar(n);
  };
  return h(
    "div",
    { clase: "conteo-contador" },
    h("button", { type: "button", clase: "conteo-paso", "aria-label": "Uno menos", al: { click: () => cambiar(-1) } }, "−"),
    cifra,
    h("button", { type: "button", clase: "conteo-paso", "aria-label": "Uno más", al: { click: () => cambiar(1) } }, "+"),
  );
}

export function panelConteo(): HTMLElement {
  const caja = h("div", { clase: "conteo" });
  let busqueda = "";

  function pintar() {
    const c = leer();
    if (!c) vaciar(caja, pantallaSalida());
    else if (!c.regresoEn) vaciar(caja, pantallaRegreso(c));
    else vaciar(caja, pantallaResultado(c));
  }

  const buscador = (alBuscar: () => void) => {
    const b = h("input", {
      type: "search",
      clase: "buscador",
      placeholder: "Buscar perfume…",
      "aria-label": "Buscar perfume",
      value: busqueda,
      al: { input: () => { busqueda = b.value; alBuscar(); } },
    });
    return b;
  };

  // ------------------------------------------------------------ 1. salida
  function pantallaSalida(): HTMLElement {
    const articulos = articulosParaContar(estado.perfumes, estado.decants.frascos);
    const llevo: Record<string, number> = {};
    const lista = h("div", { clase: "conteo-lista" });
    const guardarBoton = h("button", { type: "button", clase: "boton boton-primario conteo-guardar" });

    function total() {
      return Object.values(llevo).reduce((s, n) => s + n, 0);
    }
    function refrescarBoton() {
      const n = total();
      guardarBoton.textContent = n ? `Guardar salida · ${n} ${n === 1 ? "pieza" : "piezas"}` : "Marca lo que te llevas";
      guardarBoton.disabled = n === 0;
    }
    function renglon(a: ArticuloConteo): HTMLElement {
      const fila = h("div", { clase: `conteo-renglon${llevo[a.clave] ? " marcado" : ""}` });
      const pintarFila = () => {
        vaciar(
          fila,
          miniatura(a.imagenUrl, "", "mini"),
          h(
            "div",
            { clase: "conteo-nombre" },
            h("small", null, a.marca, a.tipo === "frasco" ? " · frasco de decants" : ""),
            h("strong", null, `${a.nombre} · ${a.ml} ml`),
            h("span", null, a.tipo === "frasco" ? (a.mlRestante === null ? "De tu colección" : `Quedan ${fmtMl(a.mlRestante)}`) : `Tienes ${a.enPanel} en el panel`),
          ),
          contador(llevo[a.clave] ?? 0, a.tipo === "frasco" ? 1 : null, (n) => {
            llevo[a.clave] = n;
            fila.classList.toggle("marcado", n > 0);
            pintarFila();
            refrescarBoton();
          }),
        );
      };
      pintarFila();
      return fila;
    }
    function pintarLista() {
      const visibles = filtrarArticulos(articulos, busqueda);
      vaciar(lista, ...(visibles.length ? visibles.map(renglon) : [h("p", { clase: "vacio" }, articulos.length ? "No hay coincidencias." : "No tienes piezas registradas en Inventario ni frascos abiertos.")]));
    }
    guardarBoton.addEventListener("click", () => {
      const c = nuevoConteo(articulos, llevo, new Date());
      guardar(c);
      busqueda = "";
      avisar(`Salida guardada: ${totalLlevado(c)} piezas. Al regresar, cuenta otra vez aquí.`, "exito");
      pintar();
    });
    pintarLista();
    refrescarBoton();
    return h(
      "div",
      null,
      h("div", { clase: "panel conteo-paso-panel" }, h("p", { clase: "conteo-etapa" }, "Paso 1 de 2 · Al salir"), h("h2", null, "¿Qué te llevas?"), h("p", { clase: "vitrina-ayuda" }, "Cuenta cada perfume al meterlo a la caja. Los frascos de decants también cuentan.")),
      h(
        "div",
        { clase: "conteo-barra" },
        buscador(pintarLista),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => { for (const a of articulos) llevo[a.clave] = a.enPanel; pintarLista(); refrescarBoton(); } } }, "Llevo todo"),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => { for (const k of Object.keys(llevo)) delete llevo[k]; pintarLista(); refrescarBoton(); } } }, "Nada"),
      ),
      lista,
      h("div", { clase: "conteo-pie" }, guardarBoton),
    );
  }

  // ------------------------------------------------------------ 2. regreso
  function pantallaRegreso(c: Conteo): HTMLElement {
    const lista = h("div", { clase: "conteo-lista" });
    const resumen = h("div", { clase: "conteo-resumen" });
    const renglones = () => renglonesDeRegreso(c, estado.pedidos);

    function cambiar(clave: string, n: number | null) {
      const contaste = { ...(c.contaste ?? {}) };
      if (n === null) delete contaste[clave];
      else contaste[clave] = n;
      c.contaste = contaste;
      guardar(c);
    }
    function pintarResumen() {
      const rs = renglones();
      const r = resultadoConteo(rs);
      resumen.replaceChildren(
        h("span", { clase: "chip-estado" }, `Llevaste ${totalLlevado(c)}`),
        h("span", { clase: "chip-estado" }, `Vendiste ${r.vendidas} en botella`),
        h("span", { clase: "chip-estado conteo-ok" }, `${r.bien} bien`),
        r.faltan.length ? h("span", { clase: "chip-estado conteo-falta" }, `${r.faltan.length} con faltante`) : "",
        r.sobran.length ? h("span", { clase: "chip-estado conteo-sobra" }, `${r.sobran.length} de más`) : "",
        r.sinContar ? h("span", { clase: "chip-estado" }, `${r.sinContar} sin contar`) : "",
      );
    }
    function renglon(x: RenglonRegreso): HTMLElement {
      const fila = h("div", { clase: "conteo-renglon" });
      const pintarFila = (x: RenglonRegreso) => {
        fila.className = `conteo-renglon${x.diferencia === null ? "" : x.diferencia === 0 ? " bien" : " mal"}`;
        vaciar(
          fila,
          h(
            "div",
            { clase: "conteo-nombre" },
            h("strong", null, x.nombre),
            h("span", null, `Llevaste ${x.llevaste}${x.vendiste ? ` · vendiste ${x.vendiste}` : ""} → deberías traer ${x.esperadas}`),
            x.diferencia ? h("span", { clase: "conteo-diferencia" }, x.diferencia < 0 ? `Falta ${-x.diferencia}` : `Sobra ${x.diferencia}`) : null,
          ),
          h(
            "button",
            { type: "button", clase: `boton boton-chico ${x.contaste === x.esperadas ? "boton-primario" : "boton-fantasma"}`, al: { click: () => actualizar(x.clave, x.esperadas) } },
            `✓ ${x.esperadas}`,
          ),
          contador(x.contaste, null, (n) => actualizar(x.clave, n)),
        );
      };
      const actualizar = (clave: string, n: number) => {
        cambiar(clave, n);
        const nuevo = renglones().find((r) => r.clave === clave);
        if (nuevo) pintarFila(nuevo);
        pintarResumen();
      };
      pintarFila(x);
      return fila;
    }
    function pintarLista() {
      const q = sinAcentos(busqueda.trim());
      const visibles = renglones().filter((x) => !q || sinAcentos(x.nombre).includes(q));
      vaciar(lista, ...(visibles.length ? visibles.map(renglon) : [h("p", { clase: "vacio" }, "No hay coincidencias.")]));
    }
    pintarLista();
    pintarResumen();
    return h(
      "div",
      null,
      h(
        "div",
        { clase: "panel conteo-paso-panel" },
        h("p", { clase: "conteo-etapa" }, `Paso 2 de 2 · Al regresar · saliste ${fecha(c.salidaEn)}`),
        h("h2", null, "¿Qué traes de regreso?"),
        h("p", { clase: "vitrina-ayuda" }, "Ya resté lo que vendiste en botella desde que saliste. Toca ✓ si está completo, o cuenta con − +."),
        resumen,
      ),
      h(
        "div",
        { clase: "conteo-barra" },
        buscador(pintarLista),
        h(
          "button",
          { type: "button", clase: "boton boton-fantasma", al: { click: () => { c.contaste = Object.fromEntries(renglones().map((x) => [x.clave, x.esperadas])); guardar(c); pintarLista(); pintarResumen(); } } },
          "Todo está",
        ),
      ),
      lista,
      h(
        "div",
        { clase: "conteo-pie" },
        h(
          "button",
          {
            type: "button",
            clase: "boton boton-fantasma",
            al: {
              click: async () => {
                if (!(await confirmar({ titulo: "¿Borrar la salida?", texto: "Se pierde lo que contaste al salir. Úsalo solo si te equivocaste y quieres empezar de nuevo.", aceptar: "Borrar salida", peligro: true }))) return;
                guardar(null);
                pintar();
              },
            },
          },
          "Empezar de nuevo",
        ),
        h(
          "button",
          {
            type: "button",
            clase: "boton boton-primario conteo-guardar",
            al: {
              click: async () => {
                const r = resultadoConteo(renglones());
                if (r.sinContar && !(await confirmar({ titulo: `Faltan ${r.sinContar} por contar`, texto: "Los que no contaste se toman como que no regresaron. ¿Terminar así?", aceptar: "Terminar" }))) return;
                c.contaste = Object.fromEntries(renglones().map((x) => [x.clave, x.contaste ?? 0]));
                c.regresoEn = new Date().toISOString();
                guardar(c);
                pintar();
              },
            },
          },
          "Terminar conteo",
        ),
      ),
    );
  }

  // ------------------------------------------------------------ 3. resultado
  function pantallaResultado(c: Conteo): HTMLElement {
    const rs = renglonesDeRegreso(c, estado.pedidos);
    const r = resultadoConteo(rs);
    const cuadra = !r.faltan.length && !r.sobran.length;
    const texto = resumenConteo(c, rs, fecha);
    return h(
      "div",
      null,
      h(
        "div",
        { clase: `panel conteo-final ${cuadra ? "cuadra" : "no-cuadra"}` },
        h("p", { clase: "conteo-etapa" }, `Salida ${fecha(c.salidaEn)} · regreso ${fecha(c.regresoEn!)}`),
        h("h2", null, cuadra ? "✅ Todo cuadra" : "⚠️ Algo no cuadra"),
        h("p", null, `Llevaste ${totalLlevado(c)} · vendiste ${r.vendidas} en botella · ${r.bien} de ${rs.length} completos.`),
        ...r.faltan.map((x) => h("p", { clase: "conteo-linea falta" }, `Falta ${-x.diferencia!}: ${x.nombre}`)),
        ...r.sobran.map((x) => h("p", { clase: "conteo-linea sobra" }, `Sobra ${x.diferencia}: ${x.nombre}`)),
        cuadra ? null : h("p", { clase: "vitrina-ayuda" }, "Si falta algo, revisa si una venta no se registró en el panel (regístrala y toca Corregir) o si quedó en otra caja."),
      ),
      h(
        "div",
        { clase: "conteo-pie" },
        h("a", { clase: "boton boton-fantasma", href: `https://wa.me/?text=${encodeURIComponent(texto)}`, target: "_blank", rel: "noopener" }, "Mandar por WhatsApp"),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => { delete c.regresoEn; guardar(c); pintar(); } } }, "Corregir conteo"),
        h(
          "button",
          {
            type: "button",
            clase: "boton boton-primario",
            al: {
              click: async () => {
                if (!(await confirmar({ titulo: "¿Nuevo conteo?", texto: "Se borra este resultado de este aparato. Mándalo por WhatsApp antes si lo quieres guardar.", aceptar: "Nuevo conteo" }))) return;
                guardar(null);
                pintar();
              },
            },
          },
          "Nuevo conteo",
        ),
      ),
    );
  }

  pintar();
  return caja;
}
