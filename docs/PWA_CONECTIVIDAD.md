# PWA, conectividad, horarios y búsqueda (Bloque H)

Fecha: 29 de diciembre de 2026. Construido en local con la migración
`20261229002200_pwa_horarios_endurecimiento.sql` **sin aplicar** a
Supabase real y sin republicar: el coordinador verifica, el agente
principal aplica la migración 022 (después de la 021), sube los archivos
PWA junto al HTML y republica. Sin pasarela ni cobros simulados.

## Cómo instala Jordy (y cualquier cliente) en su teléfono

1. Abre la liga de la app en el navegador del teléfono
   (https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/).
2. Si aparece el aviso **«Instala la app»**, toca **Instalar app** y
   confirma. En Android/Chrome eso abre el diálogo nativo de instalación.
3. Si no aparece el diálogo (iPhone/Safari nunca lo ofrece), toca
   **Instalar app** en el aviso y sigue los pasos que muestra:
   - **iPhone (Safari):** botón Compartir → «Agregar a pantalla de
     inicio» → Agregar.
   - **Android (Chrome):** menú ⋮ → «Instalar app» o «Agregar a
     pantalla de inicio».
4. Queda el icono propio (toldo terracota/crema sobre café) en la
   pantalla de inicio y la app abre en pantalla completa (standalone),
   sin barra del navegador. El aviso se puede ocultar con «Ahora no»
   (vuelve en 30 días) y ya instalada no se vuelve a ofrecer.

## Archivos que deben publicarse (importante: HTML único)

La publicación actual es **un solo HTML** (`index.html` + `404.html`).
Un service worker **no puede** vivir dentro del HTML ni en un blob: el
navegador exige archivos propios del mismo origen. Para que la PWA sea
instalable y funcione sin conexión, el agente principal debe subir
**junto a `index.html`/`404.html`, en la raíz del sitio**, estos archivos
tal como salen de `dist/` (vienen de `public/`):

| Archivo a subir | Para qué |
|---|---|
| `manifest.webmanifest` | Nombre, iconos, colores café/terracota, standalone |
| `sw.js` | Service worker (caché controlada, actualización, push preparado) |
| `offline.html` | Pantalla «Sin conexión» en español |
| `icons/icon-192.png` | Icono instalable |
| `icons/icon-512.png` | Icono instalable grande |
| `icons/maskable-512.png` | Icono adaptable Android |
| `icons/apple-touch-icon.png` | Icono iPhone/iPad |

Si solo se sube el HTML único, la app **funciona igual** (sin caché,
sin instalación directa; el botón «Instalar app» muestra las
instrucciones manuales). Nada se rompe ni se finge PWA. Las rutas del
manifest y del service worker son relativas al alcance, así que sirven
igual en `/` y en `/APP-LOXICHA-MUSE/`.

Al republicar hay que subir también el `sw.js` de `dist/` (va incluido
al subir todo `dist/`). Desde el 30-dic-2026 su versión se genera sola
en el build (huella del contenido publicado): ya no hay que subir
`CACHE_VERSION` a mano en `public/sw.js`, que es solo la plantilla.
Detalle y causa del reporte de Jordy en
`docs/PUBLICACION_Y_RENDIMIENTO.md` §30-dic-2026.

## Qué funciona sin conexión y qué no (honesto)

- **Sí:** abrir la app instalada (cascarón guardado: HTML/JS/CSS/iconos),
  ver lo que ya había cargado en esa sesión y el carrito guardado en el
  teléfono. Aviso visible «Sin conexión» en toda la app.
- **No:** ver datos actuales (precios, disponibilidad, pedidos, citas,
  reservaciones) ni enviar nada. La caché **nunca** guarda datos del
  negocio: todo eso siempre viene de la red. Sin conexión, enviar un
  pedido/cita/reservación/boletos se bloquea antes de la red con el
  mensaje «tu solicitud NO se envió» y el carrito/datos se conservan
  para reintentar. Nunca se finge un envío ni se sirven datos viejos
  como actuales.
- Si ni el cascarón está guardado (primera visita sin conexión), se
  muestra `offline.html` en español.
- **Actualización automática segura (30-dic-2026):** la versión nueva
  se aplica sola al abrir o al volver a la app si no hay nada en curso
  (carrito, formulario a medias, hoja abierta o trabajo del panel);
  si hay algo en curso aparece «Hay una versión nueva» con botón
  **Actualizar**. Una recarga por versión, sin bucles; la sesión y el
  carrito (localStorage) se conservan. Rescate `?actualizar=1`: la app
  nueva desregistra los SW de su alcance, limpia sus cachés y recarga
  limpia una vez (un cascarón viejo no la conoce: esta vez puede
  necesitar abrirse en Safari). Detalle y cifras en
  `docs/PUBLICACION_Y_RENDIMIENTO.md`.

Política de caché (espejo probado en `src/domain/pwaPolicy.ts`):
navegación red-primero con timeout de 3.5 s y respaldo del cascarón
(30-dic-2026; antes sin timeout se colgaba en datos móviles); archivos
con huella e iconos caché-primero **sin** refresco en segundo plano
(la huella garantiza contenido inmutable); datos/API y escrituras solo
red, jamás caché; otros orígenes (Supabase, fotos firmadas) no se
interceptan.

## Notificaciones: reales hoy vs. preparadas

- **Reales hoy (panel abierto o en segundo plano):** la alarma sonora de
  siempre + notificación del navegador por cada pedido/cita/
  reservación/boletos nuevo, si la persona dio permiso («Activar
  notificaciones del navegador» en la alarma o en Configuración →
  Avisos). Solo avisa lo nuevo que llega con el panel abierto; no
  repite lo que ya esperaba.
- **Preparado, no activo (app cerrada):** el service worker ya sabe
  mostrar push y la suscripción del navegador se puede registrar en
  `push_subscriptions` (RLS: cada quien solo la suya; migración 022),
  pero **enviar** push requiere un servidor con claves VAPID que firme
  y mande los mensajes cuando nace una solicitud. GitHub Pages es
  estático y no puede hacerlo. Para activarlo falta, en orden:
  1. Generar el par de claves VAPID y guardar la privada solo en el
     servidor de envío (nunca en el frontend ni en el repo).
  2. Publicar `VITE_VAPID_PUBLIC_KEY` en el build (la pública sí va en
     la app; con eso aparece «Activar avisos con la app cerrada»).
  3. Un servicio/función (ej. Supabase Edge Function con service_role)
     que al crearse una operación sin atender lea `push_subscriptions`
     del establecimiento y envíe el push firmado; debe borrar
     suscripciones que el navegador reporte vencidas (404/410).
  Mientras eso no exista, la app dice claramente que con la app cerrada
  no llegan avisos. No se finge push.

## Horarios semanales e interruptor de emergencia

En Configuración → **Horario semanal** cada negocio captura apertura y
cierre por día (o «Cerrado»), en su zona horaria. La tienda pública
muestra «Abierto · Cierra a las 20:00» o «Cerrado · Abre mañana a las
9:00», calculado en la zona del negocio, no en la del teléfono del
cliente. Cierre menor que apertura cruza medianoche (18:00–02:00).

Regla única (`store_effectively_open` en servidor, espejo en
`src/domain/openingHours.ts`), en este orden:

1. **Interruptor de emergencia** (`open_override`): «Cerrar ahora»
   cierra y «Abrir ahora» abre **siempre**, aunque el horario diga lo
   contrario. Es para imprevistos; mientras esté activo se ve en
   Configuración y manda sobre todo.
2. **Automático + horario semanal:** manda el horario.
3. **Automático sin horario:** manda el interruptor simple legado
   («Mi tienda está abierta ahora»). Al aplicar la 022 nadie se cierra
   de golpe: Panorama Café sigue como estaba hasta que capture horario.

La vista pública expone el abierto efectivo y la RPC de pedidos lo
revalida en servidor: fuera de horario el pedido se rechaza aunque el
cliente tenga la página abierta desde antes. Sin la migración 022, el
editor avisa que el horario no se guardará y manda el interruptor
simple (el resto de Configuración se guarda igual).

## Búsqueda entre establecimientos

En `/marketplace`, al buscar aparecen **productos y servicios de todos
los giros** (productos, servicios de agenda, alojamiento y eventos) con
su establecimiento, municipio/localidad, precio público y «Abre/Cierra
a las…», además de las tiendas. El filtro de municipio acota también
estos resultados. La primera pantalla sigue siendo de comida, intacta.

Tolerancia en español (`src/domain/searchText.ts`, usada en comida,
marketplace y buscador dentro de tienda): acentos y mayúsculas no
importan («cafe» encuentra «Café»), errores comunes y plurales
(«hamburgesa», «quesadillas», «mescal»), sinónimos de giro («dentista»,
«hotel», «peluquería») y parecido por distancia de edición acotada.
Todas las palabras deben coincidir; el orden es por relevancia con
abiertas primero como desempate. Solo vistas públicas: sin costos,
stock ni datos internos.

## Endurecimiento (cierre del pendiente del Bloque G)

Las escrituras internas ahora verifican **derecho al módulo** además del
permiso del usuario (RLS) y de la suspensión en solo lectura, tabla por
tabla (mapa completo en la migración 022):

- Catálogo/configuración de cada módulo (categorías, productos,
  variantes, extras, grupos de elección, mesas, recetas, servicios,
  profesionales, horarios de agenda, unidades, eventos, sesiones,
  boletos-tipo, categorías/recurrentes de gastos, proveedores, clientes,
  lealtad, promociones, permisos individuales): crear y actualizar
  exigen el módulo.
- Tablas compartidas aceptan cualquiera de sus módulos (ej.
  `inventory_stock`/`inventory_movements`: inventario, ventas, compras
  o gastronomía; `suppliers`: proveedores o compras; `customers`:
  clientes, ventas, gastronomía, agenda, alojamiento o eventos).
- Transaccionales (operaciones, líneas, pagos, caja, compras, gastos,
  citas, reservaciones, órdenes/boletos de evento, consumos, lealtad):
  la guarda es **al crear**. Atender, cancelar y cobrar lo ya creado
  nunca queda atrapado si cambia el plan.
- Borrar no exige módulo (limpieza de datos propios); RLS y la
  suspensión siguen aplicando donde ya lo hacían.
- Personal básico (miembros e invitaciones) y configuración son
  núcleo: límite de usuarios + permiso + suspensión, sin módulo; los
  permisos individuales sí exigen el módulo Personal. Reportes y
  dashboard no tienen tablas de escritura que guardar.
- Sin suscripción (legado) no se bloquea, igual que en la 021; el
  grandfathering de la 021 ya incluyó los módulos activados de cada
  negocio en su snapshot, así que nadie pierde acceso al aplicar la 022.

Accesibilidad/rendimiento móvil: foco visible consistente, etiquetas
`sr-only` globales, áreas táctiles de 44 px, `prefers-reduced-motion`,
fotos con carga diferida y el cascarón PWA para abrir rápido. Sin
fuentes web ni degradados, como manda el sistema visual.

## Respaldo y restauración

Ver `docs/RESPALDO_RESTAURACION.md`: respaldo de establecimiento desde
Configuración (configuración + catálogo, fusión por nombre, sin
ventas/clientes/caja), respaldo de plataforma desde superadmin
(planes/módulos/giros, sin datos de negocios) y procedimiento del
respaldo completo de la base en Supabase.

## Verificación local (29-dic-2026)

- Unitarias: horarios (zona horaria, cruce de medianoche, emergencia,
  legado), búsqueda tolerante, política de caché/instalación y formato
  de respaldo en `tests/pwaHorariosBusqueda.test.ts`.
- SQL embebido: migraciones 001–022 + `pwa_horarios_endurecimiento_tests.sql`
  (horario/emergencia/legado, horario y zona inválidos rechazados,
  guardas por módulo con/sin derecho y módulo compartido, actualizar
  sin derecho rechazado y borrar permitido, suspensión solo lectura,
  push propio/aislado/tienda ajena rechazada, respaldo exportar/
  restaurar sin duplicar ni incluir clientes, aislamiento entre dueñas
  y superadmin sin acceso a negocios ajenos, plataforma solo
  superadmin, auditoría) e `install.sql` desde cero.
- Build con `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` y preview: manifest,
  service worker, offline e iconos servidos desde `dist/`.

## Actualización puesta en producción (29-dic-2026)

El cascarón ahora es **dividido**: `index.html` + `assets/` con huella
(ver `docs/PUBLICACION_Y_RENDIMIENTO.md` para el procedimiento exacto;
ya no basta subir el HTML único). El service worker sube a
`CACHE_VERSION v2` y al instalar precachea los JS/CSS que referencia el
index, para que abrir sin conexión tras la primera visita no se quede
sin código. Los módulos diferidos se guardan al abrirlos por primera
vez; si uno no puede descargar (sin conexión o versión nueva), la app
avisa en español con reintento y recarga una sola vez conservando
sesión y carrito. La política de caché no cambia: datos nunca se
cachean ni se sirven viejos como actuales.
