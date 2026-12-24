# Etapa 1: limpieza y base (24 dic 2026)

## Qué se cambió
| Archivo | Cambio |
|---|---|
| `remotion/src/escenas/Bosque.tsx`, `Legion.tsx`, `Rio.tsx` | Borrados: eran escenas del canal romano y nadie las usaba. |
| `remotion/src/piezas.tsx` | De 409 a 88 líneas. Quedan la cámara por capas, la niebla, el polvo de luz y la viñeta; se quitaron legionarios, cráneos, cuervos, casas romanas, etc. |
| `remotion/src/estilo.ts` | Sin los colores por "era" ni el parpadeo de antorchas. |
| `remotion/package.json` | Se llama `coco-y-cuero-remotion`. |
| `generar.py` y `pipeline/codigo.py`, `miniatura.py`, `subtitulos.py`, `imagenes.py` | `anio` y `era` ya no son obligatorios. Los guiones viejos que los traen siguen funcionando. |
| `pipeline/estado.py` (nuevo) | `estado.json` y `registro.log` por producción: pasos hechos con su huella, errores con detalle, y etapa del flujo Idea → … → Análisis. |
| `producir.py` | Usa el estado: si el guion no cambió y el video existe, **no vuelve a renderizar**; igual con las copias. `--forzar` repite todo. Une los datos de `datos/perfumes/`. La tabla de YouTube ya no dice "más de 60 s" a un video corto. Usa los certificados de Windows. |
| `datos/actualizar_perfumes.py` (nuevo) | Crea `datos/perfumes/<id>.json` con lo que dice el catálogo (marca, concentración, género, acordes con fuerza) más lo visual de las familias. Conserva lo escrito a mano (fuentes, verificado, historia). |
| `datos/perfumes/*.json` (nuevos) | 14 fichas: Hawas ×5, Club de Nuit ×4, Jean Paul Gaultier ×5. |
| `CLAUDE.md` | Duración según objetivo (no "15 a 30 s"), reglas reunidas, cómo reanudar. |

## Pruebas
- Las 5 producciones anteriores se dibujan igual con el código limpio: se renderizó un cuadro de cada una
  con sus `props.json` originales y todas salieron bien.
- `producir.py` arma exactamente el mismo `anuncio.json` que antes para Hawas, Le Male y Club de Nuit
  (comparación campo por campo), así que los videos viejos se pueden volver a hacer idénticos.
- Producción completa de Hawas con la voz real tomada de la caché: 36 frases guardadas antes y después, así
  que no se gastaron créditos. El video dura 85.6 s, igual que el entregado; el audio tiene un promedio de
  -18.1 dB y un pico de -1.5 dB, así que la voz es real y no silencio. El render tardó 4 min 43 s.
- Segunda corrida sin cambios: se saltó el render y las copias, y terminó en 2 s. `estado.json` quedó en la
  etapa "revision", sin errores.

## Limitaciones
- Las fichas de perfume traen `"verificado": false`: sus acordes vienen del catálogo propio. Para marcar una
  como verificada hay que confirmar las notas en la página de la marca o en Fragrantica y anotar la url.
- El catálogo da acordes generales (dulce, amaderado, especiado). Las notas puntuales que usan los guiones
  (manzana, cardamomo…) siguen escritas a mano en las familias; el control de calidad de la etapa 3 las
  comparará con la ficha.
- `pipeline/imagenes.py` y `render.py` (motor de imágenes con IA) se conservan para cuando haya clave de Gemini.
