# Registro de negocios y panel del superadministrador

Fecha: 29 de diciembre de 2026. Construido en local con la migración
`20261229001600_registro_negocios_superadmin.sql` **sin aplicar** a Supabase
real y sin republicar: el coordinador verifica y el agente principal aplica,
deja a Jordy como superadministrador (procedimiento abajo) y republica.

## Qué pidió Jordy y qué se construyó

La plataforma tendrá muchos establecimientos y lo de un establecimiento no
lo puede ver otro. Jordy es el **superadministrador**: acepta o no acepta
las cuentas de los nuevos establecimientos que quieran registrarse, y
también puede crearlas directamente.

### 1. Formulario público «Registra tu negocio»

- Ruta compartible: **`/registra-tu-negocio`**. Acceso claro desde la
  primera pantalla: «Soy negocio» lleva a **`/soy-negocio`**, donde se
  elige «Registrar mi negocio» o «Ya tengo cuenta» (login del negocio y,
  si la cuenta es superadministrador, acceso a su panel). El pie de la
  primera pantalla también enlaza «Regístralo aquí».
- Campos sencillos: nombre del negocio, giro (catálogo de sectores
  agrupado: comida, comercio, servicios, salud y belleza, alojamiento,
  entretenimiento, otro), municipio, localidad/colonia opcional, nombre
  de la persona responsable, teléfono/WhatsApp, correo, descripción breve
  y si ya tiene menú o fotos (solo casillas: **no se suben archivos** en
  esta fase; al ser aceptado se carga todo desde su panel).
- Validación en español en cliente y servidor: teléfono MX de 10 dígitos
  (acepta +52), correo válido, giro del catálogo, longitudes acotadas.
  Antiabuso en servidor: una sola solicitud pendiente por correo y por
  teléfono, máximo 3 por correo/teléfono en 24 h, 60 por hora en total,
  campo trampa anti-robot e idempotencia por clave de envío (reenviar el
  mismo formulario devuelve el mismo folio).
- **Enviar no crea cuenta ni tienda.** Al enviar recibe un **folio**
  (`NEG-XXXXXXXX`) y la explicación honesta: la plataforma revisará y se
  pondrá en contacto, sin prometer tiempos.
- Consulta de estado en la misma página con **folio + correo** exactos
  (respuesta mínima; con correo ajeno no se revela si el folio existe).
  Si fue no aceptada, ve el motivo.
- Privacidad: la solicitud no es pública. La tabla tiene RLS
  deny-by-default; `anon` no la lee, solo ejecuta las RPC de enviar y
  consultar estado. Nadie ve solicitudes ajenas.

### 2. Panel del superadministrador (`/superadmin`)

- Solo `platform_admins`. Un dueño/administrador de negocio que entre ve
  un aviso claro y ningún dato: cada RPC verifica el rol en servidor.
- **Solicitudes**: en revisión / aceptadas / no aceptadas / todas, con
  detalle completo (giro, municipio, responsable, contacto, descripción,
  menú/fotos, si ya tiene cuenta).
- **Aceptar**: se crea atómicamente la tienda (slug editable o derivado
  del nombre sin acentos, giro, municipio/localidad), sucursal principal,
  suscripción inicial de prueba del plan elegido y módulos del plan más
  los del giro (comida → gastronomía/pedidos; comercio → inventario y
  proveedores; servicios/salud/entretenimiento → agenda; alojamiento →
  alojamiento). La tienda nace **privada** (no visible en la app hasta
  que el propietario la active). La persona responsable queda como
  propietaria:
  - si ya tenía cuenta con ese correo → membresía `owner` directa;
  - si no → **invitación de propietario** de un solo uso (token hasheado
    en BD, vence en 14 días), con enlace copiable y botón de WhatsApp al
    solicitante con mensaje prellenado. **No se envía ningún correo**
    (no hay proveedor conectado) y nunca hay contraseñas en claro. Al
    aceptar el enlace, el propietario entra directo al asistente de menú
    desde cero (`/panel/<slug>?tab=productos`).
- **No aceptar**: motivo obligatorio, registrado, visible en el
  historial y para el solicitante al consultar su folio; botón de
  WhatsApp manual con el motivo. No se crea tienda ni cuenta.
- **Crear establecimiento**: alta manual con los mismos datos y el mismo
  resultado que aceptar (queda registrada como alta manual).
- **Establecimientos**: nombre, giro, municipio, estado
  (activo/suspendido, visible o no), plan y su estado, fecha,
  propietario o invitación pendiente y número de miembros. Acciones
  mínimas y trazadas: **activar/suspender** (suspender apaga el acceso
  del equipo y la visibilidad, sin borrar datos), **cambiar plan** y
  **nuevo enlace de propietario** si el anterior venció o se perdió
  (revoca el anterior; si la persona ya creó su cuenta, queda propietaria
  directo). **No se muestran ventas, clientes, caja ni configuración
  interna** de ningún negocio.
- **Actividad**: historial de decisiones (solicitud recibida/aceptada/no
  aceptada, alta manual, suspender/activar, cambio de plan, nuevo
  enlace) con actor y fecha. Cada acción queda en `audit_log`.

### 3. Aislamiento verificado (y un bypass cerrado)

Antes de esta migración, `is_platform_admin()` concedía permisos dentro
de cualquier tienda (`has_store_permission`, `is_store_member` y
`store_module_activated` lo heredaban): el superadministrador podía leer
productos, clientes, pedidos y caja ajenos por tabla/RPC. Eso contradice
el Documento Maestro (§13.5, §14 y principio 17). La migración 016 lo
cierra:

- Dentro de un establecimiento manda la **membresía y su rol**, también
  para el superadministrador. Solo entra a un panel si además es miembro
  (Jordy en Panorama Café, como propietario).
- Las guardas de membresías/módulos ya no aceptan el rol de plataforma
  por sí solo: solo la marca transaccional que ponen las RPC de alta tras
  verificar `platform_admin`.
- Se retiraron las políticas que daban acceso indiscriminado: borrar
  tiendas desde la app, escribir suscripciones por tabla (el plan se
  cambia por RPC auditada), nombrar superadministradores desde la app
  (solo operación de servidor, ver procedimiento), auditoría de tiendas
  ajenas e integraciones ajenas. El directorio de personal ya no expone
  correos por ser de plataforma.
- `create_store_with_owner` queda solo para el superadministrador
  (crear una tienda propia): sin esto, cualquier cuenta podría saltarse
  la aprobación creando su tienda directo. Los demás negocios nacen al
  aceptar una solicitud o por alta manual.
- La capa de dominio/demo refleja lo mismo (`can`, `canManageMembership`,
  `accessibleTenants`, `scoped` sin bypass de superadmin).

Pruebas SQL (`supabase/tests/registro_negocios_tests.sql`, Postgres
embebido): solicitud válida/inválida/duplicada/idempotente, antiabuso,
estado folio+correo, anon sin tabla, no-admin rechazado en listar/
aceptar/crear/suspender y en crear tienda directa, aceptar crea
tienda+plan+módulos con invitación (token hasheado, un solo uso) y con
membresía si ya tenía cuenta, rechazar con motivo, alta manual
idempotente, reemitir enlace revoca el anterior, suspender/activar/
cambiar plan auditados, y aislamiento: un establecimiento no ve
productos, pedidos, clientes, personal, caja, sucursales ni suscripción
de otro; el superadministrador no ve datos privados ni hereda permisos
de tiendas ajenas y su lista de plataforma no expone datos privados.

## Cómo dejar a Jordy como superadministrador

Nombrar superadministradores es operación de servidor a propósito: desde
la app nadie puede darse ese rol. El agente principal, tras aplicar la
migración 016 al proyecto real **MUSE APP**, ejecuta en el SQL Editor
(con la cuenta de Jordy ya creada en Auth, la misma con la que es
propietario de Panorama Café):

```sql
-- 1) Confirmar que la cuenta existe y ver su id (correo de Jordy).
select id, email from auth.users
 where lower(email) = lower('iordivalencia@gmail.com');

-- 2) Dejarlo como superadministrador (idempotente).
insert into public.platform_admins (user_id)
select id from auth.users
 where lower(email) = lower('iordivalencia@gmail.com')
on conflict (user_id) do nothing;

-- 3) Verificar.
select pa.user_id, u.email
  from public.platform_admins pa
  join auth.users u on u.id = pa.user_id;
```

Si el paso 1 no devuelve fila, primero se crea/confirma la cuenta de
Jordy en Auth (no inventar un UUID). Después, Jordy entra a la app,
toca «Soy negocio» y verá «Panel del superadministrador» (también desde
el menú de usuario de su panel de Panorama Café, o directo en
`/superadmin`).

Para quitar un superadministrador (operación de servidor):
`delete from public.platform_admins where user_id = '<uuid>';`

## Cómo aprueba Jordy el primer negocio nuevo (paso a paso)

1. Comparte el enlace del formulario: la dirección de la app +
   `/registra-tu-negocio` (por WhatsApp, en persona, etc.). La persona
   lo llena desde su teléfono y recibe su folio.
2. Jordy entra a «Soy negocio» → «Panel del superadministrador» →
   **Solicitudes**. Ahí ve la solicitud en revisión con todos los datos.
3. Revisa el detalle. Si hace falta, confirma datos con la persona por
   WhatsApp (su teléfono está en la solicitud).
4. Para aceptar: elige el plan inicial (Básico de prueba por defecto),
   revisa el identificador sugerido y toca **«Aceptar y crear
   establecimiento»**. La tienda nace privada, con sus módulos según
   giro.
5. La app muestra el resultado una sola vez:
   - Si la persona no tenía cuenta: **copia el enlace de propietario** o
     toca **«Enviar por WhatsApp»** (mensaje prellenado con el enlace de
     un solo uso, vence en 14 días). No se envió ningún correo.
   - Si ya tenía cuenta: avísale por WhatsApp con el botón; entra desde
     «Soy negocio» con su correo.
6. La persona abre el enlace, crea su cuenta con ese correo, acepta y
   entra directo al asistente para crear su menú o catálogo. Cuando esté
   listo, activa su tienda pública desde Configuración.
7. Si no se acepta: escribe el motivo, toca **«No aceptar»** y avísale
   por WhatsApp con el botón. El motivo queda registrado y la persona
   puede verlo consultando su folio.
8. Si el enlace de propietario se pierde o vence: en
   **Establecimientos**, «Nuevo enlace de propietario» genera otro y
   revoca el anterior.
9. Todo queda en **Actividad**: quién decidió qué y cuándo.

## Límites honestos de esta fase

- Sin proveedor de correo: ningún aviso sale solo; todo enlace/motivo se
  comparte manualmente (copiar/WhatsApp). Conectar correo requiere
  proveedor transaccional + dominio verificado + función de servidor.
- Sin subida de archivos en el formulario (menú/fotos se cargan desde el
  panel del negocio ya aceptado).
- Antiabuso básico en Postgres (límites por correo/teléfono y global);
  no sustituye rate limiting de borde ni CAPTCHA si el formulario crece.
- Planes con precios de referencia y suscripción de prueba: sin
  pasarela ni cobros simulados. Cambiar plan no cobra nada.
- El superadministrador no tiene acceso de soporte a datos privados de
  un negocio; si un día se necesita, debe diseñarse con justificación,
  privilegios limitados y trazabilidad (Documento Maestro §13.5).
- En demo (sin Supabase) el panel muestra datos de ejemplo etiquetados y
  las acciones están deshabilitadas con explicación; el formulario no
  finge enviar.

## Archivos

- Migración: `supabase/migrations/20261229001600_registro_negocios_superadmin.sql`
  (`business_sectors`, `business_registration_requests` con RLS
  deny-by-default, RPC públicas y de plataforma, cierre del bypass,
  `install.sql` regenerado con 16 migraciones).
- Módulo: `src/modules/plataforma/` (`registro.ts` lógica pura,
  `services.ts` frontera RPC, `BusinessRequestForm.tsx`,
  `RegistroNegocioPage.tsx`, `SoyNegocioPage.tsx`, `SuperadminPage.tsx`,
  `plataforma.css`, `index.ts`).
- Rutas en `src/App.tsx`: `/registra-tu-negocio`, `/soy-negocio`,
  `/superadmin` y `?tab=` en `/panel/:slug`.
- Pruebas: `tests/plataforma.test.ts` y
  `supabase/tests/registro_negocios_tests.sql`.


## Actualización Bloque G (29-dic-2026)

El panel del superadministrador suma las pestañas **Planes y precios** y
**Cobros** (planes editables, módulos adicionales, registro de pagos de
suscripción sin pasarela, vencimientos, ingresos y solicitudes de
ampliación; detalle en `docs/PLANES_LIMITES_COBROS.md`). Los módulos del
giro al aceptar un negocio nacen **incluidos en el snapshot de su
suscripción** y activados, ya no como «contratados»: no se cobran como
adicionales por sorpresa. Al aplicar la migración 021, todo
establecimiento existente queda con al menos 30 días vigentes/prueba y
límites compatibles con su uso (grandfathering).

## Actualización 30-dic-2026 — alta coherente con el giro

- Catálogo de giros desde la fuente única de perfil por giro
  (`src/domain/sectorProfile.ts` / `business_sectors`), con giro nuevo
  **Odontología / dentista** y consultorio como «Consultorio general /
  médico».
- Al aceptar una solicitud, dar de alta manual o crear tienda propia,
  el negocio nace con los valores de su giro: un consultorio sin
  pedidos, domicilio, pick up ni comer dentro y con Agenda activada;
  comida/comercio con pick up de nacimiento. El snapshot conserva
  plan+giro, pero las especialidades ajenas al giro quedan incluidas sin
  activar hasta que el dueño las encienda como negocio mixto.
- El propietario nuevo aterriza en Resumen con arranque según su giro
  (menú/catálogo, servicios y citas, reservaciones o boletos), no en
  «crear tu menú» para todos. Mensaje de aceptación actualizado igual.
- Corrección de existentes mal configurados y criterio exacto en
  `docs/PERFIL_POR_GIRO.md` (migración 024, sin aplicar).
