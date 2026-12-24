"""Miniatura de YouTube (1280x720, y vertical 1080x1920) dibujada con el mismo motor Remotion que el video.

Sale de `miniatura` dentro del guion .json:
    "miniatura": {"pregunta": "¿Existe el año cero?"}
    "miniatura": {"pregunta": "¿A qué huele la noche?", "nombre": "Afnan 9pm", "foto": "productos/afnan-9pm.png"}
La miniatura es simple: nombre del perfume en dorado, pregunta blanca, la foto del perfume sin fondo,
fondo café oscuro con una sola luz cálida y la marca Coco y Cuero. Sin el reloj de arena de Año a Año.
"""

import json
import os
import subprocess

from .codigo import REMOTION, _instalar_si_falta, _npx


def armar_props(episodio, estilo):
    datos = episodio.get("miniatura") or {}
    pregunta = datos.get("pregunta")
    if not pregunta:
        raise SystemExit("Falta 'miniatura': {\"pregunta\": \"...\"} en el guion (3 o 4 palabras del gancho).")
    return {
        "anio": episodio.get("anio", ""),
        "era": episodio.get("era", 0),
        "pregunta": pregunta,
        "marca": estilo["marca_de_agua"],
        "nombre": datos.get("nombre", ""),  # nombre del perfume, en dorado
        "foto": datos.get("foto"),  # productos/<nombre>.png (sin fondo), opcional
    }, 0


def render_miniatura(episodio, estilo, trabajo, destino, vertical=False):
    """Deja la miniatura en `destino` (miniatura.png, o miniatura_vertical.png si vertical=True)."""
    _instalar_si_falta()
    props, cuadro = armar_props(episodio, estilo)
    archivo = trabajo / ("props_miniatura_vertical.json" if vertical else "props_miniatura.json")
    archivo.write_text(json.dumps(props, indent=1, ensure_ascii=False), encoding="utf-8")
    comando = [_npx(), "remotion", "still", "src/index.ts", "MiniaturaVertical" if vertical else "Miniatura", str(destino.resolve()),
               f"--frame={cuadro}", f"--props={archivo.resolve()}", "--log=error"]
    navegador = os.environ.get("REMOTION_BROWSER")
    if navegador:
        comando.append(f"--browser-executable={navegador}")
    print("  Dibujando la miniatura vertical..." if vertical else "  Dibujando la miniatura...")
    if subprocess.run(comando, cwd=REMOTION).returncode != 0:
        raise SystemExit("Remotion falló al dibujar la miniatura (arriba está el detalle).")
    return destino
