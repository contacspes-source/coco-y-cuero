# Etapa 7: interfaz del estudio creativo

## Cómo se abre
```
py estudio/servidor.py
```
Se abre el navegador en http://127.0.0.1:8765. Solo funciona en tu computadora: nadie de afuera puede
entrar. No hay que instalar nada, porque usa Python estándar y una sola página HTML con las fuentes de la marca
(Cinzel y Figtree), que ya están en `fuentes/`.

## Módulos
| Módulo | Qué haces ahí |
|---|---|
| Tablero | Ves todas las producciones como **frascos que se llenan de ámbar** conforme avanzan por Idea → Guion → Dirección creativa → Producción → Revisión → Aprobación → Publicación → Análisis. Si un video está bloqueado por el control de calidad, su frasco se pone rojo. |
| Dirección creativa | Eliges el perfume o perfumes, el objetivo (A-F) y, si quieres, el formato y el guionista. "Planear video" corre `planear.py` y no gasta voz. |
| Guiones | Lees lo que dice la voz en cada toma y qué escena sale. |
| Producción | Ves lo que está corriendo y sus últimas líneas; se actualiza sola cada 4 s. |
| Biblioteca de escenas | Las escenas que sabe dibujar Remotion y las fichas de perfume, con su foto y si sus notas están verificadas. |
| Biblioteca de música | Escuchas la música propia y los efectos (el "whoosh" no aparece). |
| Anuncios | El video, la ficha creativa completa y los botones: producir prueba (gratis), producir con voz (pide confirmación por el costo), revisar calidad, hacer versiones y **aprobar**. Aprobar solo se activa si el QC no tiene errores críticos. |
| Control de calidad | El resultado de cada video y sus errores críticos. |
| Publicaciones | Los textos por plataforma con su botón para copiar, los avisos de zona segura y "Ya lo publiqué", que pasa la producción a "Publicación". **No publica nada por sí solo.** |
| Analítica | El formulario para guardar los números de cada publicación y el reporte "qué está funcionando". |
| Configuración | Si están las claves de ElevenLabs, Gemini y Meta (solo dice "configurada" o "falta", nunca muestra el valor). |

## Seguridad
- Escucha solo en 127.0.0.1. Las acciones (POST) se rechazan si no vienen de la propia página.
- Solo sirve archivos de `anuncios/`, `producciones/`, fotos de productos, música, efectos, fuentes y
  resultados. Nunca entrega `.env`.
- Los botones corren los mismos programas de siempre y guardan su salida en `estudio/trabajos/`.

## Pruebas
- Abrí los 11 módulos en el navegador y todos cargan con datos reales: 6 producciones, 14 perfumes, 13
  formatos y 8 guionistas.
- En Anuncios → Hawas, "Revisar calidad" corrió `qc.py` y Producción mostró "APROBADO, 0 críticos".
- En Dirección creativa, Hawas Black con objetivo C armó un plan de "curiosidad" con gancho, guion y CTA. Lo
  borré después para no dejar basura.
- Configuración muestra ElevenLabs "configurada", y Gemini y Meta "falta".
- No toqué "Aprobar" ni "Ya lo publiqué": esas decisiones son de Jorge.

## Limitaciones
- La interfaz no edita guiones a mano; para cambiar una frase se edita `anuncio.json`. Es un buen siguiente paso.
- Es para usarse en la computadora. En el celular se ve, pero está pensada para pantalla grande.
