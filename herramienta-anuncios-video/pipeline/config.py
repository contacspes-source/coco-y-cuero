"""Configuración común: rutas, claves de API y utilidades pequeñas."""

import json
import os
import ssl
import urllib.error
import urllib.request
import shutil
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = RAIZ / "fuentes"
MUSICA = RAIZ / "musica"
VIDEOS = RAIZ / "videos"


def carpeta_de_anio(anio):
    """Carpeta de un episodio: "video 0", "video 1dC", "video 15dC"... (el año 0 no lleva dC)."""
    return VIDEOS / (f"video {anio}dC" if int(anio) > 0 else "video 0")

FORMATOS = {
    # nombre: (ancho, alto, proporción para la IA de imágenes)
    "vertical": (1080, 1920, "9:16"),
    "horizontal": (1920, 1080, "16:9"),
}
FPS = 30


def cargar_env():
    """Lee el archivo .env (CLAVE=valor) sin instalar nada extra."""
    archivo = RAIZ / ".env"
    if not archivo.exists():
        return
    for linea in archivo.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#") or "=" not in linea:
            continue
        clave, valor = linea.split("=", 1)
        os.environ.setdefault(clave.strip(), valor.strip().strip('"').strip("'"))


def clave(nombre):
    valor = os.environ.get(nombre, "").strip()
    return valor or None


def cargar_estilo():
    return json.loads((RAIZ / "estilo" / "estilo.json").read_text(encoding="utf-8"))


def revisar_ffmpeg():
    for programa in ("ffmpeg", "ffprobe"):
        if shutil.which(programa) is None:
            raise SystemExit(
                f"No encuentro '{programa}'. Instálalo (en Windows: winget install Gyan.FFmpeg) "
                "y vuelve a abrir la terminal."
            )


def ejecutar(comando):
    """Corre un comando de ffmpeg y muestra el error completo si falla."""
    resultado = subprocess.run(comando, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if resultado.returncode != 0:
        print(" ".join(str(c) for c in comando))
        print(resultado.stderr[-3000:])
        raise SystemExit("ffmpeg falló (arriba está el detalle).")
    return resultado


def duracion(archivo):
    resultado = ejecutar([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(archivo),
    ])
    return float(resultado.stdout.strip())


def _contexto_ssl():
    """Certificados para conectarse por HTTPS (ElevenLabs y Gemini).

    Algunos Python en Windows (por ejemplo el de MSYS2) no traen la lista de
    certificados. Aquí se agregan los de Windows y, si está instalado, los de
    certifi. La verificación nunca se apaga.
    """
    contexto = ssl.create_default_context()
    try:
        import certifi  # opcional
        contexto.load_verify_locations(certifi.where())
    except ImportError:
        pass
    if hasattr(ssl, "enum_certificates"):  # solo existe en Windows
        for almacen in ("ROOT", "CA"):
            try:
                for certificado, codificacion, _ in ssl.enum_certificates(almacen):
                    if codificacion == "x509_asn1":
                        try:
                            contexto.load_verify_locations(cadata=certificado)
                        except ssl.SSLError:
                            pass
            except (OSError, PermissionError):
                pass
    return contexto


_CONTEXTO = None


def abrir_url(peticion, timeout=180):
    """urlopen con certificados, y un mensaje claro si faltan."""
    global _CONTEXTO
    if _CONTEXTO is None:
        _CONTEXTO = _contexto_ssl()
    try:
        return urllib.request.urlopen(peticion, timeout=timeout, context=_CONTEXTO)
    except urllib.error.URLError as error:
        if isinstance(getattr(error, "reason", None), ssl.SSLCertVerificationError):
            raise SystemExit(
                "Tu Python no encuentra los certificados de seguridad para conectarse por internet.\n"
                "Solución más fácil: instala el Python oficial con  winget install Python.Python.3.12\n"
                "y corre el generador con  py generar.py ...  en vez de  python generar.py ...\n"
                "(Si usas el Python de MSYS2:  pacman -S mingw-w64-ucrt-x86_64-ca-certificates)"
            )
        raise
