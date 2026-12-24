"""Publica un anuncio como Reel en Facebook e Instagram al mismo tiempo (API oficial de Meta).

Uso:
    py publicar_meta.py "anuncios/2026-12 familia hawas"              # ENSAYO: solo dice qué haría
    py publicar_meta.py "anuncios/2026-12 familia hawas" --si-publicar # publica de verdad

Lee publicar.json (lo hace producir.py) y estas claves de .env (nunca las subas a ningún lado):
    META_PAGE_ID       el número de tu página de Facebook
    META_IG_ID         el número de tu cuenta de Instagram profesional (conectada a la página)
    META_PAGE_TOKEN    token de la página con permisos: pages_manage_posts, pages_read_engagement,
                       publish_video, instagram_basic, instagram_content_publish
    META_API_VERSION   opcional, por ejemplo v25.0

Cómo conseguirlas: mira docs/meta.md.
Meta pone un límite de publicaciones por API al día (de sobra para un negocio).
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent


def cargar_env():
    env = RAIZ / ".env"
    if env.exists():
        for linea in env.read_text(encoding="utf-8").splitlines():
            linea = linea.strip()
            if linea and not linea.startswith("#") and "=" in linea:
                k, v = linea.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"'))


def pedir(metodo, url, datos=None, cuerpo=None, cabeceras=None):
    if datos is not None:
        cuerpo = urllib.parse.urlencode(datos).encode()
    req = urllib.request.Request(url, data=cuerpo, method=metodo, headers=cabeceras or {})
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        detalle = e.read().decode(errors="replace")
        raise SystemExit(f"Meta respondió {e.code}: {detalle[:500]}")


def subir_bytes(url_subida, token, video):
    datos = video.read_bytes()
    return pedir("POST", url_subida, cuerpo=datos, cabeceras={
        "Authorization": f"OAuth {token}", "offset": "0", "file_size": str(len(datos))})


def publicar_facebook(api, pagina, token, video, texto):
    inicio = pedir("POST", f"{api}/{pagina}/video_reels", {"upload_phase": "start", "access_token": token})
    video_id = inicio["video_id"]
    subir_bytes(inicio["upload_url"], token, video)
    pedir("POST", f"{api}/{pagina}/video_reels", {"upload_phase": "finish", "video_id": video_id,
          "video_state": "PUBLISHED", "description": texto, "access_token": token})
    return video_id


def publicar_instagram(api, ig, token, video, texto):
    contenedor = pedir("POST", f"{api}/{ig}/media", {"media_type": "REELS", "upload_type": "resumable",
                       "caption": texto, "share_to_feed": "true", "access_token": token})
    subir_bytes(contenedor["uri"], token, video)
    cid = contenedor["id"]
    for _ in range(60):  # Instagram procesa el video; esperamos hasta ~10 min
        estado = pedir("GET", f"{api}/{cid}?fields=status_code,status&access_token={token}")
        if estado.get("status_code") == "FINISHED":
            break
        if estado.get("status_code") == "ERROR":
            raise SystemExit(f"Instagram no aceptó el video: {estado.get('status')}")
        time.sleep(10)
    else:
        raise SystemExit("Instagram tardó demasiado en procesar el video. Intenta de nuevo más tarde.")
    return pedir("POST", f"{api}/{ig}/media_publish", {"creation_id": cid, "access_token": token})["id"]


def main():
    p = argparse.ArgumentParser(description="Publica un anuncio en Facebook e Instagram")
    p.add_argument("carpeta", help="carpeta del anuncio (la que tiene publicar.json)")
    p.add_argument("--si-publicar", action="store_true", help="publica de verdad (sin esto solo es ensayo)")
    p.add_argument("--solo", choices=["facebook", "instagram"], help="publicar solo en una de las dos")
    a = p.parse_args()

    carpeta = RAIZ / a.carpeta
    paquete = json.loads((carpeta / "publicar.json").read_text(encoding="utf-8"))
    video = RAIZ / paquete["video"]
    destinos = [a.solo] if a.solo else ["facebook", "instagram"]

    print(f"Video: {video.name} ({video.stat().st_size / 1e6:.1f} MB, {paquete['duracion_s']} s)")
    for d in destinos:
        print(f"\n--- {d} ---\n{paquete['textos'][d]}")
    if not a.si_publicar:
        print("\nENSAYO: no se publicó nada. Para publicar agrega --si-publicar")
        return

    cargar_env()
    faltan = [k for k in ("META_PAGE_ID", "META_IG_ID", "META_PAGE_TOKEN") if not os.environ.get(k)]
    if faltan:
        raise SystemExit(f"Faltan en .env: {', '.join(faltan)}. Mira docs/meta.md.")
    api = f"https://graph.facebook.com/{os.environ.get('META_API_VERSION', 'v25.0')}"
    token = os.environ["META_PAGE_TOKEN"]
    if "facebook" in destinos:
        print("\nSubiendo a Facebook...")
        print("Facebook listo, video", publicar_facebook(api, os.environ["META_PAGE_ID"], token, video, paquete["textos"]["facebook"]))
    if "instagram" in destinos:
        print("Subiendo a Instagram...")
        print("Instagram listo, publicación", publicar_instagram(api, os.environ["META_IG_ID"], token, video, paquete["textos"]["instagram"]))
    print("\nRecuerda: en cada publicación activa la etiqueta de contenido con IA si Meta te lo pide.")


if __name__ == "__main__":
    sys.exit(main())
