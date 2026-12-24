# Etapa 6: analítica y aprendizaje

## Cómo se usa
1. Publicas el video y, después de 3 a 7 días, copias los números de las estadísticas de la app:
```
py resultados/analitica.py registrar "producciones/2026-12-24 batalla hawas" --plataforma instagram_reels --reproducciones 1800 --retencion 42 --finalizacion 18 --compartidos 12 --guardados 30 --comentarios 8 --visitas-perfil 40 --seguidores 9 --clics 15 --conversaciones 3 --pedidos 1
```
   El formato, la función, el gancho, el guionista y la duración se llenan solos desde la ficha. Todo queda en
   `resultados/publicaciones.csv`, que se abre en Excel, y la producción pasa a la etapa "análisis".
2. Cada semana:
```
py resultados/analitica.py aprender
```
   Escribe `resultados/reporte.md` (para leer) y `estudio/aprendizaje.json` (para el estudio).

## Cómo aprende sin confundir vistas con ventas
Cada publicación recibe **dos calificaciones separadas**, siempre por cada 1,000 reproducciones, para que un
video viral no aplaste a uno pequeño que sí vendió:
- **Audiencia:** retención, finalización, compartidos (×3), guardados (×2), comentarios y seguidores nuevos.
- **Clientes:** clics, visitas al perfil (×0.3), conversaciones (×5) y pedidos (×20).

Se agrupan por formato, tipo de gancho, guionista, función y plataforma. Un grupo solo cuenta cuando tiene al
menos 2 publicaciones. `planear.py` usa la calificación de **audiencia** para los objetivos A, B, C y F, y la de
**clientes** para D y E. La rotación tiene prioridad: no repite el formato de la última semana aunque sea el
mejor calificado.

## Pruebas (con números inventados en un archivo aparte, que no quedó en el CSV real)
- Se registraron 4 publicaciones: la batalla en Reels y TikTok, con muchas vistas y pocos clics, y las familias
  Hawas y Le Male, con pocas vistas y más mensajes y pedidos.
- El reporte separó bien los dos ejes. La batalla ganó en audiencia (82.3 contra 39.9) y las familias en clientes
  (79.2 contra 1.8).
- `planear.py` leyó el aprendizaje sin errores. Por la rotación eligió la comparativa para el objetivo D y la
  confesión para el B.
- Las carpetas de prueba se borraron y los `estado.json` reales volvieron a la etapa "revisión".

## Limitaciones
- Por ahora los números se copian a mano. Leerlos solos de Meta (Instagram y Facebook Insights) necesita el
  token de `docs/meta.md`; TikTok necesita su propia API para empresas.
- Los "pedidos atribuibles" dependen de que preguntes al cliente de dónde viene, o de usar en cada video un
  enlace con `?q=` (ya viene en los textos de Facebook) y contarlo en la web.
- Los pesos (×3, ×5, ×20) son un punto de partida razonable, no una verdad; se pueden ajustar en `tasas()`.
