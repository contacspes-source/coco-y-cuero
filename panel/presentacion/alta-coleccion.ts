/**
 * Decants → "Agregar de mi colección": un perfume que tienes (abierto o
 * por abrir) pero que no está en el catálogo. Se da de alta OCULTO en la
 * página (no se ve en cocoycuero.com) con un solo tamaño, y queda listo
 * para abrir su frasco y vender decants.
 *
 * El precio del frasco completo hace falta para calcular el precio del
 * decant (precio ÷ ml × ml + pesos extra). Después lo puedes completar
 * (foto, notas, publicarlo) en Catálogo.
 */
import { TIPOS_PERFUME, type TipoPerfume } from "../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../negocio/busqueda";
import { perfumeRapido, separarMarca } from "../negocio/catalogo";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../negocio/errores";
import { leerNumero } from "../negocio/precios-costos";
import { estado, recargar, recargarDecants, servicios } from "./estado";
import { avisar, campo, conBotonOcupado, h, marcarErrores, selector } from "./ui";

export function formularioAltaColeccion(
  texto: string,
  op: { alGuardar: (p: PresentacionElegible) => void; alCancelar: () => void; alSesionVencida: () => void },
): HTMLElement {
  const cat = estado.catalogos;
  if (!cat) {
    return h("p", { clase: "campo-ayuda" }, "Todavía se está cargando el catálogo; intenta en un momento.");
  }
  const sep = separarMarca(texto, cat.marcas);
  let tipo: TipoPerfume = "EDP";
  let generoId = cat.generos[0]?.id ?? 0;
  let categoriaId = cat.categorias[0]?.id ?? 0;

  const marca = h("input", { maxlength: 60, value: sep.marca, list: "marcas-coleccion", autocomplete: "off", autocapitalize: "words", placeholder: "Lattafa, Dior…" });
  const marcas = h("datalist", { id: "marcas-coleccion" }, cat.marcas.map((m) => h("option", { value: m })));
  const nombre = h("input", { maxlength: 120, value: sep.nombre, autocomplete: "off", autocapitalize: "words" });
  const ml = h("input", { type: "number", min: 1, max: 1000, step: 1, inputmode: "numeric", value: "100" });
  const precio = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$" });
  const costo = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "$ (opcional)" });
  const guardar = h("button", { type: "button", clase: "boton boton-primario" }, "Agregar y elegirlo");

  const caja = h("div", { clase: "compra-alta decant-alta" });

  async function darDeAlta() {
    marcarErrores(caja, []);
    const p = perfumeRapido(cat!, {
      marca: marca.value,
      nombre: nombre.value,
      tipo,
      generoId,
      categoriaId,
      ml: Number(ml.value),
      precio: leerNumero(precio.value) ?? Number.NaN,
      costo: leerNumero(costo.value),
      publicado: false, // es de tu colección: no se muestra en la página
    });
    try {
      const id = await conBotonOcupado(guardar, "Guardando…", async () => {
        const id = await servicios.catalogo.guardar(p);
        // aparece en Decants → Mi colección (sin la migración 028 se adivina igual)
        await servicios.decants.marcarColeccion(id, true).catch(() => {});
        await Promise.all([recargar(), recargarDecants()]);
        return id;
      });
      const o = opcionesDePerfume(estado.perfumes).find((x) => x.dato.perfumeId === id && x.dato.ml === p.presentaciones[0]!.ml);
      avisar(`${p.marca} ${p.nombre} agregado (oculto en la página). Ahora abre su frasco.`, "exito");
      if (o) op.alGuardar(o.dato);
      else op.alCancelar();
    } catch (err) {
      if (err instanceof ErrorDeValidacion) marcarErrores(caja, err.problemas);
      else avisar(mensajeDe(err), "error");
      if (esDeSesion(err)) op.alSesionVencida();
    }
  }
  guardar.addEventListener("click", () => void darDeAlta());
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
      h("strong", null, "Perfume de tu colección"),
      h("button", { type: "button", clase: "boton-quitar", "aria-label": "Cancelar", title: "Cancelar", al: { click: op.alCancelar } }, "×"),
    ),
    h("p", { clase: "panel-ayuda" }, "Se guarda oculto (no sale en la página) y queda listo para decants. Foto y notas se las pones después en Catálogo si un día lo vendes."),
    h("div", { clase: "campos-2" }, campo("Marca", marca, { nombre: "marca", obligatorio: true }), campo("Nombre", nombre, { nombre: "nombre", obligatorio: true })),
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
      campo("ml de la botella", ml, { nombre: "presentacion.0.ml" }),
      campo("Precio de la botella", precio, { nombre: "presentacion.0.precio", obligatorio: true, ayuda: "Para calcular el precio del decant." }),
      campo("Lo que te costó", costo, { nombre: "presentacion.0.costo" }),
    ),
    h("div", { clase: "compra-alta-acciones" }, guardar),
  );
  setTimeout(() => (sep.marca ? (sep.nombre ? precio : nombre) : marca).focus(), 0);
  return caja;
}
