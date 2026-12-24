"""Crea el archivo de subtítulos .ass con el estilo del canal.

- Frase en gris y la palabra que se está diciendo en blanco y negrita (karaoke).
- Vertical: arriba (tercio superior). Horizontal: abajo.
- Año de apertura grande en dorado (Cinzel) los primeros segundos.
- Marca de agua con el nombre del canal a dos tercios de la altura.
"""

import re

MAX_PALABRAS = 7
MAX_LETRAS = 38


def _color_ass(hex_color, alfa="00"):
    """#RRGGBB -> &HAABBGGRR (formato de colores de los subtítulos .ass)."""
    h = hex_color.lstrip("#")
    return f"&H{alfa}{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def _tiempo(segundos):
    segundos = max(0.0, segundos)
    h = int(segundos // 3600)
    m = int(segundos % 3600 // 60)
    s = segundos % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def _limpiar(texto):
    return texto.replace("{", "(").replace("}", ")").replace("\\", "/")


def _agrupar_frases(palabras):
    """Parte las palabras en frases cortas (máximo 2 líneas en pantalla)."""
    # Primero por oraciones, luego cada oración larga en pedazos parejos
    # (así no queda una palabra sola en pantalla).
    oraciones, actual = [], []
    for palabra in palabras:
        actual.append(palabra)
        if re.search(r"[.!?:;]$", palabra[0]):
            oraciones.append(actual)
            actual = []
    if actual:
        oraciones.append(actual)

    frases = []
    for oracion in oraciones:
        letras = sum(len(p[0]) + 1 for p in oracion)
        partes = max(-(-len(oracion) // MAX_PALABRAS), -(-letras // MAX_LETRAS))
        tam = -(-len(oracion) // partes)
        frases += [oracion[i:i + tam] for i in range(0, len(oracion), tam)]
    return frases


def crear_ass(episodio, voces, estilo, ancho, alto, destino):
    vertical = alto > ancho
    c = estilo["colores"]
    gris, blanco, dorado = _color_ass(c["texto"]), _color_ass(c["palabra_activa"]), _color_ass(c["dorado"])
    marca = _color_ass("#FFFFFF", "A0")  # blanco muy transparente
    fuente_sub, fuente_titulo = estilo["fuentes"]["subtitulos"], estilo["fuentes"]["titulos"]

    tam_sub = 66 if vertical else 54
    margen_sub = int(alto * 0.18) if vertical else 70
    alineacion_sub = 8 if vertical else 2  # 8 = arriba al centro, 2 = abajo al centro

    lineas = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {ancho}",
        f"PlayResY: {alto}",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Sub,{fuente_sub},{tam_sub},{gris},{gris},&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,0,2,"
        f"{alineacion_sub},90,90,{margen_sub},1",
        f"Style: Anio,{fuente_titulo},{160 if vertical else 150},{dorado},{dorado},&H00000000,&H90000000,"
        "-1,0,0,0,100,100,4,0,1,0,4,5,60,60,0,1",
        f"Style: Texto,{fuente_titulo},{84 if vertical else 72},{blanco},{blanco},&H00000000,&H90000000,"
        "-1,0,0,0,100,100,2,0,1,0,3,5,80,80,0,1",
        f"Style: Marca,{fuente_sub},{38 if vertical else 30},{marca},{marca},&H00000000,&H00000000,"
        "-1,0,0,0,100,100,6,0,1,0,0,5,0,0,0,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]

    total = sum(v["duracion"] for v in voces)
    centro_x = ancho // 2

    # Año de apertura (primeros 2.5 s con fundido)
    lineas.append(
        f"Dialogue: 2,{_tiempo(0)},{_tiempo(2.6)},Anio,,0,0,0,,"
        f"{{\\fad(250,400)\\pos({centro_x},{int(alto * 0.45)})}}{_limpiar(episodio.get('anio', ''))}"
    )
    # Marca de agua todo el video: en vertical a dos tercios de la altura (como la
    # referencia); en horizontal, discreta en la esquina superior derecha.
    posicion = f"\\pos({centro_x},{int(alto * 2 / 3)})" if vertical else f"\\an9\\pos({ancho - 50},40)"
    lineas.append(
        f"Dialogue: 0,{_tiempo(0)},{_tiempo(total)},Marca,,0,0,0,,"
        f"{{{posicion}}}{_limpiar(estilo['marca_de_agua'])}"
    )

    inicio_toma = 0.0
    for toma, voz in zip(episodio["tomas"], voces):
        # Texto en pantalla de la toma (si no es solo el año, que ya sale aparte)
        texto = toma.get("texto")
        if texto and texto.strip() != episodio.get("anio", "").strip():
            lineas.append(
                f"Dialogue: 1,{_tiempo(inicio_toma + 0.2)},{_tiempo(inicio_toma + voz['duracion'])},Texto,,0,0,0,,"
                f"{{\\fad(200,200)\\pos({centro_x},{int(alto * 0.42)})}}{_limpiar(texto)}"
            )

        frases = _agrupar_frases(voz["palabras"])
        for i, frase in enumerate(frases):
            fin_frase = frase[-1][2] + 0.25
            if i + 1 < len(frases) and frases[i + 1][0][1] - frase[-1][2] < 0.6:
                fin_frase = frases[i + 1][0][1]
            for j, (palabra, ini, fin) in enumerate(frase):
                desde = frase[0][1] if j == 0 else ini
                hasta = frase[j + 1][1] if j + 1 < len(frase) else fin_frase
                partes = []
                for k, (p, _, _) in enumerate(frase):
                    p = _limpiar(p)
                    partes.append(f"{{\\b1\\c{blanco}}}{p}{{\\b0\\c{gris}}}" if k == j else p)
                lineas.append(
                    f"Dialogue: 3,{_tiempo(inicio_toma + desde)},{_tiempo(inicio_toma + hasta)},Sub,,0,0,0,,"
                    + " ".join(partes)
                )
        inicio_toma += voz["duracion"]

    destino.write_text("\n".join(lineas) + "\n", encoding="utf-8")
    return total
