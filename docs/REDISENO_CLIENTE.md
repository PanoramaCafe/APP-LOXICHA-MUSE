# Rediseño de la vista del cliente (tipo delivery, identidad propia)

Pedido de Jordy (29-dic-2026): vista del cliente tipo DiDi Food / Rappi
/ Uber Eats **sin copiar logos, colores ni ilustraciones** — identidad
propia café/terracota, teléfono primero. Solo presentación y datos
reales: no cambian lógica de pedidos, permisos ni precios. Si falta un
dato (foto, promoción, destacado, tiempo), el elemento se oculta o usa
icono; nunca se inventan calificaciones, descuentos ni tiempos.

Estado: construido localmente, **sin republicar**; la migración 014
(portada/logo/destacados/fotos) está **sin aplicar**. Jordy pidió ver
capturas en teléfono antes de continuar: pantallas a capturar abajo.

## Pantalla de inicio (`/`)

- Accesos de cliente/negocio como antes y título «¿Qué se te antoja
  hoy?» (demo etiquetada).
- Buscador grande y redondeado (52px, píldora), fijo al desplazar junto
  con el carrusel de categorías.
- Categorías en carrusel horizontal con icono y nombre (filtro), fijas
  al desplazarse y marcando la activa.
- Carrusel de promociones **solo si hay promociones reales vigentes**
  de tiendas de comida (vista pública `marketplace_promotions`); en
  demo, una promoción de ejemplo etiquetada.
- «Destacados» en tarjetas horizontales con foto o icono: solo
  productos que el negocio marcó destacados y están disponibles; sin
  destacados reales, la sección se oculta.
- «Comida para ti»: filas con nombre, descripción, negocio/estado/
  preparación real y precio a la izquierda; foto cuadrada (o icono de
  categoría) a la derecha con botón «+» encima que lleva a la tienda
  con el producto abierto.
- Establecimientos con foto de portada/logo o icono de giro, estado
  abierto/cerrado y preparación aproximada solo si el negocio la puso.
- Esqueletos de carga en vez de texto mientras llega el catálogo.

## Tienda (`/marketplace/:slug`)

- Portada del negocio con foto (o bloque cálido con icono de giro, sin
  fingir foto), logo encima, nombre, Abierto/Cerrado, giro/lugar/
  horario y chips reales: preparación aprox. (solo si está configurada),
  acepta pedidos, formas de entrega y envío/mínimo. Contacto
  llamada/WhatsApp solo si el negocio lo publicó.
- Promociones reales en carrusel y «Destacados» horizontales (mismo
  criterio que en inicio), antes del menú.
- Buscador grande redondeado + carrusel de categorías con foto o icono,
  fijos al desplazarse; la categoría visible se marca sola
  (scrollspy) y tocar una lleva a su sección.
- Productos por categoría: nombre, descripción de 2 líneas, meta
  (opciones/extras/elecciones) y precio a la izquierda; foto cuadrada
  a la derecha con «+» encima y contador de unidades en el pedido.
  Sin foto: icono discreto de su categoría, nunca una letra.
- Tocar un producto abre **panel desde abajo**: foto grande o icono,
  destacado si aplica, descripción, opciones con precio (radio),
  elecciones con reglas (chips y contador), extras marcables, notas,
  cantidad y botón «Agregar · $total». El «+» de un producto simple
  agrega directo con animación corta del contador; con
  opciones/extras/elecciones abre el panel. Corregir elecciones desde
  el carrito usa el mismo panel (variante fija).
- Tienda cerrada o sin pedidos en línea: se ve todo (precios y
  opciones) pero no se agrega, con el motivo en español.
- Carrito: barra flotante inferior en píldora con cantidad, «Ver
  pedido» y total; se despliega como antes (líneas, steppers, quitar,
  subtotal/envío/total, seguir viendo el menú, terminar pedido).
  Checkout, seguimiento y envío idempotente sin cambios.

## Estilo

- Fondo blanco en la vista cliente, terracota vivo (`--cafe-800`) para
  acciones, texto café oscuro (`--cafe-950`), tarjetas de 12–16px con
  sombra suave y buen espacio, sin elementos gigantes ni degradados.
- Animaciones cortas: panel desde abajo, aparición del fondo, «pop»
  del contador al agregar y barra del carrito; esqueletos con pulso.
  Todo respeta `prefers-reduced-motion`.
- Panel del negocio compacto como antes, mismos colores e iconos, con
  subida de foto por producto/categoría y portada/logo en
  Configuración (ver `docs/MENU_DESDE_CERO.md`).

## Pantallas a capturar en teléfono (tras republicar)

Jordy quiere ver capturas antes de continuar. El agente principal las
consigue tras aplicar 012/013/014 y republicar, en este orden:

1. **Inicio cliente** (`/`): buscador, carrusel de categorías,
   promociones (si hay reales) y destacados (si Panorama marca alguno).
2. **Tienda** (`/marketplace/panorama-cafe`): portada/logo, estado,
   preparación, carrusel de categorías y primeras filas de producto.
3. **Panel de producto**: tocar Alitas o un grupo con opciones/extras
   (foto grande, opciones, salsas/elecciones, cantidad, «Agregar · $»).
4. **Carrito**: barra flotante «Ver pedido» con productos y carrito
   desplegado.
5. **Panel negocio → Menú**: asistente/checklist si aplica, lista con
   miniaturas y botón Destacar; y **Configuración** con portada/logo.
6. Si Panorama aún no tiene fotos/destacados/promociones, capturar
   también la **demo etiquetada** (`/demo` y tienda de ejemplo) para
   ver promociones/destacados de ejemplo sin inventar datos reales.

## Límites honestos

- Sin republicar ni aplicar 014: en línea se sigue viendo lo anterior;
  portada/logo/destacados/fotos subidas no existen hasta aplicar.
- Sin fotos reales, la portada es un bloque con icono de giro y los
  productos muestran icono de categoría: se ve ordenado, pero la foto
  real es lo que vende; subirla es tarea del negocio con el nuevo campo.
- El panel de producto no tiene focus trap completo (igual que la hoja
  de elecciones anterior): Escape y toque fuera cierran.
- La primera pantalla carga productos de todas las tiendas de comida
  (como antes); con muchos negocios habrá que paginar.

## Primera pantalla aprobada por Jordy (30-dic-2026, local sin republicar)

Jordy aprobó aplicar esta propuesta visual en la primera pantalla
(`/`); quedó construida en local, **sin push ni republicar** (el agente
principal republica y verifica en vivo, incluidos Panorama Café e
Integra+ reales). El panel del negocio y la lógica de
pedidos/citas no cambian; solo datos reales, sin inventar
calificaciones, descuentos, tiempos ni fotos.

Orden de la pantalla (`src/modules/marketplace/FoodHomePage.tsx`):

- **Arriba**: zona con pin a la izquierda — municipio/localidad
  predominante de los negocios publicados (`predominantZone`; con los
  negocios actuales, San Agustín Loxicha; mientras carga o sin datos
  dice «Tu zona», nunca un lugar inventado) — y Entrar / Soy negocio a
  la derecha, con el comportamiento de sesión de siempre (Mi cuenta /
  Mi negocio).
- **Modos por giro** en pestañas con icono propio: Comida (activo en
  `/`, línea terracota), Servicios, Alojamiento y Eventos, que llevan
  al marketplace filtrado por grupo. «Servicios» reúne servicios +
  salud y belleza para que un consultorio como Integra+ se encuentre
  ahí (`?grupo=salud` sigue funcionando) y «Eventos» es el nombre
  corto de entretenimiento (`sectorGroup` en
  `src/infrastructure/marketplace.ts`). Comercio no tiene pestaña (la
  propuesta aprobó cuatro): sus negocios salen en la comunidad y en
  «Ver todo».
- **Categorías visuales grandes** con icono, solo categorías reales de
  comida con productos disponibles (+ «Todo»); tocar filtra la comida
  como antes.
- **Filtros en píldoras** funcionales y combinables (AND) sobre
  negocios y comida mostrados: Abiertos ahora, Acepta pedidos, Para
  recoger y Agendar cita (`storeMatchesHomeFilters`). Pedidos/recoger
  exigen poder pedir ahora mismo según perfil por giro (un
  consultorio nunca cumple por banderas viejas); cita es la agenda en
  línea real aunque el local esté cerrado.
- **«Negocios de tu comunidad»** con flecha/ver todo
  (`/marketplace`): tarjetas horizontales de **todos los giros**
  publicados con portada real o bloque cálido con icono del giro,
  insignia Abierto/Cerrado real, nombre, giro/localidad, horario real
  si existe y chip de acción real según perfil por giro
  (`storeActionChips`: «Acepta pedidos · Pick up», «Agendar cita»,
  «Reservar», «Boletos»; cerrado o sin acción en línea = sin chip).
  Rendimiento: no se descarga nada extra, porque
  `fetchFoodMarketplace` ya traía todas las tiendas públicas y solo
  acota el catálogo a comida paginado; eso no cambió.
- **Promociones y Destacados** solo reales, como antes, integrados
  entre la comunidad y la comida; se ocultan al buscar/filtrar.
- **«Comida para ti»** con flecha/ver todo (establecimientos de
  comida): lista compacta nombre, negocio/precio desde y botón «+»
  que lleva a la tienda con el producto abierto (agrega o abre el
  selector según opciones/elecciones, como hoy).
- **Buscar flotante abajo** «¿Qué se te antoja hoy?» con **carrito
  flotante**: con pedido guardado lleva a esa tienda con su conteo;
  sin pedido, el botón baja a «Comida para ti». Espaciador,
  `safe-area` y ancho centrado (880px) para no tapar contenido en
  teléfono ni escritorio. La búsqueda sigue como hoy, incluido el
  enlace a buscar en todos los giros sobre la barra flotante.
- Responsivo pensado para 320/360/390/430/tablet/escritorio, táctil
  ≥44px, iconos SVG propios (nuevo `flecha`), sin degradados ni
  marcas/colores ajenos.

Verificación local de esta entrega: `npm test` 327/327 (22 archivos;
4 pruebas nuevas en `tests/foodHome.test.ts`: modos/alias de grupo,
zona predominante, filtros y chips por giro), `npm run lint` 0
errores y `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build` verde.
Pendiente del agente principal: republicar y verificar en vivo en
teléfono (zona, pestañas, filtros, comunidad con Panorama Café e
Integra+, buscar/carrito flotantes).
