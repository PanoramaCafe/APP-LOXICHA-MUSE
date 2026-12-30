



\# APP RESTAURANTE — ESTADO ACTUAL DEL PROYECTO



\*\*Documento:\*\* CURRENT\_STATUS.md  

\*\*Versión:\*\* 1.0  

\*\*Fecha de actualización:\*\* 24 de diciembre de 2026  

\*\*Estado general:\*\* Proyecto en desarrollo activo.  

\*\*Repositorio:\*\* PanoramaCafe/APP-RESTAURANTE  

\*\*Rama principal:\*\* main



\---



\## 1. RESUMEN EJECUTIVO



APP RESTAURANTE cuenta con una aplicación web funcional en su etapa inicial, desarrollada con React, Vite y TypeScript, conectada a Supabase.



Se ha establecido un sistema de control de versiones con Git y un repositorio privado en GitHub.



También se han aplicado remotamente las primeras migraciones de identidad, permisos y seguridad de Supabase, hasta la migración 010.



El proyecto se encuentra en una etapa de consolidación de arquitectura, documentación, seguridad e implementación progresiva de funcionalidades.



No debe considerarse que la plataforma multisectorial completa ya está desarrollada.



\## 2. ENTORNO DE DESARROLLO



| Elemento | Estado |

|---|---|

| Sistema operativo | Windows 11 |

| Terminal | PowerShell |

| Node.js | 26.15.1 |

| npm | 11.21.3 |

| Vite | 8.4.6 |

| React | 19.3.1 |

| TypeScript | Instalado |

| React Router | Instalado |

| Supabase JS | ^2.121.0 |

| Git | Instalado |

| GitHub | Conectado |



\### Ubicación local



`C:\\Users\\iordi\\APP-RESTAURANTE`



\### Servidor de desarrollo



`http://localhost:5173/`



El servidor se ejecuta en una ventana de PowerShell independiente. No cerrar esa ventana cuando se encuentre trabajando en la aplicación.



Utilizar una segunda ventana de PowerShell para ejecutar comandos y administrar el proyecto.



\### Particularidades de Windows



Para ejecutar npm desde PowerShell se utiliza:



`npm.cmd`



Esto evita problemas con las políticas de ejecución de scripts.



\## 3. CONTROL DE VERSIONES



\### Git local



\- Repositorio inicializado.

\- Identidad configurada: PanoramaCafe.

\- Correo configurado: panoramaacaffe@gmail.com.

\- Rama principal: main.



\### GitHub



\- Organización/usuario: PanoramaCafe.

\- Repositorio: APP-RESTAURANTE.

\- Visibilidad: Private.

\- URL: https://github.com/PanoramaCafe/APP-RESTAURANTE.git.

\- Rama remota: origin/main.



\### Primera versión registrada



\- Commit inicial: `0105731`.

\- Mensaje: Initial commit - APP RESTAURANTE.

\- Archivos registrados: 27.

\- Líneas agregadas: 4,887.



La primera versión se subió correctamente a GitHub.



En la última comprobación, el repositorio local estaba sincronizado con el remoto y no tenía cambios pendientes.



\### Exclusiones de seguridad



El archivo `.gitignore` excluye:



\- `.env.local`, mediante `\*.local`.

\- `node\_modules/`.

\- `dist/`.



No modificar estas protecciones sin revisar previamente sus implicaciones.



\## 4. ESTRUCTURA LOCAL IDENTIFICADA



Archivos principales:



\- `.gitignore`

\- `README.md`

\- `package.json`

\- `package-lock.json`

\- `index.html`

\- `vite.config.ts`

\- `tsconfig.json`

\- `tsconfig.app.json`

\- `tsconfig.node.json`

\- `eslint.config.js`



Código fuente identificado:



\- `src/App.tsx`

\- `src/App.css`

\- `src/index.css`

\- `src/main.tsx`

\- `src/lib/supabase.ts`

\- `src/features/auth/`

\- `src/features/store-tablet/`

\- `src/assets/`



Archivos relevantes de autenticación:



\- `LoginPage.tsx`

\- `LoginPage.css`

\- `StoreRouteGuard.tsx`

\- `useAuthStore.ts`



Archivos relevantes del panel:



\- `DashboardLayout.tsx`

\- `DashboardLayout.css`



También existe `src/App.backup.tsx`.



No asumir que este archivo es prescindible: revisar su contenido y referencias antes de eliminarlo.



Esta estructura corresponde al estado inicial registrado en Git. Debe verificarse contra el repositorio real antes de realizar cambios.



\## 5. ESTADO DEL FRONTEND



\### Implementado o identificado



\- Aplicación React con Vite.

\- Configuración TypeScript.

\- Integración del cliente Supabase.

\- Componentes de autenticación.

\- Protección de rutas del establecimiento.

\- Estructura inicial del panel de negocio.

\- Establecimiento piloto Panorama Café.



\### Pendiente de auditoría



\- Verificar todas las rutas implementadas.

\- Revisar la arquitectura actual de componentes.

\- Identificar componentes reutilizables.

\- Revisar estados de autenticación.

\- Comprobar la correspondencia entre permisos del backend y permisos visuales.

\- Revisar experiencia de usuario y diseño responsive.

\- Verificar los flujos completos del panel.

\- Evaluar rendimiento y accesibilidad.



\### No considerar implementado sin comprobación



\- Marketplace gastronómico completo.

\- Marketplace multisectorial.

\- Panel administrativo general completo.

\- Gestión integral de múltiples negocios.

\- PWA.

\- Capacitor.

\- Aplicaciones móviles publicadas.



\## 6. ESTADO DE SUPABASE



\### Proyecto



\- Nombre: App Restaurante.

\- ID: `owgtuchohcwtmtyzywxx`.

\- Región: us-east-1.

\- Estado conocido: ACTIVE\_HEALTHY.



\### Tablas identificadas



1\. audit\_logs

2\. categories

3\. customer\_phone\_guards

4\. customers

5\. loyalty\_ledger

6\. order\_items

7\. orders

8\. product\_variants

9\. products

10\. promotion\_redemptions

11\. promotion\_rewards

12\. promotions

13\. punch\_cards

14\. store\_members

15\. store\_secrets

16\. stores

17\. platform\_members

18\. permissions

19\. role\_permissions

20\. store\_member\_permissions



Las 20 tablas identificadas tienen RLS habilitado según las verificaciones realizadas.



\### Migraciones aplicadas remotamente



| Migración | Descripción |

|---|---|

| 001–004 | Migraciones anteriores existentes en Supabase |

| 005 | Identidad de plataforma y permisos |

| 006 | Refuerzo de seguridad de funciones |

| 007 | Catálogo de permisos y reducción de privilegios |

| 008 | Aplicación de permisos en políticas RLS |

| 009 | Aplicación de permisos en funciones operativas |

| 010 | Permisos de clientes, equipo y canje de recompensas |



Las migraciones 005 a 010 fueron aplicadas correctamente en Supabase.



\### Identidad y permisos



Se creó el sistema de administración general mediante `platform\_members`.



Se configuraron:



\- Un superadministrador.

\- 18 permisos en el catálogo.

\- 17 permisos predeterminados para admin.

\- 10 permisos predeterminados para staff.

\- Permisos individuales mediante `store\_member\_permissions`.



El propietario conserva acceso completo al negocio.



\### Funciones operativas protegidas



Se incorporaron verificaciones de permisos en:



\- cancel\_order\_with\_side\_effects

\- complete\_order\_and\_stamp

\- confirm\_order\_and\_queue\_pos

\- grant\_pos\_stamp\_and\_rollover

\- issue\_reward\_and\_rollover\_card



\### Verificaciones realizadas



\- Existencia del catálogo de permisos.

\- Asignaciones predeterminadas por rol.

\- Existencia del superadministrador.

\- RLS habilitado.

\- Protección de determinadas funciones operativas.

\- Restricción de acceso a `store\_secrets`.

\- Prueba de permisos del superadministrador.

\- Pruebas de privilegios de tablas y funciones seleccionadas.



\### Pendientes de seguridad



La seguridad no está certificada como terminada.



Se necesita:



1\. Probar una cuenta real de propietario.

2\. Probar una cuenta real de administrador.

3\. Probar una cuenta real de staff.

4\. Probar permisos individuales de autorización y denegación.

5\. Ejecutar pruebas negativas de acceso.

6\. Revisar posibles problemas de recursividad en políticas RLS.

7\. Auditar las funciones públicas de pedidos y seguimiento.

8\. Verificar exposición de información de clientes.

9\. Revisar privilegios restantes de funciones auxiliares.

10\. Revisar índices y rendimiento de consultas.

11\. Comprobar protección de datos en operaciones entre establecimientos.



No declarar terminada la auditoría hasta contar con resultados documentados.



\## 7. MIGRACIONES LOCALES



Las migraciones 005 a 010 fueron aplicadas remotamente.



Sin embargo, al último estado conocido, el proyecto local no tenía una carpeta `supabase` ni los archivos SQL correspondientes organizados en Git.



Esta es una tarea pendiente prioritaria.



Antes de sincronizar o reconstruir el historial:



\- Revisar qué archivos existen realmente.

\- Recuperar las definiciones exactas de las migraciones.

\- Conservar el orden histórico.

\- Evitar aplicar nuevamente migraciones ya ejecutadas.

\- No inventar archivos SQL basados únicamente en descripciones.

\- Verificar correspondencia entre historial remoto y local.



\## 8. DATOS DEL NEGOCIO PILOTO



El establecimiento inicial es Panorama Café.



El proyecto contempla validar progresivamente:



\- Menú digital.

\- Categorías.

\- Productos y variantes.

\- Disponibilidad.

\- Pedidos.

\- Operación de cocina.

\- Promociones.

\- Clientes.

\- Fidelización.

\- Ventas y reportes.

\- Configuración del negocio.



El modelo de datos ya contiene tablas relacionadas con varias de estas áreas.



La existencia de tablas no implica que todos los flujos estén implementados en el frontend.



\## 9. PWA Y APLICACIÓN MÓVIL



Estado: pendiente de implementación y validación.



La dirección tecnológica recomendada es:



React + Vite → Web responsive → PWA → Evaluación de Capacitor.



No realizar una migración a React Native sin una decisión arquitectónica expresa.



\## 10. RESPALDOS



Se cuenta con:



1\. Repositorio Git local.

2\. Repositorio privado GitHub.

3\. Primer commit registrado.

4\. Archivo ZIP de respaldo previo:



`C:\\Users\\iordi\\APP-RESTAURANTE-respaldo-2026-12-24.zip`



El ZIP fue verificado y excluye `.env.local`, `node\_modules` y `dist`.



\## 11. PRIORIDADES PENDIENTES



\### Prioridad 1 — Documentación y continuidad



\- Crear y mantener el contexto maestro.

\- Mantener actualizado este documento.

\- Crear CHANGELOG.md.

\- Crear SECURITY\_STATUS.md.

\- Crear NEXT\_TASK.md.

\- Establecer protocolo permanente de continuidad con Codex.



\### Prioridad 2 — Consolidación de Supabase



\- Recuperar migraciones SQL exactas.

\- Organizar el historial local.

\- Auditar las políticas RLS.

\- Realizar pruebas con distintos roles.

\- Documentar resultados.



\### Prioridad 3 — Auditoría del frontend



\- Inspeccionar estructura real.

\- Verificar autenticación.

\- Verificar autorización.

\- Revisar panel de negocio.

\- Identificar deuda técnica.

\- Establecer una arquitectura modular progresiva.



\### Prioridad 4 — Expansión funcional



\- Consolidar experiencia gastronómica.

\- Desarrollar marketplace público.

\- Desarrollar administración general.

\- Preparar incorporación de múltiples establecimientos.

\- Incorporar otros sectores progresivamente.



\### Prioridad 5 — Distribución



\- Evaluar PWA.

\- Evaluar Capacitor.

\- Preparar estrategia de publicación móvil.



\## 12. REGLAS PARA ACTUALIZAR ESTE DOCUMENTO



Actualizar este documento cuando:



\- Se complete una funcionalidad importante.

\- Se cambie la arquitectura.

\- Se modifique la estructura del backend.

\- Se aplique una migración.

\- Se corrija un problema de seguridad.

\- Se incorpore una tecnología.

\- Cambie una prioridad importante.



No registrar como terminado algo que solamente se haya propuesto o planificado.



Cada actualización debe distinguir:



\- Implementado.

\- Verificado.

\- Pendiente.

\- En investigación.

\- Propuesto.



\---



\*\*FIN DE CURRENT\_STATUS.md\*\*


---

## Actualización 28 de diciembre de 2026 — primer bloque funcional del panel

Trabajo realizado sobre la copia del repositorio (ZIP de GitHub del
24-dic-2026), preservando Auth, `store_members`, RPC `is_platform_admin`,
`StoreRouteGuard` y `DashboardLayout`.

**Construido y verificado en esta sesión:**

- Arquitectura modular por capas: `src/domain/`, `src/application/`,
  `src/security/`, `src/infrastructure/`, `src/integrations/`,
  `src/presentation/` (ver `docs/ARQUITECTURA.md`).
- Panel empresarial funcional sobre **adaptador local de desarrollo/demo**
  (localStorage, datos demo etiquetados y borrables): dashboard calculado,
  productos/categorías/variantes, inventario con movimientos trazables y
  alertas, POS con carrito/descuento/método de pago/ticket imprimible,
  cancelación que revierte inventario, clientes, lealtad/sellos, proveedores,
  caja (apertura/movimientos/corte con diferencia), reportes por periodo con
  exportación CSV/JSON, personal/permisos, configuración y módulos activables,
  catálogo de planes SaaS sin cobros reales.
- Motor transversal de operaciones con máquina de estados validada y pago como
  eje separado; gastronomía básica encima: menú con disponibilidad, pedidos
  por mesa/para llevar, comandas/cocina.
- RBAC+ABAC de dominio: owner/admin/staff + superadmin de plataforma, perfiles
  combinables, permisos individuales, denegaciones explícitas que prevalecen,
  nadie eleva sus privilegios, admin no nombra admins ni modifica owners,
  denegación por defecto. Aislamiento multi-tenant en lecturas (`scoped()`).
- Las pestañas de `DashboardLayout` ya no son placeholders: abren los módulos
  reales (adaptador local, con aviso en pantalla). Ruta `/demo` para probar sin
  credenciales.
- La app **arranca sin variables de Supabase** en modo demo explícito
  (`src/lib/supabase.ts` ya no lanza error); con variables, el login real se
  conserva. No se simula conexión alguna.
- Adaptadores de integración con estado honesto "no conectado" (WhatsApp,
  correo, pagos, CFDI, impresora térmica, Supabase) y requisitos declarados.
- `supabase/migrations/README.md`: reconciliación 001–010 pendiente; **no** se
  inventó SQL porque las columnas no están documentadas.
- README reemplazado (era la plantilla de Vite) y `.env.example` agregado
  (solo nombres de variables).

**Verificaciones ejecutadas (28-dic-2026):** `npm install` OK (+ vitest como
devDependency), `npm test` 16/16 pruebas, `npm run lint` 0 errores (1 warning
preexistente en `useAuthStore`), `npm run build` OK, smoke test del servidor
de desarrollo sin credenciales: `GET /` 200 y `GET /demo` 200.

**Pendiente / no verificado:** sincronización de módulos con tablas reales de
Supabase (requiere reconciliar esquema), mapeo a los 18 permisos reales,
pruebas con cuentas reales por rol, documentos rectores DA-001…DT-001 no
están en el repo (pendiente de incorporar), marketplace público y panel de
administración general.

---

## Actualización 28 de diciembre de 2026 — SQL desde cero (proyecto nuevo)

El propietario confirmó que no tiene el SQL de las migraciones 001–010 y
autorizó construir el SQL desde cero, independiente del proyecto anterior.

**Construido:**

- 5 migraciones versionadas en `supabase/migrations/`
  (`20261228000100` a `20261228000500`) para un proyecto Supabase **nuevo y
  vacío**, con advertencia de no aplicarlas sobre el proyecto anterior.
  Esquema multi-tenant completo: plataforma, tiendas, sucursales, membresías,
  permisos por rol/perfil con excepciones grant/deny, módulos/planes/
  suscripciones, productos, inventario por sucursal, clientes/lealtad,
  proveedores, mesas, caja, motor de operaciones con pago como eje separado,
  pagos, promociones, auditoría e integraciones sin secretos. Compatibilidad:
  `stores(id, slug, name, accent_color)`, `store_members(store_id, user_id,
  role)`, RPC `is_platform_admin()`.
- Seguridad en la base: RLS en todas las tablas, ninguna política para
  `anon`, helpers security definer con `search_path` fijo, denegación
  explícita que prevalece, guardas anti-escalada (admin no nombra admins ni
  modifica owners, nadie se autoasigna permisos, siempre queda un owner),
  contratar módulos es comercial y activarlos es del owner.
- RPC transaccionales: `create_store_with_owner`, `confirm_sale` (atómica e
  idempotente, precios desde la base, efectivo exige caja abierta),
  `cancel_operation` (revierte inventario/pago/caja), `transition_operation`,
  `adjust_inventory`, `close_cash_session`.
- `src/infrastructure/supabaseRepository.ts` implementado de verdad contra
  este esquema (consultas tipadas + RPC), sin romper el modo demo ni el login.
- `supabase/README.md` con los pasos exactos para crear el proyecto nuevo y
  aplicar las migraciones; `supabase/tests/rls_tests.sql` repetible en local.

**Verificado:** parseo `pglast` de las 5 migraciones y aplicación completa en
PostgreSQL embebido con stub de `auth`, con pruebas aprobadas de aislamiento
multi-tenant, deny explícito, anti-escalada, venta/idempotencia/cancelación,
cierre de caja, transiciones y `anon` sin acceso.

**Pendiente:** aplicar en el proyecto Supabase nuevo real (lo hace el
propietario con los pasos de `supabase/README.md`), conectar el panel a estos
datos en lugar del adaptador local, pruebas con cuentas reales por rol y
documentos rectores DA-001…DT-001.

## Actualización 28 de diciembre de 2026 — panel cableado a Supabase real

**Construido:**

- Selección de fuente excluyente (`src/infrastructure/panelData.ts`):
  Supabase real solo con variables configuradas + sesión + membresía de la
  tienda y fuera de `/demo`; en cualquier otro caso, adaptador local
  etiquetado como demo. Nunca se mezclan datos demo con reales, y si la
  carga real falla se muestra el error con reintento, sin sustituir por demo.
- Mapeo completo filas Supabase → modelo del panel (tienda, sucursales con
  stock por sucursal activa, productos/categorías, inventario y movimientos,
  clientes/lealtad, proveedores, caja y movimientos, ventas y pedidos desde
  `operations` + `operation_items` + `payments`, miembros con perfiles y
  excepciones grant/deny traducidas a permisos de UI, módulos, suscripción,
  mesas y auditoría). Aviso visible de la fuente activa y selector de
  sucursal cuando hay varias.
- Escrituras reales por módulo, todas con recarga y errores en español:
  productos/categorías (con ajuste de existencia inicial vía RPC),
  inventario por RPC `adjust_inventory`, POS por RPC `confirm_sale`
  (idempotente) y cancelación por RPC `cancel_operation`, pedidos de
  gastronomía (operación + artículos, transiciones por RPC
  `transition_operation`, pago append-only + eje de pago), clientes,
  proveedores, caja (apertura, movimientos, cierre por RPC
  `close_cash_session`), lealtad, configuración de tienda/sucursales,
  activación de módulos y edición de miembros/permisos existentes.
- Sin simulaciones: invitar miembros (falta flujo Auth/correo), contratar
  módulos y cambiar de plan (acción comercial de plataforma, sin pasarela)
  se explican en la UI en modo real en vez de fingir el guardado. Cualquier
  acción no cableada en modo real avisa y no guarda nada local.
- `DashboardLayout` expone todos los módulos y el dashboard ya es el real
  (sin bienvenida estática); `/demo` fuerza el adaptador local.

**Verificado:** `npm test` 23/23 (16 de dominio + 7 nuevos de selección de
adaptador, mapeo, permisos grant/deny y errores), `npm run lint` 0 errores
(1 warning preexistente en `useAuthStore`), `npm run build` OK (86 módulos),
smoke `GET /` y `GET /demo` 200 sin credenciales.

**Límite honesto:** aún no hay proyecto Supabase creado, así que el cableado
está verificado contra el contrato de las migraciones y con pruebas de
mapeo, no contra una base real con sesión. Pendiente: crear el proyecto,
aplicar migraciones, configurar variables y probar por rol con cuentas
reales (owner/admin/staff/platform admin/anónimo).

## 28-dic-2026 — Proyecto Supabase nuevo aplicado

- Proyecto creado por Jordy: **MUSE APP** (`dgqghpudosrnvamvwets`, us-west-2, ACTIVE_HEALTHY).
- Las 5 migraciones del esquema nuevo se aplicaron automáticamente vía Management API con el token guardado en Secure Vault. Verificación: **32 tablas públicas, 61 políticas RLS**.
- URL pública: https://dgqghpudosrnvamvwets.supabase.co — la clave pública quedó en `.env.local` local (fuera de Git).
- Pendiente: crear el primer usuario (confirmación por correo activa), dar de alta Panorama Café y pruebas por rol con cuentas reales. El intento de registro de prueba por API expiró por tiempo de espera; no se confirmó si ese usuario de prueba se creó.
- Primer usuario creado por Jordy y confirmado en Auth. Se dio de alta **Panorama Café** (`panorama-cafe`) con Jordy como owner, sucursal Principal, suscripción trial y 5 módulos activos, usando la RPC `create_store_with_owner`.
- Pruebas por rol en la base real (28-dic-2026): owner/admin/staff con permisos correctos, externo sin acceso, escalada de staff bloqueada y admin sin poder modificar al owner. Se detectó y corrigió un fallo del trigger de auditoría al borrar tiendas (migración 20261228000600, aplicada). Tienda y usuarios de prueba eliminados; queda solo Panorama Café.
- App publicada en la cuenta de Jordy **iordivalencia-lab** (iordivalencia@gmail.com): https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/ — repositorio público de publicación con la app compilada en un solo archivo; el código fuente sigue en PanoramaCafe/APP-LOXICHA-MUSE. Panel: /panel/panorama-cafe.
- Rediseño UI/UX (28-dic-2026): sistema visual con tokens (acento terracota propio, tipografía, radios y sombras), lenguaje tipo app de delivery sin copiar marcas: portada y login con identidad, barra lateral en escritorio y barra inferior móvil con hoja "Más", insignia visible de datos reales vs demostración, resumen con saludo, accesos rápidos, KPI grandes, gráfica legible y estados vacíos con siguiente paso, POS con buscador píldora, chips de categoría, tarjetas de producto con inicial y botón circular de agregar, carrito con cantidades, métodos de pago visuales, total grande y barra flotante móvil "Ver carrito", pedidos como tarjetas de estado (nuevo/confirmado/en preparación/listo) con tiempo transcurrido y acciones grandes, sellos de lealtad visuales, confirmaciones antes de cancelar ventas/pedidos, cerrar caja y borrar demo, foco visible, objetivos táctiles ≥44px y respeto a prefers-reduced-motion. Sin cambios en cableado Supabase/demo, permisos, RPC ni rutas. Verificado: 23/23 pruebas, lint 0 errores (1 warning preexistente de useAuthStore), build con VITE_BASE_PATH=/APP-LOXICHA-MUSE/ correcto y preview local 200 en inicio y demo. No se pudo capturar pantalla: el Chromium del entorno exige política WebGL y no arranca en headless. Pendiente: verificar y republicar (agente principal) y revisión visual con Jordy en su celular.
- Marketplace público construido (28-dic-2026, sin aplicar aún a Supabase real): migración `20261228000700_marketplace_public.sql` con visibilidad opt-in (`is_public`/`is_open`, descripción y localidad), vistas públicas curadas para anon y alta pública idempotente de Panorama Café; pantalla `/marketplace` estilo delivery con buscador, chips de giro/municipio, tiendas abiertas primero y catálogo público por tienda sin pedidos simulados; control en Configuración del panel para mostrar/ocultar la tienda y abrir/cerrar. Seguridad probada en Postgres embebido: anon solo lee las vistas y ninguna tabla interna.

## 28-dic-2026 — Documento Maestro, matriz y Bloque A (solicitudes públicas)

- Documento Maestro guardado en `docs/DOCUMENTO_MAESTRO.md` y auditoría honesta
  por sección en `docs/MATRIZ_CUMPLIMIENTO.md`. Roadmap secuencial A–H en
  `NEXT_TASK.md`: A solicitudes públicas, B invitaciones/cuentas de cliente,
  C compras/gastos/rentabilidad, D gastronomía avanzada, E agenda/citas,
  F alojamiento/eventos, G panel global SaaS, H PWA/endurecimiento.
- **Bloque A construido, sin aplicar aún a Supabase real:** migración
  `20261228000800_public_requests.sql` (configuración de solicitudes y métodos
  de pago por tienda con defecto solo efectivo, RPC pública validada e
  idempotente con precios desde BD, seguimiento por código no adivinable,
  antiabuso básico en Postgres), carrito y envío en la tienda pública del
  marketplace sin cuenta, solicitudes en Pedidos del panel con origen/contacto/
  método y confirmación por transiciones existentes, configuración real en el
  panel. Sin pasarela, sin datos de tarjeta, pago pendiente hasta que el
  negocio cobra, sin descuento de inventario al solicitar.
- Verificado: 41/41 pruebas, lint 0 errores (1 warning preexistente), build con
  base `/APP-LOXICHA-MUSE/` correcto, Postgres embebido con migraciones 001–008
  e `install.sql` desde cero, pruebas de RPC y de anon sin lectura interna.
- Pendiente del agente principal: aplicar la migración 008 al proyecto real
  MUSE APP, verificar anon contra PostgREST, republicar y probar una solicitud
  real de Panorama Café. Siguiente bloque: B (invitaciones y cuentas de cliente).

## 29-dic-2026 — Arquitectura modular + Bloque B (Personas), sin aplicar aún

Contexto del coordinador: la migración 008 (Bloque A) ya está aplicada al
proyecto real MUSE APP. Este bloque se construyó en local; **no** se hizo
push ni se aplicó ninguna migración a Supabase real (lo verifica/aplica el
coordinador).

**Parte 1 — Arquitectura modular (sin cambiar comportamiento):**

- Las 13 pantallas del panel salieron del monolito `PanelApp.tsx`
  (~1,575 líneas) a `src/modules/<modulo>/` (resumen, productos/inventario,
  ventas, pedidos, clientes/lealtad, proveedores, caja, reportes, personal,
  configuración/planes), cada uno con componente, `services.ts` (frontera
  de datos sobre el repositorio existente), lógica pura cuando aplica,
  estilos propios cuando los necesita e `index.ts` público.
- `PanelApp.tsx` quedó como orquestador delgado (~360 líneas): fuente de
  datos excluyente, `PanelContext` y render desde el **registro central**
  `src/modules/registry.ts` (id, nombre, icono, módulo SaaS, permiso,
  componente). `DashboardLayout` lee la misma navegación; agregar/quitar
  un módulo ya no toca el layout.
- Marketplace público movido a `src/modules/marketplace/` con su CSS;
  shims de compatibilidad en `src/presentation/`. Contrato compartido en
  `src/shared/` (panel, sesión, iconos). Guía completa en
  `docs/ARQUITECTURA_MODULAR.md`, enlazada desde `docs/ARQUITECTURA.md`,
  con reglas de dependencia, cómo crear un módulo, cómo corregir un error
  sin tocar los demás y qué sigue sin modularizar (CSS compartido del
  panel, `features/auth|store-tablet`, repositorio único tras los
  services) con plan de extracción.
- Mismas rutas, permisos, datos reales/demo excluyentes y diseño delivery.
  Único cambio visible menor: la barra lateral del panel real dice
  «Dashboard» (antes «Resumen») por el nombre único del registro.

**Parte 2 — Bloque B Personas (migración `20261229000900_personas.sql`):**

- **Invitaciones de personal**: tabla `store_invitations` (correo
  normalizado, rol, perfiles, sucursal opcional, token solo como hash
  SHA-256, estado pendiente/aceptada/revocada/expirada, expiración 7 días,
  quién invitó, auditoría), RLS deny-by-default y RPC security definer
  `create/revoke/accept_store_invitation`: jerarquía (admin solo invita
  staff, staff no invita, nadie se invita a sí mismo ni se eleva),
  aceptación solo con sesión y correo coincidente, un solo uso,
  expiración y revocación validadas en servidor, reinvitar revoca el
  enlace anterior. UI en Personal con enlace copiable e historial;
  ruta pública `/invitacion/:token` con registro/login y errores en
  español. **Sin envío de correo**: no hay proveedor conectado; se dice
  en la UI y el adaptador queda documentado pendiente de credenciales.
- **Asignación a sucursal**: `store_members.branch_id` con FK compuesta
  multi-tenant; se asigna al invitar o al editar la membresía y se ve en
  Personal. Null = toda la tienda (como hoy).
- **Nombres reales**: `user_profiles` (nombre visible propio) + RPC
  `list_store_member_directory`: compañeros ven el nombre; el correo solo
  quien tiene `staff.write` o la propia persona.
- **Cuenta opcional de cliente** (`/cuenta`, módulo `cuenta-cliente`):
  registro/login con Supabase Auth sin mezclar con membresías;
  `customer_profiles` + `customer_favorites` con RLS estricto por
  `auth.uid()`; corazón de favorito en tarjetas y tienda del marketplace,
  acceso «Mi cuenta», favoritos e historial/seguimiento propios
  (`list_my_public_requests`). Las solicitudes nuevas con sesión se
  vinculan (`operations.customer_user_id` desde `auth.uid()`); las
  anteriores sin cuenta **no** se vinculan por correo/teléfono (sin
  verificación sería inseguro) y siguen con su código de seguimiento.
  Marketplace sigue usable sin cuenta; en demo, favoritos locales
  etiquetados y sin fingir cuentas ni historial. Lealtad en la cuenta:
  documentada como pendiente de vinculación verificada aprobada por el
  propietario; no se muestra ni se finge.
- Si la migración 009 aún no está aplicada, el panel sigue funcionando y
  Personal/Mi cuenta lo explican sin sustituir por demo.

**Verificaciones ejecutadas (29-dic-2026):**

- `npm test`: **52/52** (41 anteriores + 11 nuevas de Personas/registro).
- `npm run lint`: 0 errores (1 warning preexistente en `useAuthStore`).
- Build `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build`: correcto
  (aviso de chunk >500 kB preexistente). Preview local: `/`, `/marketplace`,
  `/cuenta`, `/invitacion/abc` y `/demo` responden 200.
- Postgres embebido (`scripts/test-sql.py`, nuevo): migraciones 00100–00900
  + `personas_tests.sql` + `public_requests_tests.sql` + `rls_tests.sql`
  en verde; también `--install-sql` con `supabase/install.sql` regenerado
  (9 migraciones) desde cero en verde. Casos Personas: aceptación solo por
  correo correcto, reutilización rechazada, expiración, revocación,
  reinvitación, admin no invita admin, staff no invita, auto-invitación
  rechazada, sucursal ajena imposible, directorio con correo acotado,
  favoritos/historial solo propios, solicitud con/sin sesión, anon
  bloqueado.

**Pendiente del coordinador:** aplicar la migración 009 al proyecto real
MUSE APP, verificar RPC/RLS contra PostgREST con cuentas reales
(owner/admin/staff/invitado/cliente/anon), republicar y probar una
invitación real de Panorama Café y una cuenta de cliente. Siguiente
bloque: C (compras, gastos y rentabilidad).

## Actualización 29-dic-2026 — Primera pantalla: marketplace de comida

Decisión de producto de Jordy: la ruta raíz `/` ya no es la portada
institucional; es el **marketplace de comida** para activar la decisión
rápida del cliente.

- **Arriba a la izquierda**, dos accesos táctiles: «Entrar» (cliente, a
  `/cuenta`; con sesión dice «Mi cuenta») y «Soy negocio» (dueño/
  administrador, al login de negocio existente en `/panel/:slug`; con
  sesión y membresía dice «Mi negocio» y lleva a su panel).
- Buscador prominente «¿Qué se te antoja hoy?», chips desde las
  **categorías reales** de productos de comida (sin categorías, no hay
  chips inventados) y sección principal de **productos** de
  establecimientos de comida: foto real si existe o inicial, precio,
  tienda, localidad, abierto/cerrado, abiertas primero. «Ver y agregar»
  lleva a la tienda pública con `?producto=` y el producto queda en el
  carrito si la tienda acepta solicitudes; si está cerrada o no acepta,
  solo se ve el catálogo.
- Después: establecimientos de comida (tarjetas con favorito). Más
  abajo, **bloques de otros giros** (comercio, servicios, salud y
  belleza, alojamiento, entretenimiento) que llevan a
  `/marketplace?grupo=…`; el buscador general encuentra «dentista» u
  «hotel» por giro/términos estructurados (`SECTOR_GROUPS` en
  `src/infrastructure/marketplace.ts`, con `FOOD_SECTORS` =
  cafetería/restaurante/comida/bar).
- **Sin migración nueva**: las vistas `marketplace_*` ya exponen
  `store_id` y solo columnas públicas; productos/categorías entre tiendas
  se cruzan en el cliente con su tienda. No se amplió la exposición (sin
  costos, stock, SKU ni datos internos; anon sigue sin tablas base).
- Hoy Panorama Café no tiene productos reales cargados: la sección de
  comida lo dice honestamente («Aún no hay comida publicada»), muestra el
  establecimiento y el camino del dueño para cargar su menú. En demo,
  comida de ejemplo etiquetada. Error real: reintento en español, sin
  sustituir por demo.
- `/marketplace` (todos los giros, con `?q=` y `?grupo=`), 
  `/marketplace/:slug`, `/cuenta`, login de negocio y `/panel/:slug`
  intactos. Componente nuevo `FoodHomePage` en el módulo marketplace.
- Verificaciones: **60/60 pruebas** (8 nuevas en `tests/foodHome.test.ts`:
  giros de comida, solo productos de comida abiertas primero, chips/
  categorías, búsqueda, bloques dentista/hotel, acceso de negocio,
  `?producto=`, demo etiquetada), lint 0 errores (1 warning preexistente
  en `useAuthStore`), build `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` correcto,
  preview local `/`, `/marketplace`, `/marketplace?grupo=salud`,
  `/cuenta`, `/demo` → 200. Sin push ni republicación: lo hace el agente
  principal. Siguiente bloque sigue siendo C (compras/gastos/rentabilidad)
  y cargar el menú real de Panorama Café para poblar la primera pantalla.

## Actualización 29-dic-2026 — Menú/Catálogo con variantes e importar/exportar (en local, sin aplicar)

- El módulo de productos ahora se llama **«Menú»** para giros de comida y
  **«Catálogo»** para otros giros (mapa único en
  `src/shared/catalogLabels.ts`, reutilizado por registro/navegación,
  panel y tienda pública; sector normalizado sin acentos/mayúsculas).
- Lista por categorías con buscador, precio o **«desde $X»**, variantes
  resumidas e **interruptor grande Disponible/No disponible** por producto
  y por variante. Producto no disponible: no se vende en POS ni se pide en
  marketplace; en la tienda pública se muestra atenuado «No disponible»
  sin poder agregarlo. Variante no disponible: visible, no seleccionable.
- Editor sencillo (nombre, descripción, categoría existente o nueva al
  vuelo, precio base, foto URL opcional, disponible, inventario/costo en
  sección plegable) con **variantes de precio final propio**
  (ej. Alitas 5/7/10 piezas $100/$125/$175). En BD se guarda el delta
  (`price_delta = final − base`); un producto con variantes se vende/pide
  siempre eligiendo variante. Guardado real atómico por RPC
  `save_catalog_product`; demo local etiquetada.
- **Exportar CSV** (categoria, producto, descripcion, precio, disponible,
  variante, precio_variante, disponible_variante; una fila por variante),
  **plantilla descargable** e **importar CSV** con vista previa (resumen
  crear/actualizar, errores por fila en español), actualización por
  categoría+nombre sin acentos/mayúsculas y **sin borrar nunca** lo
  ausente. Parser con comillas, CRLF, BOM de Excel y separador `;`.
  Importación real atómica por RPC `import_catalog` (permiso
  `products.write` + auditoría); filas con error no se importan, las
  válidas sí (todo-o-nada dentro de la RPC).
- Variantes en uso real: tienda pública con selector por variante y
  carrito por variante; solicitud pública con `variant_id` validado en
  servidor (pertenencia, disponibilidad, precio desde BD, snapshot en
  `operation_items.variant_id/variant_name`, idempotencia/anti-abuso
  intactos); POS con selector de variante y `confirm_sale` validando
  variante/precio desde BD (líneas sin variante intactas); pedidos/cocina
  e historial muestran la variante. Primera pantalla de comida con
  «desde $X» y solo productos pedibles.
- Migración **`20261229001000_menu_variants.sql` sin aplicar a Supabase
  real**: `product_variants.is_available/sort_order`, FK compuesta de
  variante en `operation_items`, vistas `marketplace_products` (con
  `is_available`) y nueva `marketplace_product_variants` (solo columnas
  públicas, precio final), RPC de guardado/importación y variantes en
  `confirm_sale`/`create_public_request`. `install.sql` regenerado
  (10 migraciones). Pendiente del agente principal: aplicar 009+010,
  verificar con cuentas reales, republicar y cargar el menú.
- **Menú real de Panorama Café transcrito** del PDF a
  `docs/menus/panorama-cafe-2026.csv`: 21 categorías, 125 productos,
  10 variantes; dudas en `docs/menus/panorama-cafe-2026-dudas.md` (copeo
  de mezcal sin precio y copeo de vodka ambiguo, excluidos) y procedimiento
  de carga en `docs/menus/README.md`. **No se cargó nada a Supabase real.**
- Modificadores/extras (extras +$15, salsa a elegir, toppings, «frío +$5»)
  **no se cobran en la app todavía**: quedan anotados en descripciones y
  son alcance del **Bloque D** (ver NEXT_TASK). No se fingieron.
- Verificaciones en local: 76/76 pruebas unitarias, lint y build
  `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` (ver reporte de la sesión), SQL en
  Postgres embebido con `supabase/tests/menu_variants_tests.sql` en verde
  junto a Personas/A/RLS, también `--install-sql`.

## Actualización 2026-12-29 — Flujo completo del pedido del cliente

Construido en local según `docs/FLUJO_PEDIDO_CLIENTE.md` (aprobado por
Jordy). **Migración 011 sin aplicar a Supabase real y sin republicar**: el
coordinador verifica y el agente principal aplica/republica. Panorama Café
no se tocó (si está cerrada, sigue cerrada; sin datos reales cargados).

- Configuración de entrega por negocio: domicilio/pick up/comer dentro,
  costo y mínimo de envío, zonas en texto, tiempo estimado y
  teléfono/WhatsApp públicos de contacto.
- Carrito de una sola tienda persistido con confirmación al mezclar, notas
  por producto, checkout con entrega solo entre las ofrecidas, pago solo
  habilitado sin pasarela, teléfono MX de 10 dígitos, resumen
  subtotal/envío/total y envío idempotente validado en servidor (precios,
  variantes, disponibilidad, entrega, pago y envío desde BD).
- Bandeja del negocio: entrantes destacados, aceptar/rechazar con motivo,
  preparación, listo con etiqueta según entrega (estado interno `lista`),
  entregado, cancelación con motivo, llamada/WhatsApp al cliente,
  dirección/mesa, cobro conectado a caja (efectivo exige caja abierta y
  genera movimiento `venta_efectivo`; tarjeta/transferencia no mueven caja).
  Al aceptar se vincula/crea el cliente privado por teléfono.
- Seguimiento del cliente por código sin cuenta y en historial con cuenta:
  línea de estados según entrega, actualización periódica (10 s código,
  15 s historial; sin fingir push), contacto del negocio y cancelación
  solo en «Orden recibida».
- Alarma persistente en el panel (Web Audio, sin archivos): suena y muestra
  tarjeta urgente hasta atender (aceptar/rechazar o «Ya lo estoy
  atendiendo», registrado quién/cuándo vía RPC), pausa de 5 min que reanuda,
  botón «Activar sonido de pedidos», detección cada 15 s. Con el panel
  cerrado no suena: no hay push.
- Verificaciones locales: 91/91 pruebas unitarias (8 archivos), lint
  0 errores (1 warning preexistente en `useAuthStore`), build
  `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` en verde, SQL embebido con
  migraciones 001–011 + pruebas (incl. `order_flow_tests.sql`) y también
  `--install-sql` con `install.sql` regenerado. Smoke de rutas locales 200.
- Siguiente paso: aplicar 011 a MUSE APP, verificar RLS/RPC con cuentas
  reales, republicar, configurar la entrega de Panorama Café y probar el
  recorrido completo real.

## Actualización 29-dic-2026 (constructor, sin aplicar/republicar)

Menú agrupado con opciones y extras, carrito desplegable y corrección
del bug Cocina/Pedidos construidos localmente con migración
`20261229001200_menu_extras.sql` **sin aplicar**. Siguiente paso del
agente principal: aplicar 012, republicar, importar
`docs/menus/panorama-cafe-2026-agrupado.csv`, verificar Tortas/cocina y
ejecutar el script de desactivación de originales. Detalle y límites:
`docs/MENU_AGRUPADO_EXTRAS.md`.

## Actualización 29-dic-2026 (rediseño visual, sin aplicar/republicar)

Rediseño visual compacto, limpio y cálido pedido por Jordy tras probar el
piloto Panorama Café: solo presentación, sin cambios de lógica, base de
datos, rutas, permisos ni textos de cobro. Panel con un solo encabezado
(negocio + menú de usuario), sin saludos duplicados, banner ni etiquetas
técnicas en datos reales (la demo sigue etiquetada como demostración),
lateral angosto claro, barra inferior de 4 accesos + «Más», indicadores
4 en computadora y 2×2 en teléfono, alerta de stock solo con total y
«Ver inventario» y sin marcar mínimo 0 como «por acabarse». Menú de la
tienda pública y primera pantalla en lista compacta (filas 64–75px,
nombre/precio, descripción máx. 2 líneas, botón «+», sin cuadro con
inicial si no hay foto), agrupado por categoría con buscador y pestañas
fijas; cálculo documentado de 5 productos sin desplazarse en 360×740.
Sistema y cálculo: `docs/SISTEMA_VISUAL.md`. Verificado localmente:
107/107 pruebas, lint 0 errores (1 aviso previo en `useAuthStore.ts`),
build con `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` y preview 200 en `/`,
tienda pública, `/demo` y `/marketplace`. Sin push ni migraciones: el
coordinador verifica y el agente principal republica.

## Actualización 29-dic-2026 (grupos de elección, sin aplicar/republicar)

Grupos de elección del cliente construidos localmente (migración
`20261229001300_choice_groups.sql` sin aplicar): Alitas «Elige tu salsa»
requerido con máximo según tamaño (5 piezas → 1; 7/10 → 2) y Malteadas
«Elige tu sabor» requerido elegir 1 a precio único $40, con
Gansito/Ferrero +$15 porque en el menú real cuestan $55 (confirmar con
Jordy si quiere igualarlos). Editor en el panel con vista previa,
selector de chips en tienda pública/POS/pedido interno, snapshot en
cocina/seguimiento/historial, CSV ampliado sin romper el anterior, CSV
agrupado de Panorama actualizado y SQL idempotente
`docs/menus/panorama-cafe-elecciones.sql`. Siguiente paso del agente
principal: aplicar 012/013 en orden, republicar, importar el CSV,
ejecutar el SQL de elecciones y verificar. Detalle y límites:
`docs/GRUPOS_ELECCION.md`.

## Actualización 29-dic-2026 (menú desde cero + rediseño cliente, sin aplicar/republicar)

Asistente de arranque de menú en el panel (pasos en español sencillo,
plantillas por giro cafetería/restaurante/taquería/comida rápida/
pizzería que nacen en $0 y no disponibles, patrones de elección
editables —salsas según tamaño, salsa para dippear en tenders, base de
crepa/waffle/hot cakes máximo 2, sabor al mismo precio—, vista previa
del cliente y checklist de publicación con datos reales) y rediseño de
la vista del cliente tipo delivery con identidad propia (portada/logo,
buscador grande redondeado, carrusel de categorías con foto/icono fijo
y scrollspy, promociones y destacados solo reales, filas con foto
cuadrada a la derecha y «+» encima o icono de categoría, panel de
producto desde abajo con «Agregar · $total», barra flotante «Ver
pedido», animaciones cortas y esqueletos). Subida de fotos a bucket
privado `store-media` con políticas por tienda y lectura pública solo
de fotos referenciadas por negocios públicos (migración
`20261229001400_menu_media_featured.sql` sin aplicar; `install.sql`
regenerado 00100–01400). Sin push, sin tocar datos reales de Panorama
Café y sin cargar tenders/base/helados hasta confirmar reglas. Jordy
quiere capturas en teléfono antes de continuar: lista de pantallas en
`docs/REDISENO_CLIENTE.md`. Detalle: `docs/MENU_DESDE_CERO.md` y
`docs/REDISENO_CLIENTE.md`. Siguiente paso del agente principal:
aplicar 012/013/014 en orden, republicar, capturar las pantallas
listadas y verificar subida de foto real con la cuenta de Jordy.

## Actualización 29-dic-2026 (duplicados e iconos, sin aplicar/republicar)

Corrección de raíz de productos duplicados en Panorama Café: migración
`20261229001500_import_dedupe.sql` sin aplicar. `import_catalog` ahora
casa por categoría+nombre normalizados cuando `product_id` viene nulo
(antes solo actualizaba con id y el CSV agrupado cargado por script
duplicó), actualizando el producto más completo; igual categoría,
variantes y extras sin id. Plan del cliente y demo alineados, y la
lectura pública deduplica defensivamente mostrando el más completo.
Script idempotente `docs/menus/panorama-cafe-deduplicar.sql` para
desactivar duplicados reales conservando el más completo, sin borrar
historial y con reporte. Presentación sin foto reforzada: cuadro derecho
88/80px siempre reservado con icono de categoría y «+» encima, portada
cálida con icono en círculo y logo con icono cuando no hay foto subida;
la foto, si existe, va encima del icono. Verificado localmente:
147/147 pruebas unitarias, lint 0 errores (1 aviso previo), build con
base `/APP-LOXICHA-MUSE/`, SQL embebido migraciones 001–015 + pruebas e
`install.sql` desde cero. Siguiente paso del agente principal: aplicar
014 si falta y 015, ejecutar el script de deduplicación revisando su
reporte, republicar y verificar en vivo sin repetidos y con iconos.

## Actualización 29-dic-2026 (registro de negocios + superadministrador, sin aplicar/republicar)

Formulario público «Registra tu negocio» (`/registra-tu-negocio`, acceso
«Soy negocio» → `/soy-negocio` con registrar/entrar), panel del
superadministrador (`/superadmin`: solicitudes en revisión/aceptadas/no
aceptadas con detalle, aceptar crea tienda+plan+módulos según giro y
propietario por membresía o invitación de un solo uso con enlace copiable
y WhatsApp manual, rechazar con motivo, alta manual, establecimientos
con activar/suspender/cambiar plan/nuevo enlace de propietario y
actividad auditada) y aislamiento reforzado: la migración
`20261229001600_registro_negocios_superadmin.sql` cierra el bypass por el
que el admin de plataforma heredaba permisos dentro de tiendas ajenas
(ahora manda la membresía; el superadmin no ve ventas/clientes/caja ni
entra como dueño ajeno) y deja `create_store_with_owner` solo para el
superadministrador para que la aprobación no se pueda saltar.
`install.sql` regenerado (16 migraciones). Verificado en local: 158/158
pruebas unitarias, lint 0 errores (1 aviso previo en `useAuthStore`),
build con base `/APP-LOXICHA-MUSE/`, SQL embebido migraciones 001–016 +
todas las pruebas (incl. `registro_negocios_tests.sql`: válida/inválida/
duplicada/idempotente, no-admin rechazado, aceptar tienda+owner/
invitación, rechazar con motivo, aislamiento entre tiendas y del
superadministrador). Detalle y procedimiento para dejar a Jordy como
superadministrador y aprobar el primer negocio:
`docs/REGISTRO_NEGOCIOS_SUPERADMIN.md`. Siguiente paso del agente
principal: aplicar 016 a MUSE APP, insertar a Jordy en
`platform_admins` (SQL del documento), republicar y probar el recorrido
real (solicitud → aceptar → enlace → menú desde cero).

## Actualización 29-dic-2026 (Bloque C compras/gastos/rentabilidad, sin aplicar/republicar)

Bloque C construido en local con migración
`20261229001700_compras_gastos_rentabilidad.sql` **sin aplicar** a
Supabase real y sin republicar: el coordinador verifica y el agente
principal aplica la 017 a MUSE APP y republica. Detalle completo,
paso a paso para el dueño, fórmula y límites:
`docs/COMPRAS_GASTOS_RENTABILIDAD.md`.

- **Compras** (módulo nuevo): proveedor existente o nuevo al vuelo,
  fecha, renglones con cantidad/costo/total, forma de pago efectivo de
  caja (exige caja abierta y genera salida), transferencia o crédito
  con vencimiento opcional y folio de factura/nota. Recepción inmediata
  que alimenta el inventario de la sucursal con **costo promedio
  ponderado** y movimiento trazable ligado a la compra; insumo nuevo no
  vendible (`products.is_supply`, fuera de menú/POS/vista pública) o
  producto vendible con precio. Crédito con saldo por proveedor,
  abonos idempotentes y alerta de vencido. Cancelación/devolución con
  motivo: revierte inventario, costo, saldo y abonos y regresa el
  efectivo a la caja abierta, sin borrar historial; si la mercancía ya
  se vendió/usó se rechaza explicándolo.
- **Gastos** (módulo nuevo): registro rápido con categorías sencillas
  editables (semilla renta/luz/agua/gas/nómina/transporte/mantenimiento/
  otros por tienda), monto, fecha, forma de pago, nota y foto de
  comprobante privada opcional en `store-media/<tienda>/comprobantes/`
  (solo permiso de gastos; nunca pública). Recurrentes mensuales como
  plantilla + recordatorio «Toca registrar» con registro manual
  idempotente del periodo; nada se cobra solo. Cancelación con reversa
  de caja e historial conservado.
- **Rentabilidad** en Reportes (y tira del mes en Resumen): ventas,
  cobros, costo de lo vendido, gastos y **utilidad estimada** separados
  sin confundir; «sin costo registrado» por producto y utilidad
  incompleta cuando falta costo; margen por producto/categoría,
  productos más vendidos, compras por proveedor, saldos por pagar,
  flujo simple y neto de caja; CSV de reporte, compras y gastos. Las
  compras no se restan en la utilidad (doble conteo). Límites: costo
  promedio vigente (no histórico por venta) y sin costo de
  extras/recetas hasta el Bloque D.
- **Permisos/módulos**: `compras.ver/editar/cancelar` y
  `gastos.ver/editar/cancelar` propios (owner/admin todo; perfil
  inventario compra sin cancelar; perfil reportes solo lee); módulos
  SaaS compras/gastos en todos los planes y activados para tiendas
  existentes por la migración. RLS deny-by-default, RPC atómicas
  idempotentes, auditoría, aislamiento entre negocios y del
  superadministrador. Sin la 017, la app no se rompe y avisa en español;
  la demo trae ejemplos etiquetados.
- Verificado en local: 179/179 pruebas unitarias (21 nuevas), lint
  0 errores (1 aviso previo en `useAuthStore`), build con base
  `/APP-LOXICHA-MUSE/`, SQL embebido migraciones 001–017 + todas las
  pruebas (incl. `compras_gastos_tests.sql`) e `install.sql` desde cero
  en verde, preview 200 en raíz/demo/marketplace. Siguiente paso:
  aplicar 017, republicar, verificar con cuentas reales y que Jordy
  capture sus primeras compras/gastos; después Bloque D (recetas y
  costeo).

## Actualización 29-dic-2026 (Bloque D gastronomía avanzada, sin aplicar/republicar)

Bloque D construido en local con migración
`20261229001800_recetas_mesas.sql` **sin aplicar** a Supabase real y sin
republicar (detalle en `docs/GASTRONOMIA_AVANZADA.md`):

- **Recetas e ingredientes** en el editor del producto: destino base,
  variante con factor (alitas 5=1, 7=1.4, 10=2), extra o elección;
  unidades sencillas con conversión documentada (g↔kg, ml↔L,
  cucharada=15 ml, porción=1 pieza); costo en vivo desde el costo de
  compra del insumo, margen y % de costo visibles, «sin costo» sin
  inventar; plantillas rápidas opcionales y ninguna receta inventada
  para Panorama Café. Interruptor de existencias del producto terminado
  para platillos con receta.
- **Descuento de insumos** al cobrar en POS y al entregar el pedido
  (triggers en BD, espejo demo), con consumo trazable y movimiento;
  faltante registrado sin negativos silenciosos y sin bloquear por
  defecto (configurable a bloquear en Inventario); reversa al cancelar
  la venta. Rentabilidad usa costo de receta cuando existe.
- **Mesas visuales**: módulo Mesas + vista en Pedidos (libre/ocupada/
  pedido en curso, cuenta por mesa, abrir pedido en mesa con el mismo
  formulario, crear/editar mesas con permiso de configuración).
- Permisos reutilizados (productos/operaciones/configuración), RLS
  deny-by-default, RPC `save_recipe` atómica, auditoría, aislamiento y
  superadmin sin acceso; sin la 018 la app avisa en español y no se
  rompe; demo etiquetada con receta y mesas de ejemplo.
- Verificado en local: 201/201 pruebas unitarias (22 nuevas), lint
  0 errores (1 aviso previo), build con base `/APP-LOXICHA-MUSE/`, SQL
  embebido migraciones 001–018 + todas las pruebas (incl.
  `recetas_mesas_tests.sql`) e `install.sql` desde cero en verde.
  Siguiente paso: aplicar 018 (después de la 017), republicar, verificar
  con cuentas reales y que Jordy capture sus recetas/mesas reales;
  después Bloque E (agenda y citas).

## Actualización 29-dic-2026 (Bloque E agenda y citas, local)

- Agenda administrativa para servicios/salud/belleza (sin expediente
  clínico): servicios con duración/precio/foto/disponible,
  profesionales con servicios que realizan, horario semanal y
  bloqueos, reglas (citas en línea o solo internas, anticipación,
  horizonte, cancelación cliente, métodos existentes), plantillas de
  arranque $0/no disponibles (barbería, salón, consultorio
  administrativo, taller) y checklist de publicación.
- Cliente agenda sin cuenta obligatoria (servicio, profesional o
  cualquiera, día/hora libres reales, nombre/teléfono MX, nota
  administrativa, método al atender), folio + código, seguimiento y
  cancelación según regla; con cuenta prellena e historial «Mis
  citas». Marketplace «Agendar cita» sin tocar la home de comida.
- Negocio: vista día/semana, aceptar/rechazar/empezar/terminar/no
  asistió/cancelar con motivo/reprogramar/cita manual, cobro
  conectado a caja como pedidos, alarma reutilizada, citas de hoy en
  Resumen e historial administrativo por cliente.
- Migración `20261229001900_agenda_citas.sql` e `install.sql`
  regenerado (00100–01900), **sin aplicar ni republicar**. Sin la 019
  la app avisa en español y no finge guardar. Demo etiquetada
  «Barbería Ejemplo (demo)».
- Verificado en local: 222/222 unitarias, lint 0 errores (1 aviso
  previo), build base `/APP-LOXICHA-MUSE/`, SQL embebido 001–019 +
  `agenda_citas_tests.sql` e `install.sql` desde cero en verde.
  Detalle: `docs/AGENDA_CITAS.md`. Siguiente paso del coordinador:
  revisar, aplicar 019, verificar en real y republicar.

## Bloque F — Alojamiento y eventos (29-dic-2026, local, sin aplicar)

- Reservaciones de habitaciones/cabañas (unidades con capacidad,
  tarifa por noche, cantidad de idénticas, foto, reglas de entrada/
  salida, noches, anticipación, cancelación y anticipo opcional
  porcentaje/monto con saldo visible) y eventos (sesiones con
  capacidad total, tipos de boleto con precio y cupo por tipo,
  acceso por código/folio sin duplicar, taquilla), reutilizando el
  motor de operaciones como citas: folio, seguimiento, alarma,
  cobro/caja con pago parcial, clientes e historial.
- Anti-sobreventa transaccional en servidor (traslape, unidades
  idénticas, bloqueos; capacidad de sesión y cupo por tipo),
  cancelación del cliente según regla documentada, plantillas
  hotel/cabañas/evento en $0/no disponibles y checklist de
  publicación. Marketplace con «Reservar»/«Comprar boletos» sin
  tocar la primera pantalla de comida; demo etiquetada de cabañas y
  evento. Sin migración 020 la app avisa en español y no finge.
- Migración `20261229002000_alojamiento_eventos.sql` creada e
  `install.sql` regenerado 00100–02000. **Sin aplicar** a Supabase
  real, sin push y sin republicar por este bloque.
- Verificado en local: 259/259 unitarias (17 archivos), `tsc -b` sin
  errores, lint 0 errores (1 aviso previo), build base
  `/APP-LOXICHA-MUSE/`, SQL embebido 001–020 +
  `alojamiento_eventos_tests.sql` e `install.sql` desde cero en
  verde. Detalle: `docs/ALOJAMIENTO_EVENTOS.md`. Siguiente paso del
  coordinador: revisar, aplicar 020, verificar en real y republicar.

## Bloque G — Administración global SaaS: planes, límites y cobros (29-dic-2026, local)

Construido en local, migración `20261229002100_planes_limites_cobros.sql`
**sin aplicar**, sin push ni republicar. Detalle y guía para Jordy:
`docs/PLANES_LIMITES_COBROS.md`.

- **Planes editables por el superadministrador** (`/superadmin` →
  Planes y precios): crear/editar nombre, descripción, precio mensual,
  módulos incluidos, límites (sucursales, usuarios, productos/servicios,
  operaciones por mes; vacío = sin límite), días de prueba y de gracia.
  Módulos adicionales con precio mensual propio, contratables por
  establecimiento desde Cobros. Semillas provisionales marcadas
  (Básico $149, Negocio $349, Pro $699, adicionales $49–$199).
- **Snapshot de contratación:** editar precios/límites no rompe
  suscripciones existentes; cada negocio conserva sus condiciones hasta
  cambiar de plan o renovar (pagar al convertir la prueba o ya vencido).
  Pagar por adelantado extiende y conserva el precio. Al renovar, si un
  módulo incluido dejaría de estarlo, el servidor exige confirmación.
- **Límites en servidor** (triggers/RPC, mensajes en español con cómo
  ampliar): sucursales, usuarios (invitaciones pendientes cuentan),
  productos/servicios activos y operaciones del mes; activar/usar
  módulo no contratado rechazado (agenda/alojamiento/eventos en sus RPC
  y vistas; productos/servicios/unidades/eventos al crear). Cobertura
  exacta y hueco honesto (tablas internas sin guarda por módulo) en el
  documento del bloque.
- **Vencimiento:** prueba/vigente → gracia configurable (opera con
  aviso visible en el panel) → suspendida por falta de pago (solo
  lectura en escrituras principales + tienda pública oculta, sin borrar
  datos). Al registrar el pago se reactiva. Estado derivado de fechas,
  sin cron.
- **Cobros sin pasarela:** superadmin registra pago recibido (monto,
  efectivo/transferencia/otro, fecha, meses, nota), folio interno
  `SUS-000001`, extiende vencimiento. Panel Cobros: por vencer/vencidas
  con filtros, ingresos por mes, historial por negocio y reciente,
  recordatorio WhatsApp prellenado, ajuste de vencimiento con motivo y
  solicitudes de ampliación. El negocio ve plan, módulos, límites/uso,
  vencimiento, recibos y solicita ampliación sin fingir pago en línea.
- **Grandfathering:** al aplicar 021 todo establecimiento queda con al
  menos 30 días vigentes/prueba, límites ≥ uso actual y módulos
  activados incluidos; módulos de giro dejan de figurar como
  adicionales cobrados. Panorama Café no queda bloqueado.
- Seguridad: precios/contrataciones/pagos solo por RPC superadmin
  auditadas; negocio solo lee lo suyo; superadmin sin acceso a datos
  privados; RLS deny-by-default en pagos/solicitudes; demo etiquetada;
  sin migración la app avisa en español. `install.sql` regenerado
  00100–02100.
- Verificado en local: 274/274 unitarias (18 archivos), SQL embebido
  001–021 + `planes_limites_cobros_tests.sql` e `install.sql` desde
  cero, `tsc -b`, lint 0 errores (1 aviso previo), build base
  `/APP-LOXICHA-MUSE/`. Siguiente paso del coordinador: revisar, aplicar
  021 tras la 020, republicar, Jordy pone precios reales y cobra el
  primer mes; verificar en real. Siguiente bloque: H.

## Actualización 29-dic-2026 — Bloque H construido en local (sin aplicar)

PWA instalable (manifest/iconos propios, service worker de cascarón,
sin conexión honesto sin fingir envíos, actualización segura),
notificaciones del navegador con panel abierto/en segundo plano y push
con app cerrada solo preparado (falta servidor VAPID), horario semanal
con zona horaria e interruptor de emergencia que prevalece, búsqueda
de productos/servicios entre establecimientos con tolerancia a
acentos/errores, guardas por módulo tabla por tabla (cierre del
pendiente del Bloque G) y respaldo/restauración auditados de
establecimiento y plataforma. Migración
`20261229002200_pwa_horarios_endurecimiento.sql` e `install.sql`
00100–02200 **sin aplicar**, sin push ni republicar: al republicar hay
que subir junto a `index.html`/`404.html` los archivos PWA
(`manifest.webmanifest`, `sw.js`, `offline.html`, `icons/*.png`).
295/295 unitarias, SQL embebido 001–022 e `install.sql` desde cero,
lint 0 errores, build base `/APP-LOXICHA-MUSE/` y preview PWA en 200.
Roadmap A–H completo en local. Detalle: `docs/PWA_CONECTIVIDAD.md` y
`docs/RESPALDO_RESTAURACION.md`.

## Actualización 29-dic-2026 — Puesta en producción (auditoría integral, local sin aplicar/republicar)

Auditoría completa de recorridos, seguridad, accesibilidad y
rendimiento móvil; correcciones aplicadas en local. El agente principal
verifica, aplica la migración 023 si hace falta y republica con el
procedimiento NUEVO de `docs/PUBLICACION_Y_RENDIMIENTO.md` (ya no es
HTML único: se sube todo `dist/`, incluido `assets/`).

- **ALTO corregido**: Alojamiento y Eventos eran inalcanzables en el
  panel real (faltaban en la navegación de `DashboardLayout`, en
  `?tab=` y en el destino de la alarma). Ahora están, con prueba de
  regresión que exige que la navegación cubra todo el registro.
- **Rendimiento móvil**: código dividido por ruta/módulo + librerías
  con huella. Primera pantalla JS+CSS+HTML: 1,421,559 → 648,298 B
  (−54 %; gzip 360,974 → ≈184,000 B, −49 %). Cambiar de pestaña ya no
  recarga todos los datos del negocio; la carga del panel es una sola
  oleada en paralelo (antes ~8 secuenciales); la primera pantalla solo
  baja catálogo de comida y las vistas públicas van paginadas (sin
  corte silencioso en 1000 filas); fotos diferidas; SW v2 precachea el
  cascarón con huella. Pedazo que no carga = aviso en español con
  reintento y recarga única por versión nueva, nunca pantalla en
  blanco; sesión y carrito se conservan.
- **Errores en español**: traductor compartido
  (`src/shared/friendlyError.ts`); sesión vencida se explica en el
  login; fuera textos técnicos visibles (Supabase/RPC/RBAC/roles en
  inglés/«Dashboard» → «Resumen») y favicon de plantilla reemplazado
  por la marca café/terracota.
- **Seguridad**: superficie anon exacta y limpia en Postgres embebido
  (solo RPC públicas conocidas + vistas públicas; anon no escribe
  tablas; 71/71 tablas con RLS; definer con search_path). Migración
  `20261229002300_puesta_en_produccion.sql` **sin aplicar**: revoca
  EXECUTE heredado en funciones de trigger e índices FK operativos;
  `install.sql` regenerado 00100–02300 y regresión permanente en
  `supabase/tests/puesta_en_produccion_tests.sql` (la superficie anon
  queda congelada por prueba).
- **Guía para Jordy**: `docs/LANZAMIENTO_PARA_JORDY.md` (qué probar en
  el teléfono con datos móviles, qué configurar, qué vigilar).
- Verificación local: ver reporte de la sesión (unitarias, lint,
  build, SQL embebido e install.sql). Sin push, sin aplicar
  migraciones, sin tocar Supabase real, sin republicar.

## Actualización 30-dic-2026 — Perfil por giro + citas probables (local sin aplicar/republicar)

Reporte real de Jordy: «Integra+» (consultorio) no permitía agendar
como cliente y mostraba «Acepta pedidos en línea», «Pick up» y «Comer
dentro»; no encontró plantilla de odontología. Causa raíz y detalle
completo en `docs/PERFIL_POR_GIRO.md`.

- **Fuente única por giro** (`src/domain/sectorProfile.ts` + espejo SQL
  en migración 024): comida pedidos/pick up-domicilio-comer dentro según
  configure; comercio catálogo/recoger-envío sin comer dentro;
  servicios/salud-belleza/consultorio citas sin pedidos ni entregas;
  alojamiento reservaciones; entretenimiento boletos. Giro nuevo
  explícito **Odontología / dentista**. Publicar/abrir/aceptar en línea
  siguen opt-in.
- **Alta coherente** (registro superadmin, alta manual,
  `create_store_with_owner`, demo): nace con valores de su giro; el
  snapshot conserva plan+giro pero solo se activan núcleo + especialidad
  del giro. Tienda pública, primera pantalla, panel, barra inferior,
  resumen y configuración solo muestran lo del giro; lo extra es
  activación avanzada explícita de negocio mixto
  (`stores.extra_capabilities` o módulo especializado).
- **Corrección de existentes** en la migración 024, idempotente y sin
  borrar datos: apaga pedidos/entregas solo en giros de
  citas/alojamiento/eventos sin operaciones de pedido ni catálogo con
  precios; con evidencia se respeta como mixto. Integra+ queda
  corregido por la migración si cumple el criterio. El servidor rechaza
  pedidos sin capacidad de pedidos y «comer dentro» fuera de comida.
- **Citas probables**: asistente de arranque visible en Agenda y
  Resumen con botón por paso, explicación accionable si la tienda está
  publicada sin poder agendar, activación en un toque explícito al
  completar servicios+profesional+horario, plantillas buscables con
  sinónimos (odontología/dentista, consultorio general, barbería, salón,
  taller, veterinaria, asesoría) en $0/no disponibles, sin expediente
  clínico. Propietario nuevo aterriza en Resumen según su giro.
- Migración `20261230002400_perfil_por_giro.sql` **sin aplicar**;
  `install.sql` regenerado 00100–02400. Sin push, sin tocar Supabase
  real, sin republicar: el agente principal verifica, aplica, comprueba
  Integra+ y republica todo `dist/`. Procedimiento para Jordy en
  `docs/PERFIL_POR_GIRO.md`.

## Actualización 30-dic-2026 — Proceso manual de giros asentado

A petición de Jordy, el proceso para configurar/agregar giros de manera
manual (sin depender de Muse) quedó escrito como guía oficial en
`docs/PROCESO_MANUAL_GIROS.md`: qué decide el giro, requerimientos
mínimos por grupo, alta paso a paso (registro → aceptación → arranque →
prueba como cliente → prueba en panel), cómo agregar un giro nuevo
declarando en la fuente única (`src/domain/sectorProfile.ts` + espejo
SQL) sin condicionales sueltos, negocio mixto solo por activación
explícita, reglas de oro con el caso Integra+ como ejemplo, lista de
verificación final y qué hacer si algo sale mal. Huecos honestos
documentados: crear giros y cambiar el giro de un negocio existente
siguen requiriendo código/migración, no hay botón en el panel. Solo
documentación; sin cambios de código.

## Actualización 30-dic-2026 — Primera pantalla aprobada por Jordy (local sin republicar)

Jordy aprobó la propuesta visual de la primera pantalla y quedó
aplicada en local (detalle en `docs/REDISENO_CLIENTE.md`): zona real
predominante con pin + Entrar/Soy negocio a la derecha (Mi cuenta/Mi
negocio con sesión), modos por giro Comida/Servicios/Alojamiento/
Eventos (activo con línea terracota; Servicios incluye salud para que
Integra+ se encuentre ahí), categorías reales grandes, filtros en
píldoras funcionales (Abiertos ahora/Acepta pedidos/Para recoger/
Agendar cita), «Negocios de tu comunidad» con todos los giros y chip
de acción real por perfil, promociones/destacados solo reales,
«Comida para ti» con «+» como hoy y buscar flotante abajo con carrito
flotante. Sin descarga extra: las tiendas de todos los giros ya
llegaban y el catálogo sigue acotado a comida paginado. Panel y
lógica de pedidos/citas intactos.

- Verificación local: `npm test` 327/327 (22 archivos, 4 nuevas),
  lint 0 errores, build `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` verde.
- Sin push, sin migraciones, sin tocar datos reales ni republicar:
  el agente principal republica y verifica en vivo (Panorama Café e
  Integra+ en la comunidad, filtros y barra flotante en teléfono).

## Actualización 30-dic-2026 — Limpieza de código muerto (local sin republicar)

A petición de Jordy se retiró solo código demostrablemente muerto, sin
cambiar comportamiento (detalle y evidencia en
`docs/LIMPIEZA_CODIGO_2026-12-30.md`): `src/App.backup.tsx`, `src/App.css`
(portada vieja), assets de plantilla (`src/assets/`), shims sin
consumidores (`src/presentation/Marketplace.tsx` e `icons.tsx`),
`src/modules/proveedores/services.ts`, copias viejas de publicación
(`publish-index.html`, `publish-404.html` y el build histórico dentro de
`docs/`; en `docs/` quedan `.md` y `menus/`), 21 exportaciones sin
ninguna referencia y 37 reglas CSS muertas de marketplace. Se
conservaron a propósito los `index.ts` de módulo (contrato público), la
demo `/demo`, `invitationEmailAdapter` (documentado pendiente) y las
clases CSS dinámicas `mesa-*`/`estado-*`. Verificación: 357/357 pruebas
antes y después (sin borrar pruebas), lint 0, build
`VITE_BASE_PATH=/APP-LOXICHA-MUSE/` verde, rutas y 19 módulos del
registro idénticos, primera pantalla 673,083 → 667,763 B. Sin push, sin
migraciones, sin tocar datos reales: el agente principal republica
desde `dist/` (no desde `docs/`). Pendiente de decisión: el texto
«Supabase no conectado» en Configuración → Integraciones contradice el
estado real; no se tocó por ser texto visible.

## Actualización 30-dic-2026 — Integraciones fuera de Configuración (local sin republicar)

Jordy aprobó corregir el texto «Supabase no conectado» y preguntó si
era necesario que fuera visible: no. La sección «Integraciones» se
quitó de Configuración del panel del negocio sin perder funciones
reales; los adaptadores internos quedan en
`src/integrations/adapters.ts` con estado honesto (Supabase conectado
solo con variables y datos reales; en demostración, no conectado;
WhatsApp/correo/pagos/CFDI/impresora siguen no conectados). Si una
integración futura necesita captura del dueño, volverá como sección
propia en lenguaje sencillo cuando la conexión sea real. Textos
técnicos parecidos en Configuración quedaron en lenguaje sencillo.
Verificación local: 365/365 pruebas (26 archivos, 8 nuevas), lint 0,
build `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` verde. Sin push, sin tocar
datos reales: el agente principal republica desde `dist/`.
