



\# APP RESTAURANTE — INSTRUCCIONES DE CONTINUIDAD



\*\*Documento:\*\* NEXT\_TASK.md  

\*\*Versión:\*\* 1.0  

\*\*Fecha:\*\* 24 de diciembre de 2026  

\*\*Proyecto:\*\* APP RESTAURANTE  

\*\*Responsable del proyecto:\*\* PanoramaCafe



\---



\## 1. OBJETIVO



Este documento establece el punto de partida obligatorio para cualquier nueva sesión de desarrollo con Codex o ChatGPT.



Su finalidad es evitar la pérdida de contexto, decisiones, avances y tareas pendientes cuando:



\- Se agoten los límites de uso.

\- Se cierre una sesión.

\- Se cambie de conversación.

\- Se incorpore otro desarrollador.

\- Se interrumpa temporalmente el trabajo.



La continuidad debe depender de la documentación y del estado real del repositorio, no exclusivamente del historial de conversaciones.



\## 2. LECTURA OBLIGATORIA ANTES DE TRABAJAR



Al iniciar una nueva sesión, leer en este orden:



1\. `PROJECT\_CONTEXT.md`

2\. `CURRENT\_STATUS.md`

3\. `NEXT\_TASK.md`

4\. `CHANGELOG.md`

5\. `SECURITY\_STATUS.md`



Después:



\- Inspeccionar el repositorio.

\- Verificar la rama actual.

\- Verificar los cambios pendientes.

\- Revisar los últimos commits.

\- Comprobar que la documentación coincide con el código.



No asumir que los documentos están actualizados sin comprobarlos.



\## 3. ESTADO DE PARTIDA CONOCIDO



El proyecto cuenta con:



\- React.

\- Vite.

\- TypeScript.

\- React Router.

\- Supabase.

\- Autenticación inicial.

\- Panel inicial de negocio.

\- Sistema de permisos en Supabase.

\- Repositorio Git local.

\- Repositorio privado en GitHub.

\- Primer commit registrado y publicado.



Las migraciones remotas 005 a 010 ya fueron aplicadas.



La aplicación se encuentra en desarrollo y no debe interpretarse como una plataforma multisectorial terminada.



\## 4. PRIMERA TAREA: AUDITORÍA DEL REPOSITORIO



Antes de programar nuevas funcionalidades, realizar una inspección técnica del estado real.



\### Objetivos



1\. Identificar la estructura completa del proyecto.

2\. Revisar `package.json`.

3\. Revisar las rutas actuales.

4\. Revisar autenticación.

5\. Revisar protección de rutas.

6\. Revisar el panel de negocio.

7\. Revisar la integración con Supabase.

8\. Identificar componentes reutilizables.

9\. Identificar duplicaciones.

10\. Detectar deuda técnica.

11\. Verificar la compilación.

12\. Identificar funcionalidades existentes que deben conservarse.



\### Archivos de interés inicial



\- `src/App.tsx`

\- `src/App.css`

\- `src/index.css`

\- `src/main.tsx`

\- `src/lib/supabase.ts`

\- `src/features/auth/`

\- `src/features/store-tablet/`

\- `package.json`

\- `vite.config.ts`



La inspección debe ampliarse a cualquier otro archivo que resulte relevante.



\### Restricciones



No modificar archivos durante la primera fase de auditoría.



No eliminar componentes.



No instalar dependencias.



No modificar el esquema de Supabase.



No cambiar rutas ni comportamiento de autenticación.



El primer resultado debe ser un diagnóstico técnico documentado.



\## 5. SEGUNDA TAREA: RECONCILIACIÓN DE MIGRACIONES SUPABASE



Después de la auditoría inicial, revisar el historial de migraciones.



Las migraciones 005 a 010 fueron aplicadas remotamente, pero los archivos SQL locales no están organizados en el repositorio según el estado conocido.



Se debe:



1\. Inspeccionar el historial de migraciones remoto.

2\. Recuperar las definiciones SQL exactas.

3\. Identificar las migraciones 001 a 010.

4\. Comparar el historial local y remoto.

5\. Documentar diferencias.

6\. Organizar los archivos locales.

7\. Evitar aplicar migraciones repetidas.

8\. Verificar que el esquema documentado coincide con el real.



No inventar migraciones ni reconstruirlas únicamente a partir de descripciones.



No ejecutar cambios remotos durante esta etapa sin autorización.



\## 6. TERCERA TAREA: AUDITORÍA DE SEGURIDAD



Una vez reconciliado el esquema:



\- Probar propietario.

\- Probar administrador.

\- Probar staff.

\- Probar superadministrador.

\- Probar cliente.

\- Probar usuario anónimo.



Verificar:



\- RLS.

\- Permisos.

\- Excepciones individuales.

\- Aislamiento entre establecimientos.

\- Protección de clientes.

\- Protección de pedidos.

\- Funciones públicas.

\- Funciones SECURITY DEFINER.

\- Privilegios EXECUTE.



Actualizar `SECURITY\_STATUS.md` con resultados reales.



\## 7. CUARTA TAREA: PLAN DE ARQUITECTURA



Después de conocer el estado real, establecer un plan de evolución de la arquitectura.



Respetar la dirección aprobada:



\- Monolito modular.

\- Marketplace público.

\- Panel de negocio.

\- Administración general.

\- Núcleo compartido.

\- Módulos especializados.



No reorganizar toda la aplicación sin presentar primero un plan técnico y justificar sus beneficios.



\## 8. PROTOCOLO DE TRABAJO



Cada tarea debe seguir este proceso:



\### Fase 1 — Diagnóstico



\- Comprender el problema.

\- Revisar archivos afectados.

\- Identificar dependencias.

\- Determinar el impacto.



\### Fase 2 — Propuesta



\- Explicar qué se pretende modificar.

\- Identificar archivos afectados.

\- Justificar el cambio.

\- Identificar riesgos.

\- Definir cómo se validará.



\### Fase 3 — Implementación



\- Realizar cambios controlados.

\- Evitar modificaciones ajenas al objetivo.

\- Mantener compatibilidad.

\- Proteger credenciales.

\- Respetar las decisiones arquitectónicas.



\### Fase 4 — Validación



\- Ejecutar pruebas pertinentes.

\- Ejecutar compilación.

\- Revisar errores.

\- Verificar el funcionamiento afectado.



\### Fase 5 — Documentación



Actualizar:



\- `CURRENT\_STATUS.md`

\- `CHANGELOG.md`

\- `SECURITY\_STATUS.md`, cuando corresponda.

\- `NEXT\_TASK.md`



\### Fase 6 — Respaldo



\- Revisar `git status`.

\- Revisar diferencias.

\- Crear un commit descriptivo.

\- Subir a GitHub cuando corresponda.



\## 9. PROTOCOLO ANTE LÍMITES DE CODEX



Cuando la sesión se aproxime a su límite:



1\. Detener nuevas tareas no esenciales.

2\. Registrar el estado exacto del trabajo.

3\. Identificar los archivos modificados.

4\. Registrar los cambios terminados.

5\. Identificar los cambios incompletos.

6\. Registrar errores y pruebas.

7\. Actualizar `NEXT\_TASK.md`.

8\. Actualizar los demás documentos pertinentes.

9\. Crear un commit si el trabajo está en condiciones de guardarse.

10\. Indicar claramente cómo continuar.



No dejar modificaciones importantes sin documentar.



Si existen cambios incompletos, no presentarlos como terminados.



No descartar cambios sin autorización.



\## 10. FORMATO DE ENTREGA DE CADA SESIÓN



Toda sesión de desarrollo deberá finalizar con:



\*\*A. Resultado\*\*



Qué se hizo y qué se consiguió.



\*\*B. Archivos modificados\*\*



Lista de archivos afectados.



\*\*C. Validaciones\*\*



Pruebas realizadas y resultados.



\*\*D. Seguridad\*\*



Cambios de permisos, datos, autenticación o backend.



\*\*E. Estado de Git\*\*



Rama, commit y estado de sincronización.



\*\*F. Pendientes\*\*



Qué falta y por qué.



\*\*G. Continuación\*\*



Instrucciones concretas para la próxima sesión.



\## 11. REGLAS INNEGOCIABLES



\- No asumir que algo está implementado sin comprobarlo.

\- No modificar Supabase sin revisar el impacto.

\- No exponer credenciales.

\- No eliminar archivos sin autorización.

\- No instalar dependencias innecesarias.

\- No duplicar funcionalidades.

\- No debilitar la seguridad.

\- No reemplazar funcionalidades existentes sin evaluar su impacto.

\- No declarar pruebas exitosas si no se ejecutaron.

\- No alterar decisiones aprobadas sin documentar y justificar el cambio.



\## 12. INSTRUCCIÓN FINAL DE ARRANQUE



Al recibir este documento, no comenzar inmediatamente a programar.



Primero:



1\. Leer toda la documentación.

2\. Inspeccionar el repositorio.

3\. Verificar el estado actual.

4\. Comparar el estado real con la documentación.

5\. Entregar un diagnóstico.

6\. Identificar discrepancias.

7\. Proponer el siguiente trabajo.



La primera actividad será la auditoría técnica sin modificaciones del código.



\*\*El objetivo es continuar el proyecto con conocimiento verificable, trazabilidad y seguridad, no empezar de cero ni reconstruir decisiones ya tomadas.\*\*



\---



\*\*FIN DE NEXT\_TASK.md\*\*


---

## Actualización 28 de diciembre de 2026 — siguiente bloque recomendado

La auditoría inicial y el primer bloque funcional del panel ya se realizaron
(ver `CURRENT_STATUS.md`). El siguiente bloque, en orden:

1. **Reconciliar Supabase 001–010** con acceso autorizado al proyecto:
   exportar esquema e historial reales, guardar el SQL exacto en
   `supabase/migrations/`, comparar contra la documentación. Sin reaplicar
   nada y sin inventar definiciones.
2. **Mapear permisos**: nombres reales de los 18 permisos y equivalencia con
   `src/security/permissions.ts`; excepciones en `store_member_permissions`.
3. **Conectar módulos a tablas reales** empezando por productos/categorías
   (`categories`, `products`, `product_variants`) y pedidos (`orders`,
   `order_items`) reutilizando las RPC operativas existentes; el adaptador
   local queda solo como demo. Definir en migración propuesta (011, pendiente
   de revisión, RLS siempre) lo que no tenga tabla confirmada: inventario,
   caja, proveedores, planes/módulos, sucursales.
4. **Pruebas por rol con cuentas reales** (owner/admin/staff/super_admin,
   cliente, anónimo) y aislamiento entre establecimientos; actualizar
   `SECURITY_STATUS.md` con resultados.
5. **Incorporar documentos rectores** DA-001 V2, DA-002 V1.0, DA-003 V1.5,
   DA-004 V1.0 y DT-001 V0.6 al repositorio (no venían en el ZIP).
6. Después: marketplace público (`/comida`), panel de administración general
   (`/administracion`), PWA.

Reglas vigentes: no modificar esquema sin revisar impacto, no desactivar RLS,
no simular integraciones ni cobros, datos demo siempre etiquetados.

---

## Actualización 28 de diciembre de 2026 — tras el SQL desde cero

La reconciliación 001–010 quedó sustituida por la decisión del propietario:
esquema nuevo desde cero para un proyecto Supabase nuevo (ver
`supabase/README.md`). Siguiente bloque, en orden:

1. **El propietario crea el proyecto Supabase nuevo** y aplica las 5
   migraciones con los pasos de `supabase/README.md`; crea su usuario y, si
   aplica, su registro en `platform_admins`.
2. **Conectar el panel** a `supabaseRepository` (hoy el panel usa el adaptador
   local demo): sesión real → tiendas por membresía → datos por módulo,
   conservando el modo demo sin variables.
3. **Pruebas por rol con cuentas reales** (owner/admin/staff/platform admin,
   anónimo) sobre el proyecto nuevo y registro en `SECURITY_STATUS.md`.
4. **Incorporar documentos rectores** DA-001 V2, DA-002 V1.0, DA-003 V1.5,
   DA-004 V1.0 y DT-001 V0.6.
5. Después: menú/directorio público con lectura mínima para `anon`,
   panel de administración general, PWA e integraciones reales.

## Actualización 28 de diciembre de 2026 — tras cablear el panel

El panel ya lee/escribe en Supabase cuando hay configuración, sesión y
membresía (ver `CURRENT_STATUS.md`). Siguiente bloque, en orden:

1. **El propietario crea el proyecto Supabase nuevo**, aplica las 5
   migraciones (`supabase/README.md`), configura
   `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`, crea su usuario y su tienda
   (Panorama Café) y entra a `/panel/<slug>`.
2. **Pruebas por rol con cuentas reales** sobre el proyecto nuevo:
   owner/admin/staff/platform admin/anónimo, venta POS en efectivo con caja
   abierta, cancelación, deny explícito y aislamiento entre tiendas.
   Registrar resultados en `SECURITY_STATUS.md`.
3. **Invitación de miembros** con Supabase Auth (correo) y nombres reales de
   miembros (hoy se muestra el correo propio y un identificador corto para
   el resto, porque `auth.users` no es legible desde el cliente).
4. **Incorporar documentos rectores** DA-001 V2, DA-002 V1.0, DA-003 V1.5,
   DA-004 V1.0 y DT-001 V0.6.
5. Después: menú/directorio público, panel de administración general, PWA e
   integraciones reales.

---

## Roadmap secuencial — Documento Maestro (28-dic-2026)

Auditoría completa en `docs/MATRIZ_CUMPLIMIENTO.md` contra
`docs/DOCUMENTO_MAESTRO.md`. Orden por dependencia y valor para validar con
Panorama Café y negocios de San Agustín Loxicha. Cada bloque termina con
pruebas, documentación y publicación; no se salta al siguiente sin cerrar el
anterior. Reglas permanentes: sin pasarela ni datos de tarjeta, sin simular
integraciones, RLS siempre, datos demo etiquetados, capa pública sin datos
internos.

### Bloque A — Solicitudes públicas desde el marketplace (en curso)
Cliente sin cuenta arma carrito en la tienda pública, elige método de pago
habilitado (efectivo, tarjeta en terminal externa, transferencia) y envía la
solicitud con nombre y teléfono. RPC pública validada e idempotente, precios
desde BD, pago pendiente sin marcar recibido, seguimiento por código no
adivinable. El negocio confirma/rechaza en Pedidos y sigue el flujo de cocina
sin duplicar cobros. Configuración de solicitudes y métodos aceptados.
*Por qué primero:* cierra el circuito cliente→negocio que el marketplace ya
abrió; sin esto el ecosistema solo descubre, no opera.

### Bloque B — Personas: invitaciones de personal y cuentas de cliente
Invitación de empleados por correo con Supabase Auth, nombres reales de
miembros, asignación a sucursal. Cuentas opcionales de cliente de plataforma:
favoritos, historial de solicitudes, seguimiento y lealtad vinculada, separadas
de los clientes privados de cada negocio.
*Dependencia:* A deja solicitudes con contacto; B las convierte en identidad
reutilizable y desbloquea operar con equipo real.

### Bloque C — Compras, gastos y rentabilidad
Órdenes de compra a proveedores, recepción de mercancía que alimenta
inventario con costo, gastos del negocio, saldos/obligaciones y reportes que
distingan ventas, cobros, costos, gastos y utilidad. Devoluciones de comercio.
*Por qué aquí:* Panorama Café ya vende; el siguiente dolor real es saber si
gana. Requiere B solo para responsables, no para el modelo.

### Bloque D — Gastronomía avanzada
Recetas e ingredientes con costeo, modificadores/complementos, tamaños y
variantes operativas en POS y marketplace, mesas visuales, disponibilidad por
horario. *Dependencia:* C aporta costos de compra para costear recetas con
datos reales.

### Bloque E — Agenda y citas (servicios, salud y belleza)
Catálogo de servicios con duración, profesionales, disponibilidad y horarios,
citas como operación con estados propios, recordatorios por adaptador honesto
(sin simular envío). Salud/belleza solo administrativo: **sin expediente
clínico**. *Por qué después de D:* reutiliza operaciones, pagos registrados y
cuentas de cliente de B; abre el segundo giro completo tras gastronomía/comercio.

### Bloque F — Alojamiento y eventos
Habitaciones, tarifas, disponibilidad, reservaciones, check-in/out y ocupación;
eventos, sesiones, capacidad, entradas y control de acceso. Reutiliza agenda,
operaciones y pagos registrados de E.

### Bloque G — Panel global SaaS
Administración de plataforma separada de los negocios: empresas, usuarios,
planes/precios/límites configurables, módulos, suscripciones con registro
administrativo de cobros (sin pasarela), suspensión/renovación, estadísticas
generales y soporte con acceso trazado y limitado, nunca indiscriminado a datos
privados. Aplicar límites de plan en BD.
*Por qué no antes:* comercializar exige primero que el producto opere para
varios giros; la base (`platform_admins`, planes, módulos) ya existe.

### Bloque H — PWA, conectividad y endurecimiento
PWA instalable, caché de lectura y cola de operaciones con sincronización
controlada (sin prometer offline completo hasta probarlo), horarios
estructurados y excepciones, búsqueda pública de productos entre tiendas y
tolerancia ortográfica, destacados/campañas municipales, subida y optimización
de imágenes, pruebas E2E/concurrencia/rendimiento, respaldo y restauración
probados, auditoría completa (sesiones, motivo/resultado) y revisión de
seguridad. Integraciones reales una por una con credenciales del negocio
(WhatsApp, impresora térmica, CFDI) solo cuando exista la cuenta/servicio.

---

## Actualización 29 de diciembre de 2026 — Bloque B construido en local

Arquitectura modular por dominio + Bloque B (Personas) construidos y
probados en local (ver `CURRENT_STATUS.md` y
`docs/ARQUITECTURA_MODULAR.md`): invitaciones de personal por enlace,
asignación a sucursal, nombres reales, cuenta opcional de cliente con
favoritos e historial. Migración `20261229000900_personas.sql` **sin
aplicar** a Supabase real y sin republicar: eso lo hace el coordinador
(aplicar 009, verificar con cuentas reales owner/admin/staff/invitado/
cliente/anon, republicar, probar invitación y cuenta reales).

Decisiones que quedan abiertas para Jordy:

1. **Correo de invitaciones**: hoy el enlace se comparte manualmente. Para
   envío automático hace falta proveedor transaccional + dominio
   verificado + función de servidor (credenciales del negocio/plataforma).
2. **Lealtad en la cuenta de cliente**: no se muestra hasta aprobar una
   vinculación verificada entre la cuenta y el cliente privado de cada
   negocio (p. ej. código que entrega el negocio o confirmación en tienda).

### Siguiente bloque: C — Compras, gastos y rentabilidad

Órdenes de compra a proveedores, recepción de mercancía que alimenta
inventario con costo, gastos del negocio, saldos/obligaciones y reportes
que distingan ventas, cobros, costos, gastos y utilidad. Devoluciones de
comercio. Se construye como módulos nuevos (`src/modules/compras`,
`src/modules/gastos` o similar) siguiendo `docs/ARQUITECTURA_MODULAR.md`,
con su migración versionada siguiente (010), RLS/RPC y pruebas unitarias +
SQL en Postgres embebido. Sin pasarela ni cobros simulados.

## Actualización 29-dic-2026 — Primera pantalla de comida (hecha en local)

La raíz `/` es el marketplace de comida con accesos de cliente y negocio
arriba a la izquierda y los demás giros en bloques (ver
`CURRENT_STATUS.md`). Pendiente del agente principal: verificar y
republicar (sin migración nueva). Para poblar la primera pantalla hace
falta el **menú real de Panorama Café** (productos y precios cargados por
el negocio en su panel); mientras tanto se muestra el estado vacío
honesto. El siguiente bloque de desarrollo sigue siendo **C — Compras,
gastos y rentabilidad**.

## Actualización 29-dic-2026 — Menú/Catálogo construido en local (sin aplicar)

Construido: módulo Menú/Catálogo por giro, variantes con precio final y
disponibilidad por interruptor, importar/exportar CSV con vista previa,
variantes en tienda pública/solicitud/POS/pedidos, migración
`20261229001000_menu_variants.sql` probada en Postgres embebido y menú
real de Panorama Café transcrito a `docs/menus/panorama-cafe-2026.csv`
(21 categorías, 125 productos, 10 variantes; dudas en
`docs/menus/panorama-cafe-2026-dudas.md`).

**Pendiente del coordinador/agente principal (en orden):**
1. Aplicar migraciones 009 y 010 a MUSE APP; verificar RPC/RLS/vistas con
   cuentas reales owner/staff/cliente/anon.
2. Republicar la app y entregar el link.
3. Cargar el menú de Panorama Café con el importador de la UI siguiendo
   `docs/menus/README.md` (cuenta dueña), verificar tienda pública,
   solicitud con variante y selector del POS.
4. Confirmar con Jordy las dudas del PDF (copeo de mezcal/vodka).

**Qué queda para el Bloque D (gastronomía avanzada), no fingido aquí:**
modificadores/extras con cobro real (extras de hamburguesa +$15, fruta/
helado en crepas +$15/+$10, toppings de helado +$15/+$10, «frío +$5»),
grupos de opciones obligatorias/opcionales (salsa de alitas, base de
crepa/waffle, carne sirloin/arrachera) con validación en RPC y snapshot
en comanda, recetas/ingredientes/costeo, mesas visuales y disponibilidad
por horario. Hoy todo eso vive como texto en descripciones. El siguiente
bloque de desarrollo sigue siendo C (compras/gastos/rentabilidad) salvo
que Jordy priorice D.

## Siguiente paso inmediato (2026-12-29) — Activar el flujo del pedido

El flujo completo del pedido del cliente quedó construido y probado en
local (migración 011, 91/91 unitarias, SQL embebido e `install.sql`).
Antes de seguir con Bloque C/D:

1. Coordinador verifica; agente principal aplica la migración 011 a
   MUSE APP (no aplicar sobre el proyecto anterior) y republica la app.
2. Verificar RLS/RPC/vistas con cuentas reales owner/admin/staff/cliente/
   anon, incluida la alarma y el cobro con caja.
3. Jordy configura Panorama Café en el panel: abrir solo cuando quiera
   recibir pedidos, entregas ofrecidas, costo/mínimo/zonas, tiempo
   estimado, contacto y métodos de pago.
4. Probar el recorrido completo real: pedido a domicilio y pick up,
   alarma, aceptar/preparar/listo/entregado, cobro, seguimiento,
   rechazo/cancelaciones con motivo.

## Actualización 29-dic-2026 — Bloque C construido en local (sin aplicar)

Compras, gastos y rentabilidad construidos y probados en local
(migración `20261229001700_compras_gastos_rentabilidad.sql`, 179/179
unitarias, SQL embebido e `install.sql` en verde; detalle en
`docs/COMPRAS_GASTOS_RENTABILIDAD.md`). **Pendiente del coordinador/
agente principal, en orden:**

1. Aplicar la migración 017 a MUSE APP (después de la 016).
2. Republicar la app y entregar el link.
3. Verificar con cuentas reales (owner/admin/staff/inventario/cliente/
   anon): compra en efectivo con caja abierta, compra a crédito y
   abono, gasto con foto de comprobante privada, gasto recurrente,
   cancelación de compra/gasto, reporte del mes y aislamiento.
4. Jordy captura sus primeras compras y gastos reales de Panorama Café
   (insumos, renta, luz, gas) y revisa la utilidad estimada.

**Siguiente bloque de desarrollo: D — gastronomía avanzada** (recetas e
ingredientes con costeo usando los costos de compra del Bloque C,
modificadores operativos, mesas visuales, disponibilidad por horario),
salvo que Jordy priorice otra cosa. Pendiente anotado sin fingir:
paginar compras/gastos por periodo en servidor cuando un negocio supere
los 1,000 registros recientes que hoy carga el panel.

## Actualización 29-dic-2026 — Bloque D construido en local (sin aplicar)

Gastronomía avanzada construida y probada en local (migración
`20261229001800_recetas_mesas.sql`, 201/201 unitarias, SQL embebido e
`install.sql` en verde; detalle en `docs/GASTRONOMIA_AVANZADA.md`).
**Pendiente del coordinador/agente principal, en orden:**

1. Aplicar la migración 018 a MUSE APP (después de la 017).
2. Republicar la app y entregar el link.
3. Verificar con cuentas reales (owner/admin/staff/cliente/anon):
   receta de un producto real, venta POS con descuento de insumos,
   pedido en mesa entregado, cancelación de venta con reversa,
   faltante registrado y mesas del salón.
4. Jordy captura sus primeras recetas reales (cantidades suyas, sin
   inventar) y da de alta las mesas de Panorama Café; revisa el margen
   por platillo y si la política de faltante queda en «avisar».

**Siguiente bloque de desarrollo: E — agenda y citas** (servicios con
duración, profesionales, disponibilidad, citas con estados propios,
sin expediente clínico), salvo que Jordy priorice otra cosa.
Pendientes anotados sin fingir: disponibilidad por horario,
descuento al preparar (hoy al cobrar/entregar) y paginar
compras/gastos/consumos por periodo en servidor.

## Actualización 29-dic-2026 (Bloque E construido en local)

Bloque E agenda y citas quedó construido y probado en local
(migración 019 **sin aplicar**, sin push ni republicar). Siguiente
paso del coordinador:

1. Verificar de forma independiente (unitarias, lint, build, SQL
   embebido e `install.sql`).
2. Aplicar la migración 019 en el proyecto real MUSE APP.
3. Republicar la app y entregar el link.
4. Verificar con cuentas reales (owner/recepción/cliente/anon):
   configurar servicio/profesional/horario, agendar en línea, doble
   reserva rechazada, aceptar/cobrar con caja, cancelar según regla
   y que Panorama Café (comida) sigue intacto.
5. Después, el siguiente bloque prioritario que autorice Jordy.

Detalle: `docs/AGENDA_CITAS.md`.

## Bloque F construido en local (29-dic-2026) — pendiente coordinador

1. Revisar el Bloque F (alojamiento y eventos) y la migración
   `20261229002000_alojamiento_eventos.sql`.
2. Aplicar la migración 020 al proyecto real (no se aplicó en esta
   sesión; tampoco hubo push ni republicación).
3. Verificar en real con cuentas: configurar cabaña/evento desde
   plantilla $0, reservar/comprar en línea sin traslape ni
   sobreventa, aceptar, anticipo/saldo con caja, check-in/out,
   validar acceso sin duplicar, cancelar según regla y que Panorama
   Café (comida) sigue intacto.
4. Republicar y entregar el enlace directo.
5. Después, el siguiente bloque prioritario que autorice Jordy.

Detalle: `docs/ALOJAMIENTO_EVENTOS.md`.

## Bloque G construido en local (29-dic-2026) — pendiente coordinador

1. Revisar el Bloque G (planes editables, límites en servidor, módulos
   adicionales, cobros de suscripción sin pasarela, gracia/suspensión y
   grandfathering) y la migración
   `20261229002100_planes_limites_cobros.sql`.
2. Aplicar la migración 021 al proyecto real (después de la 020; no se
   aplicó en esta sesión; tampoco hubo push ni republicación). Al
   aplicarla, Panorama Café y todo establecimiento existente quedan con
   al menos 30 días vigentes/prueba y límites ≥ uso actual.
3. Republicar y entregar el enlace directo.
4. Jordy pone sus precios reales en `/superadmin` → Planes y precios
   (desmarcar provisional) y cobra el primer mes desde Cobros cuando
   termine la prueba; verificar en real: precio editado sin afectar a
   un negocio contratado, pago registrado con recibo visible en el
   panel del negocio, límite alcanzado, solicitud de ampliación,
   recordatorio WhatsApp y Panorama Café operando.
5. Después: Bloque H — PWA, conectividad y endurecimiento (incluye
   guardas por módulo en tablas internas, hueco documentado).

Detalle: `docs/PLANES_LIMITES_COBROS.md`.

## Bloque H construido en local (29-dic-2026) — pendiente coordinador

Último bloque del roadmap A–H: PWA instalable, conectividad honesta,
notificaciones, horarios semanales, búsqueda entre establecimientos,
guardas por módulo tabla por tabla y respaldo/restauración. Detalle:
`docs/PWA_CONECTIVIDAD.md` y `docs/RESPALDO_RESTAURACION.md`.
Migración `20261229002200_pwa_horarios_endurecimiento.sql` **sin
aplicar**, sin push ni republicar en esta sesión.

1. Revisar el Bloque H y aplicar la migración 022 al proyecto real
   MUSE APP (después de la 021). Al aplicarla, Panorama Café sigue con
   su interruptor simple hasta que capture horario semanal; nadie se
   cierra de golpe y los módulos activados ya están en su snapshot.
2. Republicar subiendo, **junto a `index.html`/`404.html` en la raíz**,
   los archivos PWA de `dist/`: `manifest.webmanifest`, `sw.js`,
   `offline.html` e `icons/icon-192.png`, `icons/icon-512.png`,
   `icons/maskable-512.png`, `icons/apple-touch-icon.png`. Sin ellos la
   app funciona igual pero no es instalable ni abre sin conexión.
3. Verificar en real con cuentas y teléfono: instalar la app
   (Android e iPhone), abrir sin conexión (cascarón + aviso, envío
   bloqueado sin fingir), aviso de versión nueva conservando sesión y
   carrito, notificación de pedido nuevo con panel en segundo plano,
   horario semanal con «Abre/Cierra a las…» y emergencia, búsqueda
   entre establecimientos con errores («hamburgesa», «dentista»),
   escritura sin módulo rechazada, respaldo descargar/restaurar de
   Panorama Café y de plataforma, y que Panorama Café sigue operando.
4. Push con la app cerrada sigue **preparado, no activo**: falta
   servidor de envío con claves VAPID + `VITE_VAPID_PUBLIC_KEY`
   (pasos exactos en `docs/PWA_CONECTIVIDAD.md`). No prometerlo hasta
   tener ese servidor.
5. Roadmap A–H completo en local. Lo siguiente ya no es un bloque del
   roadmap: validación con negocios reales de San Agustín Loxicha,
   precios reales de planes, menú/precios confirmados de Panorama Café
   e integraciones una por una con credenciales del negocio
   (WhatsApp, impresora, CFDI, push) cuando existan las cuentas.

## Puesta en producción (29-dic-2026, local sin aplicar/republicar)

1. Agente principal: aplicar migración **023**
   (`20261229002300_puesta_en_produccion.sql`, después de 021+022; no
   toca datos) y verificar con cuentas reales: panel con
   Alojamiento/Eventos visibles, alarma a reservación/boletos, cambio
   de pestaña sin recarga completa.
2. **Publicación cambió**: subir TODO `dist/` (raíz + `icons/` +
   `assets/` completo) según `docs/PUBLICACION_Y_RENDIMIENTO.md`;
   `404.html` = copia del `index.html` nuevo; no subir solo el HTML.
   SW va en `CACHE_VERSION v2`.
3. Entregar a Jordy `docs/LANZAMIENTO_PARA_JORDY.md` y la liga directa;
   su prueba en teléfono con datos móviles manda sobre cualquier
   verificación local.
4. Pendientes que no cambian: precios reales de planes, horario/fotos/
   entregas de Panorama Café, precios dudosos del menú, servidor VAPID
   para push con app cerrada, validación piloto con negocio real.

## Perfil por giro (30-dic-2026, local sin aplicar/republicar)

Construido tras el reporte real de «Integra+». Detalle, matriz por giro,
criterio de corrección y procedimiento para Jordy:
`docs/PERFIL_POR_GIRO.md`.

1. Agente principal: verificar (unitarias, lint, build base
   `/APP-LOXICHA-MUSE/`, SQL embebido + `--install-sql`) y aplicar la
   migración **024** (`20261230002400_perfil_por_giro.sql`) al proyecto
   real MUSE APP, después de la 023.
2. Republicar subiendo **todo `dist/`** (raíz + `icons/` + `assets/`)
   según `docs/PUBLICACION_Y_RENDIMIENTO.md`; no solo el HTML.
3. Comprobar Integra+ en real: si cumplía el criterio (consultorio sin
   operaciones de pedido ni catálogo con precios), la migración ya le
   apagó pedidos/domicilio/pick up/comer dentro y desactivó Pedidos; su
   tienda ya no debe mostrar insignias de comida. Si tenía catálogo con
   precio u operaciones de pedido, quedó como mixto: revisar a mano con
   Jordy si de verdad vende productos antes de apagar nada.
4. Guiar a Jordy con el procedimiento de `docs/PERFIL_POR_GIRO.md`:
   plantilla Odontología → precio real y encender un servicio →
   profesional y horario reales → botón «Publicar mi tienda y activar
   citas en línea» → probar como cliente y aceptar la cita en Agenda.
   No inventar servicios, precios, profesional ni horario.
5. Verificar también Panorama Café intacto (pedidos/pick up/comer
   dentro según su configuración) y que una cafetería sin módulo Agenda
   activado no muestra citas.

## Proceso manual de giros (30-dic-2026)

Guía oficial: `docs/PROCESO_MANUAL_GIROS.md`. Antes de dar de alta un
negocio o agregar un giro, seguir ese documento: giro correcto desde el
registro, checklist de arranque completo con datos reales, prueba como
cliente y en panel antes de anunciar, y giros nuevos declarados solo en
`src/domain/sectorProfile.ts` + espejo SQL con migración versionada y
pruebas. Pendiente conocido si Jordy lo pide algún día: panel para crear
giros o cambiar el giro de un negocio sin código (hoy no existe, a
propósito).
