"""Voz en off con ElevenLabs, toma por toma.

Cada toma se genera por separado y se guarda en caché: si cambias el texto de
una sola toma, solo esa se vuelve a cobrar. ElevenLabs devuelve el tiempo de
cada letra, con eso armamos los subtítulos karaoke palabra por palabra.

Sin ELEVENLABS_API_KEY se crea audio en silencio con la duración estimada,
para poder probar el video completo sin gastar.
"""

import base64
import hashlib
import json
import os
import re
import shutil
import urllib.error
import urllib.request

from .config import abrir_url, clave, duracion, ejecutar

URL_TTS = "https://api.elevenlabs.io/v1/text-to-speech/{voz}/with-timestamps?output_format=mp3_44100_128"
VOZ_POR_DEFECTO = "pNInz6obpgDQGcFmaJgB"  # "Adam", voz de la biblioteca; cámbiala en .env
PALABRAS_POR_SEGUNDO = 2.5  # unas 150 palabras por minuto
PAUSA_ENTRE_TOMAS = 0.35


AJUSTES_VOZ = {"stability": 0.5, "similarity_boost": 0.75, "style": 0.2}


def _pedir_elevenlabs(texto, ajustes=None):
    voz = os.environ.get("ELEVENLABS_VOICE_ID", VOZ_POR_DEFECTO)
    modelo = os.environ.get("ELEVENLABS_MODELO", "eleven_multilingual_v2")
    cuerpo = {
        "text": texto,
        "model_id": modelo,
        # "voz_ajustes" del guion cambia el tono: menos stability y más style = más energía; speed 0.7 a 1.2.
        "voice_settings": {**AJUSTES_VOZ, **(ajustes or {})},
    }
    peticion = urllib.request.Request(
        URL_TTS.format(voz=voz),
        data=json.dumps(cuerpo).encode("utf-8"),
        headers={"Content-Type": "application/json", "xi-api-key": clave("ELEVENLABS_API_KEY")},
    )
    try:
        with abrir_url(peticion) as respuesta:
            return json.loads(respuesta.read()), voz, modelo
    except urllib.error.HTTPError as error:
        raise SystemExit(f"ElevenLabs respondió {error.code}: {error.read().decode('utf-8', 'replace')[:800]}")


def _palabras_desde_letras(alineacion):
    """Convierte los tiempos por letra de ElevenLabs en tiempos por palabra."""
    letras = alineacion["characters"]
    inicios = alineacion["character_start_times_seconds"]
    finales = alineacion["character_end_times_seconds"]
    palabras, actual, inicio = [], "", None
    for letra, ini, fin in zip(letras, inicios, finales):
        if letra.isspace():
            if actual:
                palabras.append([actual, inicio, ultimo_fin])
                actual = ""
            continue
        if not actual:
            inicio = ini
        actual += letra
        ultimo_fin = fin
    if actual:
        palabras.append([actual, inicio, ultimo_fin])
    return palabras


def _palabras_estimadas(texto, total):
    """Reparte el tiempo según el largo de cada palabra (para el modo de prueba)."""
    lista = texto.split()
    pesos = [len(p) + 2 for p in lista]
    suma = sum(pesos)
    t, palabras = 0.0, []
    for palabra, peso in zip(lista, pesos):
        d = total * peso / suma
        palabras.append([palabra, t, t + d])
        t += d
    return palabras


def _buscar_en_otros_guiones(carpeta, firma, base):
    """Si otro guion del mismo episodio ya generó esta frase, se copia y no se vuelve a cobrar."""
    for otro in carpeta.parent.parent.glob("_trabajo_*/voz/*.json"):
        if otro.parent == carpeta:
            continue
        try:
            info = json.loads(otro.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if info.get("firma") == firma and otro.with_suffix(".wav").exists():
            shutil.copyfile(otro.with_suffix(".wav"), base.with_suffix(".wav"))
            base.with_suffix(".json").write_text(json.dumps(info, indent=1, ensure_ascii=False), encoding="utf-8")
            print(f"  Reutilizo la voz ya generada en {otro.parent.parent.name}/{otro.name}")
            return info
    return None


def preparar_voz(episodio, carpeta):
    """Devuelve una lista por toma con: wav, duración y palabras con tiempos."""
    carpeta.mkdir(parents=True, exist_ok=True)
    usar_eleven = clave("ELEVENLABS_API_KEY") is not None
    if not usar_eleven:
        print("  Sin ELEVENLABS_API_KEY: uso silencio con la duración estimada (modo prueba).")

    ajustes = episodio.get("voz_ajustes") or {}
    resultado = []
    for toma in episodio["tomas"]:
        texto = re.sub(r"\s+", " ", toma.get("voz") or "").strip()
        if not texto:
            # Toma sin voz ("silencio": segundos): cuadro final con datos de contacto, no se cobra nada.
            segundos = float(toma.get("silencio", 3))
            wav = carpeta / f"toma{toma['id']:02d}_silencio.wav"
            ejecutar(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-t", f"{segundos:.3f}",
                      "-i", "anullsrc=r=44100:cl=mono", "-ar", "44100", "-ac", "1", str(wav)])
            resultado.append({"wav": wav, "duracion": duracion(wav), "palabras": []})
            continue
        base = carpeta / f"toma{toma['id']:02d}"
        modo = "eleven" if usar_eleven else "prueba"
        firma = hashlib.sha1(
            f"{modo}|{texto}|{os.environ.get('ELEVENLABS_VOICE_ID', VOZ_POR_DEFECTO)}|"
            f"{os.environ.get('ELEVENLABS_MODELO', 'eleven_multilingual_v2')}"
            f"{'|' + json.dumps(ajustes, sort_keys=True) if ajustes else ''}".encode("utf-8")
        ).hexdigest()
        info_archivo = base.with_suffix(".json")
        wav = base.with_suffix(".wav")

        info = json.loads(info_archivo.read_text(encoding="utf-8")) if info_archivo.exists() else {}
        if info.get("firma") != firma or not wav.exists():
            info = _buscar_en_otros_guiones(carpeta, firma, base) or info
        if info.get("firma") != firma or not wav.exists():
            if usar_eleven:
                print(f"  Generando voz de la toma {toma['id']}...")
                datos, _, _ = _pedir_elevenlabs(texto, ajustes)
                mp3 = base.with_suffix(".mp3")
                mp3.write_bytes(base64.b64decode(datos["audio_base64"]))
                alineacion = datos.get("alignment") or datos.get("normalized_alignment")
                palabras = _palabras_desde_letras(alineacion)
                origen = ["-i", str(mp3)]
            else:
                segundos = max(1.5, len(texto.split()) / PALABRAS_POR_SEGUNDO)
                palabras = _palabras_estimadas(texto, segundos)
                origen = ["-f", "lavfi", "-t", f"{segundos:.3f}", "-i", "anullsrc=r=44100:cl=mono"]
            # Se agrega una pausa corta al final de cada toma para que respire.
            ejecutar(["ffmpeg", "-y", "-v", "error", *origen,
                      "-af", f"apad=pad_dur={PAUSA_ENTRE_TOMAS}", "-ar", "44100", "-ac", "1", str(wav)])
            info = {"firma": firma, "texto": texto, "palabras": palabras}
            info_archivo.write_text(json.dumps(info, indent=1, ensure_ascii=False), encoding="utf-8")

        resultado.append({"wav": wav, "duracion": duracion(wav), "palabras": info["palabras"]})
    return resultado


def unir_voz(voces, trabajo):
    """Junta la voz de todas las tomas en un solo archivo .wav."""
    lista = trabajo / "voz_lista.txt"
    lista.write_text(
        "\n".join(f"file '{os.path.relpath(v['wav'], trabajo).replace(os.sep, '/')}'" for v in voces) + "\n",
        encoding="utf-8",
    )
    total = trabajo / "voz_completa.wav"
    ejecutar(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lista), "-c", "copy", str(total)])
    return total
