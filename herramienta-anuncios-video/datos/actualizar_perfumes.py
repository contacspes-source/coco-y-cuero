"""Crea o actualiza datos/perfumes/<id>.json: la ficha de DATOS de cada perfume (no el guion).

    py datos/actualizar_perfumes.py            # todos los perfumes que aparecen en familias/*.json
    py datos/actualizar_perfumes.py 12 40      # solo esos ids

De dónde sale cada cosa:
  - Del catálogo de cocoycuero.com: marca, nombre, concentración, género, categoría y acordes con su fuerza.
  - De familias/*.json (lo que ya se usó en videos): color, foto, notas con ícono y su nombre, momento y emoji.
  - "fuentes" y "verificado": por defecto solo el catálogo. Si confirmas las notas en la página de la marca
    o en Fragrantica, agrega la url a "fuentes" y pon "verificado": true. El control de calidad avisa
    cuando un guion cita algo que no está en la ficha.
Si la ficha ya existe, se conservan "fuentes", "verificado", "historia" y "datos_extra" que hayas escrito a mano.
"""

import json
import sys
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
from pipeline.config import abrir_url  # noqa: E402  (certificados de Windows)

DESTINO = RAIZ / "datos" / "perfumes"
CATALOGO = "https://www.cocoycuero.com/api/catalogo"
A_MANO = ("fuentes", "verificado", "verificado_nota", "notas_completas", "historia", "datos_extra", "perfumista", "anio_lanzamiento")
VISUAL = ("nombre", "foto", "color", "etiqueta", "notas", "nombres_notas", "momento", "emoji", "mundo", "lado")


def leer_catalogo():
    pedido = urllib.request.Request(CATALOGO, headers={"User-Agent": "coco-y-cuero-anuncios"})
    with abrir_url(pedido, timeout=30) as r:
        datos = json.loads(r.read())
    return {p["id"]: p for p in (datos if isinstance(datos, list) else datos.get("perfumes", []))}


def de_familias():
    vistos = {}
    for f in sorted((RAIZ / "familias").glob("*.json")):
        fam = json.loads(f.read_text(encoding="utf-8"))
        for p in fam.get("perfumes", []):
            vistos.setdefault(p["id"], {"familia_coco": fam.get("clave"), **{k: p[k] for k in VISUAL if k in p}})
    return vistos


def ficha(pid, cat, visual):
    c = cat.get(pid)
    if not c:
        print(f"  ! {pid} ya no está en el catálogo; se deja la ficha como estaba")
        return None
    acordes = [{"nota": n["nota"], "familia": n.get("familia"), "fuerza": n.get("fuerza")} for n in c.get("notas") or []]
    acordes.sort(key=lambda n: -(n["fuerza"] or 0))
    return {
        "id": pid,
        "marca": c.get("marca"),
        "nombre_catalogo": c.get("nombre"),
        "concentracion": c.get("tipo"),
        "genero": c.get("genero"),
        "categoria": c.get("categoria"),
        "acordes_catalogo": acordes,
        "familia_olfativa": acordes[0]["familia"] if acordes else None,
        **visual,
        "fuentes": ["catálogo cocoycuero.com"],
        "verificado": False,
    }


def main():
    DESTINO.mkdir(parents=True, exist_ok=True)
    cat = leer_catalogo()
    visuales = de_familias()
    ids = [int(x) for x in sys.argv[1:]] or sorted(visuales)
    for pid in ids:
        nueva = ficha(pid, cat, visuales.get(pid, {}))
        if not nueva:
            continue
        ruta = DESTINO / f"{pid}.json"
        if ruta.exists():
            vieja = json.loads(ruta.read_text(encoding="utf-8"))
            nueva.update({k: vieja[k] for k in A_MANO if k in vieja})
        ruta.write_text(json.dumps(nueva, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"  {pid}: {nueva['marca']} {nueva['nombre_catalogo']} ({nueva['concentracion']})")
    print(f"Listo: {len(ids)} fichas en {DESTINO.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
