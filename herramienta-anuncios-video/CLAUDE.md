# Coco y Cuero: anuncios

Herramienta para hacer anuncios verticales (15 a 30 s) de los perfumes que vende Coco y Cuero, copiada de
la herramienta de videos "Año a Año" (C:\Videos dC). El dueño es principiante: explica en español, simple.

- Un anuncio = `anuncios/<AAAA-MM> <perfume>/anuncio.json`. Se genera con `py generar.py "<ruta>"` (motor "codigo").
- La foto del perfume se prepara con `py preparar_foto.py "<url>" <nombre>`: SIEMPRE sin el fondo blanco.
  La escena `producto` la muestra (params: foto, encuadre lejos/medio/cerca, acento, fondo).
- Sin promesas exageradas. Nunca decir "en existencia": todo es sobre pedido, entrega 2 a 5 días.
  Nada de Baccarat. WhatsApp: 565 445 4067 (wa.me/525654454067).
- Música propia: `py componer.py elegante` (sin derechos de nadie).
- Nunca subas `.env` ni pongas claves en archivos del repositorio. No tocar Supabase.
