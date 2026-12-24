# Etapa 5: audiovisual en Remotion (primera parte)

## Qué cambió
| Archivo | Cambio |
|---|---|
| `remotion/src/escenas/ambientes.tsx` (Heroe) | **Zona segura.** La pastilla de "momento" estaba en y 1555-1630, donde Reels, TikTok y Facebook ponen su descripción. En las tomas de lado ahora va debajo de las notas, en el lado libre. En la toma centrada se subió todo: el frasco termina en 1150, las notas en 1175 y el momento en 1350-1435. |
| `remotion/src/escenas/cierre.tsx` | El bloque del nombre, el CTA y cocoycuero.com subió 70 px; el enlace queda en 1350-1430, dentro de la zona segura de todas las apps. |
| `remotion/src/Episodio.tsx` | **Cámara.** Cada toma hace un acercamiento muy lento (3.5 % de toda la toma, con curva suave). Da sensación de profundidad sin marear y sin efectos bruscos, como pidió Jorge. Se apaga con `"camara": false` en el guion. |
| `remotion/src/escenas/ambientes.tsx` (DiaNoche) | **Insignia "VS"** en la línea que divide la pantalla, con un pequeño rebote al entrar. Se activa con `"vs": true`; `planear.py` la pone sola en batallas y comparativas. |
| `versiones.py` | Posiciones actualizadas para la revisión de zonas seguras. |

## Pruebas
- Revisé 8 cuadros de la batalla y de la familia Hawas con líneas en y 1440 (límite de TikTok y Facebook) y
  y 1500 (límite de Instagram): ningún texto importante queda debajo.
- La insignia VS se ve en la batalla Hawas contra Sillage.
- Las 6 producciones existentes siguen dibujándose con el código nuevo.
- `py versiones.py` ya no reporta la pastilla ni el enlace fuera de zona; solo la marca de agua, que está
  abajo a propósito.

## Pendiente de esta etapa (no se declara terminado)
- **Cortes al ritmo de la música**: `componer.py` conoce el tempo, pero Remotion todavía no lo usa.
- **Biblioteca de estilos visuales** (editorial, premium, lifestyle, documental…) como paletas, luces y tipografías
  que se elijan en la ficha. Hoy el estilo sale del "mundo" de cada perfume.
- **Partir `ambientes.tsx`** (unas 770 líneas) en fondos, objetos y escenas.
- **Fondos con IA**: necesitan una clave de Gemini. El frasco seguiría siendo la foto real encima.
- **Animación de ingredientes**: hoy las notas entran con un resorte suave; falta que se muevan de forma
  propia (que la canela gire, que caigan gotas en lo acuático).
- En la pantalla dividida, el frasco de abajo llega hasta y 1640: es producto y no texto, pero en TikTok queda
  parcialmente detrás de la descripción.
