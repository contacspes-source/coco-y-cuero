"""Estudio creativo de Coco & Cuero: la interfaz en el navegador.

    py estudio/servidor.py            # abre http://127.0.0.1:8765

Solo escucha en tu computadora (127.0.0.1): nadie de afuera puede entrar. No necesita instalar nada.
Los botones corren los mismos programas de siempre (planear.py, producir, qc.py, versiones.py, analitica.py)
y guardan su salida en estudio/trabajos/<id>.log. Nunca publica en redes: eso sigue siendo manual o con
publicar_meta.py y tu permiso.
"""

import json
import mimetypes
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
from pipeline.config import cargar_env, clave  # noqa: E402
from pipeline.estado import ETAPAS, Estado  # noqa: E402

ESTUDIO = RAIZ / "estudio"
TRABAJOS = ESTUDIO / "trabajos"
PUERTO = 8765
PERMITIDAS = ("anuncios", "producciones", "remotion/public/productos", "musica", "efectos", "fuentes", "resultados")
TRABAJOS_VIVOS = {}


def jl(ruta, defecto=None):
    try:
        return json.loads(Path(ruta).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return defecto


def rel(p):
    return str(Path(p).relative_to(RAIZ)).replace("\\", "/")


def producciones():
    lista = []
    for base in ("producciones", "anuncios"):
        for c in sorted((RAIZ / base).glob("*"), reverse=True):
            if not (c / "anuncio.json").exists():
                continue
            guion = jl(c / "anuncio.json", {})
            est = jl(c / "estado.json", {}) or {}
            ficha = jl(c / "ficha.json")
            qc = jl(c / "qc.json")
            versiones = jl(c / "versiones" / "versiones.json")
            props = jl(c / "_trabajo_anuncio" / "props.json")
            etapa = est.get("etapa") or ("produccion" if (c / "anuncio.mp4").exists() else "guion")
            if etapa == "idea" and (c / "anuncio.mp4").exists():
                etapa = "revision"
            lista.append({
                "id": rel(c), "nombre": c.name, "tipo": "plan" if ficha else "familia", "titulo": guion.get("titulo", c.name),
                "etapa": etapa, "indice": ETAPAS.index(etapa) if etapa in ETAPAS else 0,
                "ficha": ficha, "qc": qc, "versiones": versiones, "aprobado": est.get("aprobado"),
                "errores": est.get("errores", [])[-3:],
                "duracion": round(props["duracion"], 1) if props else None,
                "video": rel(c / "anuncio_para_chat.mp4") if (c / "anuncio_para_chat.mp4").exists() else (rel(c / "anuncio.mp4") if (c / "anuncio.mp4").exists() else None),
                "portada": rel(c / "portada_clara.png") if (c / "portada_clara.png").exists() else None,
                "tomas": [{"escena": t.get("escena"), "voz": t.get("voz") or "", "rol": t.get("_rol", "")} for t in guion.get("tomas", [])],
                "publicar": jl(c / "publicar.json"),
            })
    return lista


def biblioteca():
    escenas = []
    idx = (RAIZ / "remotion/src/escenas/index.tsx").read_text(encoding="utf-8")
    import re
    for nombre in re.findall(r"^\s+(\w+):\s*\w+,?$", idx, re.M):
        escenas.append(nombre)
    musica = [{"tono": p.parent.name, "nombre": p.stem, "ruta": rel(p)} for p in sorted((RAIZ / "musica").glob("*/*.mp3"))]
    efectos = [{"nombre": p.stem, "ruta": rel(p)} for p in sorted((RAIZ / "efectos").glob("*.mp3")) if p.stem != "whoosh"]
    perfumes = []
    for f in sorted((RAIZ / "datos/perfumes").glob("*.json"), key=lambda x: int(x.stem)):
        d = jl(f, {})
        perfumes.append({"id": d.get("id"), "nombre": d.get("nombre") or d.get("nombre_catalogo"), "marca": d.get("marca"),
                         "concentracion": d.get("concentracion"), "verificado": d.get("verificado"), "color": d.get("color"),
                         "foto": f"remotion/public/productos/{d['foto']}.png" if d.get("foto") else None,
                         "notas": d.get("notas_completas") or d.get("nombres_notas") or []})
    return {"escenas": escenas, "musica": musica, "efectos": efectos, "perfumes": perfumes,
            "formatos": jl(ESTUDIO / "formatos.json", {}), "guionistas": jl(ESTUDIO / "guionistas.json", {}),
            "ctas": jl(ESTUDIO / "ctas.json", {}), "plataformas": jl(ESTUDIO / "plataformas.json", {})}


def analitica():
    rep = RAIZ / "resultados" / "reporte.md"
    return {"aprendizaje": jl(ESTUDIO / "aprendizaje.json"), "reporte": rep.read_text(encoding="utf-8") if rep.exists() else None,
            "publicaciones": (RAIZ / "resultados" / "publicaciones.csv").exists()}


def configuracion():
    cargar_env()
    return {"claves": {"ElevenLabs (voz)": bool(clave("ELEVENLABS_API_KEY")), "Gemini (fondos con IA)": bool(clave("GEMINI_API_KEY")),
                       "Meta (publicar y métricas)": bool(clave("META_PAGE_TOKEN"))},
            "carpeta": str(RAIZ), "python": sys.version.split()[0]}


def lanzar(accion, datos):
    py = sys.executable
    c = datos.get("carpeta", "")
    if c and not (RAIZ / c / "anuncio.json").exists():
        raise ValueError("Esa producción no existe.")
    if accion == "planear":
        ids = [str(int(x)) for x in datos.get("perfumes", [])]
        if not ids:
            raise ValueError("Elige al menos un perfume.")
        cmd = [py, "estudio/planear.py", "--perfume", *ids, "--objetivo", datos.get("objetivo", "A")]
        for k in ("formato", "guionista"):
            if datos.get(k):
                cmd += [f"--{k}", datos[k]]
    elif accion == "producir":
        cmd = [py, "-c", "import sys,json;from pathlib import Path;sys.path.insert(0,'.');from producir import render_y_copias;"
               "from pipeline.estado import Estado;c=Path(sys.argv[1]);render_y_copias(c/'anuncio.json',c,Estado(c),sys.argv[2]=='1',False)",
               str(RAIZ / c), "1" if datos.get("prueba") else "0"]
    elif accion == "qc":
        cmd = [py, "qc.py", c]
    elif accion == "versiones":
        cmd = [py, "versiones.py", c]
    elif accion == "aprender":
        cmd = [py, "resultados/analitica.py", "aprender"]
    elif accion == "registrar":
        cmd = [py, "resultados/analitica.py", "registrar", c, "--plataforma", datos["plataforma"]]
        for k, v in (datos.get("metricas") or {}).items():
            if v not in ("", None):
                cmd += [f"--{k.replace('_', '-')}", str(float(v))]
    elif accion == "aprobar":
        est = Estado(RAIZ / c)
        qc = jl(RAIZ / c / "qc.json")
        if not qc or not qc.get("aprobado_qc"):
            raise ValueError("Primero tiene que pasar el control de calidad sin errores críticos (y no ser prueba).")
        est.datos["aprobado"] = time.strftime("%Y-%m-%d %H:%M")
        est.mover("aprobacion")
        est.anotar("Aprobado por Jorge desde el estudio")
        return {"ok": True, "mensaje": "Aprobado. Ya puedes publicarlo."}
    elif accion == "publicado":
        est = Estado(RAIZ / c)
        est.datos.setdefault("publicado", []).append({"plataforma": datos.get("plataforma"), "fecha": time.strftime("%Y-%m-%d")})
        est.mover("publicacion")
        return {"ok": True, "mensaje": "Marcado como publicado."}
    else:
        raise ValueError("Acción desconocida.")
    TRABAJOS.mkdir(exist_ok=True)
    tid = time.strftime("%Y%m%d-%H%M%S") + f"-{accion}"
    log = TRABAJOS / f"{tid}.log"
    f = log.open("w", encoding="utf-8")
    proc = subprocess.Popen(cmd, cwd=RAIZ, stdout=f, stderr=subprocess.STDOUT, env={**__import__("os").environ, "PYTHONIOENCODING": "utf-8"})
    TRABAJOS_VIVOS[tid] = {"proc": proc, "accion": accion, "carpeta": c, "inicio": time.time(), "archivo": f}
    return {"ok": True, "trabajo": tid}


def trabajos():
    salida = []
    for log in sorted(TRABAJOS.glob("*.log"), reverse=True)[:15] if TRABAJOS.exists() else []:
        tid = log.stem
        vivo = TRABAJOS_VIVOS.get(tid)
        estado = "corriendo" if vivo and vivo["proc"].poll() is None else ("listo" if not vivo or vivo["proc"].returncode == 0 else "falló")
        if vivo and vivo["proc"].poll() is not None and not vivo["archivo"].closed:
            vivo["archivo"].close()
        texto = log.read_text(encoding="utf-8", errors="replace")
        salida.append({"id": tid, "estado": estado, "accion": tid.split("-", 2)[-1], "carpeta": vivo["carpeta"] if vivo else "",
                       "ultimas": texto.strip().splitlines()[-12:]})
    return salida


class Manejador(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def enviar(self, cuerpo, tipo="application/json; charset=utf-8", codigo=200):
        datos = cuerpo if isinstance(cuerpo, bytes) else json.dumps(cuerpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(datos)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(datos)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        rutas = {"/api/producciones": producciones, "/api/biblioteca": biblioteca, "/api/analitica": analitica,
                 "/api/configuracion": configuracion, "/api/trabajos": trabajos}
        if u.path in ("/", "/index.html"):
            return self.enviar((ESTUDIO / "interfaz.html").read_bytes(), "text/html; charset=utf-8")
        if u.path in rutas:
            return self.enviar(rutas[u.path]())
        if u.path == "/archivo":
            ruta = urllib.parse.parse_qs(u.query).get("ruta", [""])[0]
            destino = (RAIZ / ruta).resolve()
            if not any(destino.is_relative_to((RAIZ / p).resolve()) for p in PERMITIDAS) or destino.name == ".env" or not destino.is_file():
                return self.enviar({"error": "No encontrado"}, codigo=404)
            return self.enviar(destino.read_bytes(), mimetypes.guess_type(destino.name)[0] or "application/octet-stream")
        self.enviar({"error": "No encontrado"}, codigo=404)

    def do_POST(self):
        if self.path != "/api/accion" or self.headers.get("Origin", f"http://127.0.0.1:{PUERTO}") not in (f"http://127.0.0.1:{PUERTO}", f"http://localhost:{PUERTO}"):
            return self.enviar({"error": "No permitido"}, codigo=403)
        try:
            datos = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            self.enviar(lanzar(datos.get("accion"), datos))
        except (ValueError, KeyError) as e:
            self.enviar({"ok": False, "error": str(e)}, codigo=400)


def main():
    servidor = ThreadingHTTPServer(("127.0.0.1", PUERTO), Manejador)
    url = f"http://127.0.0.1:{PUERTO}"
    print(f"Estudio abierto en {url}  (Ctrl+C para cerrar)")
    if "--sin-navegador" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
