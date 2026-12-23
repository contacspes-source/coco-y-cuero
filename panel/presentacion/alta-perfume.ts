/**
 * Alta rápida de un perfume que no está en el catálogo: marca, nombre,
 * tipo, género, categoría, ml, costo, precio y foto opcional. Lo usan
 * Compras y Cotizaciones; al guardar devuelve el tamaño ya elegible para
 * agregarlo ahí mismo. Notas y otros tamaños se ponen después en Catálogo.
 */
import { TIPOS_PERFUME, type TipoPerfume } from "../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../negocio/busqueda";
import { perfumeRapido, separarMarca } from "../negocio/catalogo";
import { esTester, marcarTester } from "../negocio/tester";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../negocio/errores";
import { leerNumero } from "../negocio/precios-costos";
import { validarPerfume } from "../negocio/validacion";
import { estado, recargar, servicios } from "./estado";
import { ErrorDeFoto, aceptarArrastre, prepararFoto } from "./foto";
import { avisar, campo, conBotonOcupado, h, marcarErrores, selector, vaciar } from "./ui";

let contador = 0;

export function formularioAltaPerfume(
  texto: string,
  op: { ayuda: string; boton: string; alGuardar: (p: PresentacionElegible) => void; alCancelar: () => void; alSesionVencida: () => void },
): HTMLElement {
  const cat = estado.catalogos;
  if (!cat) return h("p", { clase: "campo-ayuda" }, "Todavía se está cargando el catálogo; intenta en un momento.");
  const caja = h("div", { clase: "alta-perfume" });
  const idMarcas = `marcas-alta-${++contador}`;
  const sep = separarMarca(texto, cat.marcas);
  let tipo: TipoPerfume = "EDP";
  let generoId = cat.generos[0]?.id ?? 0;
  let categoriaId = cat.categorias[0]?.id ?? 0;
  const marca = h("input", { maxlength: 60, value: sep.marca, list: idMarcas, autocomplete: "off", autocapitalize: "words", placeholder: "Lattafa, Armaf…" });
  const marcas = h("datalist", { id: idMarcas }, cat.marcas.map((m) => h("option", { value: m })));
  const nombre = h("input", { maxlength: 120, value: sep.nombre, autocomplete: "off", autocapitalize: "words" });
  const tester = h("input", { type: "checkbox", checked: esTester(sep.nombre), al: { change: () => { nombre.value = marcarTester(nombre.value, tester.checked); } } });
  nombre.addEventListener("input", () => { tester.checked = esTester(nombre.value); });
  const ml = h("input", { type: "number", min: 1, max: 1000, step: 1, inputmode: "numeric", value: "100" });
  const costo = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$" });
  const precio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$" });
  const publicar = h("input", { type: "checkbox" });
  const guardar = h("button", { type: "button", clase: "boton boton-primario" }, op.boton);

  // foto opcional: se arrastra o se elige; se prepara (encuadre y WebP) al momento y se sube al guardar
  let foto: Blob | null = null;
  const marcoFoto = h("div", { clase: "compra-alta-foto zona-arrastre", tabindex: 0, title: "Arrastra aquí la foto" });
  const entradaFoto = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/heic", clase: "solo-lectores" });
  const botonFoto = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => entradaFoto.click() } }, "Elegir foto");
  const quitarFoto = h("button", { type: "button", clase: "enlace", hidden: true, al: { click: () => { foto = null; pintarFoto(); } } }, "Quitar");
  function pintarFoto() {
    vaciar(marcoFoto, foto ? h("img", { src: URL.createObjectURL(foto), alt: "Foto del perfume" }) : h("p", { clase: "foto-vacia" }, "Arrastra la foto aquí"));
    botonFoto.textContent = foto ? "Cambiar foto" : "Elegir foto";
    quitarFoto.hidden = !foto;
  }
  async function ponerFoto(archivo: Blob) {
    try {
      foto = await conBotonOcupado(botonFoto, "Preparando…", () => prepararFoto(archivo));
      publicar.checked = true; // con foto ya se puede mostrar en la página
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

  async function darDeAlta() {
    marcarErrores(caja, []);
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
      const id = await conBotonOcupado(guardar, "Guardando…", async () => {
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
      avisar(`${p.marca} ${p.nombre} quedó en el catálogo${p.publicado ? "" : " (oculto en la página; publícalo en Catálogo cuando quieras)"}.`, "exito");
      if (o) op.alGuardar(o.dato);
      else op.alCancelar();
    } catch (err) {
      if (err instanceof ErrorDeValidacion) marcarErrores(caja, err.problemas);
      else avisar(mensajeDe(err), "error");
      if (esDeSesion(err)) op.alSesionVencida();
    }
  }
  guardar.addEventListener("click", () => void darDeAlta());
  // Enter dentro del alta no debe mandar el formulario de afuera
  caja.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
      e.preventDefault();
      void darDeAlta();
    }
  });

  caja.append(
    h(
      "div",
      { clase: "compra-alta-cabecera" },
      h("strong", null, "Perfume nuevo en el catálogo"),
      h("button", { type: "button", clase: "boton-quitar", "aria-label": "Cancelar alta", title: "Cancelar", al: { click: op.alCancelar } }, "×"),
    ),
    h("p", { clase: "panel-ayuda" }, op.ayuda),
    h("div", { clase: "campos-2" }, campo("Marca", marca, { nombre: "marca", obligatorio: true }), campo("Nombre", nombre, { nombre: "nombre", obligatorio: true })),
    marcas,
    h("label", { clase: "opcion opcion-tester" }, tester, h("span", null, "Es tester ", h("small", null, "(se agrega al nombre)"))),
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
    h("div", { clase: "compra-alta-acciones" }, guardar),
  );
  setTimeout(() => (sep.marca ? (sep.nombre ? costo : nombre) : marca).focus(), 0);
  return caja;
}
