# Publicar en Facebook e Instagram al mismo tiempo

Hay dos caminos. Empieza por el 1; pasa al 2 cuando ya publiques seguido.

## Camino 1: Meta Business Suite (sin programar nada)

1. Entra a business.facebook.com con la cuenta de tu página Coco y Cuero.
2. Si no lo has hecho: Configuración > Cuentas > Instagram > conecta tu Instagram.
   Tu Instagram tiene que ser cuenta **profesional** (de empresa o de creador).
3. Crear publicación > **Reel**. Arriba marca **las dos**: Facebook e Instagram.
4. Sube `anuncio.mp4`, pega el texto de `publicar.md` y elige "Publicar ahora" o "Programar".

Gratis, y puedes programar la hora (por ejemplo, el jueves a las 8 de la noche).

## Camino 2: `py publicar_meta.py` (automático)

El programa sube el mismo video a los dos lados con el texto de cada uno. Necesita tres datos
que solo tú puedes sacar, porque son de tus cuentas:

1. **Instagram profesional conectado a tu página** (paso 2 de arriba).
2. **Una app de Meta**: entra a developers.facebook.com > Mis apps > Crear app > tipo "Empresa".
   Agrega los productos "Instagram" y "Facebook Login para empresas".
3. **El token de tu página**: en developers.facebook.com/tools/explorer elige tu app, pide los
   permisos `pages_manage_posts`, `pages_read_engagement`, `publish_video`, `instagram_basic` y
   `instagram_content_publish`, y genera un token de página. Cámbialo por uno de larga duración
   (dura unos 60 días) en developers.facebook.com/tools/debug/accesstoken.
4. Escribe en tu `.env` (nunca lo compartas ni lo subas):
   ```
   META_PAGE_ID=el número de tu página
   META_IG_ID=el número de tu Instagram profesional
   META_PAGE_TOKEN=el token largo
   ```
5. Prueba sin publicar: `py publicar_meta.py "anuncios/2026-12 familia hawas"`
   Publica: `py publicar_meta.py "anuncios/2026-12 familia hawas" --si-publicar`

Notas:
- Mientras tu app esté en "modo desarrollo" solo publica en cuentas tuyas, que es justo lo que quieres.
- La voz es de IA: revisa en la app si Meta te pide marcar la publicación como "contenido con IA". El video ya trae su música, no hace falta poner una canción de la app.
- TikTok y YouTube van aparte (desde su app o su página).
