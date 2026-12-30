# Publicación y rendimiento móvil (puesta en producción, 29-dic-2026)

## Qué cambió y por qué

La carga en datos móviles era un problema real: la app era **un solo
JS de 1.32 MB** (todo el panel, superadministrador, reservas y la
primera pantalla juntos). Ahora el código va **dividido por ruta y por
módulo**: la primera pantalla descarga solo lo suyo; tienda, cuenta,
registro, superadministrador y cada módulo del panel se descargan al
abrirlos por primera vez y quedan en la caché de la PWA. Las librerías
(React, Supabase, router) van en archivos propios con huella: una
publicación nueva no obliga a volver a descargarlas.

### Números medidos (build `VITE_BASE_PATH=/APP-LOXICHA-MUSE/`)

| | Antes | Después |
|---|---|---|
| Primera pantalla JS+CSS+HTML (sin comprimir) | 1,421,559 B | 648,298 B (**−54 %**) |
| Primera pantalla (gzip nivel 9) | 360,974 B | ≈184,000 B (**−49 %**) |
| De eso, librerías con caché estable entre publicaciones | 0 B | 475,244 B (React 217,545 + Supabase 218,680 + router 39,019) |
| Código propio de la primera pantalla | todo junto | 110,310 B JS + 44,487 B CSS |
| Archivos en `dist/assets/` | 2 | 67 (con huella, caché-primero en el SW) |

Además, sin medir en bytes pero con efecto directo en datos móviles:

- Cambiar de pestaña en el panel **ya no recarga todos los datos** del
  negocio (antes remontaba el panel completo en cada cambio).
- La carga del panel pasó de ~8 oleadas secuenciales de consultas a
  **una sola oleada en paralelo**.
- La primera pantalla solo descarga el catálogo de **tiendas de
  comida**, no el de todos los giros; y las vistas públicas se leen
  **paginadas** (PostgREST corta en 1000 filas sin avisar: productos
  que desaparecían en silencio al crecer).
- Fotos con carga diferida en todas las pantallas.
- El service worker (v2) precachea al instalar los JS/CSS con huella
  que referencia el index: abrir sin conexión tras la primera visita
  ya no puede quedarse sin código.

## Procedimiento exacto de publicación (CAMBIÓ: ya no es HTML único)

Publicar **todo el contenido de `dist/`** tal cual, conservando
carpetas, en la raíz del repo `iordivalencia-lab/APP-LOXICHA-MUSE`:

```
index.html                  ← raíz
404.html                    ← copia de index.html (rutas SPA en Pages)
manifest.webmanifest        ← raíz
sw.js                       ← raíz (generado por el build con versión
                              única automática; ver §30-dic-2026)
offline.html                ← raíz
favicon.svg                 ← raíz
icons.svg                   ← raíz
icons/apple-touch-icon.png
icons/icon-192.png
icons/icon-512.png
icons/maskable-512.png
assets/…                    ← TODOS los archivos de dist/assets/
                              (JS/CSS con huella; no renombrar ninguno)
```

Reglas que no se pueden romper:

1. **Nunca subir solo `index.html`.** Sin `assets/` la app no arranca
   (pantalla de carga eterna). Si una publicación queda a medias, la
   app avisa en español y recarga una vez al detectar la versión
   nueva; no queda en blanco.
2. **No borrar `assets/` viejos en la misma publicación** si se puede
   evitar: quien tenga la app abierta con la versión anterior puede
   pedir un módulo diferido viejo; si ya no existe, la app recarga una
   vez y toma la versión nueva (sesión y carrito se conservan). Borrar
   huellas de hace varias versiones sí es seguro.
3. **`404.html` = copia exacta del `index.html` nuevo** en cada
   publicación (GitHub Pages lo sirve en rutas como `/panel/…`).
4. Subir también el **`sw.js` de `dist/`** en cada publicación (va
   incluido al subir todo `dist/`). Desde el 30-dic-2026 su versión se
   genera sola en el build: **ya no hay que subir `CACHE_VERSION` a
   mano** en `public/sw.js` (es una plantilla) ni depende de acordarse.
   Nunca publicar `public/sw.js` tal cual: sin compilar trae el
   marcador `__APP_BUILD_VERSION__` y no es una versión válida.
5. Compilar con la base del sitio:
   `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build`
   y verificar antes: `npm test`, `npm run lint` (0 errores) y, si hay
   migración, `scripts/test-sql.py` + `--install-sql`.
6. La migración de esta puesta en producción es
   `20261229002300_puesta_en_produccion.sql` (después de la 022; no
   toca datos). `supabase/install.sql` ya va regenerado hasta la 023.

## Si algo sale mal al publicar

- Pantalla de carga que no avanza en un teléfono: casi seguro faltó
  `assets/` o el `404.html` quedó viejo. Re-subir `dist/` completo.
- «Hay una versión nueva» que no se va: tocar **Actualizar**; si
  persiste, cerrar la app instalada y reabrirla (la caché vieja se
  limpia sola al activarse el SW nuevo).
- Sin conexión y pantalla que no se había abierto nunca en ese
  teléfono: es honesto, la app lo dice y conserva el carrito; ese
  módulo se descarga la primera vez que se abre con conexión.


## Actualización que sí llega + carga en teléfono (30-dic-2026)

Reporte real de Jordy (iPhone, datos móviles): ~30 min después de
publicar la nueva primera pantalla seguía viendo la anterior (buscar
arriba, sin zona ni pestañas): «Tarda mucho en cargar y no aparece la
actualización».

### Causa raíz

1. **`sw.js` idéntico entre publicaciones.** La versión era manual
   (`CACHE_VERSION = 'v2'`) y no se subió al publicar la nueva primera
   pantalla, así que el archivo subido era byte a byte el mismo. El
   navegador compara el service worker nuevo contra el instalado: si
   no cambia, no hay versión nueva que detectar, no aparece el aviso
   «Hay una versión nueva» y la pestaña/PWA abierta o suspendida sigue
   con el cascarón viejo indefinidamente.
2. **Navegación red-primero sin timeout.** En datos móviles lentos, abrir
   la app esperaba a la red sin límite y al fallar servía el cascarón
   viejo en caché, sin avisar: «tarda mucho» y encima versión anterior.
3. **Refresco en segundo plano de cada archivo en cada apertura** y
   precaché con iconos grandes (512/maskable): tráfico extra compitiendo
   con las consultas de la primera pantalla.

### Qué cambia

- **Versión automática por contenido** (`scripts/sw-version.mjs` +
  plugin en `vite.config.ts`): cada build genera `dist/sw.js` con
  `CACHE_VERSION = 'b<huella de 12 hex>'` calculada sobre index.html,
  todos los assets, manifest, offline, iconos y la plantilla. Si la app
  cambia, `sw.js` cambia y el navegador detecta la actualización; si el
  build es idéntico, la versión es la misma y no se molesta a nadie. Si
  falta el marcador en la plantilla, el build **falla** en vez de
  publicar un `sw.js` idéntico. Sin paso manual.
- **Detección al volver**: registro con `updateViaCache: 'none'`
  (`sw.js` nunca sale de la caché HTTP de Pages) y comprobación al
  abrir, al volver a la app (visible/foco/online) y cada 15 min
  abierta. Al detectarla: aviso «Hay una versión nueva» con botón
  **Actualizar**; nada se recarga solo (no interrumpe un pedido a
  medias), sesión y carrito (localStorage) se conservan, y la recarga
  es **una por versión** (anti-bucle, `shouldReloadForUpdate`).
- **Navegación red-primero con timeout de 3.5 s** y revalidación
  (`cache: 'no-cache'`): con conexión llega la versión vigente sin
  servir el HTML viejo de la caché HTTP; si la red tarda más, abre el
  cascarón guardado de inmediato y el aviso de versión nueva aparece
  igual. Sin cascarón guardado se espera a la red (no se finge offline
  por lentitud). El cascarón precacheado al instalar se pide fresco
  (`cache: 'reload'`).
- **Assets con huella: caché-primero sin refresco de fondo.** La huella
  garantiza contenido inmutable; la versión nueva trae huellas nuevas.
  Al instalar la actualización, los assets ya guardados (React,
  Supabase, router…) se **copian de la caché anterior sin red**: solo
  se descarga lo que cambió. Precaché sin iconos 512/maskable (los pide
  el navegador al instalar).
- **Primera pantalla, consultas**: antes 9–11 peticiones a Supabase en
  hasta 4 oleadas (tiendas → firmar fotos de tiendas → 8 consultas del
  catálogo de comida en paralelo → firmar fotos de productos). Ahora
  **2 oleadas**: tiendas, y luego catálogo + firma de fotos en paralelo.
  Las tiendas de todos los giros siguen viniendo una sola vez (para
  «Negocios de tu comunidad») y el catálogo sigue acotado a comida,
  paginado. **Sin caché de datos**: precios/disponibilidad siempre de
  la red, nunca datos viejos como actuales. Sesión inicial resuelta una
  sola vez y compartida (antes 3× `getSession()`); con sesión,
  membresías + `is_platform_admin` en paralelo. `preconnect` a Supabase
  inyectado en el build (ahorra DNS+TLS antes de la primera consulta).
  Esqueleto inmediato y fotos diferidas ya existían; fuentes del sistema
  (sin descarga).

### Números medidos (build base `/APP-LOXICHA-MUSE/`, primera pantalla)

JS+CSS+HTML referenciados por `dist/index.html` (gzip nivel 9):

| | Antes (30-dic, pantalla nueva) | Después |
|---|---|---|
| Sin comprimir | ≈663,470 B | 665,594 B (+≈2,124 B: lógica de actualización + preconnect) |
| Gzip | 186,852 B | 187,505 B (+653 B, +0.3 %) |
| De eso, librerías estables entre publicaciones | 475,244 B | 475,244 B (mismas huellas, no se re-descargan al actualizar) |
| Precaché al instalar/actualizar | cascarón + iconos 192/512/maskable/apple (~53 KB) + assets por red/caché HTTP | cascarón + iconos 192/apple (~16 KB) + assets copiados de la caché anterior sin red |
| Oleadas de consultas al abrir `/` | hasta 4 | 2 |

La primera visita pesa prácticamente lo mismo; lo que cambia es la
**repetición y la actualización**: abrir de nuevo ya no refresca ~12
archivos en segundo plano, y actualizar descarga solo el código propio
que cambió (≈176 KB sin comprimir / ≈44 KB gzip: index JS+CSS+HTML),
no las librerías.

### Qué debe ver Jordy tras republicar

- Si tenía la app abierta/suspendida con la versión anterior: al volver
  a ella (o cerrarla y reabrirla) debe aparecer **«Hay una versión
  nueva»** con botón **Actualizar**; al tocarlo recarga una vez y entra
  la pantalla nueva, con sesión y carrito intactos. Esta primera vez el
  aviso depende de que el teléfono compruebe `sw.js` al volver a la app:
  si no aparece, cerrar la app por completo y reabrirla lo fuerza.
- En adelante, cada publicación genera su versión sola: el aviso llega
  sin que nadie tenga que acordarse de subir ninguna versión a mano.

## Actualización automática segura + primera pantalla en 1 petición (30-dic-2026, segundo reporte)

Reporte real de Jordy (iPhone): ~35 min después de publicar el `sw.js`
nuevo (`CACHE_VERSION becb5df82a65c`, `assets/index-B41oDxFG.js` ya en
vivo, GitHub Pages con `max-age=600`) seguía viendo la primera pantalla
vieja y **no apareció el aviso**. La versión nueva sí estaba publicada;
el teléfono/webview seguía controlado por el service worker viejo y
esperar a que la persona tocara un botón que no se ve no es suficiente.

### Qué cambia

- **La versión nueva se aplica sola al abrir o al volver** a la app
  (visible/foco/`pageshow`/online) cuando no hay nada en curso, con
  aviso breve «Actualizando a la versión nueva…» y **una recarga por
  versión** (anti-bucle). Si hay algo en curso se avisa con botón
  **Actualizar** como antes, y al volver ya sin nada en curso se aplica
  sola en ese momento. La comprobación periódica (15 min) en pleno uso
  nunca recarga sola: solo avisa.
- **«En curso» con señales reales existentes** (`decideUpdateAction` en
  `src/domain/pwaPolicy.ts`, recogidas en `src/modules/pwa/pwa.ts`):
  carrito del cliente guardado no vacío (o ilegible: ante la duda,
  aviso), formulario tocado en esta pantalla (eventos input/change:
  checkout, panel, buscadores), campo enfocado, hoja/diálogo modal
  abierto (ficha de producto) y carrito de caja o pedido manual del
  panel con artículos (`data-trabajo-en-curso`). Sesión y carrito del
  cliente viven en localStorage y quedan intactos en ambos caminos.
- **Ruta de rescate `?actualizar=1`**: la app nueva que la recibe
  desregistra los service workers **de su alcance** (el origen de
  GitHub Pages se comparte con otros proyectos: no se tocan los
  ajenos), borra solo las cachés `app-restaurante-*` y recarga limpia
  una vez sin el parámetro. El SW nuevo además atiende esa navegación
  con red fresca, sin cascarón guardado. **Honesto:** un cascarón viejo
  no conoce esta ruta y la ignora, así que no rescata por sí sola un
  teléfono atascado en la versión anterior; sirve de esta versión en
  adelante y, esta vez, abriéndola en Safari (descarga el cascarón
  nuevo de la red; el contenedor de la app instalada en iOS es otro).
- Registro/scope revisados: `updateViaCache: 'none'`, alcance = base
  (`/APP-LOXICHA-MUSE/`), sin `skipWaiting` al instalar (decide la
  página), `clients.claim()` al activar y limpieza de cachés viejas.

### Primera pantalla: de 9 peticiones en 2 oleadas a 1 petición

Medición real contra Supabase con la clave pública (anon, solo
lectura, 30-dic-2026): 2 tiendas (Panorama Café, Integra+), 54
productos, 21 categorías, 103 variantes, 14 extras, 5 grupos de
elección, 48 opciones, 3 límites, 0 promociones. Las 9 peticiones
sumaban ~65.1 KB de JSON / ~16.7 KB comprimidos, pero cada petición
tardó 0.65–0.9 s desde el entorno de medición: **el costo era la
latencia por petición y las 2 oleadas, no el tamaño**. Sin fotos
`storage://` hoy, firmar fotos no añade petición.

- **RPC pública `get_food_home()`** (migración
  `20261230002500_primera_pantalla_rpc.sql`, **sin aplicar**): una sola
  petición devuelve tiendas de todos los giros + catálogo solo de
  comida, leyendo **solo las vistas públicas `marketplace_*`** que anon
  ya podía leer, mismas columnas, sin extras (la primera pantalla no
  los pinta) y con límites (300 tiendas, 1000 productos, 4000
  variantes/opciones…). Respuesta estimada con los datos de hoy:
  ~61.7 KB JSON / ~10.7 KB gzip, **1 petición, 1 oleada**.
- **Respaldo honesto:** si la migración 025 aún no está aplicada, el
  frontend cae al camino de vistas anterior (una petición fallida
  extra solo hasta aplicarla) y la pantalla no se rompe. Otros errores
  (red/permisos) se reportan tal cual, sin duplicar la espera.
- **Esqueleto inmediato:** `index.html` pinta la forma de la primera
  pantalla antes de que baje el JS, y en la app la zona, las pestañas
  por giro, los filtros (se pueden tocar) y los chips de categoría en
  esqueleto pintan sin esperar datos.
- `install.sql` regenerado (00100–02500); la auditoría de superficie
  anon incluye `get_food_home` revisada a propósito.

### Qué debe hacer Jordy esta única vez

El cascarón viejo de su iPhone no conoce la actualización automática
ni el rescate. Tras republicar esta versión: abrir la liga **en
Safari** (no en la app instalada ni en el webview de Messenger),
idealmente `https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/?actualizar=1`,
esperar a que cargue la pantalla nueva y, si usa el icono de pantalla
de inicio, borrarlo y volver a agregarlo desde Safari para que el
contenedor nuevo nazca con la versión nueva. De ahí en adelante las
actualizaciones se aplican solas al abrir/volver si no hay nada en
curso. La migración 025 se aplica una vez en Supabase para que la
primera pantalla pase a 1 petición; sin aplicarla, la app sigue
funcionando por el camino de vistas.
