"""Quita el fondo blanco de la foto de un perfume y la deja lista para la escena "producto".

Uso:
    py preparar_foto.py "<url o archivo de la foto>" <nombre>
    py preparar_foto.py "https://.../afnan-9pm.webp" afnan-9pm
    py preparar_foto.py "<url>" <nombre> 248   # umbral más alto: respeta vidrio o tapas casi blancas

Deja remotion/public/productos/<nombre>.png con fondo transparente y recortada al producto.

Cómo lo hace: empieza por las orillas de la foto y "pinta de transparente" todo el blanco que esté
conectado con la orilla. El blanco que está DENTRO del frasco (etiquetas, reflejos) no se toca.
Necesita Pillow (py -m pip install pillow); el resto de la herramienta no lo necesita.
"""

import io
import sys
import urllib.request
from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter

RAIZ = Path(__file__).resolve().parent
DESTINO = RAIZ / "remotion" / "public" / "productos"
UMBRAL = 236  # qué tan blanco tiene que ser un pixel para contar como fondo (0-255)


def abrir(origen):
    if origen.startswith("http"):
        pedido = urllib.request.Request(origen, headers={"User-Agent": "preparar-foto"})
        with urllib.request.urlopen(pedido, timeout=30) as r:
            return Image.open(io.BytesIO(r.read())).convert("RGBA")
    return Image.open(origen).convert("RGBA")


def agrandar(img):
    """Las fotos del catálogo son chicas (~500 px): las agrandamos con buen filtro y un toque de nitidez
    para que no se vean borrosas en el video (el frasco ocupa ~600 px de ancho)."""
    if max(img.size) >= 1000:
        return img
    k = 1200 / max(img.size)
    img = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)
    return img.filter(ImageFilter.UnsharpMask(radius=2, percent=70, threshold=2))


def quitar_fondo(img, umbral=UMBRAL):
    # Si la foto ya trae transparencia, no hay nada que quitar.
    if img.getchannel("A").getextrema()[0] < 250:
        return img
    ancho, alto = img.size
    px = img.load()
    fondo = bytearray(ancho * alto)

    def blanco(x, y):
        r, g, b, _ = px[x, y]
        return min(r, g, b) >= umbral

    cola = deque()
    for x in range(ancho):
        cola.extend(((x, 0), (x, alto - 1)))
    for y in range(alto):
        cola.extend(((0, y), (ancho - 1, y)))
    while cola:
        x, y = cola.popleft()
        i = y * ancho + x
        if fondo[i] or not blanco(x, y):
            continue
        fondo[i] = 1
        if x > 0: cola.append((x - 1, y))
        if x < ancho - 1: cola.append((x + 1, y))
        if y > 0: cola.append((x, y - 1))
        if y < alto - 1: cola.append((x, y + 1))

    mascara = Image.frombytes("L", (ancho, alto), bytes(0 if f else 255 for f in fondo))
    # Orilla suave: encoge un pixel (quita el halo blanco) y difumina poquito.
    mascara = mascara.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    img.putalpha(mascara)
    return img


def main():
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    origen, nombre = sys.argv[1], sys.argv[2]
    umbral = int(sys.argv[3]) if len(sys.argv) == 4 else UMBRAL
    img = quitar_fondo(agrandar(abrir(origen)), umbral)
    caja = img.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    if caja:
        img = img.crop(caja)
    DESTINO.mkdir(parents=True, exist_ok=True)
    salida = DESTINO / f"{nombre}.png"
    img.save(salida)
    print(f"Lista: {salida.relative_to(RAIZ).as_posix()} ({img.width}x{img.height}, sin fondo blanco)")


if __name__ == "__main__":
    main()
