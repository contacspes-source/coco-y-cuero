/**
 * Qué ingredientes representan a un perfume en la portada: de sus notas
 * registradas a las fotos de publico/assets/img/ingredientes.
 *
 * Solo se traduce lo que está en el catálogo. Una nota sin foto que la
 * represente bien no sale: nunca se pone otra cosa en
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
  "abeto-balsamico": { tomas: [0.97], luz: "hoja" },
  agua: { tomas: [1.004, 0.995], luz: "agua" },
  ahumado: { tomas: [0.379], luz: "arena" },
  albahaca: { tomas: [0.963], luz: "hoja" },
  aldehidico: { tomas: [1.079], luz: "agua" },
  algas: { tomas: [0.539], luz: "hoja" },
  algodon: { tomas: [0.848], luz: "arena" },
  almendra: { tomas: [1.267], luz: "petalo" },
  ambar: { tomas: [0.957, 0.988], luz: "ambar" },
  "ambar-gris": { tomas: [1.087], luz: "agua" },
  animalico: { tomas: [1.244], luz: "arena" },
  anis: { tomas: [0.941, 0.996], luz: "arena" },
  azafran: { tomas: [1.369], luz: "ambar" },
  azahar: { tomas: [0.989], luz: "hoja" },
  azucar: { tomas: [0.8], luz: "agua" },
  benjui: { tomas: [1.204], luz: "ambar" },
  bergamota: { tomas: [1.501], luz: "hoja" },
  cacao: { tomas: [1.421], luz: "arena" },
  cafe: { tomas: [1.15], luz: "arena" },
  calamo: { tomas: [1.047], luz: "arena" },
  calendula: { tomas: [0.841], luz: "ambar" },
  "cana-de-azucar": { tomas: [1.404], luz: "hoja" },
  canela: { tomas: [1.053, 1.273], luz: "ambar" },
  caramelo: { tomas: [1.063, 1.004], luz: "ambar" },
  cardamomo: { tomas: [1.493], luz: "hoja" },
  castana: { tomas: [1.279], luz: "arena" },
  cedro: { tomas: [1.595], luz: "arena" },
  cereza: { tomas: [0.964], luz: "petalo" },
  champana: { tomas: [0.65], luz: "ambar" },
  chocolate: { tomas: [0.909], luz: "arena" },
  cilantro: { tomas: [1.497], luz: "hoja" },
  cipres: { tomas: [0.895], luz: "hoja" },
  ciruela: { tomas: [1.551], luz: "lila" },
  "ciruela-mirabel": { tomas: [1.109], luz: "ambar" },
  citricos: { tomas: [1.107, 0.989], luz: "ambar" },
  coco: { tomas: [1.236], luz: "arena" },
  cremoso: { tomas: [1.073], luz: "arena" },
  cuero: { tomas: [1.181], luz: "arena" },
  davana: { tomas: [0.786], luz: "hoja" },
  durazno: { tomas: [1.083, 0.907], luz: "petalo" },
  "durazno-entero": { tomas: [1.573], luz: "ambar" },
  elemi: { tomas: [1.039], luz: "ambar" },
  enebro: { tomas: [0.98], luz: "hoja" },
  "flor-amarilla": { tomas: [0.955], luz: "ambar" },
  "flor-blanca": { tomas: [1.25, 1.256], luz: "hoja" },
  frambuesa: { tomas: [0.977], luz: "petalo" },
  fresa: { tomas: [1.327], luz: "petalo" },
  "frutas-confitadas": { tomas: [1.353], luz: "ambar" },
  "frutos-secos": { tomas: [1.009], luz: "arena" },
  geranio: { tomas: [0.791], luz: "hoja" },
  "grosella-negra": { tomas: [0.604], luz: "lila" },
  "haba-tonka": { tomas: [1.085], luz: "arena" },
  hielo: { tomas: [1.049, 1.069], luz: "agua" },
  "hoja-de-violeta": { tomas: [0.984], luz: "hoja" },
  hojas: { tomas: [0.88, 0.871], luz: "hoja" },
  incienso: { tomas: [1.087], luz: "ambar" },
  iris: { tomas: [1.02], luz: "lila" },
  jabonoso: { tomas: [1.284], luz: "arena" },
  jara: { tomas: [1.016], luz: "petalo" },
  jazmin: { tomas: [0.945], luz: "hoja" },
  jengibre: { tomas: [1.256], luz: "arena" },
  laudano: { tomas: [1.085], luz: "arena" },
  lavanda: { tomas: [0.791, 0.598], luz: "lila" },
  leche: { tomas: [1.718], luz: "agua" },
  licor: { tomas: [0.714], luz: "ambar" },
  limon: { tomas: [1.538], luz: "ambar" },
  "lirio-de-los-valles": { tomas: [0.688], luz: "hoja" },
  loto: { tomas: [1.184], luz: "petalo" },
  macaron: { tomas: [1.141, 1.041], luz: "petalo" },
  "madera-ambarada": { tomas: [1.071], luz: "ambar" },
  "madera-flotante": { tomas: [3.128], luz: "agua" },
  malvavisco: { tomas: [1.037], luz: "petalo" },
  mandarina: { tomas: [1.421], luz: "ambar" },
  manzana: { tomas: [0.871], luz: "petalo" },
  maracuya: { tomas: [1.505], luz: "ambar" },
  mate: { tomas: [1.522], luz: "hoja" },
  menta: { tomas: [1.129, 0.896], luz: "hoja" },
  "menta-fresca": { tomas: [0.795], luz: "hoja" },
  metalico: { tomas: [0.552], luz: "agua" },
  miel: { tomas: [0.886], luz: "ambar" },
  mimosa: { tomas: [0.875], luz: "ambar" },
  mineral: { tomas: [0.979], luz: "agua" },
  musgoso: { tomas: [1.057], luz: "hoja" },
  naranja: { tomas: [1.692], luz: "ambar" },
  "naranja-sanguina": { tomas: [1.045], luz: "petalo" },
  "nuez-moscada": { tomas: [1.628], luz: "arena" },
  oud: { tomas: [1.215], luz: "arena" },
  pachuli: { tomas: [0.934], luz: "hoja" },
  peonia: { tomas: [1.059], luz: "petalo" },
  pera: { tomas: [0.646], luz: "hoja" },
  pimienta: { tomas: [1.092, 0.875], luz: "petalo" },
  "pimienta-de-jamaica": { tomas: [1.244], luz: "arena" },
  "pimienta-negra": { tomas: [1.411], luz: "arena" },
  "pimienta-roja": { tomas: [1.586], luz: "petalo" },
  "pimienta-rosa": { tomas: [0.912], luz: "petalo" },
  polvo: { tomas: [1.005], luz: "petalo" },
  praline: { tomas: [1.436], luz: "ambar" },
  roble: { tomas: [1.293], luz: "arena" },
  romero: { tomas: [0.755, 0.793], luz: "hoja" },
  "romero-rama": { tomas: [0.729], luz: "hoja" },
  rosa: { tomas: [1.063], luz: "petalo" },
  salado: { tomas: [1.184], luz: "agua" },
  salvia: { tomas: [0.929], luz: "hoja" },
  "salvia-azul": { tomas: [0.475], luz: "lila" },
  "salvia-esclarea": { tomas: [0.643], luz: "lila" },
  sandalo: { tomas: [0.968, 0.662], luz: "arena" },
  sandia: { tomas: [0.991], luz: "petalo" },
  "smores-de-fresa": { tomas: [1.443], luz: "petalo" },
  tabaco: { tomas: [0.77], luz: "ambar" },
  terroso: { tomas: [0.982], luz: "arena" },
  tomillo: { tomas: [0.939], luz: "hoja" },
  toronja: { tomas: [1.204], luz: "petalo" },
  tropical: { tomas: [0.777], luz: "ambar" },
  trufa: { tomas: [1.6], luz: "arena" },
  tuberosa: { tomas: [0.595], luz: "hoja" },
  vainilla: { tomas: [0.796, 0.648], luz: "arena" },
  verbena: { tomas: [0.925], luz: "hoja" },
  violeta: { tomas: [0.786], luz: "lila" },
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
  cafe: { foto: "cafe", peso: 0.96 },
  miel: { foto: "miel", peso: 0.95 },
  cereza: { foto: "cereza", peso: 0.95 },
  canela: { foto: "canela", peso: 0.94 },
  tropical: { foto: "tropical", peso: 0.93 },
  almendra: { foto: "almendra", peso: 0.93 },
  coco: { foto: "coco", peso: 0.93 },
  lavanda: { foto: "lavanda", peso: 0.92 },
  tuberosa: { foto: "tuberosa", peso: 0.92 },
  violeta: { foto: "violeta", peso: 0.92 },
  pachuli: { foto: "pachuli", peso: 0.9 },
  "frutos-secos": { foto: "frutos-secos", peso: 0.9 },
  rosa: { foto: "rosa", peso: 0.9 },
  caramelo: { foto: "caramelo", peso: 0.89 },
  "flor-amarilla": { foto: "flor-amarilla", peso: 0.88 },
  musgoso: { foto: "musgoso", peso: 0.86 },
  vainilla: { foto: "vainilla", peso: 0.85 },
  ahumado: { foto: "ahumado", peso: 0.85 },
  "flor-blanca": { foto: "flor-blanca", peso: 0.84 },
  licor: { foto: "licor", peso: 0.82 },
  verde: { foto: "hojas", peso: 0.8 },
  terroso: { foto: "terroso", peso: 0.8 },
  fresco: { foto: "menta", peso: 0.78 },
  "especiado-fresco": { foto: "pimienta", peso: 0.76 },
  salado: { foto: "salado", peso: 0.75 },
  citrico: { foto: "citricos", peso: 0.74 },
  acuatico: { foto: "agua", peso: 0.72 },
  marino: { foto: "agua", peso: 0.7 },
  ozonico: { foto: "hielo", peso: 0.7 },
  cremoso: { foto: "cremoso", peso: 0.7 },
  mineral: { foto: "mineral", peso: 0.7 },
  frutal: { foto: "durazno", peso: 0.68 },
  afrutado: { foto: "durazno", peso: 0.66 },
  ambar: { foto: "ambar", peso: 0.65 },
  picante: { foto: "anis", peso: 0.62 },
  floral: { foto: "peonia", peso: 0.6 },
  aldehidico: { foto: "aldehidico", peso: 0.6 },
  animalico: { foto: "animalico", peso: 0.6 },
  jabonoso: { foto: "jabonoso", peso: 0.6 },
  herbal: { foto: "romero", peso: 0.56 },
  aromatico: { foto: "romero", peso: 0.54 },
  madera: { foto: "sandalo", peso: 0.52 },
  oriental: { foto: "ambar", peso: 0.5 },
  balsamico: { foto: "ambar", peso: 0.5 },
  amaderado: { foto: "sandalo", peso: 0.5 },
  metalico: { foto: "metalico", peso: 0.45 },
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
  chocolate: "chocolate",
  peonia: "peonia",
  pachuli: "pachuli",
  sandalo: "sandalo",
  menta: "menta-fresca",
  romero: "romero-rama",
  ambar: "ambar",
  durazno: "durazno-entero",
  melocoton: "durazno-entero",
  "anis-estrellado": "anis",
  anis: "anis",
  "pimienta-rosa": "pimienta-rosa",
  macarons: "macaron",
  macaron: "macaron",
  almizcle: "algodon",
  naranja: "naranja",
  gardenia: "flor-blanca",
  "flores-blancas": "flor-blanca",
  "notas-acuaticas": "agua",
  "notas-marinas": "agua",
  "hojas-verdes": "hojas",
  "notas-verdes": "hojas",
  pina: "tropical",
  "rosa-bulgara": "rosa",
  "musgo-de-roble": "musgoso",
  musgo: "musgoso",
  vetiver: "terroso",
  "ylang-ylang": "flor-amarilla",
  "crema-batida": "cremoso",
  sal: "salado",
  bergamota: "bergamota",
  "bergamota-siciliana": "bergamota",
  "haba-tonka": "haba-tonka",
  cardamomo: "cardamomo",
  cedro: "cedro",
  "cedro-de-virginia": "cedro",
  jazmin: "jazmin",
  manzana: "manzana",
  mandarina: "mandarina",
  tangerina: "mandarina",
  azafran: "azafran",
  azahar: "azahar",
  "grosella-negra": "grosella-negra",
  incienso: "incienso",
  olibano: "incienso",
  limon: "limon",
  "limon-italiano": "limon",
  "abeto-balsamico": "abeto-balsamico",
  albahaca: "albahaca",
  algas: "algas",
  "ambar-gris": "ambar-gris",
  azucar: "azucar",
  benjui: "benjui",
  calamo: "calamo",
  calendula: "calendula",
  "cana-de-azucar": "cana-de-azucar",
  castana: "castana",
  champana: "champana",
  cilantro: "cilantro",
  cipres: "cipres",
  ciruela: "ciruela",
  "ciruela-mirabel": "ciruela-mirabel",
  davana: "davana",
  elemi: "elemi",
  enebro: "enebro",
  frambuesa: "frambuesa",
  fresa: "fresa",
  "frutas-confitadas": "frutas-confitadas",
  geranio: "geranio",
  "hoja-de-violeta": "hoja-de-violeta",
  jara: "jara",
  jengibre: "jengibre",
  laudano: "laudano",
  leche: "leche",
  "lirio-de-los-valles": "lirio-de-los-valles",
  loto: "loto",
  "madera-ambarada": "madera-ambarada",
  "madera-flotante": "madera-flotante",
  malvavisco: "malvavisco",
  maracuya: "maracuya",
  mate: "mate",
  mimosa: "mimosa",
  "naranja-sanguina": "naranja-sanguina",
  "nuez-moscada": "nuez-moscada",
  oud: "oud",
  pera: "pera",
  "pimienta-de-jamaica": "pimienta-de-jamaica",
  "pimienta-negra": "pimienta-negra",
  "pimienta-roja": "pimienta-roja",
  praline: "praline",
  roble: "roble",
  salvia: "salvia",
  "salvia-azul": "salvia-azul",
  "salvia-esclarea": "salvia-esclarea",
  sandia: "sandia",
  "s-mores-de-fresa": "smores-de-fresa",
  tomillo: "tomillo",
  toronja: "toronja",
  trufa: "trufa",
  verbena: "verbena",
  // el mismo ingrediente con otro apellido, o la nota general con su foto de siempre
  "almizcle-blanco": "algodon",
  aldehidos: "aldehidico",
  "ambar-ligero": "ambar",
  "agua-de-coco": "coco",
  "notas-amaderadas": "sandalo",
  "notas-especiadas": "anis",
  "notas-frutales": "durazno",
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
