"""Estado de una producción: en qué etapa va, qué salió bien y qué falló.

Cada carpeta de producción guarda:
  estado.json   -> etapas hechas, con la huella de lo que se usó, para REANUDAR sin repetir trabajo.
  registro.log  -> una línea por evento y el detalle de cada error.

Uso:
    est = Estado(carpeta)
    if est.hecha("render", huella, [carpeta / "anuncio.mp4"]):
        ...  # se salta
    with est.etapa("render", huella):
        ...  # si truena, queda anotado en registro.log y estado.json
"""

import datetime
import hashlib
import json
import traceback
from contextlib import contextmanager
from pathlib import Path

ETAPAS = ["idea", "guion", "direccion", "produccion", "revision", "aprobacion", "publicacion", "analisis"]


def huella(*cosas):
    """Huella corta de textos, dicts o archivos: si cambia, la etapa se repite."""
    h = hashlib.sha256()
    for c in cosas:
        if isinstance(c, Path):
            h.update(c.read_bytes() if c.exists() else b"(no existe)")
        elif isinstance(c, (dict, list)):
            h.update(json.dumps(c, sort_keys=True, ensure_ascii=False).encode())
        else:
            h.update(str(c).encode())
    return h.hexdigest()[:16]


def _ahora():
    return datetime.datetime.now().isoformat(timespec="seconds")


class Estado:
    def __init__(self, carpeta):
        self.carpeta = Path(carpeta)
        self.carpeta.mkdir(parents=True, exist_ok=True)
        self.archivo = self.carpeta / "estado.json"
        self.log = self.carpeta / "registro.log"
        self.datos = {"etapa": "idea", "pasos": {}, "errores": []}
        if self.archivo.exists():
            try:
                self.datos.update(json.loads(self.archivo.read_text(encoding="utf-8")))
            except json.JSONDecodeError:
                self.anotar("estado.json estaba dañado; se empieza de nuevo")

    def guardar(self):
        self.archivo.write_text(json.dumps(self.datos, indent=2, ensure_ascii=False), encoding="utf-8")

    def anotar(self, texto):
        with self.log.open("a", encoding="utf-8") as f:
            f.write(f"{_ahora()}  {texto}\n")

    def mover(self, etapa):
        """Etapa del flujo Idea -> ... -> Análisis (la ve el tablero)."""
        if etapa not in ETAPAS:
            raise ValueError(f"Etapa desconocida: {etapa}")
        self.datos["etapa"] = etapa
        self.guardar()

    def hecha(self, paso, huella_actual, salidas=()):
        """True si el paso ya salió bien con las mismas entradas y sus archivos siguen ahí."""
        p = self.datos["pasos"].get(paso)
        return bool(p and p.get("ok") and p.get("huella") == huella_actual and all(Path(s).exists() for s in salidas))

    @contextmanager
    def etapa(self, paso, huella_actual=""):
        inicio = _ahora()
        self.anotar(f"inicia {paso}")
        try:
            yield
        except BaseException as e:
            detalle = "".join(traceback.format_exception(type(e), e, e.__traceback__))
            self.datos["pasos"][paso] = {"ok": False, "huella": huella_actual, "inicio": inicio, "fin": _ahora()}
            self.datos["errores"].append({"paso": paso, "cuando": _ahora(), "error": f"{type(e).__name__}: {e}"})
            self.guardar()
            self.anotar(f"FALLÓ {paso}: {type(e).__name__}: {e}\n{detalle}")
            raise
        self.datos["pasos"][paso] = {"ok": True, "huella": huella_actual, "inicio": inicio, "fin": _ahora()}
        self.guardar()
        self.anotar(f"terminó {paso}")
