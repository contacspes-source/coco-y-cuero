/**
 * Las once familias de «Encuentra tu aroma» y la regla que decide a
 * cuáles pertenece cada perfume. Solo cuentas: ni DOM ni red.
 *
 * Cada nota (acorde) apunta a una familia. Un perfume tiene una familia
 * principal y hasta tres secundarias, según qué tan fuertes son sus
 * acordes y qué tanto definen a su familia. Por eso un perfume con
 * vainilla al fondo no se vuelve «Dulce y gourmand» solo por tenerla.
 *
 * La fuerza y la familia de cada nota llegan de la base (migración 047).
 * Si faltan (respaldo o base sin la 047) se usa la tabla de aquí y todos
 * los acordes pesan lo mismo.
 */
import type { NotaPublica, PerfumePublico } from "../../compartido/tipos";
import { sinAcentos } from "../../compartido/texto";
import { fotoDeNota } from "./ingredientes";

export interface Subfamilia {
  clave: string;
  nombre: string;
  notas: readonly string[];
}

export interface FamiliaAroma {
  clave: string;
  nombre: string;
  corto: string;
  /** otras palabras con las que se busca (el nombre completo confundiría: «tabaco» no es todo el cuero) */
  busca: string;
  /** notas que solo definen a la familia, sin subfamilia */
  notas: readonly string[];
  subfamilias: readonly Subfamilia[];
}

export const FAMILIAS: readonly FamiliaAroma[] = [
  {
    clave: "floral",
    nombre: "Floral",
    corto: "Floral",
    busca: "floral",
    notas: ["floral", "aldehídico"],
    subfamilias: [
      { clave: "floral-blanco", nombre: "Floral blanco", notas: ["flor blanca", "tuberosa"] },
      { clave: "rosa", nombre: "Rosa", notas: ["rosa"] },
      { clave: "flores-amarillas", nombre: "Flores amarillas", notas: ["flor amarilla"] },
    ],
  },
  {
    clave: "gourmand",
    nombre: "Dulce y gourmand",
    corto: "Dulce",
    busca: "dulce gourmand",
    notas: ["dulce"],
    subfamilias: [
      { clave: "vainilla", nombre: "Vainilla", notas: ["vainilla"] },
      { clave: "coco-y-cremoso", nombre: "Coco y cremoso", notas: ["coco", "cremoso"] },
      { clave: "cacao-y-cafe", nombre: "Cacao y café", notas: ["cacao", "café"] },
      { clave: "caramelo-y-miel", nombre: "Caramelo y miel", notas: ["caramelo", "miel"] },
      { clave: "almendra-y-nuez", nombre: "Almendra y nuez", notas: ["almendra", "frutos secos"] },
      { clave: "licor", nombre: "Licor", notas: ["licor"] },
    ],
  },
  {
    clave: "ambar",
    nombre: "Ámbar",
    corto: "Ámbar",
    busca: "ambar oriental",
    notas: ["ámbar"],
    subfamilias: [{ clave: "balsamico", nombre: "Balsámico", notas: ["balsámico"] }],
  },
  {
    clave: "amaderado",
    nombre: "Amaderado",
    corto: "Amaderado",
    busca: "amaderado madera",
    notas: ["amaderado"],
    subfamilias: [
      { clave: "pachuli-y-tierra", nombre: "Pachulí y tierra", notas: ["pachulí", "terroso"] },
      { clave: "musgo", nombre: "Musgo", notas: ["musgoso"] },
    ],
  },
  {
    clave: "especiado",
    nombre: "Especiado",
    corto: "Especiado",
    busca: "especiado",
    notas: [],
    subfamilias: [
      { clave: "especia-calida", nombre: "Especia cálida", notas: ["picante", "canela"] },
      { clave: "especia-fresca", nombre: "Especia fresca", notas: ["especiado fresco"] },
    ],
  },
  {
    clave: "aromatico",
    nombre: "Aromático",
    corto: "Aromático",
    busca: "aromatico",
    notas: ["aromático"],
    subfamilias: [
      { clave: "verde-y-herbal", nombre: "Verde y herbal", notas: ["verde", "herbal"] },
      { clave: "lavanda", nombre: "Lavanda", notas: ["lavanda"] },
    ],
  },
  {
    clave: "frutal",
    nombre: "Frutal",
    corto: "Frutal",
    busca: "frutal",
    notas: ["frutal"],
    subfamilias: [
      { clave: "tropical", nombre: "Tropical", notas: ["tropical"] },
      { clave: "cereza", nombre: "Cereza", notas: ["cereza"] },
    ],
  },
  { clave: "citrico", nombre: "Cítrico", corto: "Cítrico", busca: "citrico", notas: ["cítrico"], subfamilias: [] },
  {
    clave: "acuatico",
    nombre: "Acuático",
    corto: "Acuático",
    busca: "acuatico",
    notas: ["acuático", "mineral"],
    subfamilias: [
      { clave: "marino-y-salado", nombre: "Marino y salado", notas: ["marino", "salado"] },
      { clave: "aire", nombre: "Aire", notas: ["ozónico"] },
    ],
  },
  {
    clave: "atalcado",
    nombre: "Atalcado y almizclado",
    corto: "Atalcado",
    busca: "atalcado",
    notas: ["atalcado", "jabonoso"],
    subfamilias: [
      { clave: "almizclado", nombre: "Almizclado", notas: ["almizcle"] },
      { clave: "iris-y-violeta", nombre: "Iris y violeta", notas: ["iris", "violeta"] },
    ],
  },
  {
    clave: "cuero",
    nombre: "Cuero y tabaco",
    corto: "Cuero y tabaco",
    busca: "",
    notas: [],
    subfamilias: [
      { clave: "cuero-y-piel", nombre: "Cuero", notas: ["cuero", "animálico"] },
      { clave: "tabaco", nombre: "Tabaco", notas: ["tabaco"] },
      { clave: "ahumado", nombre: "Ahumado", notas: ["ahumado"] },
    ],
  },
];

export const familiaPorClave = (clave: string | null | undefined): FamiliaAroma | undefined => FAMILIAS.find((f) => f.clave === clave);

/** Una subfamilia se ofrece desde esta cantidad de perfumes; las demás esperan a que crezca el catálogo. */
export const MINIMO_SUBFAMILIA = 10;

/** Nombres repetidos en la base que quieren decir lo mismo. */
const MISMA_NOTA: Record<string, string> = { madera: "amaderado", afrutado: "frutal", oriental: "ámbar" };
export const notaCanonica = (nota: string): string => {
  const n = nota.trim().toLowerCase();
  return MISMA_NOTA[n] ?? n;
};

interface Lugar {
  familia: string;
  subfamilia: string | null;
}
/** Familia de cada nota. «fresco» y «metálico» son cualidades, no familias. */
export const FAMILIA_DE_NOTA: ReadonlyMap<string, Lugar> = new Map(
  FAMILIAS.flatMap((f) => [
    ...f.notas.map((n): [string, Lugar] => [n, { familia: f.clave, subfamilia: null }]),
    ...f.subfamilias.flatMap((s) => s.notas.map((n): [string, Lugar] => [n, { familia: f.clave, subfamilia: s.clave }])),
  ]),
);

/**
 * Qué tanto define una nota a su familia. El almizcle o la madera están en
 * el fondo de casi cualquier perfume; el cuero o la rosa, no. (1 = del todo)
 */
const DEFINE: Record<string, number> = {
  amaderado: 0.85, dulce: 0.85, floral: 0.95, aromático: 0.9, picante: 0.9, "especiado fresco": 0.75,
  atalcado: 0.75, almizcle: 0.6, verde: 0.7, cremoso: 0.7, animálico: 0.7, ahumado: 0.8,
  aldehídico: 0.7, cítrico: 0.9, frutal: 0.9, balsámico: 0.8, licor: 0.7,
};

/** Peso según el lugar del acorde: el 1.º es el que más se siente. */
const POR_LUGAR = [1, 0.92, 0.84, 0.74, 0.64, 0.55, 0.47, 0.4, 0.34, 0.3];
/** Peso parejo cuando no se conoce el orden. */
const SIN_ORDEN = 0.8;
/** Los acordes que acompañan al más fuerte de una familia suman, pero menos. */
const ACOMPANA = 0.3;
/** Una familia es secundaria si llega a esta parte de la principal. */
const SECUNDARIA_DESDE = 0.55;
const MAXIMO_SECUNDARIAS = 3;

/** En empate gana la más particular (la que menos perfumes comparten). */
const DESEMPATE = ["cuero", "gourmand", "ambar", "acuatico", "citrico", "especiado", "aromatico", "floral", "frutal", "amaderado", "atalcado"];

export const SENSACIONES: readonly { clave: string; nombre: string; notas: readonly string[] }[] = [
  { clave: "fresco", nombre: "Fresco", notas: ["cítrico", "fresco", "acuático", "marino", "ozónico", "verde", "especiado fresco"] },
  { clave: "calido", nombre: "Cálido", notas: ["ámbar", "picante", "canela", "tabaco", "balsámico"] },
  { clave: "dulce", nombre: "Dulce", notas: ["dulce", "caramelo", "cacao", "miel", "vainilla"] },
  { clave: "cremoso", nombre: "Cremoso", notas: ["vainilla", "coco", "cremoso", "almendra"] },
  { clave: "jugoso", nombre: "Jugoso", notas: ["frutal", "tropical", "cereza"] },
  { clave: "seco", nombre: "Seco", notas: ["amaderado", "cuero", "terroso", "musgoso", "ahumado"] },
  { clave: "suave", nombre: "Suave y empolvado", notas: ["atalcado", "iris", "violeta", "almizcle"] },
];
/** Parte de los acordes que debe compartir una sensación para sentirse. */
const SE_SIENTE_DESDE = 0.3;
const MAXIMO_SENSACIONES = 3;

export interface Clasificacion {
  principal: string | null;
  secundarias: string[];
  subfamilias: string[];
  sensaciones: string[];
  /** acordes sin repetir, del más fuerte al más débil */
  acordes: string[];
  /** true si el orden de los acordes está registrado con su fuente */
  conOrden: boolean;
}

interface Acorde {
  nota: string;
  familia: string | null;
  subfamilia: string | null;
  fuerza: number | null;
}

function acordesDe(notas: readonly NotaPublica[]): Acorde[] {
  const vistos = new Map<string, Acorde>();
  for (const n of notas) {
    const nota = notaCanonica(n.nota);
    const propia = FAMILIA_DE_NOTA.get(nota);
    const fuerza = typeof n.fuerza === "number" && n.fuerza > 0 ? n.fuerza : null;
    const antes = vistos.get(nota);
    if (antes) {
      if (fuerza !== null && (antes.fuerza === null || fuerza < antes.fuerza)) antes.fuerza = fuerza;
      continue;
    }
    // la base manda; la tabla de arriba es para cuando no trae el dato
    vistos.set(nota, { nota, fuerza, familia: n.aroma ?? propia?.familia ?? null, subfamilia: n.aroma ? (n.subaroma ?? null) : (propia?.subfamilia ?? null) });
  }
  return [...vistos.values()].sort((a, b) => (a.fuerza ?? 99) - (b.fuerza ?? 99));
}

const redondo = (n: number) => Math.round(n * 1000) / 1000;

function calcular(p: Pick<PerfumePublico, "notas" | "familiasManuales">): Clasificacion {
  const acordes = acordesDe(p.notas);
  const conOrden = acordes.some((a) => a.fuerza !== null);
  // con orden registrado, solo definen al perfume los acordes que confirma la fuente
  const cuentan = conOrden ? acordes.filter((a) => a.fuerza !== null) : acordes;
  const peso = new Map(cuentan.map((a, i) => [a.nota, conOrden ? (POR_LUGAR[i] ?? POR_LUGAR.at(-1)!) : SIN_ORDEN]));

  const puntos = new Map<string, number[]>();
  for (const a of cuentan) {
    if (!a.familia || !familiaPorClave(a.familia)) continue;
    puntos.set(a.familia, [...(puntos.get(a.familia) ?? []), peso.get(a.nota)! * (DEFINE[a.nota] ?? 1)]);
  }
  const orden = [...puntos]
    .map(([clave, lista]) => {
      const mayor = Math.max(...lista);
      return { clave, total: redondo(mayor + ACOMPANA * (lista.reduce((s, x) => s + x, 0) - mayor)) };
    })
    .sort((a, b) => b.total - a.total || DESEMPATE.indexOf(a.clave) - DESEMPATE.indexOf(b.clave));

  let principal = orden[0]?.clave ?? null;
  let secundarias = orden
    .slice(1)
    .filter((x) => x.total >= SECUNDARIA_DESDE * orden[0]!.total)
    .slice(0, MAXIMO_SECUNDARIAS)
    .map((x) => x.clave);

  // lo que Jorge corrige a mano gana sobre la cuenta
  const manual = (p.familiasManuales ?? []).filter((m) => familiaPorClave(m.clave));
  const suPrincipal = manual.find((m) => m.papel === "principal");
  if (suPrincipal) {
    principal = suPrincipal.clave;
    secundarias = manual.filter((m) => m.papel === "secundaria" && m.clave !== principal).map((m) => m.clave);
  }

  const familias = principal ? [principal, ...secundarias] : [];
  const total = [...peso.values()].reduce((s, x) => s + x, 0);
  return {
    principal,
    secundarias,
    subfamilias: [...new Set(cuentan.filter((a) => a.subfamilia && familias.includes(a.familia!)).map((a) => a.subfamilia!))],
    sensaciones: SENSACIONES.map((s) => ({ clave: s.clave, parte: s.notas.reduce((t, n) => t + (peso.get(n) ?? 0), 0) / (total || 1) }))
      .filter((s) => s.parte >= SE_SIENTE_DESDE)
      .sort((a, b) => b.parte - a.parte)
      .slice(0, MAXIMO_SENSACIONES)
      .map((s) => s.clave),
    acordes: acordes.map((a) => a.nota),
    conOrden,
  };
}

// se consulta muchas veces por pantalla (conteos): se calcula una vez por perfume
const memoria = new WeakMap<object, Clasificacion>();
export function clasificar(p: Pick<PerfumePublico, "notas" | "familiasManuales">): Clasificacion {
  let c = memoria.get(p);
  if (!c) memoria.set(p, (c = calcular(p)));
  return c;
}

/** La principal y luego las secundarias. */
export function familiasDe(p: PerfumePublico): string[] {
  const c = clasificar(p);
  return c.principal ? [c.principal, ...c.secundarias] : [];
}

export const familiaPrincipal = (p: PerfumePublico): string | null => clasificar(p).principal;

/**
 * Las notas que distinguen a una familia, contadas en sus perfumes reales:
 * primero las propias de la familia y, si son pocas, las que más la acompañan
 * en comparación con el resto del catálogo. No repite la foto de otra nota.
 */
export function notasDeFamilia(perfumes: readonly PerfumePublico[], familia: string, tope = 5): string[] {
  const enTodos = new Map<string, number>();
  const enFamilia = new Map<string, number>();
  let deLaFamilia = 0;
  for (const p of perfumes) {
    const suya = familiasDe(p).includes(familia);
    if (suya) deLaFamilia++;
    for (const nota of clasificar(p).acordes) {
      enTodos.set(nota, (enTodos.get(nota) ?? 0) + 1);
      if (suya) enFamilia.set(nota, (enFamilia.get(nota) ?? 0) + 1);
    }
  }
  const propia = (nota: string) => FAMILIA_DE_NOTA.get(nota)?.familia === familia;
  // qué tan de esta familia es la compañera: cuántas veces sale aquí por cada vez que sale en el catálogo
  const pesoDe = (nota: string, n: number) => (propia(nota) ? n : (n * n) / enTodos.get(nota)!);
  const candidatas = [...enFamilia]
    .filter(([nota, n]) => propia(nota) || (FAMILIA_DE_NOTA.has(nota) && n >= deLaFamilia * 0.1))
    .sort(([a, na], [b, nb]) => Number(propia(b)) - Number(propia(a)) || pesoDe(b, nb) - pesoDe(a, na) || a.localeCompare(b, "es"));

  const fotos = new Set<string>();
  const salida: string[] = [];
  for (const [nota] of candidatas) {
    if (salida.length === tope) break;
    const foto = fotoDeNota(nota);
    if (foto && fotos.has(foto)) continue;
    if (foto) fotos.add(foto);
    salida.push(nota);
  }
  return salida;
}

/** Palabras por las que se encuentra un perfume al buscar un aroma. */
export function palabrasDeAroma(p: PerfumePublico): string {
  return [...p.notas.map((n) => n.nota), ...clasificar(p).acordes, ...familiasDe(p).map((f) => familiaPorClave(f)?.busca ?? "")].join(" ");
}

/** Notas agrupadas por familia: primero la principal, luego en el orden de FAMILIAS. */
export function notasPorFamilia(p: PerfumePublico): { familia: string; clave: string; notas: string[] }[] {
  const { principal } = clasificar(p);
  const grupos = new Map<string, string[]>();
  for (const a of acordesDe(p.notas)) {
    const clave = familiaPorClave(a.familia) ? a.familia! : "otras";
    grupos.set(clave, [...(grupos.get(clave) ?? []), a.nota]);
  }
  const lugar = (clave: string) => (clave === principal ? -1 : clave === "otras" ? 99 : FAMILIAS.findIndex((f) => f.clave === clave));
  return [...grupos]
    .sort((a, b) => lugar(a[0]) - lugar(b[0]))
    .map(([clave, notas]) => ({ familia: familiaPorClave(clave)?.nombre ?? "Otras notas", clave, notas }));
}

/** Enlaces de antes (?aroma=…, cinco familias) → las familias de ahora. */
export const AROMA_ANTERIOR: Record<string, readonly string[]> = {
  cuero: ["ambar", "cuero"],
  dulce: ["gourmand"],
  floral: ["floral"],
  amaderado: ["amaderado"],
  fresco: ["citrico", "acuatico"],
};

export interface IdeaDeAroma {
  tipo: "familia" | "subfamilia" | "nota";
  etiqueta: string;
  detalle: string;
  familia?: string;
  subfamilia?: string;
}

/** Lo que se ofrece al escribir en el buscador: familias, subfamilias y notas que sí hay en el catálogo. */
export function ideasDeAroma(perfumes: PerfumePublico[], texto: string, cuantas = 6): IdeaDeAroma[] {
  const q = sinAcentos(texto.trim());
  if (q.length < 2) return [];
  const empieza = (s: string) => sinAcentos(s).split(/\s+/).some((w) => w.startsWith(q)) || sinAcentos(s).startsWith(q);
  const cuenta = (si: (p: PerfumePublico) => boolean) => perfumes.filter((p) => !p.soloDecant && si(p)).length;
  const letrero = (n: number) => (n === 1 ? "1 perfume" : `${n} perfumes`);
  const r: { idea: IdeaDeAroma; n: number }[] = [];
  for (const f of FAMILIAS) {
    if (empieza(f.nombre) || (f.busca && empieza(f.busca))) {
      const n = cuenta((p) => familiasDe(p).includes(f.clave));
      r.push({ n, idea: { tipo: "familia", etiqueta: f.nombre, detalle: `Familia · ${letrero(n)}`, familia: f.clave } });
    }
    for (const s of f.subfamilias) {
      if (!empieza(s.nombre) && !s.notas.some(empieza)) continue;
      const n = cuenta((p) => clasificar(p).subfamilias.includes(s.clave));
      if (n >= MINIMO_SUBFAMILIA)
        r.push({ n, idea: { tipo: "subfamilia", etiqueta: s.nombre, detalle: `${f.corto} · ${letrero(n)}`, familia: f.clave, subfamilia: s.clave } });
    }
  }
  for (const nota of new Set(perfumes.flatMap((p) => clasificar(p).acordes))) {
    if (!empieza(nota)) continue;
    const n = cuenta((p) => clasificar(p).acordes.includes(nota));
    r.push({ n, idea: { tipo: "nota", etiqueta: nota[0]!.toUpperCase() + nota.slice(1), detalle: `Nota · ${letrero(n)}` } });
  }
  return r.filter((x) => x.n > 0).map((x) => x.idea).slice(0, cuantas);
}
