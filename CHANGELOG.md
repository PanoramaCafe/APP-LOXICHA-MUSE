



\# APP RESTAURANTE — HISTORIAL DE CAMBIOS



\*\*Documento:\*\* CHANGELOG.md  

\*\*Proyecto:\*\* APP RESTAURANTE  

\*\*Organización:\*\* PanoramaCafe  

\*\*Formato:\*\* Historial cronológico de cambios técnicos y funcionales.



Este documento registra las modificaciones realizadas al proyecto. Su objetivo es mantener trazabilidad y facilitar la continuidad entre sesiones de desarrollo.



\---



\## \[2026-12-24] — Inicialización del control de versiones



\*\*Categoría:\*\* Infraestructura y control de versiones.



\### Cambios realizados



\- Instalación de Git para Windows.

\- Configuración de identidad global:

&#x20; - Usuario: PanoramaCafe.

&#x20; - Correo: panoramaacaffe@gmail.com.

\- Inicialización del repositorio Git local.

\- Configuración de la rama principal `main`.

\- Configuración del repositorio remoto `origin`.

\- Conexión con GitHub.

\- Verificación del archivo `.gitignore`.

\- Confirmación de exclusión de `.env.local`.

\- Confirmación de exclusión de `node\_modules/`.

\- Confirmación de exclusión de `dist/`.



\### Primer commit



\- Identificador: `0105731`.

\- Mensaje: `Initial commit - APP RESTAURANTE`.

\- Archivos registrados: 27.

\- Líneas agregadas: 4,887.



\### Respaldo remoto



\- Repositorio: `PanoramaCafe/APP-RESTAURANTE`.

\- Visibilidad: privado.

\- Rama: `main`.

\- Primera publicación realizada correctamente mediante `git push`.



\### Resultado



Repositorio local y remoto conectados y sincronizados.



\---



\## \[2026-12-24] — Consolidación documental del proyecto



\*\*Categoría:\*\* Documentación y continuidad.



\### Documentos creados



\- `PROJECT\_CONTEXT.md`

\- `CURRENT\_STATUS.md`

\- `CHANGELOG.md`



\### Objetivo



Establecer documentación permanente para conservar:



\- Visión general.

\- Arquitectura.

\- Estado técnico.

\- Decisiones.

\- Cambios históricos.

\- Pendientes.



\### Resultado



Documentación inicial de continuidad en construcción.



\---



\## \[2026-12-24] — Estado inicial de Supabase documentado



\*\*Categoría:\*\* Backend y seguridad.



\### Antecedentes



Se documentaron las migraciones remotas 005 a 010, aplicadas antes de la creación de este historial.



\### Cambios registrados



\- Identidad de administración general.

\- Catálogo de permisos.

\- Asignación de permisos por rol.

\- Excepciones individuales.

\- Refuerzo de políticas RLS.

\- Protección de funciones operativas.

\- Control de permisos de clientes y equipo.



\### Observación



Este registro documenta cambios previamente realizados y no representa una nueva aplicación de migraciones en esta fecha.



La sincronización del historial SQL local permanece pendiente.



\---



\## Plantilla para futuros cambios



Cada modificación importante deberá registrarse utilizando esta estructura:



\### \[AAAA-MM-DD] — Nombre del cambio



\*\*Categoría:\*\* Frontend / Backend / Seguridad / Base de datos / Arquitectura / Infraestructura / Documentación.



\*\*Objetivo:\*\*



Descripción del propósito del cambio.



\*\*Archivos modificados:\*\*



\- Ruta del archivo.

\- Ruta del archivo.



\*\*Cambios realizados:\*\*



\- Descripción concreta.

\- Descripción concreta.



\*\*Validaciones:\*\*



\- Pruebas ejecutadas.

\- Resultados obtenidos.



\*\*Impacto:\*\*



Descripción de las funcionalidades afectadas.



\*\*Pendientes:\*\*



Problemas o tareas que continúan abiertas.



\*\*Commit:\*\*



Identificador del commit relacionado, cuando exista.



\---



\## Reglas de mantenimiento



1\. Registrar cambios reales, no planes.

2\. No eliminar registros anteriores.

3\. Mantener el orden cronológico.

4\. Identificar archivos modificados.

5\. Registrar pruebas y resultados.

6\. Identificar cambios que afecten a Supabase.

7\. Documentar cambios de seguridad.

8\. Registrar correcciones y regresiones.

9\. Vincular los cambios con sus commits cuando sea posible.

10\. No declarar una tarea terminada sin evidencia de validación.



\---



\*\*FIN DE CHANGELOG.md\*\*


---

## [2026-12-28] — Primer bloque funcional del panel empresarial

**Categoría:** Frontend / Arquitectura / Seguridad / Documentación.

**Objetivo:** construir módulos reales sobre la base existente (Auth +
`store_members` + `DashboardLayout`) sin tocar el esquema de Supabase.

**Archivos creados:** `src/domain/` (types, catalog, operations),
`src/application/services.ts`, `src/security/permissions.ts`,
`src/infrastructure/` (repository, seed, supabaseRepository),
`src/integrations/adapters.ts`, `src/presentation/PanelApp.tsx` y
`styles.css`, `tests/domain.test.ts`, `vitest.config.ts`,
`docs/ARQUITECTURA.md`, `supabase/migrations/README.md`, `.env.example`.

**Archivos modificados:** `src/App.tsx` (ruta `/demo` y entrada demo),
`src/lib/supabase.ts` (Supabase opcional al arrancar; modo demo explícito),
`src/features/auth/useAuthStore.ts` (guardas sin cliente Supabase; nombres
`store_members` e `is_platform_admin` intactos),
`src/features/store-tablet/DashboardLayout.tsx` (pestañas conectadas a
módulos reales; placeholders eliminados), `src/App.backup.tsx` (guarda de
cliente nulo; archivo conservado), `package.json` (script `test`, vitest),
`tsconfig.app.json`/`tsconfig.node.json` (tests y vitest.config),
`index.html` (es-MX y título), `README.md` (reemplaza plantilla de Vite),
`CURRENT_STATUS.md`, `SECURITY_STATUS.md`, `NEXT_TASK.md`, este archivo.

**Cambios realizados:** panel modular multi-tenant con dashboard, productos,
inventario, POS, pedidos/cocina, clientes, lealtad, proveedores, caja,
reportes con exportación, personal/permisos RBAC+ABAC, configuración/módulos
y planes SaaS sin cobros, sobre adaptador local de desarrollo con datos demo
etiquetados. Motor de operaciones con estados validados y pago separado.

**Validaciones:** `npm test` 16/16, `npm run lint` 0 errores (1 warning
preexistente), `npm run build` OK, smoke test dev sin credenciales 200 en `/`
y `/demo`.

**Impacto:** ninguno en Supabase (sin cambios de esquema ni migraciones
aplicadas). El login real se conserva cuando existen las variables.

**Pendientes:** reconciliar migraciones 001–010, conectar módulos a tablas
reales, mapear permisos a los 18 del catálogo, incorporar DA-001…DT-001.

**Commit:** pendiente (trabajo en copia local, sin push).

---

## [2026-12-28] — SQL desde cero para proyecto Supabase nuevo

- El propietario autorizó construir el esquema desde cero al no contar con el
  SQL de las migraciones 001–010; el proyecto anterior queda intacto.
- Nuevas migraciones `20261228000100`–`20261228000500` en
  `supabase/migrations/`: identidad multi-tenant, catálogo/operaciones,
  seguridad RLS con guardas anti-escalada, RPC transaccionales y semilla de
  catálogos. Sin datos de negocios ni usuarios reales.
- `supabase/README.md` (pasos de aplicación) y `supabase/tests/rls_tests.sql`.
- Adaptador `src/infrastructure/supabaseRepository.ts` implementado contra el
  esquema nuevo; el modo demo local y el login existente no cambian.
- Verificación: parseo `pglast` + aplicación y pruebas de RLS/operaciones en
  PostgreSQL embebido local, todas aprobadas.

## [2026-12-28] — Panel conectado al repositorio Supabase real

- Fuente de datos excluyente: Supabase real (configurado + sesión +
  membresía, fuera de `/demo`) o demo local etiquetada; sin mezcla y con
  error/reintento si la carga real falla.
- Lectura real de dashboard, productos, inventario, clientes, proveedores,
  caja, operaciones, reportes, personal, planes y configuración desde las
  tablas del esquema nuevo, con stock por sucursal activa.
- Escrituras reales: productos/categorías, inventario y POS por RPC
  (`adjust_inventory`, `confirm_sale`, `cancel_operation`,
  `transition_operation`, `close_cash_session`), pedidos/cocina, clientes,
  proveedores, caja, lealtad, configuración, módulos activables y permisos
  de miembros existentes.
- Invitaciones, contratación de módulos y cambio de plan se explican como
  pendientes comerciales/Auth en modo real; no se simulan.
- Pruebas nuevas de adaptador/mapeo/errores: 23/23 en total.

## [2026-12-28] — Rediseño de interfaz y experiencia de usuario

- Sistema visual con tokens en `src/index.css` (color terracota propio, tipografía, espaciado, radios, sombras), foco visible, objetivos táctiles mínimos de 44px y respeto a `prefers-reduced-motion`.
- Lenguaje tipo app de delivery como inspiración de patrones, sin copiar marca, logotipos ni colores de DiDi Food/Uber Eats: tarjetas grandes redondeadas, títulos grandes, buscador prominente, chips de categoría, tarjetas de producto con inicial y botón circular de agregar (sin fotos falsas), barra flotante de carrito en móvil y pedidos por estado con etiquetas de color.
- Navegación: barra lateral en escritorio; en móvil barra inferior (Resumen, Vender, Pedidos, Caja, Más) con hoja de módulos. Insignia permanente de fuente de datos (real/demo), tienda, usuario y rol visibles.
- Resumen con saludo, accesos rápidos, KPI grandes, gráfica de 7 días legible y estados vacíos que indican el siguiente paso.
- POS para vender rápido: buscador, filtros por categoría, cantidades con botones +/−, métodos de pago visuales, total grande y botón de cobro destacado.
- Formularios con ayudas breves, tablas con desplazamiento controlado e indicación en móvil, confirmaciones antes de acciones destructivas, esqueletos de carga y avisos cerrables.
- Portada y login rediseñados con identidad de la plataforma y acceso claro al panel y a la demostración etiquetada.
- Sin cambios en datos reales/demo, permisos, RPC ni rutas. Iconos SVG propios en `src/presentation/icons.tsx`, sin dependencias nuevas.

## 28-dic-2026 — Marketplace público
- Nueva pantalla pública `/marketplace` y `/marketplace/:slug`: tiendas abiertas, búsqueda, filtros por giro/municipio y catálogo público con promociones vigentes. Sin login; pedidos en línea aún no activos (se indica en pantalla).
- Migración `20261228000700_marketplace_public.sql`: campos públicos opt-in en tiendas y vistas `marketplace_*` de solo lectura para anon.
- Configuración del panel: interruptores para mostrar la tienda en el marketplace y marcarla abierta/cerrada, con descripción pública y localidad.
- Enlace «Ver tiendas abiertas» desde la portada.

## 28-dic-2026 — Documento Maestro y Bloque A
- `docs/DOCUMENTO_MAESTRO.md` y `docs/MATRIZ_CUMPLIMIENTO.md` agregados; roadmap
  secuencial A–H en `NEXT_TASK.md`.
- Solicitudes públicas desde el marketplace: carrito sin cuenta, método de pago
  registrado sin pasarela, RPC segura e idempotente (migración 008, pendiente de
  aplicar a Supabase real), seguimiento por código, gestión en Pedidos y
  configuración por tienda. 41/41 pruebas.

## 29-dic-2026 — Arquitectura modular y Bloque B (Personas)

- Frontend reorganizado en módulos por dominio (`src/modules/<modulo>/`
  con componente, services, lógica pura, estilos propios e index público)
  y registro central del panel (`src/modules/registry.ts`): `PanelApp`
  pasa de ~1,575 a ~360 líneas como orquestador; marketplace a su módulo;
  contrato compartido en `src/shared/`. Sin cambiar rutas, permisos,
  fuentes real/demo ni diseño. Guía en `docs/ARQUITECTURA_MODULAR.md`.
- Invitaciones de personal por enlace de un solo uso (migración
  `20261229000900_personas.sql`): token solo como hash SHA-256, jerarquía
  anti-escalada, aceptación con correo coincidente, expiración/revocación,
  asignación a sucursal con FK compuesta y nombres reales con correo
  acotado. Ruta `/invitacion/:token`. Sin envío de correo (sin proveedor
  conectado; se comparte el enlace manualmente).
- Cuenta opcional de cliente (`/cuenta`): perfil, favoritos con corazón en
  el marketplace e historial/seguimiento de solicitudes enviadas con
  sesión, con RLS estricto por usuario. Sin cuenta el marketplace sigue
  igual; demo etiquetada. Lealtad en cuenta pendiente de vinculación
  verificada (documentada, no fingida).
- Pruebas: 52/52 unitarias, lint 0 errores, build con base
  `/APP-LOXICHA-MUSE/` correcto, SQL en Postgres embebido en verde
  (migraciones + `install.sql` regenerado + pruebas Personas/A/RLS) con
  el nuevo runner `scripts/test-sql.py`. Migración 009 sin aplicar aún a
  Supabase real (pendiente del coordinador, igual que republicar).

## 29-dic-2026 — Primera pantalla: marketplace de comida

- La ruta `/` es ahora el marketplace de comida (`FoodHomePage`, módulo
  marketplace): productos de establecimientos de comida primero para
  decisión rápida, buscador «¿Qué se te antoja hoy?», chips de categorías
  reales, establecimientos de comida después y bloques de otros giros
  (comercio, servicios, salud/belleza, alojamiento, entretenimiento)
  hacia `/marketplace?grupo=…`. La portada institucional desaparece como
  primera pantalla.
- Arriba a la izquierda: «Entrar»/«Mi cuenta» (cliente, `/cuenta`) y
  «Soy negocio»/«Mi negocio» (login de negocio existente o su panel si ya
  hay sesión con membresía).
- Giros estructurados en `SECTOR_GROUPS`/`FOOD_SECTORS`; búsqueda general
  encuentra «dentista»/«hotel». Sin migración: el cruce producto↔tienda
  usa las vistas públicas existentes sin ampliar exposición.
- Estado vacío honesto sin productos reales (Panorama Café aún sin menú
  cargado) con camino para el dueño; demo de comida etiquetada.
- Pruebas: 60/60, lint 0 errores, build con base `/APP-LOXICHA-MUSE/`
  correcto. Sin push ni republicación (agente principal).

## 29-dic-2026 — Menú/Catálogo: variantes, disponibilidad, importar/exportar

- Módulo «Menú» (comida) / «Catálogo» (otros giros) con lista por
  categorías, buscador, «desde $X» e interruptor Disponible/No disponible
  por producto y variante; editor con variantes de precio final propio
  (delta en BD) y categoría al vuelo.
- Exportar/plantilla/importar CSV con vista previa, errores por fila y
  actualización sin duplicar ni borrar (RPC atómica `import_catalog`).
- Variantes operativas en tienda pública, solicitud pública, POS y
  pedidos/cocina con precio siempre desde la base y snapshot de variante;
  producto no disponible atenuado en tienda pública y no pedible.
- Migración `20261229001000_menu_variants.sql` (sin aplicar a Supabase
  real) + `install.sql` regenerado + pruebas SQL nuevas.
- Menú real de Panorama Café transcrito del PDF a
  `docs/menus/panorama-cafe-2026.csv` (21 categorías, 125 productos,
  10 variantes) con dudas documentadas; sin cargar a Supabase real.
- Modificadores/extras quedan para el Bloque D (anotados en
  descripciones, sin cobro fingido). 76/76 pruebas unitarias.

## [2026-12-29] — Flujo completo del pedido del cliente (local, sin aplicar)

- Migración `20261229001100_order_flow.sql`: entrega/contacto en `stores`
  (defaults seguros: solo pick up, sin envío ni contacto; no toca
  `is_open`), forma de entrega/dirección/referencias/mesa/envío/motivo y
  `acknowledged_at/by` en `operations`, notas en `operation_items`, estado
  `lista` con transiciones validadas, vista pública curada con datos de
  entrega/contacto, RPC de pedido con entrega validada en servidor
  (compatibilidad con la firma anterior de 6 argumentos como pick up),
  seguimiento ampliado, cancelación del cliente solo en Orden recibida,
  atención de alarma, cobro conectado a caja y cliente privado vinculado
  por teléfono al aceptar. Rechazo/cancelación del negocio con motivo
  visible al cliente; cancelación pagada revierte pago/caja.
- Frontend: dominio `orderFlow` (etiquetas/timeline/contacto), carrito de
  una tienda persistido con notas, checkout completo, seguimiento en vivo
  por código e historial, bandeja con estados/cobro/contacto, alarma
  persistente en el panel y demo etiquetada en todo lo nuevo.
- Pruebas: `tests/orderFlow.test.ts` (15 nuevas; total 91/91) y
  `supabase/tests/order_flow_tests.sql`; `install.sql` regenerado (001–011).
  Sin push, sin aplicar a Supabase real, sin datos reales.

## 29-dic-2026 — Menú agrupado con extras, carrito desplegable y cocina

- Grupos desplegables con opciones (steppers), extras +$X editables en
  panel y CSV ampliado sin romper el formato anterior (migración 012,
  sin aplicar por el constructor).
- Carrito público como hoja inferior desplegable.
- Causa raíz bug cocina: módulo `gastronomia` no activado en tiendas de
  comida del plan básico; backfill + tiendas nuevas + alarma directa al
  pedido + detalle completo con llamar/WhatsApp y siguiente estado.
- CSV agrupado de Panorama Café y script idempotente de desactivación de
  originales. Detalle: `docs/MENU_AGRUPADO_EXTRAS.md`.

## [2026-12-29] — Rediseño visual compacto (panel y menú)

**Categoría:** Presentación / experiencia de uso.

### Cambios realizados

- Tokens compactos en `src/index.css`: fondo claro, bordes finos, sombras
  mínimas, sin degradados, esquinas 8–12px, texto base 14–16px, títulos
  de página 20–22px, espaciado en múltiplos de 4px, toque mínimo 44px.
  Café/terracota solo en acentos y acciones. Una familia tipográfica y
  el juego de iconos SVG propio (`atras` y `chevron` nuevos).
- Panel: un solo encabezado con nombre del negocio y menú de usuario;
  fuera saludos duplicados, banner, «Datos reales · Supabase» y texto
  sobre RLS (la demo conserva su etiqueta de demostración). Lateral
  angosto claro; teléfono con 4 accesos + «Más». Indicadores 4 en
  computadora y 2×2 en teléfono. Stock: solo total + «Ver inventario»;
  mínimo 0 (sin configurar) ya no se marca «por acabarse».
- Tienda pública y primera pantalla: lista compacta con «+» (agrega
  directo si es simple; despliega opciones/extras/comentarios si los
  tiene), descripción máx. 2 líneas, sin inicial si no hay foto, nombre
  y «Abierto» una sola vez, agrupado por categoría con buscador y
  pestañas fijas. Promociones y sucursales debajo del menú.
- Nuevo `docs/SISTEMA_VISUAL.md` con tokens, contraste y cálculo de
  alturas (5 productos sin desplazarse en 360×740).
- Sin cambios de lógica, datos, rutas, permisos ni textos de cobro.
  Verificación: 107/107 pruebas, lint 0 errores, build con base
  `/APP-LOXICHA-MUSE/` y preview local 200. Sin aplicar ni republicar.

## [2026-12-29] — Reimportación sin duplicados e iconos sin foto

- Migración 015: `normalize_catalog_name` + `import_catalog` casa por
  categoría+nombre normalizados sin `product_id` y actualiza el más
  completo; categoría/variantes/extras sin id igual. `install.sql`
  regenerado (00100–01500).
- Script `docs/menus/panorama-cafe-deduplicar.sql`: idempotente,
  conserva el duplicado más completo, desactiva los demás sin borrar
  historial y reporta grupos/desactivados/detalle.
- Cliente: plan/demo alineados y deduplicación defensiva en la lectura
  pública (primera pantalla y tienda).
- Presentación: icono de categoría siempre en el cuadro derecho con
  «+» encima, portada cálida con icono y logo con icono sin foto.
- Pruebas: `tests/importDedupe.test.ts` y
  `supabase/tests/import_dedupe_tests.sql`; 147/147 unitarias, lint
  0 errores, build y SQL embebido en verde. Sin aplicar ni republicar.

## [2026-12-29] — Bloque C: compras, gastos y rentabilidad

**Categoría:** Funcionalidad / finanzas del negocio.

### Cambios realizados

- Módulos nuevos **Compras** y **Gastos** en el registro central
  (permisos propios `compras.*` / `gastos.*`, incluidos en todos los
  planes y activados para tiendas existentes por la migración 017).
- Compras a proveedores con recepción inmediata: inventario de la
  sucursal con costo promedio ponderado y movimiento trazable, insumo
  no vendible, proveedor nuevo al vuelo, efectivo con salida de caja
  (exige caja abierta), transferencia sin caja, crédito con saldo,
  vencimiento, abonos idempotentes y alerta de vencido; cancelación/
  devolución que revierte inventario/costo/saldo/caja sin borrar
  historial.
- Gastos rápidos con categorías editables y semilla por tienda, foto de
  comprobante privada en `store-media/comprobantes`, recurrentes
  mensuales con recordatorio y registro manual idempotente.
- Reportes de rentabilidad por periodo: ventas, cobros, costo de lo
  vendido, gastos y utilidad estimada separados; «sin costo
  registrado», margen por producto/categoría, compras por proveedor,
  saldos, flujo simple y neto de caja; CSV de reporte/compras/gastos.
  Tira compacta del mes en Resumen y saldos en Proveedores.
- Migración `20261229001700_compras_gastos_rentabilidad.sql` (tablas,
  RLS, RPC atómicas, auditoría, comprobantes privados) e `install.sql`
  regenerado (00100–01700). **Sin aplicar** a Supabase real ni
  republicar: lo hace el agente principal tras verificar.
- Pruebas: 179/179 unitarias (21 nuevas), SQL embebido 001–017 +
  `compras_gastos_tests.sql` e `install.sql` desde cero en verde, lint
  0 errores, build con base `/APP-LOXICHA-MUSE/`. Detalle:
  `docs/COMPRAS_GASTOS_RENTABILIDAD.md`.

## [2026-12-29] — Bloque D: gastronomía avanzada (recetas, insumos, mesas)

**Categoría:** Funcionalidad / gastronomía.

### Cambios realizados

- Recetas e ingredientes en el editor del producto: base, variante con
  factor (alitas 5/7/10), extra y elección con costo opcional; unidades
  sencillas con conversión documentada; costo en vivo desde compras,
  margen y % de costo, «sin costo» sin inventar; plantillas rápidas.
- Descuento trazable de insumos al cobrar en POS y al entregar el
  pedido; faltante registrado sin negativos silenciosos, aviso previo
  en POS/pedidos y política configurable avisar/bloquear; reversa al
  cancelar la venta. Rentabilidad con costo de receta cuando existe.
- Mesas visuales del salón (libre/ocupada/pedido en curso, cuenta,
  abrir pedido en mesa, crear/editar mesas) reutilizando Pedidos.
- Migración `20261229001800_recetas_mesas.sql` (tablas, RLS, RPC
  `save_recipe`, triggers de consumo/reversa, auditoría) e
  `install.sql` regenerado (00100–01800). **Sin aplicar** a Supabase
  real ni republicar: lo hace el agente principal tras verificar.
- Pruebas: 201/201 unitarias (22 nuevas), SQL embebido 001–018 +
  `recetas_mesas_tests.sql` e `install.sql` desde cero en verde, lint
  0 errores, build con base `/APP-LOXICHA-MUSE/`. Detalle:
  `docs/GASTRONOMIA_AVANZADA.md`.

## [2026-12-29] — Bloque E: agenda y citas (local, sin aplicar)

- Servicios agendables propios (no productos/carrito), profesionales,
  horarios semanales, bloqueos, reglas y plantillas de arranque
  $0/no disponibles con checklist de publicación.
- Cita en línea sin cuenta obligatoria con disponibilidad real,
  anti-doble-reserva transaccional, idempotencia, folio/código,
  seguimiento y cancelación según regla; cita manual y reprogramar.
- Agenda día/semana del negocio con estados propios (incl. no
  asistió), cobro conectado a caja, alarma reutilizada y citas de
  hoy en Resumen. Sin expediente clínico ni pago en línea.
- Migración `20261229001900_agenda_citas.sql` (tablas, RLS, RPC,
  vistas públicas, foto de servicio) e `install.sql` 00100–01900.
  **Sin aplicar** a Supabase real ni republicar.
- Pruebas: 222/222 unitarias, SQL embebido 001–019 +
  `agenda_citas_tests.sql` e `install.sql` desde cero en verde, lint
  0 errores, build con base `/APP-LOXICHA-MUSE/`. Detalle:
  `docs/AGENDA_CITAS.md`.

## [2026-12-29] — Bloque F: alojamiento y eventos (local, sin aplicar)

- Alojamiento: unidades (capacidad, tarifa/noche, cantidad de
  idénticas, foto, disponible), reglas (entrada/salida, noches,
  anticipación/horizonte, cancelación, anticipo porcentaje/monto con
  saldo), reservación pública con disponibilidad real y total del
  servidor, calendario/ocupación 14 días, bloqueos, manual,
  check-in/out, no se presentó y anticipo/cobro/saldo en caja.
- Eventos: sesiones con capacidad total, boletos con precio y cupo
  por tipo, compra pública con código de acceso por boleto, ventas
  por sesión y asistentes, validar acceso por código/folio sin
  duplicar, taquilla y cancelación/reembolso con reversa de caja.
- Motor de operaciones reutilizado (`reservacion`/`boleto`, pago
  `parcial`), anti-sobreventa transaccional, RLS deny-by-default,
  vistas públicas curadas, permisos `lodging.*`/`events.*`, módulos
  por giro (hotel/cabañas, entretenimiento), demo etiquetada y aviso
  en español sin migración 020. Migración 020 e `install.sql`
  00100–02000. **Sin aplicar** a Supabase real ni republicar.
- Pruebas: 259/259 unitarias, SQL embebido 001–020 +
  `alojamiento_eventos_tests.sql` e `install.sql` desde cero en
  verde, lint 0 errores, build con base `/APP-LOXICHA-MUSE/`.
  Detalle: `docs/ALOJAMIENTO_EVENTOS.md`.

## [2026-12-29] — Bloque G: administración global SaaS (local, sin aplicar)

- Planes editables por el superadministrador con precios/límites/módulos
  y snapshot de contratación por establecimiento (editar precios no
  rompe suscripciones existentes; aplica al cambiar de plan o renovar).
  Módulos adicionales contratables con precio mensual propio.
- Límites aplicados en servidor (sucursales, usuarios/invitaciones,
  productos/servicios, operaciones por mes) y módulo no contratado
  rechazado, con mensajes en español. Gracia configurable y suspensión
  por falta de pago: solo lectura + tienda pública oculta, sin borrar
  datos; pago registrado reactiva. Grandfathering al aplicar: ≥30 días
  vigentes y límites ≥ uso actual para todo establecimiento existente.
- Cobros de suscripción sin pasarela: registro administrativo con folio
  interno, panel Cobros (por vencer/vencidas, ingresos por mes,
  historial, recordatorio WhatsApp manual, solicitudes de ampliación)
  y vista del negocio con uso, vencimiento, recibos y solicitud de
  ampliación. Migración `20261229002100_planes_limites_cobros.sql` e
  `install.sql` regenerado 00100–02100, **sin aplicar**, sin push ni
  republicar. Detalle: `docs/PLANES_LIMITES_COBROS.md`.
- Verificado en local: 274/274 unitarias (18 archivos), SQL embebido
  001–021 + `planes_limites_cobros_tests.sql` e `install.sql` desde
  cero, `tsc -b`, lint 0 errores (1 aviso previo), build base
  `/APP-LOXICHA-MUSE/`.

## [2026-12-29] — Bloque H: PWA, conectividad y endurecimiento (local, sin aplicar)

- PWA instalable: manifest con nombre/iconos propios (toldo terracota/
  crema sobre café, generados en `scripts/generate-pwa-icons.py`),
  standalone, botón «Instalar app» con diálogo nativo cuando el
  navegador lo ofrece e instrucciones iPhone/Android cuando no.
  Service worker con caché controlada (solo cascarón; datos jamás en
  caché), pantalla sin conexión en español, aviso «Sin conexión» y
  envíos bloqueados sin fingir (pedidos/citas/reservaciones/boletos),
  actualización segura con aviso «Hay una versión nueva» conservando
  sesión y carrito. Publicación HTML único: hay que subir junto a
  `index.html`/`404.html` los archivos `manifest.webmanifest`, `sw.js`,
  `offline.html` e `icons/*.png`; sin ellos la app funciona igual sin
  PWA. Detalle: `docs/PWA_CONECTIVIDAD.md`.
- Notificaciones del navegador para pedido/cita/reservación/boletos
  nuevo con panel abierto o en segundo plano y permiso, complementando
  la alarma. Push con app cerrada solo preparado: registro de
  suscripciones (`push_subscriptions`, RLS propia) y manejador en el
  service worker; falta servidor de envío con claves VAPID que GitHub
  Pages no da, documentado sin fingir.
- Horario semanal por día con zona horaria del negocio, «Abre/Cierra a
  las…», cruce de medianoche e interruptor manual de emergencia que
  prevalece; sin horario manda el legado `is_open`. La RPC de pedidos
  revalida el abierto efectivo en servidor. Búsqueda de productos/
  servicios entre establecimientos y por municipio/localidad con
  tolerancia a acentos, errores comunes y sinónimos; comida primero
  intacta.
- Endurecimiento: guardas por módulo tabla por tabla (cierre del
  pendiente del Bloque G) además de permiso y suspensión, con módulos
  compartidos y guarda al crear en transaccionales para no atrapar
  operaciones vivas. Respaldo/restauración auditados: establecimiento
  (configuración + catálogo, fusión por nombre, sin ventas/clientes/
  caja, superadmin sin acceso a negocios ajenos) y plataforma
  (planes/módulos/giros); procedimiento completo en
  `docs/RESPALDO_RESTAURACION.md`. Migración
  `20261229002200_pwa_horarios_endurecimiento.sql` e `install.sql`
  regenerado 00100–02200, **sin aplicar**, sin push ni republicar.
- Verificado en local: 295/295 unitarias (19 archivos), SQL embebido
  001–022 + `pwa_horarios_endurecimiento_tests.sql` e `install.sql`
  desde cero, `tsc -b`, lint 0 errores (1 aviso previo), build base
  `/APP-LOXICHA-MUSE/` y preview con manifest/service worker/offline/
  iconos en 200. Roadmap A–H completo en local.

## 29-dic-2026 — Puesta en producción (auditoría integral, local)

- Panel real: Alojamiento/Eventos vuelven a ser alcanzables
  (navegación, `?tab=` y alarma); cambiar de pestaña ya no recarga
  todos los datos; carga del panel en una oleada paralela.
- Rendimiento móvil: división por ruta/módulo + vendor con huella;
  primera pantalla −54 % sin comprimir / −49 % gzip (medido en
  `docs/PUBLICACION_Y_RENDIMIENTO.md`, con el procedimiento exacto de
  publicación nuevo: subir todo `dist/` incluido `assets/`).
- Primera pantalla acotada a comida, vistas públicas paginadas, fotos
  diferidas, SW v2 con precache del cascarón, aviso en español si un
  módulo no descarga y recarga única por versión nueva.
- Errores en español en toda la app, sesión vencida explicada, sin
  textos técnicos visibles, favicon de marca.
- Migración 023 sin aplicar (mínimo privilegio en triggers + índices
  FK), `install.sql` regenerado y superficie anon congelada por
  prueba SQL. Guía `docs/LANZAMIENTO_PARA_JORDY.md`.

## 30-dic-2026 — Perfil por giro y arranque de agenda (local)

- Reporte «Integra+»: consultorio con insignias de comida y sin poder
  agendar; sin plantilla de odontología encontrable. Causa raíz: no
  había perfil por giro (pick up nacía encendido para todos, la
  configuración ofrecía entregas de comida a cualquier giro, el plan
  activaba especialidades ajenas, la tienda/panel no filtraban por giro
  y el checklist de agenda vivía enterrado sin botones).
- `src/domain/sectorProfile.ts` como fuente única + espejo SQL en
  migración 024; giro nuevo Odontología/dentista; alta/aceptación/demo
  coherentes; tienda, panel, resumen y configuración por giro; negocio
  mixto solo con activación avanzada explícita
  (`extra_capabilities`/módulo).
- Migración 024 sin aplicar: corrección segura e idempotente de
  existentes mal configurados (criterio en `docs/PERFIL_POR_GIRO.md`),
  defensa en servidor para pedidos, vista pública con
  `extra_capabilities`, plantillas de servicios expandidas.
  `install.sql` regenerado 00100–02400.
- Asistente de arranque de agenda visible con botones por paso y
  activación en un toque; plantillas buscables por sinónimos en
  $0/no disponibles; propietario nuevo guiado según su giro.

## 30-dic-2026 — Primera pantalla aprobada por Jordy (local)

- Nueva primera pantalla (`FoodHomePage` + `CommunityStoreCard`):
  zona predominante real con pin y Entrar/Soy negocio a la derecha;
  pestañas Comida/Servicios/Alojamiento/Eventos con línea terracota
  (Servicios = servicios + salud, Eventos = entretenimiento, vía
  `sectorGroup`); categorías reales grandes; filtros en píldoras
  funcionales sobre negocios y comida; «Negocios de tu comunidad»
  horizontal con todos los giros, insignia real y chip de acción por
  perfil (`storeActionChips`); promociones/destacados reales;
  «Comida para ti» con «+» como hoy; buscar flotante abajo
  «¿Qué se te antoja hoy?» con carrito flotante y safe-area.
- Lógica pura nueva en `src/infrastructure/marketplace.ts`
  (`HOME_MODES`, `predominantZone`, `HOME_FILTERS`,
  `storeMatchesHomeFilters`, `filterHomeStores`,
  `filterHomeFoodProducts`, `storeActionChips`) con 4 pruebas nuevas
  en `tests/foodHome.test.ts`. Sin descarga extra (tiendas ya
  completas, catálogo solo comida paginado), panel intacto.
- Verificado en local: 327/327 unitarias (22 archivos), lint 0
  errores, build base `/APP-LOXICHA-MUSE/` verde. Sin push ni
  republicar; detalle en `docs/REDISENO_CLIENTE.md`.

## 30-dic-2026 — Actualización que sí llega + carga en teléfono (local)

- Causa raíz del reporte de Jordy («tarda mucho en cargar y no aparece
  la actualización», iPhone con datos móviles): `sw.js` salía idéntico
  entre publicaciones (`CACHE_VERSION` manual 'v2' sin subir), el
  navegador nunca detectaba versión nueva y la navegación red-primero
  sin timeout se colgaba hasta servir el cascarón viejo sin avisar.
- Versión automática por contenido en cada build
  (`scripts/sw-version.mjs` + plugin en `vite.config.ts`): `dist/sw.js`
  lleva huella de lo publicado; `public/sw.js` es plantilla con
  marcador y el build falla si falta. Registro con
  `updateViaCache:'none'` y comprobación al abrir/volver/online/cada
  15 min; aviso «Hay una versión nueva» + Actualizar, recarga una vez
  por versión, sesión y carrito conservados.
- Navegación red-primero con timeout 3.5 s y revalidación; assets con
  huella caché-primero sin refresco de fondo y copiados de la caché
  anterior al actualizar (sin re-descargar React/Supabase); precaché
  sin iconos grandes.
- Primera pantalla: consultas de hasta 4 oleadas a 2 (firma de fotos en
  paralelo con el catálogo de comida; tiendas de todos los giros una
  sola vez, sin duplicar; sin caché de datos), sesión inicial compartida,
  membresías+admin en paralelo, `preconnect` a Supabase. Primera
  pantalla ≈665,594 B / 187,505 B gzip (antes ≈663,470 / 186,852).
- Verificado en local: 339/339 unitarias (23 archivos, 12 nuevas en
  `tests/pwaActualizacion.test.ts`), lint 0 errores, build base
  `/APP-LOXICHA-MUSE/` con variables reales verde, `dist/sw.js` con
  versión `becb5df82a65c` y `dist/404.html` = copia de `index.html`.
  Sin push, sin tocar Supabase real, sin republicar: detalle en
  `docs/PUBLICACION_Y_RENDIMIENTO.md` §30-dic-2026.

## 30-dic-2026 — Limpieza de código muerto (local)

- Retirado solo lo probado muerto (grafo de imports desde `main.tsx`,
  exportaciones con cero referencias, CSS sin uso, duplicados exactos):
  25 archivos (respaldo histórico, portada CSS vieja, assets de
  plantilla, shims sin consumidores, copias viejas de publicación en la
  raíz y en `docs/`, bytecode de `scripts/`), 21 exportaciones muertas y
  37 reglas CSS muertas de marketplace. `.gitignore` ignora
  `__pycache__/`/`*.pyc`; mapa de `docs/ARQUITECTURA_MODULAR.md` sin los
  shims borrados.
- Sin cambio de comportamiento: mismas rutas, mismos 19 módulos del
  registro, mismos textos/permisos/flujos. Conservados los `index.ts` de
  módulo, la demo y los adaptadores documentados como pendientes.
- Verificado en local: 357/357 unitarias antes y después (25 archivos,
  sin borrar pruebas), lint 0 errores, build base `/APP-LOXICHA-MUSE/`
  con variables reales verde, primera pantalla 673,083 → 667,763 B
  (gzip 189,612 → 188,893 B), cero referencias rotas. Sin push ni
  republicar; detalle en `docs/LIMPIEZA_CODIGO_2026-12-30.md`.

## 30-dic-2026 — Integraciones fuera de la vista del dueño (local)

- Jordy aprobó corregir el pendiente de la limpieza: la sección
  «Integraciones» salió de Configuración del panel del negocio. Es
  detalle técnico que no le sirve al dueño; ninguna función real se
  perdió ni ninguna integración se desconectó. Si una integración
  futura necesita que el dueño capture algo (su WhatsApp, su impresora
  de tickets), volverá como sección propia en Configuración, con el
  nombre del servicio en lenguaje sencillo y solo cuando la conexión
  sea real.
- Por dentro el estado ya no miente: `src/integrations/adapters.ts`
  refleja Supabase conectado solo con variables reales y datos reales
  (sesión del panel o tienda pública), y no conectado en la
  demostración con datos de ejemplo. WhatsApp, correo, pagos, CFDI e
  impresora siguen honestos como no conectados.
- Textos técnicos parecidos en Configuración pasaron a lenguaje
  sencillo (migraciones, permisos con nombre interno, push, staging,
  JSON de respaldo) y el ticket ya no manda a ver Integraciones.
- Verificado en local: 365/365 unitarias (26 archivos, 8 nuevas en
  `tests/integraciones.test.ts`, sin borrar pruebas), lint 0 errores,
  build base `/APP-LOXICHA-MUSE/` verde. Sin push ni republicar.
