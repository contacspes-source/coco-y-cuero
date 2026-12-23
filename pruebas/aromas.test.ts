import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { NotaPublica, PerfumePublico } from "../compartido/tipos";
import {
  AROMA_ANTERIOR,
  FAMILIAS,
  FAMILIA_DE_NOTA,
  MINIMO_SUBFAMILIA,
  SENSACIONES,
  clasificar,
  familiasDe,
  ideasDeAroma,
  notasDeFamilia,
  notasPorFamilia,
} from "../sitio/negocio/aromas";
import { SIN_FILTROS, conFamilias, conteos, escribirFiltros, filtrar, filtrosActivos, leerFiltros, opcionesDeFamilia, quitarFiltro, type Filtros } from "../sitio/negocio/catalogo";
import { aPerfume } from "../sitio/datos/fuente-catalogo";

let siguiente = 1;
/** Un perfume con sus acordes del más fuerte al más débil. */
function p(acordes: string[], parcial: Partial<PerfumePublico> = {}, conOrden = true): PerfumePublico {
  const id = siguiente++;
  return {
    id, marca: "Marca", nombre: `Perfume ${id}`, tipo: "EDP", genero: "unisex", categoria: "arabes", imagenUrl: null, descripcion: null,
    presentaciones: [{ id: null, ml: 100, precio: 1000 }],
    notas: acordes.map((nota, i): NotaPublica => ({ nota, familia: null, fuerza: conOrden ? i + 1 : null })),
    ...parcial,
  };
}

describe("clasificación", () => {
  test("la vainilla de fondo no vuelve gourmand a un perfume", () => {
    const c = clasificar(p(["cítrico", "aromático", "amaderado", "especiado fresco", "ámbar", "lavanda", "vainilla"]));
    expect(c.principal).toBe("aromatico");
    expect([c.principal, ...c.secundarias]).not.toContain("gourmand");
    expect(c.subfamilias).not.toContain("vainilla");
  });
  test("con la vainilla al frente, sí", () => {
    const c = clasificar(p(["vainilla", "dulce", "ámbar", "amaderado"]));
    expect(c.principal).toBe("gourmand");
    expect(c.subfamilias).toContain("vainilla");
  });
  test("una principal y como mucho tres secundarias, sin repetir", () => {
    const c = clasificar(p(["cítrico", "rosa", "cuero", "acuático", "ámbar", "frutal", "picante", "lavanda"]));
    expect(c.secundarias).toHaveLength(3);
    expect(new Set([c.principal, ...c.secundarias]).size).toBe(4);
  });
  test("con orden registrado, una nota que la fuente no confirma no define la familia (pero se conserva)", () => {
    const x = p(["cítrico", "aromático"]);
    x.notas.push({ nota: "cuero", familia: null, fuerza: null });
    expect(familiasDe(x)).not.toContain("cuero");
    expect(clasificar(x).acordes).toContain("cuero");
  });
  test("sin orden (respaldo o base sin la 047) también clasifica", () => {
    const c = clasificar(p(["rosa", "floral", "amaderado"], {}, false));
    expect(c).toMatchObject({ principal: "floral", conOrden: false });
  });
  test("nombres repetidos cuentan una sola vez", () =>
    expect(clasificar(p(["madera", "amaderado", "afrutado", "frutal", "oriental", "ámbar"])).acordes).toEqual(["amaderado", "frutal", "ámbar"]));
  test("«fresco» y «metálico» son cualidades, no familias", () => expect(clasificar(p(["fresco", "metálico"])).principal).toBeNull());
  test("sin notas no hay familia ni sensación", () => expect(clasificar(p([]))).toMatchObject({ principal: null, secundarias: [], sensaciones: [] }));
  test("lo que Jorge fija a mano gana", () => {
    const x = p(["vainilla", "dulce"], { familiasManuales: [{ clave: "cuero", papel: "principal" }, { clave: "ambar", papel: "secundaria" }] });
    expect(familiasDe(x)).toEqual(["cuero", "ambar"]);
  });
  test("una corrección sin principal no borra lo calculado", () =>
    expect(familiasDe(p(["vainilla"], { familiasManuales: [{ clave: "cuero", papel: "secundaria" }] }))).toEqual(["gourmand"]));
  test("la familia de una nota la puede mandar la base", () => {
    const x = p([]);
    x.notas = [{ nota: "nota nueva", familia: null, fuerza: 1, aroma: "frutal", subaroma: "cereza" }];
    expect(clasificar(x)).toMatchObject({ principal: "frutal", subfamilias: ["cereza"] });
  });
  test("la ficha agrupa las notas con la familia principal primero", () =>
    expect(notasPorFamilia(p(["cuero", "tabaco", "floral", "fresco"])).map((g) => [g.clave, g.notas])).toEqual([
      ["cuero", ["cuero", "tabaco"]],
      ["floral", ["floral"]],
      ["otras", ["fresco"]],
    ]));
});

describe("tabla de familias", () => {
  test("once familias, claves únicas y ninguna nota en dos", () => {
    expect(FAMILIAS).toHaveLength(11);
    const claves = FAMILIAS.flatMap((f) => [f.clave, ...f.subfamilias.map((s) => s.clave)]);
    const notas = FAMILIAS.flatMap((f) => [...f.notas, ...f.subfamilias.flatMap((s) => s.notas)]);
    // «cuero» es familia y «cuero-y-piel» su subfamilia: nunca la misma clave
    expect(new Set(claves).size).toBe(claves.length);
    expect(new Set(notas).size).toBe(notas.length);
  });
  test("la migración 047 trae las mismas familias y las mismas notas", () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/20261224040000_047_familias_de_aroma.sql"), "utf8");
    for (const f of FAMILIAS) {
      expect(sql).toContain(`('${f.clave}', null, '${f.nombre}'`);
      for (const s of f.subfamilias) expect(sql).toContain(`('${s.clave}', '${f.clave}', '${s.nombre}'`);
    }
    const enSql = [...sql.matchAll(/\('nota', '([^']+)', '([^']+)'\)/g)].map((m) => [m[1], m[2]]).sort();
    const enCodigo = [...FAMILIA_DE_NOTA].map(([n, l]) => [n, l.subfamilia ?? l.familia]);
    enCodigo.push(["madera", "amaderado"], ["afrutado", "frutal"], ["oriental", "ambar"]);
    expect(enSql).toEqual(enCodigo.sort());
  });
  test("cada familia tiene sus fotos", () => {
    const codigo = readFileSync(join(__dirname, "../sitio/presentacion/aromas.ts"), "utf8");
    for (const f of FAMILIAS) {
      const fotos = codigo.match(new RegExp(`\\n  ${f.clave}: \\{.*fotos: \\[(.*)\\]`))?.[1]?.match(/[a-z]+(?:-[a-z]+)*-\d/g) ?? [];
      expect(fotos, f.clave).toHaveLength(3);
      for (const x of fotos) for (const v of ["", "-m"]) expect(existsSync(join(__dirname, `../publico/assets/img/ingredientes/${x}${v}.webp`)), x + v).toBe(true);
    }
  });
});

describe("filtros de aroma", () => {
  const vainilla = Array.from({ length: MINIMO_SUBFAMILIA }, () => p(["vainilla", "dulce", "ámbar"]));
  const rosa = p(["rosa", "frutal", "vainilla"]);
  const citrico = p(["cítrico", "acuático"]);
  const cafe = p(["café", "vainilla"]);
  const lista = [citrico, rosa, ...vainilla, cafe];
  const f = (x: Partial<Filtros>): Filtros => ({ ...SIN_FILTROS, ...x });
  const n = (x: Partial<Filtros>) => filtrar(lista, f(x)).length;

  test("cada conteo es lo que se obtiene al elegirlo", () => {
    for (const base of [{}, { sensacion: "dulce" }, { texto: "vainilla" }]) {
      const c = conteos(lista, f(base));
      for (const x of FAMILIAS) expect(c.aromas[x.clave]).toBe(n({ ...base, aromas: [x.clave] }));
      for (const s of SENSACIONES) expect(c.sensaciones[s.clave]).toBe(n({ ...base, sensacion: s.clave }));
      for (const x of FAMILIAS) {
        const o = opcionesDeFamilia(lista, f(base), x.clave);
        expect(o.n).toBe(n({ ...base, aromas: [x.clave] }));
        for (const s of o.subfamilias) expect(s.n).toBe(n({ ...base, aromas: [x.clave], subfamilia: s.clave }));
        for (const s of o.combinaciones) expect(s.n).toBe(n({ ...base, aromas: [x.clave], con: s.clave }));
      }
    }
  });
  test("una subfamilia con pocos perfumes no se ofrece", () =>
    expect(opcionesDeFamilia(lista, SIN_FILTROS, "gourmand").subfamilias.map((s) => s.clave)).toEqual(["vainilla"]));
  test("combinar exige las dos familias", () => expect(filtrar(lista, f({ aromas: ["floral"], con: "frutal" }))).toEqual([rosa]));
  test("primero los que tienen la familia como principal", () => {
    const orden = filtrar(lista, f({ aromas: ["gourmand"] }));
    expect(orden.at(-1)).toBe(rosa);
  });
  test("nadie sale dos veces aunque tenga varias familias", () => {
    const r = filtrar(lista, f({ aromas: ["floral", "frutal", "gourmand"] }));
    expect(new Set(r).size).toBe(r.length);
  });
  test("al cambiar de familia se quita lo que afinaba a la anterior", () => {
    const con = f({ aromas: ["gourmand"], subfamilia: "vainilla", con: "ambar" });
    expect(conFamilias(con, ["floral"])).toMatchObject({ aromas: ["floral"], subfamilia: null, con: null });
    expect(conFamilias(con, ["gourmand"])).toBe(con);
    const chips = filtrosActivos(con);
    expect(chips.map((x) => x.etiqueta)).toEqual(["Dulce", "Vainilla", "Con ámbar"]);
    expect(quitarFiltro(con, chips[0]!)).toEqual(SIN_FILTROS);
    expect(quitarFiltro(con, chips[1]!)).toMatchObject({ subfamilia: null, con: "ambar" });
  });

  test("los enlaces viejos abren las familias que corresponden", () => {
    expect(leerFiltros("?aroma=cuero").aromas).toEqual(["ambar", "cuero"]);
    expect(leerFiltros("?aroma=dulce,fresco").aromas).toEqual(["gourmand", "citrico", "acuatico"]);
    expect(leerFiltros("?aroma=constructor").aromas).toEqual([]);
    for (const claves of Object.values(AROMA_ANTERIOR)) for (const c of claves) expect(FAMILIAS.some((x) => x.clave === c)).toBe(true);
  });
  test("los enlaces nuevos van y vuelven; lo que no aplica se ignora", () => {
    const x = f({ aromas: ["cuero"], con: "ambar", sensacion: "seco" });
    expect(leerFiltros(escribirFiltros(x))).toEqual(x);
    expect(leerFiltros("?familia=floral&subfamilia=vainilla&con=floral&sensacion=x")).toEqual(f({ aromas: ["floral"] }));
    expect(leerFiltros("?con=floral&subfamilia=vainilla")).toEqual(SIN_FILTROS);
  });

  test("buscar «tabaco» no trae todo el cuero", () => {
    const cuero = p(["cuero", "ahumado"]);
    const tabaco = p(["tabaco", "miel"]);
    expect(filtrar([cuero, tabaco], f({ texto: "tabaco" }))).toEqual([tabaco]);
    expect(filtrar([p(["ámbar"])], f({ texto: "oriental" }))).toHaveLength(1);
  });
  test("el buscador ofrece familia, subfamilia y nota, con su conteo real", () => {
    const ideas = ideasDeAroma(lista, "vaini");
    expect(ideas.map((i) => [i.tipo, i.etiqueta])).toEqual([["subfamilia", "Vainilla"], ["nota", "Vainilla"]]);
    expect(ideas[1]!.detalle).toBe(`Nota · ${n({ texto: "vainilla" })} perfumes`);
    expect(ideasDeAroma(lista, "cafe").map((i) => i.etiqueta)).toEqual(["Café"]);
    expect(ideasDeAroma(lista, "x")).toEqual([]);
    expect(ideasDeAroma(lista, "tabaco")).toEqual([]);
  });
});

test("la fila de la base trae fuerza y correcciones, y una fila vieja sigue sirviendo", () => {
  const fila = { id: 1, marca: "M", nombre: "N", tipo: "EDP", genero: "dama", categoria: "arabes", imagen_url: null, presentaciones: [], notas: [{ nota: "rosa", familia: "Floral", fuerza: 1, aroma: "floral", subaroma: "rosa" }] };
  expect(aPerfume(fila)!.familiasManuales).toEqual([]);
  expect(clasificar(aPerfume(fila)!)).toMatchObject({ principal: "floral", subfamilias: ["rosa"], conOrden: true });
  expect(familiasDe(aPerfume({ ...fila, familias_manual: [{ clave: "cuero", papel: "principal" }, { clave: "x", papel: "raro" }] })!)).toEqual(["cuero"]);
});

describe("notas que se muestran en cada familia", () => {
  test("salen solo de perfumes reales de esa familia, las propias primero", () => {
    const lista = [p(["cuero", "tabaco"]), p(["cuero", "picante"]), p(["rosa", "floral"])];
    expect(notasDeFamilia(lista, "cuero")).toEqual(["cuero", "tabaco", "picante"]);
    expect(notasDeFamilia(lista, "acuatico")).toEqual([]);
  });
  test("no repite la foto de otra nota ni pasa del tope", () => {
    const lista = [p(["acuático", "marino", "salado", "ozónico", "cítrico", "aromático", "lavanda", "floral"])];
    const notas = notasDeFamilia(lista, "acuatico");
    expect(notas).toHaveLength(5);
    expect(notas).toContain("acuático");
    expect(notas).not.toContain("marino"); // comparte la foto del agua
  });
});
