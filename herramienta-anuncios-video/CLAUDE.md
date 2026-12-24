# Coco & Cuero Creative Studio (anuncios en video)

Herramienta para planear, producir, revisar y publicar videos verticales de los perfumes que vende Coco y Cuero.
Empezó como copia de la herramienta "Año a Año" (C:\Videos dC). El dueño, Jorge, es principiante: explica en
español, con frases simples.

## Cómo se usa hoy
- **Estudio (todo en uno):** `py estudio/servidor.py` abre la interfaz en http://127.0.0.1:8765.
- Planear un video: `py estudio/planear.py --perfume <id> [<id2>] --objetivo A-F [--formato X] [--producir [--prueba]]`
  (ficha creativa + guion en `producciones/`; formatos, guionistas, ganchos y CTA en `estudio/*.json`).
- Control de calidad: `py qc.py <carpeta>` o `--todos` (un crítico bloquea la aprobación).
- Versiones por plataforma: `py versiones.py <carpeta>` (Reels, Stories, FB Reels, TikTok, zonas seguras).
- Resultados y aprendizaje: `py resultados/analitica.py registrar|aprender` (audiencia y clientes por separado).
- Documentación por etapa en `docs/` (auditoría, arquitectura, etapa1 a etapa7).
- Un anuncio de familia: `py producir.py familias/<clave>.json [--prueba] [--forzar]`.
  Deja todo en `anuncios/<AAAA-MM> familia <clave>/`, incluidos `estado.json` (qué pasos están hechos) y
  `registro.log` (errores). Si algo falla, vuelve a correr el mismo comando: se salta lo que ya salió bien.
- El motor por dentro: `py generar.py "<ruta>/anuncio.json"` (motor "codigo" = Remotion).
- Datos de cada perfume: `datos/perfumes/<id>.json` (sale del catálogo con `py datos/actualizar_perfumes.py`).
  Lo que diga la familia gana sobre la ficha; los guiones solo deben citar notas que estén en la ficha.
- Fotos: `py preparar_foto.py "<url>" <nombre> [umbral]`, SIEMPRE sin el fondo blanco.
- Música propia: `py componer.py alegre|elegante|energia` (sin derechos de nadie).

## Duración
No hay una sola. Depende del objetivo del video (ver docs/arquitectura-fase2.md):
descubrimiento y entretenimiento de 20 a 45 s; consideración (recorrido por una familia) hasta 90 s.
Los anuncios de familia de diciembre 2026 duran de 70 a 89 s porque Jorge pidió 1:30.

## Reglas
- Sin promesas exageradas ni testimonios inventados. Nunca inventar notas, historia, concentración o datos.
- Hablar del perfume (notas, historia, momento de uso), no de precios. Cierre con cocoycuero.com.
- Nunca decir "en existencia": todo es sobre pedido, entrega 2 a 5 días. Nada de Baccarat.
  WhatsApp: 565 445 4067 (wa.me/525654454067).
- Transiciones suaves; sin sonido "whoosh"; música alegre y bajita.
- El frasco siempre es la foto real (sin alterar etiqueta, tapa ni proporciones); un fondo con IA está bien.
- Nunca subas `.env` ni pongas claves en archivos del repositorio. No tocar Supabase ni la web.
- Publicar en Meta solo con permiso explícito de Jorge (`publicar_meta.py` sin `--si-publicar` es simulacro).
- Repositorio: `contacspes-source/coco-y-cuero` (PÚBLICO), rama `anuncios-video`, carpeta
  `herramienta-anuncios-video/`. No tocar otras ramas.
