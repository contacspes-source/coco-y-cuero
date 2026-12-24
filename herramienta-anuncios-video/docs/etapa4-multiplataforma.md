# Etapa 4: versiones multiplataforma

## Cómo se usa
```
py versiones.py "producciones/2026-12-24 batalla hawas"
```
Usa un solo render: solo recorta, vuelve a codificar y adapta los textos. No gasta voz ni repite el render.
Lo deja en `<carpeta>/versiones/`:

| Carpeta | Qué trae |
|---|---|
| `instagram_reels/` | video.mp4 (1080x1920, 30 fps, unos 3.5 Mbps), portada.png y texto.txt con "link en el perfil" y hasta 5 hashtags |
| `facebook_reels/` | igual, con el enlace directo a cocoycuero.com y hasta 3 hashtags; avisa si dura más de 90 s |
| `tiktok/` | igual, con un texto corto (gancho y hashtags) |
| `instagram_stories/` | historia_01.mp4, historia_02.mp4… en partes de 15 s o menos, **siempre cortadas en un cambio de toma**, y texto.txt que dice qué sticker de enlace y de encuesta poner |
| `zonas_seguras.md` | qué elementos del video quedan debajo de los botones de cada app |
| `versiones.json` | todo junto, para `publicar_meta.py` y el tablero |

Las medidas, la duración ideal, las zonas seguras y el límite de hashtags salen de `estudio/plataformas.json`
(revisión de diciembre de 2026). Las apps cambian, así que hay que revisarlo cada semestre.

## Pruebas
- Batalla Hawas contra Sillage (22 s): 3 videos, 3 portadas, 3 textos y 2 historias, cortadas en 0-14.1 s y
  14.1-22.1 s.
- Familia Le Male (89 s): las mismas versiones y 8 historias, todas de 15 s o menos y cortadas entre tomas.
  Avisa que para alcance conviene de 15 a 45 s.

## Hallazgo importante (se arregla en la etapa 5)
La revisión de zonas seguras encontró que dos textos de los videos quedan donde la app pone sus botones:
- La pastilla de "momento" de la escena heroe ("Para la playa y el calor") está en y 1555-1630. En Reels,
  TikTok y Facebook la tapa la descripción.
- En Facebook y TikTok, el enlace cocoycuero.com del cierre (y 1420-1500) queda en el borde de la zona tapada.

La marca de agua de abajo es pequeña y se dejó ahí a propósito. La etapa 5 sube esos dos elementos.

## Limitaciones
- El ritmo no cambia por plataforma, porque acelerar el video cambiaría la voz. Para TikTok, la variante más
  corta se pide desde la ficha, escogiendo un formato de 15 a 30 s.
- Las posiciones de los elementos se tomaron leyendo el código de las escenas y midiendo un cuadro; no se
  miden en cada video.
- Para YouTube Shorts sirve el mismo video de TikTok.
