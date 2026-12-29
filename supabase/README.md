# Supabase — esquema desde cero (proyecto nuevo)

Fecha: 28 de diciembre de 2026.

## Advertencia importante

Estas migraciones son para un **proyecto Supabase nuevo y vacío**. El
propietario autorizó construir el SQL desde cero porque no tiene el SQL de las
migraciones 001–010 del proyecto anterior.

**No apliques estas migraciones sobre el proyecto anterior** que ya tiene
001–010: crearían tablas duplicadas o en conflicto. El proyecto anterior queda
intacto como respaldo; la app nueva apuntará al proyecto nuevo con sus propias
variables de entorno.

## Qué contiene

`supabase/migrations/` en orden:

1. `20261228000100_core_identity.sql` — plataforma, tiendas, sucursales,
   membresías, permisos (rol/perfil/excepciones grant-deny), módulos, planes,
   suscripciones.
2. `20261228000200_catalog_operations.sql` — categorías, productos, variantes,
   inventario por sucursal y movimientos, clientes y lealtad, proveedores,
   mesas, caja, motor de operaciones (estado y pago separados), pagos,
   promociones, auditoría, integraciones sin secretos.
3. `20261228000300_security_rls.sql` — helpers `is_platform_admin()`,
   `is_store_member()`, `store_role()`, `has_store_permission()` (la
   denegación explícita prevalece), guardas anti-escalada, RLS en **todas**
   las tablas, ninguna política para `anon`, grants mínimos.
4. `20261228000400_rpc.sql` — `create_store_with_owner`, `confirm_sale`
   (atómica e idempotente, precios desde la base, efectivo exige caja
   abierta), `cancel_operation` (revierte inventario/pago/caja),
   `transition_operation`, `adjust_inventory`, `close_cash_session`.
5. `20261228000500_seed_catalogs.sql` — permisos, roles, perfiles, módulos y
   planes de referencia. Sin negocios ni usuarios reales; los precios de
   planes no son cobros ni oferta vigente.
6. `20261228000600_fix_audit_store_delete.sql` — auditoría al borrar tienda.
7. `20261228000700_marketplace_public.sql` — marketplace público opt-in:
   vistas curadas `marketplace_*` para `anon`, sin acceso a tablas base.
8. `20261228000800_public_requests.sql` — solicitudes públicas desde el
   marketplace: opt-in por tienda y métodos de pago (defecto solo efectivo),
   RPC `create_public_request` (precios desde la base, idempotente, sin
   cobro ni descuento de inventario) y seguimiento por código uuid con
   `get_public_request_status`. Pruebas repetibles en
   `supabase/tests/public_requests_tests.sql`.
9. `20261229000900_personas.sql` — Bloque B (Personas): invitaciones de
   personal por enlace (token solo como hash SHA-256, un solo uso,
   expiración, jerarquía anti-escalada, sin envío de correo), asignación a
   sucursal en `store_members` con FK compuesta, nombre visible del
   personal con correo acotado, cuenta opcional de cliente
   (`customer_profiles`/`customer_favorites`, RLS por `auth.uid()`) e
   historial propio de solicitudes enviadas con sesión
   (`operations.customer_user_id`, sin vincular solicitudes sin cuenta).
   Pruebas en `supabase/tests/personas_tests.sql`.

10. `20261229001000_menu_variants.sql` a `20261229001400_menu_media_featured.sql`
    — variantes de menú, flujo de pedido del cliente, extras, grupos de
    elección y fotos/portada/destacados con bucket privado `store-media`
    (políticas por tienda; ver `docs/MENU_DESDE_CERO.md`). `install.sql`
    se regenera concatenando las migraciones en orden (00100 a 01400).

Pruebas SQL locales (Postgres embebido, sin tocar Supabase real):
`python3 -m venv /tmp/pgvenv && /tmp/pgvenv/bin/pip install pgserver
"psycopg[binary]" && /tmp/pgvenv/bin/python scripts/test-sql.py`
(agrega `--install-sql` para probar `install.sql` desde cero).

Compatibilidad con el frontend existente: `stores(id, slug, name,
accent_color)`, `store_members(store_id, user_id, role)` y RPC
`is_platform_admin()`.

## Pasos para Jordy: crear el proyecto nuevo y aplicar

1. En [supabase.com](https://supabase.com) crea un **proyecto nuevo** (por
   ejemplo `app-loxicha`). Guarda la contraseña de la base en tu gestor; no la
   compartas por chat.
2. Aplica las migraciones, en orden, por una de estas vías:
   - **SQL Editor**: abre cada archivo de `supabase/migrations/` en orden
     (00100 → 00800), pega su contenido completo y pulsa **Run**. Cada archivo
     debe terminar sin error antes de seguir con el siguiente.
   - **Supabase CLI**: `supabase link --project-ref <ref-del-proyecto>` y
     después `supabase db push` desde la raíz del repo.
3. En **Authentication → Users**, crea tu usuario (correo y contraseña) y
   confirma el correo si el proyecto lo pide.
4. Opcional, para ser administrador de plataforma: en el SQL Editor ejecuta
   `insert into public.platform_admins (user_id) select id from auth.users
   where email = 'tu-correo@ejemplo.mx';`
5. En **Settings → API** copia la **Project URL** y la clave **anon public**
   (solo esa; la `service_role` nunca va en el frontend ni en Git).
6. En tu copia local del repo crea `.env.local` a partir de `.env.example` y
   completa `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`. Sin esas variables
   la app sigue en modo demo local explícito.
7. Arranca la app, inicia sesión y crea tu establecimiento: el RPC
   `create_store_with_owner` te deja como owner con sucursal principal y plan
   de prueba de 30 días.

## Verificación realizada (28-dic-2026)

- Parseo de sintaxis con `pglast` de las 5 migraciones: sin errores.
- Aplicación completa en un PostgreSQL embebido local con stub mínimo de
  `auth.users`/`auth.uid()` y roles `anon`/`authenticated`/`service_role`,
  más pruebas ejecutadas y aprobadas: creación de tienda con owner, ajuste de
  inventario, venta en efectivo sin caja rechazada, venta que descuenta stock
  (10 → 8), replay idempotente sin doble descuento, stock insuficiente
  rechazado, staff sin permiso de ajuste, auto-asignación de permisos
  rechazada, denegación explícita que bloquea la venta, admin que no puede
  nombrar admins ni modificar al owner ni contratar módulos, aislamiento
  entre tiendas (lectura y escritura), `anon` sin acceso, transición inválida
  rechazada, historial automático, cancelación que revierte stock y pago, y
  cierre de caja con diferencia 0. RLS confirmado en todas las tablas de
  `public` y ninguna política para `anon`.
- `supabase/tests/rls_tests.sql` deja una versión repetible de estas pruebas
  para un PostgreSQL local de desarrollo.

## Límites honestos

- Todavía **no** se probó contra un proyecto Supabase real (Auth, PostgREST y
  Realtime se comportan igual en lo esencial, pero la primera aplicación debe
  hacerse en el proyecto nuevo y revisarse en el SQL Editor).
- `anon` solo lee las vistas `marketplace_*` y ejecuta las RPC públicas de
  solicitudes/seguimiento (migraciones 007–008); ninguna tabla base. El
  antiabuso en Postgres no sustituye rate limiting de borde ni CAPTCHA.
- Las credenciales de integraciones (WhatsApp, pagos, CFDI) no viven en
  `store_integrations` (la tabla rechaza claves secretas); irán en el vault o
  en el servidor cuando se conecten.
