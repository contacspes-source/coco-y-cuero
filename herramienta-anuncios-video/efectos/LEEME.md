# Efectos de sonido

Aquí viven los efectos (viento, lluvia, espadas, multitudes...). La lista completa, con su tipo y
volumen, está en `catalogo.json`. Para ver cuáles tienes y cuáles faltan:

```
python efectos.py
```

## Dos tipos de efecto

- **ambiente**: suena en bucle durante toda la toma, con entrada y salida suaves (viento, lluvia,
  multitud, latido). Con `"tomas": 3` dura tres tomas seguidas.
- **golpe**: suena una vez (espadas, impacto, campana, trueno). Con `"momento": 1.5` empieza 1.5
  segundos después de que arranca la toma.

## Cómo se piden en el guion

```json
{
  "id": 3,
  "voz": "La lluvia no paraba. Y entonces, sonaron los cuernos.",
  "escena": "ep016_emboscada",
  "efectos": ["lluvia", {"sonido": "cuerno", "momento": 1.8}]
}
```

También puedes cambiar el volumen de un efecto solo en esa toma: `{"sonido": "lluvia", "volumen": 0.2}`.
**Regla del canal:** 1 ambiente y 1 o 2 golpes por toma como máximo. Más que eso tapa la voz.

## De dónde salen los efectos (de gratis a con costo)

### 1. Básicos sintetizados (gratis, ya incluidos)

`viento`, `lluvia`, `dron`, `latido`, `reloj`, `impacto`, `whoosh` y `campana` ya están en esta
carpeta. Los fabricó `python efectos.py --basicos` con ffmpeg, sin derechos de nadie. Son sencillos;
si consigues uno mejor, lo reemplazas (ver abajo).

### 2. Descargados de Pixabay (gratis)

1. Entra a [pixabay.com/sound-effects](https://pixabay.com/sound-effects/).
2. Escribe en inglés lo que buscas, por ejemplo `sword clash` o `crowd medieval`.
3. Dale play, y cuando te guste da clic en **Download** (Descargar).
4. Renombra el archivo con el nombre exacto del catálogo, por ejemplo `espadas.mp3`.
5. Muévelo a `C:\Videos dC\efectos\descargados\` (crea la carpeta si no existe).

Lo que está en `descargados\` **gana** sobre el básico del mismo nombre. Esa carpeta no se sube a
GitHub, así que en tu otra PC tendrás que copiarla a mano.

La Biblioteca de audio de YouTube también tiene una pestaña **Efectos de sonido** con el mismo
procedimiento de `musica/LEEME.md`.

### 3. Creados con ElevenLabs (cuesta créditos, una sola vez)

```
python efectos.py --elevenlabs            # todos los que falten (espadas, multitud, caballos...)
python efectos.py --elevenlabs espadas    # solo uno
```

Te dice cuántos segundos va a generar y te pregunta antes de gastar. ElevenLabs cobra por segundo de
sonido, y tus créditos del plan Starter casi se van en la voz del short diario. Por eso cada efecto
se crea **una sola vez** y se guarda aquí: los videos lo reusan para siempre sin volver a pagar. Los
efectos creados con tu cuenta de ElevenLabs sí se suben a GitHub.

Para ver cuántos créditos te quedan: entra a [elevenlabs.io](https://elevenlabs.io), da clic en tu
nombre (abajo a la izquierda) → **Subscription**. Hazlo a principio de mes, cuando se renuevan.

## Agregar un efecto nuevo

Agrega una línea a `catalogo.json` con su nombre, `tipo`, `volumen` (0.2 bajito, 0.6 fuerte),
`origen` y un `prompt` en inglés (por si lo creas con ElevenLabs). Luego descárgalo o créalo.
