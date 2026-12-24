"""Versiones por plataforma de un video ya producido (y aprobado o no por QC).

    py versiones.py "producciones/2026-12-24 batalla hawas"
    py versiones.py "anuncios/2026-12 familia hawas"

Deja en <carpeta>/versiones/:
  instagram_reels/  facebook_reels/  tiktok/   -> video.mp4, portada.png, texto.txt
  instagram_stories/                           -> historia_01.mp4, historia_02.mp4… (cortes de 15 s o menos,
                                                  siempre en un cambio de toma) y texto.txt con qué sticker poner
  zonas_seguras.md                             -> qué elementos quedan debajo de los botones de cada app
  versiones.json                               -> todo lo anterior, para publicar_meta.py y el tablero
Un solo render sirve para todo: aquí solo se recorta, se codifica y se adaptan textos (sin gastar voz).
"""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
sys.path.insert(0, str(RAIZ))
from pipeline.estado import Estado, huella  # noqa: E402

PLATAFORMAS = json.loads((RAIZ / "estudio" / "plataformas.json").read_text(encoding="utf-8"))
SITIO, SITIO_CORTO = "https://www.cocoycuero.com", "cocoycuero.com"

# Dónde dibuja Remotion cada elemento (alto en px sobre 1920). Sale de leer escenas/*.tsx y Subtitulos.tsx.
ELEMENTOS = [
    ("subtítulos (tema claro)", None, 250, 420),
    ("pastilla de 'momento' (escena heroe)", "heroe", 1350, 1435),
    ("marca de agua COCO Y CUERO", None, 1770, 1810),
    ("enlace cocoycuero.com (cierre)", "cierre", 1350, 1430),
]


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def codificar(origen, destino, inicio=None, duracion=None, kbps=3500):
    corte = (["-ss", f"{inicio:.3f}"] if inicio is not None else []) + (["-t", f"{duracion:.3f}"] if duracion else [])
    ffmpeg(*corte, "-i", str(origen), "-c:v", "libx264", "-preset", "slow", "-b:v", f"{kbps}k", "-maxrate", f"{int(kbps * 1.6)}k",
           "-bufsize", f"{kbps * 2}k", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k",
           "-movflags", "+faststart", str(destino))


def cortes_historias(tomas, total, maximo=15.0):
    """Partes de <= 15 s que siempre empiezan en un cambio de toma."""
    limites = [t["inicio"] for t in tomas] + [total]
    partes, ini = [], 0.0
    for a, b in zip(limites, limites[1:]):
        if b - ini > maximo and a > ini:
            partes.append((ini, a))
            ini = a
        while b - ini > maximo:  # una sola toma de más de 15 s: se corta a la fuerza
            partes.append((ini, ini + maximo))
            ini += maximo
    partes.append((ini, total))
    return [(a, b) for a, b in partes if b - a > 0.5]


def hashtags(carpeta, ficha, n):
    tags = []
    pub = carpeta / "publicar.json"
    if ficha:
        for p in ficha["perfume"]:
            tags += ["#" + re.sub(r"\W", "", (p.get("marca") or "")), "#" + re.sub(r"\W", "", p["nombre"])]
    elif pub.exists():
        tags += re.findall(r"#\w+", json.loads(pub.read_text(encoding="utf-8"))["textos"].get("instagram", ""))
    tags += ["#perfumes", "#cocoycuero", "#perfumeshombre"]
    vistos, limpio = set(), []
    for t in tags:
        if len(t) > 1 and t.lower() not in vistos:
            vistos.add(t.lower())
            limpio.append(t)
    return limpio[:n]


def textos(carpeta, ficha, guion):
    """Texto base: de la ficha creativa (planes nuevos) o de publicar.json (familias)."""
    pub = carpeta / "publicar.json"
    if ficha:
        gancho = ficha["gancho"]["texto"]
        cta = ficha.get("cta") or ""
        nombres = " · ".join(p["nombre"] for p in ficha["perfume"])
        q = re.sub(r"\s+", "+", ficha["perfume"][0]["nombre"].lower())
        return gancho, f"{gancho}\n\n✨ {nombres}\n\n💬 {cta}", f"{SITIO}/?q={q}"
    if pub.exists():
        d = json.loads(pub.read_text(encoding="utf-8"))
        base = d["textos"]["instagram"].split("\n\n🔗")[0]
        return base.split("\n")[0], base, d.get("enlace", SITIO)
    return guion["titulo"], guion["titulo"], SITIO


def zonas(guion, r):
    escenas = {t.get("escena") for t in guion["tomas"]}
    lineas = ["# Zonas seguras", "", "Elementos que quedan donde la app pone botones, nombre de cuenta o descripción.", ""]
    hallazgos = {}
    for clave, cfg in PLATAFORMAS.items():
        if clave.startswith("_"):
            continue
        s = cfg["segura"]
        malos = []
        for nombre, escena, y0, y1 in ELEMENTOS:
            if escena and escena not in escenas:
                continue
            if y1 > 1920 - s["abajo"] or y0 < s["arriba"]:
                malos.append(f"{nombre} (y {y0}-{y1})")
        hallazgos[clave] = malos
        lineas.append(f"- **{clave}** (libre: de {s['arriba']} a {1920 - s['abajo']} px): " + ("; ".join(malos) if malos else "todo en zona segura ✅"))
    lineas += ["", "Lo que tapa la app sigue viéndose al pausar; la marca de agua abajo es intencional (pequeña y no crítica)."]
    return hallazgos, "\n".join(lineas) + "\n"


def generar(carpeta, forzar=False):
    carpeta = Path(carpeta)
    guion = json.loads((carpeta / "anuncio.json").read_text(encoding="utf-8"))
    props = json.loads((carpeta / "_trabajo_anuncio" / "props.json").read_text(encoding="utf-8"))
    ficha = json.loads((carpeta / "ficha.json").read_text(encoding="utf-8")) if (carpeta / "ficha.json").exists() else None
    master = carpeta / "anuncio.mp4"
    total = props["duracion"]
    salida = carpeta / "versiones"
    salida.mkdir(exist_ok=True)
    est = Estado(carpeta)
    h = huella(master, guion)
    gancho, base, enlace = textos(carpeta, ficha, guion)
    portada = carpeta / "portada_clara.png"
    if not portada.exists():
        ffmpeg("-ss", f"{max(0, total - 1.2):.2f}", "-i", str(master), "-frames:v", "1", str(portada))

    resumen = {"duracion": round(total, 1), "plataformas": {}}
    with est.etapa("versiones", h):
        for clave in ("instagram_reels", "facebook_reels", "tiktok"):
            cfg = PLATAFORMAS[clave]
            d = salida / clave
            d.mkdir(exist_ok=True)
            avisos = []
            if total > cfg["duracion_max"]:
                avisos.append(f"Dura {total:.0f} s y {clave} acepta hasta {cfg['duracion_max']} s: no se puede subir así.")
            lo, hi = cfg["duracion_ideal"]
            if total > hi:
                avisos.append(f"Para alcance conviene {lo}-{hi} s; éste dura {total:.0f} s.")
            video = d / "video.mp4"
            if forzar or not est.hecha(f"version_{clave}", h, [video]):
                codificar(master, video)
                est.datos["pasos"][f"version_{clave}"] = {"ok": True, "huella": h}
            ffmpeg("-i", str(portada), str(d / "portada.png"))
            tags = " ".join(hashtags(carpeta, ficha, cfg["hashtags_max"]))
            if clave == "instagram_reels":
                texto = f"{base}\n\n🔗 Link en el perfil ({SITIO_CORTO})\n\n{tags}"
            elif clave == "facebook_reels":
                texto = f"{base}\n\n🔗 {enlace}\n\n{tags}"
            else:
                texto = f"{gancho} 💬 {tags}"
            (d / "texto.txt").write_text(texto[: cfg["texto_max"]], encoding="utf-8")
            resumen["plataformas"][clave] = {"video": str(video.relative_to(RAIZ)), "portada": str((d / "portada.png").relative_to(RAIZ)),
                                             "texto": texto, "avisos": avisos}
        # Historias: partes de 15 s, cortadas en cambios de toma
        d = salida / "instagram_stories"
        d.mkdir(exist_ok=True)
        for viejo in d.glob("historia_*.mp4"):
            viejo.unlink()
        partes = cortes_historias(props["tomas"], total)
        archivos = []
        for n, (a, b) in enumerate(partes, 1):
            f = d / f"historia_{n:02d}.mp4"
            codificar(master, f, inicio=a, duracion=b - a)
            archivos.append(str(f.relative_to(RAIZ)))
        (d / "texto.txt").write_text(
            f"Sube las {len(partes)} partes en orden como historias.\n"
            f"En la última pon el sticker de ENLACE a: {enlace}\n"
            f"Y un sticker de ENCUESTA o PREGUNTA con: {gancho[:60]}\n", encoding="utf-8")
        resumen["plataformas"]["instagram_stories"] = {"partes": archivos, "cortes": [[round(a, 1), round(b, 1)] for a, b in partes],
                                                       "enlace": enlace, "avisos": []}
        hall, md = zonas(guion, None)
        (salida / "zonas_seguras.md").write_text(md, encoding="utf-8")
        for clave, malos in hall.items():
            if clave in resumen["plataformas"] and malos:
                resumen["plataformas"][clave]["avisos"].append("Fuera de zona segura: " + "; ".join(malos))
        (salida / "versiones.json").write_text(json.dumps(resumen, indent=2, ensure_ascii=False), encoding="utf-8")
    return resumen


def main():
    ap = argparse.ArgumentParser(description="Versiones por plataforma")
    ap.add_argument("carpeta")
    ap.add_argument("--forzar", action="store_true")
    a = ap.parse_args()
    c = Path(a.carpeta) if Path(a.carpeta).is_absolute() else RAIZ / a.carpeta
    r = generar(c, a.forzar)
    print(f"Versiones listas en {(c / 'versiones').relative_to(RAIZ)} ({r['duracion']} s):")
    for k, v in r["plataformas"].items():
        extra = f"{len(v['partes'])} partes" if "partes" in v else "video + portada + texto"
        print(f"  {k}: {extra}")
        for av in v["avisos"]:
            print(f"     ⚠️ {av}")


if __name__ == "__main__":
    main()
