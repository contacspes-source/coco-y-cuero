/**
 * Ajustes → Recepción de productos (como "Recibir mercancía" de SPES).
 *
 * Llegó mercancía: buscas cada perfume y se va juntando en una lista
 * (si lo vuelves a buscar, se SUMA una pieza al mismo renglón). En cada
 * renglón escribes piezas, costo por pieza y precio de venta; abajo se ve
 * cuánto ganas y el total. Al registrar:
 *   - las piezas se suman a tu existencia (el sitio lo muestra en un minuto),
 *   - queda como compra (para Reportes y Compras → Resumen),
 *   - el costo y el precio nuevos se guardan en el catálogo.
 * Lo que vas capturando se guarda solo en este aparato (borrador): si sales
 * de la pantalla o se cierra el navegador, al volver sigue ahí.
 * Antes vivía en Compras → Mercancía.
 */
import type { Compra, NuevaCompra } from "../../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { detalleCompra, totalCompra } from "../../negocio/gastos";
import { leerNumero, preciosNuevos, validarPrecioCosto } from "../../negocio/precios-costos";
import { etiquetaRango, rangoDe, type Rango } from "../../negocio/reportes";
import { crearBuscador } from "../buscador";
import { estado, recargar, servicios } from "../estado";
import { avisar, cargando, confirmar, conBotonOcupado, fmtPesos, h, marcarErrores, vaciar } from "../ui";
import { formularioAltaPerfume } from "../alta-perfume";
import { miniatura } from "./catalogo";
import { margen } from "../../negocio/precios";
import { borrarBorrador, guardarBorrador, leerBorrador, sumarPiezas, type RenglonBorrador } from "../../negocio/recepcion";

type PeriodoLista = "mes" | "mes-pasado" | "anio";
const PERIODOS_LISTA: { clave: PeriodoLista; nombre: string }[] = [
  { clave: "mes", nombre: "Este mes" },
  { clave: "mes-pasado", nombre: "Mes pasado" },
  { clave: "anio", nombre: "Este año" },
];
let periodoCompras: PeriodoLista = "mes";

/** Proveedores sugeridos aunque aún no estén en la base. */
const PROVEEDORES_SUGERIDOS = ["Sublime", "Cazanova", "Magna Perfumes"];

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

interface RenglonEnCaptura {
  p: PresentacionElegible;
  piezas: HTMLInputElement;
  costo: HTMLInputElement;
  /** precio de venta: si lo cambias, se guarda en el catálogo */
  precio: HTMLInputElement;
  ganancia: HTMLElement;
  subtotal: HTMLElement;
  /** recién agregado: se resalta un momento */
  nuevo?: boolean;
}

export function seccionRecepcion(inicial: number | null, alSesionVencida: () => void): HTMLElement {
  const renglones: RenglonEnCaptura[] = [];
  const hoy = servicios.gastos.hoyISO();
  const almacen = (() => { try { return localStorage; } catch { return null; } })();
  const presentacionDe = (id: number) => opcionesDePerfume(estado.perfumes).find((o) => o.dato.presentacionId === id)?.dato ?? null;

  // ---------------------------------------------------- captura
  const lista = h("div", { clase: "compra-renglones", dataset: { campo: "renglones" } });
  const errorRenglones = h("p", { clase: "campo-error", role: "alert" });
  const vacioRenglones = h("p", { clase: "compra-vacia" }, "Busca arriba cada perfume que llegó. Si lo vuelves a buscar, se suma una pieza al mismo renglón.");

  const proveedor = h("input", { maxlength: 80, list: "proveedores-compra", placeholder: "Sublime, Cazanova, Magna…", autocomplete: "off", autocapitalize: "words" });
  const datalist = h("datalist", { id: "proveedores-compra" }, PROVEEDORES_SUGERIDOS.map((x) => h("option", { value: x })));
  void servicios.gastos
    .proveedores()
    .then((lista) => {
      const todos = [...new Set([...PROVEEDORES_SUGERIDOS, ...lista])].sort((a, b) => a.localeCompare(b));
      vaciar(datalist, ...todos.map((x) => h("option", { value: x })));
    })
    .catch(() => {});
  const fecha = h("input", { type: "date", value: hoy, max: hoy });
  const notas = h("input", { maxlength: 500, placeholder: "Opcional: folio, envío, acuerdos…" });
  const actualizarCosto = h("input", { type: "checkbox", checked: true });

  const totalBarra = h("span", { clase: "venta-barra-total" }, "$0");
  const detalleBarra = h("span", { clase: "barra-guardar-estado" });
  const guardar = h("button", { type: "submit", clase: "boton boton-primario" }, "Registrar recepción");
  const barra = h("div", { clase: "barra-guardar", hidden: true }, detalleBarra, totalBarra, guardar);

  function refrescar() {
    const datos = renglones.map((r) => ({ piezas: Number(r.piezas.value), costo: leerNumero(r.costo.value) ?? Number.NaN }));
    renglones.forEach((r, i) => {
      const d = datos[i]!;
      r.subtotal.textContent = Number.isFinite(d.piezas * d.costo) ? fmtPesos(d.piezas * d.costo) : "—";
      const precio = leerNumero(r.precio.value);
      const cambio = precio !== null && precio !== r.p.precio;
      const m = precio !== null && Number.isFinite(d.costo) ? margen(precio, d.costo) : null;
      r.ganancia.textContent =
        precio === null || !Number.isFinite(d.costo)
          ? cambio ? "Precio nuevo: se guarda en el catálogo" : ""
          : `Ganas ${fmtPesos(precio - d.costo)} por pieza${m === null ? "" : ` (${Math.round(m * 100)} %)`}${cambio ? " · precio nuevo" : ""}`;
      r.ganancia.classList.toggle("perdida", precio !== null && Number.isFinite(d.costo) && precio < d.costo);
    });
    const t = totalCompra(datos);
    totalBarra.textContent = fmtPesos(t.total);
    detalleBarra.textContent = `${renglones.length} ${renglones.length === 1 ? "perfume" : "perfumes"} · ${t.piezas} ${t.piezas === 1 ? "pieza" : "piezas"}`;
    barra.hidden = renglones.length === 0;
    vacioRenglones.hidden = renglones.length > 0;
    vaciarLista.hidden = renglones.length === 0;
    guardarBorrador(almacen, {
      renglones: renglones.map((r) => ({ presentacionId: r.p.presentacionId, piezas: r.piezas.value, costo: r.costo.value, precio: r.precio.value })),
      proveedor: proveedor.value,
      notas: notas.value,
    });
  }

  function quitar(r: RenglonEnCaptura) {
    renglones.splice(renglones.indexOf(r), 1);
    pintarRenglones();
  }

  function pintarRenglones() {
    vaciar(
      lista,
      ...renglones.map((r, i) => {
        const ayudaCosto =
          r.p.costo === null ? "Sin costo en el catálogo" : `Catálogo: ${fmtPesos(r.p.costo)}`;
        const fila = h(
          "div",
          { clase: `compra-renglon${r.nuevo ? " recien" : ""}` },
          miniatura(r.p.imagenUrl, "", "ac-foto"),
          h(
            "div",
            { clase: "compra-perfume" },
            h("strong", null, `${r.p.marca} ${r.p.nombre}`),
            h("span", { clase: "ac-detalle" }, `${r.p.ml} ml · tienes ${r.p.existencia ?? 0}`),
          ),
          h(
            "label",
            { clase: "campo compra-piezas", dataset: { campo: `renglon.${i}.piezas` } },
            h("span", null, "Piezas"),
            h(
              "span",
              { clase: "contador-piezas" },
              h("button", { type: "button", clase: "boton boton-fantasma boton-chico", "aria-label": "Una pieza menos", al: { click: () => { r.piezas.value = String(Math.max(1, Number(r.piezas.value || 1) - 1)); refrescar(); } } }, "−"),
              r.piezas,
              h("button", { type: "button", clase: "boton boton-fantasma boton-chico", "aria-label": "Una pieza más", al: { click: () => { r.piezas.value = String(Number(r.piezas.value || 0) + 1); refrescar(); } } }, "＋"),
            ),
            h("span", { clase: "campo-error", role: "alert" }),
          ),
          h(
            "label",
            { clase: "campo compra-costo", dataset: { campo: `renglon.${i}.costo` } },
            h("span", null, "Costo por pieza"),
            r.costo,
            h("span", { clase: "campo-ayuda" }, ayudaCosto),
            h("span", { clase: "campo-error", role: "alert" }),
          ),
          h(
            "label",
            { clase: "campo compra-precio", dataset: { campo: `renglon.${i}.precio` } },
            h("span", null, "Precio de venta"),
            r.precio,
            h("span", { clase: "campo-ayuda" }, r.ganancia),
            h("span", { clase: "campo-error", role: "alert" }),
          ),
          h("div", { clase: "compra-subtotal" }, h("span", null, "Subtotal"), r.subtotal),
          h("button", { type: "button", clase: "boton-quitar", "aria-label": `Quitar ${r.p.nombre}`, title: "Quitar", al: { click: () => quitar(r) } }, "×"),
        );
        r.nuevo = false;
        return fila;
      }),
    );
    refrescar();
  }

  /** lo último agregado va arriba, pegado al buscador: no hay que bajar y subir */
  function alFrente(r: RenglonEnCaptura, enfocar: HTMLInputElement) {
    renglones.splice(renglones.indexOf(r), 1);
    renglones.unshift(r);
    r.nuevo = true;
    pintarRenglones();
    setTimeout(() => {
      enfocar.focus({ preventScroll: true });
      enfocar.select?.();
      lista.firstElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 0);
  }

  /** Agrega un perfume a la lista; si ya estaba, SE SUMA una pieza (acumulativo). */
  function agregar(p: PresentacionElegible, guardado?: RenglonBorrador) {
    const ya = renglones.find((r) => r.p.presentacionId === p.presentacionId);
    if (ya) {
      ya.piezas.value = String(sumarPiezas(ya.piezas.value, 1));
      alFrente(ya, ya.piezas);
      avisar(`${p.nombre}: ya estaba en la lista, ahora van ${ya.piezas.value} piezas.`, "exito");
      return;
    }
    const piezas = h("input", { type: "number", min: 1, max: 10000, step: 1, inputmode: "numeric", value: guardado?.piezas ?? "1", al: { input: () => refrescar() } });
    const costo = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: guardado?.costo ?? (p.costo === null ? "" : String(p.costo)), placeholder: "$", al: { input: () => refrescar() } });
    const precio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: guardado?.precio ?? String(p.precio), placeholder: "$", al: { input: () => refrescar() } });
    const r: RenglonEnCaptura = { p, piezas, costo, precio, ganancia: h("span"), subtotal: h("strong", null, "—") };
    if (guardado) {
      // recuperando el borrador: mismo orden, sin brincar ni enfocar
      renglones.push(r);
      return;
    }
    renglones.push(r);
    alFrente(r, p.costo === null ? costo : piezas);
  }

  const vaciarLista = h(
    "button",
    {
      type: "button",
      clase: "boton boton-fantasma boton-chico recepcion-vaciar",
      hidden: true,
      al: {
        click: async () => {
          const ok = await confirmar({ titulo: "¿Vaciar la lista?", texto: "Se quitan todos los perfumes que llevas capturados. Tu inventario no cambia.", aceptar: "Vaciar", peligro: true });
          if (!ok) return;
          renglones.length = 0;
          pintarRenglones();
          borrarBorrador(almacen);
        },
      },
    },
    "Vaciar lista",
  );

  /** Lo que se acaba de registrar: queda arriba hasta que agregas otro perfume. */
  const recibido = h("div", { clase: "recepcion-recibido", hidden: true, role: "status" });
  function mostrarRecibido(items: { nombre: string; piezas: number; queda: number | null }[], precios: number) {
    const total = items.reduce((n, x) => n + x.piezas, 0);
    vaciar(
      recibido,
      h("p", { clase: "recepcion-recibido-titulo" }, `✓ Recibido: ${total} ${total === 1 ? "pieza" : "piezas"}${precios ? ` · ${precios === 1 ? "1 precio nuevo" : `${precios} precios nuevos`}` : ""}`),
      h(
        "ul",
        null,
        items.map((x) => h("li", null, h("span", null, x.nombre), h("span", null, `+${x.piezas}${x.queda === null ? "" : ` → tienes ${x.queda}`}`))),
      ),
      h(
        "div",
        { clase: "recepcion-recibido-acciones" },
        h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { recibido.hidden = true; } } }, "Cerrar"),
      ),
    );
    recibido.hidden = false;
    recibido.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // ---------------------------------------------------- alta rápida: perfume que no está en el catálogo
  const alta = h("div", { clase: "compra-alta", hidden: true });
  function cerrarAlta() {
    alta.hidden = true;
    vaciar(alta);
  }
  function abrirAlta(texto: string) {
    vaciar(
      alta,
      formularioAltaPerfume(texto, {
        ayuda: "Se guarda en el catálogo y se agrega a esta recepción. Las notas y otros tamaños se los pones después en Catálogo.",
        boton: "Dar de alta y agregar",
        alGuardar: (o) => { cerrarAlta(); agregar(o); },
        alCancelar: cerrarAlta,
        alSesionVencida,
      }),
    );
    alta.hidden = false;
    busca.entrada.value = "";
    setTimeout(() => alta.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
  }

  const busca = crearBuscador<PresentacionElegible>({
    placeholder: "Agrega un perfume: khamrah, asad, 9pm…",
    fuente: () => opcionesDePerfume(estado.perfumes),
    foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
    sinResultados: "No está en el catálogo.",
    extra: (texto) =>
      texto.trim().length >= 2
        ? { titulo: `Dar de alta «${texto.trim()}»`, detalle: "¿No está en el catálogo? Agrégalo aquí mismo", al: () => abrirAlta(texto) }
        : null,
    alElegir: (o) => {
      if (!o) return;
      agregar(o.dato);
      // el buscador queda listo para el siguiente perfume
      setTimeout(() => {
        busca.elegir(null);
        busca.entrada.value = "";
        busca.enfocar();
      }, 0);
    },
  });

  const form: HTMLFormElement = h(
    "form",
    {
      clase: "panel compra-form",
      novalidate: true,
      al: {
        submit: async (e) => {
          e.preventDefault();
          marcarErrores(form, []);
          errorRenglones.textContent = "";
          const compra: NuevaCompra = {
            fecha: fecha.value,
            proveedor: proveedor.value,
            notas: notas.value,
            actualizarCosto: actualizarCosto.checked,
            renglones: renglones.map((r) => ({
              presentacionId: r.p.presentacionId,
              piezas: Number(r.piezas.value),
              costo: leerNumero(r.costo.value) ?? Number.NaN,
            })),
          };
          // precios de venta: se revisan antes de guardar nada
          const precios = renglones.map((r) => ({ presentacionId: r.p.presentacionId, precio: leerNumero(r.precio.value) ?? Number.NaN }));
          const malos = precios.flatMap((x, i) =>
            validarPrecioCosto(Number.isFinite(x.precio) ? x.precio : null, null).map((p) => ({ campo: `renglon.${i}.precio`, mensaje: p.mensaje })),
          );
          if (malos.length) {
            marcarErrores(form, malos);
            return;
          }
          try {
            const piezas = totalCompra(compra.renglones).piezas;
            let preciosCambiados = 0;
            let errorPrecios: unknown = null;
            await conBotonOcupado(guardar, "Guardando…", async () => {
              await servicios.gastos.registrarCompra(compra);
              await recargar().catch(() => {});
              // ya con el costo nuevo en el catálogo, se guardan los precios que cambiaste
              const editados = preciosNuevos(estado.perfumes, precios);
              if (editados.length) {
                const r = await servicios.catalogo.guardarPreciosYCostos(editados);
                preciosCambiados = r.guardados;
                errorPrecios = r.fallidos[0]?.error ?? null;
                if (r.guardados) await recargar().catch(() => {});
              }
            });
            avisar(`Recepción registrada: ${piezas} ${piezas === 1 ? "pieza sumada" : "piezas sumadas"} a tu existencia. El sitio lo muestra en un minuto.`, "exito");
            if (errorPrecios) avisar(`La mercancía sí se sumó, pero un precio no se guardó: ${mensajeDe(errorPrecios)}`, "error");
            mostrarRecibido(
              renglones.map((r) => ({
                nombre: `${r.p.marca} ${r.p.nombre} ${r.p.ml} ml`,
                piezas: Number(r.piezas.value),
                queda: presentacionDe(r.p.presentacionId)?.existencia ?? null,
              })),
              preciosCambiados,
            );
            renglones.length = 0;
            notas.value = "";
            borrarBorrador(almacen);
            pintarRenglones();
            void cargarLista();
          } catch (err) {
            if (err instanceof ErrorDeValidacion) {
              marcarErrores(form, err.problemas);
              errorRenglones.textContent = err.problemas.find((p) => p.campo === "renglones")?.mensaje ?? "";
            } else avisar(mensajeDe(err), "error");
            if (esDeSesion(err)) alSesionVencida();
          }
        },
      },
    },
    h("div", { clase: "recepcion-cabeza" }, h("h2", null, "Recepción de productos"), vaciarLista),
    h("p", { clase: "panel-ayuda" }, "Llegó mercancía: busca cada perfume y escribe piezas, costo y precio de venta. Las piezas se SUMAN a lo que ya tienes. Lo que capturas se guarda solo, aunque salgas de la pantalla."),
    recibido,
    h("div", { clase: "campo" }, busca.elemento),
    alta,
    lista,
    vacioRenglones,
    errorRenglones,
    h(
      "div",
      { clase: "campos-3" },
      h("div", { clase: "campo", dataset: { campo: "proveedor" } }, h("label", { for: "compra-proveedor" }, "Proveedor"), Object.assign(proveedor, { id: "compra-proveedor" }), datalist, h("p", { clase: "campo-error", role: "alert" })),
      h("div", { clase: "campo", dataset: { campo: "fecha" } }, h("label", { for: "compra-fecha" }, "Fecha"), Object.assign(fecha, { id: "compra-fecha" }), h("p", { clase: "campo-error", role: "alert" })),
      h("div", { clase: "campo", dataset: { campo: "notas" } }, h("label", { for: "compra-notas" }, "Notas"), Object.assign(notas, { id: "compra-notas" }), h("p", { clase: "campo-error", role: "alert" })),
    ),
    h("label", { clase: "opcion compra-opcion" }, actualizarCosto, h("span", null, "Guardar estos costos en el catálogo ", h("small", null, "(así la ganancia de cada venta sale con lo que de verdad pagaste)"))),
    barra,
  );

  // ---------------------------------------------------- compras del periodo
  const cajaLista = h("div");
  const cabeceraLista = h("div", { clase: "panel-cabecera" });

  async function borrar(c: Compra) {
    const ok = await confirmar({
      titulo: "¿Borrar esta recepción?",
      texto: `Se quitan sus ${c.piezas} ${c.piezas === 1 ? "pieza" : "piezas"} de tu existencia (sin bajar de 0). Úsalo solo si la capturaste mal.`,
      aceptar: "Borrar recepción",
      peligro: true,
    });
    if (!ok) return;
    try {
      await servicios.gastos.borrarCompra(c.id);
      await recargar().catch(() => {});
      avisar("Recepción borrada y existencia corregida.", "exito");
      void cargarLista();
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  function renglonCompra(c: Compra): HTMLElement {
    return h(
      "details",
      { clase: "compra-hecha" },
      h(
        "summary",
        null,
        h("span", { clase: "compra-fecha" }, fechaCorta.format(deISO(c.fecha))),
        h("span", { clase: "compra-quien" }, h("strong", null, c.proveedor ?? "Sin proveedor"), h("span", { clase: "ac-detalle" }, detalleCompra(c))),
        h("strong", { clase: "compra-total" }, fmtPesos(c.total)),
      ),
      h(
        "ul",
        { clase: "compra-detalle" },
        c.renglones.map((r) =>
          h("li", null, h("span", null, `${r.perfume}${r.ml ? ` ${r.ml} ml` : ""}`), h("span", null, `${r.piezas} × ${fmtPesos(r.costo)} = ${fmtPesos(r.piezas * r.costo)}`)),
        ),
      ),
      c.notas ? h("p", { clase: "panel-ayuda" }, c.notas) : null,
      h("div", { clase: "compra-acciones" }, h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => void borrar(c) } }, "Borrar recepción")),
    );
  }

  let turno = 0;
  async function cargarLista() {
    const mio = ++turno;
    const r: Rango = rangoDe(periodoCompras, new Date());
    vaciar(cabeceraLista, h("h2", null, "Recepciones anteriores"), selectorPeriodo(periodoCompras, (p) => { periodoCompras = p; void cargarLista(); }));
    vaciar(cajaLista, cargando());
    try {
      const compras = await servicios.gastos.listarCompras(r.desde, r.hasta);
      if (mio !== turno) return;
      const total = compras.reduce((s, c) => s + c.total, 0);
      const piezas = compras.reduce((s, c) => s + c.piezas, 0);
      vaciar(
        cajaLista,
        h("p", { clase: "panel-ayuda" }, `${etiquetaRango(r)} · ${compras.length} ${compras.length === 1 ? "recepción" : "recepciones"} · ${piezas} piezas · ${fmtPesos(total)} invertidos`),
        compras.length
          ? h("div", { clase: "lista" }, compras.map(renglonCompra))
          : h("p", { clase: "reporte-vacio" }, "Sin recepciones en este periodo."),
      );
    } catch (e) {
      if (mio !== turno) return;
      vaciar(cajaLista, h("div", { clase: "vacio" }, h("p", null, mensajeDe(e)), h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void cargarLista() } }, "Reintentar")));
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  // borrador de una recepción sin terminar + el perfume que traías de la Consulta
  function arrancar() {
    const b = leerBorrador(almacen, (id) => presentacionDe(id) !== null);
    if (b) {
      for (const g of b.renglones) {
        const p = presentacionDe(g.presentacionId);
        if (p) agregar(p, g);
      }
      proveedor.value = b.proveedor;
      notas.value = b.notas;
      avisar(`Se recuperó la recepción sin terminar (${b.renglones.length} ${b.renglones.length === 1 ? "perfume" : "perfumes"}).`, "info");
    }
    pintarRenglones();
    const p = inicial ? presentacionDe(inicial) : null;
    if (p && !renglones.some((r) => r.p.presentacionId === p.presentacionId)) agregar(p);
  }
  proveedor.addEventListener("input", refrescar);
  notas.addEventListener("input", refrescar);
  void cargarLista();
  if (estado.perfumes.length === 0) void recargar().then(arrancar, arrancar);
  else arrancar();
  return h("div", { clase: "inv-recepcion" }, form, h("section", { clase: "panel" }, cabeceraLista, cajaLista));
}
