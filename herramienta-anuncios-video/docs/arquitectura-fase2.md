# Fase 2: arquitectura propuesta y roadmap

Principio: no se reescribe el motor. `generar.py`, `pipeline/voz.py`, `pipeline/audio.py` y Remotion siguen
igual; se agregan capas antes (planear) y después (revisar, publicar, aprender). Sin dependencias nuevas:
Python estándar, ffmpeg, la librería de imágenes que ya se usa (Pillow) y Remotion.

## Flujo de una producción
```
Idea ─► Ficha creativa ─► Guion ─► Producción ─► Revisión (QC) ─► Aprobación ─► Publicación ─► Análisis
         estudio/fichas    guionistas  generar.py   qc.py           Jorge         publicar_meta  resultados
                                                                                                     │
                     ◄──────────── aprendizaje: qué formatos, ganchos y CTA funcionan ◄──────────────┘
```
Cada producción vive en `producciones/<id>/` con un `estado.json` (etapa actual, fechas, errores), que sirve
para reanudar y para el tablero.

## Carpetas nuevas
```
datos/perfumes/<id>.json     Un archivo por perfume: notas, familia olfativa, concentración, año, perfumista,
                             FUENTES (url de la marca o Fragrantica) y campos "verificado": true/false.
                             El guion solo puede citar datos verificados.
estudio/
  formatos/*.json            Batalla, ¿cuál elegirías?, curiosidad, errores al elegir, perfume según
                             personalidad, situaciones, historia de marca, recomendación... Cada uno trae
                             estructura de tomas, duración, tipos de gancho, estilo visual y CTA sugeridos.
  guionistas/*.json          Los 8 perfiles: tono, ritmo, palabras que usa y que evita, voz de ElevenLabs.
  ganchos.json               Banco de ganchos por tipo (curiosidad, identificación, sorpresa, reto), con
                             plantillas y un registro de cuáles ya se usaron, para no repetir.
  ctas.json                  CTA por función (A descubrimiento … F fidelización).
  plataformas.json           Reels, Stories, FB Reels, TikTok: resolución, duración máxima, zonas seguras
                             (márgenes donde la app tapa con botones), límite de hashtags.
producciones/<id>/
  ficha.json                 Ficha de dirección creativa (los 16 campos que pediste).
  anuncio.json               Lo que hoy ya existe, generado desde la ficha.
  versiones/<plataforma>.mp4
  qc.json + qc.md            Reporte de calidad.
  estado.json
resultados/publicaciones.csv Una fila por publicación: fecha, plataforma, formato, gancho, CTA, función,
                             vistas, retención, guardados, compartidos, comentarios, clics, mensajes, pedidos.
```

## Módulos nuevos (Python)
| Módulo | Qué hace |
|---|---|
| `estudio/planear.py` | Del objetivo y el perfume, propone 2 o 3 fichas (formato + guionista + gancho) y escoge según lo que mejor ha funcionado en `resultados/`. |
| `estudio/guion.py` | Arma las tomas desde la ficha y el formato; solo usa datos verificados del perfume. |
| `qc.py` | Control de calidad. Bloquea si algo crítico falla. |
| `versiones.py` | Saca Reels, Stories y TikTok del mismo render (recorte, subtítulos dentro de zona segura, duración). |
| `aprender.py` | Lee `resultados/` y reporta qué funciona para audiencia y qué para ventas, por separado. |
| `estudio/servidor.py` | Interfaz local en el navegador (servidor de Python estándar + una página HTML). |

## Qué revisa el control de calidad
- **Crítico (bloquea):** foto del frasco menor a 900 px; texto cortado o fuera de zona segura; voz o
  subtítulos desfasados más de 0.3 s; nota olfativa sin fuente; audio fuera de -16 a -12 LUFS o con picos
  arriba de -1 dB; duración fuera del rango del formato; sin CTA; menciones prohibidas (precio inventado, "en
  existencia", Baccarat, promesas absolutas).
- **Aviso:** nitidez baja (varianza del laplaciano); cuadros muy oscuros o muy claros; mismo gancho usado hace
  menos de 30 días; ortografía con un diccionario propio de marcas y notas.

## Remotion (fase audiovisual)
- Partir `ambientes.tsx` en `biblioteca/fondos`, `biblioteca/objetos` (frasco, icono, celular) y
  `biblioteca/escenas`.
- Cámara: acercamiento lento, paneo y paralaje por capas como componente `<Camara>` reutilizable.
- Cortes al ritmo: `componer.py` exporta los tiempos de compás y las transiciones caen sobre ellos.
- Estilos visuales (editorial, premium, lifestyle, sensorial, minimalista, humor…) como paletas, luces y
  tipografías que se eligen en la ficha.
- Fondos con IA: solo si hay clave de Gemini, y solo el fondo; el frasco siempre es la foto real encima.
- Borrar lo heredado de Videos d.C. (Bosque, Legion, Rio, piezas romanas, render ASS, `anio`/`era`).

## Roadmap
| Etapa | Qué entrega | Toca |
|---|---|---|
| 1. Limpieza y base | Quitar el código romano, `datos/perfumes/` con fuentes, `estado.json` y reanudar, registro de errores. Los 5 anuncios viejos se siguen pudiendo volver a hacer. | generar.py, producir.py, remotion |
| 2. Dirección creativa y guionistas | Fichas, 8 guionistas, banco de ganchos y CTA, 6 formatos iniciales. | estudio/ |
| 3. Control de calidad | `qc.py` con reporte por video; bloquea los críticos. | qc.py |
| 4. Multiplataforma | Versiones Reels, Stories, TikTok y FB con zonas seguras y textos propios. | versiones.py, producir.py |
| 5. Audiovisual | Biblioteca partida, cámara, ritmo, estilos. | remotion/src |
| 6. Analítica | CSV de resultados, `aprender.py`; Meta Insights automático cuando haya token. | resultados/, aprender.py |
| 7. Interfaz de estudio | Tablero local con las etapas Idea → Análisis y los módulos que pediste. | estudio/servidor.py |

Cada etapa termina con: lista de archivos tocados, una producción de prueba (`--prueba`, sin gastar voz),
el QC aprobado y un commit en `anuncios-video`.

## Lo que necesito de Jorge (no bloquea empezar)
- Fotos de los frascos de 1500 px o más, si las tiene o las puede pedir al proveedor.
- Una clave de Gemini, solo si quiere fondos generados.
- El token de Meta (docs/meta.md) para publicar y leer métricas automáticamente.
- El final de su mensaje, que se cortó en el paso 5.
