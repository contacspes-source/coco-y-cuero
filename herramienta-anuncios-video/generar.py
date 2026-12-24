"""Convierte un guion (archivo .json) en un video listo para subir.

Uso:
    python generar.py "videos/video 15dC/short.json"
    python generar.py "videos/video 15dC/largo.json"

Solo la miniatura (1280x720, miniatura.png), sin gastar voz:
    python generar.py "videos/video 15dC/short.json" --solo-miniatura

El video queda en la misma carpeta que el guion (por ejemplo "videos/video 15dC/short.mp4").
"""

import argparse
import json
import shutil
import sys
from pathlib import Path

from pipeline.audio import TONOS, cargar_catalogo
from pipeline.codigo import render_codigo
from pipeline.config import FORMATOS, cargar_env, cargar_estilo, revisar_ffmpeg
from pipeline.imagenes import preparar_imagenes
from pipeline.miniatura import render_miniatura
from pipeline.render import armar_video
from pipeline.subtitulos import crear_ass
from pipeline.voz import preparar_voz


def validar(episodio, ruta):
    faltan = [c for c in ("titulo", "anio", "era", "formato", "tomas") if c not in episodio]
    if faltan:
        raise SystemExit(f"A {ruta} le faltan estos campos: {', '.join(faltan)}")
    if episodio["formato"] not in FORMATOS:
        raise SystemExit(f"'formato' debe ser uno de: {', '.join(FORMATOS)}")
    codigo = episodio.get("motor") == "codigo"
    for toma in episodio["tomas"]:
        if not toma.get("voz") and not toma.get("silencio"):
            raise SystemExit(f"La toma {toma.get('id')} necesita 'voz' (o \"silencio\": segundos, para un cuadro sin voz).")
        if codigo and not toma.get("escena"):
            raise SystemExit(f"La toma {toma.get('id')} necesita 'escena' (nombre de la escena animada).")
        if not codigo and not toma.get("escenas"):
            raise SystemExit(f"La toma {toma.get('id')} necesita al menos una imagen en 'escenas'.")
    # Música y efectos: si algo no cuadra solo se avisa, el video se genera igual.
    if episodio.get("tono") and episodio["tono"] not in TONOS:
        print(f"Aviso: 'tono' debería ser uno de: {', '.join(TONOS)}")
    catalogo = cargar_catalogo()
    for toma in episodio["tomas"]:
        for pedido in toma.get("efectos", []):
            nombre = pedido if isinstance(pedido, str) else pedido.get("sonido")
            if nombre not in catalogo:
                print(f"Aviso: el efecto '{nombre}' (toma {toma.get('id')}) no está en efectos/catalogo.json")


def main():
    parser = argparse.ArgumentParser(description="Genera un video del canal a partir de un guion .json")
    parser.add_argument("guion", help="ruta al archivo .json del guion")
    parser.add_argument("--solo-miniatura", action="store_true", help="solo dibuja la miniatura (miniatura.png) y se detiene")
    parser.add_argument("--solo-imagenes", action="store_true", help="solo genera las imágenes y se detiene")
    args = parser.parse_args()

    cargar_env()
    revisar_ffmpeg()
    ruta = Path(args.guion)
    episodio = json.loads(ruta.read_text(encoding="utf-8"))
    validar(episodio, ruta)
    estilo = cargar_estilo()
    ancho, alto, proporcion = FORMATOS[episodio["formato"]]

    # Todo lo intermedio se guarda junto al guion, así se reutiliza entre corridas.
    trabajo = ruta.parent / f"_trabajo_{ruta.stem}"
    trabajo.mkdir(exist_ok=True)

    print(f"\n== {episodio['titulo']} ({episodio['formato']}, {len(episodio['tomas'])} tomas) ==")

    if args.solo_miniatura:
        if episodio.get("motor") != "codigo":
            raise SystemExit("La miniatura automática solo funciona con guiones del motor 'codigo'.")
        print(f"Listo: {render_miniatura(episodio, estilo, trabajo, ruta.parent / 'miniatura.png')}")
        print(f"Listo: {render_miniatura(episodio, estilo, trabajo, ruta.parent / 'miniatura_vertical.png', vertical=True)}")
        return

    if episodio.get("motor") == "codigo":
        # Video animado con código: no hay imágenes que generar.
        print("1/2 Voz")
        voces = preparar_voz(episodio, trabajo / "voz")
        print("2/2 Animación")
        destino = ruta.parent / f"{ruta.stem}.mp4"
        total = render_codigo(episodio, voces, estilo, trabajo, destino)
        if episodio["formato"] == "vertical" and episodio.get("miniatura"):
            render_miniatura(episodio, estilo, trabajo, ruta.parent / "miniatura.png")
            render_miniatura(episodio, estilo, trabajo, ruta.parent / "miniatura_vertical.png", vertical=True)
        print(f"\nListo: {destino} ({total:.1f} s)")
        return
    print("1/4 Imágenes")
    imagenes = preparar_imagenes(episodio, ruta.parent / f"imagenes_{episodio['formato']}", estilo, ancho, alto, proporcion)
    if args.solo_imagenes:
        print("Listo: revisa las imágenes antes de seguir.")
        return

    print("2/4 Voz")
    voces = preparar_voz(episodio, trabajo / "voz")

    print("3/4 Subtítulos")
    ass = trabajo / "subtitulos.ass"
    crear_ass(episodio, voces, estilo, ancho, alto, ass)

    print("4/4 Video")
    destino = ruta.parent / f"{ruta.stem}.mp4"
    total = armar_video(episodio, imagenes, voces, ass, ancho, alto, trabajo, destino)
    shutil.copyfile(trabajo / "voz_completa.wav", ruta.parent / f"voz_{ruta.stem}.wav")
    print(f"\nListo: {destino} ({total:.1f} s)")


if __name__ == "__main__":
    sys.exit(main())
