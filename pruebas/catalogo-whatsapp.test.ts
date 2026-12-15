import { describe, expect, test } from "vitest";
import { armarCsvWhatsApp, celda, COLUMNAS, generoMeta, type FilaPublica } from "../worker/catalogo-whatsapp";
import { CATALOGO_UPSTREAM, manejar, type Entorno } from "../worker/manejador";

const ORIGEN = "https://cocoycuero.com";

const asad: FilaPublica = {
  id: 12,
  marca: "Lattafa",
  nombre: "Asad",
  tipo: "EDP",
  genero: "Hombre",
  imagen_url: "assets/img/lattafa-asad.jpg",
  presentaciones: [
    { id: 1, ml: 100, precio: "650", piezas: 3 },
    { id: 2, ml: 200, precio: 1100, piezas: null },
  ],
  notas: [{ nota: "pimienta negra", familia: null }, { nota: "ámbar", familia: null }],
};

/** Lector de CSV mínimo para las pruebas (comillas y comas). */
function leer(csv: string): Record<string, string>[] {
  const filas = csv.trim().split("\n").map((l) => {
    const out: string[] = [];
    let cur = "", dentro = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i]!;
      if (dentro) {
        if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') dentro = false;
        else cur += c;
      } else if (c === '"') dentro = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out;
  });
  const [cab, ...resto] = filas;
  return resto.map((r) => Object.fromEntries(cab!.map((c, i) => [c, r[i] ?? ""])));
}

describe("catálogo para WhatsApp (Meta)", () => {
  test("una fila por tamaño, con los campos que pide Meta", () => {
    const { csv, productos } = armarCsvWhatsApp([asad], ORIGEN);
    expect(productos).toBe(2);
    expect(csv.split("\n")[0]).toBe(COLUMNAS.join(","));
    const [a, b] = leer(csv);
    expect(a).toMatchObject({
      id: "cyc-12-100ml",
      item_group_id: "cyc-12",
      title: "Lattafa Asad EDP 100 ml",
      availability: "in stock",
      condition: "new",
      price: "650.00 MXN",
      link: "https://cocoycuero.com/p/lattafa-asad",
      image_link: "https://cocoycuero.com/assets/img/lattafa-asad.jpg",
      brand: "Lattafa",
      size: "100 ml",
      gender: "male",
      google_product_category: "479",
    });
    expect(a!.description).toContain("Eau de Parfum");
    expect(a!.description).toContain("pimienta negra");
    expect(a!.description).toContain("entrega inmediata");
    expect(b!.price).toBe("1100.00 MXN");
    expect(b!.description).toContain("Sobre pedido");
    expect(b!.description).not.toBe(b!.title);
  });

  test("fotos de Supabase salen por nuestro dominio", () => {
    const f = { ...asad, imagen_url: "https://hsdthxlymeldxcoolmar.supabase.co/storage/v1/object/public/perfumes/x-1.jpg" };
    const [a] = leer(armarCsvWhatsApp([f], ORIGEN).csv);
    expect(a!.image_link).toBe("https://cocoycuero.com/fotos/x-1.jpg");
  });

  test("se salta perfumes sin foto y tamaños sin precio", () => {
    const sinFoto = { ...asad, id: 13, imagen_url: null };
    const sinPrecio = { ...asad, id: 14, nombre: "Otro", presentaciones: [{ ml: 100, precio: 0 }] };
    expect(armarCsvWhatsApp([sinFoto, sinPrecio], ORIGEN).productos).toBe(0);
  });

  test("usa la descripción propia si la hay y escapa comas y comillas", () => {
    const f = { ...asad, descripcion: 'Dulce, "intenso"\ny duradero', presentaciones: [{ ml: 100, precio: 650 }] };
    const { csv } = armarCsvWhatsApp([f], ORIGEN);
    expect(csv).toContain('"Dulce, ""intenso"" y duradero.');
    expect(leer(csv)[0]!.description!.startsWith('Dulce, "intenso" y duradero')).toBe(true);
  });

  test("el enlace es el mismo que en la tienda aunque haya nombres repetidos", () => {
    const edt = { ...asad, id: 20, tipo: "EDT" };
    const filas = leer(armarCsvWhatsApp([asad, edt], ORIGEN).csv);
    expect(filas[0]!.link).toBe("https://cocoycuero.com/p/lattafa-asad-edp");
    expect(filas[2]!.link).toBe("https://cocoycuero.com/p/lattafa-asad-edt");
  });

  test("género y celdas", () => {
    expect(generoMeta("Mujer")).toBe("female");
    expect(generoMeta("Unisex")).toBe("unisex");
    expect(generoMeta(null)).toBe("");
    expect(celda("simple")).toBe("simple");
    expect(celda("con espacio")).toBe('"con espacio"');
  });
});

describe("worker: /catalogo-whatsapp.csv", () => {
  const assets: Entorno = { ASSETS: { fetch: async () => new Response("estático") } };
  const ctx = { waitUntil() {} };

  test("lee la vista pública y responde CSV", async () => {
    const urls: string[] = [];
    const r = await manejar(new Request(`${ORIGEN}/catalogo-whatsapp.csv`), assets, ctx, {
      pedir: async (u) => (urls.push(u), new Response(JSON.stringify([asad]))),
      cache: null,
    });
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/csv");
    expect(r.headers.get("X-Productos")).toBe("2");
    expect(urls[0]).toBe(CATALOGO_UPSTREAM);
    expect((await r.text()).startsWith("id,item_group_id,title")).toBe(true);
  });

  test("si la base falla o viene vacía, 502 (Meta conserva lo anterior)", async () => {
    const caida = await manejar(new Request(`${ORIGEN}/catalogo-whatsapp.csv`), assets, ctx, {
      pedir: async () => new Response("x", { status: 503 }), cache: null,
    });
    expect(caida.status).toBe(502);
    const vacia = await manejar(new Request(`${ORIGEN}/catalogo-whatsapp.csv`), assets, ctx, {
      pedir: async () => new Response("[]"), cache: null,
    });
    expect(vacia.status).toBe(502);
  });

  test("no acepta escrituras", async () => {
    const r = await manejar(new Request(`${ORIGEN}/catalogo-whatsapp.csv`, { method: "POST" }), assets, ctx, {
      pedir: async () => new Response("[]"), cache: null,
    });
    expect(r.status).toBe(405);
  });
});

describe("píxel de Meta: mismos ids que el catálogo", () => {
  test("ViewContent y Lead mandan cyc-<id>-<ml>ml", async () => {
    const llamadas: unknown[][] = [];
    const { vi } = await import("vitest");
    vi.stubGlobal("window", { fbq: (...a: unknown[]) => llamadas.push(a) });
    const { medirVerPerfume, medirApartado } = await import("../sitio/presentacion/medicion");
    const p = { id: 12, marca: "Lattafa", nombre: "Asad", categoria: "arabes", presentaciones: [{ id: 1, ml: 100, precio: 650, piezas: null }] } as never;
    medirVerPerfume(p);
    medirApartado(p, 100, 650, 7);
    expect(llamadas[0]).toEqual(["track", "ViewContent", expect.objectContaining({ content_ids: ["cyc-12-100ml"], content_type: "product" })]);
    expect(llamadas[1]).toEqual(["track", "Lead", expect.objectContaining({ content_ids: ["cyc-12-100ml"] })]);
    vi.unstubAllGlobals();
  });
});

describe("perfumes de colección (solo decant)", () => {
  test("no van al catálogo de WhatsApp, aunque trajeran presentaciones", () => {
    const coleccion: FilaPublica = { ...asad, id: 342, nombre: "Light Blue", solo_decant: true };
    expect(armarCsvWhatsApp([asad, coleccion], ORIGEN).productos).toBe(2);
  });
});
