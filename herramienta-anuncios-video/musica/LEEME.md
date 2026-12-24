# Música de fondo

El generador elige la música según el **tono** del episodio. Cada tono es una carpeta:

| Carpeta | Para qué episodios | Qué buscar en la biblioteca |
|---|---|---|
| `misterio/` | Lo normal del canal: secretos, conspiraciones, presagios | Mood "Dark", género "Ambient" o "Cinematic" |
| `tension/` | Traiciones, juicios, algo que está por pasar | Mood "Dark" o "Dramatic", algo con pulso |
| `batalla/` | Guerras, emboscadas, rebeliones | Mood "Dramatic" o "Angry", género "Cinematic" con percusión |
| `epico/` | Coronaciones, victorias, grandes obras | Mood "Inspirational" o "Dramatic", género "Cinematic" |
| `triste/` | Muertes, desastres, pestes | Mood "Sad", género "Ambient" o "Classical" |
| `calma/` | Inventos, viajes, vida diaria | Mood "Calm", género "Ambient" |

En el guion pones `"tono": "batalla"` y el generador toma una pista de `musica/batalla/`. Si en esa
carpeta hay varias, cada episodio usa una distinta (siempre la misma para ese episodio), así no
suena igual todos los días. Pon **3 o 4 pistas por carpeta** para tener variedad.

La música **baja sola cuando habla el narrador** y sube un poco en las pausas, no tienes que ajustar
nada. Si quieres una pista concreta: `"musica": "batalla/tambores_de_guerra.mp3"`. Si quieres la
música más baja o más alta en un episodio: `"volumen_musica": 0.2` (lo normal es 0.3).

## Música propia hecha con código (ya incluida para tensión)

`musica/tension/` ya trae 4 pistas compuestas con código por `componer.py`: `propia_pulso`,
`propia_latido`, `propia_reloj` y `propia_cuerdas`. Son nuestras (nadie puede reclamarlas), así que
sirven en YouTube, TikTok y Reels, y sí se suben a GitHub. Para volver a crearlas:

```
python componer.py tension
```

Cada pista se arma por capas (dron grave, pulso de cuerdas, acordes, tic-tac, tambores y subidas de
ruido) y crece igual que un short: entrada suave, crece, todo, respiro, todo y cierre. Empiezan y
terminan en el mismo acorde para que el bucle no se note en los videos largos. Suenan más sencillas
que una orquesta real: si encuentras pistas mejores en la biblioteca, ponlas junto a ellas.

## Paso a paso: bajar música de la Biblioteca de audio de YouTube (recomendado)

Es gratis, se puede monetizar y YouTube dice que esa música **no recibe reclamos de Content ID**.
Se hace desde la computadora.

1. Entra a [studio.youtube.com](https://studio.youtube.com) con la cuenta del canal.
2. En el menú de la izquierda, hasta abajo, da clic en **Biblioteca de audio** (Audio Library).
3. Arriba deja la pestaña **Música** (Music).
4. Da clic en la barra **Buscar o filtrar la biblioteca** y elige:
   - **Atribución** → **No se requiere atribución** (así no tienes que poner créditos en cada video).
   - **Estado de ánimo** (Mood) → el de la tabla de arriba, por ejemplo "Dark".
5. Dale play (▶) a varias. Busca pistas **sin voces cantadas** y que no tengan cambios bruscos.
6. Para bajar una, pasa el mouse sobre la fila y da clic en **Descargar** (la flecha ↓, a la derecha).
7. Mueve el `.mp3` de tu carpeta Descargas a `C:\Videos dC\musica\<tono>\`, por ejemplo
   `C:\Videos dC\musica\misterio\`. El nombre del archivo no importa.

**Ojo con TikTok e Instagram:** YouTube solo garantiza su música dentro de YouTube. Para los shorts
que también subes a TikTok o Reels, lo más seguro es usar pistas que digan "No se requiere
atribución" y guardar en `fuentes_musica.txt` (en esta carpeta) de dónde salió cada una, por si
alguna vez te piden comprobarlo.

## Otra opción: Pixabay Music

[pixabay.com/music](https://pixabay.com/music/) también es gratis y permite uso comercial. Algunas
pistas de Pixabay **sí** han recibido reclamos de Content ID en YouTube, así que si usas una, baja
también su certificado de licencia (aparece al descargar) y guárdalo junto a la pista.

## Importante

- Los archivos de música **no se suben a GitHub** (la licencia te deja usarlos en tus videos, no
  repartirlos). Por eso, si trabajas en tu otra PC, copia la carpeta `musica\` a mano (USB o Drive).
- Si una carpeta de tono está vacía, el generador usa cualquier otra música que encuentre; si no hay
  ninguna, el video sale sin música y lo avisa.
