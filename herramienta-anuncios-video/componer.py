"""Compone música de fondo propia con código (sin derechos de nadie, se puede monetizar).

Uso:
    python componer.py tension          # crea las 4 pistas de tensión en musica/tension/
    python componer.py tension --una pulso

Solo usa Python y ffmpeg. Cada pista se arma con capas, igual que las escenas:
    dron grave  +  pulso de cuerdas  +  acordes  +  tic-tac  +  tambores  +  subidas de ruido
y una estructura que crece: entrada suave → crece → todo → respiro → todo → cierre suave
(empieza y termina en el mismo acorde, así el bucle no se nota en videos largos).
"""

import argparse
import array
import math
import random
import subprocess
import sys
import wave
from pathlib import Path

from pipeline.config import MUSICA, revisar_ffmpeg

SR = 44100
TABLA = 4096

# Notas: semitonos desde La 440. Escalas en semitonos desde la tónica.
MENOR = [0, 2, 3, 5, 7, 8, 10]
MAYOR = [0, 2, 4, 5, 7, 9, 11]
FRIGIO = [0, 1, 3, 5, 7, 8, 10]  # el "segundo grado bajado" suena a peligro

# Cada pista de tensión: tónica, escala, tempo, progresión (grados de la escala) y qué capas lleva.
PISTAS = {
    "tension": {
        "pulso": {"tonica": -7, "escala": MENOR, "bpm": 92, "progresion": [0, 5, 3, 4],
                  "capas": {"pulso": 1.0, "acordes": 0.5, "tictac": 0.35, "tambor": 0.7, "subida": 0.5}},
        "latido": {"tonica": -9, "escala": MENOR, "bpm": 66, "progresion": [0, 0, 5, 6],
                   "capas": {"latido": 1.0, "acordes": 0.7, "tremolo": 0.4, "subida": 0.4}},
        "reloj": {"tonica": -5, "escala": FRIGIO, "bpm": 100, "progresion": [0, 1, 0, 6],
                  "capas": {"tictac": 0.6, "pulso": 0.7, "acordes": 0.4, "tambor": 0.5, "subida": 0.6}},
        "cuerdas": {"tonica": -12, "escala": MENOR, "bpm": 80, "progresion": [0, 3, 5, 4],
                    "capas": {"tremolo": 1.0, "acordes": 0.6, "tambor": 0.8, "pulso": 0.4, "subida": 0.5}},
    },
    # Para anuncios con energía: tempo rápido, escala mayor, pulso, tambor y tic (como platillo).
    "energia": {
        "brillo": {"tonica": -5, "escala": MAYOR, "bpm": 112, "progresion": [0, 4, 5, 3],
                   "capas": {"pulso": 1.0, "acordes": 0.6, "tictac": 0.5, "tambor": 0.9, "subida": 0.6}},
        "pulso": {"tonica": -8, "escala": MAYOR, "bpm": 104, "progresion": [5, 3, 0, 4],
                  "capas": {"pulso": 0.9, "acordes": 0.7, "tictac": 0.45, "tambor": 0.8, "subida": 0.5}},
    },
    # Para anuncios de perfume: lento, escala mayor, acordes suaves, casi sin percusión.
    "elegante": {
        "seda": {"tonica": -9, "escala": MAYOR, "bpm": 70, "progresion": [0, 5, 3, 4],
                 "capas": {"acordes": 1.0, "tremolo": 0.25, "pulso": 0.2, "latido": 0.25}},
        "ambar": {"tonica": -7, "escala": MAYOR, "bpm": 64, "progresion": [0, 3, 5, 4],
                  "capas": {"acordes": 1.0, "tremolo": 0.35, "latido": 0.2}},
    },
}

# Estructura en compases: (nombre, compases, capas que suenan). Unos 80-95 s según el tempo.
ESTRUCTURA = [
    ("entrada", 4, {"dron"}),
    ("crece", 8, {"dron", "pulso", "tictac", "latido", "tremolo"}),
    ("todo", 8, {"dron", "pulso", "tictac", "latido", "tremolo", "acordes", "tambor"}),
    ("respiro", 4, {"dron", "acordes", "latido"}),
    ("todo", 8, {"dron", "pulso", "tictac", "latido", "tremolo", "acordes", "tambor"}),
    ("cierre", 4, {"dron", "latido"}),
]


def frecuencia(semitonos):
    return 440.0 * 2 ** (semitonos / 12)


def _tabla_sierra(armonicos):
    """Onda tipo cuerda: suma de armónicos (suena más 'orquesta' que una sinusoide)."""
    t = []
    for i in range(TABLA):
        x = 2 * math.pi * i / TABLA
        t.append(sum(math.sin(k * x) / k for k in range(1, armonicos + 1)))
    m = max(abs(v) for v in t)
    return [v / m for v in t]


SENO = [math.sin(2 * math.pi * i / TABLA) for i in range(TABLA)]
SIERRA = _tabla_sierra(10)
SUAVE = _tabla_sierra(4)


class Mezcla:
    def __init__(self, segundos):
        self.n = int(segundos * SR)
        self.buf = array.array("f", bytes(4 * self.n))

    def nota(self, inicio, dur, freq, vol, tabla=SUAVE, ataque=0.01, caida=None, tremolo=0.0,
             desafinar=0.0, filtro=0.0):
        """Suma una nota. caida = exponencial (pulsos); si no, sostenida con salida suave."""
        a = int(inicio * SR)
        largo = int(dur * SR)
        fin = min(a + largo, self.n)
        if a >= self.n:
            return
        paso1 = freq * TABLA / SR
        paso2 = freq * (1 + desafinar) * TABLA / SR
        f1 = f2 = 0.0
        salida = min(0.25, dur * 0.4)
        lp = 0.0
        k_lp = filtro  # 0 = sin filtro; cerca de 1 = más oscuro
        buf = self.buf
        for i in range(a, fin):
            t = (i - a) / SR
            if caida:
                env = math.exp(-t * caida) * min(1.0, t / ataque)
            else:
                env = min(1.0, t / ataque) * min(1.0, (dur - t) / salida)
            if tremolo:
                env *= 0.6 + 0.4 * SENO[int(t * tremolo * TABLA) % TABLA]
            v = tabla[int(f1) % TABLA]
            if desafinar:
                v = 0.5 * (v + tabla[int(f2) % TABLA])
                f2 += paso2
            f1 += paso1
            if k_lp:
                lp += (1 - k_lp) * (v - lp)
                v = lp
            buf[i] += v * env * vol

    def golpe(self, inicio, vol, grave=48.0):
        """Tambor grave: tono que baja + un poco de ruido."""
        a = int(inicio * SR)
        rnd = random.Random(a)
        fase = 0.0
        for i in range(a, min(a + int(1.2 * SR), self.n)):
            t = (i - a) / SR
            f = grave + 90 * math.exp(-t * 18)
            fase += f * TABLA / SR
            v = SENO[int(fase) % TABLA] * math.exp(-t * 4.5)
            v += (rnd.random() * 2 - 1) * math.exp(-t * 40) * 0.35
            self.buf[i] += v * vol

    def tic(self, inicio, vol, freq):
        a = int(inicio * SR)
        paso = freq * TABLA / SR
        for j, i in enumerate(range(a, min(a + int(0.05 * SR), self.n))):
            t = j / SR
            self.buf[i] += SENO[int(j * paso) % TABLA] * math.exp(-t * 160) * vol

    def ruido(self, inicio, dur, vol, caida, agudo=True):
        """Golpe de ruido corto: palmas (agudo=False) o platillo (agudo=True)."""
        a = int(inicio * SR)
        rnd = random.Random(a * 7 + 1)
        previo = 0.0
        for i in range(a, min(a + int(dur * SR), self.n)):
            t = (i - a) / SR
            r = rnd.random() * 2 - 1
            v = r - previo if agudo else r  # la resta quita graves: suena más brillante
            previo = r
            self.buf[i] += v * math.exp(-t * caida) * vol

    def bombo(self, inicio, vol):
        """Bombo corto y seco (de pop, no de película)."""
        a = int(inicio * SR)
        fase = 0.0
        for i in range(a, min(a + int(0.28 * SR), self.n)):
            t = (i - a) / SR
            f = 52 + 110 * math.exp(-t * 35)
            fase += f * TABLA / SR
            self.buf[i] += SENO[int(fase) % TABLA] * math.exp(-t * 14) * vol

    def subida(self, inicio, dur, vol, semilla):
        """Ruido que crece hasta el siguiente bloque (anuncia que algo viene)."""
        a = int(inicio * SR)
        rnd = random.Random(semilla)
        lp = 0.0
        largo = int(dur * SR)
        for j, i in enumerate(range(a, min(a + largo, self.n))):
            x = j / largo
            k = 0.98 - 0.6 * x  # el filtro se abre: de sordo a brillante
            lp += (1 - k) * ((rnd.random() * 2 - 1) - lp)
            self.buf[i] += lp * (x ** 2.5) * vol

    def guardar(self, ruta):
        pico = max(max(self.buf), -min(self.buf)) or 1.0
        datos = array.array("h", (int(v / pico * 0.9 * 32767) for v in self.buf))
        with wave.open(str(ruta), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(datos.tobytes())


def acorde(tonica, escala, grado):
    """Triada menor/mayor que sale de la escala (grados 0-6)."""
    notas = []
    for salto in (0, 2, 4):
        g = grado + salto
        notas.append(tonica + escala[g % 7] + 12 * (g // 7))
    return notas


def componer(nombre, cfg, destino):
    rnd = random.Random(nombre)
    beat = 60 / cfg["bpm"]
    compas = 4 * beat
    total_compases = sum(c for _, c, _ in ESTRUCTURA)
    segundos = total_compases * compas + 3  # cola para el eco
    m = Mezcla(segundos)
    capas = cfg["capas"]
    ton, esc, prog = cfg["tonica"], cfg["escala"], cfg["progresion"]

    n_compas = 0
    for bloque, (seccion, compases, activas) in enumerate(ESTRUCTURA):
        inicio_bloque = n_compas * compas
        # Dron: tónica y quinta, graves, todo el bloque (une las secciones).
        if "dron" in activas:
            for st, vol in ((ton - 24, 0.2), (ton - 17, 0.1)):
                m.nota(inicio_bloque, compases * compas + 0.3, frecuencia(st), vol, SIERRA,
                       ataque=1.5, desafinar=0.004, filtro=0.93)
        for c in range(compases):
            t0 = (n_compas + c) * compas
            grado = prog[(n_compas + c) % len(prog)] if seccion not in ("entrada", "cierre") else 0
            notas = acorde(ton, esc, grado)
            raiz = notas[0] - 12
            if "acordes" in activas and "acordes" in capas:
                for st in notas:
                    m.nota(t0, compas + 0.15, frecuencia(st - 12), 0.11 * capas["acordes"], SUAVE,
                           ataque=0.6, desafinar=0.003, filtro=0.85)
            if "tremolo" in activas and "tremolo" in capas:
                for st in (notas[0], notas[2]):
                    m.nota(t0, compas, frecuencia(st), 0.08 * capas["tremolo"], SIERRA,
                           ataque=0.3, tremolo=cfg["bpm"] / 60 * 4, filtro=0.8)
            if "pulso" in activas and "pulso" in capas:
                for corchea in range(8):
                    acento = 1.0 if corchea % 4 == 0 else 0.65
                    nota = raiz + (12 if corchea in (3, 7) and seccion == "todo" else 0)
                    m.nota(t0 + corchea * beat / 2, beat / 2, frecuencia(nota), 0.26 * acento * capas["pulso"],
                           SIERRA, ataque=0.005, caida=9, filtro=0.75)
            if "tictac" in activas and "tictac" in capas:
                for q in range(4):
                    m.tic(t0 + q * beat, 0.25 * capas["tictac"], 2600 if q % 2 == 0 else 2000)
            if "latido" in activas and "latido" in capas:
                for q in (0, 2):
                    m.golpe(t0 + q * beat, 0.5 * capas["latido"], grave=45)
                    m.golpe(t0 + q * beat + 0.28, 0.32 * capas["latido"], grave=42)
            if "tambor" in activas and "tambor" in capas:
                m.golpe(t0, 0.55 * capas["tambor"], grave=52)
                if c % 2 == 1:
                    m.golpe(t0 + 2.5 * beat, 0.4 * capas["tambor"], grave=58)
        # Subida de ruido justo antes de cada bloque "todo".
        siguiente = ESTRUCTURA[bloque + 1][0] if bloque + 1 < len(ESTRUCTURA) else None
        if siguiente == "todo" and "subida" in capas:
            fin_bloque = (n_compas + compases) * compas
            m.subida(fin_bloque - 2 * compas, 2 * compas, 0.35 * capas["subida"], rnd.random())
        n_compas += compases

    wav = destino.with_suffix(".wav")
    m.guardar(wav)
    # Estéreo con un poco de ancho (Haas) + sala con eco + volumen estándar (-14 LUFS).
    filtro = ("pan=stereo|c0=c0|c1=c0,"
              "aecho=0.8:0.8:280|470|690:0.22|0.16|0.1,"
              "highpass=f=30,"
              "channelsplit[l][r];[r]adelay=11[r2];[l][r2]amerge=inputs=2,"
              f"afade=t=out:st={segundos - 2.5:.2f}:d=2.5,"
              "loudnorm=I=-14:TP=-1.5:LRA=11")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-filter_complex", filtro,
                    "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k", str(destino)], check=True)
    wav.unlink()
    return segundos


# ---------- Pop alegre (para anuncios llamativos) ----------
# Sin dron ni tambores de película: bombo seco en cada tiempo, palmas, platillo, bajo saltarín,
# acordes cortos y un arpegio brillante. Progresión I - V - vi - IV en escala mayor.
POP = {
    "alegre": {
        "sol": {"tonica": -2, "bpm": 120, "progresion": [0, 4, 5, 3]},
        "chispa": {"tonica": 1, "bpm": 116, "progresion": [5, 3, 0, 4]},
    },
}
ESTRUCTURA_POP = [
    ("entrada", 4, {"acordes", "platillo"}),
    ("crece", 4, {"acordes", "platillo", "bajo", "arpegio"}),
    ("todo", 16, {"acordes", "platillo", "bajo", "arpegio", "bombo", "palmas"}),
    ("respiro", 4, {"acordes", "arpegio"}),
    ("todo", 16, {"acordes", "platillo", "bajo", "arpegio", "bombo", "palmas"}),
    ("cierre", 4, {"acordes", "platillo"}),
]


def componer_pop(nombre, cfg, destino):
    beat = 60 / cfg["bpm"]
    compas = 4 * beat
    total = sum(c for _, c, _ in ESTRUCTURA_POP)
    segundos = total * compas + 2
    m = Mezcla(segundos)
    ton, prog = cfg["tonica"], cfg["progresion"]
    n = 0
    for seccion, compases, capas in ESTRUCTURA_POP:
        for c in range(compases):
            t0 = (n + c) * compas
            notas = acorde(ton, MAYOR, prog[(n + c) % len(prog)])
            if "acordes" in capas:  # acordes cortos en ritmo: 1, 2y, 4
                for golpe in (0, 1.5, 3):
                    for st in notas:
                        m.nota(t0 + golpe * beat, beat * 0.9, frecuencia(st), 0.07, SUAVE, ataque=0.005, caida=5)
            if "arpegio" in capas:  # semicorcheas agudas sobre las notas del acorde
                orden = [0, 1, 2, 1]
                for k in range(16):
                    st = notas[orden[k % 4]] + 12 + (12 if k % 8 == 6 else 0)
                    m.nota(t0 + k * beat / 4, beat / 4, frecuencia(st), 0.05, SENO, ataque=0.002, caida=16)
            if "bajo" in capas:  # bajo en contratiempo
                for k in range(4):
                    m.nota(t0 + (k + 0.5) * beat, beat * 0.45, frecuencia(notas[0] - 24), 0.28, SUAVE, ataque=0.005, caida=7, filtro=0.6)
            if "bombo" in capas:
                for k in range(4):
                    m.bombo(t0 + k * beat, 0.75)
            if "palmas" in capas:
                for k in (1, 3):
                    m.ruido(t0 + k * beat, 0.18, 0.32, 22, agudo=False)
            if "platillo" in capas:
                for k in range(8):
                    m.ruido(t0 + k * beat / 2, 0.06, 0.12 if k % 2 else 0.06, 60)
        n += compases
    wav = destino.with_suffix(".wav")
    m.guardar(wav)
    filtro = ("pan=stereo|c0=c0|c1=c0,aecho=0.8:0.6:120:0.15,highpass=f=35,"
              "channelsplit[l][r];[r]adelay=8[r2];[l][r2]amerge=inputs=2,"
              f"afade=t=out:st={segundos - 2:.2f}:d=2,loudnorm=I=-14:TP=-1.5:LRA=9")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-filter_complex", filtro,
                    "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k", str(destino)], check=True)
    wav.unlink()
    return segundos


def main():
    parser = argparse.ArgumentParser(description="Compone música de fondo propia")
    parser.add_argument("tono", choices=sorted({**PISTAS, **POP}), help="tono de la música")
    parser.add_argument("--una", help="crea solo esa pista (por ejemplo: pulso)")
    args = parser.parse_args()
    revisar_ffmpeg()
    carpeta = MUSICA / args.tono
    carpeta.mkdir(parents=True, exist_ok=True)
    pistas = POP.get(args.tono) or PISTAS[args.tono]
    for nombre, cfg in pistas.items():
        if args.una and nombre != args.una:
            continue
        destino = carpeta / f"propia_{nombre}.mp3"
        print(f"  Componiendo {destino.relative_to(MUSICA.parent).as_posix()}...")
        segundos = (componer_pop if args.tono in POP else componer)(nombre, cfg, destino)
        print(f"    listo ({segundos:.0f} s, {cfg['bpm']} bpm)")


if __name__ == "__main__":
    sys.exit(main())
