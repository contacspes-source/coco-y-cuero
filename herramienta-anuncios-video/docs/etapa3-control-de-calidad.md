# Etapa 3: control de calidad

## Cómo se usa
```
py qc.py "producciones/2026-12-24 batalla hawas"
py qc.py --todos
```
Deja `qc.json` y `qc.md` en la carpeta del video y anota el resultado en `estado.json`. Si hay un error
crítico, el video queda **NO APROBADO** y el programa termina con código 1. Un video de prueba (sin voz) nunca
se aprueba. "Aprobado por QC" no publica nada: falta el visto bueno de Jorge, que llega en la etapa 7.

## Qué revisa
| Área | Crítico (bloquea) | Aviso |
|---|---|---|
| Producto | Foto de menos de 400 px, o que no existe | Foto de menos de 900 px; poca nitidez; más del 4 % del frasco quedó transparente (etiqueta o tapa comidas por el quitado de fondo) |
| Imagen | Cuadro plano, negro o en blanco | Cuadro muy oscuro o muy claro; nitidez baja del video |
| Audio | Volumen fuera de -17 a -11 LUFS; pico real arriba de -1 dBTP; voz en silencio sin ser prueba | Volumen al borde del rango |
| Sincronía | Subtítulos después del final; huecos o encimados entre tomas | |
| Texto | "En existencia", Baccarat, garantizado, 100 %, "el mejor del mundo", horas de duración prometidas, precios, "solo hoy", réplica o clon | Ortografía de marcas y notas; nombres largos |
| Información olfativa | La voz menciona una nota que no está en ninguna ficha de los perfumes del video | |
| Duración | Más de 20 % fuera del rango del formato | Hasta 20 % fuera |
| CTA | No termina en cierre, o el cierre no invita a nada | |
| Marca | | Sin marca de agua o sin cocoycuero.com |

## Verificación de notas (nuevo en las fichas)
Se agregó `notas_completas` con fuentes externas y `"verificado": true` a 5 fichas: Hawas for Him, Hawas
Black, Le Male, Club de Nuit Intense Man y Club de Nuit Milestone. Las fuentes son la página de la marca,
Parfumo, Notino y tiendas especializadas, y quedan anotadas en cada ficha. `actualizar_perfumes.py` conserva
estos campos cuando se vuelve a correr.

## Pruebas (las 6 producciones que existen)
| Video | Resultado | Por qué |
|---|---|---|
| Familia Hawas | APROBADO | Al principio se bloqueó porque la voz decía cardamomo y cedro y la ficha no los tenía; se verificaron (la marca y Parfumo) y se agregaron. |
| Familia Le Male | APROBADO | Igual con el cardamomo (la tienda lookfantastic lo lista; la marca solo da menta, lavanda y vainilla). |
| Familia Club de Nuit | APROBADO, 5 avisos | Fotos de 418 a 751 px: se ven aceptables, pero con fotos más grandes se verían nítidas. |
| Afnan 9pm y Familia 9 Afnan | NO APROBADO | La familia Afnan no tiene fichas en `datos/perfumes`, así que las notas que dice la voz (lirio, café, incienso…) no tienen respaldo. Hay que crear y verificar esas fichas. |
| Batalla Hawas contra Sillage | PRUEBA | Correcto: no lleva voz. |

Los avisos de foto pequeña se ajustaron después de la primera corrida: el frasco se dibuja de unos 560 a 760 px
de alto, así que una foto de 700 px casi no se estira. Bloquear desde 900 px habría frenado videos que se ven
bien. Ahora el corte crítico está en 400 px.

## Limitaciones
- La fidelidad del producto se revisa sobre la foto (tamaño, nitidez, huecos), no comparando el video cuadro
  por cuadro contra la etiqueta original.
- La ortografía usa una lista corta de errores conocidos, no un diccionario completo.
- La revisión de "texto que se sale de la zona segura" se hace por largo del texto; la revisión por pixel
  llega con las versiones por plataforma (etapa 4).
