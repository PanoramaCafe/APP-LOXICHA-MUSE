



\# APP RESTAURANTE — ESTADO DE SEGURIDAD



\*\*Documento:\*\* SECURITY\_STATUS.md  

\*\*Versión:\*\* 1.0  

\*\*Fecha de referencia:\*\* 24 de diciembre de 2026  

\*\*Proyecto:\*\* APP RESTAURANTE  

\*\*Backend:\*\* Supabase  

\*\*Estado general:\*\* Seguridad parcialmente reforzada; auditoría pendiente.



\---



\## 1. OBJETIVO



Este documento registra el estado de seguridad de APP RESTAURANTE.



Su propósito es conservar evidencia sobre:



\- Autenticación.

\- Autorización.

\- Roles y permisos.

\- Políticas RLS.

\- Funciones de base de datos.

\- Protección de información.

\- Credenciales.

\- Riesgos pendientes.

\- Pruebas realizadas.



La seguridad debe proteger la información de cada establecimiento y evitar accesos no autorizados entre negocios.



\## 2. PRINCIPIOS DE SEGURIDAD



1\. Aplicar el principio de mínimo privilegio.

2\. Separar la administración general de la administración de negocios.

3\. Aislar los datos de cada establecimiento.

4\. Validar permisos en el backend.

5\. Mantener RLS habilitado en las tablas correspondientes.

6\. No exponer credenciales privadas.

7\. Proteger información de clientes.

8\. Registrar operaciones importantes.

9\. Evitar que una cuenta de un negocio acceda a información de otro.

10\. Documentar y probar cada cambio de seguridad.



\## 3. PROTECCIÓN DE CREDENCIALES



\### Estado conocido



Las variables de conexión de Supabase se encuentran en:



`.env.local`



El archivo está excluido mediante la regla `\*.local` del `.gitignore`.



También están excluidos:



\- `node\_modules/`

\- `dist/`



\### Reglas obligatorias



\- Nunca subir `.env.local`.

\- Nunca compartir claves privadas.

\- Nunca insertar claves `service\_role` en el frontend.

\- Nunca incluir tokens de integraciones en el código público.

\- No mostrar valores de credenciales en registros, capturas o documentos.

\- No copiar credenciales en archivos Markdown.

\- Utilizar mecanismos seguros de almacenamiento para secretos del backend.



La clave pública de Supabase tampoco debe confundirse con una autorización de acceso: las políticas RLS siguen siendo obligatorias.



\## 4. IDENTIDAD Y ROLES



Se incorporó una estructura de identidad diferenciada.



\### Administración general



Tabla:



`platform\_members`



Rol identificado:



`super\_admin`



El administrador general tiene permisos de plataforma independientes de su pertenencia a un establecimiento.



\### Administración del negocio



Tabla:



`store\_members`



Roles existentes:



\- owner

\- admin

\- staff



El propietario tiene acceso completo al negocio.



El administrador y el personal reciben permisos según las asignaciones configuradas.



\## 5. SISTEMA DE PERMISOS



Tablas:



\- `permissions`

\- `role\_permissions`

\- `store\_member\_permissions`



Estado conocido:



\- 18 permisos registrados.

\- 17 permisos predeterminados para admin.

\- 10 permisos predeterminados para staff.

\- Excepciones individuales de autorización y denegación.



La evaluación de permisos considera:



1\. Administración general.

2\. Propiedad del establecimiento.

3\. Permisos predeterminados por rol.

4\. Excepciones individuales.



Las excepciones deben respetar el ámbito del establecimiento correspondiente.



\## 6. ROW LEVEL SECURITY (RLS)



Las 20 tablas identificadas tenían RLS habilitado en la última verificación.



Tablas:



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



\### Observaciones



La activación de RLS no demuestra por sí sola que todas las políticas sean correctas.



Se requiere comprobar:



\- SELECT.

\- INSERT.

\- UPDATE.

\- DELETE.

\- Acceso entre establecimientos.

\- Acceso de clientes a sus propios registros.

\- Acceso de personal según permisos.

\- Comportamiento de excepciones individuales.

\- Acceso de administración general.



\## 7. FUNCIONES Y RPC



Se aplicó la migración 006 para reforzar funciones y restringir ejecución pública de operaciones sensibles.



La migración 009 incorporó verificaciones de permisos en:



\- `cancel\_order\_with\_side\_effects`

\- `complete\_order\_and\_stamp`

\- `confirm\_order\_and\_queue\_pos`

\- `grant\_pos\_stamp\_and\_rollover`

\- `issue\_reward\_and\_rollover\_card`



Las funciones públicas necesarias para operaciones de clientes y seguimiento de pedidos deben conservarse únicamente con las validaciones y limitaciones correspondientes.



\### Funciones pendientes de auditoría específica



\- `create\_order\_from\_cart`

\- `get\_order\_by\_tracking\_token`

\- `is\_platform\_admin`

\- `is\_store\_member`

\- `is\_store\_owner\_or\_admin`

\- `resolve\_store\_actor\_role`



Se debe revisar su definición, exposición, permisos de ejecución y datos que pueden devolver.



No revocar indiscriminadamente funciones auxiliares que puedan ser necesarias para las políticas RLS.



\## 8. INFORMACIÓN SENSIBLE



\### Clientes



La tabla `customers` contiene información de clientes y debe limitar el acceso a los datos según identidad, relación con el establecimiento y permisos.



\### Pedidos



Las tablas `orders` y `order\_items` deben mantener aislamiento entre negocios y proteger los datos de los compradores.



\### Secretos de establecimientos



La tabla `store\_secrets` contiene información sensible de integraciones.



En verificaciones anteriores:



\- anon no tenía acceso.

\- authenticated no tenía acceso directo.



Su acceso debe permanecer limitado a los mecanismos seguros del backend.



\### Registros de auditoría



La tabla `audit\_logs` debe proteger la integridad y confidencialidad de los registros.



\## 9. MIGRACIONES DE SEGURIDAD APLICADAS



| Migración | Alcance |

|---|---|

| 005 | Identidad de plataforma y permisos |

| 006 | Refuerzo de funciones |

| 007 | Catálogo de permisos y privilegios |

| 008 | Políticas RLS por permisos |

| 009 | Permisos en funciones operativas |

| 010 | Clientes, equipo y canje de recompensas |



Todas fueron aplicadas remotamente.



Los archivos SQL locales correspondientes todavía deben recuperarse y organizarse.



No volver a aplicar migraciones existentes sin comprobar el historial remoto.



\## 10. PRUEBAS REALIZADAS



Se documentaron las siguientes verificaciones:



\- Existencia de 18 permisos.

\- Asignaciones predeterminadas para admin y staff.

\- Existencia de un superadministrador.

\- RLS habilitado en 20 tablas.

\- Funciones operativas protegidas.

\- Restricción de acceso directo a `store\_secrets`.

\- Restricciones de privilegios para `anon`.

\- Prueba de permisos del superadministrador.



Estas verificaciones son parciales y no sustituyen una auditoría integral.



\## 11. PRUEBAS PENDIENTES



\### 11.1 Pruebas por rol



\- \[ ] Propietario.

\- \[ ] Administrador.

\- \[ ] Staff.

\- \[ ] Superadministrador.

\- \[ ] Cliente autenticado.

\- \[ ] Usuario anónimo.



\### 11.2 Pruebas de aislamiento



\- \[ ] Un negocio no puede consultar pedidos de otro.

\- \[ ] Un negocio no puede consultar clientes de otro sin autorización.

\- \[ ] Un miembro no puede modificar permisos de otro establecimiento.

\- \[ ] Un usuario no puede modificar su propio rol para elevar privilegios.

\- \[ ] Un cliente no puede consultar pedidos ajenos.

\- \[ ] Los tokens de seguimiento no permiten obtener información excesiva.



\### 11.3 Pruebas de permisos



\- \[ ] Permiso concedido individualmente.

\- \[ ] Permiso denegado individualmente.

\- \[ ] Precedencia de excepciones.

\- \[ ] Permisos de equipo.

\- \[ ] Permisos de promociones.

\- \[ ] Permisos de pedidos.

\- \[ ] Permisos de clientes.

\- \[ ] Permisos de fidelización.

\- \[ ] Permisos de reportes.



\### 11.4 Pruebas técnicas



\- \[ ] Auditoría de funciones SECURITY DEFINER.

\- \[ ] Revisión de search\_path.

\- \[ ] Revisión de privilegios EXECUTE.

\- \[ ] Revisión de políticas permisivas duplicadas.

\- \[ ] Revisión de índices y claves foráneas.

\- \[ ] Pruebas de operaciones concurrentes.

\- \[ ] Pruebas de errores y estados inválidos.



\## 12. REGLAS PARA CODEX Y DESARROLLADORES



Antes de modificar seguridad:



1\. Inspeccionar la definición actual.

2\. Identificar dependencias.

3\. Revisar las políticas existentes.

4\. Determinar el impacto sobre todos los roles.

5\. Preparar una migración reversible cuando sea viable.

6\. No aplicar cambios remotos sin autorización.

7\. Probar casos permitidos y denegados.

8\. Documentar resultados.

9\. Actualizar este documento.

10\. Actualizar CHANGELOG.md.



No utilizar políticas generales de acceso para resolver errores de autorización.



No desactivar RLS para facilitar el desarrollo.



No introducir credenciales privilegiadas en el frontend.



\## 13. ESTADO GENERAL Y CRITERIOS DE CIERRE



<badge color="warning">Auditoría pendiente</badge>



La seguridad de APP RESTAURANTE ha recibido mejoras importantes, pero no debe considerarse completamente auditada.



La auditoría podrá considerarse cerrada cuando:



\- Las pruebas por rol sean satisfactorias.

\- El aislamiento entre negocios esté comprobado.

\- Las funciones públicas estén auditadas.

\- Las excepciones de permisos estén verificadas.

\- No existan accesos no autorizados conocidos.

\- Las credenciales estén protegidas.

\- Los resultados estén documentados.



\---



\*\*FIN DE SECURITY\_STATUS.md\*\*


---

## Actualización 28 de diciembre de 2026

- Se agregó la capa de seguridad de dominio `src/security/permissions.ts`
  (RBAC+ABAC) con la misma semántica documentada: denegación por defecto,
  excepciones individuales con denegaciones que prevalecen, nadie eleva sus
  propios privilegios, admin no nombra admins ni modifica owners. Cubierta por
  pruebas unitarias junto con el aislamiento multi-tenant del adaptador local.
- **Esto no sustituye** Supabase Auth + RLS + RPC protegidas, que siguen siendo
  la autoridad final. El adaptador local (localStorage) es solo de
  desarrollo/demo: no es una frontera de seguridad y sus datos demo no son
  reales.
- `src/lib/supabase.ts` ya no truena sin variables: entra en modo demo
  explícito y no simula conexión. Sin variables no hay sesión ni acceso a
  datos reales.
- No se modificó esquema, RLS, funciones ni políticas. No se creó SQL nuevo:
  el esquema 001–010 sigue pendiente de reconciliar (ver
  `supabase/migrations/README.md`).
- Pendiente: mapear permisos locales a los 18 permisos reales de
  `permissions`/`role_permissions`/`store_member_permissions` (nombres no
  documentados) y las pruebas por rol con cuentas reales ya listadas arriba.
  La seguridad sigue **sin certificar**.

---

## Actualización 28 de diciembre de 2026 — seguridad del esquema desde cero

- RLS habilitado en **todas** las tablas del esquema nuevo; ninguna política
  para `anon` (sin lectura pública por ahora). Denegación por defecto.
- `has_store_permission` resuelve RBAC + perfiles combinables + excepciones
  individuales, con la denegación explícita prevaleciendo sobre todo.
- Guardas en base de datos: nadie eleva sus privilegios, admin no nombra
  admins ni modifica owners/admins, nadie se autoasigna permisos, un admin
  solo concede permisos que él tiene, siempre queda al menos un owner activo,
  contratar módulos es acción comercial de plataforma.
- Inventario, movimientos, historial, pagos y auditoría son append-only para
  el cliente: se escriben por RPC/triggers, no por UPDATE/DELETE directo.
- `store_integrations.config` rechaza claves secretas; `service_role` nunca
  va en el frontend. Las credenciales de integraciones irán en vault/servidor.
- Probado en PostgreSQL embebido local (aislamiento, deny, anti-escalada,
  venta/idempotencia/cancelación, anon sin acceso). Sigue **sin certificar**
  hasta probarse en el proyecto Supabase real con cuentas por rol.

## 28-dic-2026 — Capa pública del marketplace
- La visibilidad pública es opt-in por negocio (`stores.is_public`, por defecto `false`); solo quien tiene `settings.write` puede activarla (política `stores_update` existente).
- El rol `anon` sigue sin acceso a ninguna tabla base. Solo puede leer las vistas `marketplace_stores`, `marketplace_branches`, `marketplace_categories`, `marketplace_products` y `marketplace_promotions`, que exponen únicamente columnas públicas de tiendas visibles y activas: nombre, giro, municipio/localidad, descripción, horario, abierto/cerrado, sucursal (nombre/dirección), categorías, productos disponibles con precio (sin costo, SKU ni stock) y promociones vigentes.
- Nunca se exponen clientes, ventas, pagos, inventario exacto, costos, personal, suscripciones, configuración ni auditoría. La geografía solo sirve para descubrir negocios.
- Verificado en Postgres embebido con las 7 migraciones: anon lee solo la tienda pública, el producto disponible y la promoción vigente; el acceso a `stores`, `products`, `customers`, `operations`, `store_members` e `inventory_stock` queda bloqueado. La migración es idempotente al reaplicarse.
- Pendiente: aplicar la migración al proyecto real MUSE APP y verificar anon contra PostgREST.

## 28-dic-2026 — Solicitudes públicas (Bloque A, migración 008 sin aplicar aún)
- La única vía pública de escritura es la RPC `create_public_request`
  (security definer, search_path fijo, solo anon/authenticated): valida tienda
  visible/abierta/acepta solicitudes, productos de esa tienda, precios desde BD,
  cantidades y total con límites, teléfono normalizado, método aceptado e
  idempotencia por clave+tienda. Antiabuso: 3 solicitudes/tienda+teléfono y
  60/tienda en 15 minutos; no sustituye rate limiting de borde/CAPTCHA.
- La solicitud entra como pedido solicitado con pago pendiente: sin fila de
  pago completado, sin datos de tarjeta y sin descuento de inventario. El
  seguimiento público por código uuid solo devuelve folio, estados, total,
  tienda, método y fecha, sin datos de contacto.
- `anon` sigue sin acceso a tablas base; solo vistas `marketplace_*` y las dos
  RPC públicas. Probado en Postgres embebido; pendiente verificar en el
  proyecto real tras aplicar la migración. Seguridad sigue sin certificar.

## 29-dic-2026 — Personas: invitaciones y cuentas de cliente (migración 009, sin aplicar aún)

- Invitaciones: el token en claro nunca se guarda (solo SHA-256 nativo,
  sin depender de pgcrypto); se devuelve una sola vez a quien invita.
  Aceptar exige sesión y correo exacto invitado, un solo uso, expiración
  y revocación en servidor; jerarquía en RPC (admin solo invita staff,
  staff no invita, nadie se invita a sí mismo ni eleva su rol: el guard de
  membresías verifica que la membresía creada sea exactamente la invitada).
  Lectura de invitaciones solo con `staff.write` de esa tienda; escritura
  solo por RPC. Sin envío de correo: no hay proveedor conectado y la UI lo
  dice; el enlace se comparte manualmente (quien tenga el enlace y el
  correo invitado puede aceptar: tratarlo como credencial temporal).
- Sucursal asignada con FK compuesta `(branch_id, store_id)`: imposible
  asignar una sucursal de otra tienda, también por UPDATE directo.
- Nombre visible del personal para compañeros de tienda; correo solo para
  `staff.write`/propia persona vía RPC acotada. `auth.users` no se expone.
- Cuenta de cliente separada de membresías y de `customers` privados:
  `customer_profiles`/`customer_favorites` con RLS estricto por
  `auth.uid()`; favoritos solo de tiendas públicas (validados contra la
  vista pública, sin sondear tiendas ocultas); historial solo de
  solicitudes enviadas con sesión (`customer_user_id = auth.uid()` en la
  RPC). No se vinculan solicitudes sin cuenta por correo/teléfono (sin
  verificación expondría datos ajenos) ni la lealtad de cada negocio hasta
  aprobar una vinculación verificada. Un cliente no accede a datos
  internos; un invitado no accede a otra tienda.
- `anon` sin acceso a tablas ni RPC nuevas (todo exige sesión); el
  marketplace sigue usable sin cuenta. Probado en Postgres embebido
  (`supabase/tests/personas_tests.sql`); pendiente verificar en el
  proyecto real tras aplicar la migración. Seguridad sigue sin certificar.

## 29-dic-2026 — Menú/Catálogo y variantes (migración 010, sin aplicar aún)

- `anon` sigue sin acceso a tablas base (incluida `product_variants`,
  probado en SQL embebido). Nueva vista curada
  `marketplace_product_variants`: solo id, producto, tienda, nombre,
  precio final, disponibilidad y orden; sin SKU/costo/stock.
  `marketplace_products` expone además `is_available` e incluye productos
  activos no disponibles para mostrarlos atenuados; pedirlos lo rechaza
  la RPC. Sigue sin exponerse costo, stock, SKU ni datos internos.
- Precios siempre desde la base: solicitud pública y POS aceptan
  `variant_id` opcional, validan que la variante pertenezca al producto y
  a la tienda y que producto y variante estén disponibles, y cobran
  base+delta de BD (precios enviados por el cliente se ignoran, probado).
  Producto con variantes sin variante elegida se rechaza en ambos flujos.
- Guardar/importar catálogo exige `products.write` en servidor (RPC
  `save_catalog_product`/`import_catalog`, security definer con
  search_path fijo, validación de pertenencia a la tienda y precios);
  staff sin ese permiso es rechazado (probado). Importar nunca borra.
  Auditoría: triggers nuevos en categorías/variantes + registro de
  importación; productos ya auditaban.
- FK compuesta `(variant_id, store_id)` en `operation_items` impide
  líneas con variante de otra tienda; snapshot de nombre para historial.
- Pendiente: aplicar 010 al proyecto real y verificar con cuentas
  owner/staff/cliente/anon contra PostgREST. Seguridad sigue sin certificar.

## Actualización 2026-12-29 — Seguridad del flujo del pedido (migración 011, sin aplicar)

- Precios, variantes, disponibilidad, forma de entrega, método de pago,
  mínimo y costo de envío se validan/calculan en servidor desde BD; el
  cliente nunca manda precios ni envío. Teléfono MX normalizado a 10
  dígitos; dirección obligatoria solo a domicilio y no se guarda en otras
  entregas; notas/referencias/mesa acotadas.
- Vista pública solo suma datos que el cliente necesita (entregas, envío,
  mínimo, zonas, tiempo, contacto público que el dueño configura con
  aviso). Seguimiento por código no devuelve nombre ni teléfono del
  cliente; código incorrecto devuelve nulo. Auditoría sin teléfono ni
  dirección.
- RPC del negocio solo para `authenticated` con permiso: atender alarma
  (registro anti-falsificación: una vez, por `auth.uid()`, hora actual),
  transiciones con motivo obligatorio al rechazar/cancelar pedidos de
  clientes, cobro con `operations.write` + `sales.write` (efectivo exige
  caja abierta; movimiento de caja consistente con POS) y reversión al
  cancelar pagado. Anon sigue sin tablas base.
- Pendiente: aplicar 011 al proyecto real y verificar con cuentas
  owner/admin/staff/cliente/anon contra PostgREST. Sin pasarela y sin push
  con panel cerrado, sin fingirlos.

## Actualización 2026-12-29 — Registro de negocios y superadministrador (migración 016, sin aplicar)

- Solicitudes de registro privadas: RLS deny-by-default, anon solo RPC de
  envío validada (teléfono MX, correo, giro de catálogo, una pendiente
  por correo/teléfono, límites 3/24 h y 60/h, trampa anti-robot,
  idempotencia) y de estado con folio+correo exactos y respuesta mínima.
  Enviar no crea cuenta ni tienda; nadie ve solicitudes ajenas.
- Panel global solo `platform_admins`, verificado en cada RPC: aceptar
  atómico (tienda privada + plan/módulos por giro + propietario por
  membresía o invitación hasheada de un solo uso, 14 días), rechazar con
  motivo, alta manual idempotente, activar/suspender, cambiar plan y
  reemitir enlace, todo auditado. Sin correo fingido: enlace copiable y
  WhatsApp manual. La lista de establecimientos no expone ventas,
  clientes, caja ni configuración interna.
- Cierre de bypass: `is_platform_admin()` ya no concede permisos dentro
  de tiendas ajenas (`has_store_permission`/`is_store_member`/
  `store_module_activated` sin herencia; guardas solo con marca
  transaccional de las RPC de alta). Retiradas políticas de borrado de
  tiendas, escritura directa de suscripciones, nombramiento de
  superadministradores desde la app, auditoría e integraciones ajenas.
  `create_store_with_owner` solo superadministrador. Aislamiento entre
  establecimientos probado en SQL embebido junto a todo lo anterior.
- Pendiente: aplicar 016 al proyecto real, dejar a Jordy en
  `platform_admins` por SQL Editor (procedimiento en
  `docs/REGISTRO_NEGOCIOS_SUPERADMIN.md`) y verificar con cuentas reales
  (superadmin/dueño/admin/staff/solicitante/anon) contra PostgREST.
  Seguridad sigue sin certificar.

## Actualización 2026-12-29 — Seguridad de compras/gastos (migración 017, sin aplicar)

- Permisos propios `purchases.read/write/cancel` y
  `expenses.read/write/cancel`: owner/admin todos; staff ninguno por
  defecto; perfil inventario registra compras (sin cancelar ni gastos),
  perfil reportes solo lee; concesión/denegación individual como el
  resto y la denegación prevalece. El superadministrador no hereda
  acceso a finanzas de tiendas ajenas (probado en SQL embebido).
- Compras, renglones, abonos y gastos: RLS deny-by-default con solo
  lectura por permiso; toda escritura por RPC `security definer` con
  `search_path` fijo, validación de pertenencia multi-tenant (FK
  compuestas), montos/fechas acotados, idempotencia y auditoría.
  Categorías/plantillas por tabla con permiso y sin DELETE.
- Efectivo (compra, abono, gasto) exige caja abierta de la sucursal y
  genera movimiento ligado; cancelaciones revierten en la caja abierta
  actual sin tocar cortes cerrados y conservan historial (abonos
  revertidos, no borrados).
- Insumos no vendibles fuera de la vista pública
  (`marketplace_products` los excluye); comprobantes de gasto en el
  bucket privado bajo `<tienda>/comprobantes/`, legibles solo con
  `expenses.read` de esa tienda, nunca públicos y sin poder
  referenciarse desde fotos públicas (guarda en la 017, probado con
  owner/staff/otro negocio/anon en Postgres embebido).
- Sin la migración aplicada, la app avisa en español y no sustituye
  datos reales por demo. Pendiente: aplicar 017 al proyecto real y
  verificar RLS/RPC/storage con cuentas reales (owner/admin/staff/
  inventario/cliente/anon) contra PostgREST. Seguridad sigue sin
  certificar.

## Actualización 29-dic-2026 (Bloque D, migración 018 sin aplicar)

- Recetas/consumos: RLS deny-by-default con solo lectura por permiso
  reutilizado (`products.read`/`inventory.read`/`operations.read`);
  escritura solo por RPC `save_recipe` (`products.write`, atómica,
  pertenencia multiempresa, unidad convertible, sin ciclos) y por
  triggers `security definer` de consumo/reversa con `search_path`
  fijo. Mesas: lectura `operations.read`, edición `settings.write`
  (políticas existentes desde la 002). Política de faltante:
  `settings.write`. Superadministrador y anon sin acceso a recetas,
  consumos ni factores (probado en Postgres embebido junto con
  aislamiento entre tiendas y staff sin permiso).
- Sin la migración aplicada, la app avisa en español y no sustituye
  datos reales por demo. Pendiente: aplicar 018 al proyecto real y
  verificar RLS/RPC/triggers con cuentas reales. Seguridad sigue sin
  certificar.

## Actualización 29-dic-2026 (Bloque E agenda y citas, local)

- Agenda: RLS deny-by-default, lectura interna solo `agenda.read`,
  escritura solo por RPC atómicas (`agenda.config` configurar,
  `agenda.write` operar/cobrar), FK compuestas anti-referencia
  cruzada, auditoría y aislamiento multiempresa. Perfil `recepcion`
  opera agenda/clientes sin configurar.
- Anon solo vistas curadas de servicios/profesionales publicados y
  RPC de disponibilidad/crear/consultar/cancelar su cita por código;
  sin nombres/teléfonos ajenos ni nota privada. Anti-doble-reserva
  con lock por profesional y revalidación transaccional; antiabuso
  por teléfono/tienda e idempotencia. Superadmin sin acceso a citas
  ajenas (probado en Postgres embebido con aislamiento y sin
  permiso). Foto de servicio pública solo referenciada por servicio
  publicado; comprobantes siguen privados.
- Sin datos clínicos por diseño. Migración 019 sin aplicar: pendiente
  aplicar al proyecto real y verificar RLS/RPC con cuentas reales.
  Seguridad sigue sin certificar.

## Bloque F — Alojamiento y eventos (29-dic-2026, sin aplicar)

- Tablas nuevas con FK compuestas multiempresa, checks, índices,
  auditoría y RLS deny-by-default; escrituras solo por RPC
  `security definer` con `search_path = ''` y errores en español.
- Anti-sobreventa transaccional con lock de unidad/sesión y
  revalidación de ocupación/cupo; idempotencia y antiabuso como en
  citas. Pago parcial idempotente; reversa de caja solo por lo
  cobrado en efectivo.
- Anon solo vistas públicas curadas (disponibilidad/cupo mínimos) y
  crear/consultar/cancelar lo suyo por código; sin lectura de tablas
  base ni datos ajenos. Superadministrador sin acceso a
  reservaciones, boletos ni datos privados ajenos (probado en
  Postgres embebido con aislamiento y sin permiso).
- Permisos `lodging.read/write/config` y `events.read/write/config`;
  recepción opera sin configurar; denegación explícita prevalece.
  Foto de unidad/evento pública solo referenciada por algo
  publicado; comprobantes siguen privados. Sin pasarela ni datos de
  tarjeta.
- Migración 020 sin aplicar: pendiente aplicar al proyecto real y
  verificar RLS/RPC con cuentas reales. Seguridad sigue sin
  certificar.

## Bloque G — Planes, límites y cobros de suscripción (29-dic-2026, local)

- Migración 021 (sin aplicar): snapshot de contratación en
  `store_subscriptions`, precios de adicionales en `modules` con
  snapshot al contratar, tablas `subscription_payments` y
  `subscription_requests` con RLS deny-by-default (lectura: negocio lo
  suyo o plataforma; escritura solo por RPC auditadas).
- Precios/planes/adicionales ya no se escriben por tabla (políticas y
  privilegios retirados); solo RPC `platform_*` con
  `require_platform_admin`. Negocio: `get_my_subscription` exige
  `plans.read` de su tienda; solicitudes con tope de pendientes.
- Límites y suspensión impuestos en servidor por triggers (sucursales,
  usuarios/invitaciones, productos/servicios, operaciones del mes,
  módulo no contratado, solo lectura y tienda pública oculta tras la
  gracia). Al cliente público se le responde neutro sin exponer la
  suscripción. Cobertura exacta y hueco honesto (tablas internas sin
  guarda por módulo) en `docs/PLANES_LIMITES_COBROS.md`.
- Superadministrador sin acceso nuevo a datos privados: ve facturación
  de plataforma y uso agregado, no ventas/clientes/caja. Aislamiento de
  pagos/solicitudes, no-superadministrador rechazado, grandfathering y
  reactivación probados en Postgres embebido
  (`planes_limites_cobros_tests.sql`). Sin pasarela ni datos de tarjeta.
- Pendiente: aplicar 021 al proyecto real y verificar RLS/RPC con
  cuentas reales. Seguridad sigue sin certificar.

## Bloque H — endurecimiento (29-dic-2026, local sin aplicar)

- Guardas por módulo tabla por tabla (migración 022): las escrituras
  internas verifican derecho al módulo además del permiso (RLS) y de la
  suspensión en solo lectura. Catálogo/configuración: crear y
  actualizar; transaccionales: al crear (atender/cancelar/cobrar lo ya
  creado no queda atrapado); borrar no exige módulo. Tablas compartidas
  aceptan cualquiera de sus módulos. Personal básico y configuración
  son núcleo (límite + permiso + suspensión); permisos individuales
  exigen módulo Personal. Cierra el hueco documentado del Bloque G.
- `push_subscriptions` con RLS deny-by-default (cada quien solo la
  suya; escritura solo por RPC que exige membresía del establecimiento).
  El endpoint/claves nunca se exponen a otros usuarios; el envío futuro
  leerá con service_role desde el servidor VAPID, no desde el cliente.
- Respaldo de establecimiento solo para su equipo con
  `settings.write` y membresía real: el superadministrador no exporta
  ni restaura negocios ajenos. Respaldo de plataforma solo
  `platform_admins` y sin datos de negocios. Ambos auditados; restaurar
  no reactiva visibilidad/apertura ni toca suscripciones/cobros.
- Horario/emergencia: el abierto efectivo lo calcula el servidor
  (`store_effectively_open`) en vista pública y RPC de pedidos; el
  cliente solo lo muestra. Horario y zona horaria inválidos se
  rechazan al guardar.
- Probado en Postgres embebido
  (`pwa_horarios_endurecimiento_tests.sql`): guardas con/sin derecho,
  módulo compartido, suspensión, push aislado, respaldo sin clientes ni
  duplicados y aislamiento entre dueñas/superadmin. **Sin aplicar** al
  proyecto real; seguridad sigue sin certificar y falta verificar con
  cuentas reales tras aplicar 021+022.

## Auditoría integral de puesta en producción (29-dic-2026, local)

Verificado en Postgres embebido con migraciones 001–022 aplicadas
desde cero (consulta de ACL reales, no solo lectura de SQL):

- **Superficie anon exacta**: 25 funciones ejecutables (RPC públicas de
  pedido/cita/reservación/boletos/registro con anti-abuso por
  teléfono/tienda, estados por código de seguimiento UUID, helpers de
  visibilidad/horario/módulo y de media pública) + SELECT solo en
  vistas `marketplace_*` y `business_sectors`. **anon no escribe
  ninguna tabla.** La única columna sensible en vistas públicas es
  `contact_phone`, pública por diseño.
- **71/71 tablas con RLS**; políticas `using(true)` solo en catálogos
  (permisos/módulos/planes) para authenticated; ninguna función
  `security definer` sin `search_path` fijo; aislamiento entre
  establecimientos y superadministrador sin ventas/clientes/caja
  ajenos cubiertos por las pruebas SQL existentes (bloques A–H).
- Hallazgos cerrados con la migración **023 sin aplicar**
  (`20261229002300_puesta_en_produccion.sql`): EXECUTE heredado de
  PUBLIC en 8 funciones de trigger (no explotable como RPC, mínimo
  privilegio) e índices en 21 llaves foráneas operativas sin índice.
  Regresión permanente: `supabase/tests/puesta_en_produccion_tests.sql`
  congela la superficie anon (una RPC nueva expuesta rompe la prueba a
  propósito), RLS total, definer con search_path e índices.
- Riesgos honestos que quedan: el código de seguimiento es una
  capacidad UUID (quien tenga el enlace ve estado y dirección de
  entrega de ese pedido); anti-abuso es por teléfono/tienda en BD, sin
  rate limiting de borde ni captcha; push con app cerrada sigue sin
  servidor VAPID; seguridad **sin certificar** hasta verificar con
  cuentas reales tras aplicar 021+022+023.

## Auditoría integral de seguridad por módulos (30-dic-2026, local)

Informe completo: `docs/AUDITORIA_SEGURIDAD_2026-12-30.md`. Revisión de
todos los módulos (BD/RLS, RPC públicas, frontend, auth/sesiones, datos
sensibles, dependencias/build) con consultas de privilegios reales en
Postgres embebido. Sin tocar el proyecto real, sin push.

- **Alta cerrada en migración 026 sin aplicar**
  (`20261230002600_auditoria_seguridad.sql`, idempotente, no destructiva,
  RLS intacto; `install.sql` regenerado 001–026): la escritura directa
  por API de personal con permiso podía falsificar totales/folio/código
  de seguimiento, marcar operaciones pagadas sin pago, insertar pagos
  sueltos, cerrar/borrar caja, falsificar `created_by` y cambiar slug o
  desactivar la tienda. Guardas de escritura directa (las RPC
  `security definer` no cambian); pagos solo por RPC.
- **Media cerrada:** folio de registro de 12 hex (antes 8) + límite de
  10 consultas/hora por correo/folio con hash sin PII (la RPC devuelve
  `found=false`; aplicar migración y republicar en la misma sesión);
  recuperación de contraseña nueva en `/recuperar` (falta permitir la
  redirección en Supabase Auth); CSP + `no-referrer` en `index.html`;
  lista blanca de esquemas en fotos (base + frontend).
- **Baja cerrada:** anti-abuso público global por teléfono (9/15 min
  entre canales/tiendas), guarda de suspensión en 7 tablas que faltaban,
  estado de suscripción no consultable por anon ni por ajenos con
  sesión, llaves de idempotencia públicas mínimas de 16, registro sin
  enumeración de correos y contraseña mínima de 8 en registros nuevos,
  auditoría en pagos/caja/membresías/permisos, pago de suscripción sin
  cruce, push solo https, `.env*` fuera de Git, notificaciones solo a
  rutas internas.
- **Verificado bien:** RLS 72/72 tablas, superficie anon exacta y
  congelada por prueba, vistas públicas sin costo/SKU/stock/clientes,
  `security definer` con `search_path` fijo, FK compuestas anti-cruce,
  superadmin sin datos internos ajenos, anti-escalación de membresías y
  permisos, precios en servidor, invitaciones con token hasheado y
  expiración, Storage privado con URLs firmadas, sin sinks XSS en
  frontend, sin `service_role`/`sb_secret` en repo ni `dist/`, sin datos
  de tarjeta.
- **Verificación:** `npm test` 357/357 (9 nuevas de seguridad), lint 0,
  build con `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` verde, SQL embebido
  001–026 + 20 archivos de pruebas verdes (nuevo
  `auditoria_seguridad_tests.sql` con ataques negativos),
  `install.sql` desde cero verde y 026 reaplicada sin error.
- **Riesgo que queda (credenciales/servidor, no código):** ajustes de
  Supabase Auth (redirección de recuperación, contraseña mínima en
  servidor, límites, captcha), rate limiting de borde por IP, servidor
  push VAPID, cabeceras que GitHub Pages no da (`frame-ancestors`),
  `npm audit` no corrido en este entorno (registro bloqueado),
  retención de auditoría/historial y verificación con cuentas reales
  tras aplicar la 026. Seguridad probada con pruebas negativas, **no
  certificada**.
