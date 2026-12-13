/**
 * Precios y costos, uno por uno: buscas el perfume, cambias lo que
 * cuesta y en cuánto lo vendes, y ves la ganancia al momento. Nada se
 * guarda hasta que tocas "Guardar"; puedes editar varios y guardar juntos.
 */
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  FILTROS_PRECIO,
  editar,
  existenciasEditadas,
  filtrarRenglones,
  leerNumero,
  perfumesEditados,
  renglonesDePrecio,
  validarPrecioCosto,
  valoresDe,
  type Ediciones,
  type FiltroPrecio,
  type RenglonPrecio,
} from "../../negocio/precios-costos";
import { ganancia } from "../../negocio/precios";
import { estado, recargar, servicios } from "../estado";
import { avisar, confirmar, conBotonOcupado, fmtPesos, h, vaciar } from "../ui";
import { chipMargen, miniatura } from "./catalogo";

const POR_PAGINA = 40;

// búsqueda, filtro y "ver más" se recuerdan al abrir un perfume y regresar
let texto = "";
let filtro: FiltroPrecio = "todos";
let mostrar = POR_PAGINA;

/** `dentro`: va como pestaña de Precios e inventario (sin su propia cabecera). */
export function vistaPreciosCostos(alSesionVencida: () => void, dentro = false): HTMLElement {
  let ediciones: Ediciones = new Map();
  /** errores que regresó la base al guardar, por perfume */
  const erroresBase = new Map<number, string>();

  const lista = h("div", { clase: "pc-lista", role: "list" });
  const contador = h("p", { clase: "contador" });
  const filtros = h("div", { clase: "pestanas", role: "tablist" });
  const estadoBarra = h("p", { clase: "barra-guardar-estado" });
  const descartar = h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void descartarTodo() } }, "Descartar");
  const guardar = h("button", { type: "button", clase: "boton boton-primario", al: { click: () => void guardarTodo() } }, "Guardar");
  const barra = h("div", { clase: "barra-guardar", hidden: true }, estadoBarra, descartar, guardar);

  const buscador = h("input", {
    type: "search",
    clase: "buscador",
    placeholder: "Buscar perfume: marca, nombre o ml…",
    "aria-label": "Buscar perfume",
    value: texto,
    al: { input: () => { texto = buscador.value; mostrar = POR_PAGINA; pintarLista(); } },
  });

  function actualizarBarra() {
    const n = ediciones.size;
    const conError = [...ediciones.entries()].filter(([, v]) => validarPrecioCosto(v.precio, v.costo, v.piezas).length > 0).length;
    barra.hidden = n === 0;
    estado.sucio = n > 0;
    estadoBarra.className = `barra-guardar-estado${n ? " pendiente" : ""}`;
    estadoBarra.textContent = conError ? `${n} sin guardar · ${conError} con error` : `${n} ${n === 1 ? "cambio sin guardar" : "cambios sin guardar"}`;
    guardar.textContent = n ? `Guardar ${n}` : "Guardar";
    guardar.disabled = conError > 0;
  }

  function renglon(r: RenglonPrecio): HTMLElement {
    const v = valoresDe(r, ediciones);
    const costo = h("input", { type: "text", inputmode: "decimal", value: v.costo ?? "", placeholder: "—", "aria-label": `Costo de ${r.marca} ${r.nombre} ${r.ml} ml` });
    const precio = h("input", { type: "text", inputmode: "decimal", value: Number.isFinite(v.precio) ? v.precio : "", "aria-label": `Precio de ${r.marca} ${r.nombre} ${r.ml} ml` });
    const piezas = h("input", { type: "text", inputmode: "numeric", value: v.piezas ?? "", placeholder: "—", title: "Vacío = sobre pedido (no llevas inventario)", "aria-label": `Piezas de ${r.marca} ${r.nombre} ${r.ml} ml` });
    const gan = h("div", { clase: "pc-ganancia" });
    const error = h("p", { clase: "pc-error", role: "alert" });
    const fila = h(
      "article",
      { clase: "pc-renglon", role: "listitem", dataset: { presentacion: String(r.presentacionId) } },
      miniatura(r.imagenUrl, "", "mini pc-foto"),
      h(
        "div",
        { clase: "pc-nombre" },
        h("a", { href: `#/perfume/${r.perfumeId}`, clase: "renglon-titulo" }, `${r.marca} ${r.nombre}`),
        h("p", { clase: "renglon-detalle" }, `${r.ml} ml${r.publicado ? "" : " · oculto"}`),
      ),
      h("label", { clase: "pc-campo" }, h("span", null, "Costo"), costo),
      h("label", { clase: "pc-campo" }, h("span", null, "Precio"), precio),
      h("label", { clase: "pc-campo pc-campo-piezas" }, h("span", null, "Piezas"), piezas),
      gan,
      error,
    );

    const refrescar = () => {
      const p = leerNumero(precio.value);
      const c = leerNumero(costo.value);
      const pz = leerNumero(piezas.value);
      const problemas = validarPrecioCosto(p, c, pz);
      // aunque tenga error se guarda la edición, para que se vea en "Con cambios"
      ediciones = editar(ediciones, r, p ?? Number.NaN, c, pz);
      const editado = ediciones.has(r.presentacionId);
      fila.classList.toggle("editado", editado);
      fila.classList.toggle("con-error", problemas.length > 0 || erroresBase.has(r.perfumeId));
      precio.classList.toggle("invalido", problemas.some((x) => x.campo === "precio"));
      costo.classList.toggle("invalido", problemas.some((x) => x.campo === "costo"));
      piezas.classList.toggle("invalido", problemas.some((x) => x.campo === "piezas"));
      error.textContent = problemas.map((x) => x.mensaje).join(" ") || erroresBase.get(r.perfumeId) || "";
      const vv = valoresDe(r, ediciones);
      const g = Number.isFinite(vv.precio) ? ganancia(vv.precio, vv.costo) : null;
      vaciar(
        gan,
        h("span", { clase: "pc-ganancia-pesos" }, g === null ? "—" : fmtPesos(g)),
        Number.isFinite(vv.precio) ? chipMargen(vv.precio, vv.costo) : h("span"),
      );
      actualizarBarra();
    };
    costo.addEventListener("input", refrescar);
    precio.addEventListener("input", refrescar);
    piezas.addEventListener("input", refrescar);
    // Enter pasa al siguiente campo, como en una hoja de cálculo
    for (const el of [costo, precio, piezas]) {
      el.addEventListener("keydown", (e) => {
        if ((e as KeyboardEvent).key !== "Enter") return;
        e.preventDefault();
        const todos = [...lista.querySelectorAll<HTMLInputElement>(".pc-campo input")];
        todos[todos.indexOf(el) + 1]?.focus();
      });
      el.addEventListener("focus", () => el.select());
    }
    refrescar();
    return fila;
  }

  function pintarFiltros() {
    vaciar(
      filtros,
      ...(Object.entries(FILTROS_PRECIO) as [FiltroPrecio, string][]).map(([v, t]) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana${filtro === v ? " activa" : ""}`,
            "aria-selected": String(filtro === v),
            al: { click: () => { filtro = v; mostrar = POR_PAGINA; pintarFiltros(); pintarLista(); } },
          },
          t,
        ),
      ),
    );
  }

  function pintarLista() {
    const todos = renglonesDePrecio(estado.perfumes);
    const visibles = filtrarRenglones(todos, texto, filtro, ediciones);
    contador.textContent = `${visibles.length} ${visibles.length === 1 ? "presentación" : "presentaciones"}`;
    const pagina = visibles.slice(0, mostrar);
    vaciar(
      lista,
      ...(pagina.length ? pagina.map(renglon) : [h("div", { clase: "vacio" }, h("p", null, filtro === "editados" ? "No hay cambios sin guardar." : "Nada coincide con la búsqueda."))]),
      ...(visibles.length > mostrar
        ? [h("button", { type: "button", clase: "boton boton-fantasma pc-mas", al: { click: () => { mostrar += POR_PAGINA; pintarLista(); } } }, `Ver ${Math.min(POR_PAGINA, visibles.length - mostrar)} más`)]
        : []),
    );
    actualizarBarra();
  }

  async function descartarTodo() {
    if (!(await confirmar({ titulo: "¿Descartar los cambios?", texto: `Se pierden ${ediciones.size} cambios sin guardar.`, aceptar: "Descartar", peligro: true }))) return;
    ediciones = new Map();
    erroresBase.clear();
    pintarLista();
  }

  async function guardarTodo() {
    const editados = perfumesEditados(estado.perfumes, ediciones);
    const existencias = existenciasEditadas(estado.perfumes, ediciones);
    erroresBase.clear();
    try {
      const r = await conBotonOcupado(guardar, "Guardando…", async () => {
        const r = await servicios.catalogo.guardarPreciosYCostos(editados, existencias);
        await recargar();
        return r;
      });
      // quedan solo las ediciones de los perfumes que fallaron
      const fallidos = new Set(r.fallidos.map((f) => f.perfumeId));
      // (y las piezas, si el inventario no se pudo guardar)
      const piezasPendientes = new Set(r.errorPiezas ? existencias.map((x) => x.presentacionId) : []);
      ediciones = new Map(
        [...ediciones].filter(([id]) => piezasPendientes.has(id) || estado.perfumes.some((p) => fallidos.has(p.id) && p.presentaciones.some((pr) => pr.id === id))),
      );
      for (const f of r.fallidos) erroresBase.set(f.perfumeId, mensajeDe(f.error));
      if (r.guardados) avisar(`${r.guardados} ${r.guardados === 1 ? "perfume actualizado" : "perfumes actualizados"}. Ya se ve en la página.`, "exito");
      if (existencias.length && !r.errorPiezas) avisar(`Inventario actualizado (${existencias.length} ${existencias.length === 1 ? "cambio" : "cambios"}).`, "exito");
      if (r.errorPiezas) {
        avisar(`No se guardaron las piezas: ${mensajeDe(r.errorPiezas)}`, "error");
        if (esDeSesion(r.errorPiezas)) alSesionVencida();
        filtro = "editados";
        pintarFiltros();
      }
      if (r.fallidos.length) {
        avisar(`${r.fallidos.length} no se guardaron: ${r.fallidos.map((f) => f.nombre).join(", ")}. Revisa el mensaje en rojo.`, "error");
        if (r.fallidos.some((f) => esDeSesion(f.error))) alSesionVencida();
        filtro = "editados";
        pintarFiltros();
      }
      pintarLista();
    } catch (e) {
      avisar(mensajeDe(e), "error");
      if (esDeSesion(e)) alSesionVencida();
    }
  }

  const masivo = h("a", { clase: "boton boton-fantasma", href: "#/precios/masivo" }, "Ajuste masivo (%)");
  const vista = h(
    dentro ? "div" : "section",
    { clase: dentro ? "vista-precios-costos pc-dentro" : "vista vista-precios-costos" },
    dentro
      ? null
      : h(
          "header",
          { clase: "vista-cabecera" },
          h("div", null, h("p", { clase: "rotulo" }, "Inventario"), h("h1", null, "Precios y costos")),
          h("div", { clase: "vista-acciones" }, masivo),
        ),
    h(
      "div",
      { clase: dentro ? "pc-ayuda-fila" : "" },
      h(
        "p",
        { clase: "panel-ayuda" },
        dentro
          ? "Escribe lo que te cuesta y en cuánto lo vendes; la ganancia se calcula sola. Verde: 35 % o más · amarillo: 20 a 35 % · rojo: menos de 20 %. Aquí también puedes corregir piezas de varios a la vez (vacío = sobre pedido). Nada se guarda hasta que tocas Guardar."
          : "Escribe lo que te cuesta, en cuánto lo vendes y cuántas piezas tienes; la ganancia se calcula sola. Verde: 35 % o más · amarillo: 20 a 35 % · rojo: menos de 20 %. Piezas vacías = sobre pedido; cada venta entregada descuenta una. Nada se guarda hasta que tocas Guardar.",
      ),
      dentro ? masivo : null,
    ),
    filtros,
    h("div", { clase: "barra barra-sola" }, buscador),
    contador,
    lista,
    barra,
  );
  pintarFiltros();
  pintarLista();
  if (estado.perfumes.length === 0) void recargar().then(pintarLista);
  return vista;
}
