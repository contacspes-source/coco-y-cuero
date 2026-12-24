# Etapa 2: dirección creativa, guionistas, ganchos, formatos y CTA

## Cómo se usa
```
py estudio/planear.py --perfume 9 --objetivo A                       # el estudio escoge formato, guionista y gancho
py estudio/planear.py --perfume 9 72 --formato batalla               # tú escoges el formato
py estudio/planear.py --perfume 40 --objetivo B --producir --prueba  # planea y produce (sin voz, gratis)
py estudio/planear.py --perfume 40 --objetivo B --producir           # con voz real
```
Objetivos: A descubrimiento, B entretenimiento, C educación, D consideración, E conversión, F fidelización.
Cada plan queda en `producciones/<fecha> <formato> <perfume>/` con:
- `ficha.json`: la ficha de dirección creativa con los 16 campos (objetivo, público, perfil del espectador,
  perfume, familia olfativa, concepto, emoción, gancho con 2 alternativas, narrativa, estilo visual, dirección
  fotográfica, música, voz, duración, CTA, plataforma), más los datos usados y sus fuentes.
- `anuncio.json`: el guion que entiende `generar.py`.
- `estado.json`: la etapa en el flujo Idea → … → Análisis.

## Archivos nuevos
| Archivo | Qué es |
|---|---|
| `estudio/formatos.json` | 13 formatos: perfumes que hablan, batalla, ¿cuál elegirías?, personalidad, confesiones, situaciones, curiosidades, errores, comparativas, recomendaciones, historia de marca, humor y el recorrido por familia de diciembre. Cada uno con concepto, funciones, número de perfumes, duración, tipos de gancho, guionistas, estilo visual, emoción, estructura de tomas y variantes. |
| `estudio/guionistas.json` | 8 perfiles con tono, ritmo, palabras que evitan, ajustes de voz y frases por papel. |
| `estudio/ganchos.json` | Ganchos de cuatro tipos: curiosidad, identificación, sorpresa y reto. |
| `estudio/ctas.json` | Funciones A-F con su meta y duración, y 2 CTA por función. Solo E vende directo. |
| `estudio/plataformas.json` | Medidas, duración ideal y zonas seguras de Reels, Stories, FB Reels y TikTok (para la etapa 4). |
| `estudio/planear.py` | El departamento creativo. |
| `estudio/usados.json` | Se crea solo: qué ganchos y formatos se usaron y cuándo, para no repetir. |
| `producir.py` | Ahora expone `render_y_copias()`, que usan tanto las familias como los planes. |

## Reglas que el código hace cumplir
- **Sin datos inventados.** Una frase solo se usa si TODOS sus datos existen en la ficha del perfume. Si falta
  una nota o la historia, esa frase se descarta. El formato "historia de marca" no se ofrece si la ficha no
  tiene `historia`.
- **No repetir.** No usa un gancho que se haya usado en 30 días ni el mismo formato de la última semana, si
  hay otro posible.
- **Aprender.** Si existe `estudio/aprendizaje.json` (etapa 6), prefiere los formatos, ganchos y guionistas
  con mejor resultado.
- Al revisar las frases se quitaron las que afirmaban cosas sin prueba: el orden de salida y fondo de las notas,
  "es de los que más piden", "el más versátil", "dos disparos bastan" y los ganchos que prometían una
  explicación que el video no da.

## Pruebas
- Seis planes con perfumes y objetivos distintos (Hawas, Sillage, Le Male Elixir, Hawas Ice, Club de Nuit
  ×3 y Le Beau Le Parfum). Cada uno salió con formato, guionista y gancho distintos, y todos los textos
  usan solo datos de las fichas.
- Producción completa de una batalla Hawas contra Sillage en modo prueba (sin voz): 22.2 s, 5 tomas, con
  pantalla dividida, cada perfume en su mundo, la pregunta y el cierre. Revisé los cuadros uno por uno y se ven
  bien. La batalla todavía no tiene un letrero "VS"; eso entra en la etapa 5, la audiovisual.

## Limitaciones
- Los textos salen de plantillas escritas por mí, no de una IA que escriba en cada corrida. Son seguras y no
  inventan, pero se repiten con el tiempo. Hay que ampliar el banco de frases o conectar un modelo de
  lenguaje que solo pueda usar los datos de la ficha.
- El público y el perfil del espectador son genéricos (salen del género y la categoría del catálogo) mientras
  no haya analítica.
- Las notas de los guiones vienen de las familias, escritas a mano; ninguna ficha está `verificado: true`.
