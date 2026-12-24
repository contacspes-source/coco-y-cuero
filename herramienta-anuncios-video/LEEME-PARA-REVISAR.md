# Herramienta de anuncios en video de Coco y Cuero: guía para revisarla

Copia de `C:\Coco y Cuero` (24 dic 2026). Faltan, a propósito: `.env` (claves), `remotion/node_modules`
y los videos/audios ya hechos (.mp4/.wav, ~430 MB). Los guiones, textos y portadas sí están.

## Qué hace
Hace anuncios verticales (1080x1920, 30 fps, ~85 s) de una "familia" de perfumes: gancho, cada perfume en su
propio ambiente con sus notas, situaciones con humor ("te pueden odiar en el camión") y un cierre que manda a
cocoycuero.com. Todo se dibuja con código (SVG/React en Remotion) más la foto real del frasco. No usa imágenes
generadas por IA: no hay clave de Gemini.

## Cómo se produce
`py producir.py familias/hawas.json [--prueba]`
1. Lee la familia (`familias/*.json`): perfumes (id del catálogo, notas, color, mundo, lado) y la "trama",
   que es la lista de tomas con su voz y su escena.
2. Baja la foto de cada perfume del catálogo público (https://www.cocoycuero.com/api/catalogo) y le quita el
   fondo blanco (`preparar_foto.py`).
3. `generar.py` hace la voz con ElevenLabs (cada frase queda guardada, así que solo se paga lo nuevo), la
   música (`componer.py`, tono "alegre"), los efectos (`efectos/`), la mezcla a -14 LUFS
   (`pipeline/audio.py`) y el video con Remotion (`remotion/`).
4. Deja `anuncio_para_subir.mp4` (1080p, menos de 20 MB), `portada_clara.png` y `publicar.md`/`publicar.json`
   con los textos por red. `publicar_meta.py` puede subir el Reel a Facebook e Instagram (falta el token de Meta).

## Dónde está cada cosa (para mejorar la calidad)
| Tema | Archivo |
|---|---|
| Escenas y mundos (playa, hielo, ciudad, dorado, fuego, barbería, cita, jardín, oficina, calle), frasco con sombra y reflejo, rocío, camión/elevador, miradas, vitrina, día/noche, celular | `remotion/src/escenas/ambientes.tsx` |
| Dibujos de notas (frutas, especias, maderas) e íconos de momento | `remotion/src/escenas/iconos.tsx`, `ingredientes.tsx` |
| Escenas anteriores (ficha, fila, cierre) | `remotion/src/escenas/claro.tsx`, `cierre.tsx` |
| Catálogo de escenas | `remotion/src/escenas/index.tsx` |
| Transiciones (fundido de 10 cuadros) y marca de agua | `remotion/src/Episodio.tsx` |
| Subtítulos tipo karaoke en burbuja | `remotion/src/Subtitulos.tsx` |
| Quitar el fondo y agrandar fotos (las del catálogo miden ~500 px: el mayor límite de nitidez) | `preparar_foto.py` |
| Guiones y tramas | `familias/*.json`, `anuncios/*/anuncio.json` |
| Música propia | `componer.py`, `musica/` |
| Voz y sus ajustes | `pipeline/voz.py` (campo `voz_ajustes` del guion) |
| Reglas del proyecto | `CLAUDE.md`, `docs/` |

## Lo que el dueño ya pidió (no deshacer)
- Fondo plano y claro, sin efectos de profundidad exagerados; cambios suaves (nada de deslizar ni rebotar).
- Nada de sonido "whoosh" entre perfumes (se usa un toque suave); música alegre y bajita.
- Que varíe el diseño entre perfumes y familias; escenas llamativas con personas; frascos con aire, sin apretar.
- Que hable del perfume (notas, historia, momento de uso), no de precios. El cierre lleva cocoycuero.com.
- Se ve "2D casi 3D": hoy son siluetas planas con luz de borde. Se puede mejorar.

## Límites conocidos
- Las siluetas de personas son simples (sin cara, a propósito) y algo rígidas.
- Las fotos de producto son chicas; con fotos de 1500 px o más mejoraría mucho.
- Con una clave de Gemini en `.env`, `pipeline/imagenes.py` podría generar fondos ilustrados.
