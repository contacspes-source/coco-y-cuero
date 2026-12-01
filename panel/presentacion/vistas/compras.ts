/**
 * Compras y gastos, en dos pestañas:
 *
 *   #/compras         Mercancía: registrar lo que surtiste (perfumes,
 *                     piezas y costo por pieza). Las piezas se suman al
 *                     inventario y el sitio las muestra en un minuto.
 *   #/compras/gastos  Gastos operativos: Uber, jeringas, atomizadores,
 *                     empaque, publicidad, mano de obra…
 *
 * Pensada para el iPad y el teléfono: botones grandes, buscador en vez
 * de listas y teclado numérico en los montos. Lo último que agregas queda
 * arriba, junto al buscador; un perfume que no está en el catálogo se da
 * de alta ahí mismo ("＋ Dar de alta…" en el buscador).
 */
import { TIPOS_PERFUME, type CategoriaGasto, type Compra, type FormaPago, type Gasto, type NuevaCompra, type TipoPerfume } from "../../../compartido/tipos";
import { perfumeRapido, separarMarca } from "../../negocio/catalogo";
import { validarPerfume } from "../../negocio/validacion";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  CATEGORIAS_GASTO,
  detalleCompra,
  nombreCategoria,
  totalCompra,
  totalesPorCategoria,
  valorInventario,
} from "../../negocio/gastos";
import { leerNumero, preciosNuevos, validarPrecioCosto } from "../../negocio/precios-costos";
import { etiquetaRango, rangoDe, type Rango } from "../../negocio/reportes";
import { FORMAS_PAGO } from "../../negocio/ventas";
import { crearBuscador } from "../buscador";
import { estado, recargar, servicios } from "../estado";
import { avisar, campo, cargando, confirmar, conBotonOcupado, fmtPesos, h, marcarErrores, selector, vaciar } from "../ui";
import { ErrorDeFoto, aceptarArrastre, prepararFoto } from "../foto";
import { miniatura } from "./catalogo";

export type PestanaCompras = "mercancia" | "gastos";

type PeriodoLista = "mes" | "mes-pasado" | "anio";
const PERIODOS_LISTA: { clave: PeriodoLista; nombre: string }[] = [
  { clave: "mes", nombre: "Este mes" },
  { clave: "mes-pasado", nombre: "Mes pasado" },
  { clave: "anio", nombre: "Este año" },
];
// se recuerdan mientras el panel esté abierto
let periodoGastos: PeriodoLista = "mes";
let periodoCompras: PeriodoLista = "mes";

/** Proveedores sugeridos aunque aún no estén en la base. */
const PROVEEDORES_SUGERIDOS = ["Sublime", "Cazanova", "Magna Perfumes"];

const fechaCorta = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" });
const deISO = (s: string) => {
  const [a, m, d] = s.split("-").map(Number);
  return new Date(a!, m! - 1, d!);
};
const enteros = new Intl.NumberFormat("es-MX");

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
  const pestanas = h(
    "div",
    { clase: "pestanas", role: "tablist" },
    h("a", { href: "#/compras", role: "tab", clase: `pestana${pestana === "mercancia" ? " activa" : ""}`, "aria-selected": String(pestana === "mercancia") }, "Mercancía"),
    h("a", { href: "#/compras/gastos", role: "tab", clase: `pestana${pestana === "gastos" ? " activa" : ""}`, "aria-selected": String(pestana === "gastos") }, "Gastos operativos"),
  );
  return h(
    "section",
    { clase: "vista vista-compras" },
    h(
      "header",
      { clase: "vista-cabecera" },
      h("div", null, h("p", { clase: "rotulo" }, "Negocio"), h("h1", null, "Compras y gastos")),
      h("div", { clase: "vista-acciones" }, h("a", { clase: "enlace", href: "#/reportes" }, "Ver ganancia neta →")),
    ),
    pestanas,
    pestana === "mercancia" ? mercancia(alSesionVencida) : gastos(alSesionVencida),
  );
}

// =================================================================
// Mercancía
// =================================================================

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

function mercancia(alSesionVencida: () => void): HTMLElement {
  const renglones: RenglonEnCaptura[] = [];
  const hoy = servicios.gastos.hoyISO();

  // ---------------------------------------------------- inventario en mano
  const resumen = h("div", { clase: "tarjetas-resumen tarjetas-3" });
  function pintarResumen() {
    const v = valorInventario(estado.perfumes);
    vaciar(
      resumen,
      tarjeta("En existencia", `${enteros.format(v.piezas)} ${v.piezas === 1 ? "pieza" : "piezas"}`, `${v.perfumes} ${v.perfumes === 1 ? "perfume" : "perfumes"} en mano`),
      tarjeta("Te costaron", fmtPesos(v.costo), v.sinCosto ? `${v.sinCosto} ${v.sinCosto === 1 ? "pieza" : "piezas"} sin costo registrado` : "Con el costo del catálogo"),
      tarjeta("Valen a precio de venta", fmtPesos(v.venta), v.venta > v.costo && v.costo > 0 ? `Ganarías ${fmtPesos(v.venta - v.costo)} si vendes todo` : "Lo que entra si vendes todo"),
    );
  }

  // ---------------------------------------------------- captura
  const lista = h("div", { clase: "compra-renglones", dataset: { campo: "renglones" } });
  const errorRenglones = h("p", { clase: "campo-error", role: "alert" });
  const vacioRenglones = h("p", { clase: "compra-vacia" }, "Busca arriba cada perfume que compraste. Si compraste varias piezas del mismo, cambia el número.");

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
  const guardar = h("button", { type: "submit", clase: "boton boton-primario" }, "Guardar compra");
  const barra = h("div", { clase: "barra-guardar", hidden: true }, detalleBarra, totalBarra, guardar);

  function refrescar() {
    const datos = renglones.map((r) => ({ piezas: Number(r.piezas.value), costo: leerNumero(r.costo.value) ?? Number.NaN }));
    renglones.forEach((r, i) => {
      const d = datos[i]!;
      r.subtotal.textContent = Number.isFinite(d.piezas * d.costo) ? fmtPesos(d.piezas * d.costo) : "—";
      const precio = leerNumero(r.precio.value);
      const cambio = precio !== null && precio !== r.p.precio;
      r.ganancia.textContent =
        precio === null || !Number.isFinite(d.costo)
          ? cambio ? "Se guarda en el catálogo" : ""
          : `Ganas ${fmtPesos(precio - d.costo)} por pieza${cambio ? " · se guarda en el catálogo" : ""}`;
      r.ganancia.classList.toggle("perdida", precio !== null && Number.isFinite(d.costo) && precio < d.costo);
    });
    const t = totalCompra(datos);
    totalBarra.textContent = fmtPesos(t.total);
    detalleBarra.textContent = `${renglones.length} ${renglones.length === 1 ? "perfume" : "perfumes"} · ${t.piezas} ${t.piezas === 1 ? "pieza" : "piezas"}`;
    barra.hidden = renglones.length === 0;
    vacioRenglones.hidden = renglones.length > 0;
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

  function agregar(p: PresentacionElegible) {
    const ya = renglones.find((r) => r.p.presentacionId === p.presentacionId);
    if (ya) {
      ya.piezas.value = String(Number(ya.piezas.value || 0) + 1);
      alFrente(ya, ya.piezas);
      avisar(`${p.nombre}: ya estaba, ahora van ${ya.piezas.value} piezas.`, "exito");
      return;
    }
    const piezas = h("input", { type: "number", min: 1, max: 10000, step: 1, inputmode: "numeric", value: 1, al: { input: () => refrescar() } });
    const costo = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: p.costo === null ? "" : String(p.costo), placeholder: "$", al: { input: () => refrescar() } });
    const precio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: String(p.precio), placeholder: "$", al: { input: () => refrescar() } });
    const r: RenglonEnCaptura = { p, piezas, costo, precio, ganancia: h("span"), subtotal: h("strong", null, "—") };
    renglones.push(r);
    alFrente(r, p.costo === null ? costo : piezas);
  }

  // ---------------------------------------------------- alta rápida: perfume que no está en el catálogo
  const alta = h("div", { clase: "compra-alta", hidden: true });
  function cerrarAlta() {
    alta.hidden = true;
    vaciar(alta);
  }
  function abrirAlta(texto: string) {
    const cat = estado.catalogos;
    if (!cat) {
      avisar("Todavía se está cargando el catálogo; intenta en un momento.", "error");
      return;
    }
    const sep = separarMarca(texto, cat.marcas);
    let tipo: TipoPerfume = "EDP";
    let generoId = cat.generos[0]?.id ?? 0;
    let categoriaId = cat.categorias[0]?.id ?? 0;
    const marca = h("input", { maxlength: 60, value: sep.marca, list: "marcas-compra", autocomplete: "off", autocapitalize: "words", placeholder: "Lattafa, Armaf…" });
    const marcas = h("datalist", { id: "marcas-compra" }, cat.marcas.map((m) => h("option", { value: m })));
    const nombre = h("input", { maxlength: 120, value: sep.nombre, autocomplete: "off", autocapitalize: "words" });
    const ml = h("input", { type: "number", min: 1, max: 1000, step: 1, inputmode: "numeric", value: "100" });
    const costo = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$" });
    const precio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$" });
    const publicar = h("input", { type: "checkbox" });
    const guardarAlta = h("button", { type: "button", clase: "boton boton-primario" }, "Dar de alta y agregar");

    // foto opcional: se arrastra o se elige; se prepara (encuadre y WebP) al momento y se sube al guardar
    let foto: Blob | null = null;
    const marcoFoto = h("div", { clase: "compra-alta-foto zona-arrastre", tabindex: 0, title: "Arrastra aquí la foto" });
    const entradaFoto = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/heic", clase: "solo-lectores" });
    const botonFoto = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => entradaFoto.click() } }, "Elegir foto");
    const quitarFoto = h("button", { type: "button", clase: "enlace", hidden: true, al: { click: () => { foto = null; pintarFotoAlta(); } } }, "Quitar");
    function pintarFotoAlta() {
      vaciar(marcoFoto, foto ? h("img", { src: URL.createObjectURL(foto), alt: "Foto del perfume" }) : h("p", { clase: "foto-vacia" }, "Arrastra la foto aquí"));
      botonFoto.textContent = foto ? "Cambiar foto" : "Elegir foto";
      quitarFoto.hidden = !foto;
    }
    async function ponerFoto(archivo: Blob) {
      try {
        foto = await conBotonOcupado(botonFoto, "Preparando…", () => prepararFoto(archivo));
        publicar.checked = true; // con foto ya se puede mostrar en la página
        pintarFotoAlta();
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
    pintarFotoAlta();

    async function darDeAlta() {
      marcarErrores(alta, []);
      const datos = {
        marca: marca.value,
        nombre: nombre.value,
        tipo,
        generoId,
        categoriaId,
        ml: Number(ml.value),
        precio: leerNumero(precio.value) ?? Number.NaN,
        costo: leerNumero(costo.value),
        publicado: publicar.checked,
      };
      let p = perfumeRapido(cat!, datos);
      try {
        const id = await conBotonOcupado(guardarAlta, "Guardando…", async () => {
          // la foto se sube solo si lo demás está bien (así no quedan fotos huérfanas)
          if (foto) {
            const problemas = validarPerfume(p);
            if (problemas.length) throw new ErrorDeValidacion(problemas);
            p = perfumeRapido(cat!, { ...datos, imagenUrl: await servicios.catalogo.subirFoto(foto, p.marca, p.nombre) });
          }
          const id = await servicios.catalogo.guardar(p);
          await recargar();
          return id;
        });
        const o = opcionesDePerfume(estado.perfumes).find((x) => x.dato.perfumeId === id && x.dato.ml === p.presentaciones[0]!.ml);
        cerrarAlta();
        avisar(`${p.marca} ${p.nombre} quedó en el catálogo${p.publicado ? "" : " (oculto en la página; publícalo en Catálogo cuando quieras)"}.`, "exito");
        if (o) agregar(o.dato);
      } catch (err) {
        if (err instanceof ErrorDeValidacion) marcarErrores(alta, err.problemas);
        else avisar(mensajeDe(err), "error");
        if (esDeSesion(err)) alSesionVencida();
      }
    }
    guardarAlta.addEventListener("click", () => void darDeAlta());
    // Enter dentro del alta no debe mandar la compra
    alta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
        e.preventDefault();
        void darDeAlta();
      }
    });

    vaciar(
      alta,
      h(
        "div",
        { clase: "compra-alta-cabecera" },
        h("strong", null, "Perfume nuevo en el catálogo"),
        h("button", { type: "button", clase: "boton-quitar", "aria-label": "Cancelar alta", title: "Cancelar", al: { click: cerrarAlta } }, "×"),
      ),
      h("p", { clase: "panel-ayuda" }, "Se guarda en el catálogo y se agrega a esta compra. Las notas y otros tamaños se los pones después en Catálogo."),
      h(
        "div",
        { clase: "campos-2" },
        campo("Marca", marca, { nombre: "marca", obligatorio: true }),
        campo("Nombre", nombre, { nombre: "nombre", obligatorio: true }),
      ),
      marcas,
      h(
        "div",
        { clase: "campos-3" },
        campo("Tipo", selector(TIPOS_PERFUME.map((t) => ({ valor: t, texto: t })), tipo, (v) => { tipo = v as TipoPerfume; }), { nombre: "tipo" }),
        campo("Género", selector(cat.generos.map((g) => ({ valor: String(g.id), texto: g.nombre })), String(generoId), (v) => { generoId = Number(v); }), { nombre: "genero" }),
        campo("Categoría", selector(cat.categorias.map((c) => ({ valor: String(c.id), texto: c.nombre })), String(categoriaId), (v) => { categoriaId = Number(v); }), { nombre: "categoria" }),
      ),
      h(
        "div",
        { clase: "campos-3" },
        campo("ml", ml, { nombre: "presentacion.0.ml" }),
        campo("Costo por pieza", costo, { nombre: "presentacion.0.costo" }),
        campo("Precio de venta", precio, { nombre: "presentacion.0.precio", obligatorio: true }),
      ),
      h(
        "div",
        { clase: "compra-alta-foto-fila" },
        marcoFoto,
        h("div", { clase: "compra-alta-foto-texto" }, h("strong", null, "Foto (opcional)"), h("span", { clase: "campo-ayuda" }, "Arrástrala desde Fotos o Archivos, o elígela. Se centra y se comprime sola."), h("div", { clase: "foto-acciones" }, botonFoto, quitarFoto), entradaFoto),
      ),
      h("label", { clase: "opcion compra-opcion" }, publicar, h("span", null, "Mostrarlo ya en la página ", h("small", null, "(sin foto conviene dejarlo oculto)"))),
      h("div", { clase: "compra-alta-acciones" }, guardarAlta),
    );
    alta.hidden = false;
    busca.entrada.value = "";
    setTimeout(() => {
      (sep.marca ? (sep.nombre ? costo : nombre) : marca).focus();
      alta.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 0);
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
            avisar(
              `Compra guardada: ${piezas} ${piezas === 1 ? "pieza sumada" : "piezas sumadas"} al inventario${preciosCambiados ? ` y ${preciosCambiados === 1 ? "1 precio nuevo" : `${preciosCambiados} precios nuevos`}` : ""}. El sitio lo muestra en un minuto.`,
              "exito",
            );
            if (errorPrecios) avisar(`La compra sí se guardó, pero un precio no: ${mensajeDe(errorPrecios)}`, "error");
            renglones.length = 0;
            notas.value = "";
            pintarRenglones();
            pintarResumen();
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
    h("h2", null, "Registrar compra"),
    h("p", { clase: "panel-ayuda" }, "Lo que surtiste hoy (o cualquier día). Las piezas se suman a tu existencia y los clientes ven en la página lo que hay disponible."),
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
      titulo: "¿Borrar esta compra?",
      texto: `Se quitan sus ${c.piezas} ${c.piezas === 1 ? "pieza" : "piezas"} de tu existencia (sin bajar de 0). Úsalo solo si la capturaste mal.`,
      aceptar: "Borrar compra",
      peligro: true,
    });
    if (!ok) return;
    try {
      await servicios.gastos.borrarCompra(c.id);
      await recargar().catch(() => {});
      avisar("Compra borrada y existencia corregida.", "exito");
      pintarResumen();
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
      h("div", { clase: "compra-acciones" }, h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => void borrar(c) } }, "Borrar compra")),
    );
  }

  let turno = 0;
  async function cargarLista() {
    const mio = ++turno;
    const r: Rango = rangoDe(periodoCompras, new Date());
    vaciar(cabeceraLista, h("h2", null, "Compras"), selectorPeriodo(periodoCompras, (p) => { periodoCompras = p; void cargarLista(); }));
    vaciar(cajaLista, cargando());
    try {
      const compras = await servicios.gastos.listarCompras(r.desde, r.hasta);
      if (mio !== turno) return;
      const total = compras.reduce((s, c) => s + c.total, 0);
      const piezas = compras.reduce((s, c) => s + c.piezas, 0);
      vaciar(
        cajaLista,
        h("p", { clase: "panel-ayuda" }, `${etiquetaRango(r)} · ${compras.length} ${compras.length === 1 ? "compra" : "compras"} · ${piezas} piezas · ${fmtPesos(total)} invertidos`),
        compras.length
          ? h("div", { clase: "lista" }, compras.map(renglonCompra))
          : h("p", { clase: "reporte-vacio" }, "Sin compras en este periodo."),
      );
    } catch (e) {
      if (mio !== turno) return;
      errorCargando(cajaLista, e, () => void cargarLista(), alSesionVencida);
    }
  }

  pintarResumen();
  pintarRenglones();
  void cargarLista();
  if (estado.perfumes.length === 0) void recargar().then(pintarResumen);
  return h("div", null, resumen, form, h("section", { clase: "panel" }, cabeceraLista, cajaLista));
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
