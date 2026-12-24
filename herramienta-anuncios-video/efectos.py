"""Crea y revisa la biblioteca de efectos de sonido (carpeta efectos/).

Uso:
    python efectos.py                         # lista qué efectos hay y cuáles faltan
    python efectos.py --basicos               # crea gratis los efectos "basico" con ffmpeg
    python efectos.py --elevenlabs            # crea con ElevenLabs los que falten (pide confirmar)
    python efectos.py --elevenlabs espadas    # solo esos

Cada efecto se crea UNA sola vez y se guarda: los videos lo reusan sin volver a gastar.
"""

import argparse
import json
import sys
import urllib.error
import urllib.request

from pipeline.audio import EFECTOS, buscar_efecto, cargar_catalogo
from pipeline.config import abrir_url, cargar_env, clave, ejecutar, revisar_ffmpeg

URL_SFX = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"

# Recetas de ffmpeg para los efectos gratis (sonidos sintetizados, sin derechos de nadie).
# Los de ambiente duran justo un número entero de ciclos, así el bucle no da saltos.
BASICOS = {
    "viento": (20, ["-f", "lavfi", "-i", "anoisesrc=color=brown:amplitude=0.6:seed=7"],
               "lowpass=f=700,highpass=f=60,volume='0.55+0.45*sin(2*PI*t/10)':eval=frame,volume=2.2"),
    "lluvia": (20, ["-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.5:seed=3"],
               "highpass=f=900,lowpass=f=9000,volume='0.85+0.15*sin(2*PI*t/5)':eval=frame,volume=1.4"),
    "dron": (20, ["-f", "lavfi", "-i",
                  "aevalsrc='0.30*sin(2*PI*55*t)+0.25*sin(2*PI*55.5*t)+0.15*sin(2*PI*82.5*t)"
                  "+0.08*sin(2*PI*110.3*t)':s=44100"],
             "volume='0.75+0.25*sin(2*PI*t/10)':eval=frame,lowpass=f=400"),
    "latido": (8, ["-f", "lavfi", "-i",
                   "aevalsrc='0.9*sin(2*PI*48*t)*exp(-14*mod(t,1))"
                   "+0.7*sin(2*PI*44*t)*exp(-14*(mod(t,1)-0.28))*gte(mod(t,1),0.28)':s=44100"],
               "lowpass=f=180,volume=1.6"),
    "reloj": (8, ["-f", "lavfi", "-i",
                  "aevalsrc='0.8*sin(2*PI*2800*t)*exp(-300*mod(t,1))"
                  "+0.6*sin(2*PI*2200*t)*exp(-300*(mod(t,1)-0.5))*gte(mod(t,1),0.5)':s=44100"],
              "highpass=f=800"),
    "impacto": (4, ["-f", "lavfi", "-i",
                    "aevalsrc='0.9*sin(2*PI*(38+70*exp(-6*t))*t)*exp(-1.6*t)':s=44100",
                    "-f", "lavfi", "-i", "anoisesrc=color=brown:amplitude=0.8:seed=11"],
                "[1:a]lowpass=f=300,volume='exp(-5*t)':eval=frame[r];[0:a][r]amix=inputs=2:normalize=0,"
                "aecho=0.6:0.5:120|260:0.35|0.2,volume=1.3"),
    "whoosh": (1.6, ["-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.9:seed=5"],
               "highpass=f=500,lowpass=f=6000,volume='pow(sin(PI*min(t/1.4,1)),4)':eval=frame,volume=1.8"),
    "campana": (7, ["-f", "lavfi", "-i",
                    "aevalsrc='(0.5*sin(2*PI*196*t)+0.35*sin(2*PI*392.6*t)+0.25*sin(2*PI*470*t)"
                    "+0.15*sin(2*PI*588*t)+0.1*sin(2*PI*823*t))*exp(-0.9*t)*(1-exp(-200*t))':s=44100"],
                "aecho=0.7:0.6:180|400:0.3|0.18"),
}


def listar():
    catalogo = cargar_catalogo()
    print(f"{'efecto':<11} {'tipo':<9} {'origen':<11} estado")
    for nombre, info in catalogo.items():
        archivo = buscar_efecto(nombre)
        estado = f"listo ({archivo.relative_to(EFECTOS).as_posix()})" if archivo else "FALTA"
        print(f"{nombre:<11} {info.get('tipo', ''):<9} {info.get('origen', ''):<11} {estado}")
    print("\nLos 'basico' se crean gratis con:  python efectos.py --basicos")
    print("Los demás: descárgalos (ver efectos/LEEME.md) o  python efectos.py --elevenlabs")


def _medir(archivo):
    salida = ejecutar(["ffmpeg", "-hide_banner", "-i", str(archivo), "-af", "volumedetect", "-f", "null", "-"]).stderr
    media = float(salida.split("mean_volume:")[1].split("dB")[0])
    pico = float(salida.split("max_volume:")[1].split("dB")[0])
    return media, pico


def _nivelar(archivo, ambiente):
    """Deja todos los básicos a un volumen parecido: así el 'volumen' del catálogo significa lo mismo."""
    media, pico = _medir(archivo)
    ganancia = (-20 - media) if ambiente else (-1 - pico)
    ganancia = min(ganancia, -1 - pico)  # nunca satura
    temporal = archivo.with_name(archivo.stem + "_tmp.mp3")
    ejecutar(["ffmpeg", "-y", "-v", "error", "-i", str(archivo), "-af", f"volume={ganancia:.2f}dB",
              "-c:a", "libmp3lame", "-b:a", "128k", str(temporal)])
    temporal.replace(archivo)


def crear_basicos(forzar):
    for nombre, (segundos, entradas, filtro) in BASICOS.items():
        destino = EFECTOS / f"{nombre}.mp3"
        if destino.exists() and not forzar:
            print(f"  {nombre}: ya existe")
            continue
        es_grafo = "[" in filtro
        args = ["-filter_complex", filtro] if es_grafo else ["-af", filtro]
        ejecutar(["ffmpeg", "-y", "-v", "error", *entradas, *args, "-t", str(segundos),
                  "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", str(destino)])
        _nivelar(destino, ambiente=segundos >= 8)
        print(f"  {nombre}: creado ({segundos} s)")


def crear_elevenlabs(nombres, sin_preguntar):
    if not clave("ELEVENLABS_API_KEY"):
        raise SystemExit("Falta ELEVENLABS_API_KEY en .env")
    catalogo = cargar_catalogo()
    elegidos = nombres or [n for n, i in catalogo.items() if i.get("origen") == "elevenlabs"]
    pendientes = [n for n in elegidos if n in catalogo and buscar_efecto(n) is None]
    desconocidos = [n for n in elegidos if n not in catalogo]
    if desconocidos:
        print(f"No están en efectos/catalogo.json: {', '.join(desconocidos)}")
    if not pendientes:
        print("No falta ningún efecto.")
        return
    segundos = sum(float(catalogo[n].get("duracion", 5)) for n in pendientes)
    print(f"Voy a crear {len(pendientes)} efectos ({segundos:.0f} s de sonido en total): {', '.join(pendientes)}")
    print("ElevenLabs cobra créditos por cada segundo. Revisa tu saldo en elevenlabs.io > tu perfil > Subscription.")
    if not sin_preguntar and input("¿Sigo? (s/n) ").strip().lower() not in ("s", "si", "sí", "y"):
        print("Cancelado.")
        return
    for nombre in pendientes:
        info = catalogo[nombre]
        cuerpo = {
            "text": info["prompt"],
            "duration_seconds": float(info.get("duracion", 5)),
            "prompt_influence": 0.5,
            "loop": info.get("tipo") == "ambiente",
        }
        peticion = urllib.request.Request(
            URL_SFX, data=json.dumps(cuerpo).encode("utf-8"),
            headers={"Content-Type": "application/json", "xi-api-key": clave("ELEVENLABS_API_KEY")},
        )
        try:
            with abrir_url(peticion) as respuesta:
                (EFECTOS / f"{nombre}.mp3").write_bytes(respuesta.read())
        except urllib.error.HTTPError as error:
            raise SystemExit(f"ElevenLabs respondió {error.code}: {error.read().decode('utf-8', 'replace')[:600]}")
        print(f"  {nombre}: creado")


def main():
    parser = argparse.ArgumentParser(description="Biblioteca de efectos de sonido del canal")
    parser.add_argument("nombres", nargs="*", help="efectos a crear (por defecto, todos los que falten)")
    parser.add_argument("--basicos", action="store_true", help="crea gratis los efectos sintetizados")
    parser.add_argument("--elevenlabs", action="store_true", help="crea con ElevenLabs los efectos que falten")
    parser.add_argument("--forzar", action="store_true", help="vuelve a crear los básicos aunque existan")
    parser.add_argument("--si", action="store_true", help="no pregunta antes de gastar créditos")
    args = parser.parse_args()

    cargar_env()
    revisar_ffmpeg()
    EFECTOS.mkdir(exist_ok=True)
    if args.basicos:
        crear_basicos(args.forzar)
    if args.elevenlabs:
        crear_elevenlabs(args.nombres, args.si)
    if not (args.basicos or args.elevenlabs):
        listar()


if __name__ == "__main__":
    sys.exit(main())
