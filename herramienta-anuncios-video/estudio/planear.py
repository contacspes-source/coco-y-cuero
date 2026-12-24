"""Departamento creativo: planea una producción ANTES de gastar voz o render.

    py estudio/planear.py --perfume 9 --objetivo A
    py estudio/planear.py --perfume 9 72 --formato batalla --guionista comparativo
    py estudio/planear.py --perfume 9 --objetivo B --producir --prueba

Qué hace:
  1. Lee la ficha de cada perfume (datos/perfumes/<id>.json). Solo usa esos datos: no inventa notas.
  2. Escoge formato y guionista según el objetivo (A descubrimiento … F fidelización), sin repetir lo último
     usado y, cuando haya resultados (estudio/aprendizaje.json), prefiriendo lo que mejor ha funcionado.
  3. Propone 3 ganchos distintos y escoge uno que no se haya usado en 30 días.
  4. Escribe producciones/<fecha> <formato> <perfume>/ficha.json (dirección creativa) y anuncio.json (guion).
  5. Con --producir, lo manda a producción (voz, música, render, copias) igual que producir.py.
"""

import argparse
import datetime
import json
import random
import re
import string
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
from pipeline.estado import Estado  # noqa: E402

ESTUDIO = RAIZ / "estudio"
DATOS = RAIZ / "datos" / "perfumes"
PRODUCCIONES = RAIZ / "producciones"
USADOS = ESTUDIO / "usados.json"
APRENDIZAJE = ESTUDIO / "aprendizaje.json"

OBJETIVOS = {"descubrimiento": "A", "entretenimiento": "B", "educacion": "C", "educación": "C",
             "consideracion": "D", "consideración": "D", "conversion": "E", "conversión": "E", "fidelizacion": "F", "fidelización": "F"}
MUNDO_POR_FAMILIA = {"Fresco y cítrico": "playa", "Amaderado": "estudio", "Ámbar y cuero": "dorado",
                     "Dulce y gourmand": "cita", "Floral": "jardin", "Acuático": "hielo", "Oriental": "fuego"}
MUSICA_POR_EMOCION = {"risa": "alegre", "juego": "alegre", "simpatía": "alegre", "competencia": "energia",
                      "complicidad": "elegante", "admiración": "elegante", "asombro": "elegante"}
OPUESTO = {"ola": "una noche de frío", "sol": "una noche de frío", "luna": "pleno sol de mediodía", "copa": "pleno sol de mediodía"}


def leer(nombre):
    return json.loads((ESTUDIO / nombre).read_text(encoding="utf-8"))


def perfume(pid):
    ruta = DATOS / f"{pid}.json"
    if not ruta.exists():
        raise SystemExit(f"No hay ficha del perfume {pid}. Créala con:  py datos/actualizar_perfumes.py {pid}")
    return json.loads(ruta.read_text(encoding="utf-8"))


def asegurar_foto(p):
    """La foto real del frasco, sin fondo blanco (la prepara la primera vez)."""
    if not p.get("foto"):
        p["foto"] = re.sub(r"[^a-z0-9]+", "-", f"{p.get('marca', '')} {p.get('nombre_catalogo', '')}".lower()).strip("-")
    if not (RAIZ / "remotion" / "public" / "productos" / f"{p['foto']}.png").exists():
        from producir import leer_catalogo, preparar_foto
        cat = leer_catalogo()
        if p["id"] not in cat:
            raise SystemExit(f"El perfume {p['id']} ya no está en el catálogo.")
        preparar_foto(cat[p["id"]], p["foto"])


def momento_corto(p):
    texto = (p.get("momento") or {}).get("texto", "")
    texto = re.sub(r"^(para|ideal para)\s+", "", texto.strip(), flags=re.I)
    return texto[:1].lower() + texto[1:] if texto else ""


def contexto(ps):
    """Llaves que pueden usar las frases. Solo datos de las fichas; si un dato falta, la llave no existe."""
    ctx = {}
    for i, p in enumerate(ps):
        suf = "" if i == 0 else f"_{i + 1}"
        notas = [n.lower() for n in (p.get("nombres_notas") or [])]
        acordes = [a["nota"] for a in (p.get("acordes_catalogo") or [])]
        valores = {
            "nombre": p.get("nombre") or p.get("nombre_catalogo"), "marca": p.get("marca"),
            "concentracion": p.get("concentracion"), "momento": momento_corto(p),
            "nota1": notas[0] if notas else None, "nota2": notas[1] if len(notas) > 1 else None,
            "nota3": notas[2] if len(notas) > 2 else None,
            "acorde1": acordes[0] if acordes else None, "acorde2": acordes[1] if len(acordes) > 1 else None,
            "historia": p.get("historia"),
            "momento_opuesto": OPUESTO.get((p.get("momento") or {}).get("icono", "")),
        }
        for k, v in valores.items():
            if v:
                ctx[k + suf] = v
        if i == 1 and valores["nombre"]:
            ctx["nombre2"], ctx["momento2"] = valores["nombre"], valores["momento"]
        if i == 2 and valores["nombre"]:
            ctx["nombre3"] = valores["nombre"]
    return ctx


def llenar(plantilla, ctx):
    llaves = [c for _, c, _, _ in string.Formatter().parse(plantilla) if c]
    if any(k not in ctx for k in llaves):
        return None
    texto = plantilla.format(**ctx)
    # Mayúscula al inicio de cada oración ("Hawas. manzana, ..." -> "Hawas. Manzana, ...")
    return re.sub(r"(^|[.!?…]\s+|^¿|^¡)([a-záéíóúñ])", lambda m: m.group(1) + m.group(2).upper(), texto)


def opciones(plantillas, ctx):
    return [t for t in (llenar(p, ctx) for p in plantillas) if t]


def cargar_usados():
    return json.loads(USADOS.read_text(encoding="utf-8")) if USADOS.exists() else {"ganchos": {}, "formatos": {}}


def recientes(usados, tipo, dias):
    limite = (datetime.date.today() - datetime.timedelta(days=dias)).isoformat()
    return {k for k, fecha in usados.get(tipo, {}).items() if fecha >= limite}


FUNCION_ACTUAL = {"f": "A"}


def puntaje(tipo, clave):
    """Lo aprendido de publicaciones pasadas (resultados/analitica.py aprender). Sin datos, todos valen igual.
    Para A, B, C y F importa la AUDIENCIA; para D y E importan los CLIENTES."""
    if not APRENDIZAJE.exists():
        return 0.0
    datos = json.loads(APRENDIZAJE.read_text(encoding="utf-8"))
    eje = "clientes" if FUNCION_ACTUAL["f"] in "DE" else "audiencia"
    return datos.get(eje, {}).get(tipo, {}).get(clave, 0.0)


def elegir_formato(formatos, funcion, n_perfumes, ps, usados, forzado):
    if forzado:
        if forzado not in formatos:
            raise SystemExit(f"Formato desconocido. Usa uno de: {', '.join(k for k in formatos if not k.startswith('_'))}")
        return forzado
    candidatos = []
    for clave, f in formatos.items():
        if clave.startswith("_") or f.get("usa_producir") or funcion not in f["funciones"]:
            continue
        if f["perfumes"] > n_perfumes or any(not all(p.get(r) for p in ps[:1]) for r in f.get("requiere", [])):
            continue
        candidatos.append(clave)
    if not candidatos:
        raise SystemExit(f"Ningún formato sirve para el objetivo {funcion} con {n_perfumes} perfume(s). Agrega perfumes o cambia el objetivo.")
    ultimos = recientes(usados, "formatos", 7)
    candidatos.sort(key=lambda c: (c in ultimos, -puntaje("formatos", c), formatos[c]["funciones"].index(funcion)))
    return candidatos[0]


def elegir_gancho(formato, guionista_frases, ctx, usados, rng):
    banco = leer("ganchos.json")
    alternativas = []
    for tipo in formato["ganchos"]:
        for t in opciones(banco.get(tipo, []), ctx):
            alternativas.append({"tipo": tipo, "texto": t})
    rng.shuffle(alternativas)
    ya = recientes(usados, "ganchos", 30)
    alternativas.sort(key=lambda g: (g["texto"] in ya, -puntaje("ganchos", g["tipo"])))
    if not alternativas:
        raise SystemExit("No se pudo armar ningún gancho con los datos de este perfume (faltan notas o nombre).")
    return alternativas[0], alternativas[:3]


def texto_de_rol(rol, formato, guionista, ctx, rng):
    fuente = formato.get("lineas", {}).get(rol) or guionista["frases"].get(rol) or []
    textos = opciones(fuente, ctx)
    return rng.choice(textos) if textos else None


def params_escena(escena, ps, i, lado, ficha, cta):
    p = ps[min(i, len(ps) - 1)]
    foto = f"productos/{p['foto']}.png"
    mundo = p.get("mundo") or MUNDO_POR_FAMILIA.get(p.get("familia_olfativa"), "estudio")
    base = {"foto": foto, "nombre": p.get("nombre") or p.get("nombre_catalogo"), "etiqueta": p.get("etiqueta", ""),
            "color": p.get("color", "#C9A227"), "notas": p.get("notas", []), "nombres_notas": p.get("nombres_notas", []),
            "momento": p.get("momento"), "mundo": mundo}
    if escena == "heroe":
        return {**base, "lado": lado or p.get("lado") or "centro"}
    if escena == "ficha":
        return {**base, "desde": lado or "derecha"}
    if escena in ("rocio", "miradas", "camion"):
        return {"mundo": mundo, "color": base["color"]}
    if escena == "mensaje":
        return {"foto": foto, "mundo": "cita" if mundo not in ("cita", "ciudad") else mundo, "color": base["color"]}
    if escena == "dianoche":
        q = ps[1] if len(ps) > 1 else p
        m2 = q.get("mundo") or MUNDO_POR_FAMILIA.get(q.get("familia_olfativa"), "ciudad")
        return {"vs": True, "dia": [foto], "noche": [f"productos/{q['foto']}.png"], "mundos": [mundo, m2],
                "textos": [base["nombre"].upper(), (q.get("nombre") or q.get("nombre_catalogo")).upper()],
                "colores": [base["color"], q.get("color", "#4A3A8A")]}
    if escena == "vitrina":
        return {"fotos": [f"productos/{x['foto']}.png" for x in ps], "mundo": "estudio"}
    if escena == "cierre":
        return {"tema": "claro", "fotos": [f"productos/{x['foto']}.png" for x in ps],
                "nombre": " · ".join((x.get("nombre") or x.get("nombre_catalogo")) for x in ps),
                "detalle": cta["pantalla"], "accion": "Encuéntralo en", "contacto": "cocoycuero.com"}
    raise SystemExit(f"Escena sin preparar en planear.py: {escena}")


def planear(ids, funcion, formato_clave=None, guionista_clave=None, plataforma="instagram_reels", semilla=None):
    rng = random.Random(semilla if semilla is not None else datetime.datetime.now().timestamp())
    FUNCION_ACTUAL["f"] = funcion
    ps = [perfume(i) for i in ids]
    for p in ps:
        asegurar_foto(p)
    formatos, guionistas, ctas = leer("formatos.json"), leer("guionistas.json"), leer("ctas.json")
    usados = cargar_usados()
    fclave = elegir_formato(formatos, funcion, len(ps), ps, usados, formato_clave)
    formato = formatos[fclave]
    if len(ps) < formato["perfumes"]:
        raise SystemExit(f"El formato {fclave} necesita {formato['perfumes']} perfumes.")
    gclave = guionista_clave or sorted(formato["guionistas"], key=lambda g: -puntaje("guionistas", g))[0]
    guionista = guionistas[gclave]
    ctx = contexto(ps)
    gancho, alternativas = elegir_gancho(formato, guionista, ctx, usados, rng)

    tomas, voces_usadas = [], []
    for t in formato["tomas"]:
        rol, escena = t["rol"], t["escena"]
        if rol == "cta":
            fun = t.get("funcion", funcion)
            cta = rng.choice(ctas["ctas"][fun])
            texto = cta["voz"]
        elif rol == "gancho":
            texto = gancho["texto"]
        else:
            texto = texto_de_rol(rol, formato, guionista, ctx, rng)
        if not texto:
            continue
        voces_usadas.append({"rol": rol, "texto": texto})
        toma = {"voz": texto, "escena": escena, "_rol": rol,
                "params": params_escena(escena, ps, t.get("perfume", 0), t.get("lado"), None,
                                        cta if rol == "cta" else {"pantalla": ""})}
        if escena in ("rocio",) and rol != "gancho":
            toma["params"]["texto"] = ""
        toma["efectos"] = [{"sonido": "campana" if rol == "cta" else "toque", "momento": 0.15}] if tomas else []
        tomas.append(toma)
    for n, t in enumerate(tomas, 1):
        t["id"] = n

    p0 = ps[0]
    nombre = p0.get("nombre") or p0.get("nombre_catalogo")
    fun_info = ctas["funciones"][funcion]
    ficha = {
        "objetivo": f"{funcion} · {fun_info['nombre']} ({fun_info['meta']})",
        "funcion": funcion,
        "publico": f"{p0.get('genero', 'adultos')}, 20 a 40 años, interesados en perfumería {p0.get('categoria', '')}".strip(),
        "perfil_espectador": "Ve Reels por entretenimiento; se detiene si se reconoce en la situación en los primeros 2 s.",
        "perfume": [{"id": x["id"], "nombre": x.get("nombre") or x.get("nombre_catalogo"), "marca": x.get("marca")} for x in ps],
        "familia_olfativa": p0.get("familia_olfativa"),
        "formato": fclave, "concepto": formato["concepto"], "emocion": formato["emocion"],
        "gancho": gancho, "ganchos_alternativos": alternativas,
        "narrativa": " → ".join(v["rol"] for v in voces_usadas),
        "estilo_visual": formato["estilo_visual"],
        "direccion_fotografica": "Foto real del frasco sin fondo, sin alterar etiqueta ni tapa; luz de borde según el mundo; sombra de contacto y reflejo.",
        "musica": MUSICA_POR_EMOCION.get(formato["emocion"], "alegre"),
        "voz": {"guionista": gclave, "perfil": guionista["nombre"], "tono": guionista["tono"], "ajustes": guionista["voz_ajustes"]},
        "duracion_objetivo": formato["duracion"],
        "cta": next((v["texto"] for v in voces_usadas if v["rol"] == "cta"), None),
        "plataforma": plataforma,
        "datos_usados": {k: v for k, v in ctx.items()},
        "fuentes": sorted({f for x in ps for f in x.get("fuentes", [])}),
        "verificado": all(x.get("verificado") for x in ps),
    }
    guion = {
        "titulo": f"Coco y Cuero - {formato['nombre']} - {nombre}",
        "formato": "vertical", "motor": "codigo", "tono": ficha["musica"], "tema": "claro",
        "volumen_musica": 0.16, "marca": "COCO Y CUERO", "color_titulo": "#8A5A1A",
        "voz_ajustes": guionista["voz_ajustes"],
        "miniatura": {"pregunta": gancho["texto"][:60], "nombre": nombre, "foto": f"productos/{p0['foto']}.png"},
        "tomas": tomas,
    }
    return ficha, guion


def registrar_uso(ficha):
    usados = cargar_usados()
    hoy = datetime.date.today().isoformat()
    usados.setdefault("ganchos", {})[ficha["gancho"]["texto"]] = hoy
    usados.setdefault("formatos", {})[ficha["formato"]] = hoy
    USADOS.write_text(json.dumps(usados, indent=2, ensure_ascii=False), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="Planea (y opcionalmente produce) un video")
    ap.add_argument("--perfume", nargs="+", type=int, required=True, help="id(s) del catálogo")
    ap.add_argument("--objetivo", default="A", help="A-F o descubrimiento, entretenimiento, educacion, consideracion, conversion, fidelizacion")
    ap.add_argument("--formato")
    ap.add_argument("--guionista")
    ap.add_argument("--plataforma", default="instagram_reels")
    ap.add_argument("--semilla", type=int, help="para repetir exactamente el mismo plan")
    ap.add_argument("--producir", action="store_true", help="después de planear, produce el video")
    ap.add_argument("--prueba", action="store_true", help="al producir: sin voz real (gratis)")
    a = ap.parse_args()
    funcion = OBJETIVOS.get(a.objetivo.lower(), a.objetivo.upper())
    if funcion not in "ABCDEF" or len(funcion) != 1:
        raise SystemExit("--objetivo debe ser A, B, C, D, E o F (o su nombre).")

    ficha, guion = planear(a.perfume, funcion, a.formato, a.guionista, a.plataforma, a.semilla)
    nombre = re.sub(r"[^\w\- ]", "", ficha["perfume"][0]["nombre"]).strip().lower()
    carpeta = PRODUCCIONES / f"{datetime.date.today():%Y-%m-%d} {ficha['formato']} {nombre}"
    est = Estado(carpeta)
    (carpeta / "ficha.json").write_text(json.dumps(ficha, indent=2, ensure_ascii=False), encoding="utf-8")
    (carpeta / "anuncio.json").write_text(json.dumps(guion, indent=2, ensure_ascii=False), encoding="utf-8")
    est.mover("direccion")
    registrar_uso(ficha)

    print(f"Plan listo: {carpeta.relative_to(RAIZ)}")
    print(f"  Formato: {ficha['formato']} · Guionista: {ficha['voz']['perfil']} · Objetivo: {ficha['objetivo']}")
    print(f"  Gancho ({ficha['gancho']['tipo']}): {ficha['gancho']['texto']}")
    for t in guion["tomas"]:
        print(f"   {t['id']}. [{t['escena']}] {t['voz']}")
    if not ficha["verificado"]:
        print("  Aviso: las notas vienen del catálogo y de las familias, sin verificación externa (ver datos/perfumes).")
    if a.producir:
        from producir import render_y_copias
        render_y_copias(carpeta / "anuncio.json", carpeta, est, a.prueba, False)
        print(f"Video listo en {carpeta.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
