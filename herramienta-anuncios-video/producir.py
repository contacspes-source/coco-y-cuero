"""Produce un anuncio de una FAMILIA de perfumes de punta a punta, y te dice dónde y cómo publicarlo.

Uso:
    py producir.py familias/hawas.json            # con voz (gasta créditos de ElevenLabs solo en lo nuevo)
    py producir.py familias/hawas.json --prueba   # gratis: voz en silencio, para revisar

Qué hace, en orden:
  1. Lee la familia (familias/<nombre>.json): gancho, intro, cada perfume con su voz, notas y momento.
  2. Busca cada perfume en el catálogo público de cocoycuero.com y prepara su foto SIN fondo blanco
     (solo la primera vez).
  3. Arma el guion (anuncios/<AAAA-MM> familia <nombre>/anuncio.json) con el formato "ficha":
     gancho -> intro -> una ficha por perfume -> pregunta -> cuadro final con el enlace (sin voz).
  4. Corre generar.py (voz, música, video, miniaturas).
  5. Deja una copia ligera para mandar por chat y el paquete para publicar:
     publicar.md (para leer) y publicar.json (para el programa que publica en Meta).
"""

import argparse
import datetime
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

from pipeline.config import abrir_url
from pipeline.estado import Estado, huella

RAIZ = Path(__file__).resolve().parent
PRODUCTOS = RAIZ / "remotion" / "public" / "productos"
CATALOGO = "https://www.cocoycuero.com/api/catalogo"
SITIO = "https://www.cocoycuero.com"
SITIO_CORTO = "cocoycuero.com"
DATOS = RAIZ / "datos" / "perfumes"


def con_datos(p):
    """Completa un perfume de la familia con su ficha de datos/perfumes/<id>.json (notas, color, fuentes...).
    Lo que diga la familia gana; así los guiones viejos siguen igual."""
    ficha = DATOS / f"{p['id']}.json"
    if not ficha.exists():
        return p
    base = json.loads(ficha.read_text(encoding="utf-8"))
    return {**{k: v for k, v in base.items() if not k.startswith("_")}, **p}


def leer_catalogo():
    pedido = urllib.request.Request(CATALOGO, headers={"User-Agent": "coco-y-cuero-anuncios"})
    with abrir_url(pedido, timeout=30) as r:
        datos = json.loads(r.read())
    return {p["id"]: p for p in (datos if isinstance(datos, list) else datos.get("perfumes", []))}


def preparar_foto(perfume, nombre):
    destino = PRODUCTOS / f"{nombre}.png"
    if destino.exists():
        return f"productos/{nombre}.png"
    url = perfume.get("imagen_url") or ""
    if not url:
        raise SystemExit(f"{perfume['nombre']} no tiene foto en el catálogo.")
    if not url.startswith("http"):
        url = f"{SITIO}/{url.lstrip('/')}"
    subprocess.run([sys.executable, str(RAIZ / "preparar_foto.py"), url, nombre], check=True)
    return f"productos/{nombre}.png"


def armar_trama(familia, fotos, iconos):
    """Trama libre: cada toma dice su escena. Atajos dentro de "params":
    "perfume": n  -> llena foto, nombre, notas, etc. del perfume n (escena heroe)
    "todas"       -> la lista de todas las fotos;  [0, 2] en "dia"/"noche"/"fotos" -> esas fotos
    "iconos": "todos" -> los íconos de momento de cada perfume."""
    tomas = []
    for t in familia["trama"]:
        t = json.loads(json.dumps(t))
        params = t.setdefault("params", {})
        if "perfume" in t:
            p = familia["perfumes"][t.pop("perfume")]
            params = {"foto": fotos[familia["perfumes"].index(p)], "nombre": p["nombre"], "etiqueta": p["etiqueta"], "color": p["color"],
                      "notas": p["notas"], "nombres_notas": p["nombres_notas"], "momento": p["momento"],
                      "mundo": p.get("mundo", "estudio"), "lado": p.get("lado", "centro"), **params}
            t["params"] = params
            t.setdefault("escena", "heroe")
            t.setdefault("efectos", [{"sonido": "toque", "momento": 0.1}])
        for clave, valor in list(params.items()):
            if valor == "todas":
                params[clave] = fotos
            elif clave in ("dia", "noche", "fotos") and isinstance(valor, list) and valor and isinstance(valor[0], int):
                params[clave] = [fotos[i] for i in valor]
            elif clave == "foto" and isinstance(valor, int):
                params[clave] = fotos[valor]
            elif clave == "iconos" and valor == "todos":
                params[clave] = iconos
        tomas.append(t)
    return tomas


def armar_guion(familia, catalogo):
    fotos, fichas = [], []
    familia["perfumes"] = [con_datos(p) for p in familia["perfumes"]]
    for i, p in enumerate(familia["perfumes"]):
        perfume = catalogo.get(p["id"])
        if not perfume:
            raise SystemExit(f"El perfume {p['id']} ({p.get('nombre')}) ya no está en el catálogo.")
        foto = preparar_foto(perfume, p["foto"])
        fotos.append(foto)
        fichas.append({
            "voz": p["voz"],
            "escena": "ficha",
            "params": {"foto": foto, "nombre": p["nombre"], "etiqueta": p["etiqueta"], "color": p["color"],
                       "notas": p["notas"], "nombres_notas": p["nombres_notas"], "momento": p["momento"],
                       "desde": "izquierda" if i % 2 else "derecha"},
            "efectos": [{"sonido": "toque", "momento": 0.1}],
        })
    iconos = [p["momento"]["icono"] for p in familia["perfumes"]]
    if familia.get("trama"):
        tomas = armar_trama(familia, fotos, iconos)
    else:
        tomas = [
            {"voz": familia["gancho"], "escena": "fila", "params": {"fotos": fotos}, "efectos": [{"sonido": "impacto", "momento": 0.1}]},
            {"voz": familia["intro"], "escena": "fila", "params": {"fotos": fotos, "iconos": iconos}, "efectos": [{"sonido": "toque", "momento": 0.1}]},
            *fichas,
        ]
        if familia.get("tip"):
            tomas.append({"voz": familia["tip"], "escena": "fila", "params": {"fotos": fotos, "destacar": familia.get("destacar", 0)}})
        tomas.append({"voz": familia["pregunta"], "escena": "fila", "params": {"fotos": fotos, "iconos": iconos},
                      "efectos": [{"sonido": "impacto", "momento": 0.1}]})
    if not familia.get("trama"):
        tomas.append({"silencio": 4, "escena": "cierre", "efectos": [{"sonido": "campana", "momento": 0.2}],
                      "params": {"tema": "claro", "fotos": fotos, "nombre": familia["titulo_cierre"], "detalle": familia.get("detalle", ""),
                                 "accion": "Encuéntralos en", "contacto": SITIO_CORTO}})
    for n, t in enumerate(tomas, 1):
        t["id"] = n
    return {
        "titulo": f"Coco y Cuero - {familia['nombre']}",
        "_fuentes": familia.get("fuentes", ""),
        "formato": "vertical", "motor": "codigo", "tono": familia.get("tono", "alegre"),
        "tema": "claro", "volumen_musica": familia.get("volumen_musica", 0.16), "marca": "COCO Y CUERO", "color_titulo": "#8A5A1A",
        "voz_ajustes": familia.get("voz_ajustes", {"stability": 0.35, "style": 0.5, "speed": 1.08}),
        "miniatura": {"pregunta": familia.get("miniatura", "¿Cuál es el tuyo?"), "nombre": familia["nombre"], "foto": fotos[0]},
        "tomas": tomas,
    }


def paquete_publicar(familia, carpeta, duracion):
    enlace = f"{SITIO}/?q={familia['busqueda']}"
    tags = familia.get("hashtags", []) + ["#perfumes", "#cocoycuero"]
    lineas = "\n".join(f"{p['emoji']} {p['nombre']}: {p['resumen']}" for p in familia["perfumes"])
    base = f"{familia['gancho']}\n\n{lineas}\n\n💬 {familia['pregunta']}"
    textos = {
        "instagram": f"{base}\n\n🔗 Encuéntralos en el link de mi perfil ({SITIO_CORTO})\n\n{' '.join(tags[:5])}",
        "facebook": f"{base}\n\n🔗 Encuéntralos aquí: {enlace}\n\n{' '.join(tags[:3])}",
        "tiktok": f"{familia['gancho']} 💬 {familia['pregunta']} {' '.join(tags[:5])}",
        "youtube_titulo": f"{familia['gancho']} #Shorts"[:100],
        "youtube_descripcion": f"{base}\n\nEncuéntralos en: {enlace}\n\n{' '.join(tags)}",
    }
    datos = {
        "video": str((carpeta / "anuncio_para_subir.mp4").relative_to(RAIZ)),
        "portada": str((carpeta / "portada_clara.png").relative_to(RAIZ)),
        "duracion_s": round(duracion, 1),
        "enlace": enlace,
        "textos": textos,
        "voz_ia": True,
    }
    (carpeta / "publicar.json").write_text(json.dumps(datos, indent=2, ensure_ascii=False), encoding="utf-8")
    md = f"""# Cómo publicar: {familia['nombre']}

Video: `anuncio_para_subir.mp4` ({duracion:.0f} s, vertical 9:16) · Portada: `portada_clara.png` (o `miniatura_vertical.png`)
Enlace: {enlace}

## Dónde

| Dónde | Formato | Notas |
|---|---|---|
| Instagram Reels + Facebook Reels | el mismo video | Súbelo una vez en Meta Business Suite y marca las dos cuentas, o usa `py publicar_meta.py` |
| TikTok | el mismo video | Pon el enlace en tu perfil; en el texto di "link en mi perfil" |
| YouTube Shorts | el mismo video | {"Dura más de 60 s: YouTube lo acepta como Short hasta 3 min" if duracion > 60 else "Cabe como Short"} |

**Hora sugerida:** martes a jueves entre 7 y 9 de la noche, o sábado a mediodía (hora del centro de México).
Es una guía general: después de 3 o 4 videos, revisa en las estadísticas a qué hora te ven más y usa esa.

**Voz con IA:** activa la etiqueta de "contenido generado con IA" (Instagram: Configuración avanzada >
Etiqueta de IA; TikTok: "Contenido generado por IA"). La voz es de ElevenLabs.

## Textos para pegar

### Instagram
```
{textos['instagram']}
```

### Facebook
```
{textos['facebook']}
```

### TikTok
```
{textos['tiktok']}
```

### YouTube Shorts
Título: `{textos['youtube_titulo']}`
```
{textos['youtube_descripcion']}
```
"""
    (carpeta / "publicar.md").write_text(md, encoding="utf-8")


def render_y_copias(archivo, carpeta, est, prueba=False, forzar=False, guion=None):
    """Voz + música + render (generar.py) y las copias para chat/subir/portada. Reanudable con estado.json."""
    guion = guion if guion is not None else json.loads(Path(archivo).read_text(encoding="utf-8"))
    args = argparse.Namespace(prueba=prueba, forzar=forzar)
    video = carpeta / f"{Path(archivo).stem}.mp4"

    # El render se salta si el guion no cambió desde el último video bueno (reanudar sin repetir).
    h_render = huella(guion, "prueba" if args.prueba else "voz")
    est.mover("produccion")
    if not args.forzar and est.hecha("render", h_render, [video]):
        print("2/4 Video: el guion no cambió, se reutiliza el video anterior")
    else:
        print("2/4 Video")
        entorno = None
        if args.prueba:
            import os
            entorno = {**os.environ, "ELEVENLABS_API_KEY": ""}
        with est.etapa("render", h_render):
            subprocess.run([sys.executable, str(RAIZ / "generar.py"), str(archivo.relative_to(RAIZ))], check=True, cwd=RAIZ, env=entorno)

    h_copias = huella(video)
    salidas = [carpeta / n for n in ("anuncio_para_chat.mp4", "anuncio_para_subir.mp4", "portada_clara.png")]
    if not args.forzar and est.hecha("copias", h_copias, salidas):
        print("3/4 Copias: ya estaban hechas")
    else:
        print("3/4 Copia ligera para el chat")
        with est.etapa("copias", h_copias):
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(video), "-vf", "scale=720:-2",
                            "-c:v", "libx264", "-crf", "28", "-c:a", "aac", "-b:a", "128k", str(salidas[0])], check=True)
            # Versión para subir: 1080p, menos de 20 MB (cabe en WhatsApp y en el chat)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(video), "-c:v", "libx264", "-preset", "slow",
                            "-b:v", "1550k", "-maxrate", "2500k", "-bufsize", "4000k", "-pix_fmt", "yuv420p", "-c:a", "aac",
                            "-b:a", "160k", "-movflags", "+faststart", str(salidas[1])], check=True)
            # Portada clara: el cuadro final con todos los frascos
            props_dur = json.loads((carpeta / f"_trabajo_{Path(archivo).stem}" / "props.json").read_text(encoding="utf-8"))["duracion"]
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{props_dur - 1.2:.2f}", "-i", str(video),
                            "-frames:v", "1", str(salidas[2])], check=True)

    return json.loads((carpeta / f"_trabajo_{Path(archivo).stem}" / "props.json").read_text(encoding="utf-8"))["duracion"]


def main():
    parser = argparse.ArgumentParser(description="Produce el anuncio de una familia de perfumes")
    parser.add_argument("familia", help="archivo de la familia, por ejemplo familias/hawas.json")
    parser.add_argument("--prueba", action="store_true", help="sin voz real (gratis), para revisar")
    parser.add_argument("--forzar", action="store_true", help="repite todo aunque ya esté hecho")
    args = parser.parse_args()

    familia = json.loads((RAIZ / args.familia).read_text(encoding="utf-8"))
    print(f"== {familia['nombre']} ==\n1/4 Catálogo y fotos")
    guion = armar_guion(familia, leer_catalogo())
    carpeta = RAIZ / "anuncios" / f"{datetime.date.today():%Y-%m} familia {familia['clave']}"
    est = Estado(carpeta)
    est.mover("guion")
    archivo = carpeta / "anuncio.json"
    archivo.write_text(json.dumps(guion, indent=2, ensure_ascii=False), encoding="utf-8")
    render_y_copias(archivo, carpeta, est, args.prueba, args.forzar, guion)

    print("4/4 Paquete para publicar")
    props = json.loads((carpeta / "_trabajo_anuncio" / "props.json").read_text(encoding="utf-8"))
    with est.etapa("paquete"):
        paquete_publicar(familia, carpeta, props["duracion"])
    est.mover("revision")
    print(f"\nListo: {carpeta.relative_to(RAIZ)}\\publicar.md te dice dónde y con qué texto publicarlo.")
    if args.prueba:
        print("OJO: es versión de PRUEBA (sin voz). No se publica.")


if __name__ == "__main__":
    main()
