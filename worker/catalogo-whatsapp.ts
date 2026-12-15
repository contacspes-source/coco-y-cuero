/**
 * Hoja de productos para el catálogo de Meta (WhatsApp Business,
 * Facebook e Instagram): /catalogo-whatsapp.csv
 *
 * Commerce Manager la puede leer UNA vez (subes el archivo) o todos los
 * días sola (fuente de datos programada con esta URL). Sale de la misma
 * vista pública que la tienda (catalogo_publico), así que solo trae lo
 * publicado, con los mismos precios y los mismos enlaces /p/<nombre>.
 *
 * Una fila por tamaño (Asad 100 ml, Asad 200 ml…). Los tamaños de un
 * mismo perfume comparten item_group_id para que Meta los agrupe.
 *
 * Campos que pide Meta: id, title, description, availability, condition,
 * price ("1234.00 MXN"), link (dominio propio), image_link, brand.
 * https://developers.facebook.com/docs/marketing-api/catalog/reference
 */
import { idCatalogoMeta, nombresDeEnlace, rutaDePerfume, sinAcentos } from "../compartido/texto";

export interface FilaPublica {
  id: number;
  marca: string | null;
  nombre: string;
  tipo: string | null;
  genero?: string | null;
  imagen_url: string | null;
  descripcion?: string | null;
  presentaciones: { id?: number; ml: number | string; precio: number | string; piezas?: number | null }[] | null;
  notas?: { nota: string; familia: string | null }[] | null;
  /** migración 034: perfume de colección que solo se vende en decant (no va al catálogo de Meta) */
  solo_decant?: boolean | null;
}

export const COLUMNAS = [
  "id",
  "item_group_id",
  "title",
  "description",
  "availability",
  "condition",
  "price",
  "link",
  "image_link",
  "brand",
  "size",
  "gender",
  "google_product_category",
] as const;

/** "Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne" en la lista de Google. */
const CATEGORIA_PERFUME = "479";

const NOMBRE_TIPO: Record<string, string> = {
  EDT: "Eau de Toilette",
  EDP: "Eau de Parfum",
  EDC: "Eau de Cologne",
};

/** URL absoluta de la foto (las de Supabase, por nuestro dominio). */
export function fotoAbsoluta(origen: string, imagen: string | null): string | null {
  if (!imagen) return null;
  const m = /\/storage\/v1\/object\/public\/[^/]+\/([^/?#]+)$/.exec(imagen);
  if (m) return `${origen}/fotos/${m[1]}`;
  if (/^https?:\/\//.test(imagen)) return imagen;
  return `${origen}/${imagen.replace(/^\/+/, "")}`;
}

/** Meta solo entiende male / female / unisex. */
export function generoMeta(genero: string | null | undefined): string {
  const g = sinAcentos(genero ?? "");
  if (g.includes("unisex")) return "unisex";
  if (g.includes("mujer") || g.includes("femen") || g.includes("dama")) return "female";
  if (g.includes("hombre") || g.includes("mascul") || g.includes("caballero")) return "male";
  return "";
}

/** Un campo de CSV: entre comillas si hace falta, comillas internas dobladas. */
export function celda(valor: string): string {
  const limpio = valor.replace(/\r?\n|\r/g, " ").trim();
  return /[",\s]/.test(limpio) ? `"${limpio.replace(/"/g, '""')}"` : limpio;
}

const limitar = (t: string, max: number) => (t.length <= max ? t : t.slice(0, max - 1).trimEnd() + "…");

function descripcion(f: FilaPublica, ml: number, piezas: number | null | undefined): string {
  const propia = f.descripcion?.trim();
  const tipo = f.tipo ? NOMBRE_TIPO[f.tipo] ?? f.tipo : null;
  const genero = f.genero ? `para ${f.genero.toLocaleLowerCase("es-MX")}` : null;
  const base = propia
    ? (/[.!?…]$/.test(propia) ? propia : `${propia}.`)
    :
    [`${f.nombre}${f.marca ? ` de ${f.marca}` : ""}`, tipo, genero].filter(Boolean).join(", ") + ".";
  const notas = (f.notas ?? []).map((n) => n.nota).filter(Boolean).slice(0, 8);
  const partes = [
    base,
    `Presentación de ${ml} ml.`,
    !propia && notas.length ? `Notas: ${notas.join(", ")}.` : null,
    "100 % original.",
    (piezas ?? 0) > 0
      ? "Disponible para entrega inmediata."
      : "Sobre pedido: te confirmamos disponibilidad antes de cobrarte.",
  ];
  return limitar(partes.filter(Boolean).join(" "), 5000);
}

/**
 * Arma el CSV. Se salta lo que Meta rechazaría de todos modos: perfumes
 * sin foto y tamaños sin precio.
 */
export function armarCsvWhatsApp(filas: FilaPublica[], origen: string): { csv: string; productos: number } {
  const nombres = nombresDeEnlace(filas);
  const lineas: string[] = [COLUMNAS.join(",")];
  const vistos = new Set<string>();
  for (const f of [...filas].sort((a, b) => a.id - b.id)) {
    const foto = fotoAbsoluta(origen, f.imagen_url);
    if (!foto || !f.nombre || f.solo_decant) continue;
    const enlace = `${origen}${rutaDePerfume(nombres.get(f.id)!)}`;
    for (const p of f.presentaciones ?? []) {
      const ml = Number(p.ml);
      const precio = Number(p.precio);
      if (!(ml > 0) || !(precio > 0)) continue;
      const id = idCatalogoMeta(f.id, ml);
      if (vistos.has(id)) continue;
      vistos.add(id);
      const titulo = limitar([f.marca, f.nombre, f.tipo, `${ml} ml`].filter(Boolean).join(" "), 150);
      const valores: Record<(typeof COLUMNAS)[number], string> = {
        id,
        item_group_id: `cyc-${f.id}`,
        title: titulo,
        description: descripcion(f, ml, p.piezas),
        // Todo se puede pedir: lo que no hay en mano se trae del proveedor
        // (igual que en la tienda, que lo marca "sobre pedido").
        availability: "in stock",
        condition: "new",
        price: `${precio.toFixed(2)} MXN`,
        link: enlace,
        image_link: foto,
        brand: limitar(f.marca?.trim() || "Coco & Cuero", 100),
        size: `${ml} ml`,
        gender: generoMeta(f.genero),
        google_product_category: CATEGORIA_PERFUME,
      };
      lineas.push(COLUMNAS.map((c) => celda(valores[c])).join(","));
    }
  }
  return { csv: lineas.join("\n") + "\n", productos: lineas.length - 1 };
}
