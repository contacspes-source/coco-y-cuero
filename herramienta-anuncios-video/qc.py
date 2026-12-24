"""Control de calidad automático de un video ya producido.

    py qc.py "producciones/2026-12-24 batalla hawas"
    py qc.py "anuncios/2026-12 familia hawas"
    py qc.py --todos            # revisa todas las producciones y anuncios

Deja qc.json y qc.md en la carpeta. Si hay algún error CRÍTICO, el video queda "no aprobado" (estado.json)
y el programa termina con código 1, para que nadie lo publique por accidente.

Qué revisa (C = crítico, bloquea · A = aviso):
  Producto: foto del frasco grande y nítida (C si mide menos de 400 px, A si menos de 900), etiqueta y tapa completas (A si el
            quitado de fondo dejó huecos dentro del frasco), proporciones (siempre "contain": no se deforma).
  Imagen:   cuadros negros o en blanco (C), cuadros muy oscuros o muy claros (A), nitidez del video (A).
  Audio:    volumen integrado entre -16 y -12 LUFS (C fuera de -17..-11), pico real bajo -1 dBTP (C),
            voz presente si no es prueba (C).
  Sincronía: las palabras de los subtítulos caen dentro del video (C).
  Texto:    palabras prohibidas o promesas absolutas (C), ortografía de marcas y errores comunes (A),
            nombres demasiado largos para la pantalla (A), notas mencionadas que no están en las fichas (C).
  Duración: dentro del rango del formato (A si se pasa hasta 20 %, C si más).
  CTA:      el video termina con un cierre que invita a algo (C si no).
  Marca:    marca de agua COCO Y CUERO y cocoycuero.com en el cierre (A).
"""

import argparse
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
sys.path.insert(0, str(RAIZ))
from pipeline.estado import Estado  # noqa: E402

PRODUCTOS = RAIZ / "remotion" / "public"
DATOS = RAIZ / "datos" / "perfumes"

PROHIBIDAS = [
    (r"\ben existencia\b", "Todo es sobre pedido: no decir 'en existencia'."),
    (r"\bbaccarat\b", "Nada de Baccarat."),
    (r"\bgarantizad[oa]s?\b", "Promesa absoluta."),
    (r"\b100\s?%", "Promesa absoluta."),
    (r"\bel mejor (perfume )?del mundo\b", "Promesa exagerada."),
    (r"\bnunca falla\b", "Promesa absoluta."),
    (r"\b(dura|duración de) (todo el día|24 horas|\d+ horas)\b", "Duración prometida sin prueba."),
    (r"\$\s?\d", "No poner precios en el video."),
    (r"\bsolo hoy\b|\búltimas piezas\b", "Presión de venta."),
    (r"\boriginal(es)? 100\b|\bréplica\b|\bclon\b", "Afirmación de autenticidad o de copia."),
]
ORTOGRAFIA = {"perfum ": "perfume", "fragancía": "fragancia", "aroma ": None, "coco y cuero.com": "cocoycuero.com",
              "jean paul gautier": "Jean Paul Gaultier", "rasasy": "Rasasi", "armaff": "Armaf", "havas": "Hawas",
              "vainila": "vainilla", "bergamonta": "bergamota", "cardamono": "cardamomo", "ambar ": "ámbar "}
NOTAS_CONOCIDAS = {
    "limon", "mandarina", "naranja", "toronja", "bergamota", "frambuesa", "grosella", "rosa", "peonia", "jazmin",
    "violeta", "iris", "menta", "cardamomo", "nuez moscada", "pimienta", "cedro", "sandalo", "incienso", "almizcle",
    "labdano", "salvia", "coco", "tonka", "haba tonka", "ciruela", "pera", "pina", "anis", "abedul", "jengibre",
    "benjui", "higo", "vainilla", "canela", "manzana", "lavanda", "ambar", "cuero", "oud", "pachuli", "vetiver",
    "caramelo", "cafe", "cacao", "miel", "tabaco", "azafran", "lirio", "neroli", "geranio", "musgo", "pomelo",
    "pina", "durazno", "melon", "sandia", "grosella negra", "cereza", "regaliz", "praline", "chocolate",
}


def sin_acentos(t):
    return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")


def ffmpeg_texto(args):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.stderr


class Reporte:
    def __init__(self):
        self.items = []

    def add(self, nivel, area, texto):
        self.items.append({"nivel": nivel, "area": area, "texto": texto})

    def ok(self, area, texto):
        self.add("ok", area, texto)

    @property
    def criticos(self):
        return [i for i in self.items if i["nivel"] == "critico"]


def fotos_del_guion(guion):
    fotos = set()
    for t in guion.get("tomas", []):
        p = t.get("params", {})
        for k in ("foto",):
            if isinstance(p.get(k), str):
                fotos.add(p[k])
        for k in ("fotos", "dia", "noche"):
            for f in p.get(k) or []:
                if isinstance(f, str):
                    fotos.add(f)
    return sorted(fotos)


def revisar_fotos(guion, r):
    from PIL import Image, ImageFilter, ImageStat
    for f in fotos_del_guion(guion):
        ruta = PRODUCTOS / f
        if not ruta.exists():
            r.add("critico", "producto", f"No existe la foto {f}.")
            continue
        im = Image.open(ruta).convert("RGBA")
        lado = max(im.size)
        if lado < 400:
            r.add("critico", "producto", f"{ruta.name}: mide {im.size[0]}x{im.size[1]} px; en pantalla se estira más del doble y se ve borrosa.")
        elif lado < 900:
            r.add("aviso", "producto", f"{ruta.name}: mide {im.size[0]}x{im.size[1]} px; se ve aceptable, pero con una foto de 1500 px se vería nítida.")
        gris = im.convert("L")
        nitidez = ImageStat.Stat(gris.filter(ImageFilter.FIND_EDGES)).var[0]
        if nitidez < 60:
            r.add("aviso", "producto", f"{ruta.name}: poca nitidez (bordes {nitidez:.0f}). Mejor una foto más grande.")
        # Huecos: píxeles transparentes rodeados de frasco (el quitado de fondo se comió parte de la etiqueta/tapa)
        alfa = im.getchannel("A")
        caja = alfa.getbbox()
        if caja:
            recorte = alfa.crop(caja)
            relleno = recorte.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))
            hist_r, hist_a = relleno.point(lambda v: 255 if v > 128 else 0).histogram(), recorte.point(lambda v: 255 if v > 128 else 0).histogram()
            huecos = (hist_r[255] - hist_a[255]) / max(1, hist_r[255])
            if huecos > 0.04:
                r.add("aviso", "producto", f"{ruta.name}: {huecos:.0%} del frasco quedó transparente; revisa que la tapa y la etiqueta estén completas (prueba con un umbral más alto en preparar_foto.py).")
    r.ok("producto", f"{len(fotos_del_guion(guion))} fotos revisadas; se dibujan con proporción fija (sin deformar).")


def revisar_imagen(video, duracion, r):
    from PIL import Image, ImageFilter, ImageStat
    with tempfile.TemporaryDirectory() as tmp:
        n = 12
        ffmpeg_texto(["-v", "error", "-i", str(video), "-vf", f"fps={n}/{duracion:.2f},scale=360:-1", "-frames:v", str(n), f"{tmp}/c%02d.png"])
        cuadros = sorted(Path(tmp).glob("c*.png"))
        if not cuadros:
            r.add("critico", "imagen", "No se pudieron leer cuadros del video.")
            return
        nitideces = []
        for i, c in enumerate(cuadros):
            im = Image.open(c).convert("L")
            st = ImageStat.Stat(im)
            brillo, contraste = st.mean[0], st.stddev[0]
            seg = (i + 0.5) * duracion / len(cuadros)
            if contraste < 4:
                r.add("critico", "imagen", f"Cuadro casi plano (negro o en blanco) cerca de {seg:.1f} s.")
            elif brillo < 35:
                r.add("aviso", "imagen", f"Cuadro muy oscuro cerca de {seg:.1f} s (brillo {brillo:.0f}).")
            elif brillo > 245:
                r.add("aviso", "imagen", f"Cuadro muy claro cerca de {seg:.1f} s (brillo {brillo:.0f}).")
            nitideces.append(ImageStat.Stat(im.filter(ImageFilter.FIND_EDGES)).var[0])
        prom = sum(nitideces) / len(nitideces)
        (r.ok if prom >= 40 else lambda a, t: r.add("aviso", a, t))("imagen", f"Nitidez promedio del video: {prom:.0f}.")


def revisar_audio(video, prueba, r):
    salida = ffmpeg_texto(["-i", str(video), "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"])
    lufs = re.findall(r"I:\s+(-?[\d.]+) LUFS", salida)
    pico = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", salida)
    if not lufs:
        r.add("critico", "audio", "El video no tiene audio legible.")
        return
    i, p = float(lufs[-1]), float(pico[-1]) if pico else 0.0
    if not -17 <= i <= -11:
        r.add("critico", "audio", f"Volumen {i:.1f} LUFS (debe estar entre -16 y -12).")
    elif not -16 <= i <= -12:
        r.add("aviso", "audio", f"Volumen {i:.1f} LUFS, al borde del rango.")
    else:
        r.ok("audio", f"Volumen {i:.1f} LUFS.")
    if p > -1.0:
        r.add("critico", "audio", f"Pico real {p:.1f} dBTP: puede saturar en el celular (máximo -1).")
    else:
        r.ok("audio", f"Pico real {p:.1f} dBTP.")
    if prueba:
        r.add("aviso", "audio", "Versión de PRUEBA: no lleva voz. No se publica.")


def revisar_voz_presente(carpeta, stem, prueba, r):
    wav = carpeta / f"voz_{stem}.wav"
    if prueba or not wav.exists():
        return
    media = re.findall(r"mean_volume:\s+(-?[\d.]+) dB", ffmpeg_texto(["-i", str(wav), "-af", "volumedetect", "-f", "null", "-"]))
    if media and float(media[-1]) < -45:
        r.add("critico", "audio", f"La voz está en silencio ({media[-1]} dB). ¿Faltó la clave de ElevenLabs?")
    elif media:
        r.ok("audio", f"Voz presente ({media[-1]} dB de promedio).")


def revisar_sincronia(props, r):
    dur = props["duracion"]
    fuera = [p for p in props.get("palabras", []) if p[2] > dur + 0.05]
    if fuera:
        r.add("critico", "sincronía", f"{len(fuera)} palabras de subtítulos quedan después del final del video.")
    for a, b in zip(props["tomas"], props["tomas"][1:]):
        if abs(a["inicio"] + a["duracion"] - b["inicio"]) > 0.05:
            r.add("critico", "sincronía", f"Hueco o encimado entre tomas en {b['inicio']:.1f} s.")
            break
    else:
        r.ok("sincronía", f"{len(props.get('palabras', []))} palabras y {len(props['tomas'])} tomas alineadas.")


def notas_permitidas(guion):
    permitidas = set()
    fotos = {Path(f).stem for f in fotos_del_guion(guion)}
    for t in guion.get("tomas", []):
        p = t.get("params", {})
        for n in (p.get("nombres_notas") or []) + (p.get("notas") or []):
            permitidas.add(sin_acentos(n))
    for ficha in DATOS.glob("*.json"):
        d = json.loads(ficha.read_text(encoding="utf-8"))
        if d.get("foto") in fotos:
            permitidas |= {sin_acentos(n) for n in (d.get("nombres_notas") or []) + (d.get("notas") or []) + (d.get("notas_completas") or [])}
            permitidas |= {sin_acentos(a["nota"]) for a in d.get("acordes_catalogo") or []}
    return permitidas


def revisar_texto(guion, r):
    textos = [(t.get("id"), t.get("voz") or "") for t in guion.get("tomas", [])]
    for t in guion.get("tomas", []):
        for k in ("texto", "detalle", "titulo", "nombre"):
            v = t.get("params", {}).get(k)
            if isinstance(v, str):
                textos.append((t.get("id"), v))
    todo = " ".join(x for _, x in textos)
    for patron, motivo in PROHIBIDAS:
        for tid, x in textos:
            if re.search(patron, x, re.I):
                r.add("critico", "texto", f"Toma {tid}: \"{x[:60]}\" → {motivo}")
    bajo = sin_acentos(todo) + " "
    for mal, bien in ORTOGRAFIA.items():
        if bien and mal in bajo:
            r.add("aviso", "ortografía", f"Dice \"{mal.strip()}\"; debería ser \"{bien.strip()}\".")
    for t in guion.get("tomas", []):
        nombre = t.get("params", {}).get("nombre")
        if isinstance(nombre, str) and len(nombre) > 24 and t.get("escena") not in ("cierre",):
            r.add("aviso", "texto", f"Toma {t.get('id')}: el nombre \"{nombre}\" es largo; revisa que no se corte.")
    permitidas = notas_permitidas(guion)
    voz = sin_acentos(" ".join(t.get("voz") or "" for t in guion.get("tomas", [])))
    citadas = {n for n in NOTAS_CONOCIDAS if re.search(rf"\b{n}\b", voz)}
    sin_fuente = sorted(n for n in citadas if n not in permitidas and not any(n in p or p in n for p in permitidas))
    if sin_fuente:
        r.add("critico", "información olfativa", f"La voz menciona notas que no están en ninguna ficha: {', '.join(sin_fuente)}.")
    else:
        r.ok("información olfativa", f"Notas mencionadas con respaldo en las fichas: {', '.join(sorted(citadas)) or 'ninguna'}.")


def revisar_duracion(duracion, ficha, r):
    rango = (ficha or {}).get("duracion_objetivo")
    if not rango:
        r.ok("duración", f"{duracion:.1f} s (sin rango de formato; anuncio de familia).")
        return
    lo, hi = rango
    if lo <= duracion <= hi:
        r.ok("duración", f"{duracion:.1f} s, dentro de {lo}-{hi} s.")
    elif lo * 0.8 <= duracion <= hi * 1.2:
        r.add("aviso", "duración", f"{duracion:.1f} s; el formato pide {lo}-{hi} s.")
    else:
        r.add("critico", "duración", f"{duracion:.1f} s; el formato pide {lo}-{hi} s.")


def revisar_cta_marca(guion, r):
    tomas = guion.get("tomas", [])
    ultima = tomas[-1] if tomas else {}
    p = ultima.get("params", {})
    if ultima.get("escena") != "cierre":
        r.add("critico", "CTA", "El video no termina con el cuadro de cierre.")
    elif not (p.get("contacto") or ultima.get("voz") or p.get("detalle")):
        r.add("critico", "CTA", "El cierre no invita a nada (sin voz, sin texto y sin enlace).")
    else:
        r.ok("CTA", f"Cierre: \"{ultima.get('voz') or p.get('detalle') or p.get('accion')}\" · {p.get('contacto', '')}")
    if guion.get("marca") != "COCO Y CUERO":
        r.add("aviso", "marca", "Falta la marca de agua COCO Y CUERO.")
    if "cocoycuero.com" not in json.dumps(p):
        r.add("aviso", "marca", "El cierre no muestra cocoycuero.com.")


def revisar(carpeta, stem="anuncio"):
    carpeta = Path(carpeta)
    guion = json.loads((carpeta / f"{stem}.json").read_text(encoding="utf-8"))
    video = carpeta / f"{stem}.mp4"
    props_ruta = carpeta / f"_trabajo_{stem}" / "props.json"
    ficha = json.loads((carpeta / "ficha.json").read_text(encoding="utf-8")) if (carpeta / "ficha.json").exists() else None
    est = Estado(carpeta)
    r = Reporte()
    if not video.exists() or not props_ruta.exists():
        r.add("critico", "video", "Todavía no hay video producido.")
    else:
        props = json.loads(props_ruta.read_text(encoding="utf-8"))
        duracion = props["duracion"]
        revisar_imagen(video, duracion, r)
        revisar_audio(video, False, r)
        revisar_sincronia(props, r)
        revisar_duracion(duracion, ficha, r)
    revisar_fotos(guion, r)
    revisar_texto(guion, r)
    revisar_cta_marca(guion, r)
    voz_silenciosa = (carpeta / f"voz_{stem}.wav").exists() and re.findall(
        r"mean_volume:\s+(-?[\d.]+)", ffmpeg_texto(["-i", str(carpeta / f"voz_{stem}.wav"), "-af", "volumedetect", "-f", "null", "-"]))
    es_prueba = bool(voz_silenciosa) and float(voz_silenciosa[-1]) < -60
    if es_prueba:
        r.add("aviso", "audio", "Versión de PRUEBA (voz en silencio): sirve para revisar, no para publicar.")
    else:
        revisar_voz_presente(carpeta, stem, False, r)

    aprobado = not r.criticos and not es_prueba
    res = {"carpeta": str(carpeta.relative_to(RAIZ)), "aprobado_qc": aprobado, "prueba": es_prueba,
           "criticos": len(r.criticos), "avisos": sum(i["nivel"] == "aviso" for i in r.items), "items": r.items}
    (carpeta / "qc.json").write_text(json.dumps(res, indent=2, ensure_ascii=False), encoding="utf-8")
    icono = {"critico": "⛔", "aviso": "⚠️", "ok": "✅"}
    md = [f"# Control de calidad: {carpeta.name}", "",
          f"**Resultado: {'APROBADO por QC (falta tu visto bueno)' if aprobado else ('PRUEBA, no publicable' if es_prueba and not r.criticos else 'NO APROBADO')}** · "
          f"{res['criticos']} críticos · {res['avisos']} avisos", ""]
    for nivel in ("critico", "aviso", "ok"):
        for i in r.items:
            if i["nivel"] == nivel:
                md.append(f"- {icono[nivel]} **{i['area']}**: {i['texto']}")
    (carpeta / "qc.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    est.datos["qc"] = {"aprobado": aprobado, "criticos": res["criticos"], "avisos": res["avisos"]}
    est.mover("revision")
    est.anotar(f"QC: {'aprobado' if aprobado else 'no aprobado'} ({res['criticos']} críticos, {res['avisos']} avisos)")
    return res


def main():
    ap = argparse.ArgumentParser(description="Control de calidad de un video producido")
    ap.add_argument("carpeta", nargs="?")
    ap.add_argument("--todos", action="store_true")
    a = ap.parse_args()
    carpetas = ([c for base in ("anuncios", "producciones") for c in sorted((RAIZ / base).glob("*")) if (c / "anuncio.json").exists()]
                if a.todos else [Path(a.carpeta) if Path(a.carpeta).is_absolute() else RAIZ / a.carpeta])
    fallo = False
    for c in carpetas:
        res = revisar(c)
        fallo |= not res["aprobado_qc"]
        estado = "APROBADO" if res["aprobado_qc"] else ("PRUEBA" if res["prueba"] and not res["criticos"] else "NO APROBADO")
        print(f"{estado:12} {res['criticos']} críticos, {res['avisos']} avisos · {res['carpeta']}")
        for i in res["items"]:
            if i["nivel"] == "critico":
                print(f"   ⛔ {i['area']}: {i['texto']}")
    sys.exit(1 if fallo else 0)


if __name__ == "__main__":
    main()
