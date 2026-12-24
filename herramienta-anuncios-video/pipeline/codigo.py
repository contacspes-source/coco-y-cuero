"""Motor "codigo": el video se dibuja y anima con código (Remotion), sin generar imágenes.

Cada toma del guion dice qué escena animada usar ("escena": "bosque"). Las escenas
están en remotion/src/escenas/. Aquí solo se prepara la voz y los tiempos, y se le
pide a Remotion que dibuje el video cuadro por cuadro.
"""

import json
import os
import re
import shutil
import subprocess

from .audio import mezclar
from .config import RAIZ
from .voz import unir_voz

REMOTION = RAIZ / "remotion"


def armar_props(episodio, voces, estilo, audio_rel):
    tomas, palabras, t = [], [], 0.0
    for toma, voz in zip(episodio["tomas"], voces):
        tomas.append({
            "escena": toma["escena"],
            "inicio": round(t, 3),
            "duracion": round(voz["duracion"], 3),
            "texto": toma.get("texto"),
            "params": toma.get("params", {}),
        })
        palabras += [[p, round(ini + t, 3), round(fin + t, 3)] for p, ini, fin in voz["palabras"]]
        t += voz["duracion"]
    return {
        "anio": episodio.get("anio", ""),
        "era": episodio.get("era", 0),
        "marca": estilo["marca_de_agua"],
        "tema": episodio.get("tema", "oscuro"),  # "claro": fondo claro, subtítulos oscuros
        "audio": audio_rel,
        "duracion": round(t, 3),
        "tomas": tomas,
        "palabras": palabras,
    }


def _npx():
    npx = shutil.which("npx")
    if npx is None:
        raise SystemExit(
            "No encuentro Node.js (npx). Instálalo con  winget install OpenJS.NodeJS.LTS\n"
            "y vuelve a abrir la terminal."
        )
    return npx


def _instalar_si_falta():
    if (REMOTION / "node_modules").exists():
        return
    print("  Primera vez: instalando Remotion (tarda 1 o 2 minutos)...")
    npm = shutil.which("npm")
    if npm is None:
        _npx()  # muestra el mensaje de cómo instalar Node
    subprocess.run([npm, "install", "--no-audit", "--no-fund"], cwd=REMOTION, check=True)


def render_codigo(episodio, voces, estilo, trabajo, destino):
    _instalar_si_falta()

    # La voz sola queda en la carpeta del episodio (voz_short.wav). La mezcla final (con música y
    # efectos) la lee Remotion desde remotion/public/, en una copia temporal con un nombre sin espacios.
    voz_completa = unir_voz(voces, trabajo)
    shutil.copyfile(voz_completa, destino.parent / f"voz_{destino.stem}.wav")
    audio = mezclar(episodio, voces, voz_completa, trabajo)  # voz + música + efectos
    carpeta_audio = REMOTION / "public" / "_render"
    carpeta_audio.mkdir(parents=True, exist_ok=True)
    nombre = re.sub(r"[^a-z0-9]+", "_", f"{destino.parent.name}_{destino.stem}".lower())
    copia = carpeta_audio / f"{nombre}.wav"
    shutil.copyfile(audio, copia)

    props = armar_props(episodio, voces, estilo, f"_render/{nombre}.wav")
    archivo_props = trabajo / "props.json"
    archivo_props.write_text(json.dumps(props, indent=1, ensure_ascii=False), encoding="utf-8")

    comando = [_npx(), "remotion", "render", "src/index.ts", "Episodio", str(destino.resolve()),
               f"--props={archivo_props.resolve()}", "--log=error"]
    navegador = os.environ.get("REMOTION_BROWSER")
    if navegador:
        comando.append(f"--browser-executable={navegador}")
    print(f"  Dibujando {props['duracion']:.1f} s de animación con Remotion...")
    resultado = subprocess.run(comando, cwd=REMOTION)
    copia.unlink(missing_ok=True)
    if resultado.returncode != 0:
        raise SystemExit("Remotion falló (arriba está el detalle).")
    return props["duracion"]
