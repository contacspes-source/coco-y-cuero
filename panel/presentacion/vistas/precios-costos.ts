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
import { CLASES, contarClases, esTester, parejas, testerDe, type ClasePerfume } from "../../negocio/tester";
import { ganancia } from "../../negocio/precios";
import { estado, recargar, servicios } from "../estado";
import { avisar, confirmar, conBotonOcupado, fmtPesos, h, vaciar } from "../ui";
import { chipMargen, miniatura } from "./catalogo";

const POR_PAGINA = 40;

// búsqueda, filtro y "ver más" se recuerdan al abrir un perfume y regresar
let texto = "";
let filtro: FiltroPrecio = "todos";
let clase: ClasePerfume = "todos";
let mostrar = POR_PAGINA;

/** `dentro`: va como pestaña de Precios e inventario (sin su propia cabecera). */
export function vistaPreciosCostos(alSesionVencida: () => void, dentro = false): HTMLElement {
  let ediciones: Ediciones = new Map();
  /** errores que regresó la base al guardar, por perfume */
  const erroresBase = new Map<number, string>();

  const lista = h("div", { clase: "pc-lista", role: "list" });
  const contador = h("p", { clase: "contador" });
  const clases = h("div", { clase: "pestanas pestanas-chicas pc-clases", role: "tablist", "aria-label": "Normales o tester" });
  /** cada tester con su perfume normal (y al revés) */
  let pares = new Map<number, RenglonPrecio>();
  /** renglón con el alta de tester abierta */
  let creando: number | null = null;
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
    const soyTester = esTester(r.nombre);
    const par = pares.get(r.presentacionId);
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
        h(
          "p",
          { clase: "renglon-detalle" },
          soyTester ? h("span", { clase: "chip-tester" }, "Tester") : null,
          `${r.ml} ml${r.publicado ? "" : " · oculto"}`,
          soyTester && par ? ` · normal ${fmtPesos(par.precio)}` : null,
        ),
        soyTester
          ? null
          : par
            ? h("button", { type: "button", clase: "enlace pc-tester", al: { click: () => verTester(par) } }, `Ver tester ${fmtPesos(par.precio)}`)
            : h("button", { type: "button", clase: "enlace pc-tester", "aria-expanded": String(creando === r.presentacionId), al: { click: () => { creando = creando === r.presentacionId ? null : r.presentacionId; pintarLista(); } } }, "＋ Tester"),
      ),
      h("label", { clase: "pc-campo" }, h("span", null, "Costo"), costo),
      h("label", { clase: "pc-campo" }, h("span", null, "Precio"), precio),
      h("label", { clase: "pc-campo pc-campo-piezas" }, h("span", null, "Piezas"), piezas),
      gan,
      error,
      creando === r.presentacionId ? altaTester(r) : null,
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

  /** Salta al tester de ese perfume (con la lista filtrada a él). */
  function verTester(t: RenglonPrecio) {
    texto = buscador.value = `${t.marca} ${t.nombre} ${t.ml} ml`;
    clase = "tester";
    filtro = "todos";
    mostrar = POR_PAGINA;
    pintarFiltros();
    pintarLista();
  }

  /** Alta del tester ahí mismo: solo precio, costo y piezas; lo demás se copia del normal. */
  function altaTester(r: RenglonPrecio): HTMLElement {
    const entrada = (modo: "decimal" | "numeric", marcador: string) => h("input", { type: "text", inputmode: modo, autocomplete: "off", placeholder: marcador });
    const costo = entrada("decimal", "$");
    const precio = entrada("decimal", "$");
    const piezas = entrada("numeric", "0");
    const problema = h("p", { clase: "pc-tester-error", role: "alert" });
    const crear = h("button", { type: "button", clase: "boton boton-primario boton-chico" }, "Crear tester");
    async function alCrear() {
      const p = leerNumero(precio.value);
      const c = leerNumero(costo.value);
      const pz = leerNumero(piezas.value);
      const problemas = validarPrecioCosto(p, c, pz);
      problema.textContent = problemas.map((x) => x.mensaje).join(" ");
      const normal = estado.perfumes.find((x) => x.id === r.perfumeId);
      if (problemas.length || p === null || !normal) return;
      try {
        const errorPiezas = await conBotonOcupado(crear, "Creando…", async () => {
          const id = await servicios.catalogo.guardar(testerDe(estado.perfumes, normal, { ml: r.ml, precio: p, costo: c }));
          creando = null; // ya existe: si algo falla después, no se debe crear otra vez
          await recargar();
          const nueva = estado.perfumes.find((x) => x.id === id)?.presentaciones.find((x) => x.ml === r.ml);
          if (pz === null || !nueva) return null;
          const g = await servicios.catalogo.guardarPreciosYCostos([], [{ presentacionId: nueva.id, piezas: pz }]);
          await recargar();
          return g.errorPiezas;
        });
        avisar(`Tester de ${r.nombre} creado en ${fmtPesos(p)} (oculto en la página). Ya sale en Etiquetas.`, "exito");
        if (errorPiezas) avisar(`Pero no se guardaron las piezas: ${mensajeDe(errorPiezas)}`, "error");
      } catch (e) {
        avisar(mensajeDe(e), "error");
        if (esDeSesion(e)) alSesionVencida();
      }
      pintarFiltros();
      pintarLista();
    }
    crear.addEventListener("click", () => void alCrear());
    const caja = h(
      "div",
      { clase: "pc-alta-tester", role: "group", "aria-label": `Tester de ${r.marca} ${r.nombre}` },
      h("p", { clase: "pc-alta-titulo" }, h("strong", null, `Tester de ${r.nombre} · ${r.ml} ml`), h("span", null, `El normal se vende en ${fmtPesos(r.precio)}. La foto y los demás datos se copian.`)),
      h("label", null, h("span", null, "Costo"), costo),
      h("label", null, h("span", null, "Precio"), precio),
      h("label", null, h("span", null, "Piezas"), piezas),
      crear,
      problema,
    );
    caja.addEventListener("input", () => { problema.textContent = ""; });
    caja.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) void alCrear();
    });
    setTimeout(() => costo.focus({ preventScroll: true }), 0);
    return caja;
  }

  function pintarFiltros() {
    const cuantos = contarClases(renglonesDePrecio(estado.perfumes).map((r) => r.nombre));
    vaciar(
      clases,
      ...(Object.entries(CLASES) as [ClasePerfume, string][]).map(([v, t]) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana${clase === v ? " activa" : ""}`,
            "aria-selected": String(clase === v),
            al: { click: () => { clase = v; mostrar = POR_PAGINA; pintarFiltros(); pintarLista(); } },
          },
          `${t} (${cuantos[v]})`,
        ),
      ),
    );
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
    const visibles = filtrarRenglones(todos, texto, filtro, ediciones, clase);
    pares = parejas(todos);
    contador.textContent = `${visibles.length} ${visibles.length === 1 ? "presentación" : "presentaciones"}`;
    const pagina = visibles.slice(0, mostrar);
    vaciar(
      lista,
      ...(pagina.length ? pagina.map(renglon) : [h("div", { clase: "vacio" }, h("p", null, filtro === "editados" ? "No hay cambios sin guardar." : clase === "tester" ? "Ningún tester coincide. Para agregar uno, busca el perfume en «Normales» y toca «＋ Tester»." : "Nada coincide con la búsqueda."))]),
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
    h("div", { clase: "barra barra-sola pc-barra" }, buscador, clases),
    contador,
    lista,
    barra,
  );
  pintarFiltros();
  pintarLista();
  if (estado.perfumes.length === 0) void recargar().then(() => { pintarFiltros(); pintarLista(); });
  return vista;
}
