# Auditoría integral de seguridad — 30 de diciembre de 2026

Pedido de Jordy (dueño y superadministrador): «De manera general realiza
una auditoría y pon seguridad en todos los aspectos de todos los módulos
para evitar posibles ataques».

**Alcance revisado:** base de datos y RLS de todos los módulos
(marketplace/pedidos, menú y fotos, personas e invitaciones, compras y
gastos, recetas y mesas, agenda y citas, alojamiento y eventos, planes y
cobros, PWA y push, registro de negocios y superadministrador, respaldo),
RPC públicas, frontend, autenticación y sesiones, datos sensibles,
dependencias y build.

**Método:** lectura de las 25 migraciones y del frontend + consultas de
privilegios reales (ACL, políticas, vistas, funciones) sobre un
PostgreSQL embebido con las migraciones aplicadas desde cero. No se tocó
el proyecto Supabase real ni datos reales; no se hizo push. Las
correcciones quedaron en código y en la migración **026**
(`supabase/migrations/20261230002600_auditoria_seguridad.sql`, idempotente,
no destructiva, sin desactivar RLS) **sin aplicar**: la aplica y republica
el agente principal. `supabase/install.sql` quedó regenerado (001–026).

**Honestidad:** esto es una auditoría interna con pruebas negativas, no
una certificación ni una prueba de penetración externa. «Probada» no es
«certificada».

## Resumen de hallazgos por severidad

### Alta

1. **Escritura directa por API podía falsificar dinero (interno con
   permiso).** Las políticas RLS de `operations` dejaban a cualquier
   miembro con `operations.write` (incluido staff) actualizar por
   PostgREST directo el total, el folio, el código de seguimiento, el
   teléfono del cliente y marcar `payment_status='pagada'` sin registrar
   pago; insertar operaciones ya finalizadas/pagadas o en canal público;
   insertar pagos sueltos (`payments_insert`); cerrar o borrar sesiones
   de caja y falsificar `created_by` en movimientos; cambiar el slug de
   la tienda o desactivarla con solo `settings.write`.
   *Ejemplo concreto:* un empleado con permiso de pedidos podía bajar el
   total de un pedido de $500 a $1 y marcarlo pagado desde la API, sin
   pasar por el flujo de cobro ni dejar pago registrado.
   **Cerrado en la 026:** guardas de escritura directa (solo actúan
   cuando `current_user` es `anon`/`authenticated`; las RPC
   `security definer` revisadas no cambian): identidad y montos de la
   operación inmutables, el eje de pago solo admite el reembolso que ya
   ofrece el panel (pagada → reembolsada), nada nace pagado/finalizado ni
   en canal público ni a nombre de otro, montos que cuadran; pagos solo
   por RPC (se quitó la política de insert directo; el frontend nunca la
   usaba); caja solo se abre directa y a tu nombre, se cierra por el
   flujo de cierre, movimientos manuales solo entrada/salida/retiro en
   sesión abierta y a tu nombre; slug e `is_active` no se cambian por
   tabla.

### Media

2. **Folio de registro enumerable.** El folio `NEG-XXXXXXXX` tenía 8
   dígitos hexadecimales (32 bits) y la consulta pública folio+correo no
   limitaba intentos: con el correo del solicitante (a menudo conocido)
   se podía probar folios hasta acertar y ver estado, negocio y motivo
   de rechazo.
   **Cerrado en la 026:** folios nuevos de 12 hex (48 bits; los viejos de
   8 siguen válidos) y límite de 10 consultas por hora por correo/folio,
   guardando solo el hash del correo en una tabla privada sin políticas
   ni grants (`public_lookup_attempts`, limpieza a 24 h). La RPC ahora
   devuelve `found=false` en vez de lanzar error, porque lanzar revertía
   el registro del intento y el límite nunca contaba los fallos; el
   frontend muestra el mismo mensaje de siempre. **Aplicar la migración
   y republicar en la misma sesión** para que el frontend viejo no
   interprete mal la respuesta nueva.
3. **No existía recuperación de contraseña.** Un dueño que olvidara su
   contraseña quedaba fuera de su panel (riesgo operativo y de cuentas
   compartidas «por si acaso»).
   **Cerrado en frontend:** ruta `/recuperar` (pedir enlace con mensaje
   neutro que no revela si el correo existe + elegir contraseña nueva
   con la sesión temporal del enlace), enlace «Olvidé mi contraseña» en
   el acceso del panel y en la cuenta de cliente. **Falta un paso manual
   en Supabase** (ver «Pendiente» abajo): permitir la redirección.
4. **Sin CSP ni política de referrer.** GitHub Pages no permite
   cabeceras propias; un XSS futuro no tenía segunda barrera y el token
   de invitación en la URL podía filtrarse por `Referer` a imágenes o
   enlaces externos.
   **Cerrado en frontend:** meta CSP (`script-src 'self'`,
   `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`,
   conexión solo a `*.supabase.co`, imágenes https/data/blob, estilos en
   línea solo por el esqueleto/React) y `referrer: no-referrer`. No rompe
   Supabase, fotos firmadas ni fotos https externas. `frame-ancestors`
   no funciona en meta (ver riesgo aceptado).
5. **Referencias de foto con esquema peligroso.** Las columnas de imagen
   solo limitaban longitud: se podía guardar `javascript:…`,
   `data:text/html…` o `http:…` y el frontend pintaba el valor tal cual.
   Hoy se pinta en `<img>` (no ejecuta), pero el comprobante se abre como
   enlace y cualquier uso futuro como `href` sería XSS almacenado en la
   sesión de otra persona.
   **Cerrado en 026 + frontend:** lista blanca en la guarda de fotos de
   la base (https, foto propia del bucket, `data:image` pequeña; mensaje
   específico si la foto es de otra tienda) y `safeImageUrl` en el
   frontend antes de pintar o enlazar.

### Baja

6. **Anti-abuso público por canal.** El límite de 3 solicitudes por
   teléfono/15 min era por canal y por tienda: rotando pedido/cita/
   reservación/boleto y de tienda se multiplicaba.
   **Cerrado en la 026:** tope global de 9 solicitudes públicas por
   teléfono en 15 minutos entre todos los canales y tiendas.
7. **Tienda suspendida escribía en tablas sin guarda.** Lealtad,
   integraciones, permisos de personal, límites de variante y recetas no
   tenían el trigger de suspensión: «solo lectura» no era total.
   **Cerrado en la 026:** misma guarda de suspensión en esas 7 tablas.
8. **Estado de suscripción consultable por cualquiera.** Anon podía
   ejecutar `store_subscription_state` y saber si cualquier tienda (el
   uuid es público en el marketplace) estaba suspendida por falta de
   pago.
   **Cerrado en la 026:** anon ya no la ejecuta; con sesión solo el
   equipo de esa tienda o el superadministrador en llamada directa. Las
   vistas públicas y las RPC la siguen usando por dentro (marca
   transaccional interna), así el marketplace y los pedidos con cliente
   en sesión no se rompen — esto se probó expresamente.
9. **Llaves de idempotencia cortas.** El replay devuelve folio y código
   de seguimiento, así que la llave es un secreto; la base aceptaba 8
   caracteres en flujos públicos.
   **Cerrado en la 026:** mínimo 16 en canales públicos y en registro de
   negocio (restricción `NOT VALID`: no toca registros existentes; el
   frontend ya genera UUID). Se alargaron las llaves de las pruebas SQL
   que usaban claves cortas de fixture.
10. **Registro que revelaba si el correo ya tenía cuenta** y contraseña
    mínima de 6.
    **Cerrado en frontend:** mensaje neutro al registrarse y mínimo de 8
    caracteres en registros nuevos (el login no se bloquea para cuentas
    viejas). La política fuerte en servidor es ajuste del panel de
    Supabase (ver «Pendiente»).
11. **Auditoría incompleta en dinero y personal.** Pagos, movimientos de
    caja, membresías y permisos directos no quedaban en `audit_log`.
    **Cerrado en la 026:** triggers de auditoría en esas 4 tablas (el
    detalle no guarda PII, como el resto).
12. **Detalles menores cerrados en la 026:** un pago de suscripción no
    puede apuntar a la suscripción de otra tienda (era la única FK
    simple entre tablas con `store_id`); el endpoint de push solo puede
    ser https; `.gitignore` ahora excluye todo `.env*` salvo
    `.env.example` (antes solo `*.local`); las notificaciones solo abren
    rutas internas (página y service worker), sin redirección abierta.

## Lo que ya estaba bien (verificado, no solo leído)

- **RLS en 72/72 tablas** (71 + la nueva de intentos), deny-by-default:
  ninguna tabla sin políticas; `using(true)` solo en catálogos para
  authenticated (permisos/módulos/planes/perfiles de rol).
- **Superficie anon exacta** y congelada por prueba: RPC públicas de
  pedido/cita/reservación/boletos/registro, estados por código UUID,
  disponibilidad, `get_food_home`, helpers de visibilidad/horario/módulo
  y de media; SELECT solo en vistas `marketplace_*` y `business_sectors`
  activos. **Anon no escribe ninguna tabla** y no ejecuta funciones de
  trigger ni internas (sin EXECUTE heredado de PUBLIC).
- **Vistas públicas limpias:** sin costo, SKU, stock, clientes, ventas ni
  notas privadas; el teléfono de contacto es público por diseño. La
  capacidad restante de sesiones de eventos es disponibilidad pública.
- **`security definer` siempre con `search_path` fijo** (182 funciones;
  0 sin fijar) y guardas de permiso/plataforma en las RPC autenticadas
  (directas o por helpers `require_*`).
- **Aislamiento multi-tenant:** 87 FK compuestas `(id, store_id)` contra
  cruce de negocios; políticas por permiso de tienda; el
  superadministrador no tiene bypass dentro de tiendas ajenas (sin
  ventas/clientes/caja ajenos; sí ve solicitudes, planes y cobros de
  suscripción, que es su función).
- **Anti-escalación:** nadie se asigna membresía ni permisos a sí mismo,
  un admin no nombra admins/owners ni concede permisos que no tiene,
  nunca se deja la tienda sin owner activo, crear tienda propia es solo
  del superadministrador (la aprobación no se salta), contratar módulos
  es comercial de la plataforma, límites de plan y suspensión se imponen
  en servidor con triggers.
- **RPC públicas:** precios siempre desde la base (lo que mande el
  cliente se ignora), topes de líneas/cantidades/extras/elecciones,
  teléfono de 10 dígitos, métodos y entrega según configuración, tienda
  abierta/visible/suscripción vigente, idempotencia por tienda+llave,
  anti-abuso por teléfono y por tienda (3 y 60 por 15 min; registro 3
  por correo/teléfono en 24 h y 60/hora), honeypot en registro de
  negocio, seguimiento y cancelación solo con código UUID no adivinable
  y sin nombre/teléfono del cliente (la dirección de entrega sí va en el
  seguimiento: quien tenga el enlace la ve, riesgo aceptado conocido).
- **Invitaciones:** token de 64 hex guardado como SHA-256, expira en
  1–30 días, un solo uso, reinvitar revoca la anterior y aceptar exige
  el correo invitado.
- **Storage privado:** bucket `store-media` no público, 5 MB, solo
  jpeg/png/webp; subir/borrar por permiso de esa tienda y tipo de foto;
  lectura pública solo de fotos referenciadas por algo público;
  comprobantes solo con `expenses.read` y nunca como foto pública;
  referencias cruzadas entre tiendas rechazadas; URLs firmadas de 12 h,
  nunca guardadas en la base. Subida en cliente valida tipo/tamaño
  (8 MB antes de comprimir) y recomprime a WebP/JPEG.
- **Frontend:** sin `innerHTML`/`dangerouslySetInnerHTML`/`eval` en todo
  `src` (React escapa el texto), enlaces externos con `rel="noreferrer"`,
  teléfono/WhatsApp construidos solo con dígitos validados, errores
  traducidos sin filtrar detalle técnico ni nombres internos, sin
  `console.*` con datos. La sesión de Supabase vive en `localStorage`
  (defecto de supabase-js): un XSS la robaría; por eso importan la CSP y
  la lista blanca de URLs. El carrito en `localStorage` no lleva datos
  sensibles.
- **Secretos:** en el repo y en `dist/` solo aparece la clave
  publicable/anon de Supabase (pública por diseño; la protección es
  RLS). Sin `service_role` ni `sb_secret` en código, docs ni build.
  `.env.local` fuera de Git. Copias viejas (`publish-index.html`,
  `docs/assets/…`) contienen solo la clave publicable de su época.
- **Sin pasarela de pago ni datos de tarjeta** en ningún módulo; los
  métodos son etiquetas y el cobro queda pendiente hasta cobrar de
  verdad.

## Riesgo aceptado y pendiente (credenciales/servidor)

Esto **no** se puede cerrar solo con código de este repo; queda para
Jordy/el agente principal con acceso al panel:

1. **Supabase Auth (panel):** permitir la redirección de recuperación
   `https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/recuperar`
   (Authentication → URL Configuration; sin esto el enlace cae en la
   raíz y no hay formulario de contraseña nueva). Subir la contraseña
   mínima del proyecto a 8+ y revisar: confirmación de correo activada,
   límites de intentos de login/registro, expiración de sesión/refresh
   token según cuánto dure un turno en el negocio, y captcha (hCaptcha/
   Turnstile) en registro/login si aparece abuso.
2. **Rate limiting de borde y captcha en formularios públicos:** el
   anti-abuso en Postgres limita por teléfono/tienda, pero un atacante
   con muchos teléfonos puede llenar el cupo de 60/15 min de una tienda
   y bloquear pedidos legítimos un rato, y no hay límite por IP porque
   Postgres no ve la IP real detrás de PostgREST. Cerrar de verdad pide
   un borde (Cloudflare/WAF o función edge) o captcha en pedidos/registro.
3. **Push con la app cerrada:** sigue sin servidor de envío VAPID (GitHub
   Pages no puede). Cuando exista, validar que el endpoint sea de un
   servicio push conocido antes de enviar (SSRF) — la 026 ya exige https.
4. **Cabeceras que GitHub Pages no da:** `frame-ancestors`/X-Frame-Options
   (clickjacking), HSTS propio y `X-Content-Type-Options` no se pueden
   fijar en meta de forma fiable. Con dominio propio detrás de un CDN se
   cierran; hoy el riesgo es bajo (sin acciones sensibles por iframe).
5. **Dependencias:** `npm audit` no se pudo correr en este entorno (el
   registro interno lo bloquea por política). Versiones recientes y
   lockfile presente; falta la corrida de auditoría de dependencias en
   un entorno con acceso al registro público.
6. **Retención:** `audit_log`, `operation_history` y pedidos crecen sin
   poda; definir retención/archivo antes de que pesen (la tabla de
   intentos sí se limpia sola a 24 h).
7. **Verificación con cuentas reales** tras aplicar la 026: dueño, staff,
   cliente y superadministrador en el proyecto real, incluyendo que el
   reembolso del panel, la apertura de caja, el movimiento manual y la
   consulta de folio siguen funcionando.

## Proceso manual de revisión periódica (sin Muse)

Cada mes, o al agregar un módulo/RPC/tabla nueva:

1. Correr las pruebas: `npm test`, `npm run lint`,
   `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build` y la suite SQL
   (`scripts/test-sql.py` y `--install-sql`, ver `supabase/README.md`).
   Si `puesta_en_produccion_tests.sql` truena por superficie anon nueva,
   revisar la RPC nueva antes de agregarla a la lista.
2. En Supabase (SQL Editor, solo lectura): tablas sin RLS
   (`select relname from pg_class c join pg_namespace n on n.oid =
   c.relnamespace where n.nspname='public' and c.relkind='r' and not
   relrowsecurity;` debe dar vacío) y funciones que anon puede ejecutar
   (comparar contra la lista de la prueba de puesta en producción).
3. Revisar en el panel de Supabase: usuarios y superadministradores
   (`platform_admins` debe ser solo Jordy), Auth → URL Configuration y
   límites, Storage → bucket `store-media` privado, y que nadie haya
   compartido la clave `service_role` (si se sospecha, rotarla ahí).
4. Probar con dos cuentas de negocios distintos que una no ve datos de
   la otra, y como cliente sin cuenta que solo se ve el marketplace.
5. Actualizar dependencias (`npm outdated`, `npm audit` donde se pueda)
   y republicar; verificar en el teléfono que la versión nueva llega.
6. Anotar fecha y resultado en `SECURITY_STATUS.md` (sin borrar
   historial).

## Verificación de esta auditoría

- `npm test`: **357/357** (348 anteriores + 9 nuevas en
  `tests/seguridad.test.ts`: XSS por esquema, redirección, enumeración,
  CSP, secretos, sinks).
- `npm run lint`: 0 errores.
- Build `VITE_BASE_PATH=/APP-LOXICHA-MUSE/`: verde; CSP presente en
  `dist/index.html`; sin `sb_secret` en `dist/`.
- SQL embebido: migraciones 001–026 + **20 archivos de pruebas** verdes,
  incluido el nuevo `supabase/tests/auditoria_seguridad_tests.sql`
  (ataques directos de dinero/caja/tienda, cruce de negocios,
  enumeración de folio, abuso global por teléfono, llave corta, fotos
  con esquema peligroso, suspensión, pago cruzado, push http) y las
  regresiones de superficie anon/RLS. `install.sql` desde cero también
  verde. La migración 026 se reaplicó una segunda vez sin error
  (idempotente) en el embebido.
- Sin aplicar a Supabase real, sin push, sin tocar datos reales.
