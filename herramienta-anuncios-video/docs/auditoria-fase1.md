# Fase 1: auditoría de herramienta-anuncios-video (24 dic 2026)

Lo que se revisó: los 45 archivos de código (unas 5,900 líneas sin contar package-lock), las 3 familias, los 5
anuncios producidos y la documentación. No se cambió nada.

## Resumen
La herramienta sirve: produce de punta a punta un anuncio vertical de calidad aceptable, con voz, música propia,
subtítulos, portada y texto para publicar, por unos centavos de ElevenLabs. Su debilidad no está en el motor,
está en lo que hay alrededor. Viene de un canal de historia romana y arrastra ese código. Hace un solo tipo de
video (un recorrido por una familia), no sabe para qué es cada video y no aprende de lo que ya se publicó.

## Arquitectura actual
```
familias/*.json ──► producir.py ──► anuncios/<mes familia>/anuncio.json ──► generar.py
  (datos + trama)    (catálogo web,     (guion de tomas)                     ├ pipeline/voz.py    ElevenLabs + caché por frase
                      fotos, guion,                                          ├ pipeline/audio.py  música + efectos, -14 LUFS
                      paquete publicar)                                      └ pipeline/codigo.py ► remotion/ (React, 1080x1920)
publicar_meta.py: Graph API, FB + IG Reels (dry-run sin --si-publicar)
```
Lo que funciona y se conserva: la caché de voz, la mezcla de audio, el render con Remotion, la trama libre por
tomas, la quita de fondo y la paquetería de publicación.

## Diagnóstico priorizado

### Crítico: frena el objetivo de negocio
1. **Un solo formato.** Todo es "familia de 4 a 6 perfumes en 85 s". No hay batallas, "¿cuál elegirías?",
   curiosidades ni videos de un solo perfume. El objetivo y el público no se declaran en ningún lugar.
2. **Duración contradictoria.** `CLAUDE.md` dice "15 a 30 s"; los cinco anuncios duran de 70 a 89 s porque Jorge
   pidió 1:30. Para descubrimiento en Reels y TikTok conviene de 20 a 45 s. Lo largo sirve para
   consideración. Se necesita una duración por objetivo, no una sola.
3. **Sin control de calidad.** Nada revisa automáticamente la nitidez de la foto, si un texto se corta, la
   ortografía, el volumen o el CTA. Hawas Ice salió ilegible y lo detectó Jorge, no la herramienta.
4. **Sin analítica.** No se guarda cuántas vistas, guardados o mensajes trajo cada video, así que no se puede
   saber qué gancho funciona.
5. **Datos olfativos sin fuente.** Las notas de `familias/*.json` se escribieron a mano. No hay campo de
   fuente por perfume (Fragrantica, la marca), así que nadie puede comprobar que no se inventó una nota.

### Alto: calidad visual y narrativa
6. **Fotos chicas.** Las del catálogo miden unos 500 px; se agrandan a 1200 px con nitidez artificial. Es el
   mayor límite de calidad y no se arregla con código: hacen falta fotos de 1500 px o más.
7. **Cámara casi fija.** Solo hay flotación y fundidos de 10 cuadros. Falta un acercamiento lento, paneo y
   paralaje entre capas, que dan sensación de 3D sin cambiar el estilo.
8. **Sin sincronía con la música.** Los cortes siguen a la voz, no al ritmo. `componer.py` sabe el tempo, pero no
   lo comunica a Remotion.
9. **Personas muy simples.** Las siluetas no tienen cara (a propósito) y casi no se mueven. No hay
   generación de fondos con IA porque no hay clave de Gemini (`pipeline/imagenes.py` existe pero no se usa).
10. **Ganchos escritos a mano.** No hay un banco de ganchos ni variantes para probar.

### Medio: mantenimiento
11. **Código heredado de Videos d.C.** `Bosque.tsx`, `Legion.tsx`, `Rio.tsx`, casi todo `piezas.tsx`
    (legionarios, cráneos, cuervos), `pipeline/render.py`, `subtitulos.py` (ASS), `miniatura.py`, y el campo
    obligatorio `anio`/`era` en `generar.py`. `producir.py` pone `"anio": "", "era": 0` solo para pasar la
    validación.
12. **`ambientes.tsx` concentra todo** (755 líneas): mundos, frasco, personas y escenas. Hay que partirlo en
    biblioteca de fondos, objetos y escenas.
13. **Datos y guion mezclados.** La familia guarda a la vez los datos del perfume (notas, color) y el guion (la
    trama). Si el mismo perfume sale en otro formato, hay que copiar sus datos.
14. **Sin reanudar ni registro.** Si falla el render en el minuto 8, se repite todo menos la voz. No hay
    archivo de errores.
15. **No era un repositorio** hasta hoy. Ya está en la rama `anuncios-video`.

### Bajo
16. `remotion/package.json` todavía se llama "videos-dc-remotion".
17. La tabla de publicación dice "más de 60 s" fijo para YouTube aunque el video sea corto.
18. `publicar_meta.py` está completo pero sin probar, porque falta el token de Meta.

## Costos actuales
- **Voz:** unos 1,100 caracteres por anuncio. Una frase repetida no se vuelve a pagar. Con el plan Starter
  (30,000 caracteres al mes) alcanza para unos 25 anuncios nuevos al mes.
- **Render:** de 6 a 9 minutos en esta PC por anuncio de 85 s. Gratis.
- **Música y efectos:** compuestos por código. Gratis y sin derechos de nadie.

## Qué propongo hacer después (fase 2: arquitectura y roadmap)
Separar en tres capas sin reescribir el motor:
- **Datos:** un archivo por perfume, con sus notas y su fuente.
- **Ficha creativa:** objetivo, formato, gancho, perfil del guionista, duración y CTA.
- **Producción:** el `anuncio.json` de hoy.

Encima de eso van los formatos recurrentes, el control de calidad automático, un registro de resultados y, al
final, una interfaz local de estudio.
