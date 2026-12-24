"""Analítica y aprendizaje: qué contenido trae AUDIENCIA y qué contenido trae CLIENTES (no es lo mismo).

Registrar los números de una publicación (de las estadísticas de Instagram, Facebook o TikTok):
    py resultados/analitica.py registrar "producciones/2026-12-24 batalla hawas" --plataforma instagram_reels ^
        --reproducciones 1800 --retencion 42 --finalizacion 18 --tiempo 9.5 --compartidos 12 --guardados 30 ^
        --comentarios 8 --visitas-perfil 40 --seguidores 9 --clics 15 --conversaciones 3 --pedidos 1

Aprender (genera estudio/aprendizaje.json, que usa planear.py, y resultados/reporte.md):
    py resultados/analitica.py aprender

Todo se guarda en resultados/publicaciones.csv (se abre en Excel). Una fila por publicación y plataforma.
"""

import argparse
import csv
import datetime
import json
import sys
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
from pipeline.estado import Estado  # noqa: E402

CSV = RAIZ / "resultados" / "publicaciones.csv"
APRENDIZAJE = RAIZ / "estudio" / "aprendizaje.json"
REPORTE = RAIZ / "resultados" / "reporte.md"
METRICAS = ["reproducciones", "retencion", "tiempo", "finalizacion", "compartidos", "guardados", "comentarios",
            "visitas_perfil", "seguidores", "clics", "conversaciones", "pedidos"]
COLUMNAS = ["fecha", "carpeta", "plataforma", "formato", "funcion", "gancho_tipo", "gancho", "guionista", "perfumes",
            "duracion", *METRICAS]
MINIMO = 2  # publicaciones por grupo antes de confiar en un promedio


def leer(csv_ruta=CSV):
    if not csv_ruta.exists():
        return []
    with csv_ruta.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def registrar(carpeta, plataforma, metricas, csv_ruta=CSV, fecha=None):
    carpeta = Path(carpeta) if Path(carpeta).is_absolute() else RAIZ / carpeta
    ficha = json.loads((carpeta / "ficha.json").read_text(encoding="utf-8")) if (carpeta / "ficha.json").exists() else {}
    props = carpeta / "_trabajo_anuncio" / "props.json"
    fila = {
        "fecha": fecha or datetime.date.today().isoformat(),
        "carpeta": str(carpeta.relative_to(RAIZ)) if carpeta.is_relative_to(RAIZ) else str(carpeta),
        "plataforma": plataforma,
        "formato": ficha.get("formato", "familia"),
        "funcion": ficha.get("funcion", "D"),
        "gancho_tipo": (ficha.get("gancho") or {}).get("tipo", ""),
        "gancho": (ficha.get("gancho") or {}).get("texto", ""),
        "guionista": (ficha.get("voz") or {}).get("guionista", ""),
        "perfumes": " + ".join(p["nombre"] for p in ficha.get("perfume", [])) or carpeta.name,
        "duracion": round(json.loads(props.read_text(encoding="utf-8"))["duracion"], 1) if props.exists() else "",
        **{m: metricas.get(m, "") for m in METRICAS},
    }
    nuevo = not csv_ruta.exists()
    csv_ruta.parent.mkdir(parents=True, exist_ok=True)
    with csv_ruta.open("a", encoding="utf-8-sig" if nuevo else "utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNAS)
        if nuevo:
            w.writeheader()
        w.writerow(fila)
    if (carpeta / "anuncio.json").exists():
        Estado(carpeta).mover("analisis")
    return fila


def num(fila, k):
    try:
        return float(fila.get(k) or 0)
    except ValueError:
        return 0.0


def tasas(fila):
    """Dos calificaciones por publicación, por cada 1,000 reproducciones (así se comparan videos chicos y grandes)."""
    v = max(num(fila, "reproducciones"), 1)
    mil = 1000 / v
    audiencia = (num(fila, "retencion") * 0.5 + num(fila, "finalizacion") * 0.5            # ¿lo vieron?
                 + (num(fila, "compartidos") * 3 + num(fila, "guardados") * 2 + num(fila, "comentarios")) * mil * 0.5
                 + num(fila, "seguidores") * mil * 2)                                       # ¿los atrajo?
    clientes = (num(fila, "clics") + num(fila, "visitas_perfil") * 0.3
                + num(fila, "conversaciones") * 5 + num(fila, "pedidos") * 20) * mil       # ¿compraron o preguntaron?
    return audiencia, clientes


def aprender(filas):
    grupos = {"formatos": "formato", "ganchos": "gancho_tipo", "guionistas": "guionista", "funciones": "funcion", "plataformas": "plataforma"}
    res = {"audiencia": {}, "clientes": {}, "detalle": {}, "publicaciones": len(filas),
           "actualizado": datetime.date.today().isoformat()}
    for nombre, col in grupos.items():
        acum = defaultdict(lambda: [0, 0.0, 0.0, 0.0])
        for f in filas:
            clave = f.get(col) or "(sin dato)"
            a, c = tasas(f)
            acum[clave][0] += 1
            acum[clave][1] += a
            acum[clave][2] += c
            acum[clave][3] += num(f, "reproducciones")
        prom = {k: (n, a / n, c / n, vis) for k, (n, a, c, vis) in acum.items()}
        confiables = {k: v for k, v in prom.items() if v[0] >= MINIMO}
        max_a = max((v[1] for v in confiables.values()), default=0) or 1
        max_c = max((v[2] for v in confiables.values()), default=0) or 1
        res["audiencia"][nombre] = {k: round(v[1] / max_a, 3) for k, v in confiables.items()}
        res["clientes"][nombre] = {k: round(v[2] / max_c, 3) for k, v in confiables.items()}
        res["detalle"][nombre] = {k: {"publicaciones": v[0], "reproducciones": int(v[3]), "audiencia": round(v[1], 1),
                                      "clientes": round(v[2], 2)} for k, v in prom.items()}
    return res


def reporte(res):
    l = [f"# Qué está funcionando ({res['actualizado']})", "",
         f"Basado en {res['publicaciones']} publicaciones. Cada grupo necesita al menos {MINIMO} para contar.",
         "", "**Audiencia** = la vieron, la compartieron, la guardaron, te siguieron. "
         "**Clientes** = clics, mensajes y pedidos por cada 1,000 reproducciones. "
         "Muchas vistas NO significan ventas: por eso van separadas.", ""]
    titulos = {"formatos": "Formatos", "ganchos": "Tipos de gancho", "guionistas": "Guionistas", "funciones": "Funciones (A-F)", "plataformas": "Plataformas"}
    for g, t in titulos.items():
        d = res["detalle"].get(g, {})
        if not d:
            continue
        l += [f"## {t}", "", "| | Publicaciones | Reproducciones | Audiencia | Clientes |", "|---|---|---|---|---|"]
        for k, v in sorted(d.items(), key=lambda x: -x[1]["clientes"]):
            nota = "" if v["publicaciones"] >= MINIMO else " (pocos datos)"
            l.append(f"| {k}{nota} | {v['publicaciones']} | {v['reproducciones']:,} | {v['audiencia']} | {v['clientes']} |")
        l.append("")
    for tipo, txt in (("audiencia", "para crecer"), ("clientes", "para vender")):
        f = res[tipo].get("formatos", {})
        if f:
            mejor = max(f, key=f.get)
            l.append(f"- Mejor formato {txt}: **{mejor}**.")
    if not any(res["audiencia"].get("formatos", {}).values()):
        l.append("- Aún no hay suficientes datos para recomendar; registra al menos 2 publicaciones por formato.")
    return "\n".join(l) + "\n"


def main():
    ap = argparse.ArgumentParser(description="Analítica de publicaciones")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("registrar")
    r.add_argument("carpeta")
    r.add_argument("--plataforma", required=True, choices=["instagram_reels", "instagram_stories", "facebook_reels", "tiktok", "youtube_shorts"])
    r.add_argument("--fecha")
    for m in METRICAS:
        r.add_argument("--" + m.replace("_", "-"), dest=m, type=float, default=None)
    r.add_argument("--csv", default=str(CSV))
    a2 = sub.add_parser("aprender")
    a2.add_argument("--csv", default=str(CSV))
    a2.add_argument("--salida", default=str(APRENDIZAJE))
    a = ap.parse_args()
    if a.cmd == "registrar":
        met = {m: getattr(a, m) for m in METRICAS if getattr(a, m) is not None}
        fila = registrar(a.carpeta, a.plataforma, met, Path(a.csv), a.fecha)
        print(f"Registrado: {fila['perfumes']} en {fila['plataforma']} ({fila['formato']}, función {fila['funcion']})")
    else:
        filas = leer(Path(a.csv))
        res = aprender(filas)
        Path(a.salida).write_text(json.dumps(res, indent=2, ensure_ascii=False), encoding="utf-8")
        md = reporte(res)
        (Path(a.csv).parent / "reporte.md").write_text(md, encoding="utf-8")
        print(md)


if __name__ == "__main__":
    main()
