"""Arma el video final con ffmpeg.

1. Cada imagen se convierte en un clip con movimiento lento (zoom o paneo),
   que dura lo mismo que la voz de su toma.
2. Se unen los clips, se agrega el audio (voz + música + efectos, ver audio.py) y los subtítulos.
"""

import os
import subprocess

from .audio import mezclar
from .config import FPS, FUENTES, ejecutar
from .voz import unir_voz

MOVIMIENTOS = ["zoom_in", "paneo_derecha", "zoom_out", "paneo_izquierda"]
ZOOM = 0.12  # cuánto se acerca la cámara (12%)


def _filtro_movimiento(tipo, cuadros, ancho, alto):
    n = max(cuadros - 1, 1)
    centro_x, centro_y = "iw/2-(iw/zoom/2)", "ih/2-(ih/zoom/2)"
    if tipo == "zoom_out":
        z, x, y = f"{1 + ZOOM}-{ZOOM}*on/{n}", centro_x, centro_y
    elif tipo == "paneo_derecha":
        z, x, y = f"{1 + ZOOM}", f"(iw-iw/zoom)*on/{n}", centro_y
    elif tipo == "paneo_izquierda":
        z, x, y = f"{1 + ZOOM}", f"(iw-iw/zoom)*(1-on/{n})", centro_y
    else:  # zoom_in
        z, x, y = f"1+{ZOOM}*on/{n}", centro_x, centro_y
    return (
        # Llena el cuadro (recorta lo que sobre) y agranda al doble para que el movimiento sea suave.
        f"scale={ancho}:{alto}:force_original_aspect_ratio=increase,crop={ancho}:{alto},"
        f"scale={ancho * 2}:{alto * 2},"
        f"zoompan=z='{z}':x='{x}':y='{y}':d={cuadros}:s={ancho}x{alto}:fps={FPS},"
        "format=yuv420p"
    )


def _clip(imagen, segundos, tipo, ancho, alto, destino):
    cuadros = max(int(round(segundos * FPS)), 1)
    ejecutar([
        "ffmpeg", "-y", "-v", "error", "-i", str(imagen),
        "-vf", _filtro_movimiento(tipo, cuadros, ancho, alto),
        "-frames:v", str(cuadros), "-r", str(FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", str(destino),
    ])
    return cuadros


def armar_video(episodio, imagenes, voces, ass, ancho, alto, trabajo, destino):
    clips_dir = trabajo / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)

    # 1. Clips con movimiento
    lista, contador, cuadros_total = [], 0, 0
    for toma, fotos, voz in zip(episodio["tomas"], imagenes, voces):
        por_imagen = voz["duracion"] / len(fotos)
        for foto in fotos:
            tipo = toma.get("movimiento") or MOVIMIENTOS[contador % len(MOVIMIENTOS)]
            clip = clips_dir / f"clip{contador:03d}.mp4"
            print(f"  Clip {contador + 1}: {foto.name} ({por_imagen:.1f} s, {tipo})")
            cuadros_total += _clip(foto, por_imagen, tipo, ancho, alto, clip)
            lista.append(f"file '{clip.name}'")
            contador += 1
    (clips_dir / "lista.txt").write_text("\n".join(lista) + "\n", encoding="utf-8")

    # 2. Voz completa (todas las tomas seguidas) + música y efectos
    voz_completa = unir_voz(voces, trabajo)
    audio = mezclar(episodio, voces, voz_completa, trabajo)

    total = cuadros_total / FPS

    # 3. Video final. Se corre dentro de la carpeta de trabajo con rutas relativas,
    #    así los espacios y la "C:" de Windows no rompen el filtro de subtítulos.
    fuentes_rel = os.path.relpath(FUENTES, trabajo).replace(os.sep, "/")
    ass_rel = os.path.relpath(ass, trabajo).replace(os.sep, "/")
    filtro_video = (
        f"[0:v]ass='{ass_rel}':fontsdir='{fuentes_rel}',"
        f"fade=t=in:st=0:d=0.4,fade=t=out:st={max(total - 0.6, 0):.2f}:d=0.6[v]"
    )
    entradas = ["-f", "concat", "-safe", "0", "-i", "clips/lista.txt", "-i", audio.name]
    filtro_audio = "[1:a]anull[a]"

    comando = [
        "ffmpeg", "-y", "-v", "error", *entradas,
        "-filter_complex", f"{filtro_video};{filtro_audio}",
        "-map", "[v]", "-map", "[a]", "-t", f"{total:.3f}",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
        str(destino.resolve()),
    ]
    resultado = subprocess.run(comando, cwd=trabajo, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if resultado.returncode != 0:
        print(resultado.stderr[-3000:])
        raise SystemExit("ffmpeg falló al armar el video final (arriba está el detalle).")
    return total
