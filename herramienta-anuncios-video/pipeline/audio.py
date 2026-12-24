"""Mezcla final del audio: voz + música de fondo + efectos de sonido.

- Música: sale de musica/<tono>/ según el "tono" del guion (misterio, tension, batalla,
  epico, triste, calma). Se repite en bucle y BAJA SOLA cuando habla el narrador
  ("ducking"): ffmpeg escucha la voz y comprime la música mientras hay voz.
- Efectos: cada toma puede pedir "efectos": ["lluvia", {"sonido": "espadas", "momento": 1.5}].
  Los archivos viven en efectos/descargados/ (los que bajas tú) y efectos/ (los creados). Su tipo y volumen salen de
  efectos/catalogo.json.
- Al final se nivela todo a -14 LUFS, el volumen que usan YouTube y TikTok.

Si falta la música o un efecto, el video se genera igual y se avisa en pantalla.
"""

import json
import subprocess
import zlib

from .config import RAIZ, MUSICA

EFECTOS = RAIZ / "efectos"
TONOS = ("alegre", "energia", "elegante", "misterio", "tension", "batalla", "epico", "triste", "calma")
EXTENSIONES = ("*.mp3", "*.wav", "*.m4a", "*.ogg", "*.flac")

VOLUMEN_MUSICA = 0.30  # volumen de la música cuando nadie habla (luego baja sola bajo la voz)
FUNDIDO_EFECTO = 0.35  # segundos de entrada/salida suave de cada efecto de ambiente


def _audios(carpeta):
    archivos = []
    for ext in EXTENSIONES:
        archivos += carpeta.glob(ext)
    return sorted(archivos)


def buscar_musica(episodio):
    """1) "musica": "archivo.mp3"  2) una pista de musica/<tono>/  3) cualquier pista de musica/."""
    if episodio.get("musica"):
        ruta = MUSICA / episodio["musica"]
        if ruta.exists():
            return ruta
        print(f"  Aviso: no encuentro musica/{episodio['musica']}; busco otra.")
    tono = episodio.get("tono")
    if tono:
        pistas = _audios(MUSICA / tono)
        if pistas:
            # Cada episodio toma una pista distinta del tono, siempre la misma para ese episodio.
            semilla = episodio.get("episodio") or zlib.crc32(str(episodio.get("anio", "")).encode())
            return pistas[int(semilla) % len(pistas)]
        print(f"  Aviso: musica/{tono}/ está vacía; uso otra música.")
    sueltas = _audios(MUSICA)
    if sueltas:
        return sueltas[0]
    for t in TONOS:
        pistas = _audios(MUSICA / t)
        if pistas:
            return pistas[0]
    return None


def cargar_catalogo():
    archivo = EFECTOS / "catalogo.json"
    if not archivo.exists():
        return {}
    datos = json.loads(archivo.read_text(encoding="utf-8"))
    return {k: v for k, v in datos.items() if not k.startswith("_")}


def buscar_efecto(nombre):
    # Lo que descargues (efectos/descargados/) gana sobre los básicos sintetizados.
    for carpeta in (EFECTOS / "descargados", EFECTOS):
        for ext in EXTENSIONES:
            encontrados = sorted(carpeta.glob(f"{nombre}{ext[1:]}"))
            if encontrados:
                return encontrados[0]
    return None


def planear_efectos(episodio, voces):
    """Lista de efectos con su archivo, segundo de inicio, duración, volumen y si va en bucle."""
    catalogo = cargar_catalogo()
    inicios, t = [], 0.0
    for voz in voces:
        inicios.append(t)
        t += voz["duracion"]
    total = t

    plan, faltan = [], set()
    for i, toma in enumerate(episodio["tomas"]):
        for pedido in toma.get("efectos", []):
            if isinstance(pedido, str):
                pedido = {"sonido": pedido}
            nombre = pedido.get("sonido")
            if not nombre:
                continue
            info = catalogo.get(nombre, {})
            archivo = buscar_efecto(nombre)
            if archivo is None:
                faltan.add(nombre)
                continue
            tipo = pedido.get("tipo") or info.get("tipo", "golpe")
            inicio = inicios[i] + float(pedido.get("momento", 0))
            if tipo == "ambiente":
                # Un ambiente dura toda la toma, o varias tomas seguidas con "tomas": 3.
                ultima = min(i + int(pedido.get("tomas", 1)), len(voces)) - 1
                fin = inicios[ultima] + voces[ultima]["duracion"]
            else:
                fin = total
            duracion = max(fin - inicio, 0.1)
            plan.append({
                "nombre": nombre,
                "archivo": archivo,
                "inicio": inicio,
                "duracion": duracion,
                "volumen": float(pedido.get("volumen", info.get("volumen", 0.4))),
                "bucle": tipo == "ambiente",
            })
    for nombre in sorted(faltan):
        print(f"  Aviso: falta el efecto '{nombre}' (efectos/{nombre}.mp3). Corre  python efectos.py  para ver cómo crearlo.")
    return plan


def mezclar(episodio, voces, voz_completa, trabajo):
    """Crea trabajo/audio_final.wav con voz, música (con ducking) y efectos. Devuelve la ruta."""
    total = sum(v["duracion"] for v in voces)
    musica = buscar_musica(episodio)
    efectos = planear_efectos(episodio, voces)
    destino = trabajo / "audio_final.wav"

    entradas = ["-i", str(voz_completa.resolve())]
    filtros = [f"[0:a]aformat=sample_rates=44100:channel_layouts=stereo,apad=whole_dur={total:.3f}[voz]"]
    mezcla = ["[vozmix]"]

    if musica:
        print(f"  Música: {musica.relative_to(RAIZ).as_posix()} (baja sola bajo la voz)")
        volumen = float(episodio.get("volumen_musica", VOLUMEN_MUSICA))
        entradas += ["-stream_loop", "-1", "-i", str(musica.resolve())]
        filtros.append("[voz]asplit=2[vozmix][vozguia]")
        filtros.append(
            f"[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:{total:.3f},"
            f"volume={volumen},afade=t=in:d=1.0,afade=t=out:st={max(total - 2.5, 0):.2f}:d=2.5[musbase]"
        )
        # Ducking: cuando la voz suena, la música baja (~12 dB) y sube despacio en las pausas.
        filtros.append(
            "[musbase][vozguia]sidechaincompress=threshold=0.015:ratio=10:attack=30:release=600:makeup=1[mus]"
        )
        mezcla.append("[mus]")
    else:
        print("  Sin música: pon pistas en musica/<tono>/ (lee musica/LEEME.md).")
        filtros.append("[voz]anull[vozmix]")

    for n, ef in enumerate(efectos):
        print(f"  Efecto: {ef['nombre']} en {ef['inicio']:.1f} s")
        if ef["bucle"]:
            entradas += ["-stream_loop", "-1"]
        entradas += ["-i", str(ef["archivo"].resolve())]
        indice = 1 + (1 if musica else 0) + n
        retraso = int(round(ef["inicio"] * 1000))
        cadena = f"[{indice}:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:{ef['duracion']:.3f}"
        if ef["bucle"]:
            cadena += (f",afade=t=in:d={FUNDIDO_EFECTO},"
                       f"afade=t=out:st={max(ef['duracion'] - FUNDIDO_EFECTO, 0):.3f}:d={FUNDIDO_EFECTO}")
        cadena += f",volume={ef['volumen']},adelay={retraso}|{retraso}[ef{n}]"
        filtros.append(cadena)
        mezcla.append(f"[ef{n}]")

    if len(mezcla) > 1:
        filtros.append(f"{''.join(mezcla)}amix=inputs={len(mezcla)}:duration=first:normalize=0[todo]")
    else:
        filtros.append("[vozmix]anull[todo]")
    # Volumen estándar de YouTube/TikTok y un límite para que nunca sature.
    filtros.append(f"[todo]atrim=0:{total:.3f},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=44100[a]")

    comando = ["ffmpeg", "-y", "-v", "error", *entradas, "-filter_complex", ";".join(filtros),
               "-map", "[a]", "-ar", "44100", "-ac", "2", str(destino)]
    resultado = subprocess.run(comando, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if resultado.returncode != 0:
        print(resultado.stderr[-3000:])
        raise SystemExit("ffmpeg falló al mezclar música y efectos (arriba está el detalle).")
    return destino
