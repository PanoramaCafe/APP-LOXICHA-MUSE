# Matriz de cumplimiento — Documento Maestro de Ingeniería

Auditoría del 28 de diciembre de 2026 contra el código, el esquema y las
pruebas existentes en este repositorio, **antes** del Bloque A (solicitudes
públicas). Estados: **hecho** (funciona de extremo a extremo con datos reales),
**parcial** (existe base real pero falta una parte sustancial) y **falta** (no
existe o solo hay catálogo/adaptador declarado). Sin inflar: una tabla o un
módulo en el catálogo no cuenta como funcionalidad.

Evidencia principal: migraciones `supabase/migrations/20261228000100`–`00700`
(32 tablas, RLS, RPC), `src/presentation/PanelApp.tsx`,
`src/presentation/Marketplace.tsx`, `src/infrastructure/`,
`src/domain/`, `src/security/permissions.ts`, pruebas en `tests/`
(31/31 al momento de la auditoría) y pruebas por rol ya ejecutadas en la base
real MUSE APP.

| § | Sección | Estado | Evidencia real | Brecha concreta |
|---|---|---|---|---|
| 1 | Objetivo general | Parcial | SaaS multiempresa modular en producción inicial: panel real, marketplace público, Panorama Café operando como primera tienda | Solo un negocio real validando; la experiencia de cliente aún no permite solicitar (Bloque A); sin panel global |
| 2 | Filosofía y principios | Parcial | Español MX, mobile-first, diseño delivery sencillo, demo etiquetada, sin costos de infraestructura nuevos | Conectividad variable/offline no resuelto; accesibilidad probada solo de forma básica (foco, táctil ≥44px) |
| 3 | Modelo general (3 niveles) | Parcial | Nivel 1 marketplace público y Nivel 2 panel empresarial funcionando y separados | Nivel 3 (administración global) no existe como pantalla; solo tabla `platform_admins` y RPC `is_platform_admin` |
| 4 | Experiencia pública | Parcial | `/marketplace` sin login: búsqueda, chips de giro/municipio, abiertas primero, perfil y catálogo público con precios y promociones vigentes | Sin carrito/solicitud (Bloque A), sin búsqueda de productos entre tiendas, sin destacados, sin tolerancia a errores ortográficos, perfil sin logotipo/fotos/contacto/redes, sin cuentas de cliente/favoritos/historial |
| 5 | Experiencia privada | Parcial | Dashboard real (ventas, KPI, gráfica 7 días, alertas de stock, pendientes), configuración de tienda/sucursales/módulos/visibilidad pública | Dashboard sin actividad de empleados, citas/reservaciones ni rentabilidad; configuración sin horarios estructurados, días de operación, canales ni métodos de pago (Bloque A los agrega); identidad visual limitada a color de acento |
| 6.1 | Empresas y sucursales | Hecho | `stores`, `branches`, alta con owner por RPC, sucursal activa en panel, configuración por tienda | Personal asignado por sucursal no existe (membresía es por tienda); historial de cambios solo vía auditoría parcial |
| 6.2 | Usuarios y personal | Parcial | `store_members` con rol/perfiles, edición de miembros y permisos existentes con guardas en BD | **Sin invitación de empleados** (flujo Auth/correo no conectado, declarado en UI); nombres de otros miembros no visibles; sin asignación a sucursal |
| 6.3 | Clientes | Parcial | `customers` por tienda con contacto, notas, segmento; lealtad con sellos y ledger | Sin historial de operaciones por cliente en UI, sin frecuencia/preferencias calculadas; no existe cliente público de plataforma (separación aún no necesaria porque no hay cuentas de cliente) |
| 6.4 | Catálogos | Parcial | `categories`, `products` (producto/servicio, precio, costo, unidad, SKU, imagen, disponibilidad), `product_variants` con delta de precio; CRUD real en panel | Variantes no se usan en POS/marketplace; sin código de barras en UI; presentaciones solo vía variantes; imagen solo por URL, sin subida de archivos |
| 6.5 | Ventas y operaciones | Hecho | POS real por RPC `confirm_sale` idempotente, pedidos con transiciones, historial de operaciones | Tipos cita/reservación/compra existen en el check de `operations` pero sin flujos propios |
| 6.6 | Inventario | Parcial | Stock por sucursal, movimientos trazables, ajuste por RPC, stock mínimo y alertas, descuento al vender y reversa al cancelar | Sin transferencias entre sucursales en UI/RPC (el tipo de movimiento existe), sin unidades de medida configurables por producto en UI, costos no se usan para rentabilidad |
| 6.7 | Caja | Hecho | Apertura, movimientos, cierre con corte y diferencia por RPC, efectivo exige caja abierta, reversa al cancelar | Sin cortes parciales por turno ni reporte de caja por responsable en reportes |
| 6.8 | Proveedores y compras | Parcial | Directorio de proveedores real (contacto, términos, productos) | **Sin compras**: no hay órdenes de compra, recepción de mercancía, costos de compra ni saldos/obligaciones |
| 6.9 | Reportes y analítica | Parcial | Reportes por periodo desde operaciones reales, exportación CSV/JSON, ingresos no presentados como utilidad | Sin compras/gastos/rentabilidad, sin desempeño de empleados, sin comparaciones entre periodos, sin reporte de clientes/inventario valorizado |
| 7.1 | Gastronomía | Parcial | Menú con disponibilidad, pedidos mesa/para llevar, comandas/cocina con estados, mesas (`restaurant_tables`), promociones, lealtad | Sin ingredientes/recetas/costeo, sin modificadores/complementos, tamaños solo vía variantes no usadas, sin asignación visual de mesas |
| 7.2 | Comercio y tiendas | Parcial | Catálogo, POS, inventario, proveedores, precios, reportes de ventas | Sin códigos de barras, sin devoluciones como flujo (solo cancelación de venta), variantes talla/color no operativas, sin compras |
| 7.3 | Servicios profesionales | Falta | Módulo `agenda` en catálogo y tipo de operación `cita` en el check | Sin agenda, citas, disponibilidad, profesionales ni historial de servicios |
| 7.4 | Salud, belleza y bienestar | Falta | Nada construido; correctamente sin expediente clínico | Agenda/citas/recordatorios por construir en el bloque de agenda, sin datos clínicos |
| 7.5 | Alojamiento | Falta | Módulo `alojamiento` en catálogo | Sin habitaciones, tarifas, disponibilidad, reservaciones ni check-in/out |
| 7.6 | Entretenimiento y eventos | Falta | Solo el tipo `reservacion` en operaciones | Sin eventos, sesiones, capacidad, entradas ni control de acceso |
| 7.7 | Otros giros futuros | Parcial | Sector configurable por tienda, módulos por sector en catálogo, núcleo reutilizable | Cada giro nuevo aún requiere construir su módulo; no hay plantillas de configuración por giro |
| 8 | Motor transversal de operaciones | Parcial | `operations` + items + historial, estados validados por trigger/RPC, eje de pago separado, idempotencia, canal y tipo | Una sola tabla de operaciones con tipos; cita/reservación/compra sin reglas propias; sin vencimiento automático; responsable solo como `created_by` |
| 9 | Métodos de pago registrados | Parcial | `payments` con efectivo/tarjeta/transferencia/otro, POS registra método, eje pendiente/pagada/reembolsada, sin pasarela ni datos de tarjeta | Métodos habilitados por negocio no configurables (Bloque A), estados recibido/verificado/rechazado no existen (solo completado/reembolsado/cancelado), sin referencia/verificador en UI de pedidos |
| 10 | Planes, paquetes y módulos | Parcial | Catálogo de módulos/planes, `plan_modules`, suscripción trial, contratado vs activado vs permiso separados, guardas de contratación | Sin panel global para administrar planes/precios/límites, límites no se aplican (sucursales/usuarios/productos), sin vencimiento/suspensión/renovación operativos, contratación es manual sin registro administrativo de cobros |
| 11 | Multiempresa y multisucursal | Hecho | Aislamiento en BD con FK compuestas `(id, store_id)`, RLS, pruebas de aislamiento y por rol en base real, una persona puede tener varias membresías | Cambio de empresa en UI limitado a entrar por slug; sucursal activa sí existe; personal por sucursal falta |
| 12 | Roles y permisos RBAC+ABAC | Hecho | Owner/admin/staff, perfiles combinables, grant/deny con deny prevaleciendo, anti-escalada en BD, auditoría de cambios | ABAC limitado a tienda/permiso (sin reglas por sucursal, horario o monto); delegación fina no expuesta en UI |
| 13 | Seguridad | Parcial | Supabase Auth, RLS en todas las tablas, anon solo vistas curadas, denegación por defecto, secretos fuera del frontend, auditoría de entidades clave | Sin recuperación de contraseña en UI propia, sin registro de inicios de sesión, auditoría sin motivo/resultado, sin políticas de conservación/eliminación, sin rate limiting propio, seguridad **sin certificar** |
| 14 | Administración global SaaS | Falta | `platform_admins` e `is_platform_admin` como base | Sin panel: empresas, usuarios, planes, módulos, suscripciones, límites, estadísticas, soporte e incidencias no se administran desde la app |
| 15 | UX y diseño | Parcial | Dos experiencias diferenciadas, diseño delivery mobile-first, español MX, estados vacíos/errores, confirmaciones | Sin pruebas de usabilidad con comerciantes reales; rendimiento en equipos modestos no medido; imágenes sin optimización/subida |
| 16 | Ecosistema municipal | Parcial | Marketplace por municipio/localidad, participación voluntaria opt-in, independencia de datos, Panorama Café visible en San Agustín Loxicha | Sin destacados, sin campañas municipales, sin búsqueda territorial amplia ni agrupación región/estado en UI |
| 17 | Integraciones futuras | Parcial | Adaptadores declarados no conectados (WhatsApp, correo, pagos, CFDI, impresora) y `store_integrations` sin secretos | Ninguna integración real conectada; sin APIs públicas versionadas ni webhooks |
| 18 | Arquitectura técnica | Parcial | Monolito modular React+Vite+Supabase con capas domain/application/infrastructure/presentation/security/integrations | `PanelApp.tsx` concentra demasiados módulos en un archivo; contratos entre módulos informales; sin capa de aplicación completa para casos de uso nuevos |
| 19 | Modelo de datos | Parcial | 32 tablas normalizadas con integridad multi-tenant, índices, checks, auditoría y FK compuestas | Faltan entidades: compras, gastos, citas, reservaciones de hospedaje/eventos, notificaciones, clientes de plataforma, invitaciones |
| 20 | Disponibilidad y continuidad | Parcial | `is_open`, disponibilidad de producto, empresa activa, estados de operación separados | Sin horarios estructurados ni excepciones, sin reglas por canal/sucursal, sin offline ni sincronización (correctamente no prometido) |
| 21 | Calidad y pruebas | Parcial | 31 pruebas unitarias/de mapeo, pruebas SQL en Postgres embebido, pruebas por rol en base real, build/lint en verde | Sin pruebas de concurrencia, rendimiento, recuperación, E2E de navegador ni respaldo/restauración probados |
| 22 | Escalabilidad y evolución | Parcial | Índices por tienda, módulos por sector, esquema extensible sin rehacer núcleo | Sin medición de carga; publicación actual es archivo único en GitHub Pages, no hosting pensado para crecer |
| 23 | Modelo de negocio | Parcial | Planes y módulos definidos con precios semilla; valor para negocio y cliente en uso inicial | Sin cobro/registro administrativo de suscripciones, sin métricas de adopción, precios sin validar con negocios reales |
| 24 | Principios no negociables | Hecho | Se cumplen en lo construido: multisectorial, datos aislados, cuenta no obligatoria para explorar, módulos opcionales, RBAC≠perfiles, seguridad en BD, sin pasarela ni datos de tarjeta, sin integraciones simuladas, ingresos≠utilidad | Riesgo a vigilar en cada bloque: no simular, no acoplar, no exponer datos privados en la capa pública |
| 25 | Resultado del producto | Parcial | Un negocio real administra y es descubierto en el ecosistema; base lista para más giros y negocios | Faltan solicitudes de clientes (Bloque A), más giros operativos, panel global y validación con más negocios de la localidad |

## Resumen por grandes áreas

- **Hecho:** multiempresa/multisucursal con aislamiento en BD, RBAC+ABAC con
  anti-escalada, POS/caja/pedidos reales, principios no negociables en lo
  construido.
- **Parcial:** ecosistema público (descubrimiento sí, solicitud no), núcleo
  empresarial (compras/gastos/rentabilidad faltan), gastronomía y comercio
  básicos, planes/módulos sin administración ni límites aplicados, seguridad
  sólida pero sin certificar ni auditoría completa, UX delivery sin validar con
  usuarios reales.
- **Falta:** administración global SaaS, agenda/citas (servicios y
  salud-belleza), alojamiento, eventos, invitaciones de personal, cuentas de
  cliente, compras a proveedores, PWA/offline, integraciones reales.

## Actualización tras el Bloque A (28-dic-2026, sin aplicar aún a Supabase real)

- §4 experiencia pública y §9 métodos de pago registrados pasan de parcial a
  **parcial avanzado**: ya existe carrito y solicitud pública sin cuenta con
  método elegido y pago pendiente, seguimiento por código y confirmación del
  negocio en Pedidos. Siguen faltando cuentas de cliente/favoritos/historial,
  búsqueda de productos entre tiendas, destacados y estados de pago
  recibido/verificado/rechazado.
- La migración `20261228000800_public_requests.sql` está probada en Postgres
  embebido; falta que el agente principal la aplique al proyecto real y
  republica para considerarla hecho en producción.

## Actualización tras la arquitectura modular y el Bloque B (29-dic-2026, sin aplicar aún a Supabase real)

- §18 arquitectura técnica pasa de parcial a **parcial avanzado**: módulos
  por dominio con index público, registro central del panel, orquestador
  delgado y reglas de dependencia documentadas
  (`docs/ARQUITECTURA_MODULAR.md`). Siguen pendientes de modularizar el CSS
  compartido del panel, `features/auth|store-tablet` y partir el
  repositorio único tras los services de cada módulo.
- §6.1 empresas/sucursales: personal asignable a sucursal con FK compuesta
  multi-tenant (al invitar o editar membresía).
- §6.2 usuarios/personal pasa de parcial a **parcial avanzado**:
  invitaciones por enlace de un solo uso con jerarquía anti-escalada,
  nombres reales con correo acotado y asignación a sucursal. Falta envío
  automático de correo (sin proveedor conectado; enlace manual) y aplicar
  la migración 009 al proyecto real.
- §4 experiencia pública y §6.3 clientes: cuenta opcional de cliente de
  plataforma separada de los clientes privados, con favoritos e
  historial/seguimiento de solicitudes enviadas con sesión. Siguen
  faltando búsqueda de productos entre tiendas, destacados y la lealtad
  visible en cuenta (pendiente de vinculación verificada aprobada).
- §19 modelo de datos: nuevas entidades `store_invitations`,
  `user_profiles`, `customer_profiles`, `customer_favorites` y
  `operations.customer_user_id`. Siguen faltando compras, gastos, citas,
  reservaciones y notificaciones.
- Verificado en local: 52/52 pruebas unitarias, lint 0 errores, build con
  base `/APP-LOXICHA-MUSE/`, Postgres embebido con migraciones 00100–00900
  e `install.sql` desde cero. Pendiente del coordinador: aplicar 009 a
  MUSE APP, verificar con cuentas reales y republicar para considerarlo
  hecho en producción. Siguiente bloque: C (compras/gastos/rentabilidad).

## Actualización tras la primera pantalla de comida (29-dic-2026)

- §4 experiencia pública: la raíz `/` es el marketplace de comida
  (productos de establecimientos de comida primero, decisión rápida,
  accesos de cliente y negocio arriba a la izquierda) y los demás giros
  van en bloques hacia `/marketplace?grupo=…`, con búsqueda «dentista»/
  «hotel» por términos estructurados de giro. Esto adelanta parte de la
  búsqueda de productos entre tiendas (solo comida, la primera pantalla);
  siguen faltando destacados, tolerancia ortográfica general, perfil con
  logotipo/fotos/contacto y lealtad visible en cuenta.
- Sin migración nueva ni ampliación de exposición pública: se reutilizan
  las vistas `marketplace_*` existentes. Hoy sin productos reales de
  Panorama Café, la sección de comida muestra estado vacío honesto.
- Verificado en local: 60/60 pruebas, lint 0 errores, build con base
  `/APP-LOXICHA-MUSE/`. Pendiente del agente principal: republicar.

## Actualización tras Menú/Catálogo con variantes (29-dic-2026, sin aplicar aún a Supabase real)

- §6.4 Catálogos pasa de parcial a **parcial avanzado**: módulo Menú
  (comida)/Catálogo (otros giros), variantes con precio final y
  disponibilidad propias operativas en panel, POS, pedidos y marketplace,
  importar/exportar CSV con vista previa sin borrar, foto por URL.
  Siguen faltando código de barras en UI y subida de archivos de imagen.
- §7.1 Gastronomía y §7.2 Comercio: tamaños/presentaciones ya operan vía
  variantes; **modificadores/complementos con cobro siguen faltando**
  (Bloque D: extras, salsas/bases a elegir, toppings), igual que
  recetas/costeo y mesas visuales.
- §4 experiencia pública: tienda con «desde $X», selector de variante,
  no disponible atenuado y solicitud con variante validada en servidor;
  primera pantalla de comida con «desde $X». Menú real de Panorama Café
  transcrito a CSV listo para importar (125 productos) tras aplicar la
  migración 010 y republicar; aún no cargado en producción.
- Verificado en local: 76/76 pruebas unitarias, SQL embebido
  (menu_variants + Personas/A/RLS) e `install.sql` regenerado.

## Actualización 2026-12-29 — Flujo del pedido del cliente

- Construido en local: configuración de entrega, carrito/checkout,
  bandeja con estado `lista`, seguimiento en vivo por código e historial,
  alarma persistente con registro de atención, cobro conectado a caja y
  cliente privado vinculado al aceptar. Migración 011 e `install.sql`
  regenerado; **sin aplicar ni republicar** todavía.
- Verificado en local: 91/91 pruebas unitarias, lint 0 errores, build con
  base `/APP-LOXICHA-MUSE/`, SQL embebido (migraciones e `install.sql`)
  con `order_flow_tests.sql`.
- Límites honestos: sin pasarela, sin push con panel cerrado (alarma con
  panel abierto y sonido activado por el usuario), zonas en texto sin
  mapas/rutas/repartidores, modificadores cobrables en Bloque D.


## Actualización 29-dic-2026 (registro de negocios + superadministrador)

La tabla de arriba es la auditoría del 28-dic y se conserva como
historial. Desde entonces, entre otros bloques, el Nivel 3 (§3/§14)
dejó de estar vacío en local: formulario público de registro con
aprobación del superadministrador, panel global de solicitudes/
establecimientos/planes con auditoría y cierre del bypass de plataforma
dentro de tiendas ajenas (migración 016, sin aplicar aún al proyecto
real). Siguen faltando del §14: usuarios globales, límites aplicados,
estadísticas generales, soporte/incidencias y configuración global de
planes/precios desde la app. Detalle: `docs/REGISTRO_NEGOCIOS_SUPERADMIN.md`
y estado vigente en `CURRENT_STATUS.md`.

## Actualización 29-dic-2026 (Bloque C compras/gastos/rentabilidad)

La tabla de arriba es la auditoría del 28-dic y se conserva como
historial. El Bloque C cierra en local (migración 017 sin aplicar) lo
que la tabla marcaba como faltante en §6.8/§6.9: compras a proveedores
con recepción que alimenta inventario con costo promedio ponderado,
insumos no vendibles, crédito con saldos/abonos/vencimiento,
cancelación/devolución con reversa, gastos con categorías editables y
comprobante privado, recurrentes mensuales con recordatorio, y
reportes que distinguen ventas, cobros, costo de lo vendido, gastos y
utilidad estimada (con «sin costo registrado» cuando falta costo),
margen por producto/categoría, flujo simple y CSV. Sigue parcial:
órdenes de compra previas a la recepción no existen (recepción
inmediata), el costo es promedio vigente y no histórico por venta, y el
costeo de recetas/extras es el Bloque D. Detalle:
`docs/COMPRAS_GASTOS_RENTABILIDAD.md`.

## Actualización 29-dic-2026 (Bloque D gastronomía avanzada)

El Bloque D cierra en local (migración 018 sin aplicar) recetas e
ingredientes con costeo desde compras (base + factor por variante,
extra/elección con costo opcional, conversión de unidades documentada,
«sin costo» sin inventar), descuento trazable de insumos en POS y al
entregar con faltante registrado y política avisar/bloquear, reversa
al cancelar, rentabilidad con costo de receta y mesas visuales del
salón conectadas con pedidos/comer dentro. Sigue parcial: el descuento
es al cobrar/entregar (no al preparar; la merma previa se ajusta con
motivo), un ingrediente preparado descuenta su existencia sin explotar
su receta, y la disponibilidad por horario no entró en este bloque.
Detalle: `docs/GASTRONOMIA_AVANZADA.md`.

## Actualización 29-dic-2026 (Bloque E agenda y citas)

El Bloque E cierra en local (migración 019 sin aplicar) la agenda
administrativa de servicios/salud/belleza: configuración de
servicios/profesionales/horarios/bloqueos/reglas con plantillas
$0/no disponibles y checklist, cita en línea sin cuenta con
disponibilidad real y anti-doble-reserva transaccional, agenda
día/semana con cobro conectado a caja, alarma reutilizada e
historial administrativo por cliente. Sin expediente clínico, sin
pago en línea y sin recordatorios automáticos. Detalle:
`docs/AGENDA_CITAS.md`.

## Bloque F — Alojamiento y eventos (29-dic-2026, local sin aplicar)

Unidades con tarifa/capacidad/cantidad y reglas con anticipo y
saldo, reservación pública con disponibilidad real y
anti-sobreventa transaccional, calendario/ocupación, bloqueos,
check-in/out y cobro en caja; eventos con sesiones, cupo por tipo,
código de acceso por boleto validado sin duplicar, taquilla y
reversa de caja al cancelar. Plantillas $0/no disponibles y
checklist, cancelación del cliente según regla documentada, sin
pago en línea ni tarjeta. Migración 020 sin aplicar ni republicar.
Detalle: `docs/ALOJAMIENTO_EVENTOS.md`.

## Actualización tras el Bloque G (29-dic-2026, local sin aplicar)

- §10 planes/módulos y §14 administración global pasan a **parcial
  avanzado**: planes editables con snapshot de contratación, límites
  aplicados en servidor, módulos adicionales contratables, cobros de
  suscripción por registro administrativo sin pasarela, gracia y
  suspensión por falta de pago, ingresos por mes y solicitudes de
  ampliación. Precios semilla provisionales sin validar con negocios
  reales; soporte con acceso trazado e incidencias siguen faltando.
  Detalle: `docs/PLANES_LIMITES_COBROS.md`.

## Puesta en producción (29-dic-2026, local sin aplicar)

- Auditoría integral A–H: recorridos críticos revisados en código y
  pruebas; corregidos Alojamiento/Eventos inalcanzables en panel real,
  recarga completa al cambiar de pestaña, consultas sin paginar con
  corte silencioso, errores técnicos visibles y favicon de plantilla.
- Rendimiento móvil medido: primera pantalla −54 %/−49 % gzip con
  división por ruta/módulo (detalle y publicación nueva en
  `docs/PUBLICACION_Y_RENDIMIENTO.md`). Migración 023 de mínimo
  privilegio + índices, sin aplicar; superficie anon congelada por
  prueba SQL. Guía de lanzamiento para Jordy en
  `docs/LANZAMIENTO_PARA_JORDY.md`.

## Perfil por giro (30-dic-2026, local sin aplicar)

- Multisectorial (§1) y registro/agenda: cada giro nace y se muestra
  con su capacidad (comida pedidos, comercio catálogo/recoger-envío,
  citas sin pedidos ni entregas, alojamiento reservaciones,
  entretenimiento boletos); giro nuevo Odontología/dentista; negocio
  mixto solo con activación avanzada explícita. Corrección segura de
  existentes mal configurados en migración 024 (criterio exacto en
  `docs/PERFIL_POR_GIRO.md`), sin aplicar todavía.
- Agenda: asistente de arranque visible con botones por paso,
  activación en un toque y plantillas buscables por sinónimos en
  $0/no disponibles. Pendiente: aplicar 024, republicar y validar
  Integra+ agendable con datos reales de Jordy.
