"""Genera una imagen por escena.

Orden de prioridad para cada escena:
1. Si ya existe la imagen en la carpeta del episodio, se usa tal cual
   (así puedes poner imágenes hechas a mano o en herramientas gratis).
2. Si hay GEMINI_API_KEY en .env, se genera con Gemini (Nano Banana).
3. Si no, se crea una imagen de prueba (fondo azul con el número de escena),
   útil para revisar tiempos y subtítulos sin gastar nada.
"""

import base64
import json
import os
import urllib.error
import urllib.request

from .config import abrir_url, FUENTES, clave, ejecutar

URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent"


def armar_prompt(escena, estilo, era, proporcion):
    """escena + modificador de era + sello del canal (como dice la guía de estilo)."""
    orientacion = "vertical 9:16" if proporcion == "9:16" else "horizontal 16:9"
    partes = [escena]
    if era:  # era 0 = escena de hoy (sin modificador de época)
        partes.append(estilo["eras"][str(era)]["modificador"])
    partes += [estilo["sello"], orientacion]
    return ", ".join(partes) + f". Avoid: {estilo['negativo']}"


def generar_con_gemini(prompt, proporcion, destino):
    modelo = os.environ.get("GEMINI_MODELO", "gemini-2.5-flash-image")
    cuerpo = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["IMAGE"],
            "imageConfig": {"aspectRatio": proporcion},
        },
    }
    peticion = urllib.request.Request(
        URL_GEMINI.format(modelo=modelo),
        data=json.dumps(cuerpo).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": clave("GEMINI_API_KEY")},
    )
    try:
        with abrir_url(peticion) as respuesta:
            datos = json.loads(respuesta.read())
    except urllib.error.HTTPError as error:
        raise SystemExit(f"Gemini respondió {error.code}: {error.read().decode('utf-8', 'replace')[:800]}")

    for candidato in datos.get("candidates", []):
        for parte in candidato.get("content", {}).get("parts", []):
            imagen = parte.get("inlineData") or parte.get("inline_data")
            if imagen and imagen.get("data"):
                destino.write_bytes(base64.b64decode(imagen["data"]))
                return
    raise SystemExit(f"Gemini no devolvió imagen. Respuesta: {json.dumps(datos)[:800]}")


def imagen_de_prueba(texto, ancho, alto, destino):
    fuente = (FUENTES / "Figtree-700.ttf").as_posix().replace(":", r"\:")
    ejecutar([
        "ffmpeg", "-y", "-v", "error",
        "-f", "lavfi", "-i", f"gradients=s={ancho}x{alto}:c0=0x0B0F17:c1=0x1B2433:x0=0:y0=0:x1={ancho}:y1={alto}",
        "-vf", (
            f"drawtext=fontfile='{fuente}':text='{texto}':fontcolor=0x8A93A0:"
            f"fontsize={ancho // 12}:x=(w-text_w)/2:y=(h-text_h)/2"
        ),
        "-frames:v", "1", str(destino),
    ])


def preparar_imagenes(episodio, carpeta, estilo, ancho, alto, proporcion):
    """Devuelve, por cada toma, la lista de imágenes que le tocan."""
    carpeta.mkdir(parents=True, exist_ok=True)
    usar_gemini = clave("GEMINI_API_KEY") is not None
    prompts = {}
    resultado = []

    for toma in episodio["tomas"]:
        imagenes = []
        for n, escena in enumerate(toma["escenas"], start=1):
            nombre = f"toma{toma['id']:02d}_{n}"
            destino = carpeta / f"{nombre}.png"
            prompt = armar_prompt(escena, estilo, toma.get("era", episodio.get("era", 0)), proporcion)
            prompts[nombre] = prompt
            existentes = [p for p in carpeta.glob(f"{nombre}.*") if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")]
            if existentes:
                imagenes.append(existentes[0])
                continue
            if usar_gemini:
                print(f"  Generando imagen {nombre} con Gemini...")
                generar_con_gemini(prompt, proporcion, destino)
            else:
                # Las de prueba van aparte para no confundirlas con imágenes reales.
                (carpeta / "prueba").mkdir(exist_ok=True)
                destino = carpeta / "prueba" / f"{nombre}.png"
                imagen_de_prueba(f"TOMA {toma['id']} - {n}", ancho, alto, destino)
            imagenes.append(destino)
        resultado.append(imagenes)

    # Guarda los prompts para que puedas copiarlos a otra herramienta (Dreamina, Krea, etc.)
    (carpeta / "prompts.json").write_text(json.dumps(prompts, indent=2, ensure_ascii=False), encoding="utf-8")
    if not usar_gemini:
        print("  Sin GEMINI_API_KEY: usé imágenes de prueba. Los prompts quedaron en prompts.json.")
    return resultado
