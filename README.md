# Coco & Cuero

Sitio de venta de perfumes árabes, de nicho y de diseñador, y su panel administrativo.

| | |
| --- | --- |
| Sitio | https://cocoycuero.com |
| Panel | https://cocoycuero.com/panel/ |
| Base de datos | Supabase (`supabase/README.md`) |
| Hospedaje | Cloudflare Workers, se publica solo en cada `git push` a `main` |

## Estructura

```
├── sitio/                       SITIO PÚBLICO (lee la vista catalogo_publico)
│   ├── presentacion/            página, tarjetas, filtros
│   ├── negocio/                 género → categoría, aromas, búsqueda, orden, filtros en la URL
│   └── datos/                   catálogo en vivo, con respaldo si Supabase no responde
├── publico/assets/img/          fotos, logos y favicon (se copian tal cual)
├── panel/                       PANEL ADMINISTRATIVO
│   ├── presentacion/            pantallas: login, catálogo, formulario, precios
│   ├── negocio/                 reglas: motor de precios, validación, casos de uso
│   └── datos/                   repositorios: el único lugar que habla con Supabase
├── compartido/                  tipos del dominio, configuración pública, CAPTCHA, regla de contraseñas
├── docs/SEGURIDAD.md            amenazas, controles, checklist de configuración y guion de pentest
├── pruebas/                     pruebas automáticas (npm test)
├── supabase/                    migraciones SQL y pruebas de seguridad
├── scripts/finalizar.mjs        encabezados y respaldo del catálogo en dist/
├── _headers                     encabezados de seguridad de Cloudflare
└── .github/workflows/           integración continua
```

## Arquitectura en capas

```
presentacion  →  negocio  →  datos  →  Supabase
        ↘          ↓          ↙
              compartido
```

Aplica igual al sitio y al panel. Cada capa solo usa la de abajo, y el sitio y el panel no comparten código entre sí, solo `compartido/`. Las pantallas nunca hablan directo con Supabase; las reglas de negocio no saben qué es HTML. `pruebas/arquitectura.test.ts` revisa los `import` de cada archivo y falla si alguien rompe la regla.

La seguridad no depende del panel: aunque alguien abra la consola del navegador, la base de datos (RLS) es la que decide qué puede leer y escribir cada cuenta. Registro, login y recuperación de contraseña exigen un CAPTCHA (Cloudflare Turnstile) que verifica Supabase. Todo está explicado en **`docs/SEGURIDAD.md`**, incluida la configuración que hay que hacer en Supabase y Cloudflare para que funcione.

## Trabajar en tu computadora

Requiere Node.js 22 o más nuevo.

```bash
npm install          # una sola vez
npm run dev          # sitio en http://localhost:5174/
npm run dev:panel    # panel en http://localhost:5173/panel/
npm test             # 1,137 pruebas
npm run build        # revisa tipos, corre pruebas, compila y arma dist/
```

## Publicar

Fusiona un PR a `main` (con la regla de GitHub activa ya no se puede hacer `git push` directo). Cloudflare corre `npm run build` y publica la carpeta `dist/`. Si los tipos, las pruebas o la compilación fallan, no se publica nada y el sitio anterior sigue en línea.

## Calidad

- **TypeScript estricto**: errores de tipos frenan la compilación.
- **1,137 pruebas automáticas**: motor de precios, validación, filtros (incluidos estuches, precio, concentración y marca), ajuste masivo, catálogo con la base caída, estados de pedido, registro de clientes, detalle del perfume, periodos y CSV de reportes, casos de uso con repositorios falsos y regla de capas.
- **74 pruebas de seguridad en la base** (`supabase/pruebas/seguridad.sql`).
- **GitHub Actions** corre todo en cada push; si algo falla, el commit sale en rojo.

## Precios y costos (Panel → Precios)

Una tabla con buscador: escribes lo que te cuesta cada perfume y en cuánto lo vendes, y la ganancia (en pesos y en %) se calcula al momento. Filtros "Sin costo", "Ganancia baja" y "Con cambios". Puedes editar varios y guardar juntos; si uno falla, los demás sí se guardan y el que falló queda marcado en rojo con el motivo. Cada costo nuevo queda en el historial de costos. El ajuste por porcentaje a muchos perfumes sigue en "Ajuste masivo (%)".

**Inventario (columna Piezas):** escribe cuántas piezas tienes de cada tamaño. Vacío = sobre pedido (no llevas inventario de ese). Cada venta que queda **Entregada** (venta directa o fiado) descuenta una pieza sola; nunca baja de 0. Al vender, el buscador muestra "3 en existencia" o "agotado". El filtro "En existencia" enseña lo que tienes en mano. Las piezas son privadas: los clientes no las ven.

### Actualizar la base (una sola vez, en orden)

Las ventas fiadas y el inventario necesitan dos archivos SQL. Sin ellos el panel funciona igual, pero no deja registrar fiados ni guardar piezas (avisa "Falta aplicar en Supabase la actualización más reciente").

1. Entra a supabase.com → tu proyecto → **SQL Editor** → **New query**.
2. Copia todo `supabase/migrations/20261130000000_019_fiados.sql`, pégalo y toca **Run**. Debe decir "Success".
3. Nueva consulta con `supabase/migrations/20261130010000_020_inventario.sql` → **Run**. (Requiere la 019.)
4. Recarga el panel.

## Compras y gastos (Panel → Compras)

- **Mercancía:** cuando surtes, busca cada perfume, pon cuántas piezas y cuánto te costó cada una, y toca **Guardar compra**. Las piezas se **suman** a tu existencia y, si el costo cambió, queda como costo nuevo del catálogo (el anterior queda en el historial). Arriba ves cuántas piezas tienes, cuánto te costaron y cuánto valen a precio de venta. Si capturaste mal una compra, ábrela y toca "Borrar compra": se restan sus piezas.
- **Gastos operativos:** Uber, jeringas, atomizadores, bolsas, guías, anuncios, mano de obra. Monto, categoría y listo.
- **Reportes → Ganancia neta:** ganancia de lo vendido menos gastos operativos. La mercancía no se resta ahí (cada perfume resta su costo cuando se vende); se muestra aparte cuánto invertiste.
- **En el sitio:** los clientes ven "Disponible ya" o "Últimas 2 piezas" en la tarjeta, la disponibilidad de cada tamaño en el detalle y un botón "Disponible ya" para ver solo lo que tienes en mano. Tarda máximo un minuto en actualizarse. Nunca ven costos, compras ni gastos.

Requiere aplicar una vez `supabase/migrations/20261201010000_022_compras_y_gastos.sql` en el SQL Editor (igual que arriba). Funciona aplicada antes o después de la 021 (decants).

## Precio de los decants

Precio sugerido = precio del frasco ÷ sus ml × ml del decant **+ $10**, redondeado a decenas. Ej. frasco de 100 ml a $1,200: 10 ml = 120 + 10 = $130. La cuenta vive en `compartido/decants.ts` (panel y sitio). Un precio fijo guardado para un perfume siempre manda.

Requiere aplicar una vez `supabase/migrations/20261222000000_039_decant_pesos_extra.sql` en el SQL Editor. Sin ella el panel y la página ya usan los $10, pero los perfumes que en la página solo se venden en decant siguen con el precio anterior y no se pueden editar los tamaños (Panel → Decants → Ajustes). Si cambias el extra de un tamaño en Ajustes, cambia también `DECANTS` en `sitio/negocio/catalogo.ts`: la página usa $10 fijos para los perfumes publicados.

## Tarjeta de sellos y cuenta con teléfono

Ocho sellos = un decant gratis. Da un sello cada decant pagado, la primera compra de decant de cada amigo nuevo que invita y crear la cuenta (una vez). Los frascos no dan sellos. El regalo vale el promedio de lo pagado en la tarjeta, redondeado hacia arriba a la decena; si elige uno más caro, paga la diferencia. Los sellos caducan a los 6 meses sin comprar decants y el regalo a los 60 días. Las compras desde el 4 de diciembre de 2026 cuentan solo si el cliente abre su cuenta.

- **En el panel:** Clientes → Tarjetas de sellos dice quién tiene regalo, a quién le falta poco y a quién mandarle su enlace. La ficha del cliente permite entregar el regalo, decir quién lo invitó y mandarle un enlace para poner otra contraseña.
- **En la página:** el cliente abre una vez el enlace que le mandas, pone una contraseña y desde entonces entra con su WhatsApp.

Los sellos se calculan de las ventas cada vez, no se guardan en un contador: si cancelas o borras una venta, su sello se quita solo.

Requiere, en este orden:

1. Pegar una vez `supabase/migrations/20261223000000_040_tarjeta_de_sellos.sql` en el SQL Editor. Sin ella el panel y la página funcionan como antes, sin sellos.
2. Supabase → Authentication → Sign In / Providers → **Phone**: activado, con **Enable phone confirmations** apagado. Nunca antes que la 040: es la que rechaza las cuentas con teléfono que no vienen de un enlace tuyo.
3. Pegar una vez `supabase/migrations/20261223010000_041_correcciones_de_sellos.sql`. Corrige cuatro casos: la invitación se perdía al abrir la cuenta con el enlace de la tienda; alguien podía invitarse solo cambiando su teléfono; un cliente viejo contaba como amigo nuevo al unir expedientes, y «Cambiar cliente» movía un regalo ya entregado. Sin ella todo sigue funcionando como con la 040.
4. Pegar una vez `supabase/migrations/20261223020000_042_libro_del_circulo.sql` (después de la 041). Agrega tres cosas:
   - **Libro del Círculo:** anota cada sello una vez y no se edita. Trabaja en paralelo; los clientes siguen viendo la tarjeta de siempre. Al final de Clientes → Tarjetas de sellos dice si los dos coinciden.
   - **Devoluciones:** en un pedido entregado, «Devolver» pide el motivo, quita el sello y el boleto de la rifa abierta y dice cuánto dinero regresar. El pedido queda cancelado y sale de los reportes.
   - **Cobros repetidos:** si se va el internet al cobrar y repites la misma venta, no se duplica.

## Varios decants en una venta (Panel → Decants → Vender)

Si un cliente se lleva varios decants, elige el primero (perfume, ml y precio) y toca **＋ Agregar otro perfume**. Ese decant pasa a la lista "En esta venta" y eliges el siguiente. El cliente y el pago se capturan una sola vez, por el total, y al registrar se guardan todos juntos: si uno no se puede (por ejemplo, al frasco ya no le alcanza), no se guarda ninguno. Al final puedes imprimir todas las etiquetas de una vez. Cada decant sigue siendo su propia venta, así que Ventas, Frascos, Reportes y "borrar venta" funcionan igual. La rifa automática da un boleto por compra.

Requiere aplicar una vez `supabase/migrations/20261204000000_027_varios_decants.sql` en el SQL Editor. Sin ella, vender un solo decant funciona igual que antes; con dos o más el panel avisa que falta la 027.

## Rifa de body mist (Panel → Rifas)

En Rifas → Nueva rifa, «Automática: cada body mist vendido» da un boleto por cada body mist (los perfumes con tipo «Body mist»). Mientras esté abierta, los body mist entran ahí y ya no en la rifa de botellas; si no hay una abierta, siguen contando como botella. Los decants siempre van a la suya.

Requiere aplicar una vez `supabase/migrations/20261224000000_043_rifa_de_body_mist.sql` en el SQL Editor (después de la 040; no depende de la 041 ni de la 042). Sin ella todo sigue igual y, al crear esa rifa, el panel avisa que falta la 043.

## Dejar lista la siguiente rifa (Panel → Rifas)

En una rifa automática abierta, «Preparar la siguiente» crea la que sigue. Las ventas llenan primero la actual y, cuando ya no hay lugar, entran solas a la siguiente, aunque se llene a la mitad de una venta. Puede haber dos abiertas por tipo (decants, botellas, body mist): para preparar otra, primero sortea la actual. El sorteo siempre lo haces tú. «Por hacer» avisa cuando quedan pocos boletos y no hay siguiente.

Requiere aplicar una vez `supabase/migrations/20261227120000_051_siguiente_rifa.sql` en el SQL Editor, después de la 050. Sin ella, el panel avisa que ya hay una rifa abierta.

## Quién participa en una rifa (Panel → Rifas)

- Participan los boletos pagados. Si el boleto viene de una compra, participa cuando la entregas, aunque la deban. Una compra sin entregar guarda su número.
- Si cancelas un pedido, lo devuelves o deshaces un decant, su boleto queda libre en la rifa abierta. Una rifa ya sorteada no cambia.
- «No entra a la rifa» se recuerda en la venta. En «Ver clientes que ya me compraron» esas ventas salen aparte, por si el cliente cambia de opinión.
- Cada movimiento queda en la tabla `rifa_evento` (quién, cuándo y por qué). Nadie la edita desde el panel. Se ve en la rifa → Datos → Historial.

Requiere aplicar una vez `supabase/migrations/20261224010000_044_boletos_correctos.sql` en el SQL Editor, después de la 043 y **antes** de publicar esta versión del panel.

## Acta del sorteo y rifas que no se borran (Panel → Rifas)

- Cada sorteo deja un acta (`rifa_sorteo`): hora, quién lo hizo, quiénes participaban, quiénes no y por qué, y quién ganó. Se ve en la pestaña Sorteo y se descarga. Nadie puede cambiarla.
- Al azar, el ganador lo escoge la base con una semilla que queda en el acta, así que cualquiera puede repetir la cuenta. La animación solo enseña el resultado. Si sorteas por fuera, hay que escribir de dónde salió el número.
- Una rifa con boletos ya no se borra: la abierta se cancela con un motivo y la cerrada se archiva. Las ventas de una rifa cancelada pueden entrar a la siguiente.
- En las rifas que se venden, un boleto pagado no se libera: primero se quita el pago, con su motivo.
- Si una venta entregada se quedó sin boleto (por ejemplo, se fue el internet), la rifa lo avisa en rojo.

Requiere aplicar una vez `supabase/migrations/20261224020000_045_sorteo_con_acta.sql` en el SQL Editor, después de la 044 y **antes** de publicar esta versión del panel.

**Probar la base en tu computadora:** con un PostgreSQL 16 local vacío, `PGHOST=localhost PGUSER=postgres supabase/pruebas/correr.sh` aplica todas las migraciones, corre `seguridad.sql` y prueba dos conexiones a la vez (`concurrencia.sh`). GitHub lo corre en cada PR.

**Probar la tienda y el panel completos (navegador):** con Docker, PostgreSQL 16 y Node 22. Levanta una copia local con su propia base, así que nunca toca la real, y se puede repetir.

```bash
cd e2e && npm ci
./entorno/levantar.sh      # deja la copia corriendo
npx playwright test        # en otra terminal: 107 pruebas
```

## Centro de control de Rifas (Panel → Rifas)

- **Por hacer** junta lo pendiente de todas las rifas: llenas o con el sorteo encima, ventas sin su boleto, apartados sin pagar, participantes sin WhatsApp, ganadores sin avisar y premios sin entregar. Cada renglón abre la rifa donde se resuelve. Las reservas todavía no vencen solas, así que no salen ahí.
- El buscador encuentra por rifa, premio, persona, WhatsApp o número de boleto, también en las archivadas.
- Las cuentas de las rifas gratuitas (vienen con la compra) y las de las que se venden van aparte y nunca se suman. Las canceladas no cuentan.
- En la pestaña Sorteo marcas cuándo avisaste al ganador y cuándo entregaste el premio. Lo marcas tú: abrir WhatsApp no cuenta como avisar.

Requiere aplicar una vez `supabase/migrations/20261224050000_048_seguimiento_del_ganador.sql` en el SQL Editor, después de la 045. También quita la escritura directa en `rifa_boleto`: los boletos solo cambian por sus funciones. Reglas en `panel/negocio/rifas-control.ts`.

## Participantes y mensajes (Panel → Rifas → Participantes)

- La ficha junta los boletos de una persona en todas sus rifas, lo que pagó y debe, sus premios, los mensajes que le mandaste y cuáles quiere recibir. También se abre desde Compradores o desde la ficha del cliente.
- Un boleto que viene de una venta es de ese cliente. Uno apartado a mano se liga cuando tú lo confirmas: si coincide el WhatsApp o el nombre, el panel solo avisa. Nadie se une solo.
- Hay seis mensajes: confirmar números, recordar el pago, avisar del sorteo, avisar que ganó, agradecer e invitar a crear su cuenta. La invitación lleva un enlace personal que se crea al abrir WhatsApp; en el historial no se guarda el código.
- Quien crea su cuenta ve en la página una presentación de tres pasos de la tarjeta de sellos (una vez por aparato).
- «Escribirles uno por uno» recorre a quienes les falta. Después del primero, «Ya lo envié y abrir el siguiente» marca y abre el otro chat en un toque. «Abrir con» elige la app o WhatsApp Web y se guarda en cada aparato. El panel abre WhatsApp con el texto escrito; **no envía nada**. Queda como «sin confirmar» hasta que tú marcas «Ya lo envié».
- Si alguien pide no recibir avisos o promociones, la base ya no deja prepararle esos mensajes. Al ganador siempre se le avisa.

Requiere aplicar una vez `supabase/migrations/20261224060000_049_participantes_y_mensajes.sql` en el SQL Editor, después de la 048. Sin ella WhatsApp se abre, pero no queda historial. Reglas en `panel/negocio/participantes.ts`.

## Seguimiento a clientes (Panel → Clientes → Seguimiento)

A quién conviene escribirle hoy por WhatsApp y por qué, con el mensaje ya escrito. Sale un solo motivo por cliente, el más urgente: su decant gratis vence, ya se ganó uno, sus sellos caducan, le falta poco, invitarlo a abrir su cuenta (con un recordatorio a los 7 días), preguntar cómo le fue con su compra o invitarlo a volver. Inicio avisa cuántos hay.

- El panel abre WhatsApp y **no envía nada**. Queda «sin confirmar» hasta que marcas «Ya lo envié». «Omitir» quita ese aviso.
- No sale quien pidió no recibir promociones, ni a quien ya le escribiste en los últimos 7 días (salvo por un regalo).
- Los resultados cuentan a quien abrió su cuenta o compró después de tu mensaje; no prueban que fue por el mensaje.

Requiere aplicar una vez `supabase/migrations/20261224070000_050_seguimiento_a_clientes.sql` en el SQL Editor, después de la 049. Las reglas están en esa migración; los textos, en `panel/negocio/seguimiento.ts`.

## Inventario (Panel → Inventario)

Para revisar antes de ir a surtir. Sale de lo que ya está en el panel (piezas de Compras, frascos abiertos de Decants y pedidos); no guarda nada nuevo ni necesita migración. Pestañas: **Para surtir** (se acabó y se vendió, quedan menos piezas de las vendidas, o frasco de decants con menos del 20 %), **Lo que tengo**, **Abiertos** y **Lo que se vende** (30, 60 o 90 días). La lista para surtir se copia o se manda por WhatsApp. Reglas y pruebas en `panel/negocio/inventario.ts` y `pruebas/inventario.test.ts`.

## Qué surtir (Panel → Qué surtir)

Sugiere qué comprar, cuántas piezas y por qué, en cuatro grupos: **Ya te los pidieron** (pedidos solicitados o apartados y cotizaciones aceptadas o con anticipo que no cubres con lo que tienes), **Se venden y se acaban**, **Conviene tener** y **Para probar algo nuevo** (notas parecidas a lo que más vendes). Con un presupuesto, primero entra lo pedido y luego una pieza de cada sugerencia hasta donde alcance. «Tu lista» se arma sola hasta tu primer cambio; desde ahí es tuya: cambias piezas, quitas, agregas cualquier perfume del catálogo con el buscador, y se guarda en ese aparato (localStorage `cyc-surtir-lista`) hasta que tocas «Volver a lo sugerido». La lista para el proveedor sale sin costos ni clientes, y «Ya llegó: recibirla» la deja como borrador en Recepción de productos. No necesita migración. Reglas en `panel/negocio/surtir.ts`, pruebas en `pruebas/surtir.test.ts`.

## Decants: perfumes de tu colección y etiquetas

- **De mi colección**: en Vender, si buscas un perfume que no está en el catálogo aparece "Agregar «…» de mi colección". Se da de alta oculto en la página (no sale en cocoycuero.com) con su botella y precio, y queda listo para abrir el frasco.
- **Etiquetas**: se puede agregar el logo (monograma en blanco y negro, `publico/assets/img/logo-etiqueta.png`) y "cocoycuero.com". En la lista para imprimir, "Cambiar nombre en la etiqueta" pone otro nombre para ese perfume (se recuerda en ese aparato y también sale al vender).
- **Pedidos → Entregados** se separa en Ya pagaron / Fiados.

## Agregar o cambiar perfumes

Desde el panel (`/panel/`). El sitio los muestra en cuanto guardas: ya no hay que editar archivos ni publicar.

## Enlaces para anuncios

Los filtros viven en la dirección, así que un anuncio puede llevar directo a una sección:

| Para | Enlace |
| --- | --- |
| Perfumes árabes de dama | `cocoycuero.com/?genero=dama&categoria=arabes#catalogo` |
| Caballero, aroma amaderado | `cocoycuero.com/?genero=caballero&familia=amaderado#catalogo` |
| Dulces y florales | `cocoycuero.com/?familia=gourmand,floral#catalogo` |
| Vainilla con ámbar | `cocoycuero.com/?familia=gourmand&subfamilia=vainilla&con=ambar#catalogo` |
| Diseñador, del más barato al más caro | `cocoycuero.com/?categoria=disenador&orden=precio-menor#catalogo` |
| Estuches de regalo para caballero (Navidad) | `cocoycuero.com/?genero=caballero&presentacion=estuches#catalogo` |
| Dama, hasta $999 | `cocoycuero.com/?genero=dama&precio=hasta-1000#catalogo` |
| Todo Paco Rabanne | `cocoycuero.com/?marca=paco-rabanne#catalogo` |
| Parfum y Extrait (los más intensos) | `cocoycuero.com/?tipo=parfum,extrait#catalogo` |

Valores: `genero` = caballero, dama, unisex · `categoria` = arabes, nicho, disenador · `familia` = floral, gourmand, ambar, amaderado, especiado, aromatico, frutal, citrico, acuatico, atalcado, cuero (se combinan con coma: cualquiera de ellas) · con una sola familia, `subfamilia` (vainilla, rosa, tropical…) y `con` = otra familia que también tenga · `sensacion` = fresco, calido, dulce… (los enlaces viejos con `aroma=` siguen sirviendo) · `presentacion` = estuches, frascos · `precio` = hasta-1000, 1000-2000, 2000-3000, 3000-mas · `tipo` = colonia, edt, edp, parfum, extrait (se combinan con coma) · `marca` = el nombre de la marca en minúsculas y con guiones (paco-rabanne, odyssey-armaf, dolce-gabbana…) · `orden` = precio-menor, precio-mayor, nombre · `q` = búsqueda libre. Se pueden agregar parámetros `utm_` sin problema.

Un perfume cuenta como **estuche** si su nombre lleva la palabra "Estuche" (p. ej. "Bad Boy Estuche 3 piezas"); así aparece solo en el filtro.

## Ventas: cómo fluye un pedido

```
Cliente aparta en la página ─┐
                             ├─► Solicitado ─► Apartado ─► Comprado ─► Entregado
Tú lo registras en el panel ─┘        (anticipo)   (ya lo tienes)  (saldo cobrado)
                                  └──────────── Cancelado ─────────┘
```

- **＋ Venta** (botón siempre visible, también en el teléfono): registra una venta en 3 pasos. Escribes unas letras para buscar el perfume y el cliente; si el cliente no existe se crea ahí mismo con su nombre, o eliges "Sin datos (mostrador)" si no quieres pedir datos (esa venta debe quedar pagada). Muestra el costo y la ganancia de la venta.
- **Fiados** ("Se lo llevó y me debe" al registrar la venta, con o sin algo a cuenta): la venta queda Entregada con saldo. **Panel → Me deben** muestra quién te debe, cuánto, desde cuándo y su último abono; ahí registras abonos (se aplican primero a lo más viejo) y le mandas un recordatorio por WhatsApp ya redactado. La ganancia cuenta el día que se lo llevó; lo que falta cobrar aparece en Reportes → Hoy como "Te deben".
- **Panel → Pedidos**: lo pendiente arriba (por confirmar, por comprar, por entregar, por cobrar). Cada pedido trae un mensaje de WhatsApp ya redactado según su estado.
- **Panel → Clientes**: número de cliente, cómo te conocieron (útil para saber qué anuncio funciona), pedidos y total comprado.
- **Mi cuenta (sitio)**: el cliente ve su número, sus pedidos con fechas y puede cancelar una solicitud mientras no la hayas apartado.

## Reportes (Panel → Reportes)

| Qué ves | De dónde sale |
| --- | --- |
| Ventas, ganancia, ticket promedio | Pedidos **entregados** en el periodo (cuenta el día en que lo marcaste entregado) |
| Comparación ▲▼ | El periodo anterior del mismo largo (p. ej. del 1 al 26 de octubre se compara con los 26 días anteriores) |
| Ganancia | Precio pactado menos el **costo real** del pedido. Se toma solo del catálogo al marcar "Comprado"; corrígelo en la ficha si pagaste otra cantidad |
| Cómo te conocen | El "¿Cómo nos conociste?" de cada cliente nuevo y lo que compraron |
| Pedidos que entraron | Los creados en el periodo y en qué estado están hoy |
| Hoy | Pedidos en curso, anticipos, lo que falta cobrar y lo invertido en perfumes ya comprados |

"Descargar CSV" baja todo el reporte para abrirlo en Excel o Google Sheets.

## Textos que puedes cambiar sin tocar la lógica

| Qué | Dónde |
| --- | --- |
| Pasos de compra, formas de pago, entregas, garantía, ciudades | `sitio/negocio/tienda.ts` |
| Porcentaje de anticipo sugerido (hoy 50 %) | `PORCENTAJE_ANTICIPO` en `panel/negocio/ventas.ts` |
| Mensajes de WhatsApp por estado del pedido | `mensajeParaCliente` en `panel/negocio/ventas.ts` |
| Teléfono, Instagram y Facebook | `sitio/presentacion/config.ts` |
| Descripción de cada perfume | Panel → Catálogo → Editar |
| Titular de la portada, franja de beneficios, pasos de "Cómo pedir" y sección "Originales" | `sitio/index.html` |
| Perfume de la portada: cuáles pasan (primero los que hay en mano) y cuántos | `protagonistas` y `TOPE_PROTAGONISTAS` en `sitio/negocio/catalogo.ts` |
| Cada cuánto cambia el perfume de la portada (hoy 6 s) | `PERIODO` en `sitio/presentacion/portada.ts` |
| Foto restaurada de un perfume (la original se queda como respaldo) | `publico/assets/img/hd/<mismo nombre>.webp` **y** el nombre de la original en `compartido/fotos-mejoradas.ts`; no se toca la base |
| Silueta con la que se recorta un perfume (portada y animación al abrirlo) | `publico/assets/img/siluetas/<nombre de la foto que se muestra>.webp`: negro donde hay producto y transparente donde es fondo, con las mismas proporciones. Sin silueta, la foto se recorta por color solo si no pierde una parte |
| Fotos de los ingredientes que flotan alrededor del perfume de la portada | `publico/assets/img/ingredientes/<ingrediente>-<toma>.webp` (560 px de lado mayor, fondo transparente) y la misma con `-m` (320 px), **y** su proporción en `FOTOS` más la nota que representa en `INGREDIENTE_DE`, en `sitio/negocio/ingredientes.ts`. `npm test` revisa que cumplan el estándar |
| Composición especial de un perfume en la portada (qué ingredientes van primero y con qué reparto) | `ESPECIALES` en `sitio/negocio/ingredientes.ts`; solo salen ingredientes que correspondan a notas registradas del perfume |
| Términos y condiciones de compra | `sitio/terminos.html` (cambia también la fecha de "Última actualización") |
| Porcentaje de bienvenida (hoy 10 %) | `DESCUENTO_BIENVENIDA` en `sitio/negocio/tienda.ts` **y** `privado.porcentaje_bienvenida()` en la base: deben coincidir |

## Por qué existe `worker/`

Algunas redes (escuelas, oficinas, bloqueadores de anuncios, filtros de DNS) bloquean `*.supabase.co`. Para que el catálogo y las fotos carguen igual, el sitio los pide a su propio dominio:

| Ruta | Qué hace |
| --- | --- |
| `/api/catalogo` | Lee la vista `catalogo_publico` (guarda copia 60 s en Cloudflare) |
| `/fotos/<archivo>` | Trae la foto del bucket `perfumes` (copia por un año; cada foto tiene nombre único) |

Todo lo demás lo sirve Cloudflare directo desde `dist/`, sin ejecutar el Worker. Si algo falla, el sitio intenta Supabase directo y luego `catalogo-respaldo.json`; si nada responde, muestra "Reintentar" y abajo, en letra chica, qué falló (útil si alguien te manda captura).

## Medición de ventas

`sitio/presentacion/medicion.ts` manda estos eventos a Google Tag Manager (`dataLayer`) y al píxel de Meta (`fbq`), si están cargados. Nunca manda nombre, correo ni teléfono.

| Qué pasó | GTM / Google Analytics 4 | Meta |
| --- | --- | --- |
| Abrió el detalle de un perfume | `view_item` | `ViewContent` |
| Tocó cualquier botón de WhatsApp (`origen`: tarjeta, detalle, wa-flotante…) | `clic_whatsapp` | `Contact` |
| Apartó un perfume con su cuenta | `generate_lead` | `Lead` |

Para verlos en Google Analytics, en GTM crea una etiqueta "Evento de GA4" por cada nombre con un activador de "Evento personalizado".

## Cotizaciones y preventa (Panel → Cotizaciones)

Para darle precio de varios perfumes a una persona (revendedora, cliente frecuente, pedido grande). En el teléfono el acceso es **Cotizar**, arriba junto a Tianguis; también hay **＋ Cotización** en la ficha de cada cliente.

1. **Cotizar:** busca al cliente (o créalo ahí mismo: queda dado de alta con su cuenta), busca los perfumes y ponle a cada uno el precio que le das. Entran con el precio de la página; con **Descuento % → Aplicar a todos** bajas todos de una vez (redondeado a $10). Ves tu costo, tu ganancia por perfume (en rojo si queda por debajo del costo) y cuántas piezas tienes o si hay que pedirlo.
2. **Mandar:** al guardar, sale el mensaje listo con cada perfume, su precio, el de la página, el total, el anticipo y la vigencia. Botón de WhatsApp o "Copiar texto". Nunca lleva tu costo.
3. **Preventa:** Aceptó → registra el anticipo (al cubrirlo pasa solo a "Anticipo") → Ya lo pedí al proveedor → Ya llegó → **Entregar**. Si ya tienes los perfumes, "Ya los tengo: entregar" salta directo. Sin anticipo no deja marcarlo como pedido.
4. **Entregar:** cada pieza se registra como una venta normal en Pedidos (descuenta inventario y sale en Reportes), con lo que ya pagó repartido del primer perfume al último. Lo que falte queda fiado en **Me deben**.

"Misma lista a otra persona" copia los perfumes y precios para otro cliente o para re-cotizar una vencida. Reglas y pruebas en `panel/negocio/preventa.ts` y `pruebas/preventa.test.ts`.

Requiere aplicar una vez `supabase/migrations/20261207000000_029_preventa.sql` en el SQL Editor. Sin ella, la pantalla avisa que falta la 029; lo demás del panel funciona igual.

## Que el cliente cree su cuenta con un QR (Panel → Clientes)

Para clientes que das de alta en el panel (al venderles) y todavía no tienen cuenta en la página. En su ficha, en el pedido recién vendido y en el aviso verde de Decants aparece **"X todavía no tiene cuenta en la página · Mostrar QR"**.

1. **Mostrar QR:** el cliente lo escanea con la cámara de su celular (o se lo mandas por WhatsApp / copias el enlace).
2. En la página lo saluda por su nombre: **Crear mi cuenta** o **Ya tengo cuenta: entrar**. Si ya había abierto sesión, solo toca **Unir mi cuenta**.
3. Su cuenta queda unida a SU cliente: conserva su número y ve sus compras en "Mi cuenta". Si ya tenía una cuenta propia con pedidos, esos pedidos pasan a su cliente del panel. Sus datos los respeta tal como los escribiste; solo llena los que estaban vacíos.

Seguridad: el QR solo lleva un código al azar (va después del `#`, no llega al servidor). Sirve una vez, vence en 7 días y generar otro anula el anterior. La base guarda su huella SHA-256, no el código. Nunca enlaza a un admin, a un cliente dado de baja ni a uno que ya tiene cuenta confirmada. Pruebas 204–224 en `supabase/pruebas/seguridad.sql`.

Requiere aplicar una vez `supabase/migrations/20261211000000_031_enlazar_cuenta.sql` en el SQL Editor.
