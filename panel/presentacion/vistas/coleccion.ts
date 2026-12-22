/**
 * Decants → Mi colección: tus perfumes personales, en un solo lugar.
 *
 *   ＋ Agregar perfume      → nombre, marca, ml, precio, costo, foto y
 *                             si ya lo abriste (cuántos ml le quedan)
 *   Ya está en el catálogo  → marca uno que ya existe como tuyo
 *
 * Cada perfume tiene sus botones: Abrir para decants · Editar (precio,
 * datos, foto, nombre en la etiqueta, precio fijo del decant) ·
 * Etiquetas (imprimir sin registrar una venta) · Corregir ml / Se acabó.
 *
 * Solo una caja abierta a la vez, para no abrumar.
 */
import { TIPOS_PERFUME, type FrascoDecant, type Perfume, type Presentacion, type TipoPerfume } from "../../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { aEditable, hayCambios, perfumeRapido, separarMarca } from "../../negocio/catalogo";
import {
  conteoColeccion,
  costoDeLoQueQueda,
  idsDeColeccion,
  perfumesDeColeccion,
  validarApertura,
  type AperturaColeccion,
  type FiltroColeccion,
  type PerfumeDeColeccion,
} from "../../negocio/coleccion";
import { capacidadFrasco, fmtMl, precioDecant, tamanosActivos } from "../../negocio/decants";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { MAX_NOMBRE_ETIQUETA, armarEtiqueta } from "../../negocio/etiquetas";
import { leerNumero } from "../../negocio/precios-costos";
import { barraFrasco, formularioAbrirFrasco } from "../abrir-frasco";
import { crearBuscador } from "../buscador";
import { estado, recargar, recargarDecants, servicios } from "../estado";
import { guardarNombreDeEtiqueta, logoDeMarca, nombreDeEtiqueta, preferencias, tarjetaEtiqueta } from "../etiqueta";
import { ErrorDeFoto, aceptarArrastre, prepararFoto } from "../foto";
import { avisar, campo, confirmar, conBotonOcupado, fmtPesos, h, marcarErrores, selector, vaciar } from "../ui";
import { miniatura } from "./catalogo";
import { agregarALaLista } from "./etiquetas-lote";

type Caja = "abrir" | "editar" | "etiquetas" | "corregir";

// se recuerdan mientras el panel esté abierto
let filtro: FiltroColeccion = "todos";
let texto = "";

export function seccionColeccion(op: {
  alSesionVencida: () => void;
  /** abriste o cerraste un frasco: Vender y Frascos se arman de nuevo */
  alCambiarFrascos: () => void;
  irAEtiquetas: () => void;
}): HTMLElement {
  const fallo = (e: unknown) => {
    avisar(mensajeDe(e), "error");
    if (esDeSesion(e)) op.alSesionVencida();
  };
  /** qué perfume tiene una caja abierta (solo uno a la vez) */
  let abierta: { perfumeId: number; caja: Caja } | null = null;

  const raiz = h("div", { clase: "coleccion" });
  const cajaAgregar = h("div", { hidden: true });
  const cajaCatalogo = h("div", { clase: "coleccion-catalogo", hidden: true });
  const filtros = h("div", { clase: "coleccion-filtros" });
  const lista = h("ul", { clase: "coleccion-lista" });
  const contador = h("p", { clase: "contador" });

  const recargarTodo = async () => {
    await Promise.all([recargar(), recargarDecants()]);
  };

  // ---------------------------------------------------------------- cabecera
  const botonAgregar = h("button", { type: "button", clase: "boton boton-primario" }, "＋ Agregar perfume");
  const botonCatalogo = h("button", { type: "button", clase: "boton boton-fantasma" }, "Ya está en el catálogo");
  botonAgregar.addEventListener("click", () => {
    cerrarCatalogo();
    if (!cajaAgregar.hidden) return cerrarAgregar();
    vaciar(cajaAgregar, formularioAgregar());
    cajaAgregar.hidden = false;
  });
  botonCatalogo.addEventListener("click", () => {
    cerrarAgregar();
    if (!cajaCatalogo.hidden) return cerrarCatalogo();
    pintarCatalogo();
    cajaCatalogo.hidden = false;
  });
  function cerrarAgregar() {
    cajaAgregar.hidden = true;
    vaciar(cajaAgregar);
  }
  function cerrarCatalogo() {
    cajaCatalogo.hidden = true;
    vaciar(cajaCatalogo);
  }

  // ---------------------------------------------------------------- ya está en el catálogo
  function pintarCatalogo() {
    if (!estado.decants.conColeccion) {
      vaciar(
        cajaCatalogo,
        h("p", { clase: "campo-ayuda" }, "Para marcar perfumes del catálogo como tuyos falta aplicar en Supabase la migración 028 (viene en el PR). Mientras, aquí salen tus perfumes ocultos que tienen frasco abierto."),
      );
      return;
    }
    const mios = idsDeColeccion(estado.perfumes, estado.decants);
    const busca = crearBuscador<PresentacionElegible>({
      placeholder: "Busca el perfume: khamrah, asad, 9pm…",
      fuente: () => opcionesDePerfume(estado.perfumes).filter((o) => !mios.has(o.dato.perfumeId)),
      foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
      sinResultados: "No está en el catálogo. Usa ＋ Agregar perfume.",
      alElegir: (o) => {
        if (!o) return;
        void (async () => {
          try {
            await servicios.decants.marcarColeccion(o.dato.perfumeId, true);
            await recargarDecants();
            avisar(`${o.titulo} ya está en tu colección.`, "exito");
            cerrarCatalogo();
            pintarLista();
          } catch (e) {
            fallo(e);
          }
        })();
      },
    });
    vaciar(
      cajaCatalogo,
      h("p", { clase: "campo-ayuda" }, "Elige un perfume que ya tienes dado de alta para verlo aquí. No cambia si se ve o no en la página."),
      busca.elemento,
    );
    setTimeout(() => busca.enfocar(), 0);
  }

  // ---------------------------------------------------------------- agregar
  function formularioAgregar(): HTMLElement {
    const cat = estado.catalogos;
    if (!cat) return h("p", { clase: "campo-ayuda" }, "Todavía se está cargando el catálogo; intenta en un momento.");
    let tipo: TipoPerfume = "EDP";
    let generoId = cat.generos[0]?.id ?? 0;
    let categoriaId = cat.categorias[0]?.id ?? 0;
    let apertura: AperturaColeccion["modo"] = "cerrado";
    let foto: Blob | null = null;

    const marca = h("input", { maxlength: 60, list: "marcas-mi-coleccion", autocomplete: "off", autocapitalize: "words", placeholder: "Lattafa, Dior…" });
    const marcas = h("datalist", { id: "marcas-mi-coleccion" }, cat.marcas.map((m) => h("option", { value: m })));
    const nombre = h("input", { maxlength: 120, autocomplete: "off", autocapitalize: "words", placeholder: "Khamrah" });
    const ml = h("input", { type: "number", min: 1, max: 1000, step: 1, inputmode: "numeric", value: "100" });
    const precio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$" });
    const costo = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$ (opcional)" });
    const mlRestante = h("input", { type: "number", min: 1, step: 1, inputmode: "decimal", placeholder: "ml" });
    const guardar = h("button", { type: "button", clase: "boton boton-primario" }, "Agregar a mi colección");

    // si escriben "lattafa khamrah" en el nombre, se separa la marca
    nombre.addEventListener("blur", () => {
      if (marca.value.trim()) return;
      const sep = separarMarca(nombre.value, cat.marcas);
      if (sep.marca) {
        marca.value = sep.marca;
        nombre.value = sep.nombre;
      }
    });

    // foto opcional
    const marcoFoto = h("div", { clase: "compra-alta-foto zona-arrastre", tabindex: 0, title: "Arrastra aquí la foto" });
    const entradaFoto = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/heic", clase: "solo-lectores" });
    const botonFoto = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => entradaFoto.click() } }, "Elegir foto");
    const quitarFoto = h("button", { type: "button", clase: "enlace", hidden: true, al: { click: () => { foto = null; pintarFoto(); } } }, "Quitar");
    function pintarFoto() {
      vaciar(marcoFoto, foto ? h("img", { src: URL.createObjectURL(foto), alt: "Foto del perfume" }) : h("p", { clase: "foto-vacia" }, "Arrastra la foto aquí"));
      botonFoto.textContent = foto ? "Cambiar foto" : "Elegir foto";
      quitarFoto.hidden = !foto;
    }
    async function ponerFoto(a: Blob) {
      try {
        foto = await conBotonOcupado(botonFoto, "Preparando…", () => prepararFoto(a));
        pintarFoto();
      } catch (e) {
        avisar(e instanceof ErrorDeFoto ? e.message : mensajeDe(e), "error");
      }
    }
    entradaFoto.addEventListener("change", () => {
      const a = entradaFoto.files?.[0];
      entradaFoto.value = "";
      if (a) void ponerFoto(a);
    });
    aceptarArrastre(marcoFoto, (a) => void ponerFoto(a), (m) => avisar(m, "error"));
    pintarFoto();

    // ¿ya lo abriste?
    const chipsApertura = h("div", { clase: "chips-forma", role: "radiogroup", "aria-label": "¿Ya lo abriste?" });
    const filaRestante = campo("¿Cuántos ml le quedan?", mlRestante, { nombre: "ml-restante", ayuda: "Más o menos. Lo puedes corregir después." });
    const explica = h("p", { clase: "campo-ayuda" });
    function pintarApertura() {
      const opciones: [AperturaColeccion["modo"], string][] = [
        ["cerrado", "Todavía no"],
        ["medido", "Sí, sé cuánto le queda"],
        ["sin-medir", "Sí, no sé cuánto le queda"],
      ];
      vaciar(
        chipsApertura,
        ...opciones.map(([v, t]) =>
          h("button", { type: "button", clase: `chip-forma${apertura === v ? " elegida" : ""}`, role: "radio", "aria-checked": String(apertura === v), al: { click: () => { apertura = v; pintarApertura(); if (v === "medido") mlRestante.focus(); } } }, t),
        ),
      );
      filaRestante.hidden = apertura !== "medido";
      explica.textContent =
        apertura === "cerrado"
          ? "Queda guardado. Cuando quieras sacar decants, toca «Abrir para decants»."
          : apertura === "medido"
            ? "Se abre para decants con esos ml. No sale del inventario."
            : "Se abre para decants sin medir: cuenta los ml que vendes hasta que lo marques «Se acabó».";
    }
    pintarApertura();

    const caja = h("div", { clase: "compra-alta coleccion-alta" });
    async function agregar() {
      marcarErrores(caja, []);
      const mlBotella = Number(ml.value);
      const a: AperturaColeccion = apertura === "medido" ? { modo: "medido", mlRestante: Number(mlRestante.value) } : apertura === "sin-medir" ? { modo: "sin-medir" } : { modo: "cerrado" };
      const datos = {
        marca: marca.value,
        nombre: nombre.value,
        tipo,
        generoId,
        categoriaId,
        ml: mlBotella,
        precio: leerNumero(precio.value) ?? Number.NaN,
        costo: leerNumero(costo.value),
        publicado: false, // es tuyo: no sale en la página
      };
      let p = perfumeRapido(cat!, datos);
      const problemas = validarApertura(a, mlBotella);
      if (problemas.length) return marcarErrores(caja, problemas);
      try {
        const id = await conBotonOcupado(guardar, "Guardando…", async () => {
          if (foto) p = perfumeRapido(cat!, { ...datos, imagenUrl: await servicios.catalogo.subirFoto(foto, p.marca, p.nombre) });
          const id = await servicios.catalogo.guardar(p);
          // sin la migración 028 no se puede marcar; se ve aquí si lo abres
          await servicios.decants.marcarColeccion(id, true).catch(() => {});
          await recargar();
          if (a.modo !== "cerrado") {
            const pr = estado.perfumes.find((x) => x.id === id)?.presentaciones[0];
            if (pr) {
              await servicios.decants.abrirFrasco(
                pr.id,
                a.modo === "medido" ? a.mlRestante : 0,
                a.modo === "medido" ? costoDeLoQueQueda(pr.costo, pr.ml, a.mlRestante) : 0,
                false,
                a.modo === "sin-medir",
              );
            }
          }
          await recargarDecants();
          return id;
        });
        avisar(`${p.marca} ${p.nombre} está en tu colección${a.modo === "cerrado" ? "" : " y listo para decants"}.`, "exito");
        cerrarAgregar();
        if (a.modo !== "cerrado") op.alCambiarFrascos();
        if (!estado.decants.conColeccion && a.modo === "cerrado") {
          avisar("Se guardó oculto en el catálogo. Para verlo aquí sin abrirlo, aplica la migración 028.", "info");
        }
        resaltar = id;
        pintarLista();
      } catch (err) {
        if (err instanceof ErrorDeValidacion) marcarErrores(caja, err.problemas);
        else fallo(err);
      }
    }
    guardar.addEventListener("click", () => void agregar());
    caja.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
        e.preventDefault();
        void agregar();
      }
    });

    caja.append(
      h(
        "div",
        { clase: "compra-alta-cabecera" },
        h("strong", null, "Agregar a mi colección"),
        h("button", { type: "button", clase: "boton-quitar", "aria-label": "Cancelar", title: "Cancelar", al: { click: cerrarAgregar } }, "×"),
      ),
      h("p", { clase: "panel-ayuda" }, "Se guarda oculto: no sale en la página. El precio de la botella sirve para calcular el precio del decant."),
      h("div", { clase: "campos-2" }, campo("Marca", marca, { nombre: "marca", obligatorio: true }), campo("Nombre", nombre, { nombre: "nombre", obligatorio: true })),
      marcas,
      h(
        "div",
        { clase: "campos-3" },
        campo("ml de la botella", ml, { nombre: "presentacion.0.ml", obligatorio: true }),
        campo("Precio de la botella", precio, { nombre: "presentacion.0.precio", obligatorio: true, ayuda: "Lo que vale en tienda." }),
        campo("Lo que te costó", costo, { nombre: "presentacion.0.costo" }),
      ),
      h(
        "details",
        { clase: "venta-mas" },
        h("summary", null, "Tipo, género y categoría"),
        h(
          "div",
          { clase: "campos-3" },
          campo("Tipo", selector(TIPOS_PERFUME.map((t) => ({ valor: t, texto: t })), tipo, (v) => { tipo = v as TipoPerfume; }), { nombre: "tipo" }),
          campo("Género", selector(cat.generos.map((g) => ({ valor: String(g.id), texto: g.nombre })), String(generoId), (v) => { generoId = Number(v); }), { nombre: "genero" }),
          campo("Categoría", selector(cat.categorias.map((c) => ({ valor: String(c.id), texto: c.nombre })), String(categoriaId), (v) => { categoriaId = Number(v); }), { nombre: "categoria" }),
        ),
      ),
      h(
        "div",
        { clase: "compra-alta-foto-fila" },
        marcoFoto,
        h("div", { clase: "compra-alta-foto-texto" }, h("strong", null, "Foto (opcional)"), h("span", { clase: "campo-ayuda" }, "Arrástrala desde Fotos o Archivos, o elígela."), h("div", { clase: "foto-acciones" }, botonFoto, quitarFoto), entradaFoto),
      ),
      h("p", { clase: "venta-etiqueta coleccion-pregunta" }, "¿Ya lo abriste?"),
      chipsApertura,
      filaRestante,
      explica,
      h("div", { clase: "compra-alta-acciones" }, guardar),
    );
    setTimeout(() => {
      marca.focus();
      caja.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 0);
    return caja;
  }

  // ---------------------------------------------------------------- filtros
  const buscar = h("input", { type: "search", placeholder: "Buscar en mi colección…", value: texto, "aria-label": "Buscar en mi colección", clase: "coleccion-buscar" });
  buscar.addEventListener("input", () => {
    texto = buscar.value;
    pintarLista();
  });
  function pintarFiltros() {
    const n = conteoColeccion(estado.perfumes, estado.decants);
    const opciones: [FiltroColeccion, string][] = [
      ["todos", `Todos (${n.todos})`],
      ["abiertos", `Abiertos (${n.abiertos})`],
      ["cerrados", `Sin abrir (${n.cerrados})`],
    ];
    vaciar(
      filtros,
      h(
        "div",
        { clase: "pestanas pestanas-periodo", role: "tablist", "aria-label": "Filtrar" },
        ...opciones.map(([v, t]) =>
          h("button", { type: "button", role: "tab", clase: `pestana${filtro === v ? " activa" : ""}`, "aria-selected": String(filtro === v), al: { click: () => { filtro = v; pintarLista(); } } }, t),
        ),
      ),
      ...(n.todos > 5 ? [buscar] : []),
    );
  }

  // ---------------------------------------------------------------- lista
  let resaltar: number | null = null;

  function pintarLista() {
    pintarFiltros();
    const items = perfumesDeColeccion(estado.perfumes, estado.decants, filtro, texto);
    const total = conteoColeccion(estado.perfumes, estado.decants).todos;
    contador.textContent = total ? `${items.length} de ${total}` : "";
    contador.hidden = !texto && filtro === "todos";
    if (!items.length) {
      vaciar(
        lista,
        h(
          "li",
          { clase: "coleccion-vacia" },
          total
            ? "Ninguno con ese filtro."
            : h("span", null, h("strong", null, "Aún no hay perfumes en tu colección. "), "Toca ＋ Agregar perfume para el primero, o «Ya está en el catálogo» si ya lo tienes dado de alta."),
        ),
      );
      return;
    }
    vaciar(lista, ...items.map(tarjeta));
    if (resaltar !== null) {
      const el = lista.querySelector<HTMLElement>(`[data-perfume="${resaltar}"]`);
      el?.classList.add("recien");
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      resaltar = null;
    }
  }

  const elegible = (x: PerfumeDeColeccion): PresentacionElegible => ({
    presentacionId: x.presentacion.id,
    perfumeId: x.perfume.id,
    marca: x.perfume.marca,
    nombre: x.perfume.nombre,
    ml: x.presentacion.ml,
    precio: x.presentacion.precioVenta,
    costo: x.presentacion.costo,
    imagenUrl: x.perfume.imagenUrl,
    publicado: x.perfume.publicado,
    existencia: x.presentacion.existencia ?? null,
  });

  const preciosDecant = (x: PerfumeDeColeccion) =>
    tamanosActivos(estado.decants).map((t) => {
      const p = precioDecant(estado.decants, { perfumeId: x.perfume.id, precio: x.presentacion.precioVenta, ml: x.presentacion.ml }, t.ml);
      return { ml: t.ml, ...p };
    });

  function textoFrasco(f: FrascoDecant | null, pr: Presentacion): string {
    if (!f) return "Sin abrir para decants";
    if (f.sinMedir) return `Abierto, sin medir · llevas ${fmtMl(f.mlVendido)} vendidos`;
    return `Quedan ${fmtMl(f.mlRestante)} de ${fmtMl(capacidadFrasco(f, pr.ml))}${f.mlVendido ? ` · vendidos ${fmtMl(f.mlVendido)}` : ""}`;
  }

  function tarjeta(x: PerfumeDeColeccion): HTMLElement {
    const { perfume: p, presentacion: pr, frasco: f } = x;
    const mia = abierta?.perfumeId === p.id ? abierta.caja : null;
    const etiquetaPropia = nombreDeEtiqueta(p.id, p.nombre);
    const boton = (caja: Caja, texto: string, primario = false) =>
      h(
        "button",
        {
          type: "button",
          clase: `boton ${primario ? "boton-primario" : "boton-fantasma"} boton-chico${mia === caja ? " activo" : ""}`,
          "aria-expanded": String(mia === caja),
          al: { click: () => { abierta = mia === caja ? null : { perfumeId: p.id, caja }; pintarLista(); } },
        },
        texto,
      );
    const acciones: (HTMLElement | null)[] = [
      f ? null : boton("abrir", "Abrir para decants", true),
      boton("etiquetas", "Etiquetas", !!f),
      boton("editar", "Editar"),
      f && !f.sinMedir ? boton("corregir", "Corregir ml") : null,
      f ? h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: (e) => void cerrarFrasco(x, f, e.currentTarget as HTMLButtonElement) } }, f.sinMedir ? "Se acabó" : "Cerrar frasco") : null,
    ];
    let zona: HTMLElement | null = null;
    if (mia === "abrir") {
      zona = formularioAbrirFrasco(
        elegible(x),
        op.alSesionVencida,
        async () => {
          await recargarDecants();
          abierta = { perfumeId: p.id, caja: "etiquetas" }; // lo siguiente casi siempre: imprimir etiquetas
          op.alCambiarFrascos();
          pintarLista();
        },
        { deColeccion: true, titulo: "Abrir para decants." },
      );
    } else if (mia === "editar") zona = formularioEditar(x);
    else if (mia === "etiquetas") zona = cajaEtiquetas(x);
    else if (mia === "corregir" && f) zona = cajaCorregir(f, pr);

    return h(
      "li",
      { clase: `coleccion-tarjeta${f ? " abierta" : ""}${mia ? " con-caja" : ""}`, dataset: { perfume: String(p.id) } },
      h(
        "div",
        { clase: "coleccion-fila" },
        miniatura(p.imagenUrl, "", "coleccion-foto"),
        h(
          "div",
          { clase: "coleccion-info" },
          h("strong", null, `${p.marca} ${p.nombre}`),
          h(
            "span",
            { clase: "ac-detalle" },
            `${p.tipo} · ${pr.ml} ml${p.publicado ? " · también se vende en la página" : ""}${etiquetaPropia !== p.nombre ? ` · etiqueta: «${etiquetaPropia}»` : ""}`,
          ),
          f && !f.sinMedir ? barraFrasco(f, pr.ml) : null,
          h("span", { clase: `coleccion-frasco${f ? " abierto" : ""}` }, textoFrasco(f, pr)),
          h(
            "span",
            { clase: "coleccion-precios" },
            `Botella ${fmtPesos(pr.precioVenta)}${pr.costo !== null ? ` · te costó ${fmtPesos(pr.costo)}` : ""}`,
            ...preciosDecant(x).map((d) => ` · ${d.ml} ml ${fmtPesos(d.precio)}${d.fijo ? "*" : ""}`),
          ),
        ),
      ),
      h("div", { clase: "coleccion-acciones" }, ...acciones),
      zona ? h("div", { clase: "coleccion-caja" }, zona) : null,
    );
  }

  async function cerrarFrasco(x: PerfumeDeColeccion, f: FrascoDecant, b: HTMLButtonElement) {
    const nombre = `${x.perfume.marca} ${x.perfume.nombre}`;
    const ok = await confirmar(
      f.sinMedir
        ? { titulo: "¿Se acabó este frasco?", texto: `${nombre}: salieron ${fmtMl(f.mlVendido)} en decants. Sigue en tu colección; lo puedes volver a abrir.`, aceptar: "Sí, se acabó" }
        : { titulo: "¿Cerrar este frasco?", texto: `${nombre}: ya no saldrán decants de él hasta que lo abras otra vez. Sigue en tu colección.`, aceptar: "Cerrar frasco" },
    );
    if (!ok) return;
    try {
      await conBotonOcupado(b, "…", () => servicios.decants.cerrarFrasco(f));
      await recargarDecants();
      abierta = null;
      op.alCambiarFrascos();
      pintarLista();
    } catch (e) {
      fallo(e);
    }
  }

  // ---------------------------------------------------------------- corregir ml
  function cajaCorregir(f: FrascoDecant, pr: Presentacion): HTMLElement {
    const ml = h("input", { type: "number", min: 0, max: f.mlInicial, step: 0.5, inputmode: "decimal", value: String(f.mlRestante), "aria-label": "ml que le quedan" });
    const guardar = h("button", { type: "button", clase: "boton boton-primario boton-chico" }, "Guardar");
    const err = h("p", { clase: "campo-error", role: "alert" });
    guardar.addEventListener("click", () =>
      void conBotonOcupado(guardar, "…", async () => {
        err.textContent = "";
        try {
          await servicios.decants.ajustarFrasco(f, Number(ml.value.replace(",", ".")));
          await recargarDecants();
          avisar("ml corregidos.", "exito");
          abierta = null;
          op.alCambiarFrascos();
          pintarLista();
        } catch (e) {
          err.textContent = mensajeDe(e);
          if (esDeSesion(e)) op.alSesionVencida();
        }
      }),
    );
    return h(
      "div",
      { clase: "coleccion-corregir" },
      h("label", null, `¿Cuántos ml le quedan? (máximo ${fmtMl(capacidadFrasco(f, pr.ml))})`),
      h("div", { clase: "coleccion-linea" }, ml, guardar),
      err,
    );
  }

  // ---------------------------------------------------------------- etiquetas
  function cajaEtiquetas(x: PerfumeDeColeccion): HTMLElement {
    const tamanos = tamanosActivos(estado.decants).map((t) => t.ml);
    let ml = tamanos[0] ?? 5;
    const chips = h("div", { clase: "chips-forma", role: "radiogroup", "aria-label": "Tamaño de la etiqueta" });
    const tarjetaCaja = h("div");
    const aLista = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" });
    function pintar() {
      vaciar(
        chips,
        ...(tamanos.length ? tamanos : [5, 10]).map((v) =>
          h("button", { type: "button", clase: `chip-forma${ml === v ? " elegida" : ""}`, role: "radio", "aria-checked": String(ml === v), al: { click: () => { ml = v; pintar(); } } }, `${v} ml`),
        ),
      );
      const { precio } = precioDecant(estado.decants, { perfumeId: x.perfume.id, precio: x.presentacion.precioVenta, ml: x.presentacion.ml }, ml);
      const t = armarEtiqueta({ nombre: nombreDeEtiqueta(x.perfume.id, x.perfume.nombre), marca: x.perfume.marca, tipo: x.perfume.tipo, ml, precio, logoMarca: logoDeMarca(x.perfume.marca) }, preferencias().campos);
      vaciar(tarjetaCaja, tarjetaEtiqueta(t));
      aLista.textContent = `＋ ${ml} ml a la lista para imprimir varias`;
    }
    aLista.addEventListener("click", () => {
      if (agregarALaLista({ presentacionId: x.presentacion.id, ml, cantidad: 1 })) avisar(`Agregada a la lista de Etiquetas: ${x.perfume.nombre} ${ml} ml.`, "exito");
      else avisar("La lista de Etiquetas ya está llena.", "error");
    });
    pintar();
    return h(
      "div",
      { clase: "coleccion-etiquetas" },
      h("p", { clase: "campo-ayuda" }, "Imprime sin registrar una venta. Lo que lleva la etiqueta (fecha, precio, logo…) se elige en la pestaña Etiquetas."),
      chips,
      tarjetaCaja,
      h(
        "div",
        { clase: "coleccion-linea" },
        aLista,
        h("button", { type: "button", clase: "enlace", al: { click: op.irAEtiquetas } }, "Ir a Etiquetas →"),
      ),
    );
  }

  // ---------------------------------------------------------------- editar
  function formularioEditar(x: PerfumeDeColeccion): HTMLElement {
    const p: Perfume = x.perfume;
    const cat = estado.catalogos;
    const i = p.presentaciones.findIndex((y) => y.id === x.presentacion.id);
    const pr = x.presentacion;
    let tipo: TipoPerfume = p.tipo;
    let foto: Blob | null = null;

    const marca = h("input", { maxlength: 60, value: p.marca, list: "marcas-mi-coleccion-editar", autocomplete: "off", autocapitalize: "words" });
    const marcas = h("datalist", { id: "marcas-mi-coleccion-editar" }, (cat?.marcas ?? []).map((m) => h("option", { value: m })));
    const nombre = h("input", { maxlength: 120, value: p.nombre, autocomplete: "off", autocapitalize: "words" });
    const ml = h("input", { type: "number", min: 1, max: 1000, step: 1, inputmode: "numeric", value: String(pr.ml) });
    const precio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: String(pr.precioVenta) });
    const costo = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: pr.costo === null ? "" : String(pr.costo), placeholder: "$ (opcional)" });
    const nombreEtiqueta = h("input", { maxlength: MAX_NOMBRE_ETIQUETA, value: nombreDeEtiqueta(p.id, p.nombre) === p.nombre ? "" : nombreDeEtiqueta(p.id, p.nombre), placeholder: p.nombre, autocomplete: "off" });

    // precio fijo del decant por tamaño (vacío = el sugerido)
    const decants = preciosDecant(x).map((d) => ({
      ...d,
      entrada: h("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: d.fijo ? String(d.precio) : "", placeholder: `${fmtPesos(d.sugerido)} sugerido` }),
    }));
    const sugeridoAhora = () => {
      const pv = leerNumero(precio.value);
      const mlb = Number(ml.value);
      if (!pv || !(mlb > 0)) return;
      for (const d of decants) d.entrada.placeholder = `${fmtPesos(precioDecant({ ...estado.decants, precios: [] }, { perfumeId: p.id, precio: pv, ml: mlb }, d.ml).sugerido)} sugerido`;
    };
    precio.addEventListener("input", sugeridoAhora);
    ml.addEventListener("input", sugeridoAhora);

    // foto
    const marcoFoto = h("div", { clase: "compra-alta-foto zona-arrastre", tabindex: 0, title: "Arrastra aquí la foto" });
    const entradaFoto = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/heic", clase: "solo-lectores" });
    const botonFoto = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => entradaFoto.click() } }, p.imagenUrl ? "Cambiar foto" : "Elegir foto");
    const pintarFoto = () => vaciar(marcoFoto, foto ? h("img", { src: URL.createObjectURL(foto), alt: "Foto nueva" }) : p.imagenUrl ? miniatura(p.imagenUrl, "Foto actual", "") : h("p", { clase: "foto-vacia" }, "Arrastra la foto aquí"));
    async function ponerFoto(a: Blob) {
      try {
        foto = await conBotonOcupado(botonFoto, "Preparando…", () => prepararFoto(a));
        pintarFoto();
      } catch (e) {
        avisar(e instanceof ErrorDeFoto ? e.message : mensajeDe(e), "error");
      }
    }
    entradaFoto.addEventListener("change", () => {
      const a = entradaFoto.files?.[0];
      entradaFoto.value = "";
      if (a) void ponerFoto(a);
    });
    aceptarArrastre(marcoFoto, (a) => void ponerFoto(a), (m) => avisar(m, "error"));
    pintarFoto();

    const guardar = h("button", { type: "button", clase: "boton boton-primario" }, "Guardar cambios");
    const cancelar = h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => { abierta = null; pintarLista(); } } }, "Cancelar");
    const quitar = estado.decants.conColeccion
      ? h("button", { type: "button", clase: "enlace coleccion-quitar", al: { click: () => void quitarDeColeccion() } }, "Quitar de mi colección")
      : null;

    const caja = h("div", { clase: "coleccion-editar" });

    async function guardarCambios() {
      marcarErrores(caja, []);
      const original = aEditable(p);
      const editado = aEditable(p);
      editado.marca = marca.value;
      editado.nombre = nombre.value;
      editado.tipo = tipo;
      editado.presentaciones[i] = { ...editado.presentaciones[i]!, ml: Number(ml.value), precioVenta: leerNumero(precio.value) ?? Number.NaN, costo: leerNumero(costo.value) };
      // precios de decant: vacío = sugerido; si no, un número mayor a 0
      const problemasDecant = decants.flatMap((d) => {
        const v = d.entrada.value.trim();
        const n = leerNumero(v);
        return v && !(n && n > 0) ? [{ campo: `decant-${d.ml}`, mensaje: "Escribe un precio o déjalo vacío." }] : [];
      });
      if (problemasDecant.length) return marcarErrores(caja, problemasDecant);
      try {
        await conBotonOcupado(guardar, "Guardando…", async () => {
          if (foto) editado.imagenUrl = await servicios.catalogo.subirFoto(foto, editado.marca.trim() || p.marca, editado.nombre.trim() || p.nombre);
          if (hayCambios(original, editado)) await servicios.catalogo.guardar(editado);
          const nombreFinal = editado.nombre.trim() || p.nombre;
          if (nombreEtiqueta.value.trim() !== (nombreDeEtiqueta(p.id, p.nombre) === p.nombre ? "" : nombreDeEtiqueta(p.id, p.nombre))) {
            await guardarNombreDeEtiqueta(p.id, nombreFinal, nombreEtiqueta.value);
          }
          for (const d of decants) {
            const n = leerNumero(d.entrada.value.trim());
            if (!d.entrada.value.trim()) {
              if (d.fijo) await servicios.decants.borrarPrecio(p.id, d.ml);
            } else if (n !== null && (!d.fijo || n !== d.precio)) {
              await servicios.decants.guardarPrecio(p.id, d.ml, n);
            }
          }
          await recargarTodo();
        });
        avisar("Cambios guardados.", "exito");
        abierta = null;
        op.alCambiarFrascos(); // el precio del decant en Vender cambia
        pintarLista();
      } catch (e) {
        if (e instanceof ErrorDeValidacion) {
          // los campos del catálogo usan la posición de la presentación
          marcarErrores(caja, e.problemas.map((q) => ({ ...q, campo: q.campo.replace(`presentacion.${i}.`, "presentacion.") })));
        } else fallo(e);
      }
    }
    guardar.addEventListener("click", () => void guardarCambios());

    async function quitarDeColeccion() {
      const ok = await confirmar({
        titulo: "¿Quitar de mi colección?",
        texto: `${p.marca} ${p.nombre} deja de salir aquí. No se borra del catálogo ni se cierra su frasco.`,
        aceptar: "Quitar",
      });
      if (!ok) return;
      try {
        await servicios.decants.marcarColeccion(p.id, false);
        await recargarDecants();
        abierta = null;
        pintarLista();
      } catch (e) {
        fallo(e);
      }
    }

    caja.append(
      ...(p.publicado ? [h("p", { clase: "aviso-reporte aviso-suave" }, "Este perfume también se vende en la página: si cambias el precio de la botella, cambia ahí también.")] : []),
      h("div", { clase: "campos-2" }, campo("Marca", marca, { nombre: "marca", obligatorio: true }), campo("Nombre", nombre, { nombre: "nombre", obligatorio: true })),
      marcas,
      h(
        "div",
        { clase: "campos-3" },
        campo("ml de la botella", ml, { nombre: "presentacion.ml" }),
        campo("Precio de la botella", precio, { nombre: "presentacion.precio", obligatorio: true }),
        campo("Lo que te costó", costo, { nombre: "presentacion.costo" }),
      ),
      h(
        "div",
        { clase: "campos-2" },
        campo("Tipo", selector(TIPOS_PERFUME.map((t) => ({ valor: t, texto: t })), tipo, (v) => { tipo = v as TipoPerfume; }), { nombre: "tipo" }),
        campo("Nombre en la etiqueta", nombreEtiqueta, { nombre: "nombre-etiqueta", ayuda: estado.decants.conColeccion ? "Vacío = el nombre de arriba. Se ve igual en el iPad y en la compu." : "Vacío = el nombre de arriba. Se recuerda en este aparato." }),
      ),
      ...(decants.length
        ? [h(
            "div",
            null,
            h("p", { clase: "venta-etiqueta" }, "Precio del decant"),
            h(
              "div",
              { clase: "campos-3" },
              ...decants.map((d) => campo(`${d.ml} ml`, d.entrada, { nombre: `decant-${d.ml}` })),
            ),
            h("p", { clase: "campo-ayuda" }, "Vacío = el sugerido (precio de la botella ÷ ml × ml + los pesos extra). * en la lista = precio fijo."),
          )]
        : []),
      h(
        "div",
        { clase: "compra-alta-foto-fila" },
        marcoFoto,
        h("div", { clase: "compra-alta-foto-texto" }, h("strong", null, "Foto"), h("span", { clase: "campo-ayuda" }, "Opcional. Arrástrala o elígela."), h("div", { clase: "foto-acciones" }, botonFoto), entradaFoto),
      ),
      h("div", { clase: "coleccion-editar-acciones" }, quitar, h("span", { clase: "coleccion-espacio" }), cancelar, guardar),
    );
    return caja;
  }

  // ---------------------------------------------------------------- armado
  raiz.append(
    h(
      "section",
      { clase: "panel panel-angosto coleccion-cabecera" },
      h("h2", null, "Mi colección"),
      h("p", { clase: "campo-ayuda" }, "Tus perfumes personales: ábrelos para decants, ponles precio e imprime sus etiquetas. No salen en la página."),
      estado.decants.conColeccion
        ? null
        : h(
            "p",
            { clase: "aviso-reporte aviso-suave" },
            "Falta aplicar la migración 028 en Supabase. Mientras, aquí salen tus perfumes ocultos con frasco abierto y los nombres de etiqueta se guardan solo en este aparato.",
          ),
      h("div", { clase: "coleccion-botones" }, botonAgregar, botonCatalogo),
      cajaAgregar,
      cajaCatalogo,
    ),
    h("section", { clase: "panel panel-angosto" }, filtros, contador, lista),
  );
  pintarLista();
  return raiz;
}
