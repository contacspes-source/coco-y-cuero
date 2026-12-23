/**
 * Qué ingredientes representan a un perfume en la portada: de sus notas
 * registradas a las fotos de publico/assets/img/ingredientes.
 *
 * Solo se traduce lo que está en el catálogo. Una nota sin foto que la
 * represente bien (musgo, café, coco…) no sale: nunca se pone otra cosa en
 * su lugar. Al agregar una foto se agrega aquí su medida y su nota.
 */
import type { PerfumePublico } from "../../compartido/tipos";
import { slug } from "../../compartido/texto";
import type { ComposicionEspecial, PiezaPedida } from "./composicion";

/** Color de la luz detrás del frasco según el ingrediente protagonista. */
const LUZ = {
  arena: "#ecdcc6",
  ambar: "#efdcc0",
  hoja: "#dfe3d0",
  petalo: "#f0ddd6",
  agua: "#dae4e4",
  lila: "#e4dde6",
} as const;

/** Fotos de cada ingrediente (una o dos tomas): su proporción ancho/alto. */
export const FOTOS: Readonly<Record<string, { tomas: readonly number[]; luz: keyof typeof LUZ }>> = {
  agua: { tomas: [1.004, 0.995], luz: "agua" },
  algodon: { tomas: [0.848], luz: "arena" },
  ambar: { tomas: [0.957, 0.988], luz: "ambar" },
  anis: { tomas: [0.941, 0.996], luz: "arena" },
  cacao: { tomas: [0.909, 0.927], luz: "arena" },
  canela: { tomas: [1.053, 1.273], luz: "ambar" },
  caramelo: { tomas: [1.063, 1.004], luz: "ambar" },
  citricos: { tomas: [1.107, 0.989], luz: "ambar" },
  cuero: { tomas: [1.181], luz: "arena" },
  durazno: { tomas: [1.083, 0.907], luz: "petalo" },
  "flor-blanca": { tomas: [1.25, 1.256], luz: "hoja" },
  hielo: { tomas: [1.049, 1.069], luz: "agua" },
  hojas: { tomas: [0.88, 0.871], luz: "hoja" },
  iris: { tomas: [1.02], luz: "lila" },
  lavanda: { tomas: [0.791, 0.598], luz: "lila" },
  macaron: { tomas: [1.141, 1.041], luz: "petalo" },
  menta: { tomas: [1.129, 0.896], luz: "hoja" },
  miel: { tomas: [0.986], luz: "ambar" },
  pachuli: { tomas: [0.934], luz: "hoja" },
  peonia: { tomas: [1.059], luz: "petalo" },
  pimienta: { tomas: [1.092, 0.875], luz: "petalo" },
  polvo: { tomas: [1.005], luz: "petalo" },
  romero: { tomas: [0.755, 0.793], luz: "hoja" },
  sandalo: { tomas: [0.968, 0.662], luz: "arena" },
  tabaco: { tomas: [0.77], luz: "ambar" },
  tropical: { tomas: [0.777], luz: "ambar" },
  vainilla: { tomas: [0.796, 0.648], luz: "arena" },
};

/**
 * Nota del catálogo → ingrediente que la representa y qué tan característica
 * es (0 a 1). El catálogo no guarda la intensidad de cada nota, así que una
 * nota poco común (tabaco, cacao, lavanda) dice más del perfume que una que
 * tiene medio catálogo (amaderado, floral, dulce).
 */
export const INGREDIENTE_DE: Readonly<Record<string, { foto: string; peso: number }>> = {
  tabaco: { foto: "tabaco", peso: 1 },
  cuero: { foto: "cuero", peso: 1 },
  cacao: { foto: "cacao", peso: 0.98 },
  iris: { foto: "iris", peso: 0.96 },
  miel: { foto: "miel", peso: 0.95 },
  canela: { foto: "canela", peso: 0.94 },
  tropical: { foto: "tropical", peso: 0.93 },
  lavanda: { foto: "lavanda", peso: 0.92 },
  pachuli: { foto: "pachuli", peso: 0.9 },
  caramelo: { foto: "caramelo", peso: 0.89 },
  vainilla: { foto: "vainilla", peso: 0.85 },
  "flor-blanca": { foto: "flor-blanca", peso: 0.84 },
  verde: { foto: "hojas", peso: 0.8 },
  fresco: { foto: "menta", peso: 0.78 },
  "especiado-fresco": { foto: "pimienta", peso: 0.76 },
  citrico: { foto: "citricos", peso: 0.74 },
  acuatico: { foto: "agua", peso: 0.72 },
  marino: { foto: "agua", peso: 0.7 },
  ozonico: { foto: "hielo", peso: 0.7 },
  frutal: { foto: "durazno", peso: 0.68 },
  afrutado: { foto: "durazno", peso: 0.66 },
  ambar: { foto: "ambar", peso: 0.65 },
  picante: { foto: "anis", peso: 0.62 },
  floral: { foto: "peonia", peso: 0.6 },
  oriental: { foto: "ambar", peso: 0.5 },
  balsamico: { foto: "ambar", peso: 0.5 },
  herbal: { foto: "romero", peso: 0.56 },
  aromatico: { foto: "romero", peso: 0.54 },
  madera: { foto: "sandalo", peso: 0.52 },
  amaderado: { foto: "sandalo", peso: 0.5 },
  almizcle: { foto: "algodon", peso: 0.4 },
  atalcado: { foto: "polvo", peso: 0.36 },
  dulce: { foto: "macaron", peso: 0.34 },
};

/**
 * Perfumes con composición propia (id → qué sale primero y cómo se reparte).
 * Aun aquí, un ingrediente solo sale si corresponde a una nota registrada.
 */
export const ESPECIALES: Readonly<Record<number, ComposicionEspecial>> = {
  // Mandarin Sky: la mandarina manda, el caramelo la acompaña
  21: { ingredientes: ["citricos", "caramelo", "vainilla", "ambar", "romero"] },
  // Yara: trópico cremoso
  18: { ingredientes: ["tropical", "vainilla", "peonia", "algodon", "durazno"] },
  // Invictus: cítrico contra madera, en diagonal
  35: { ingredientes: ["citricos", "sandalo"], guion: "diagonal" },
};

/**
 * Los ingredientes del perfume, del más al menos representativo y sin
 * repetir foto (hasta `tope`). La clave dice también qué toma se usa:
 * cambia de un perfume a otro para que no siempre salga la misma.
 */
export function ingredientesDe(p: PerfumePublico, tope = 5, especiales = ESPECIALES): PiezaPedida[] {
  const pesos = new Map<string, number>();
  for (const n of p.notas) {
    const i = INGREDIENTE_DE[slug(n.nota)];
    if (i && FOTOS[i.foto]) pesos.set(i.foto, Math.max(pesos.get(i.foto) ?? 0, i.peso));
  }
  const aMano = especiales[p.id]?.ingredientes ?? [];
  const orden = [...aMano.filter((f) => pesos.has(f)), ...[...pesos.keys()].filter((f) => !aMano.includes(f)).sort((a, b) => pesos.get(b)! - pesos.get(a)!)];
  return orden.slice(0, tope).map((foto) => {
    const { tomas } = FOTOS[foto]!;
    const toma = p.id % tomas.length;
    return { clave: `${foto}-${toma + 1}`, aspecto: tomas[toma]! };
  });
}

/** La luz de la escena: la del ingrediente protagonista (arena si no hay). */
export function luzDe(p: PerfumePublico): string {
  const [primera] = ingredientesDe(p, 1);
  return LUZ[(primera && FOTOS[primera.clave.replace(/-\d+$/, "")]?.luz) || "arena"];
}

const RUTA = "/assets/img/ingredientes";
/** Cada toma viene en dos tamaños (lado mayor en px): el navegador pide el que necesita. */
export const LADOS = { chica: 320, grande: 560 } as const;

export function fuentesDeIngrediente(clave: string): { src: string; srcset: string } {
  return { src: `${RUTA}/${clave}.webp`, srcset: `${RUTA}/${clave}-m.webp ${LADOS.chica}w, ${RUTA}/${clave}.webp ${LADOS.grande}w` };
}

/**
 * Ingredientes de la pirámide (perfume_piramide guarda texto libre, como
 * "Haba tonka" o "Raíz de iris") → la foto que los muestra TAL CUAL. Solo
 * coincidencias exactas: una bergamota no se ilustra con una naranja ni un
 * jazmín con una gardenia. Lo que no está aquí queda pendiente de foto.
 */
export const FOTO_DE_INGREDIENTE: Readonly<Record<string, string>> = {
  vainilla: "vainilla",
  "vainilla-bourbon": "vainilla",
  "vaina-de-vainilla": "vainilla",
  "orquidea-de-vainilla": "vainilla",
  caramelo: "caramelo",
  toffee: "caramelo",
  canela: "canela",
  lavanda: "lavanda",
  "lavanda-silvestre": "lavanda",
  "lavanda-azul": "lavanda",
  iris: "iris",
  "raiz-de-iris": "iris",
  miel: "miel",
  tabaco: "tabaco",
  "hoja-de-tabaco": "tabaco",
  cuero: "cuero",
  cacao: "cacao",
  chocolate: "cacao",
  peonia: "peonia",
  pachuli: "pachuli",
  sandalo: "sandalo",
  menta: "menta",
  romero: "romero",
  ambar: "ambar",
  durazno: "durazno",
  melocoton: "durazno",
  "anis-estrellado": "anis",
  anis: "anis",
  "pimienta-rosa": "pimienta",
  macarons: "macaron",
  macaron: "macaron",
  almizcle: "algodon",
  naranja: "citricos",
  limon: "citricos",
  gardenia: "flor-blanca",
  "flores-blancas": "flor-blanca",
  "notas-acuaticas": "agua",
  "notas-marinas": "agua",
  "hojas-verdes": "hojas",
  "notas-verdes": "hojas",
  pina: "tropical",
};

/** La foto de una nota del catálogo o de la pirámide, o null si aún no tiene. */
export function fotoDeNota(nota: string): string | null {
  const s = slug(nota);
  const foto = INGREDIENTE_DE[s]?.foto ?? FOTO_DE_INGREDIENTE[s];
  return foto && FOTOS[foto] ? foto : null;
}

/**
 * La imagen de una nota (siempre la misma toma, para que el navegador la
 * baje una sola vez y la reutilice en todos los perfumes que la comparten).
 * null = foto pendiente: quien la pinta pone la alternativa.
 */
export function imagenDeNota(nota: string): { src: string; srcset: string } | null {
  const foto = fotoDeNota(nota);
  return foto ? fuentesDeIngrediente(`${foto}-1`) : null;
}

/** Las notas registradas del perfume que tienen foto, de la más a la menos característica, sin repetir foto. */
export function notasConFoto(p: PerfumePublico, tope = 5): { nota: string; foto: string }[] {
  const vistas = new Set<string>();
  return p.notas
    .map((n) => ({ nota: n.nota, foto: fotoDeNota(n.nota), peso: INGREDIENTE_DE[slug(n.nota)]?.peso ?? 0.5 }))
    .filter((n): n is { nota: string; foto: string; peso: number } => n.foto !== null)
    .sort((a, b) => b.peso - a.peso)
    .filter((n) => !vistas.has(n.foto) && Boolean(vistas.add(n.foto)))
    .slice(0, tope)
    .map(({ nota, foto }) => ({ nota, foto }));
}
