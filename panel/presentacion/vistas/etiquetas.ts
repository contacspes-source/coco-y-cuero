/**
 * Etiquetas: módulo propio del panel (antes eran dos pestañas de Decants).
 *
 *   #/etiquetas          Imprimir: buscar perfumes, armar la lista e imprimir
 *                        (decants 5/10 ml, precios, botellas y solo nombre; etiquetas-lote.ts)
 *   #/etiquetas/ajustes  Impresora: tamaño de etiqueta, conectar, prueba e
 *                        "imprimir al vender"
 *
 * Las pestañas son enlaces con su propia ruta, así "atrás" regresa a la
 * pestaña en la que estabas. La etiqueta que sale al cobrar en
 * Decants → Venta rápida sigue saliendo ahí mismo y usa estos ajustes.
 */
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import { ajustesImpresora, cargarLogosDeMarca, subirNombresDeEsteAparato } from "../etiqueta";
import { estado, recargar, recargarDecants } from "../estado";
import { avisar, cargando, h, vaciar } from "../ui";
import { seccionEtiquetasLote } from "./etiquetas-lote";

export type PestanaEtiquetas = "imprimir" | "ajustes";

/** "#/etiquetas" → imprimir, "#/etiquetas/ajustes" → ajustes; otra ruta → null */
export function pestanaDeEtiquetas(ruta: string): PestanaEtiquetas | null {
  if (ruta === "#/etiquetas") return "imprimir";
  if (ruta === "#/etiquetas/ajustes") return "ajustes";
  return null;
}

export function vistaEtiquetas(pestana: PestanaEtiquetas, alSesionVencida: () => void): HTMLElement {
  const raiz = h("div", { clase: `vista vista-etiquetas${pestana === "imprimir" ? " etiquetas-ancho" : ""}` });
  const pestana_ = (ruta: string, clave: PestanaEtiquetas, nombre: string) =>
    h("a", { href: ruta, role: "tab", clase: `pestana${pestana === clave ? " activa" : ""}`, "aria-selected": String(pestana === clave) }, nombre);
  const cabecera = h(
    "header",
    { clase: "vista-cabecera" },
    h(
      "div",
      null,
      h("h1", null, "Etiquetas"),
      h("p", { clase: "vista-sub" }, pestana === "imprimir" ? "Busca los perfumes, arma la lista e imprímelas juntas." : "La impresora y el tamaño de etiqueta de este aparato."),
    ),
  );
  const pestanas = h(
    "div",
    { clase: "pestanas pestanas-etiquetas", role: "tablist", "aria-label": "Secciones de etiquetas" },
    pestana_("#/etiquetas", "imprimir", "Imprimir"),
    pestana_("#/etiquetas/ajustes", "ajustes", "Ajustes de impresora"),
  );

  if (pestana === "ajustes") {
    vaciar(
      raiz,
      cabecera,
      pestanas,
      h(
        "section",
        { clase: "panel panel-angosto" },
        h("h2", null, "Impresora de etiquetas"),
        ajustesImpresora(),
      ),
      h(
        "p",
        { clase: "campo-ayuda etq-nota-ajustes" },
        "Qué lleva la etiqueta (marca, ml, fecha, precio, logo) y los logos de marca se eligen en Imprimir → «Qué lleva la etiqueta». Los tamaños y precios de los decants siguen en Decants → Ajustes.",
      ),
    );
    return raiz;
  }

  vaciar(raiz, cabecera, pestanas, cargando("Cargando perfumes…"));
  // la lista necesita los frascos abiertos y el catálogo
  Promise.all([recargarDecants(), estado.perfumes.length ? Promise.resolve() : recargar()])
    .then(() => {
      vaciar(raiz, cabecera, pestanas, seccionEtiquetasLote());
      // nombres de etiqueta guardados antes solo en este aparato → a la base (migración 028)
      void subirNombresDeEsteAparato();
      void cargarLogosDeMarca();
    })
    .catch((e) => {
      avisar(mensajeDe(e), "error");
      vaciar(raiz, cabecera, pestanas, h("div", { clase: "vacio" }, h("p", null, mensajeDe(e))));
      if (esDeSesion(e)) alSesionVencida();
    });
  return raiz;
}
