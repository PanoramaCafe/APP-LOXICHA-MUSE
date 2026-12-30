-- APP LOXICHA — Instalación completa en un proyecto Supabase NUEVO y vacío
-- Pega TODO este archivo en SQL Editor y pulsa Run una sola vez.
-- No aplicar sobre el proyecto anterior.
-- Generado concatenando supabase/migrations/*.sql en orden (00100 a 02100);
-- no editar a mano: regenerar al agregar una migración.


-- ===== supabase/migrations/20261228000100_core_identity.sql =====
-- APP RESTAURANTE — Esquema desde cero para un proyecto Supabase NUEVO Y VACÍO.
-- NO aplicar sobre el proyecto anterior que ya tiene las migraciones 001-010:
-- estas tablas no son una migración de ese proyecto, son una base nueva e
-- independiente autorizada por el propietario (28-dic-2026).
-- Compatibilidad con el frontend existente: stores(id, slug, name,
-- accent_color), store_members(store_id, user_id, role) y la RPC
-- is_platform_admin() (migración de seguridad).

-- gen_random_uuid() es nativo de PostgreSQL 13+ (Supabase incluido); no se
-- requiere ninguna extensión para este esquema.

-- updated_at automático -------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Identidad de plataforma -----------------------------------------------------
create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Establecimientos (tenants) --------------------------------------------------
create table public.stores (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique
               check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 60),
  name         text not null check (length(trim(name)) between 1 and 120),
  accent_color text check (accent_color is null or accent_color ~ '^#[0-9a-fA-F]{6}$'),
  sector       text not null default 'restaurante',
  municipality text,
  state        text,
  country      text not null default 'México',
  currency     char(3) not null default 'MXN',
  timezone     text not null default 'America/Mexico_City',
  tax_rate     numeric(5,4) not null default 0 check (tax_rate >= 0 and tax_rate <= 1),
  phone        text,
  schedule     text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.branches (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 120),
  address    text,
  phone      text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, name),
  unique (id, store_id) -- destino de FK compuestas (integridad multi-tenant)
);
create index branches_store_id_idx on public.branches (store_id);

-- Membresías ------------------------------------------------------------------
create table public.store_members (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('owner', 'admin', 'staff')),
  profiles   text[] not null default '{}', -- perfiles combinables: cajero, cocina...
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, user_id)
);
create index store_members_user_id_idx on public.store_members (user_id);
create index store_members_store_id_idx on public.store_members (store_id);

-- Catálogo de permisos y asignación por rol/perfil ----------------------------
create table public.permissions (
  key         text primary key check (key ~ '^[a-z]+\.[a-z]+$'),
  description text not null,
  module_key  text
);

create table public.role_permissions (
  role           text not null check (role in ('owner', 'admin', 'staff')),
  permission_key text not null references public.permissions (key) on delete cascade,
  primary key (role, permission_key)
);

create table public.profile_permissions (
  profile_key    text not null,
  permission_key text not null references public.permissions (key) on delete cascade,
  primary key (profile_key, permission_key)
);

-- Excepciones individuales: grant suma, deny resta y prevalece sobre todo.
create table public.store_member_permissions (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  user_id        uuid not null,
  permission_key text not null references public.permissions (key) on delete cascade,
  effect         text not null check (effect in ('grant', 'deny')),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (store_id, user_id, permission_key),
  foreign key (store_id, user_id)
    references public.store_members (store_id, user_id) on delete cascade
);
create index store_member_permissions_lookup_idx
  on public.store_member_permissions (store_id, user_id);

-- SaaS: módulos, planes y suscripciones ---------------------------------------
-- Estados separados: disponible (catálogo modules) / incluido (plan_modules) /
-- contratado (store_modules.contracted) / activado (store_modules.activated).
-- El permiso del usuario es otra capa (permissions) y no se confunde con esto.
create table public.modules (
  key         text primary key,
  name        text not null,
  description text not null default '',
  sector      text not null default 'nucleo'
);

create table public.plans (
  id                text primary key,
  name              text not null,
  price_monthly_mxn numeric(12,2) not null default 0 check (price_monthly_mxn >= 0),
  limits            jsonb not null default '{}'::jsonb,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table public.plan_modules (
  plan_id    text not null references public.plans (id) on delete cascade,
  module_key text not null references public.modules (key) on delete cascade,
  primary key (plan_id, module_key)
);

create table public.store_subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  store_id             uuid not null references public.stores (id) on delete cascade,
  plan_id              text not null references public.plans (id) on delete restrict,
  status               text not null default 'trial'
                       check (status in ('trial', 'active', 'past_due', 'cancelled')),
  current_period_start timestamptz,
  current_period_end   timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (current_period_end is null or current_period_start is null
         or current_period_end >= current_period_start)
);
create unique index store_subscriptions_one_live_idx
  on public.store_subscriptions (store_id)
  where status in ('trial', 'active', 'past_due');
create index store_subscriptions_store_id_idx on public.store_subscriptions (store_id);

create table public.store_modules (
  store_id   uuid not null references public.stores (id) on delete cascade,
  module_key text not null references public.modules (key) on delete cascade,
  contracted boolean not null default false,
  activated  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (store_id, module_key)
);

-- updated_at ------------------------------------------------------------------
create trigger stores_set_updated_at before update on public.stores
  for each row execute function public.set_updated_at();
create trigger branches_set_updated_at before update on public.branches
  for each row execute function public.set_updated_at();
create trigger store_members_set_updated_at before update on public.store_members
  for each row execute function public.set_updated_at();
create trigger plans_set_updated_at before update on public.plans
  for each row execute function public.set_updated_at();
create trigger store_subscriptions_set_updated_at before update on public.store_subscriptions
  for each row execute function public.set_updated_at();
create trigger store_modules_set_updated_at before update on public.store_modules
  for each row execute function public.set_updated_at();

-- ===== supabase/migrations/20261228000200_catalog_operations.sql =====
-- APP RESTAURANTE — Catálogo, inventario, clientes, caja y operaciones.
-- Proyecto Supabase NUEVO Y VACÍO. No aplicar sobre el proyecto anterior.
-- Integridad multi-tenant: las FK compuestas (id, store_id) impiden que una
-- fila apunte a registros de otro establecimiento aunque se conozca el UUID.

-- Categorías y productos ------------------------------------------------------
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 120),
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, name),
  unique (id, store_id)
);
create index categories_store_id_idx on public.categories (store_id);

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null references public.stores (id) on delete cascade,
  category_id     uuid,
  name            text not null check (length(trim(name)) between 1 and 160),
  description     text not null default '',
  kind            text not null default 'producto' check (kind in ('producto', 'servicio')),
  sku             text,
  price           numeric(12,2) not null default 0 check (price >= 0),
  cost            numeric(12,2) not null default 0 check (cost >= 0),
  unit            text not null default 'pieza',
  min_stock       numeric(14,3) not null default 0 check (min_stock >= 0),
  track_inventory boolean not null default true,
  is_available    boolean not null default true,
  is_active       boolean not null default true,
  image_url       text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, store_id),
  foreign key (category_id, store_id)
    references public.categories (id, store_id) on delete set null
);
create index products_store_id_idx on public.products (store_id);
create index products_store_category_idx on public.products (store_id, category_id);
create unique index products_store_sku_idx on public.products (store_id, sku)
  where sku is not null and sku <> '';

create table public.product_variants (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null,
  product_id  uuid not null,
  name        text not null check (length(trim(name)) between 1 and 120),
  sku         text,
  price_delta numeric(12,2) not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (product_id, name),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index product_variants_store_id_idx on public.product_variants (store_id);

-- Inventario por sucursal + movimientos trazables (append-only) ---------------
create table public.inventory_stock (
  store_id   uuid not null,
  branch_id  uuid not null,
  product_id uuid not null,
  quantity   numeric(14,3) not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (branch_id, product_id),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index inventory_stock_store_id_idx on public.inventory_stock (store_id);

-- Clientes y lealtad ----------------------------------------------------------
create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 160),
  phone      text,
  email      text,
  notes      text not null default '',
  segment    text not null default '',
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);
create index customers_store_id_idx on public.customers (store_id);
create unique index customers_store_phone_idx on public.customers (store_id, phone)
  where phone is not null and phone <> '';

create table public.loyalty_cards (
  id               uuid primary key default gen_random_uuid(),
  store_id         uuid not null,
  customer_id      uuid not null,
  stamps           integer not null default 0 check (stamps >= 0),
  goal             integer not null default 10 check (goal > 0),
  rewards_redeemed integer not null default 0 check (rewards_redeemed >= 0),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (customer_id, store_id)
    references public.customers (id, store_id) on delete cascade
);
create unique index loyalty_cards_one_active_idx
  on public.loyalty_cards (customer_id) where is_active;
create index loyalty_cards_store_id_idx on public.loyalty_cards (store_id);

-- Proveedores -----------------------------------------------------------------
create table public.suppliers (
  id               uuid primary key default gen_random_uuid(),
  store_id         uuid not null references public.stores (id) on delete cascade,
  name             text not null check (length(trim(name)) between 1 and 160),
  contact_name     text,
  phone            text,
  email            text,
  terms            text not null default '',
  products_summary text not null default '',
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, store_id)
);
create index suppliers_store_id_idx on public.suppliers (store_id);

-- Mesas (gastronomía) ---------------------------------------------------------
create table public.restaurant_tables (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null,
  branch_id  uuid not null,
  name       text not null check (length(trim(name)) between 1 and 60),
  capacity   integer not null default 2 check (capacity > 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, name),
  unique (id, store_id),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade
);
create index restaurant_tables_store_id_idx on public.restaurant_tables (store_id);

-- Caja ------------------------------------------------------------------------
create table public.cash_sessions (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  branch_id      uuid not null,
  opened_by      uuid not null references auth.users (id) on delete restrict,
  opened_at      timestamptz not null default now(),
  opening_amount numeric(12,2) not null default 0 check (opening_amount >= 0),
  status         text not null default 'abierta' check (status in ('abierta', 'cerrada')),
  closed_by      uuid references auth.users (id) on delete restrict,
  closed_at      timestamptz,
  counted_amount numeric(12,2) check (counted_amount is null or counted_amount >= 0),
  expected_amount numeric(12,2),
  difference     numeric(12,2),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, store_id),
  check ((status = 'abierta' and closed_at is null)
         or (status = 'cerrada' and closed_at is not null)),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade
);
create unique index cash_sessions_one_open_idx
  on public.cash_sessions (branch_id) where status = 'abierta';
create index cash_sessions_store_id_idx on public.cash_sessions (store_id);

-- Motor transversal de operaciones --------------------------------------------
-- Estado de ejecución y estado de pago son ejes separados: finalizar una
-- operación NO implica que esté pagada.
create sequence public.operation_folio_seq;

create table public.operations (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null,
  branch_id       uuid not null,
  customer_id     uuid,
  table_id        uuid,
  operation_type  text not null default 'pedido'
                  check (operation_type in ('venta', 'pedido', 'reservacion', 'cita', 'compra')),
  channel         text not null default 'mostrador',
  customer_name   text not null default '',
  status          text not null default 'solicitada'
                  check (status in ('solicitada', 'confirmada', 'en_ejecucion',
                                    'finalizada', 'rechazada', 'cancelada', 'vencida')),
  payment_status  text not null default 'pendiente'
                  check (payment_status in ('pendiente', 'pagada', 'reembolsada')),
  subtotal        numeric(12,2) not null default 0 check (subtotal >= 0),
  discount        numeric(12,2) not null default 0 check (discount >= 0),
  tax             numeric(12,2) not null default 0 check (tax >= 0),
  total           numeric(12,2) not null default 0 check (total >= 0),
  folio           text,
  idempotency_key text,
  notes           text not null default '',
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, store_id),
  check (discount <= subtotal),
  check (total = subtotal - discount + tax),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (customer_id, store_id)
    references public.customers (id, store_id) on delete set null,
  foreign key (table_id, store_id)
    references public.restaurant_tables (id, store_id) on delete set null
);
create index operations_store_id_idx on public.operations (store_id);
create index operations_store_status_idx on public.operations (store_id, status, created_at desc);
create unique index operations_idempotency_idx
  on public.operations (store_id, idempotency_key) where idempotency_key is not null;
create unique index operations_folio_idx
  on public.operations (store_id, folio) where folio is not null;

create table public.operation_items (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  operation_id uuid not null,
  product_id   uuid,
  product_name text not null, -- snapshot: el historial no cambia si el producto cambia
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_price   numeric(12,2) not null check (unit_price >= 0),
  line_total   numeric(12,2) not null check (line_total >= 0),
  created_at   timestamptz not null default now(),
  check (line_total = round(quantity * unit_price, 2)),
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete set null
);
create index operation_items_operation_idx on public.operation_items (operation_id);
create index operation_items_store_id_idx on public.operation_items (store_id);

create table public.operation_history (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  operation_id   uuid not null,
  from_status    text,
  to_status      text not null,
  payment_status text,
  note           text not null default '',
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade
);
create index operation_history_operation_idx on public.operation_history (operation_id, created_at);

create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  operation_id uuid not null,
  method       text not null check (method in ('efectivo', 'tarjeta', 'transferencia', 'otro')),
  amount       numeric(12,2) not null check (amount > 0),
  status       text not null default 'completado'
               check (status in ('completado', 'reembolsado', 'cancelado')),
  reference    text,
  received_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade
);
create index payments_store_id_idx on public.payments (store_id);
create index payments_operation_idx on public.payments (operation_id);

-- Movimientos de inventario y caja (después de operations por la FK) ---------
create table public.inventory_movements (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null,
  branch_id     uuid not null,
  product_id    uuid not null,
  operation_id  uuid,
  movement_type text not null check (movement_type in
                ('entrada', 'salida', 'ajuste', 'venta', 'cancelacion_venta', 'transferencia')),
  quantity_delta numeric(14,3) not null check (quantity_delta <> 0),
  stock_after    numeric(14,3) not null check (stock_after >= 0),
  reason         text not null default '',
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete set null
);
create index inventory_movements_store_id_idx on public.inventory_movements (store_id, created_at desc);
create index inventory_movements_product_idx on public.inventory_movements (product_id, created_at desc);

create table public.cash_movements (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null,
  session_id    uuid not null,
  operation_id  uuid,
  movement_type text not null check (movement_type in
                ('entrada', 'salida', 'retiro', 'venta_efectivo', 'reembolso')),
  amount        numeric(12,2) not null check (amount > 0),
  reason        text not null default '',
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (session_id, store_id)
    references public.cash_sessions (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete set null
);
create index cash_movements_session_idx on public.cash_movements (session_id, created_at);
create index cash_movements_store_id_idx on public.cash_movements (store_id);

create table public.loyalty_ledger (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  customer_id  uuid not null,
  operation_id uuid,
  delta        integer not null check (delta <> 0),
  reason       text not null default '',
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  foreign key (customer_id, store_id)
    references public.customers (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete set null
);
create index loyalty_ledger_customer_idx on public.loyalty_ledger (customer_id, created_at desc);

-- Promociones, auditoría e integraciones (sin secretos) -----------------------
create table public.promotions (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores (id) on delete cascade,
  name           text not null check (length(trim(name)) between 1 and 160),
  description    text not null default '',
  discount_type  text not null check (discount_type in ('porcentaje', 'monto')),
  discount_value numeric(12,2) not null check (discount_value > 0),
  starts_at      timestamptz,
  ends_at        timestamptz,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (discount_type <> 'porcentaje' or discount_value <= 100),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);
create index promotions_store_id_idx on public.promotions (store_id);

create table public.audit_log (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid references public.stores (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  action        text not null,
  entity_type   text not null default '',
  entity_id     uuid,
  detail        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index audit_log_store_id_idx on public.audit_log (store_id, created_at desc);

create table public.store_integrations (
  store_id        uuid not null references public.stores (id) on delete cascade,
  integration_key text not null,
  status          text not null default 'no_conectado'
                  check (status in ('no_conectado', 'conectado', 'error', 'deshabilitado')),
  -- Configuración NO secreta. Las credenciales viven en el vault/servidor,
  -- nunca en esta tabla ni en el frontend.
  config          jsonb not null default '{}'::jsonb
                  check (not (config ?| array['api_key', 'secret', 'token',
                                                'password', 'service_role'])),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (store_id, integration_key)
);

-- updated_at ------------------------------------------------------------------
create trigger categories_set_updated_at before update on public.categories
  for each row execute function public.set_updated_at();
create trigger products_set_updated_at before update on public.products
  for each row execute function public.set_updated_at();
create trigger product_variants_set_updated_at before update on public.product_variants
  for each row execute function public.set_updated_at();
create trigger inventory_stock_set_updated_at before update on public.inventory_stock
  for each row execute function public.set_updated_at();
create trigger customers_set_updated_at before update on public.customers
  for each row execute function public.set_updated_at();
create trigger loyalty_cards_set_updated_at before update on public.loyalty_cards
  for each row execute function public.set_updated_at();
create trigger suppliers_set_updated_at before update on public.suppliers
  for each row execute function public.set_updated_at();
create trigger restaurant_tables_set_updated_at before update on public.restaurant_tables
  for each row execute function public.set_updated_at();
create trigger cash_sessions_set_updated_at before update on public.cash_sessions
  for each row execute function public.set_updated_at();
create trigger operations_set_updated_at before update on public.operations
  for each row execute function public.set_updated_at();
create trigger promotions_set_updated_at before update on public.promotions
  for each row execute function public.set_updated_at();
create trigger store_integrations_set_updated_at before update on public.store_integrations
  for each row execute function public.set_updated_at();

-- ===== supabase/migrations/20261228000300_security_rls.sql =====
-- APP RESTAURANTE — Seguridad: helpers, guardas anti-escalada, RLS y grants.
-- Proyecto Supabase NUEVO Y VACÍO. Denegación por defecto: RLS habilitado en
-- TODAS las tablas y ninguna política para anon (sin lectura pública).
-- Las funciones helper son security definer con search_path fijo; al no usar
-- FORCE ROW LEVEL SECURITY, leen las tablas de membresía sin recursión de RLS.

-- Helpers ---------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins where user_id = auth.uid()
  );
$$;

create or replace function public.is_store_member(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_admin() or exists (
    select 1
    from public.store_members m
    join public.stores s on s.id = m.store_id
    where m.store_id = p_store_id
      and m.user_id = auth.uid()
      and m.is_active
      and s.is_active
  );
$$;

create or replace function public.store_role(p_store_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.store_members m
  where m.store_id = p_store_id
    and m.user_id = auth.uid()
    and m.is_active;
$$;

-- RBAC + ABAC: la denegación explícita prevalece sobre grant, perfil y rol.
create or replace function public.has_store_permission(p_store_id uuid, p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_member public.store_members%rowtype;
begin
  if auth.uid() is null then
    return false;
  end if;
  if public.is_platform_admin() then
    return true;
  end if;

  select m.* into v_member
  from public.store_members m
  join public.stores s on s.id = m.store_id
  where m.store_id = p_store_id
    and m.user_id = auth.uid()
    and m.is_active
    and s.is_active;
  if not found then
    return false;
  end if;

  if exists (
    select 1 from public.store_member_permissions
    where store_id = p_store_id and user_id = auth.uid()
      and permission_key = p_permission and effect = 'deny'
  ) then
    return false;
  end if;

  if exists (
    select 1 from public.store_member_permissions
    where store_id = p_store_id and user_id = auth.uid()
      and permission_key = p_permission and effect = 'grant'
  ) then
    return true;
  end if;

  if exists (
    select 1 from public.profile_permissions
    where permission_key = p_permission
      and profile_key = any (v_member.profiles)
  ) then
    return true;
  end if;

  return exists (
    select 1 from public.role_permissions
    where role = v_member.role and permission_key = p_permission
  );
end;
$$;

create or replace function public.store_module_activated(p_store_id uuid, p_module_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_admin() or exists (
    select 1 from public.store_modules
    where store_id = p_store_id and module_key = p_module_key and activated
  );
$$;

-- Guarda anti-escalada en membresías ------------------------------------------
-- Nadie eleva sus propios privilegios; admin no nombra admins ni modifica
-- owners/admins; staff no gestiona personal; siempre queda al menos un owner.
-- auth.uid() nulo = SQL Editor / service_role (operación de plataforma).
create or replace function public.guard_store_member_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_owners integer;
begin
  if auth.uid() is null or public.is_platform_admin() then
    return coalesce(new, old);
  end if;

  -- Bootstrap: crear la primera membresía owner de una tienda nueva
  -- (flujo de create_store_with_owner).
  if tg_op = 'INSERT' and new.user_id = auth.uid() and new.role = 'owner'
     and not exists (select 1 from public.store_members where store_id = new.store_id) then
    return new;
  end if;

  v_actor_role := public.store_role(coalesce(new.store_id, old.store_id));
  if v_actor_role is null
     or not public.has_store_permission(coalesce(new.store_id, old.store_id), 'staff.write') then
    raise exception 'Sin permiso para gestionar el personal de este establecimiento.';
  end if;
  if v_actor_role = 'staff' then
    raise exception 'El personal staff no gestiona membresías.';
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.user_id = auth.uid() then
    raise exception 'Nadie puede modificar su propia membresía.';
  end if;
  if tg_op = 'INSERT' and new.user_id = auth.uid() then
    raise exception 'Nadie puede asignarse una membresía a sí mismo.';
  end if;

  if v_actor_role = 'admin' then
    if tg_op in ('UPDATE', 'DELETE') and old.role in ('admin', 'owner') then
      raise exception 'Un admin no puede modificar a owners ni a otros admins.';
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.role in ('admin', 'owner') then
      raise exception 'Un admin no puede nombrar admins ni owners.';
    end if;
  end if;

  -- Nunca dejar la tienda sin owner activo.
  if tg_op = 'DELETE' and old.role = 'owner' and old.is_active then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and old.is_active
     and (new.role <> 'owner' or not new.is_active) then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

create trigger store_members_guard
  before insert or update or delete on public.store_members
  for each row execute function public.guard_store_member_change();

-- Guarda en excepciones de permisos individuales ------------------------------
create or replace function public.guard_member_permission_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid := coalesce(new.store_id, old.store_id);
  v_target_user uuid := coalesce(new.user_id, old.user_id);
  v_actor_role text;
  v_target_role text;
begin
  if auth.uid() is null or public.is_platform_admin() then
    return coalesce(new, old);
  end if;
  if v_target_user = auth.uid() then
    raise exception 'Nadie puede asignarse permisos a sí mismo.';
  end if;
  v_actor_role := public.store_role(v_store_id);
  if v_actor_role is null or v_actor_role = 'staff'
     or not public.has_store_permission(v_store_id, 'staff.write') then
    raise exception 'Sin permiso para modificar permisos del personal.';
  end if;
  select role into v_target_role from public.store_members
   where store_id = v_store_id and user_id = v_target_user;
  if v_actor_role = 'admin' and v_target_role in ('admin', 'owner') then
    raise exception 'Un admin no puede modificar permisos de owners ni de otros admins.';
  end if;
  -- Un admin solo concede permisos que él mismo tiene.
  if tg_op in ('INSERT', 'UPDATE') and new.effect = 'grant'
     and v_actor_role = 'admin'
     and not public.has_store_permission(v_store_id, new.permission_key) then
    raise exception 'No puedes conceder un permiso que tú no tienes.';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger store_member_permissions_guard
  before insert or update or delete on public.store_member_permissions
  for each row execute function public.guard_member_permission_change();

-- Contratar módulos es comercial (plataforma); activarlos es del owner. -------
create or replace function public.guard_store_module_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_platform_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma.';
  end if;
  if tg_op = 'UPDATE' and new.contracted is distinct from old.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma.';
  end if;
  return new;
end;
$$;

create trigger store_modules_guard
  before insert or update on public.store_modules
  for each row execute function public.guard_store_module_change();

-- Transiciones válidas de operaciones, también en UPDATE directo -------------
create or replace function public.guard_operation_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if not (
      (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
      (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida')) or
      (old.status = 'en_ejecucion' and new.status in ('finalizada', 'cancelada'))
    ) then
      raise exception 'Transición inválida: % → %.', old.status, new.status;
    end if;
  end if;
  if new.store_id is distinct from old.store_id then
    raise exception 'Una operación no puede cambiar de establecimiento.';
  end if;
  return new;
end;
$$;

create trigger operations_guard_transition
  before update on public.operations
  for each row execute function public.guard_operation_transition();

-- Historial automático de operaciones -----------------------------------------
create or replace function public.log_operation_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, created_by)
    values (new.store_id, new.id, null, new.status, new.payment_status, auth.uid());
  elsif new.status is distinct from old.status
     or new.payment_status is distinct from old.payment_status then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, created_by)
    values (new.store_id, new.id, old.status, new.status, new.payment_status, auth.uid());
  end if;
  return new;
end;
$$;

create trigger operations_log_history
  after insert or update on public.operations
  for each row execute function public.log_operation_history();

-- Auditoría genérica de entidades sensibles -----------------------------------
create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_entity_id uuid;
begin
  if tg_table_name = 'stores' then
    v_store_id := coalesce(new.id, old.id);
    v_entity_id := v_store_id;
  else
    v_store_id := coalesce(new.store_id, old.store_id);
    v_entity_id := coalesce(new.id, old.id);
  end if;
  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_store_id, auth.uid(), lower(tg_op), tg_table_name, v_entity_id,
          jsonb_build_object('table', tg_table_name, 'op', tg_op));
  return coalesce(new, old);
end;
$$;

create trigger stores_audit after insert or update or delete on public.stores
  for each row execute function public.log_audit();
create trigger products_audit after insert or update or delete on public.products
  for each row execute function public.log_audit();
create trigger cash_sessions_audit after insert or update or delete on public.cash_sessions
  for each row execute function public.log_audit();

-- RLS en todas las tablas ------------------------------------------------------
alter table public.platform_admins enable row level security;
alter table public.stores enable row level security;
alter table public.branches enable row level security;
alter table public.store_members enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profile_permissions enable row level security;
alter table public.store_member_permissions enable row level security;
alter table public.modules enable row level security;
alter table public.plans enable row level security;
alter table public.plan_modules enable row level security;
alter table public.store_subscriptions enable row level security;
alter table public.store_modules enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.inventory_stock enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.customers enable row level security;
alter table public.loyalty_cards enable row level security;
alter table public.loyalty_ledger enable row level security;
alter table public.suppliers enable row level security;
alter table public.restaurant_tables enable row level security;
alter table public.cash_sessions enable row level security;
alter table public.cash_movements enable row level security;
alter table public.operations enable row level security;
alter table public.operation_items enable row level security;
alter table public.operation_history enable row level security;
alter table public.payments enable row level security;
alter table public.promotions enable row level security;
alter table public.audit_log enable row level security;
alter table public.store_integrations enable row level security;

-- Políticas: catálogos (lectura autenticada, escritura solo plataforma) -------
create policy permissions_select on public.permissions
  for select to authenticated using (true);
create policy permissions_write on public.permissions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy role_permissions_select on public.role_permissions
  for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy profile_permissions_select on public.profile_permissions
  for select to authenticated using (true);
create policy profile_permissions_write on public.profile_permissions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy modules_select on public.modules
  for select to authenticated using (true);
create policy modules_write on public.modules
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy plans_select on public.plans
  for select to authenticated using (true);
create policy plans_write on public.plans
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy plan_modules_select on public.plan_modules
  for select to authenticated using (true);
create policy plan_modules_write on public.plan_modules
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy platform_admins_select on public.platform_admins
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
create policy platform_admins_write on public.platform_admins
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Tienda y estructura ----------------------------------------------------------
create policy stores_select on public.stores
  for select to authenticated using (public.is_store_member(id));
-- Sin política de INSERT: las tiendas nacen por create_store_with_owner (RPC).
create policy stores_update on public.stores
  for update to authenticated
  using (public.has_store_permission(id, 'settings.write'))
  with check (public.has_store_permission(id, 'settings.write'));
create policy stores_delete on public.stores
  for delete to authenticated using (public.is_platform_admin());

create policy branches_select on public.branches
  for select to authenticated using (public.is_store_member(store_id));
create policy branches_write on public.branches
  for all to authenticated
  using (public.has_store_permission(store_id, 'settings.write'))
  with check (public.has_store_permission(store_id, 'settings.write'));

create policy store_members_select on public.store_members
  for select to authenticated using (public.is_store_member(store_id));
create policy store_members_write on public.store_members
  for all to authenticated
  using (public.has_store_permission(store_id, 'staff.write'))
  with check (public.has_store_permission(store_id, 'staff.write'));

create policy store_member_permissions_select on public.store_member_permissions
  for select to authenticated using (public.is_store_member(store_id));
create policy store_member_permissions_write on public.store_member_permissions
  for all to authenticated
  using (public.has_store_permission(store_id, 'staff.write'))
  with check (public.has_store_permission(store_id, 'staff.write'));

create policy store_subscriptions_select on public.store_subscriptions
  for select to authenticated using (public.is_store_member(store_id));
create policy store_subscriptions_write on public.store_subscriptions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy store_modules_select on public.store_modules
  for select to authenticated using (public.is_store_member(store_id));
create policy store_modules_write on public.store_modules
  for all to authenticated
  using (public.has_store_permission(store_id, 'modules.write'))
  with check (public.has_store_permission(store_id, 'modules.write'));

-- Datos del negocio por permiso ------------------------------------------------
create policy categories_select on public.categories
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy categories_write on public.categories
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

create policy products_select on public.products
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy products_write on public.products
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

create policy product_variants_select on public.product_variants
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy product_variants_write on public.product_variants
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

-- Inventario: lectura por permiso; escritura solo vía RPC transaccionales.
create policy inventory_stock_select on public.inventory_stock
  for select to authenticated using (public.has_store_permission(store_id, 'inventory.read'));
create policy inventory_movements_select on public.inventory_movements
  for select to authenticated using (public.has_store_permission(store_id, 'inventory.read'));

create policy customers_select on public.customers
  for select to authenticated using (public.has_store_permission(store_id, 'customers.read'));
create policy customers_write on public.customers
  for all to authenticated
  using (public.has_store_permission(store_id, 'customers.write'))
  with check (public.has_store_permission(store_id, 'customers.write'));

create policy loyalty_cards_select on public.loyalty_cards
  for select to authenticated using (public.has_store_permission(store_id, 'customers.read'));
create policy loyalty_cards_write on public.loyalty_cards
  for all to authenticated
  using (public.has_store_permission(store_id, 'customers.write'))
  with check (public.has_store_permission(store_id, 'customers.write'));
create policy loyalty_ledger_select on public.loyalty_ledger
  for select to authenticated using (public.has_store_permission(store_id, 'customers.read'));

create policy suppliers_select on public.suppliers
  for select to authenticated using (public.has_store_permission(store_id, 'suppliers.read'));
create policy suppliers_write on public.suppliers
  for all to authenticated
  using (public.has_store_permission(store_id, 'suppliers.write'))
  with check (public.has_store_permission(store_id, 'suppliers.write'));

create policy restaurant_tables_select on public.restaurant_tables
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
create policy restaurant_tables_write on public.restaurant_tables
  for all to authenticated
  using (public.has_store_permission(store_id, 'settings.write'))
  with check (public.has_store_permission(store_id, 'settings.write'));

create policy cash_sessions_select on public.cash_sessions
  for select to authenticated using (public.has_store_permission(store_id, 'cash.read'));
create policy cash_sessions_write on public.cash_sessions
  for all to authenticated
  using (public.has_store_permission(store_id, 'cash.write'))
  with check (public.has_store_permission(store_id, 'cash.write'));

create policy cash_movements_select on public.cash_movements
  for select to authenticated using (public.has_store_permission(store_id, 'cash.read'));
create policy cash_movements_insert on public.cash_movements
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'cash.write'));
-- Sin UPDATE/DELETE: los movimientos de caja son append-only.

create policy operations_select on public.operations
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
create policy operations_insert on public.operations
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'operations.write'));
create policy operations_update on public.operations
  for update to authenticated
  using (public.has_store_permission(store_id, 'operations.write'))
  with check (public.has_store_permission(store_id, 'operations.write'));
-- Sin DELETE: cancelar es un estado, no un borrado.

create policy operation_items_select on public.operation_items
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
create policy operation_items_insert on public.operation_items
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'operations.write'));

create policy operation_history_select on public.operation_history
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
-- Historial append-only, escrito por trigger.

create policy payments_select on public.payments
  for select to authenticated
  using (public.has_store_permission(store_id, 'sales.read')
         or public.has_store_permission(store_id, 'operations.read'));
create policy payments_insert on public.payments
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'sales.write'));
-- Sin UPDATE/DELETE directos: reembolsos vía cancel_operation.

create policy promotions_select on public.promotions
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy promotions_write on public.promotions
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

create policy audit_log_select on public.audit_log
  for select to authenticated
  using (public.is_platform_admin()
         or (store_id is not null and public.store_role(store_id) in ('owner', 'admin')));
-- Auditoría append-only, escrita por triggers/RPC.

create policy store_integrations_select on public.store_integrations
  for select to authenticated
  using (public.store_role(store_id) in ('owner', 'admin')
         or public.is_platform_admin());
create policy store_integrations_write on public.store_integrations
  for all to authenticated
  using (public.has_store_permission(store_id, 'settings.write'))
  with check (public.has_store_permission(store_id, 'settings.write'));

-- Grants mínimos ---------------------------------------------------------------
-- anon: nada. authenticated: lo que RLS filtra. service_role (solo servidor)
-- conserva su acceso por diseño de Supabase; nunca va en el frontend.
revoke all on all tables in schema public from public, anon;
revoke all on all sequences in schema public from public, anon, authenticated;

grant select, insert, update, delete on
  public.platform_admins, public.stores, public.branches, public.store_members,
  public.permissions, public.role_permissions, public.profile_permissions,
  public.store_member_permissions, public.modules, public.plans,
  public.plan_modules, public.store_subscriptions, public.store_modules,
  public.categories, public.products, public.product_variants,
  public.customers, public.loyalty_cards, public.suppliers,
  public.restaurant_tables, public.cash_sessions, public.promotions,
  public.store_integrations
to authenticated;

grant select, insert, update on public.operations to authenticated;
grant select, insert on
  public.operation_items, public.payments, public.cash_movements
to authenticated;
grant select on
  public.inventory_stock, public.inventory_movements, public.loyalty_ledger,
  public.operation_history, public.audit_log
to authenticated;

revoke execute on function public.is_platform_admin() from public, anon;
revoke execute on function public.is_store_member(uuid) from public, anon;
revoke execute on function public.store_role(uuid) from public, anon;
revoke execute on function public.has_store_permission(uuid, text) from public, anon;
revoke execute on function public.store_module_activated(uuid, text) from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.is_store_member(uuid) to authenticated;
grant execute on function public.store_role(uuid) to authenticated;
grant execute on function public.has_store_permission(uuid, text) to authenticated;
grant execute on function public.store_module_activated(uuid, text) to authenticated;

-- ===== supabase/migrations/20261228000400_rpc.sql =====
-- APP RESTAURANTE — RPC transaccionales.
-- Proyecto Supabase NUEVO Y VACÍO. Todas validan membresía/permiso del actor
-- (auth.uid()), son security definer con search_path fijo y devuelven errores
-- claros en español. La atomicidad la da la transacción de cada llamada.

-- Crear establecimiento con su owner, sucursal principal y plan de prueba ----
create or replace function public.create_store_with_owner(
  p_name text,
  p_slug text,
  p_sector text default 'restaurante',
  p_accent_color text default null,
  p_municipality text default null,
  p_state text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_plan_id text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear un establecimiento.';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre del establecimiento es obligatorio.';
  end if;

  begin
    insert into public.stores (slug, name, accent_color, sector, municipality, state)
    values (lower(trim(p_slug)), trim(p_name), p_accent_color,
            coalesce(nullif(trim(p_sector), ''), 'restaurante'), p_municipality, p_state)
    returning id into v_store_id;
  exception when unique_violation then
    raise exception 'Ese identificador (slug) ya está en uso; elige otro.';
  end;

  insert into public.branches (store_id, name) values (v_store_id, 'Principal');
  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, auth.uid(), 'owner');

  select id into v_plan_id from public.plans
   where id = 'basico' and is_active;
  if v_plan_id is not null then
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end)
    values (v_store_id, v_plan_id, 'trial', now(), now() + interval '30 days');
    insert into public.store_modules (store_id, module_key, contracted, activated)
    select v_store_id, module_key, false, true
      from public.plan_modules where plan_id = v_plan_id;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id)
  values (v_store_id, auth.uid(), 'create_store', 'stores', v_store_id);
  return v_store_id;
end;
$$;

-- Ajuste de inventario ---------------------------------------------------------
create or replace function public.adjust_inventory(
  p_store_id uuid,
  p_branch_id uuid,
  p_product_id uuid,
  p_quantity_delta numeric,
  p_reason text default ''
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock numeric;
  v_new numeric;
begin
  if not public.has_store_permission(p_store_id, 'inventory.adjust') then
    raise exception 'Sin permiso para ajustar el inventario.';
  end if;
  if p_quantity_delta is null or p_quantity_delta = 0 then
    raise exception 'El ajuste debe ser distinto de cero.';
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if not exists (select 1 from public.products
                  where id = p_product_id and store_id = p_store_id and is_active) then
    raise exception 'El producto no pertenece a este establecimiento.';
  end if;

  insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
  values (p_store_id, p_branch_id, p_product_id, 0)
  on conflict (branch_id, product_id) do nothing;

  select quantity into v_stock from public.inventory_stock
   where branch_id = p_branch_id and product_id = p_product_id
   for update;
  v_new := v_stock + p_quantity_delta;
  if v_new < 0 then
    raise exception 'El ajuste dejaría el inventario en negativo (actual: %).', v_stock;
  end if;

  update public.inventory_stock set quantity = v_new
   where branch_id = p_branch_id and product_id = p_product_id;
  insert into public.inventory_movements
    (store_id, branch_id, product_id, movement_type, quantity_delta,
     stock_after, reason, created_by)
  values (p_store_id, p_branch_id, p_product_id, 'ajuste', p_quantity_delta,
          v_new, coalesce(p_reason, ''), auth.uid());
  return v_new;
end;
$$;

-- Confirmar venta (POS): atómica e idempotente --------------------------------
-- p_items: [{"product_id": uuid, "quantity": n}, ...] — los precios se leen
-- de la base, nunca del cliente. Cobro en efectivo exige caja abierta.
create or replace function public.confirm_sale(
  p_store_id uuid,
  p_branch_id uuid,
  p_items jsonb,
  p_discount numeric default 0,
  p_payment_method text default 'efectivo',
  p_idempotency_key text default null,
  p_customer_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.operations%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty numeric;
  v_stock numeric;
  v_subtotal numeric(12,2) := 0;
  v_tax_rate numeric;
  v_tax numeric(12,2);
  v_total numeric(12,2);
  v_operation_id uuid;
  v_folio text;
  v_cash_session uuid;
  v_card public.loyalty_cards%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar ventas.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta debe incluir al menos un producto.';
  end if;
  if coalesce(p_discount, 0) < 0 then
    raise exception 'El descuento no puede ser negativo.';
  end if;
  if p_payment_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Método de pago no válido: %.', p_payment_method;
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_customer_id is not null and not exists (
       select 1 from public.customers
        where id = p_customer_id and store_id = p_store_id and is_active) then
    raise exception 'El cliente no pertenece a este establecimiento.';
  end if;

  -- Idempotencia: repetir la misma llave devuelve la venta ya registrada.
  if p_idempotency_key is not null then
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
  end if;

  if p_payment_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = p_branch_id and store_id = p_store_id and status = 'abierta';
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  -- Validar productos/stock y calcular subtotal con precios de la base.
  -- Bloqueo en orden de product_id para evitar interbloqueos entre ventas.
  for v_item in
    select value from jsonb_array_elements(p_items)
    order by value ->> 'product_id'
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    if v_product.track_inventory then
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (p_store_id, p_branch_id, v_product.id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = p_branch_id and product_id = v_product.id
       for update;
      if v_stock < v_qty then
        raise exception 'Inventario insuficiente de "%": hay % y se piden %.',
          v_product.name, v_stock, v_qty;
      end if;
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_product.price, 2);
  end loop;

  if p_discount > v_subtotal then
    raise exception 'El descuento no puede superar el subtotal.';
  end if;
  select tax_rate into v_tax_rate from public.stores where id = p_store_id;
  v_tax := round((v_subtotal - p_discount) * coalesce(v_tax_rate, 0), 2);
  v_total := v_subtotal - p_discount + v_tax;
  v_folio := 'V-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel, status,
       payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (p_store_id, p_branch_id, p_customer_id, 'venta', 'mostrador',
       'finalizada', 'pagada', v_subtotal, p_discount, v_tax, v_total,
       v_folio, p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    -- Carrera con la misma llave de idempotencia: devolver la venta ganadora.
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
    raise;
  end;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity, unit_price, line_total)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_product.price, round(v_qty * v_product.price, 2));
    if v_product.track_inventory then
      update public.inventory_stock
         set quantity = quantity - v_qty
       where branch_id = p_branch_id and product_id = v_product.id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (p_store_id, p_branch_id, v_product.id, v_operation_id, 'venta',
              -v_qty, v_stock, 'Venta ' || v_folio, auth.uid());
    end if;
  end loop;

  insert into public.payments (store_id, operation_id, method, amount, received_by)
  values (p_store_id, v_operation_id, p_payment_method, v_total, auth.uid());

  if p_payment_method = 'efectivo' and v_total > 0 then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
    values (p_store_id, v_cash_session, v_operation_id, 'venta_efectivo',
            v_total, 'Venta ' || v_folio, auth.uid());
  end if;

  -- Sello de lealtad si la venta tiene cliente con tarjeta activa.
  if p_customer_id is not null then
    select * into v_card from public.loyalty_cards
     where customer_id = p_customer_id and store_id = p_store_id and is_active
     for update;
    if found then
      update public.loyalty_cards set stamps = stamps + 1 where id = v_card.id;
      insert into public.loyalty_ledger
        (store_id, customer_id, operation_id, delta, reason, created_by)
      values (p_store_id, p_customer_id, v_operation_id, 1,
              'Sello por venta ' || v_folio, auth.uid());
    end if;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'confirm_sale', 'operations', v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_total));

  return jsonb_build_object('operation_id', v_operation_id, 'folio', v_folio,
                            'total', v_total, 'idempotent_replay', false);
end;
$$;

-- Cancelar operación: revierte inventario/pago/caja si era venta -------------
create or replace function public.cancel_operation(
  p_operation_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_item record;
  v_stock numeric;
  v_cash_session uuid;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'venta' then
    if not public.has_store_permission(v_op.store_id, 'sales.cancel') then
      raise exception 'Sin permiso para cancelar ventas.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para cancelar operaciones.';
  end if;

  if v_op.status = 'cancelada' then
    return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status in ('rechazada', 'vencida') then
    raise exception 'Una operación % ya no se puede cancelar.', v_op.status;
  end if;
  -- Una venta finalizada sí se cancela (con reversión); el resto sigue la
  -- máquina de estados (finalizada no-venta no se cancela).
  if v_op.status = 'finalizada' and v_op.operation_type <> 'venta' then
    raise exception 'Una operación finalizada ya no se puede cancelar.';
  end if;

  if v_op.operation_type = 'venta' then
    for v_item in
      select oi.product_id, oi.quantity
        from public.operation_items oi
        join public.products p on p.id = oi.product_id
       where oi.operation_id = v_op.id and p.track_inventory
    loop
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_item.quantity
       where branch_id = v_op.branch_id and product_id = v_item.product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, v_op.id,
              'cancelacion_venta', v_item.quantity, v_stock,
              coalesce(nullif(p_reason, ''), 'Cancelación de venta'), auth.uid());
    end loop;

    update public.payments set status = 'reembolsado'
     where operation_id = v_op.id and status = 'completado';

    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta';
    if v_cash_session is not null and v_op.total > 0 and exists (
         select 1 from public.cash_movements
          where operation_id = v_op.id and movement_type = 'venta_efectivo') then
      insert into public.cash_movements
        (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
      values (v_op.store_id, v_cash_session, v_op.id, 'reembolso', v_op.total,
              coalesce(nullif(p_reason, ''), 'Reembolso por cancelación'), auth.uid());
    end if;
  end if;

  -- El trigger de transiciones no permite finalizada→cancelada en general;
  -- la cancelación de venta es la excepción controlada de esta RPC.
  perform set_config('app.allow_sale_cancel', 'on', true);
  update public.operations
     set status = 'cancelada',
         payment_status = case when payment_status = 'pagada'
                               then 'reembolsada' else payment_status end,
         notes = case when coalesce(p_reason, '') <> ''
                      then notes || ' [Cancelada: ' || p_reason || ']' else notes end
   where id = v_op.id;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_op.store_id, auth.uid(), 'cancel_operation', 'operations', v_op.id,
          jsonb_build_object('reason', coalesce(p_reason, '')));

  return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- Transición de operación (motor transversal) ----------------------------------
create or replace function public.transition_operation(
  p_operation_id uuid,
  p_new_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para modificar operaciones.';
  end if;
  if p_new_status = 'cancelada' then
    raise exception 'Para cancelar usa cancel_operation, que revierte efectos.';
  end if;
  -- La validez de la transición la impone el trigger guard_operation_transition.
  update public.operations set status = p_new_status where id = v_op.id;
  if coalesce(p_note, '') <> '' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, note, created_by)
    values (v_op.store_id, v_op.id, v_op.status, p_new_status,
            v_op.payment_status, p_note, auth.uid());
  end if;
  return jsonb_build_object('operation_id', v_op.id, 'status', p_new_status);
end;
$$;

-- Cierre de caja con corte calculado -------------------------------------------
create or replace function public.close_cash_session(
  p_session_id uuid,
  p_counted_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_expected numeric(12,2);
begin
  select * into v_session from public.cash_sessions where id = p_session_id for update;
  if not found then
    raise exception 'La sesión de caja no existe.';
  end if;
  if not public.has_store_permission(v_session.store_id, 'cash.write') then
    raise exception 'Sin permiso para operar la caja.';
  end if;
  if v_session.status <> 'abierta' then
    raise exception 'Esta caja ya está cerrada.';
  end if;
  if p_counted_amount is null or p_counted_amount < 0 then
    raise exception 'El monto contado no puede ser negativo.';
  end if;

  select v_session.opening_amount + coalesce(sum(
           case when movement_type in ('entrada', 'venta_efectivo') then amount
                else -amount end), 0)
    into v_expected
    from public.cash_movements where session_id = p_session_id;

  update public.cash_sessions
     set status = 'cerrada', closed_by = auth.uid(), closed_at = now(),
         counted_amount = p_counted_amount, expected_amount = v_expected,
         difference = p_counted_amount - v_expected
   where id = p_session_id;

  return jsonb_build_object('session_id', p_session_id,
                            'expected_amount', v_expected,
                            'counted_amount', p_counted_amount,
                            'difference', p_counted_amount - v_expected);
end;
$$;

-- La cancelación de una venta finalizada es excepción controlada de la RPC:
-- se ajusta la guarda para permitirla solo con la bandera de sesión activa.
create or replace function public.guard_operation_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if old.status = 'finalizada' and new.status = 'cancelada'
       and old.operation_type = 'venta'
       and coalesce(current_setting('app.allow_sale_cancel', true), '') = 'on' then
      return new;
    end if;
    if not (
      (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
      (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida')) or
      (old.status = 'en_ejecucion' and new.status in ('finalizada', 'cancelada'))
    ) then
      raise exception 'Transición inválida: % → %.', old.status, new.status;
    end if;
  end if;
  if new.store_id is distinct from old.store_id then
    raise exception 'Una operación no puede cambiar de establecimiento.';
  end if;
  return new;
end;
$$;

-- Grants de ejecución: solo usuarios autenticados ------------------------------
revoke execute on function public.create_store_with_owner(text, text, text, text, text, text) from public, anon;
revoke execute on function public.adjust_inventory(uuid, uuid, uuid, numeric, text) from public, anon;
revoke execute on function public.confirm_sale(uuid, uuid, jsonb, numeric, text, text, uuid) from public, anon;
revoke execute on function public.cancel_operation(uuid, text) from public, anon;
revoke execute on function public.transition_operation(uuid, text, text) from public, anon;
revoke execute on function public.close_cash_session(uuid, numeric) from public, anon;
grant execute on function public.create_store_with_owner(text, text, text, text, text, text) to authenticated;
grant execute on function public.adjust_inventory(uuid, uuid, uuid, numeric, text) to authenticated;
grant execute on function public.confirm_sale(uuid, uuid, jsonb, numeric, text, text, uuid) to authenticated;
grant execute on function public.cancel_operation(uuid, text) to authenticated;
grant execute on function public.transition_operation(uuid, text, text) to authenticated;
grant execute on function public.close_cash_session(uuid, numeric) to authenticated;

-- ===== supabase/migrations/20261228000500_seed_catalogs.sql =====
-- APP RESTAURANTE — Semilla de catálogos (sin negocios ni usuarios reales).
-- Precios de planes: referencia de diseño, no son cobros ni oferta vigente.

insert into public.permissions (key, description, module_key) values
  ('dashboard.read',    'Ver indicadores del dashboard',        'dashboard'),
  ('products.read',     'Ver productos y categorías',           'productos'),
  ('products.write',    'Crear y editar productos',             'productos'),
  ('inventory.read',    'Ver existencias y movimientos',        'inventario'),
  ('inventory.adjust',  'Ajustar inventario',                   'inventario'),
  ('sales.read',        'Ver ventas e historial',               'ventas'),
  ('sales.write',       'Registrar ventas en POS',              'ventas'),
  ('sales.cancel',      'Cancelar ventas',                      'ventas'),
  ('customers.read',    'Ver clientes y lealtad',               'clientes'),
  ('customers.write',   'Crear y editar clientes',              'clientes'),
  ('suppliers.read',    'Ver proveedores',                      'proveedores'),
  ('suppliers.write',   'Crear y editar proveedores',           'proveedores'),
  ('cash.read',         'Ver caja y cortes',                    'caja'),
  ('cash.write',        'Operar caja (abrir, mover, cerrar)',   'caja'),
  ('reports.read',      'Ver reportes y exportaciones',         'reportes'),
  ('staff.read',        'Ver personal y permisos',              'personal'),
  ('staff.write',       'Gestionar personal y permisos',        'personal'),
  ('settings.write',    'Editar configuración y sucursales',    'configuracion'),
  ('modules.write',     'Activar o desactivar módulos',         'configuracion'),
  ('operations.read',   'Ver pedidos y operaciones',            'gastronomia'),
  ('operations.write',  'Crear y mover operaciones',            'gastronomia'),
  ('kitchen.read',      'Ver comandas de cocina',               'gastronomia'),
  ('plans.read',        'Ver plan y módulos contratados',       'configuracion')
on conflict (key) do nothing;

-- Owner: todo. Admin: todo menos modules.write. Staff: operación diaria.
insert into public.role_permissions (role, permission_key)
select 'owner', key from public.permissions
on conflict do nothing;

insert into public.role_permissions (role, permission_key)
select 'admin', key from public.permissions where key <> 'modules.write'
on conflict do nothing;

insert into public.role_permissions (role, permission_key) values
  ('staff', 'dashboard.read'), ('staff', 'products.read'),
  ('staff', 'inventory.read'), ('staff', 'sales.read'),
  ('staff', 'sales.write'),    ('staff', 'customers.read'),
  ('staff', 'customers.write'),('staff', 'cash.read'),
  ('staff', 'operations.read'),('staff', 'operations.write'),
  ('staff', 'kitchen.read')
on conflict do nothing;

-- Perfiles combinables (se suman al rol; el deny individual sigue prevaleciendo).
insert into public.profile_permissions (profile_key, permission_key) values
  ('cajero',     'cash.write'),      ('cajero',     'sales.cancel'),
  ('cocina',     'kitchen.read'),    ('cocina',     'operations.write'),
  ('inventario', 'inventory.adjust'),('inventario', 'products.write'),
  ('inventario', 'suppliers.read'),
  ('reportes',   'reports.read')
on conflict do nothing;

insert into public.modules (key, name, description, sector) values
  ('dashboard',   'Dashboard',              'Indicadores y actividad reciente',        'nucleo'),
  ('productos',   'Productos y servicios',  'Catálogo, categorías, precios y costos',  'nucleo'),
  ('inventario',  'Inventario',             'Existencias, movimientos y alertas',      'nucleo'),
  ('ventas',      'Ventas y POS',           'Punto de venta, tickets e historial',     'nucleo'),
  ('clientes',    'Clientes',               'Directorio, historial y lealtad',         'nucleo'),
  ('proveedores', 'Proveedores',            'Directorio y condiciones',                'nucleo'),
  ('caja',        'Caja',                   'Apertura, cierre y cortes',               'nucleo'),
  ('reportes',    'Reportes',               'Ventas por periodo y exportaciones',      'nucleo'),
  ('personal',    'Personal y permisos',    'Membresías, perfiles y permisos',         'nucleo'),
  ('gastronomia', 'Gastronomía',            'Menú, pedidos, comandas/cocina y mesas',  'gastronomia'),
  ('agenda',      'Agenda y citas',         'Servicios, salud y belleza',              'servicios'),
  ('alojamiento', 'Alojamiento',            'Habitaciones y reservaciones',            'alojamiento')
on conflict (key) do nothing;

insert into public.plans (id, name, price_monthly_mxn, limits) values
  ('basico',  'Básico',  149, '{"branches": 1, "users": 3,  "products": 200}'::jsonb),
  ('negocio', 'Negocio', 349, '{"branches": 3, "users": 15, "products": null}'::jsonb),
  ('pro',     'Pro',     699, '{"branches": null, "users": null, "products": null}'::jsonb)
on conflict (id) do nothing;

insert into public.plan_modules (plan_id, module_key) values
  ('basico', 'dashboard'), ('basico', 'productos'), ('basico', 'ventas'),
  ('basico', 'clientes'),  ('basico', 'caja'),
  ('negocio', 'dashboard'), ('negocio', 'productos'), ('negocio', 'inventario'),
  ('negocio', 'ventas'), ('negocio', 'clientes'), ('negocio', 'proveedores'),
  ('negocio', 'caja'), ('negocio', 'reportes'), ('negocio', 'personal'),
  ('negocio', 'gastronomia')
on conflict do nothing;

insert into public.plan_modules (plan_id, module_key)
select 'pro', key from public.modules
on conflict do nothing;

-- ===== supabase/migrations/20261228000600_fix_audit_store_delete.sql =====
-- Corrección: al borrar una tienda, el trigger de auditoría intentaba
-- insertar el registro con el store_id ya eliminado y violaba la FK.
-- En ese caso el registro de auditoría queda sin tienda (store_id null).
create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_entity_id uuid;
begin
  if tg_table_name = 'stores' then
    v_entity_id := coalesce(new.id, old.id);
    v_store_id := case when tg_op = 'DELETE' then null else v_entity_id end;
  else
    v_store_id := coalesce(new.store_id, old.store_id);
    v_entity_id := coalesce(new.id, old.id);
  end if;
  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_store_id, auth.uid(), lower(tg_op), tg_table_name, v_entity_id,
          jsonb_build_object('table', tg_table_name, 'op', tg_op));
  return coalesce(new, old);
end;
$$;

-- ===== supabase/migrations/20261228000700_marketplace_public.sql =====
-- APP RESTAURANTE — Marketplace público (capa de descubrimiento municipal).
--
-- Qué se expone y por qué es seguro:
-- * La visibilidad es OPT-IN: is_public nace en false y solo el negocio
--   (permiso settings.write, política stores_update existente) puede activarla.
-- * anon NO recibe acceso a ninguna tabla base (sigue revocado desde
--   20261228000300). Solo puede leer las VISTAS marketplace_* de abajo, que
--   seleccionan únicamente columnas públicas y filtran por is_public + is_active.
--   Las vistas se ejecutan con los privilegios de su dueño, por eso el filtro
--   y la lista de columnas de cada vista SON el límite de seguridad: no agregar
--   columnas internas (costos, sku, stock, teléfono, impuestos, etc.).
-- * Nunca se exponen: clientes, ventas/operaciones, pagos, inventario exacto,
--   costos, personal/membresías, suscripciones, configuración ni auditoría.
-- * Productos: solo disponibles y activos de tiendas públicas (sin stock).
-- * Promociones: solo activas y vigentes en el momento de la consulta.
-- * Sucursales: nombre y dirección de tiendas públicas (el negocio acepta al
--   activar su visibilidad; es su dirección comercial de atención al público).
-- * La geografía (municipio/localidad) es solo para descubrir negocios;
--   no otorga acceso a ningún dato interno.

alter table public.stores
  add column if not exists public_description text not null default ''
    check (length(public_description) <= 280),
  add column if not exists locality text
    check (locality is null or length(trim(locality)) between 1 and 120),
  add column if not exists is_public boolean not null default false,
  add column if not exists is_open boolean not null default false;

comment on column public.stores.is_public is
  'Opt-in del negocio: visible en el marketplace público. Por defecto false.';
comment on column public.stores.is_open is
  'Abierto/cerrado controlado por el negocio para el marketplace.';
comment on column public.stores.public_description is
  'Descripción breve que el negocio muestra a clientes en el marketplace.';

create index if not exists stores_marketplace_idx
  on public.stores (is_public, is_open, municipality)
  where is_public;

-- Vistas públicas curadas -----------------------------------------------------

create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open
from public.stores s
where s.is_public and s.is_active;

create or replace view public.marketplace_branches as
select
  b.id,
  b.store_id,
  b.name,
  b.address
from public.branches b
join public.stores s on s.id = b.store_id
where s.is_public and s.is_active and b.is_active;

create or replace view public.marketplace_categories as
select
  c.id,
  c.store_id,
  c.name,
  c.sort_order
from public.categories c
join public.stores s on s.id = c.store_id
where s.is_public and s.is_active and c.is_active;

create or replace view public.marketplace_products as
select
  p.id,
  p.store_id,
  p.category_id,
  p.name,
  p.description,
  p.kind,
  p.price,
  p.unit,
  p.image_url
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active and p.is_available;

create or replace view public.marketplace_promotions as
select
  pr.id,
  pr.store_id,
  pr.name,
  pr.description,
  pr.discount_type,
  pr.discount_value,
  pr.starts_at,
  pr.ends_at
from public.promotions pr
join public.stores s on s.id = pr.store_id
where s.is_public and s.is_active and pr.is_active
  and (pr.starts_at is null or pr.starts_at <= now())
  and (pr.ends_at is null or pr.ends_at >= now());

-- Solo lectura pública sobre las vistas; las tablas base siguen cerradas a anon.
revoke all on public.marketplace_stores, public.marketplace_branches,
  public.marketplace_categories, public.marketplace_products,
  public.marketplace_promotions from public;
grant select on public.marketplace_stores, public.marketplace_branches,
  public.marketplace_categories, public.marketplace_products,
  public.marketplace_promotions to anon, authenticated;

-- Alta pública de Panorama Café (primer negocio de validación).
-- Idempotente: si la tienda aún no existe (instalación desde cero), no hace
-- nada; si existe, la deja visible y abierta con sus datos públicos. Solo
-- rellena la descripción si está vacía, para no pisar textos del negocio.
update public.stores
set is_public = true,
    is_open = true,
    sector = 'cafeteria',
    municipality = 'San Agustín Loxicha',
    state = coalesce(state, 'Oaxaca'),
    public_description = case
      when trim(public_description) = ''
        then 'Café de especialidad y antojitos en San Agustín Loxicha.'
      else public_description
    end
where slug = 'panorama-cafe';

-- ===== supabase/migrations/20261228000800_public_requests.sql =====
-- APP RESTAURANTE — Bloque A: solicitudes públicas desde el marketplace.
--
-- Diseño y decisiones (seguridad primero):
-- * Opt-in por tienda: accepts_public_requests nace en false. Solo el negocio
--   (permiso settings.write / configuracion.editar, política stores_update
--   existente) puede activarlo y elegir métodos de pago. Panorama Café queda
--   activada de forma idempotente si existe, igual que en la migración 007.
-- * Métodos de pago: arreglo validado con check (solo efectivo / tarjeta /
--   transferencia, 1 a 3 valores). El defecto es SOLO efectivo: es el método
--   que todo negocio puede recibir sin terminal ni cuenta para transferencia;
--   habilitar tarjeta/transferencia es una decisión consciente del negocio.
--   "Tarjeta" significa terminal física del negocio y "transferencia" es
--   directa al negocio, que la verifica. En la app NO se cobra nada y jamás
--   se piden ni se guardan datos de tarjeta.
-- * anon sigue SIN acceso a tablas base (operations, customers, payments,
--   products, stores...). Solo lee las vistas marketplace_* y puede ejecutar
--   las dos RPC de este archivo, security definer con search_path fijo, que
--   validan todo en el servidor: tienda visible + abierta + acepta
--   solicitudes, sucursal activa de esa tienda, productos activos y
--   disponibles DE ESA tienda, precios SIEMPRE desde la base (cualquier
--   precio que mande el cliente se ignora), cantidades enteras acotadas,
--   método dentro de los aceptados e idempotencia por clave del cliente.
-- * La solicitud entra como operations tipo 'pedido', channel 'marketplace',
--   status 'solicitada', payment_status 'pendiente', SIN fila en payments y
--   SIN descontar inventario. Al confirmar, el negocio usa la transición
--   existente (transition_operation: solicitada → confirmada → en_ejecucion
--   → finalizada) y sigue el flujo de cocina; el pago se registra cuando el
--   negocio cobra de verdad, con el flujo append-only existente
--   (payments + payment_status), usando el método elegido como preselección.
--   El flujo actual de pedidos (internos y marketplace) NO descuenta
--   inventario al crear/confirmar/cobrar: solo confirm_sale (POS) lo hace.
--   El descuento para pedidos queda para un bloque posterior, sin romper
--   confirm_sale; mientras tanto la disponibilidad la controla el negocio
--   con products.is_available.
-- * Precios publicados = precio final al cliente: no se suma impuesto encima
--   (igual que el pedido interno actual, que guarda tax = 0). confirm_sale
--   del POS sí aplica stores.tax_rate; esa diferencia ya existía.
-- * Variantes de producto: el marketplace aún no las expone (la vista de
--   productos no las incluye), así que la RPC las RECHAZA en vez de fingirlas
--   o cobrar mal. Quedan para el bloque de gastronomía/catálogo.
-- * Antiabuso básico en Postgres: máximo 3 solicitudes por tienda+teléfono
--   y 60 por tienda en 15 minutos, serializado con bloqueo de la fila de la
--   tienda. Esto NO sustituye rate limiting de borde ni CAPTCHA si el
--   marketplace crece; es una primera barrera, no la única.
-- * Seguimiento: código uuid no adivinable por solicitud; la RPC de lectura
--   devuelve solo folio, estados, total, tienda, método elegido y fecha.
--   Nunca teléfono, nombre ni datos de otras solicitudes.

-- Configuración por tienda ----------------------------------------------------
alter table public.stores
  add column if not exists accepts_public_requests boolean not null default false,
  add column if not exists public_payment_methods text[] not null
    default array['efectivo']::text[]
    check (cardinality(public_payment_methods) between 1 and 3
           and public_payment_methods
               <@ array['efectivo', 'tarjeta', 'transferencia']::text[]);

comment on column public.stores.accepts_public_requests is
  'Opt-in del negocio: acepta solicitudes públicas desde el marketplace. Por defecto false.';
comment on column public.stores.public_payment_methods is
  'Métodos que el negocio acepta para solicitudes públicas: efectivo en el negocio, tarjeta en su terminal, transferencia directa verificada por el negocio. Sin cobro en la app.';

-- Campos de la solicitud en operations ----------------------------------------
alter table public.operations
  add column if not exists customer_phone text
    check (customer_phone is null or customer_phone ~ '^[0-9]{10}$'),
  add column if not exists requested_payment_method text
    check (requested_payment_method is null
           or requested_payment_method in ('efectivo', 'tarjeta', 'transferencia')),
  add column if not exists public_tracking_code uuid;

comment on column public.operations.customer_phone is
  'Teléfono de contacto (10 dígitos, México) de una solicitud pública. Solo lo ve el negocio dueño de la operación.';
comment on column public.operations.requested_payment_method is
  'Método elegido por el cliente en el marketplace; el pago real se registra después en payments cuando el negocio cobra.';
comment on column public.operations.public_tracking_code is
  'Código uuid no adivinable para seguimiento público de la solicitud. Solo solicitudes marketplace.';

create unique index if not exists operations_public_tracking_idx
  on public.operations (public_tracking_code)
  where public_tracking_code is not null;

-- Soporte del antiabuso (conteo reciente por tienda y teléfono).
create index if not exists operations_marketplace_recent_idx
  on public.operations (store_id, customer_phone, created_at desc)
  where channel = 'marketplace';

-- Vista pública: se agregan columnas AL FINAL para que create or replace
-- view sea compatible con la vista de la migración 007.
create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open,
  s.accepts_public_requests,
  s.public_payment_methods
from public.stores s
where s.is_public and s.is_active;

revoke all on public.marketplace_stores from public;
grant select on public.marketplace_stores to anon, authenticated;

-- RPC pública: crear solicitud -------------------------------------------------
-- p_items: [{"product_id": uuid, "quantity": entero}, ...]. Cualquier campo
-- de precio en p_items se ignora; el precio sale de public.products.
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_existing public.operations%rowtype;
  v_product public.products%rowtype;
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
begin
  -- Nombre: 2 a 80 caracteres, espacios normalizados, sin controles.
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  -- Teléfono México: se acepta con espacios/guiones y lada +52 (o 521);
  -- se guarda normalizado a 10 dígitos.
  v_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu solicitud.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'La solicitud puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null then
      raise exception 'Las variantes de producto aún no están disponibles en el marketplace.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;

  -- Bloqueo de la fila de la tienda: serializa las solicitudes públicas de
  -- esta tienda para que idempotencia y antiabuso cuenten sin carreras, y
  -- la configuración leída (abierta/acepta/métodos) sea la vigente.
  select * into v_store from public.stores where id = v_store.id for update;

  -- Idempotencia: misma clave + tienda devuelve la solicitud ya creada,
  -- aunque la tienda haya cerrado después. La clave la genera el cliente
  -- (uuid) y solo quien la tiene puede ver este resumen mínimo.
  select * into v_existing from public.operations
   where store_id = v_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.channel <> 'marketplace' then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'total', v_existing.total,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta solicitudes en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para solicitudes en línea.';
  end if;

  -- Sucursal principal: la activa más antigua de ESA tienda.
  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir solicitudes.';
  end if;

  -- Antiabuso básico (no sustituye rate limiting de borde/CAPTCHA).
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varias solicitudes recientes a esta tienda. Espera unos minutos antes de enviar otra.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchas solicitudes en poco tiempo. Inténtalo en unos minutos.';
  end if;

  -- Productos de ESA tienda, activos y disponibles; precio desde la base.
  -- Líneas duplicadas del mismo producto se suman (tope 99 por producto).
  for v_product_id, v_qty in
    select (value ->> 'product_id')::uuid,
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1
     order by 1
  loop
    if v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    select * into v_product from public.products
     where id = v_product_id and store_id = v_store.id
     for share;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_product.price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total de la solicitud debe ser mayor que cero.';
  end if;
  if v_subtotal > 50000 then
    raise exception 'La solicitud supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    -- Carrera residual con la misma clave: devolver la solicitud ganadora.
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'total', v_existing.total,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', v_store.name,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty, p.price,
         round(agg.qty * p.price, 2)
    from (
      select (value ->> 'product_id')::uuid as product_id,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id;

  -- Auditoría sin datos de contacto: solo folio, total y método elegido.
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'total', v_subtotal,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'total', v_subtotal,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

comment on function public.create_public_request(text, text, text, text, jsonb, text) is
  'Solicitud pública del marketplace: valida tienda/productos/método en el servidor, precios desde la base, sin cobro ni descuento de inventario. Devuelve folio, código de seguimiento, total y estado.';

-- RPC pública: seguimiento por código no adivinable ---------------------------
create or replace function public.get_public_request_status(
  p_tracking_code uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'payment_status', o.payment_status,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'payment_method', o.requested_payment_method,
           'created_at', o.created_at)
    into v_result
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.channel = 'marketplace';
  return v_result; -- null si el código no existe: no se revela nada más
end;
$$;

comment on function public.get_public_request_status(uuid) is
  'Seguimiento público de una solicitud por su código uuid: solo estados, total, tienda y fecha. Sin teléfono ni nombre.';

-- Grants mínimos: anon/authenticated solo ejecutan estas RPC; las tablas
-- internas siguen cerradas a anon (se reafirma por claridad).
revoke all on public.operations, public.customers, public.payments
  from public, anon;
revoke execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  from public;
revoke execute on function public.get_public_request_status(uuid) from public;
grant execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;

-- Panorama Café (primer negocio de validación) acepta solicitudes.
-- Idempotente: si la tienda aún no existe, no hace nada. No toca los métodos
-- de pago: quedan en el defecto (efectivo) hasta que el negocio habilite
-- tarjeta/transferencia desde Configuración.
update public.stores
set accepts_public_requests = true
where slug = 'panorama-cafe';

-- ===== supabase/migrations/20261229000900_personas.sql =====
-- APP RESTAURANTE — Bloque B: Personas.
-- Invitaciones de personal + cuentas opcionales de cliente de plataforma.
--
-- Decisiones de seguridad (leer antes de tocar):
-- * Invitaciones: el token en claro NUNCA se guarda. Se genera con dos
--   gen_random_uuid() (CSPRNG de PostgreSQL, ~244 bits) y en la tabla solo
--   queda su hash SHA-256 (función nativa sha256(), sin depender de
--   pgcrypto ni de en qué esquema lo instale Supabase). El token en claro
--   se devuelve UNA sola vez, a quien invitó, para compartir el enlace.
--   No hay proveedor de correo conectado: la app NO envía correos; el
--   enlace se comparte manualmente (WhatsApp, en persona, etc.). El
--   adaptador de correo queda documentado como pendiente de credenciales.
-- * Aceptar exige sesión (authenticated) y que el correo de la cuenta
--   coincida EXACTAMENTE con el correo invitado (normalizado). Un solo
--   uso, expiración validada en servidor, revocable. Nadie se invita a sí
--   mismo, admin no invita admins/owners, staff no invita (aunque tenga
--   staff.write por excepción), nadie eleva su rol aceptando: la
--   invitación fija rol/perfiles/sucursal y el guard de membresías lo
--   verifica contra la invitación pendiente (ver guard_store_member_change).
-- * Asignación a sucursal: store_members.branch_id nullable con FK
--   compuesta (branch_id, store_id) -> branches(id, store_id): una
--   sucursal de otra tienda es imposible por integridad, no solo por RLS.
--   Null = sin sucursal asignada (acceso a la tienda completa, como hoy;
--   restringir por sucursal sería un cambio de permisos posterior).
-- * Nombres reales del personal: user_profiles (nombre visible que la
--   propia persona controla). La RPC list_store_member_directory devuelve
--   nombre a miembros de la tienda y correo SOLO a quien tiene staff.write
--   (o a la propia persona). Nunca se expone auth.users al cliente.
-- * Cuenta de cliente de plataforma: customer_profiles + customer_favorites
--   con RLS estricto por auth.uid(). Es OTRA cosa que public.customers
--   (clientes privados de cada negocio): no se mezclan ni se vinculan
--   automáticamente. Tener cuenta de cliente NO da membresía de negocio
--   ni acceso a datos internos; ser personal no crea cuenta de cliente.
-- * Historial propio: operations.customer_user_id se llena en
--   create_public_request SOLO desde auth.uid() (sesión real al enviar).
--   Las solicitudes anteriores sin sesión NO se vinculan por
--   correo/teléfono: no hay verificación de propiedad de esos datos y
--   vincularlas expondría solicitudes ajenas. Quedan con su código de
--   seguimiento. La lealtad de cada negocio sigue en customers/
--   loyalty_cards y NO se muestra en la cuenta de cliente hasta que exista
--   una vinculación verificada aprobada por el propietario (decisión
--   pendiente, documentada; no se finge).
-- * anon: sin acceso a ninguna tabla nueva ni a las RPC de este archivo
--   (todas exigen authenticated). El marketplace sigue usable sin cuenta.

-- ---------------------------------------------------------------------------
-- 1) Perfil visible de usuario (nombre real del personal y de la persona)
-- ---------------------------------------------------------------------------
create table if not exists public.user_profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default ''
               check (length(trim(display_name)) <= 120),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.user_profiles enable row level security;

-- Solo la propia persona lee/escribe su fila por la tabla. El nombre de
-- compañeros se lee por la RPC acotada list_store_member_directory.
drop policy if exists user_profiles_select_own on public.user_profiles;
create policy user_profiles_select_own on public.user_profiles
  for select to authenticated using (user_id = auth.uid());
drop policy if exists user_profiles_insert_own on public.user_profiles;
create policy user_profiles_insert_own on public.user_profiles
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists user_profiles_update_own on public.user_profiles;
create policy user_profiles_update_own on public.user_profiles
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop trigger if exists user_profiles_set_updated_at on public.user_profiles;
create trigger user_profiles_set_updated_at before update on public.user_profiles
  for each row execute function public.set_updated_at();

revoke all on public.user_profiles from public, anon;
grant select, insert, update on public.user_profiles to authenticated;

comment on table public.user_profiles is
  'Nombre visible que cada persona controla. Se muestra a compañeros de tienda vía list_store_member_directory; el correo no vive aquí.';

-- ---------------------------------------------------------------------------
-- 2) Asignación de personal a sucursal
-- ---------------------------------------------------------------------------
alter table public.store_members
  add column if not exists branch_id uuid;

-- FK compuesta multi-tenant (idempotente: solo si aún no existe).
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'store_members_branch_store_fk'
       and conrelid = 'public.store_members'::regclass
  ) then
    alter table public.store_members
      add constraint store_members_branch_store_fk
      foreign key (branch_id, store_id)
      references public.branches (id, store_id) on delete set null (branch_id);
  end if;
end $$;

create index if not exists store_members_branch_idx
  on public.store_members (branch_id) where branch_id is not null;

comment on column public.store_members.branch_id is
  'Sucursal asignada (opcional). FK compuesta con store_id: imposible asignar una sucursal de otra tienda. Null = sin sucursal asignada.';

-- ---------------------------------------------------------------------------
-- 3) Invitaciones de personal
-- ---------------------------------------------------------------------------
create table if not exists public.store_invitations (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores (id) on delete cascade,
  email         text not null
                check (email = lower(trim(email))
                       and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
                       and length(email) <= 254),
  role          text not null check (role in ('owner', 'admin', 'staff')),
  profiles      text[] not null default '{}'
                check (cardinality(profiles) <= 10),
  branch_id     uuid,
  -- Solo el hash SHA-256 (hex) del token; el token en claro no se guarda.
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status        text not null default 'pendiente'
                check (status in ('pendiente', 'aceptada', 'revocada', 'expirada')),
  expires_at    timestamptz not null,
  invited_by    uuid references auth.users (id) on delete set null,
  accepted_by   uuid references auth.users (id) on delete set null,
  accepted_at   timestamptz,
  revoked_by    uuid references auth.users (id) on delete set null,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete set null (branch_id),
  check (expires_at > created_at),
  check (status <> 'aceptada' or accepted_at is not null),
  check (status <> 'revocada' or revoked_at is not null)
);

-- Una sola invitación pendiente por tienda+correo (reinvitar revoca la
-- anterior dentro de la RPC; el índice lo garantiza sin carreras).
create unique index if not exists store_invitations_one_pending_idx
  on public.store_invitations (store_id, email) where status = 'pendiente';
create index if not exists store_invitations_store_idx
  on public.store_invitations (store_id, status, created_at desc);

alter table public.store_invitations enable row level security;

-- Lectura: solo quien gestiona personal de ESA tienda (staff.write).
-- Escritura directa: ninguna; todo pasa por las RPC security definer.
drop policy if exists store_invitations_select on public.store_invitations;
create policy store_invitations_select on public.store_invitations
  for select to authenticated
  using (public.has_store_permission(store_id, 'staff.write'));

drop trigger if exists store_invitations_set_updated_at on public.store_invitations;
create trigger store_invitations_set_updated_at before update on public.store_invitations
  for each row execute function public.set_updated_at();

revoke all on public.store_invitations from public, anon;
grant select on public.store_invitations to authenticated;

comment on table public.store_invitations is
  'Invitaciones de personal por tienda. token_hash = SHA-256 del token; el enlace en claro solo se devuelve una vez al crearla. Sin envío de correo (no hay proveedor conectado).';

-- Correo normalizado de la cuenta en sesión (auth.users no se expone).
create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(trim(email)) from auth.users where id = auth.uid();
$$;

-- Crear invitación -----------------------------------------------------------
create or replace function public.create_store_invitation(
  p_store_id uuid,
  p_email text,
  p_role text,
  p_profiles text[] default '{}',
  p_branch_id uuid default null,
  p_expires_in_days integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_actor_email text;
  v_email text;
  v_profiles text[];
  v_token text;
  v_invitation public.store_invitations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para invitar personal.';
  end if;
  v_actor_role := public.store_role(p_store_id);
  if v_actor_role is null
     or not public.has_store_permission(p_store_id, 'staff.write') then
    raise exception 'Sin permiso para invitar personal a este establecimiento.';
  end if;
  if v_actor_role = 'staff' then
    raise exception 'El personal staff no invita a otros miembros.';
  end if;

  v_email := lower(trim(coalesce(p_email, '')));
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Escribe un correo electrónico válido para la invitación.';
  end if;
  v_actor_email := public.current_user_email();
  if v_email = v_actor_email then
    raise exception 'No puedes invitarte a ti mismo.';
  end if;

  if p_role is null or p_role not in ('owner', 'admin', 'staff') then
    raise exception 'Elige un rol válido (staff, admin u owner).';
  end if;
  -- Jerarquía: admin solo invita staff; owner puede invitar cualquier rol.
  if v_actor_role = 'admin' and p_role in ('admin', 'owner') then
    raise exception 'Un admin no puede invitar admins ni owners.';
  end if;

  v_profiles := coalesce(p_profiles, '{}');
  if cardinality(v_profiles) > 10
     or exists (
       select 1 from unnest(v_profiles) as p
        where not exists (
          select 1 from public.profile_permissions pp
           where pp.profile_key = p))
     or (select count(*) from unnest(v_profiles))
        <> (select count(distinct p) from unnest(v_profiles) as p) then
    raise exception 'Un perfil no es válido. Perfiles disponibles: cajero, cocina, inventario, reportes.';
  end if;

  if p_branch_id is not null and not exists (
    select 1 from public.branches
     where id = p_branch_id and store_id = p_store_id and is_active
  ) then
    raise exception 'La sucursal elegida no pertenece a este establecimiento o está inactiva.';
  end if;

  if p_expires_in_days is null or p_expires_in_days < 1 or p_expires_in_days > 30 then
    raise exception 'La invitación debe vencer entre 1 y 30 días.';
  end if;

  -- Si ya es miembro activo, no hace falta invitar (se edita su membresía).
  if exists (
    select 1 from public.store_members m
    join auth.users u on u.id = m.user_id
     where m.store_id = p_store_id and m.is_active
       and lower(trim(u.email)) = v_email
  ) then
    raise exception 'Esa persona ya es miembro activo del establecimiento; edita su rol o perfiles en Personal.';
  end if;

  -- Reinvitar al mismo correo revoca la invitación pendiente anterior
  -- (su enlace deja de funcionar).
  update public.store_invitations
     set status = 'revocada', revoked_by = auth.uid(), revoked_at = now()
   where store_id = p_store_id and email = v_email and status = 'pendiente';

  v_token := replace(gen_random_uuid()::text, '-', '')
          || replace(gen_random_uuid()::text, '-', '');

  insert into public.store_invitations
    (store_id, email, role, profiles, branch_id, token_hash, status,
     expires_at, invited_by)
  values
    (p_store_id, v_email, p_role, v_profiles, p_branch_id,
     encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'pendiente',
     now() + make_interval(days => p_expires_in_days), auth.uid())
  returning * into v_invitation;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'invitation_create', 'store_invitations',
     v_invitation.id,
     jsonb_build_object('email', v_email, 'role', p_role,
                        'branch_id', p_branch_id));

  -- El token en claro se devuelve SOLO aquí, una vez. No se envió ningún
  -- correo: quien invita comparte el enlace manualmente.
  return jsonb_build_object(
    'id', v_invitation.id,
    'email', v_invitation.email,
    'role', v_invitation.role,
    'profiles', v_invitation.profiles,
    'branch_id', v_invitation.branch_id,
    'status', v_invitation.status,
    'expires_at', v_invitation.expires_at,
    'token', v_token);
end;
$$;

-- Revocar invitación ---------------------------------------------------------
create or replace function public.revoke_store_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation public.store_invitations%rowtype;
  v_actor_role text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para revocar una invitación.';
  end if;
  select * into v_invitation from public.store_invitations
   where id = p_invitation_id for update;
  if not found then
    raise exception 'La invitación no existe.';
  end if;
  v_actor_role := public.store_role(v_invitation.store_id);
  if v_actor_role is null or v_actor_role = 'staff'
     or not public.has_store_permission(v_invitation.store_id, 'staff.write') then
    raise exception 'Sin permiso para revocar invitaciones de este establecimiento.';
  end if;
  if v_actor_role = 'admin' and v_invitation.role in ('admin', 'owner') then
    raise exception 'Un admin no puede revocar invitaciones de admins ni owners.';
  end if;
  if v_invitation.status <> 'pendiente' then
    raise exception 'Solo se puede revocar una invitación pendiente.';
  end if;

  update public.store_invitations
     set status = 'revocada', revoked_by = auth.uid(), revoked_at = now()
   where id = v_invitation.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_invitation.store_id, auth.uid(), 'invitation_revoke',
     'store_invitations', v_invitation.id,
     jsonb_build_object('email', v_invitation.email, 'role', v_invitation.role));

  return jsonb_build_object('id', v_invitation.id, 'status', 'revocada');
end;
$$;

-- Aceptar invitación ---------------------------------------------------------
create or replace function public.accept_store_invitation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation public.store_invitations%rowtype;
  v_email text;
  v_store public.stores%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión o crea tu cuenta con el correo invitado para aceptar la invitación.';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'El enlace de invitación no es válido. Pide uno nuevo a tu negocio.';
  end if;

  select * into v_invitation from public.store_invitations
   where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   for update;
  if not found then
    raise exception 'El enlace de invitación no es válido. Pide uno nuevo a tu negocio.';
  end if;
  if v_invitation.status = 'aceptada' then
    raise exception 'Esta invitación ya fue aceptada. Si ya eres parte del equipo, entra al panel de tu negocio.';
  end if;
  if v_invitation.status = 'revocada' then
    raise exception 'Esta invitación fue revocada. Pide una nueva a tu negocio.';
  end if;
  if v_invitation.status = 'expirada' or v_invitation.expires_at <= now() then
    if v_invitation.status = 'pendiente' then
      update public.store_invitations set status = 'expirada'
       where id = v_invitation.id;
    end if;
    raise exception 'Esta invitación venció. Pide una nueva a tu negocio.';
  end if;

  v_email := public.current_user_email();
  if v_email is null or v_email <> v_invitation.email then
    raise exception 'Esta invitación es para otro correo. Inicia sesión con el correo invitado.';
  end if;

  if exists (
    select 1 from public.store_members
     where store_id = v_invitation.store_id and user_id = auth.uid()
       and is_active
  ) then
    raise exception 'Ya eres miembro activo de este establecimiento; no necesitas aceptar esta invitación.';
  end if;

  select * into v_store from public.stores where id = v_invitation.store_id;
  if not found or not v_store.is_active then
    raise exception 'Este establecimiento ya no está activo.';
  end if;

  -- El guard de membresías verifica esta marca transaccional contra la
  -- invitación pendiente exacta (tienda, correo, rol, perfiles, sucursal):
  -- aceptar no puede dar un rol distinto al invitado.
  perform set_config('app.accepting_invitation_id', v_invitation.id::text, true);

  insert into public.store_members
    (store_id, user_id, role, profiles, branch_id, is_active)
  values
    (v_invitation.store_id, auth.uid(), v_invitation.role,
     v_invitation.profiles, v_invitation.branch_id, true)
  on conflict (store_id, user_id) do update
    set role = excluded.role,
        profiles = excluded.profiles,
        branch_id = excluded.branch_id,
        is_active = true;

  update public.store_invitations
     set status = 'aceptada', accepted_by = auth.uid(), accepted_at = now()
   where id = v_invitation.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_invitation.store_id, auth.uid(), 'invitation_accept',
     'store_invitations', v_invitation.id,
     jsonb_build_object('email', v_invitation.email, 'role', v_invitation.role));

  return jsonb_build_object(
    'store_id', v_store.id,
    'store_slug', v_store.slug,
    'store_name', v_store.name,
    'role', v_invitation.role,
    'branch_id', v_invitation.branch_id);
end;
$$;

-- Guard de membresías: misma guarda de 00300 + vía de aceptación --------------
-- Sin esta vía, quien acepta (aún no miembro) no podría insertar su propia
-- membresía. La vía exige la marca transaccional que solo pone
-- accept_store_invitation tras validar token+correo+expiración, Y que la
-- membresía resultante sea EXACTAMENTE la invitada.
create or replace function public.guard_store_member_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_owners integer;
  v_invitation_id text;
begin
  if auth.uid() is null or public.is_platform_admin() then
    return coalesce(new, old);
  end if;

  -- Aceptación de invitación (Bloque B): marca transaccional + coincidencia
  -- exacta con una invitación pendiente para el correo en sesión.
  v_invitation_id := nullif(
    current_setting('app.accepting_invitation_id', true), '');
  if v_invitation_id is not null
     and tg_op in ('INSERT', 'UPDATE')
     and new.user_id = auth.uid()
     and exists (
       select 1 from public.store_invitations i
        where i.id::text = v_invitation_id
          and i.store_id = new.store_id
          and i.email = public.current_user_email()
          and i.role = new.role
          and i.profiles = new.profiles
          and i.branch_id is not distinct from new.branch_id
          and i.status = 'pendiente'
          and i.expires_at > now()
     ) then
    return new;
  end if;

  -- Bootstrap: crear la primera membresía owner de una tienda nueva
  -- (flujo de create_store_with_owner).
  if tg_op = 'INSERT' and new.user_id = auth.uid() and new.role = 'owner'
     and not exists (select 1 from public.store_members where store_id = new.store_id) then
    return new;
  end if;

  v_actor_role := public.store_role(coalesce(new.store_id, old.store_id));
  if v_actor_role is null
     or not public.has_store_permission(coalesce(new.store_id, old.store_id), 'staff.write') then
    raise exception 'Sin permiso para gestionar el personal de este establecimiento.';
  end if;
  if v_actor_role = 'staff' then
    raise exception 'El personal staff no gestiona membresías.';
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.user_id = auth.uid() then
    raise exception 'Nadie puede modificar su propia membresía.';
  end if;
  if tg_op = 'INSERT' and new.user_id = auth.uid() then
    raise exception 'Nadie puede asignarse una membresía a sí mismo.';
  end if;

  if v_actor_role = 'admin' then
    if tg_op in ('UPDATE', 'DELETE') and old.role in ('admin', 'owner') then
      raise exception 'Un admin no puede modificar a owners ni a otros admins.';
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.role in ('admin', 'owner') then
      raise exception 'Un admin no puede nombrar admins ni owners.';
    end if;
  end if;

  -- Nunca dejar la tienda sin owner activo.
  if tg_op = 'DELETE' and old.role = 'owner' and old.is_active then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and old.is_active
     and (new.role <> 'owner' or not new.is_active) then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

-- Directorio de miembros con nombre real (correo acotado) --------------------
create or replace function public.list_store_member_directory(p_store_id uuid)
returns table (
  user_id uuid,
  display_name text,
  email text,
  role text,
  branch_id uuid,
  is_active boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_can_see_email boolean;
begin
  if auth.uid() is null or not public.is_store_member(p_store_id) then
    raise exception 'Sin acceso al personal de este establecimiento.';
  end if;
  v_can_see_email := public.has_store_permission(p_store_id, 'staff.write')
                     or public.is_platform_admin();
  return query
    select m.user_id,
           coalesce(nullif(trim(up.display_name), ''), ''),
           case when v_can_see_email or m.user_id = auth.uid()
                then lower(trim(u.email)) else null end,
           m.role, m.branch_id, m.is_active
      from public.store_members m
      join auth.users u on u.id = m.user_id
      left join public.user_profiles up on up.user_id = m.user_id
     where m.store_id = p_store_id
     order by m.created_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4) Cuenta opcional de cliente de plataforma
-- ---------------------------------------------------------------------------
create table if not exists public.customer_profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default ''
               check (length(trim(display_name)) <= 120),
  phone        text check (phone is null or phone ~ '^[0-9]{10}$'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.customer_profiles enable row level security;

drop policy if exists customer_profiles_select_own on public.customer_profiles;
create policy customer_profiles_select_own on public.customer_profiles
  for select to authenticated using (user_id = auth.uid());
drop policy if exists customer_profiles_insert_own on public.customer_profiles;
create policy customer_profiles_insert_own on public.customer_profiles
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists customer_profiles_update_own on public.customer_profiles;
create policy customer_profiles_update_own on public.customer_profiles
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop trigger if exists customer_profiles_set_updated_at on public.customer_profiles;
create trigger customer_profiles_set_updated_at before update on public.customer_profiles
  for each row execute function public.set_updated_at();

revoke all on public.customer_profiles from public, anon;
grant select, insert, update on public.customer_profiles to authenticated;

comment on table public.customer_profiles is
  'Perfil de la cuenta opcional de cliente de plataforma. Separado de public.customers (clientes privados de cada negocio): no se vinculan automáticamente.';

create table if not exists public.customer_favorites (
  user_id    uuid not null references auth.users (id) on delete cascade,
  store_id   uuid not null references public.stores (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);

alter table public.customer_favorites enable row level security;

drop policy if exists customer_favorites_select_own on public.customer_favorites;
create policy customer_favorites_select_own on public.customer_favorites
  for select to authenticated using (user_id = auth.uid());
-- Solo se puede marcar favorita una tienda pública y activa (la que se ve
-- en el marketplace); no sirve para sondear tiendas ocultas. Se valida
-- contra la vista pública marketplace_stores (ya filtra is_public +
-- is_active): consultar public.stores aquí fallaría porque el cliente no
-- es miembro y su RLS no le deja ver la fila.
drop policy if exists customer_favorites_insert_own on public.customer_favorites;
create policy customer_favorites_insert_own on public.customer_favorites
  for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.marketplace_stores ms
                           where ms.id = store_id));
drop policy if exists customer_favorites_delete_own on public.customer_favorites;
create policy customer_favorites_delete_own on public.customer_favorites
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.customer_favorites from public, anon;
grant select, insert, delete on public.customer_favorites to authenticated;

comment on table public.customer_favorites is
  'Tiendas favoritas de la cuenta de cliente. RLS estricto por auth.uid(); solo tiendas públicas del marketplace.';

-- Favoritos con datos públicos de la tienda (si dejó de ser pública, la
-- fila sigue pero sin datos: la persona puede quitarla).
create or replace function public.list_my_favorite_stores()
returns table (
  store_id uuid,
  slug text,
  name text,
  sector text,
  municipality text,
  locality text,
  is_open boolean,
  favorited_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select f.store_id, ms.slug, ms.name, ms.sector, ms.municipality,
         ms.locality, ms.is_open, f.created_at
    from public.customer_favorites f
    left join public.marketplace_stores ms on ms.id = f.store_id
   where f.user_id = auth.uid()
   order by f.created_at desc;
$$;

-- ---------------------------------------------------------------------------
-- 5) Historial propio: vincular solicitudes nuevas a la cuenta en sesión
-- ---------------------------------------------------------------------------
alter table public.operations
  add column if not exists customer_user_id uuid
    references auth.users (id) on delete set null;

create index if not exists operations_customer_user_idx
  on public.operations (customer_user_id, created_at desc)
  where customer_user_id is not null;

comment on column public.operations.customer_user_id is
  'Cuenta de cliente que envió la solicitud pública con sesión (auth.uid() en la RPC). Null si se envió sin cuenta; nunca se rellena por correo/teléfono sin verificar.';

-- Misma RPC de la migración 008, con customer_user_id = auth.uid().
-- (Copia completa a propósito: create or replace exige redefinirla entera;
-- el único cambio funcional es la columna nueva y su replay.)
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_existing public.operations%rowtype;
  v_product public.products%rowtype;
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
begin
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  v_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu solicitud.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'La solicitud puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null then
      raise exception 'Las variantes de producto aún no están disponibles en el marketplace.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;

  select * into v_store from public.stores where id = v_store.id for update;

  select * into v_existing from public.operations
   where store_id = v_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.channel <> 'marketplace' then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'total', v_existing.total,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta solicitudes en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para solicitudes en línea.';
  end if;

  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir solicitudes.';
  end if;

  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varias solicitudes recientes a esta tienda. Espera unos minutos antes de enviar otra.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchas solicitudes en poco tiempo. Inténtalo en unos minutos.';
  end if;

  for v_product_id, v_qty in
    select (value ->> 'product_id')::uuid,
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1
     order by 1
  loop
    if v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    select * into v_product from public.products
     where id = v_product_id and store_id = v_store.id
     for share;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_product.price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total de la solicitud debe ser mayor que cero.';
  end if;
  if v_subtotal > 50000 then
    raise exception 'La solicitud supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       customer_user_id,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       auth.uid(),
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'total', v_existing.total,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', v_store.name,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty, p.price,
         round(agg.qty * p.price, 2)
    from (
      select (value ->> 'product_id')::uuid as product_id,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'total', v_subtotal,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'total', v_subtotal,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

-- Historial/seguimiento propio de la cuenta de cliente -----------------------
create or replace function public.list_my_public_requests(p_limit integer default 50)
returns table (
  folio text,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  payment_method text,
  tracking_code uuid,
  created_at timestamptz,
  items jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.status, o.payment_status, o.total, s.name, s.slug,
         o.requested_payment_method, o.public_tracking_code, o.created_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', i.product_name,
                    'quantity', i.quantity,
                    'unit_price', i.unit_price)
                  order by i.created_at)
             from public.operation_items i
            where i.operation_id = o.id and i.store_id = o.store_id
         ), '[]'::jsonb)
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.channel = 'marketplace'
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- ---------------------------------------------------------------------------
-- Grants mínimos: todo este bloque exige sesión; anon no recibe nada.
-- ---------------------------------------------------------------------------
revoke all on public.user_profiles, public.store_invitations,
  public.customer_profiles, public.customer_favorites from public, anon;
revoke execute on function public.current_user_email() from public, anon;
revoke execute on function
  public.create_store_invitation(uuid, text, text, text[], uuid, integer)
  from public, anon;
revoke execute on function public.revoke_store_invitation(uuid) from public, anon;
revoke execute on function public.accept_store_invitation(text) from public, anon;
revoke execute on function public.list_store_member_directory(uuid) from public, anon;
revoke execute on function public.list_my_favorite_stores() from public, anon;
revoke execute on function public.list_my_public_requests(integer) from public, anon;

grant execute on function public.current_user_email() to authenticated;
grant execute on function
  public.create_store_invitation(uuid, text, text, text[], uuid, integer)
  to authenticated;
grant execute on function public.revoke_store_invitation(uuid) to authenticated;
grant execute on function public.accept_store_invitation(text) to authenticated;
grant execute on function public.list_store_member_directory(uuid) to authenticated;
grant execute on function public.list_my_favorite_stores() to authenticated;
grant execute on function public.list_my_public_requests(integer) to authenticated;

-- ===== supabase/migrations/20261229001000_menu_variants.sql =====
-- APP RESTAURANTE — Menú/Catálogo: variantes vendibles, disponibilidad e
-- importar/exportar (29-dic-2026). SIN APLICAR a Supabase real todavía:
-- la aplica y verifica el coordinador/agente principal.
--
-- Decisiones:
-- * La UI captura el PRECIO FINAL de cada variante (Alitas 7 piezas $125);
--   en BD se guarda price_delta = precio final − precio base y todo precio
--   cobrado se recalcula aquí desde la base (nunca se acepta del cliente).
-- * Un producto con variantes activas se vende/pide eligiendo una variante.
-- * Producto no disponible: no se vende en POS ni se pide en marketplace;
--   en la tienda pública se muestra atenuado «No disponible» (la vista lo
--   expone con is_available=false, sin poder agregarlo). Variante no
--   disponible: visible en el selector, no seleccionable.
-- * Importar nunca borra productos/variantes ausentes del archivo.
-- * anon sigue sin acceso a tablas base: solo vistas marketplace_* curadas.

-- 1) Disponibilidad y orden de variantes ------------------------------------
alter table public.product_variants
  add column if not exists is_available boolean not null default true,
  add column if not exists sort_order integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'product_variants_id_store_unique'
       and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint product_variants_id_store_unique unique (id, store_id);
  end if;
end $$;

create index if not exists product_variants_product_idx
  on public.product_variants (product_id, sort_order);

comment on column public.product_variants.is_available is
  'Disponible para venta/pedido (interruptor del dueño). is_active=false es variante retirada del catálogo.';
comment on column public.product_variants.price_delta is
  'Delta sobre el precio base; la UI captura/muestra el precio final.';

-- Auditoría también para categorías y variantes (antes solo productos).
drop trigger if exists categories_audit on public.categories;
create trigger categories_audit
  after insert or update or delete on public.categories
  for each row execute function public.log_audit();
drop trigger if exists product_variants_audit on public.product_variants;
create trigger product_variants_audit
  after insert or update or delete on public.product_variants
  for each row execute function public.log_audit();

-- 2) Variante en las líneas de operación (venta/pedido/solicitud) -----------
alter table public.operation_items
  add column if not exists variant_id uuid,
  add column if not exists variant_name text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'operation_items_variant_store_fk'
       and conrelid = 'public.operation_items'::regclass
  ) then
    alter table public.operation_items
      add constraint operation_items_variant_store_fk
      foreign key (variant_id, store_id)
      references public.product_variants (id, store_id)
      on delete set null (variant_id);
  end if;
end $$;

create index if not exists operation_items_variant_idx
  on public.operation_items (variant_id) where variant_id is not null;

comment on column public.operation_items.variant_name is
  'Snapshot del nombre de la variante vendida (historial/cocina no cambian si la variante cambia).';

-- 3) Vistas públicas: disponibilidad visible, variantes curadas -------------
-- marketplace_products ahora incluye productos activos NO disponibles con
-- is_available=false para mostrarlos atenuados; el pedido los rechaza en la
-- RPC. Columnas públicas únicamente (sin costo, stock ni SKU).
create or replace view public.marketplace_products as
select
  p.id,
  p.store_id,
  p.category_id,
  p.name,
  p.description,
  p.kind,
  p.price,
  p.unit,
  p.image_url,
  p.is_available
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active;

-- Variantes públicas: id, producto, tienda, nombre, PRECIO FINAL,
-- disponibilidad y orden. Sin SKU, costo ni stock. Incluye variantes no
-- disponibles (se ven, no se eligen); excluye variantes/productos
-- desactivados y tiendas no públicas.
create or replace view public.marketplace_product_variants as
select
  v.id,
  v.product_id,
  v.store_id,
  v.name,
  (p.price + v.price_delta) as price,
  v.is_available,
  v.sort_order
from public.product_variants v
join public.products p
  on p.id = v.product_id and p.store_id = v.store_id
join public.stores s on s.id = v.store_id
where s.is_public and s.is_active and p.is_active and v.is_active;

revoke all on public.marketplace_product_variants from public;
grant select on public.marketplace_product_variants to anon, authenticated;
-- La vista de productos conserva su grant; se reafirma por claridad.
grant select on public.marketplace_products to anon, authenticated;

-- 4) Guardar producto + variantes (editor) -----------------------------------
-- p_product: {id?, category_id, name, description, kind, sku, price, cost,
--   min_stock, unit, track_inventory, is_available, is_active, image_url}
-- p_variants: [{id?, name, price (FINAL), available}] — las variantes
-- activas que no vengan se desactivan (no se borran: el historial las usa).
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text;
  v_price numeric(12,2);
  v_category_id uuid;
  v_variant jsonb;
  v_variant_id uuid;
  v_variant_name text;
  v_variant_price numeric(12,2);
  v_seen uuid[] := '{}';
  v_order integer := 0;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar el menú/catálogo.';
  end if;
  if p_product is null or jsonb_typeof(p_product) <> 'object' then
    raise exception 'Datos del producto no válidos.';
  end if;
  if p_variants is null or jsonb_typeof(p_variants) <> 'array'
     or jsonb_array_length(p_variants) > 50 then
    raise exception 'Las variantes no son válidas (máximo 50 por producto).';
  end if;
  v_name := trim(coalesce(p_product ->> 'name', ''));
  if length(v_name) < 1 or length(v_name) > 160 then
    raise exception 'El nombre del producto es obligatorio (máx. 160 caracteres).';
  end if;
  if jsonb_typeof(p_product -> 'price') is distinct from 'number' then
    raise exception 'El precio debe ser un número válido.';
  end if;
  v_price := (p_product ->> 'price')::numeric;
  if v_price < 0 then
    raise exception 'El precio no puede ser negativo.';
  end if;
  v_category_id := nullif(p_product ->> 'category_id', '')::uuid;
  if v_category_id is not null and not exists (
    select 1 from public.categories
     where id = v_category_id and store_id = p_store_id
  ) then
    raise exception 'La categoría no pertenece a este establecimiento.';
  end if;
  v_id := nullif(p_product ->> 'id', '')::uuid;
  if v_id is not null and not exists (
    select 1 from public.products where id = v_id and store_id = p_store_id
  ) then
    raise exception 'El producto no pertenece a este establecimiento.';
  end if;

  insert into public.products (
    id, store_id, category_id, name, description, kind, sku, price, cost,
    unit, min_stock, track_inventory, is_available, is_active, image_url)
  values (
    coalesce(v_id, gen_random_uuid()), p_store_id, v_category_id, v_name,
    coalesce(p_product ->> 'description', ''),
    case when p_product ->> 'kind' = 'servicio' then 'servicio' else 'producto' end,
    nullif(trim(coalesce(p_product ->> 'sku', '')), ''),
    v_price,
    greatest(coalesce((p_product ->> 'cost')::numeric, 0), 0),
    coalesce(nullif(trim(p_product ->> 'unit'), ''), 'pieza'),
    greatest(coalesce((p_product ->> 'min_stock')::numeric, 0), 0),
    coalesce((p_product ->> 'track_inventory')::boolean, true),
    coalesce((p_product ->> 'is_available')::boolean, true),
    coalesce((p_product ->> 'is_active')::boolean, true),
    nullif(trim(coalesce(p_product ->> 'image_url', '')), ''))
  on conflict (id) do update set
    category_id = excluded.category_id,
    name = excluded.name,
    description = excluded.description,
    kind = excluded.kind,
    sku = excluded.sku,
    price = excluded.price,
    cost = excluded.cost,
    unit = excluded.unit,
    min_stock = excluded.min_stock,
    track_inventory = excluded.track_inventory,
    is_available = excluded.is_available,
    is_active = excluded.is_active,
    image_url = excluded.image_url
  returning id into v_id;

  for v_variant in select value from jsonb_array_elements(p_variants) loop
    v_variant_name := trim(coalesce(v_variant ->> 'name', ''));
    if length(v_variant_name) < 1 or length(v_variant_name) > 120 then
      raise exception 'Cada variante necesita nombre (máx. 120 caracteres).';
    end if;
    if jsonb_typeof(v_variant -> 'price') is distinct from 'number' then
      raise exception 'El precio de la variante «%» debe ser un número válido.', v_variant_name;
    end if;
    v_variant_price := (v_variant ->> 'price')::numeric;
    if v_variant_price < 0 then
      raise exception 'El precio de la variante «%» no puede ser negativo.', v_variant_name;
    end if;
    v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
    if v_variant_id is not null and not exists (
      select 1 from public.product_variants
       where id = v_variant_id and store_id = p_store_id
         and product_id = v_id
    ) then
      raise exception 'La variante «%» no pertenece a este producto.', v_variant_name;
    end if;
    insert into public.product_variants (
      id, store_id, product_id, name, price_delta, is_available,
      is_active, sort_order)
    values (
      coalesce(v_variant_id, gen_random_uuid()), p_store_id, v_id,
      v_variant_name, v_variant_price - v_price,
      coalesce((v_variant ->> 'available')::boolean, true), true, v_order)
    on conflict (id) do update set
      name = excluded.name,
      price_delta = excluded.price_delta,
      is_available = excluded.is_available,
      is_active = true,
      sort_order = excluded.sort_order
    returning id into v_variant_id;
    v_seen := v_seen || v_variant_id;
    v_order := v_order + 1;
  end loop;

  -- Variantes que el editor quitó: se desactivan, nunca se borran.
  update public.product_variants
     set is_active = false
   where product_id = v_id and store_id = p_store_id and is_active
     and not (id = any (v_seen));

  return v_id;
end;
$$;

-- 5) Importar catálogo (CSV ya validado y cruzado por el cliente) ------------
-- p_products: [{category_id?, category_name, product_id?, name, description,
--   price, available, variants: [{id?, name, price (FINAL), available}]}]
-- Crea/actualiza; NUNCA borra ni desactiva lo ausente. Todo o nada.
create or replace function public.import_catalog(
  p_store_id uuid,
  p_products jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_variant jsonb;
  v_category_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_price numeric(12,2);
  v_variant_price numeric(12,2);
  v_order integer;
  v_new_products integer := 0;
  v_updated_products integer := 0;
  v_new_variants integer := 0;
  v_updated_variants integer := 0;
  v_new_categories integer := 0;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para importar el menú/catálogo.';
  end if;
  if p_products is null or jsonb_typeof(p_products) <> 'array'
     or jsonb_array_length(p_products) = 0
     or jsonb_array_length(p_products) > 1000 then
    raise exception 'El archivo no trae productos válidos para importar (máximo 1000).';
  end if;

  for v_entry in select value from jsonb_array_elements(p_products) loop
    if length(trim(coalesce(v_entry ->> 'name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'name', ''))) > 160
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) > 120 then
      raise exception 'Un producto o categoría del archivo no es válido.';
    end if;
    if jsonb_typeof(v_entry -> 'price') is distinct from 'number'
       or (v_entry ->> 'price')::numeric < 0 then
      raise exception 'Precio inválido para «%».', v_entry ->> 'name';
    end if;
    v_price := (v_entry ->> 'price')::numeric;

    v_category_id := nullif(v_entry ->> 'category_id', '')::uuid;
    if v_category_id is not null then
      if not exists (select 1 from public.categories
                      where id = v_category_id and store_id = p_store_id) then
        raise exception 'Una categoría del archivo no pertenece a este establecimiento.';
      end if;
    else
      select id into v_category_id from public.categories
       where store_id = p_store_id
         and lower(name) = lower(trim(v_entry ->> 'category_name'))
       limit 1;
      if v_category_id is null then
        insert into public.categories (store_id, name)
        values (p_store_id, trim(v_entry ->> 'category_name'))
        returning id into v_category_id;
        v_new_categories := v_new_categories + 1;
      end if;
    end if;

    v_product_id := nullif(v_entry ->> 'product_id', '')::uuid;
    if v_product_id is not null then
      if not exists (select 1 from public.products
                      where id = v_product_id and store_id = p_store_id) then
        raise exception 'Un producto del archivo no pertenece a este establecimiento.';
      end if;
      update public.products set
        category_id = v_category_id,
        name = trim(v_entry ->> 'name'),
        description = coalesce(v_entry ->> 'description', ''),
        price = v_price,
        is_available = coalesce((v_entry ->> 'available')::boolean, true),
        is_active = true
      where id = v_product_id;
      v_updated_products := v_updated_products + 1;
    else
      insert into public.products (
        store_id, category_id, name, description, price, is_available)
      values (
        p_store_id, v_category_id, trim(v_entry ->> 'name'),
        coalesce(v_entry ->> 'description', ''), v_price,
        coalesce((v_entry ->> 'available')::boolean, true))
      returning id into v_product_id;
      v_new_products := v_new_products + 1;
    end if;

    v_order := 0;
    for v_variant in
      select value from jsonb_array_elements(
        coalesce(v_entry -> 'variants', '[]'::jsonb))
    loop
      if length(trim(coalesce(v_variant ->> 'name', ''))) < 1
         or length(trim(coalesce(v_variant ->> 'name', ''))) > 120
         or jsonb_typeof(v_variant -> 'price') is distinct from 'number'
         or (v_variant ->> 'price')::numeric < 0 then
        raise exception 'Una variante de «%» no es válida.', v_entry ->> 'name';
      end if;
      v_variant_price := (v_variant ->> 'price')::numeric;
      v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
      if v_variant_id is not null then
        if not exists (select 1 from public.product_variants
                        where id = v_variant_id and store_id = p_store_id
                          and product_id = v_product_id) then
          raise exception 'Una variante de «%» no pertenece a este producto.',
            v_entry ->> 'name';
        end if;
        update public.product_variants set
          name = trim(v_variant ->> 'name'),
          price_delta = v_variant_price - v_price,
          is_available = coalesce((v_variant ->> 'available')::boolean, true),
          is_active = true,
          sort_order = v_order
        where id = v_variant_id;
        v_updated_variants := v_updated_variants + 1;
      else
        insert into public.product_variants (
          store_id, product_id, name, price_delta, is_available, sort_order)
        values (
          p_store_id, v_product_id, trim(v_variant ->> 'name'),
          v_variant_price - v_price,
          coalesce((v_variant ->> 'available')::boolean, true), v_order)
        on conflict (product_id, name) do update set
          price_delta = excluded.price_delta,
          is_available = excluded.is_available,
          is_active = true,
          sort_order = excluded.sort_order;
        v_new_variants := v_new_variants + 1;
      end if;
      v_order := v_order + 1;
    end loop;
  end loop;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'import_catalog', 'products',
          jsonb_build_object(
            'new_products', v_new_products,
            'updated_products', v_updated_products,
            'new_variants', v_new_variants,
            'updated_variants', v_updated_variants,
            'new_categories', v_new_categories));

  return jsonb_build_object(
    'new_products', v_new_products,
    'updated_products', v_updated_products,
    'new_variants', v_new_variants,
    'updated_variants', v_updated_variants,
    'new_categories', v_new_categories);
end;
$$;

revoke execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  from public, anon;
revoke execute on function public.import_catalog(uuid, jsonb)
  from public, anon;
grant execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  to authenticated;
grant execute on function public.import_catalog(uuid, jsonb)
  to authenticated;

-- 6) POS con variantes (misma confirm_sale, líneas sin variante intactas) ----
create or replace function public.confirm_sale(
  p_store_id uuid,
  p_branch_id uuid,
  p_items jsonb,
  p_discount numeric default 0,
  p_payment_method text default 'efectivo',
  p_idempotency_key text default null,
  p_customer_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.operations%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_reserved jsonb := '{}'::jsonb;
  v_qty numeric;
  v_stock numeric;
  v_subtotal numeric(12,2) := 0;
  v_tax_rate numeric;
  v_tax numeric(12,2);
  v_total numeric(12,2);
  v_operation_id uuid;
  v_folio text;
  v_cash_session uuid;
  v_card public.loyalty_cards%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar ventas.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta debe incluir al menos un producto.';
  end if;
  if coalesce(p_discount, 0) < 0 then
    raise exception 'El descuento no puede ser negativo.';
  end if;
  if p_payment_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Método de pago no válido: %.', p_payment_method;
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_customer_id is not null and not exists (
       select 1 from public.customers
        where id = p_customer_id and store_id = p_store_id and is_active) then
    raise exception 'El cliente no pertenece a este establecimiento.';
  end if;

  -- Idempotencia: repetir la misma llave devuelve la venta ya registrada.
  if p_idempotency_key is not null then
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
  end if;

  if p_payment_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = p_branch_id and store_id = p_store_id and status = 'abierta';
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  -- Validar productos/stock y calcular subtotal con precios de la base.
  -- Bloqueo en orden de product_id para evitar interbloqueos entre ventas.
  for v_item in
    select value from jsonb_array_elements(p_items)
    order by value ->> 'product_id'
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    -- Variante: obligatoria si el producto tiene variantes activas; debe
    -- pertenecer al producto y a la tienda y estar disponible. El precio
    -- siempre sale de la base (base + delta), nunca del cliente.
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'La variante elegida de "%" no está disponible.', v_product.name;
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'El precio de la variante de "%" no es válido.', v_product.name;
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id and store_id = p_store_id
                     and is_active) then
      raise exception 'Elige una variante de "%" para venderlo.', v_product.name;
    end if;
    if v_product.track_inventory then
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (p_store_id, p_branch_id, v_product.id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = p_branch_id and product_id = v_product.id
       for update;
      -- Reserva acumulada: varias líneas/variantes del mismo producto
      -- comparten existencias.
      if v_stock < coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                   + v_qty then
        raise exception 'Inventario insuficiente de "%": hay % y se piden %.',
          v_product.name, v_stock,
          coalesce((v_reserved ->> v_product.id::text)::numeric, 0) + v_qty;
      end if;
      v_reserved := jsonb_set(v_reserved, array[v_product.id::text],
        to_jsonb(coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                 + v_qty));
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if p_discount > v_subtotal then
    raise exception 'El descuento no puede superar el subtotal.';
  end if;
  select tax_rate into v_tax_rate from public.stores where id = p_store_id;
  v_tax := round((v_subtotal - p_discount) * coalesce(v_tax_rate, 0), 2);
  v_total := v_subtotal - p_discount + v_tax;
  v_folio := 'V-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel, status,
       payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (p_store_id, p_branch_id, p_customer_id, 'venta', 'mostrador',
       'finalizada', 'pagada', v_subtotal, p_discount, v_tax, v_total,
       v_folio, p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    -- Carrera con la misma llave de idempotencia: devolver la venta ganadora.
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
    raise;
  end;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      v_unit_price := v_product.price + v_variant.price_delta;
    end if;
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end);
    if v_product.track_inventory then
      update public.inventory_stock
         set quantity = quantity - v_qty
       where branch_id = p_branch_id and product_id = v_product.id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (p_store_id, p_branch_id, v_product.id, v_operation_id, 'venta',
              -v_qty, v_stock, 'Venta ' || v_folio, auth.uid());
    end if;
  end loop;

  insert into public.payments (store_id, operation_id, method, amount, received_by)
  values (p_store_id, v_operation_id, p_payment_method, v_total, auth.uid());

  if p_payment_method = 'efectivo' and v_total > 0 then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
    values (p_store_id, v_cash_session, v_operation_id, 'venta_efectivo',
            v_total, 'Venta ' || v_folio, auth.uid());
  end if;

  -- Sello de lealtad si la venta tiene cliente con tarjeta activa.
  if p_customer_id is not null then
    select * into v_card from public.loyalty_cards
     where customer_id = p_customer_id and store_id = p_store_id and is_active
     for update;
    if found then
      update public.loyalty_cards set stamps = stamps + 1 where id = v_card.id;
      insert into public.loyalty_ledger
        (store_id, customer_id, operation_id, delta, reason, created_by)
      values (p_store_id, p_customer_id, v_operation_id, 1,
              'Sello por venta ' || v_folio, auth.uid());
    end if;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'confirm_sale', 'operations', v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_total));

  return jsonb_build_object('operation_id', v_operation_id, 'folio', v_folio,
                            'total', v_total, 'idempotent_replay', false);
end;
$$;

-- 7) Solicitud pública con variantes (misma RPC de 008/009: idempotencia,
-- anti-abuso, métodos y customer_user_id intactos) ---------------------------
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_existing public.operations%rowtype;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
begin
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  v_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu solicitud.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'La solicitud puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null
       and coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Una variante de la solicitud no es válida.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;

  select * into v_store from public.stores where id = v_store.id for update;

  select * into v_existing from public.operations
   where store_id = v_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.channel <> 'marketplace' then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'total', v_existing.total,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta solicitudes en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para solicitudes en línea.';
  end if;

  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir solicitudes.';
  end if;

  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varias solicitudes recientes a esta tienda. Espera unos minutos antes de enviar otra.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchas solicitudes en poco tiempo. Inténtalo en unos minutos.';
  end if;

  for v_product_id, v_variant_id, v_qty in
    select (value ->> 'product_id')::uuid,
           nullif(coalesce(value ->> 'variant_id',
                           value ->> 'product_variant_id'), '')::uuid,
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2
     order by 1, 2
  loop
    if v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    select * into v_product from public.products
     where id = v_product_id and store_id = v_store.id
     for share;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    -- Variante: obligatoria si el producto tiene variantes activas; debe
    -- ser de este producto y tienda y estar disponible. Precio desde la
    -- base (base + delta); cualquier precio enviado se ignora.
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = v_store.id
       for share;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'Una variante ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id
                     and store_id = v_store.id and is_active) then
      raise exception 'Elige una variante de un producto de tu solicitud. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total de la solicitud debe ser mayor que cero.';
  end if;
  if v_subtotal > 50000 then
    raise exception 'La solicitud supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       customer_user_id,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       auth.uid(),
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'total', v_existing.total,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', v_store.name,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total, variant_id, variant_name)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty,
         p.price + coalesce(v.price_delta, 0),
         round(agg.qty * (p.price + coalesce(v.price_delta, 0)), 2),
         v.id, v.name
    from (
      select (value ->> 'product_id')::uuid as product_id,
             nullif(coalesce(value ->> 'variant_id',
                             value ->> 'product_variant_id'), '')::uuid
               as variant_id,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id
    left join public.product_variants v
      on v.id = agg.variant_id and v.product_id = p.id
         and v.store_id = v_store.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'total', v_subtotal,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'total', v_subtotal,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

-- 8) Historial de la cuenta: nombre de variante en los artículos ------------
create or replace function public.list_my_public_requests(p_limit integer default 50)
returns table (
  folio text,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  payment_method text,
  tracking_code uuid,
  created_at timestamptz,
  items jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.status, o.payment_status, o.total, s.name, s.slug,
         o.requested_payment_method, o.public_tracking_code, o.created_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', i.product_name,
                    'variant_name', i.variant_name,
                    'quantity', i.quantity,
                    'unit_price', i.unit_price)
                  order by i.created_at)
             from public.operation_items i
            where i.operation_id = o.id and i.store_id = o.store_id
         ), '[]'::jsonb)
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.channel = 'marketplace'
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- ===== supabase/migrations/20261229001100_order_flow.sql =====
-- APP RESTAURANTE — Flujo completo del pedido del cliente (29-dic-2026).
-- Especificación: docs/FLUJO_PEDIDO_CLIENTE.md (aprobada por Jordy).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el coordinador.
--
-- Decisiones:
-- * Configuración de entrega por tienda (interruptores domicilio/pick up/
--   comer dentro, costo y mínimo de envío, zonas en texto, tiempo estimado
--   y teléfono/WhatsApp de contacto). Defectos seguros para tiendas
--   existentes: pick up sí, domicilio y comer dentro no, envío $0. NO se
--   toca is_open ni ningún dato de Panorama Café: el dueño activa envíos y
--   contacto desde Configuración cuando quiera.
-- * El pedido sigue siendo una operación del motor transversal. Nuevo
--   estado «lista» entre en_ejecucion y finalizada (listo según entrega:
--   recoger / sale a domicilio / en mesa), con transiciones validadas por
--   el trigger existente. en_ejecucion ya NO salta directo a finalizada.
-- * total = subtotal - descuento + impuesto + delivery_fee. Precios y
--   costo de envío SIEMPRE desde la base; lo que mande el cliente se ignora.
-- * Sin pasarela: el pago nace pendiente y se registra con
--   register_operation_payment cuando el negocio cobra de verdad. Efectivo
--   exige caja abierta de la sucursal y genera movimiento de caja
--   'venta_efectivo' (igual que confirm_sale del POS); tarjeta/transferencia
--   solo dejan fila en payments, sin movimiento de caja.
-- * Alarma: acknowledged_at/by registran quién atendió y cuándo. Aceptar,
--   rechazar o cancelar desde el panel también cuentan como atendido.
-- * Cliente privado: al ACEPTAR un pedido marketplace se vincula/crea el
--   cliente de la cartera del negocio por teléfono (sin pisar su nombre).
--   Antes de aceptar no se crea nada: un pedido rechazado o de broma no
--   ensucia la cartera.
-- * anon sigue sin tablas base: solo vistas marketplace_* curadas y RPC
--   security definer con search_path fijo. La vista pública solo suma
--   datos de entrega/contacto que el cliente necesita para pedir y
--   contactar (el contacto lo configura el dueño sabiendo que es público).
-- * Compatibilidad: la RPC de 6 argumentos (app publicada anterior) queda
--   como envoltura que pide «recoger»; la nueva exige forma de entrega.

-- 1) Configuración de entrega en stores --------------------------------------
alter table public.stores
  add column if not exists offers_delivery boolean not null default false,
  add column if not exists delivery_fee numeric(12,2) not null default 0
    check (delivery_fee >= 0 and delivery_fee <= 10000),
  add column if not exists delivery_minimum numeric(12,2) not null default 0
    check (delivery_minimum >= 0 and delivery_minimum <= 50000),
  add column if not exists delivery_zones text not null default ''
    check (length(delivery_zones) <= 500),
  add column if not exists offers_pickup boolean not null default true,
  add column if not exists offers_dine_in boolean not null default false,
  add column if not exists prep_time_minutes integer
    check (prep_time_minutes is null
           or prep_time_minutes between 1 and 480),
  add column if not exists contact_phone text
    check (contact_phone is null or contact_phone ~ '^[0-9]{10}$'),
  add column if not exists contact_whatsapp text
    check (contact_whatsapp is null or contact_whatsapp ~ '^[0-9]{10}$');

comment on column public.stores.offers_delivery is
  'El negocio ofrece envíos a domicilio en pedidos de clientes. Por defecto false.';
comment on column public.stores.delivery_fee is
  'Costo de envío a domicilio configurado por el negocio; la RPC lo lee de aquí, nunca del cliente.';
comment on column public.stores.delivery_minimum is
  'Pedido mínimo (subtotal) para envío a domicilio; 0 = sin mínimo.';
comment on column public.stores.delivery_zones is
  'Zonas de reparto en texto simple que ve el cliente (sin mapas en esta fase).';
comment on column public.stores.offers_pickup is
  'El negocio ofrece pick up / pasar a recoger. Por defecto true (comportamiento anterior).';
comment on column public.stores.offers_dine_in is
  'El negocio ofrece comer dentro en pedidos de clientes. Por defecto false.';
comment on column public.stores.prep_time_minutes is
  'Tiempo estimado de preparación en minutos que se muestra al cliente.';
comment on column public.stores.contact_phone is
  'Teléfono público de contacto (10 dígitos) para el botón de llamada del cliente.';
comment on column public.stores.contact_whatsapp is
  'WhatsApp público de contacto (10 dígitos) para el botón wa.me del cliente.';

-- Si acepta pedidos en línea debe ofrecer al menos una forma de entrega.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'stores_fulfillment_offered_check'
       and conrelid = 'public.stores'::regclass
  ) then
    alter table public.stores
      add constraint stores_fulfillment_offered_check
      check (not accepts_public_requests
             or offers_delivery or offers_pickup or offers_dine_in);
  end if;
end $$;

-- 2) Datos del pedido en operations / operation_items -------------------------
alter table public.operations
  add column if not exists fulfillment_type text
    check (fulfillment_type is null
           or fulfillment_type in ('domicilio', 'recoger', 'comer_dentro')),
  add column if not exists delivery_address text
    check (delivery_address is null
           or length(trim(delivery_address)) between 1 and 300),
  add column if not exists delivery_references text
    check (delivery_references is null
           or length(delivery_references) <= 300),
  add column if not exists delivery_fee numeric(12,2) not null default 0
    check (delivery_fee >= 0),
  add column if not exists table_label text
    check (table_label is null or length(trim(table_label)) between 1 and 60),
  add column if not exists acknowledged_at timestamptz,
  add column if not exists acknowledged_by uuid
    references auth.users (id) on delete set null,
  add column if not exists status_reason text not null default ''
    check (length(status_reason) <= 300);

alter table public.operation_items
  add column if not exists notes text not null default ''
    check (length(notes) <= 200);

comment on column public.operations.fulfillment_type is
  'Forma de entrega elegida: domicilio, recoger (pick up) o comer_dentro. Null en operaciones internas anteriores.';
comment on column public.operations.delivery_fee is
  'Costo de envío cobrado en este pedido, copiado de stores.delivery_fee al enviar (snapshot).';
comment on column public.operations.acknowledged_at is
  'Cuándo se atendió la alarma de pedido nuevo (aceptar/rechazar/cancelar o «Ya lo estoy atendiendo»).';
comment on column public.operations.acknowledged_by is
  'Quién atendió la alarma de pedido nuevo.';
comment on column public.operations.status_reason is
  'Motivo de rechazo/cancelación visible para el cliente en su seguimiento.';
comment on column public.operation_items.notes is
  'Nota del cliente para esta línea («sin cebolla»).';

-- Bandeja/alarma: pedidos marketplace sin atender de cada tienda.
create index if not exists operations_unacknowledged_idx
  on public.operations (store_id, created_at)
  where channel = 'marketplace' and status = 'solicitada'
    and acknowledged_at is null;

-- 3) Estado «lista» y total con envío en los checks --------------------------
-- Los checks originales no tienen nombre fijo en el código: se localizan por
-- su definición y se reemplazan por versiones con nombre.
do $$
declare
  v_con record;
begin
  for v_con in
    select conname, pg_get_constraintdef(oid) as def
      from pg_constraint
     where conrelid = 'public.operations'::regclass and contype = 'c'
  loop
    if v_con.def like '%solicitada%' and v_con.def like '%finalizada%'
       and v_con.def not like '%lista%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
    if v_con.def like '%total%' and v_con.def like '%subtotal%'
       and v_con.def not like '%delivery_fee%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
  end loop;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_status_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_status_check
      check (status in ('solicitada', 'confirmada', 'en_ejecucion', 'lista',
                        'finalizada', 'rechazada', 'cancelada', 'vencida'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_total_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_total_check
      check (total = subtotal - discount + tax + delivery_fee);
  end if;
end $$;

-- 4) Guarda de transiciones con «lista» + atención de alarma no falsificable -
create or replace function public.guard_operation_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if old.status = 'finalizada' and new.status = 'cancelada'
       and old.operation_type = 'venta'
       and coalesce(current_setting('app.allow_sale_cancel', true), '') = 'on' then
      null; -- excepción controlada de cancel_operation (venta POS)
    elsif not (
      (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
      (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida')) or
      (old.status = 'en_ejecucion' and new.status in ('lista', 'cancelada')) or
      (old.status = 'lista'        and new.status in ('finalizada', 'cancelada'))
    ) then
      raise exception 'Transición inválida: % → %.', old.status, new.status;
    end if;
  end if;
  if new.store_id is distinct from old.store_id then
    raise exception 'Una operación no puede cambiar de establecimiento.';
  end if;
  -- La atención de la alarma solo se registra una vez, por la persona en
  -- sesión y con la hora actual: nadie firma por otro ni pone hora falsa.
  if new.acknowledged_at is distinct from old.acknowledged_at
     or new.acknowledged_by is distinct from old.acknowledged_by then
    if old.acknowledged_at is not null
       or new.acknowledged_by is distinct from auth.uid()
       or new.acknowledged_at is null
       or new.acknowledged_at < now() - interval '5 minutes'
       or new.acknowledged_at > now() + interval '1 minute' then
      raise exception 'La atención del pedido solo la registra quien lo atiende, una sola vez.';
    end if;
  end if;
  return new;
end;
$$;

-- 5) Vista pública: entrega y contacto que el cliente necesita ---------------
-- Columnas AL FINAL para que create or replace view sea compatible.
create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open,
  s.accepts_public_requests,
  s.public_payment_methods,
  s.offers_delivery,
  s.delivery_fee,
  s.delivery_minimum,
  s.delivery_zones,
  s.offers_pickup,
  s.offers_dine_in,
  s.prep_time_minutes,
  s.contact_phone,
  s.contact_whatsapp
from public.stores s
where s.is_public and s.is_active;

revoke all on public.marketplace_stores from public;
grant select on public.marketplace_stores to anon, authenticated;

-- 6) RPC de envío del pedido con forma de entrega ----------------------------
-- p_items: [{"product_id": uuid, "variant_id"?: uuid, "quantity": entero,
--            "note"?: "sin cebolla"}]. Precios, envío y total salen de la
-- base; cualquier precio/costo que mande el cliente se ignora.
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text,
  p_fulfillment_type text,
  p_delivery_address text,
  p_delivery_references text,
  p_table_label text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_existing public.operations%rowtype;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_note text;
  v_unit_price numeric(12,2);
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_address text;
  v_references text;
  v_table_label text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_delivery_fee numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
begin
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  v_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;

  if p_fulfillment_type is null
     or p_fulfillment_type not in ('domicilio', 'recoger', 'comer_dentro') then
    raise exception 'Elige cómo quieres recibir tu pedido.';
  end if;

  -- Dirección solo para domicilio (obligatoria); en las demás formas no se
  -- guarda dirección alguna aunque el cliente la mande.
  v_address := trim(regexp_replace(
    coalesce(p_delivery_address, ''), '\s+', ' ', 'g'));
  v_references := trim(regexp_replace(
    coalesce(p_delivery_references, ''), '\s+', ' ', 'g'));
  v_table_label := trim(regexp_replace(
    coalesce(p_table_label, ''), '\s+', ' ', 'g'));
  if p_fulfillment_type = 'domicilio' then
    if length(v_address) < 8 or length(v_address) > 300
       or v_address ~ '[[:cntrl:]]' then
      raise exception 'Escribe la dirección de entrega completa (calle, número y colonia).';
    end if;
    if length(v_references) > 300 or v_references ~ '[[:cntrl:]]' then
      raise exception 'Las referencias pueden tener hasta 300 caracteres.';
    end if;
    v_table_label := null;
  elsif p_fulfillment_type = 'comer_dentro' then
    if length(v_table_label) > 60 or v_table_label ~ '[[:cntrl:]]' then
      raise exception 'La mesa indicada puede tener hasta 60 caracteres.';
    end if;
    v_address := null;
    v_references := null;
    if v_table_label = '' then v_table_label := null; end if;
  else
    v_address := null;
    v_references := null;
    v_table_label := null;
  end if;

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu pedido.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'El pedido puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null
       and coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Una variante del pedido no es válida.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    if v_item ? 'note' and jsonb_typeof(v_item -> 'note') <> 'string'
       and jsonb_typeof(v_item -> 'note') <> 'null' then
      raise exception 'La nota de un producto no es válida.';
    end if;
    v_note := trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g'));
    if length(v_note) > 200 or v_note ~ '[[:cntrl:]]' then
      raise exception 'La nota de cada producto puede tener hasta 200 caracteres.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;

  -- Bloqueo de la fila: serializa pedidos de esta tienda para idempotencia,
  -- antiabuso y configuración vigente (abierta/acepta/entrega/pagos).
  select * into v_store from public.stores where id = v_store.id for update;

  select * into v_existing from public.operations
   where store_id = v_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.channel <> 'marketplace' then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'subtotal', v_existing.subtotal,
      'delivery_fee', v_existing.delivery_fee,
      'total', v_existing.total,
      'fulfillment_type', v_existing.fulfillment_type,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta pedidos en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para pedidos en línea.';
  end if;
  if (p_fulfillment_type = 'domicilio' and not v_store.offers_delivery)
     or (p_fulfillment_type = 'recoger' and not v_store.offers_pickup)
     or (p_fulfillment_type = 'comer_dentro' and not v_store.offers_dine_in) then
    raise exception 'Esta tienda no ofrece esa forma de entrega. Elige otra de las opciones disponibles.';
  end if;

  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir pedidos.';
  end if;

  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varios pedidos recientes a esta tienda. Espera unos minutos antes de enviar otro.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchos pedidos en poco tiempo. Inténtalo en unos minutos.';
  end if;

  -- Productos/variantes de ESA tienda, disponibles; precio desde la base.
  -- Líneas iguales (producto+variante+nota) se suman, tope 99.
  for v_product_id, v_variant_id, v_note, v_qty in
    select (value ->> 'product_id')::uuid,
           nullif(coalesce(value ->> 'variant_id',
                           value ->> 'product_variant_id'), '')::uuid,
           trim(regexp_replace(coalesce(value ->> 'note', ''),
                               '\s+', ' ', 'g')),
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2, 3
     order by 1, 2, 3
  loop
    if v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    select * into v_product from public.products
     where id = v_product_id and store_id = v_store.id
     for share;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = v_store.id
       for share;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'Una variante ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id
                     and store_id = v_store.id and is_active) then
      raise exception 'Elige una variante de un producto de tu pedido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total del pedido debe ser mayor que cero.';
  end if;

  -- Envío y mínimo desde la configuración de la tienda, nunca del cliente.
  if p_fulfillment_type = 'domicilio' then
    if v_subtotal < v_store.delivery_minimum then
      raise exception 'El pedido mínimo para envío a domicilio es de $% en productos. Agrega más productos o elige otra forma de entrega.',
        trim(to_char(v_store.delivery_minimum, 'FM999999990.00'));
    end if;
    v_delivery_fee := v_store.delivery_fee;
  end if;
  v_total := v_subtotal + v_delivery_fee;
  if v_total > 50000 then
    raise exception 'El pedido supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       customer_user_id, fulfillment_type, delivery_address,
       delivery_references, delivery_fee, table_label,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       auth.uid(), p_fulfillment_type, v_address,
       nullif(v_references, ''), v_delivery_fee, v_table_label,
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_total, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'subtotal', v_existing.subtotal,
        'delivery_fee', v_existing.delivery_fee,
        'total', v_existing.total,
        'fulfillment_type', v_existing.fulfillment_type,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', v_store.name,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total, variant_id, variant_name, notes)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty,
         p.price + coalesce(v.price_delta, 0),
         round(agg.qty * (p.price + coalesce(v.price_delta, 0)), 2),
         v.id, v.name, agg.note
    from (
      select (value ->> 'product_id')::uuid as product_id,
             nullif(coalesce(value ->> 'variant_id',
                             value ->> 'product_variant_id'), '')::uuid
               as variant_id,
             trim(regexp_replace(coalesce(value ->> 'note', ''),
                                 '\s+', ' ', 'g')) as note,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2, 3
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id
    left join public.product_variants v
      on v.id = agg.variant_id and v.product_id = p.id
         and v.store_id = v_store.id;

  -- Auditoría sin datos de contacto ni dirección: folio, montos y entrega.
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'subtotal', v_subtotal,
                        'delivery_fee', v_delivery_fee, 'total', v_total,
                        'fulfillment_type', p_fulfillment_type,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'subtotal', v_subtotal,
    'delivery_fee', v_delivery_fee,
    'total', v_total,
    'fulfillment_type', p_fulfillment_type,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

comment on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text) is
  'Pedido público del marketplace con forma de entrega: valida tienda abierta/aceptando, entrega ofrecida, pago habilitado, productos/variantes y dirección en el servidor; precios y envío desde la base; sin cobro ni descuento de inventario.';

-- Compatibilidad con la app anterior (6 argumentos): recoger, sin dirección.
-- Si la tienda ya no ofrece recoger, la RPC nueva lo rechaza con explicación.
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.create_public_request(
    p_store_slug, p_customer_name, p_customer_phone, p_payment_method,
    p_items, p_idempotency_key, 'recoger', '', '', '');
$$;

-- 7) Seguimiento por código: estado legible, entrega, productos, contacto ---
-- Solo con el código uuid no adivinable. Nunca nombre/teléfono del cliente.
create or replace function public.get_public_request_status(
  p_tracking_code uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'subtotal', o.subtotal,
           'delivery_fee', o.delivery_fee,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'payment_method', o.requested_payment_method,
           'fulfillment_type', o.fulfillment_type,
           'delivery_address', o.delivery_address,
           'delivery_references', o.delivery_references,
           'table_label', o.table_label,
           'prep_time_minutes', s.prep_time_minutes,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'created_at', o.created_at,
           'updated_at', o.updated_at,
           'items', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'name', i.product_name,
                      'variant_name', i.variant_name,
                      'note', i.notes,
                      'quantity', i.quantity,
                      'unit_price', i.unit_price,
                      'line_total', i.line_total)
                    order by i.created_at)
               from public.operation_items i
              where i.operation_id = o.id and i.store_id = o.store_id
           ), '[]'::jsonb))
    into v_result
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.channel = 'marketplace';
  return v_result; -- null si el código no existe: no se revela nada más
end;
$$;

comment on function public.get_public_request_status(uuid) is
  'Seguimiento público por código uuid: estado, entrega, productos con notas, total, pago y contacto del negocio. Sin nombre ni teléfono del cliente.';

-- 8) Cancelación del cliente: solo en «Orden recibida» (solicitada) ----------
create or replace function public.cancel_public_request(
  p_tracking_code uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_reason text;
begin
  if p_tracking_code is null then
    raise exception 'No encontramos un pedido con ese código de seguimiento.';
  end if;
  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) > 300 or v_reason ~ '[[:cntrl:]]' then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  select * into v_op from public.operations
   where public_tracking_code = p_tracking_code
     and channel = 'marketplace'
   for update;
  if not found then
    raise exception 'No encontramos un pedido con ese código de seguimiento.';
  end if;
  if v_op.status = 'cancelada' then
    return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status <> 'solicitada' then
    raise exception 'Tu pedido ya fue aceptado por el negocio y no se puede cancelar desde aquí. Contacta al negocio para cancelarlo.';
  end if;
  update public.operations
     set status = 'cancelada',
         status_reason = case when v_reason <> '' then v_reason
                              else 'Cancelado por el cliente.' end
   where id = v_op.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'cancel_public_request', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

comment on function public.cancel_public_request(uuid, text) is
  'El cliente cancela su pedido por código de seguimiento solo mientras está en Orden recibida (solicitada).';

-- 9) Atención de la alarma: «Ya lo estoy atendiendo» registrado --------------
create or replace function public.acknowledge_public_request(
  p_operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
begin
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'El pedido no existe.';
  end if;
  if not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para atender pedidos de este establecimiento.';
  end if;
  if v_op.channel <> 'marketplace' then
    raise exception 'Solo los pedidos de clientes tienen alarma de atención.';
  end if;
  if v_op.acknowledged_at is not null then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'acknowledged_at', v_op.acknowledged_at,
      'acknowledged_by', v_op.acknowledged_by,
      'idempotent_replay', true);
  end if;
  if v_op.status <> 'solicitada' then
    raise exception 'Este pedido ya no está esperando atención.';
  end if;
  update public.operations
     set acknowledged_at = now(), acknowledged_by = auth.uid()
   where id = v_op.id
   returning * into v_op;
  insert into public.operation_history
    (store_id, operation_id, from_status, to_status, payment_status, note,
     created_by)
  values
    (v_op.store_id, v_op.id, v_op.status, v_op.status, v_op.payment_status,
     'Pedido atendido desde la alarma del panel.', auth.uid());
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'acknowledge_public_request', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'acknowledged_at', v_op.acknowledged_at,
    'acknowledged_by', v_op.acknowledged_by,
    'idempotent_replay', false);
end;
$$;

comment on function public.acknowledge_public_request(uuid) is
  'Registra quién atiende un pedido nuevo (acknowledged_at/by) y detiene la alarma sin aceptar ni rechazar todavía.';

-- 10) Cobro registrado conectado a caja ---------------------------------------
-- Efectivo: exige caja abierta de la sucursal y genera movimiento
-- 'venta_efectivo' por el total (consistente con confirm_sale del POS).
-- Tarjeta/transferencia/otro: solo fila en payments, sin movimiento de caja.
create or replace function public.register_operation_payment(
  p_operation_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_cash_session uuid;
  v_payment_id uuid;
begin
  if p_method is null
     or p_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Elige un método de pago válido.';
  end if;
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'El pedido no existe.';
  end if;
  if not public.has_store_permission(v_op.store_id, 'operations.write')
     or not public.has_store_permission(v_op.store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar cobros de este establecimiento.';
  end if;
  if v_op.payment_status = 'pagada' then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'payment_status', 'pagada', 'total', v_op.total,
      'cash_movement', false, 'idempotent_replay', true);
  end if;
  if v_op.status not in ('confirmada', 'en_ejecucion', 'lista', 'finalizada') then
    raise exception 'Primero acepta el pedido para poder registrar su cobro.';
  end if;
  if v_op.total <= 0 then
    raise exception 'El total del pedido debe ser mayor que cero para cobrarlo.';
  end if;

  if p_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  insert into public.payments
    (store_id, operation_id, method, amount, received_by)
  values (v_op.store_id, v_op.id, p_method, v_op.total, auth.uid())
  returning id into v_payment_id;

  if p_method = 'efectivo' then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason,
       created_by)
    values
      (v_op.store_id, v_cash_session, v_op.id, 'venta_efectivo', v_op.total,
       'Cobro en efectivo del pedido ' || coalesce(v_op.folio, ''),
       auth.uid());
  end if;

  update public.operations set payment_status = 'pagada' where id = v_op.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'register_operation_payment', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'method', p_method,
                                 'total', v_op.total,
                                 'cash_movement', p_method = 'efectivo'));

  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'payment_id', v_payment_id, 'payment_status', 'pagada',
    'total', v_op.total, 'method', p_method,
    'cash_movement', p_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;

comment on function public.register_operation_payment(uuid, text) is
  'Registra el cobro real de un pedido: payments append-only + eje de pago; efectivo exige caja abierta y genera movimiento de caja. Sin pasarela.';

-- 11) Transiciones del negocio: motivo, atención y cliente vinculado ---------
create or replace function public.transition_operation(
  p_operation_id uuid,
  p_new_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_note text;
  v_customer_id uuid;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para modificar operaciones.';
  end if;
  if p_new_status = 'cancelada' then
    raise exception 'Para cancelar usa cancel_operation, que revierte efectos.';
  end if;
  if p_new_status not in ('confirmada', 'en_ejecucion', 'lista',
                          'finalizada', 'rechazada', 'vencida') then
    raise exception 'Estado no válido: %.', coalesce(p_new_status, '');
  end if;
  v_note := trim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g'));
  if length(v_note) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if p_new_status = 'rechazada' and v_note = '' then
    raise exception 'Escribe el motivo del rechazo para avisarle al cliente.';
  end if;

  -- Al aceptar un pedido de cliente entra a la cartera privada por teléfono
  -- (sin pisar el nombre de un cliente ya registrado).
  if p_new_status = 'confirmada' and v_op.channel = 'marketplace'
     and v_op.customer_id is null
     and coalesce(v_op.customer_phone, '') ~ '^[0-9]{10}$' then
    insert into public.customers (store_id, name, phone)
    values (v_op.store_id,
            case when trim(v_op.customer_name) <> ''
                 then v_op.customer_name else 'Cliente' end,
            v_op.customer_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = v_op.store_id and phone = v_op.customer_phone
       and is_active;
  end if;

  -- La validez de la transición la impone guard_operation_transition.
  -- Aceptar/rechazar también atiende la alarma (si nadie la atendió antes).
  update public.operations
     set status = p_new_status,
         customer_id = coalesce(customer_id, v_customer_id),
         acknowledged_at = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         status_reason = case
           when p_new_status in ('rechazada', 'vencida') and v_note <> ''
           then v_note else status_reason end
   where id = v_op.id;

  if v_note <> '' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, note, created_by)
    values (v_op.store_id, v_op.id, v_op.status, p_new_status,
            v_op.payment_status, v_note, auth.uid());
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'transition_operation', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'from', v_op.status,
                                 'to', p_new_status));
  return jsonb_build_object('operation_id', v_op.id, 'status', p_new_status);
end;
$$;

-- 12) Cancelación del negocio: motivo visible y reversión de cobro/caja ------
create or replace function public.cancel_operation(
  p_operation_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_item record;
  v_stock numeric;
  v_cash_session uuid;
  v_reason text;
  v_cash_paid boolean;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'venta' then
    if not public.has_store_permission(v_op.store_id, 'sales.cancel') then
      raise exception 'Sin permiso para cancelar ventas.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para cancelar operaciones.';
  end if;

  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if v_op.channel = 'marketplace' and v_reason = '' then
    raise exception 'Escribe el motivo de la cancelación para avisarle al cliente.';
  end if;

  if v_op.status = 'cancelada' then
    return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status in ('rechazada', 'vencida') then
    raise exception 'Una operación % ya no se puede cancelar.', v_op.status;
  end if;
  if v_op.status = 'finalizada' and v_op.operation_type <> 'venta' then
    raise exception 'Un pedido entregado ya no se puede cancelar.';
  end if;

  -- Reembolso en efectivo: necesita caja abierta para registrar la salida;
  -- sin ella se bloquea la cancelación en vez de perder el movimiento.
  select exists (
    select 1 from public.cash_movements
     where operation_id = v_op.id and movement_type = 'venta_efectivo'
  ) into v_cash_paid;
  if v_cash_paid and v_op.payment_status = 'pagada' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal para registrar el reembolso en efectivo antes de cancelar.';
    end if;
  end if;

  if v_op.operation_type = 'venta' then
    for v_item in
      select oi.product_id, oi.quantity
        from public.operation_items oi
        join public.products p on p.id = oi.product_id
       where oi.operation_id = v_op.id and p.track_inventory
    loop
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_item.quantity
       where branch_id = v_op.branch_id and product_id = v_item.product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, v_op.id,
              'cancelacion_venta', v_item.quantity, v_stock,
              coalesce(nullif(v_reason, ''), 'Cancelación de venta'), auth.uid());
    end loop;
  end if;

  -- Cobro revertido en cualquier tipo de operación (venta o pedido).
  if v_op.payment_status = 'pagada' then
    update public.payments set status = 'reembolsado'
     where operation_id = v_op.id and status = 'completado';
    if v_cash_paid and v_cash_session is not null and v_op.total > 0 then
      insert into public.cash_movements
        (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
      values (v_op.store_id, v_cash_session, v_op.id, 'reembolso', v_op.total,
              coalesce(nullif(v_reason, ''), 'Reembolso por cancelación'), auth.uid());
    end if;
  end if;

  perform set_config('app.allow_sale_cancel', 'on', true);
  update public.operations
     set status = 'cancelada',
         payment_status = case when payment_status = 'pagada'
                               then 'reembolsada' else payment_status end,
         status_reason = case when v_reason <> '' then v_reason
                              else status_reason end,
         acknowledged_at = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         notes = case when v_reason <> ''
                      then notes || ' [Cancelada: ' || v_reason || ']' else notes end
   where id = v_op.id;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_op.store_id, auth.uid(), 'cancel_operation', 'operations', v_op.id,
          jsonb_build_object('folio', v_op.folio, 'reason', v_reason));

  return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- 13) Historial de la cuenta: entrega, motivo, notas y contacto --------------
drop function if exists public.list_my_public_requests(integer);
create function public.list_my_public_requests(p_limit integer default 50)
returns table (
  folio text,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  payment_method text,
  tracking_code uuid,
  created_at timestamptz,
  items jsonb,
  fulfillment_type text,
  subtotal numeric,
  delivery_fee numeric,
  status_reason text,
  contact_phone text,
  contact_whatsapp text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.status, o.payment_status, o.total, s.name, s.slug,
         o.requested_payment_method, o.public_tracking_code, o.created_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', i.product_name,
                    'variant_name', i.variant_name,
                    'note', i.notes,
                    'quantity', i.quantity,
                    'unit_price', i.unit_price)
                  order by i.created_at)
             from public.operation_items i
            where i.operation_id = o.id and i.store_id = o.store_id
         ), '[]'::jsonb),
         o.fulfillment_type, o.subtotal, o.delivery_fee, o.status_reason,
         s.contact_phone, s.contact_whatsapp
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.channel = 'marketplace'
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- 14) Grants mínimos ----------------------------------------------------------
revoke all on public.operations, public.customers, public.payments
  from public, anon;
revoke execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  from public;
revoke execute on function
  public.create_public_request(
    text, text, text, text, jsonb, text, text, text, text, text)
  from public;
revoke execute on function public.get_public_request_status(uuid) from public;
revoke execute on function public.cancel_public_request(uuid, text) from public;
revoke execute on function public.acknowledge_public_request(uuid)
  from public, anon;
revoke execute on function public.register_operation_payment(uuid, text)
  from public, anon;
revoke execute on function public.transition_operation(uuid, text, text)
  from public, anon;
revoke execute on function public.cancel_operation(uuid, text)
  from public, anon;
revoke execute on function public.list_my_public_requests(integer)
  from public, anon;

grant execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  to anon, authenticated;
grant execute on function
  public.create_public_request(
    text, text, text, text, jsonb, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;
grant execute on function public.cancel_public_request(uuid, text)
  to anon, authenticated;
grant execute on function public.acknowledge_public_request(uuid)
  to authenticated;
grant execute on function public.register_operation_payment(uuid, text)
  to authenticated;
grant execute on function public.transition_operation(uuid, text, text)
  to authenticated;
grant execute on function public.cancel_operation(uuid, text)
  to authenticated;
grant execute on function public.list_my_public_requests(integer)
  to authenticated;

-- ===== supabase/migrations/20261229001200_menu_extras.sql =====
-- APP RESTAURANTE — Menú agrupado con extras + corrección cocina (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el coordinador.
--
-- Decisiones (correcciones pedidas por Jordy tras probar la app):
-- * El GRUPO del menú es el producto («Tortas») y sus OPCIONES son las
--   variantes existentes con precio final propio («quesillo» $50,
--   «tasajo con quesillo» $55). No se crea una tabla de grupos paralela:
--   reagrupar = crear el grupo con opciones y desactivar los productos
--   sueltos (procedimiento en docs/MENU_AGRUPADO_EXTRAS.md, sin borrar
--   historial: operation_items guarda snapshot de nombre/opción/extras).
-- * EXTRAS nuevos (product_extras): precio ADICIONAL fijo por unidad
--   («chorizo extra» +$15, «queso extra» +$10), marcables una vez por
--   unidad. Editables con products.write (propietario/admin/empleado con
--   permiso), con disponibilidad y orden, igual que las opciones.
-- * El cliente/POS solo manda ids de extras: pertenencia al grupo,
--   disponibilidad y precio se validan y cobran DESDE LA BASE en
--   create_public_request, confirm_sale y create_internal_operation.
--   Cualquier precio manipulado en el payload se ignora.
-- * Snapshot en operation_items.extras (jsonb [{id,name,price}]);
--   unit_price ya incluye opción + extras (line_total intacto).
-- * BUG COCINA (causa raíz): el plan de prueba «basico» no incluye el
--   módulo gastronomia y create_store_with_owner solo activaba módulos
--   del plan, así que Pedidos y cocina no existía en el panel aunque la
--   alarma (consulta directa a operations) sí sonaba; además la UI caía
--   en silencio a Resumen. Corrección: tiendas de comida nacen con
--   gastronomia activado y las que ya aceptan pedidos en línea lo reciben
--   aquí (idempotente, sin tocar contracted). La UI además ya no cae en
--   silencio y la alarma abre directo en el pedido.
-- * anon sigue sin tablas base: solo la vista marketplace_product_extras.

-- 1) Extras por grupo --------------------------------------------------------
create table if not exists public.product_extras (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  product_id   uuid not null,
  name         text not null check (length(trim(name)) between 1 and 120),
  price        numeric(12,2) not null default 0 check (price >= 0),
  is_available boolean not null default true,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, store_id),
  unique (product_id, name),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index if not exists product_extras_product_idx
  on public.product_extras (product_id, sort_order);
create index if not exists product_extras_store_id_idx
  on public.product_extras (store_id);

comment on table public.product_extras is
  'Extras marcables de un grupo del menú con precio adicional por unidad (ej. chorizo extra +$15).';
comment on column public.product_extras.price is
  'Precio ADICIONAL por unidad; el servidor cobra este valor, nunca uno del cliente.';
comment on column public.product_extras.is_available is
  'Disponible para venta/pedido. is_active=false es extra retirado del menú.';

drop trigger if exists product_extras_set_updated_at on public.product_extras;
create trigger product_extras_set_updated_at
  before update on public.product_extras
  for each row execute function public.set_updated_at();
drop trigger if exists product_extras_audit on public.product_extras;
create trigger product_extras_audit
  after insert or update or delete on public.product_extras
  for each row execute function public.log_audit();

alter table public.product_extras enable row level security;
drop policy if exists product_extras_select on public.product_extras;
create policy product_extras_select on public.product_extras
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_extras_write on public.product_extras;
create policy product_extras_write on public.product_extras
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_extras from public, anon;
grant select, insert, update, delete on public.product_extras to authenticated;

-- 2) Snapshot de extras en las líneas ----------------------------------------
alter table public.operation_items
  add column if not exists extras jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'operation_items_extras_array_check'
       and conrelid = 'public.operation_items'::regclass
  ) then
    alter table public.operation_items
      add constraint operation_items_extras_array_check
      check (jsonb_typeof(extras) = 'array'
             and jsonb_array_length(extras) <= 10);
  end if;
end $$;
comment on column public.operation_items.extras is
  'Snapshot de extras de la línea [{id,name,price}] por unidad; unit_price ya los incluye.';

-- 3) Vista pública de extras (columnas curadas, sin costo/stock) -------------
create or replace view public.marketplace_product_extras as
select
  e.id,
  e.product_id,
  e.store_id,
  e.name,
  e.price,
  e.is_available,
  e.sort_order
from public.product_extras e
join public.products p
  on p.id = e.product_id and p.store_id = e.store_id
join public.stores s on s.id = e.store_id
where s.is_public and s.is_active and p.is_active and e.is_active;

revoke all on public.marketplace_product_extras from public;
grant select on public.marketplace_product_extras to anon, authenticated;

-- 4) Validación de extras de una línea (uso interno de las RPC) --------------
-- Devuelve total adicional y snapshot desde la base. Rechaza extra ajeno
-- (de otro grupo/tienda), retirado, no disponible o duplicado.
create or replace function public.validate_line_extras(
  p_store_id uuid,
  p_product_id uuid,
  p_extra_ids jsonb,
  p_product_name text default ''
)
returns table (extras_total numeric, extras_snapshot jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_distinct integer;
begin
  if p_extra_ids is null or jsonb_typeof(p_extra_ids) <> 'array' then
    raise exception 'Los extras de «%» no son válidos. Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  v_count := jsonb_array_length(p_extra_ids);
  if v_count > 10 then
    raise exception 'Cada producto puede llevar hasta 10 extras.';
  end if;
  if v_count = 0 then
    return query select 0::numeric, '[]'::jsonb;
    return;
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(p_extra_ids) e
     where e !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  ) then
    raise exception 'Un extra de «%» no es válido. Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  select count(distinct e) into v_distinct
    from jsonb_array_elements_text(p_extra_ids) e;
  if v_distinct <> v_count then
    raise exception 'Hay extras repetidos en «%». Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  if exists (
    select 1
      from jsonb_array_elements_text(p_extra_ids) wanted(id)
      left join public.product_extras e
        on e.id = wanted.id::uuid
       and e.store_id = p_store_id
       and e.product_id = p_product_id
       and e.is_active
       and e.is_available
     where e.id is null
  ) then
    raise exception 'Un extra de «%» ya no está disponible. Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  return query
    select coalesce(sum(e.price), 0)::numeric,
           coalesce(jsonb_agg(
             jsonb_build_object('id', e.id, 'name', e.name, 'price', e.price)
             order by e.sort_order, e.name), '[]'::jsonb)
      from jsonb_array_elements_text(p_extra_ids) wanted(id)
      join public.product_extras e
        on e.id = wanted.id::uuid
       and e.store_id = p_store_id
       and e.product_id = p_product_id;
end;
$$;
revoke execute on function public.validate_line_extras(uuid, uuid, jsonb, text)
  from public, anon, authenticated;

-- 5) Guardar grupo + opciones + extras (editor del panel) --------------------
-- p_extras: [{id?, name, price (ADICIONAL), available}] — los extras
-- activos que no vengan se desactivan (no se borran).
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb,
  p_extras jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text;
  v_price numeric(12,2);
  v_category_id uuid;
  v_variant jsonb;
  v_variant_id uuid;
  v_variant_name text;
  v_variant_price numeric(12,2);
  v_seen uuid[] := '{}';
  v_order integer := 0;
  v_extra jsonb;
  v_extra_id uuid;
  v_extra_name text;
  v_extra_price numeric(12,2);
  v_seen_extras uuid[] := '{}';
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar el menú/catálogo.';
  end if;
  if p_product is null or jsonb_typeof(p_product) <> 'object' then
    raise exception 'Datos del producto no válidos.';
  end if;
  if p_variants is null or jsonb_typeof(p_variants) <> 'array'
     or jsonb_array_length(p_variants) > 50 then
    raise exception 'Las opciones no son válidas (máximo 50 por grupo).';
  end if;
  if p_extras is null or jsonb_typeof(p_extras) <> 'array'
     or jsonb_array_length(p_extras) > 50 then
    raise exception 'Los extras no son válidos (máximo 50 por grupo).';
  end if;
  v_name := trim(coalesce(p_product ->> 'name', ''));
  if length(v_name) < 1 or length(v_name) > 160 then
    raise exception 'El nombre del producto es obligatorio (máx. 160 caracteres).';
  end if;
  if jsonb_typeof(p_product -> 'price') is distinct from 'number' then
    raise exception 'El precio debe ser un número válido.';
  end if;
  v_price := (p_product ->> 'price')::numeric;
  if v_price < 0 then
    raise exception 'El precio no puede ser negativo.';
  end if;
  v_category_id := nullif(p_product ->> 'category_id', '')::uuid;
  if v_category_id is not null and not exists (
    select 1 from public.categories
     where id = v_category_id and store_id = p_store_id
  ) then
    raise exception 'La categoría no pertenece a este establecimiento.';
  end if;
  v_id := nullif(p_product ->> 'id', '')::uuid;
  if v_id is not null and not exists (
    select 1 from public.products where id = v_id and store_id = p_store_id
  ) then
    raise exception 'El producto no pertenece a este establecimiento.';
  end if;

  insert into public.products (
    id, store_id, category_id, name, description, kind, sku, price, cost,
    unit, min_stock, track_inventory, is_available, is_active, image_url)
  values (
    coalesce(v_id, gen_random_uuid()), p_store_id, v_category_id, v_name,
    coalesce(p_product ->> 'description', ''),
    case when p_product ->> 'kind' = 'servicio' then 'servicio' else 'producto' end,
    nullif(trim(coalesce(p_product ->> 'sku', '')), ''),
    v_price,
    greatest(coalesce((p_product ->> 'cost')::numeric, 0), 0),
    coalesce(nullif(trim(p_product ->> 'unit'), ''), 'pieza'),
    greatest(coalesce((p_product ->> 'min_stock')::numeric, 0), 0),
    coalesce((p_product ->> 'track_inventory')::boolean, true),
    coalesce((p_product ->> 'is_available')::boolean, true),
    coalesce((p_product ->> 'is_active')::boolean, true),
    nullif(trim(coalesce(p_product ->> 'image_url', '')), ''))
  on conflict (id) do update set
    category_id = excluded.category_id,
    name = excluded.name,
    description = excluded.description,
    kind = excluded.kind,
    sku = excluded.sku,
    price = excluded.price,
    cost = excluded.cost,
    unit = excluded.unit,
    min_stock = excluded.min_stock,
    track_inventory = excluded.track_inventory,
    is_available = excluded.is_available,
    is_active = excluded.is_active,
    image_url = excluded.image_url
  returning id into v_id;

  for v_variant in select value from jsonb_array_elements(p_variants) loop
    v_variant_name := trim(coalesce(v_variant ->> 'name', ''));
    if length(v_variant_name) < 1 or length(v_variant_name) > 120 then
      raise exception 'Cada variante necesita nombre (máx. 120 caracteres).';
    end if;
    if jsonb_typeof(v_variant -> 'price') is distinct from 'number' then
      raise exception 'El precio de la variante «%» debe ser un número válido.', v_variant_name;
    end if;
    v_variant_price := (v_variant ->> 'price')::numeric;
    if v_variant_price < 0 then
      raise exception 'El precio de la variante «%» no puede ser negativo.', v_variant_name;
    end if;
    v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
    if v_variant_id is not null and not exists (
      select 1 from public.product_variants
       where id = v_variant_id and store_id = p_store_id
         and product_id = v_id
    ) then
      raise exception 'La variante «%» no pertenece a este producto.', v_variant_name;
    end if;
    insert into public.product_variants (
      id, store_id, product_id, name, price_delta, is_available,
      is_active, sort_order)
    values (
      coalesce(v_variant_id, gen_random_uuid()), p_store_id, v_id,
      v_variant_name, v_variant_price - v_price,
      coalesce((v_variant ->> 'available')::boolean, true), true, v_order)
    on conflict (id) do update set
      name = excluded.name,
      price_delta = excluded.price_delta,
      is_available = excluded.is_available,
      is_active = true,
      sort_order = excluded.sort_order
    returning id into v_variant_id;
    v_seen := v_seen || v_variant_id;
    v_order := v_order + 1;
  end loop;

  -- Opciones que el editor quitó: se desactivan, nunca se borran.
  update public.product_variants
     set is_active = false
   where product_id = v_id and store_id = p_store_id and is_active
     and not (id = any (v_seen));

  -- Extras del grupo (precio ADICIONAL por unidad).
  v_order := 0;
  for v_extra in select value from jsonb_array_elements(p_extras) loop
    v_extra_name := trim(coalesce(v_extra ->> 'name', ''));
    if length(v_extra_name) < 1 or length(v_extra_name) > 120 then
      raise exception 'Cada extra necesita nombre (máx. 120 caracteres).';
    end if;
    if jsonb_typeof(v_extra -> 'price') is distinct from 'number' then
      raise exception 'El precio adicional del extra «%» debe ser un número válido.', v_extra_name;
    end if;
    v_extra_price := (v_extra ->> 'price')::numeric;
    if v_extra_price < 0 then
      raise exception 'El precio adicional del extra «%» no puede ser negativo.', v_extra_name;
    end if;
    v_extra_id := nullif(v_extra ->> 'id', '')::uuid;
    if v_extra_id is not null and not exists (
      select 1 from public.product_extras
       where id = v_extra_id and store_id = p_store_id
         and product_id = v_id
    ) then
      raise exception 'El extra «%» no pertenece a este grupo.', v_extra_name;
    end if;
    insert into public.product_extras (
      id, store_id, product_id, name, price, is_available,
      is_active, sort_order)
    values (
      coalesce(v_extra_id, gen_random_uuid()), p_store_id, v_id,
      v_extra_name, v_extra_price,
      coalesce((v_extra ->> 'available')::boolean, true), true, v_order)
    on conflict (id) do update set
      name = excluded.name,
      price = excluded.price,
      is_available = excluded.is_available,
      is_active = true,
      sort_order = excluded.sort_order
    returning id into v_extra_id;
    v_seen_extras := v_seen_extras || v_extra_id;
    v_order := v_order + 1;
  end loop;

  -- Extras que el editor quitó: se desactivan, nunca se borran.
  update public.product_extras
     set is_active = false
   where product_id = v_id and store_id = p_store_id and is_active
     and not (id = any (v_seen_extras));

  return v_id;
end;
$$;

-- Compatibilidad con la app anterior (3 argumentos): sin extras.
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb default '[]'::jsonb
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.save_catalog_product(p_store_id, p_product, p_variants, '[]'::jsonb);
$$;

-- 6) Importar catálogo con extras (CSV ampliado; el anterior sigue válido) ---
create or replace function public.import_catalog(
  p_store_id uuid,
  p_products jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_variant jsonb;
  v_category_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_price numeric(12,2);
  v_variant_price numeric(12,2);
  v_order integer;
  v_new_products integer := 0;
  v_updated_products integer := 0;
  v_new_variants integer := 0;
  v_updated_variants integer := 0;
  v_new_categories integer := 0;
  v_extra jsonb;
  v_extra_id uuid;
  v_new_extras integer := 0;
  v_updated_extras integer := 0;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para importar el menú/catálogo.';
  end if;
  if p_products is null or jsonb_typeof(p_products) <> 'array'
     or jsonb_array_length(p_products) = 0
     or jsonb_array_length(p_products) > 1000 then
    raise exception 'El archivo no trae productos válidos para importar (máximo 1000).';
  end if;

  for v_entry in select value from jsonb_array_elements(p_products) loop
    if length(trim(coalesce(v_entry ->> 'name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'name', ''))) > 160
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) > 120 then
      raise exception 'Un producto o categoría del archivo no es válido.';
    end if;
    if jsonb_typeof(v_entry -> 'price') is distinct from 'number'
       or (v_entry ->> 'price')::numeric < 0 then
      raise exception 'Precio inválido para «%».', v_entry ->> 'name';
    end if;
    v_price := (v_entry ->> 'price')::numeric;

    v_category_id := nullif(v_entry ->> 'category_id', '')::uuid;
    if v_category_id is not null then
      if not exists (select 1 from public.categories
                      where id = v_category_id and store_id = p_store_id) then
        raise exception 'Una categoría del archivo no pertenece a este establecimiento.';
      end if;
    else
      select id into v_category_id from public.categories
       where store_id = p_store_id
         and lower(name) = lower(trim(v_entry ->> 'category_name'))
       limit 1;
      if v_category_id is null then
        insert into public.categories (store_id, name)
        values (p_store_id, trim(v_entry ->> 'category_name'))
        returning id into v_category_id;
        v_new_categories := v_new_categories + 1;
      end if;
    end if;

    v_product_id := nullif(v_entry ->> 'product_id', '')::uuid;
    if v_product_id is not null then
      if not exists (select 1 from public.products
                      where id = v_product_id and store_id = p_store_id) then
        raise exception 'Un producto del archivo no pertenece a este establecimiento.';
      end if;
      update public.products set
        category_id = v_category_id,
        name = trim(v_entry ->> 'name'),
        description = coalesce(v_entry ->> 'description', ''),
        price = v_price,
        is_available = coalesce((v_entry ->> 'available')::boolean, true),
        is_active = true
      where id = v_product_id;
      v_updated_products := v_updated_products + 1;
    else
      insert into public.products (
        store_id, category_id, name, description, price, is_available)
      values (
        p_store_id, v_category_id, trim(v_entry ->> 'name'),
        coalesce(v_entry ->> 'description', ''), v_price,
        coalesce((v_entry ->> 'available')::boolean, true))
      returning id into v_product_id;
      v_new_products := v_new_products + 1;
    end if;

    v_order := 0;
    for v_variant in
      select value from jsonb_array_elements(
        coalesce(v_entry -> 'variants', '[]'::jsonb))
    loop
      if length(trim(coalesce(v_variant ->> 'name', ''))) < 1
         or length(trim(coalesce(v_variant ->> 'name', ''))) > 120
         or jsonb_typeof(v_variant -> 'price') is distinct from 'number'
         or (v_variant ->> 'price')::numeric < 0 then
        raise exception 'Una variante de «%» no es válida.', v_entry ->> 'name';
      end if;
      v_variant_price := (v_variant ->> 'price')::numeric;
      v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
      if v_variant_id is not null then
        if not exists (select 1 from public.product_variants
                        where id = v_variant_id and store_id = p_store_id
                          and product_id = v_product_id) then
          raise exception 'Una variante de «%» no pertenece a este producto.',
            v_entry ->> 'name';
        end if;
        update public.product_variants set
          name = trim(v_variant ->> 'name'),
          price_delta = v_variant_price - v_price,
          is_available = coalesce((v_variant ->> 'available')::boolean, true),
          is_active = true,
          sort_order = v_order
        where id = v_variant_id;
        v_updated_variants := v_updated_variants + 1;
      else
        insert into public.product_variants (
          store_id, product_id, name, price_delta, is_available, sort_order)
        values (
          p_store_id, v_product_id, trim(v_variant ->> 'name'),
          v_variant_price - v_price,
          coalesce((v_variant ->> 'available')::boolean, true), v_order)
        on conflict (product_id, name) do update set
          price_delta = excluded.price_delta,
          is_available = excluded.is_available,
          is_active = true,
          sort_order = excluded.sort_order;
        v_new_variants := v_new_variants + 1;
      end if;
      v_order := v_order + 1;
    end loop;

    -- Extras (columnas extra/precio_extra del CSV ampliado). Si la clave
    -- no viene (CSV anterior), los extras existentes no se tocan; nunca
    -- se desactiva ni borra un extra ausente del archivo.
    if v_entry ? 'extras' then
      if jsonb_typeof(v_entry -> 'extras') <> 'array'
         or jsonb_array_length(v_entry -> 'extras') > 50 then
        raise exception 'Los extras de «%» no son válidos.', v_entry ->> 'name';
      end if;
      v_order := 0;
      for v_extra in
        select value from jsonb_array_elements(v_entry -> 'extras')
      loop
        if length(trim(coalesce(v_extra ->> 'name', ''))) < 1
           or length(trim(coalesce(v_extra ->> 'name', ''))) > 120
           or jsonb_typeof(v_extra -> 'price') is distinct from 'number'
           or (v_extra ->> 'price')::numeric < 0 then
          raise exception 'Un extra de «%» no es válido.', v_entry ->> 'name';
        end if;
        v_extra_id := nullif(v_extra ->> 'id', '')::uuid;
        if v_extra_id is not null then
          if not exists (select 1 from public.product_extras
                          where id = v_extra_id and store_id = p_store_id
                            and product_id = v_product_id) then
            raise exception 'Un extra de «%» no pertenece a este grupo.',
              v_entry ->> 'name';
          end if;
          update public.product_extras set
            name = trim(v_extra ->> 'name'),
            price = (v_extra ->> 'price')::numeric,
            is_available = coalesce((v_extra ->> 'available')::boolean, true),
            is_active = true,
            sort_order = v_order
          where id = v_extra_id;
          v_updated_extras := v_updated_extras + 1;
        else
          insert into public.product_extras (
            store_id, product_id, name, price, is_available, sort_order)
          values (
            p_store_id, v_product_id, trim(v_extra ->> 'name'),
            (v_extra ->> 'price')::numeric,
            coalesce((v_extra ->> 'available')::boolean, true), v_order)
          on conflict (product_id, name) do update set
            price = excluded.price,
            is_available = excluded.is_available,
            is_active = true,
            sort_order = excluded.sort_order;
          v_new_extras := v_new_extras + 1;
        end if;
        v_order := v_order + 1;
      end loop;
    end if;
  end loop;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'import_catalog', 'products',
          jsonb_build_object(
            'new_products', v_new_products,
            'updated_products', v_updated_products,
            'new_variants', v_new_variants,
            'updated_variants', v_updated_variants,
            'new_categories', v_new_categories,
            'new_extras', v_new_extras,
            'updated_extras', v_updated_extras));

  return jsonb_build_object(
    'new_products', v_new_products,
    'updated_products', v_updated_products,
    'new_variants', v_new_variants,
    'updated_variants', v_updated_variants,
    'new_categories', v_new_categories,
    'new_extras', v_new_extras,
    'updated_extras', v_updated_extras);
end;
$$;

-- 7) POS con extras (precios de opción y extras desde la base) ---------------
create or replace function public.confirm_sale(
  p_store_id uuid,
  p_branch_id uuid,
  p_items jsonb,
  p_discount numeric default 0,
  p_payment_method text default 'efectivo',
  p_idempotency_key text default null,
  p_customer_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.operations%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_reserved jsonb := '{}'::jsonb;
  v_qty numeric;
  v_stock numeric;
  v_subtotal numeric(12,2) := 0;
  v_tax_rate numeric;
  v_tax numeric(12,2);
  v_total numeric(12,2);
  v_operation_id uuid;
  v_folio text;
  v_cash_session uuid;
  v_card public.loyalty_cards%rowtype;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
begin
  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar ventas.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta debe incluir al menos un producto.';
  end if;
  if coalesce(p_discount, 0) < 0 then
    raise exception 'El descuento no puede ser negativo.';
  end if;
  if p_payment_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Método de pago no válido: %.', p_payment_method;
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_customer_id is not null and not exists (
       select 1 from public.customers
        where id = p_customer_id and store_id = p_store_id and is_active) then
    raise exception 'El cliente no pertenece a este establecimiento.';
  end if;

  -- Idempotencia: repetir la misma llave devuelve la venta ya registrada.
  if p_idempotency_key is not null then
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
  end if;

  if p_payment_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = p_branch_id and store_id = p_store_id and status = 'abierta';
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  -- Validar productos/stock y calcular subtotal con precios de la base.
  -- Bloqueo en orden de product_id para evitar interbloqueos entre ventas.
  for v_item in
    select value from jsonb_array_elements(p_items)
    order by value ->> 'product_id'
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    -- Variante: obligatoria si el producto tiene variantes activas; debe
    -- pertenecer al producto y a la tienda y estar disponible. El precio
    -- siempre sale de la base (base + delta), nunca del cliente.
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'La variante elegida de "%" no está disponible.', v_product.name;
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'El precio de la variante de "%" no es válido.', v_product.name;
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id and store_id = p_store_id
                     and is_active) then
      raise exception 'Elige una variante de "%" para venderlo.', v_product.name;
    end if;
    -- Extras: solo ids; pertenencia/disponibilidad/precio desde la base.
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    if v_product.track_inventory then
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (p_store_id, p_branch_id, v_product.id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = p_branch_id and product_id = v_product.id
       for update;
      -- Reserva acumulada: varias líneas/variantes del mismo producto
      -- comparten existencias.
      if v_stock < coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                   + v_qty then
        raise exception 'Inventario insuficiente de "%": hay % y se piden %.',
          v_product.name, v_stock,
          coalesce((v_reserved ->> v_product.id::text)::numeric, 0) + v_qty;
      end if;
      v_reserved := jsonb_set(v_reserved, array[v_product.id::text],
        to_jsonb(coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                 + v_qty));
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if p_discount > v_subtotal then
    raise exception 'El descuento no puede superar el subtotal.';
  end if;
  select tax_rate into v_tax_rate from public.stores where id = p_store_id;
  v_tax := round((v_subtotal - p_discount) * coalesce(v_tax_rate, 0), 2);
  v_total := v_subtotal - p_discount + v_tax;
  v_folio := 'V-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel, status,
       payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (p_store_id, p_branch_id, p_customer_id, 'venta', 'mostrador',
       'finalizada', 'pagada', v_subtotal, p_discount, v_tax, v_total,
       v_folio, p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    -- Carrera con la misma llave de idempotencia: devolver la venta ganadora.
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
    raise;
  end;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      v_unit_price := v_product.price + v_variant.price_delta;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot,
            left(trim(regexp_replace(
              coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g')), 200));
    if v_product.track_inventory then
      update public.inventory_stock
         set quantity = quantity - v_qty
       where branch_id = p_branch_id and product_id = v_product.id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (p_store_id, p_branch_id, v_product.id, v_operation_id, 'venta',
              -v_qty, v_stock, 'Venta ' || v_folio, auth.uid());
    end if;
  end loop;

  insert into public.payments (store_id, operation_id, method, amount, received_by)
  values (p_store_id, v_operation_id, p_payment_method, v_total, auth.uid());

  if p_payment_method = 'efectivo' and v_total > 0 then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
    values (p_store_id, v_cash_session, v_operation_id, 'venta_efectivo',
            v_total, 'Venta ' || v_folio, auth.uid());
  end if;

  -- Sello de lealtad si la venta tiene cliente con tarjeta activa.
  if p_customer_id is not null then
    select * into v_card from public.loyalty_cards
     where customer_id = p_customer_id and store_id = p_store_id and is_active
     for update;
    if found then
      update public.loyalty_cards set stamps = stamps + 1 where id = v_card.id;
      insert into public.loyalty_ledger
        (store_id, customer_id, operation_id, delta, reason, created_by)
      values (p_store_id, p_customer_id, v_operation_id, 1,
              'Sello por venta ' || v_folio, auth.uid());
    end if;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'confirm_sale', 'operations', v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_total));

  return jsonb_build_object('operation_id', v_operation_id, 'folio', v_folio,
                            'total', v_total, 'idempotent_replay', false);
end;
$$;

-- 8) Pedido público con extras (grupo · opción · extras · comentario) --------
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text,
  p_fulfillment_type text,
  p_delivery_address text,
  p_delivery_references text,
  p_table_label text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_existing public.operations%rowtype;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_note text;
  v_unit_price numeric(12,2);
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_address text;
  v_references text;
  v_table_label text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_delivery_fee numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
  v_extra_ids jsonb;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
begin
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  v_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;

  if p_fulfillment_type is null
     or p_fulfillment_type not in ('domicilio', 'recoger', 'comer_dentro') then
    raise exception 'Elige cómo quieres recibir tu pedido.';
  end if;

  -- Dirección solo para domicilio (obligatoria); en las demás formas no se
  -- guarda dirección alguna aunque el cliente la mande.
  v_address := trim(regexp_replace(
    coalesce(p_delivery_address, ''), '\s+', ' ', 'g'));
  v_references := trim(regexp_replace(
    coalesce(p_delivery_references, ''), '\s+', ' ', 'g'));
  v_table_label := trim(regexp_replace(
    coalesce(p_table_label, ''), '\s+', ' ', 'g'));
  if p_fulfillment_type = 'domicilio' then
    if length(v_address) < 8 or length(v_address) > 300
       or v_address ~ '[[:cntrl:]]' then
      raise exception 'Escribe la dirección de entrega completa (calle, número y colonia).';
    end if;
    if length(v_references) > 300 or v_references ~ '[[:cntrl:]]' then
      raise exception 'Las referencias pueden tener hasta 300 caracteres.';
    end if;
    v_table_label := null;
  elsif p_fulfillment_type = 'comer_dentro' then
    if length(v_table_label) > 60 or v_table_label ~ '[[:cntrl:]]' then
      raise exception 'La mesa indicada puede tener hasta 60 caracteres.';
    end if;
    v_address := null;
    v_references := null;
    if v_table_label = '' then v_table_label := null; end if;
  else
    v_address := null;
    v_references := null;
    v_table_label := null;
  end if;

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu pedido.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'El pedido puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null
       and coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Una variante del pedido no es válida.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    if v_item ? 'note' and jsonb_typeof(v_item -> 'note') <> 'string'
       and jsonb_typeof(v_item -> 'note') <> 'null' then
      raise exception 'La nota de un producto no es válida.';
    end if;
    v_note := trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g'));
    if length(v_note) > 200 or v_note ~ '[[:cntrl:]]' then
      raise exception 'La nota de cada producto puede tener hasta 200 caracteres.';
    end if;
    -- Extras: solo ids (cualquier precio enviado se ignora).
    if v_item ? 'extra_ids' and jsonb_typeof(v_item -> 'extra_ids') <> 'array' then
      raise exception 'Los extras de un producto no son válidos. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    if jsonb_array_length(coalesce(v_item -> 'extra_ids', '[]'::jsonb)) > 10 then
      raise exception 'Cada producto puede llevar hasta 10 extras.';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(
        coalesce(v_item -> 'extra_ids', '[]'::jsonb)) e
       where e !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    ) then
      raise exception 'Un extra del pedido no es válido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;

  -- Bloqueo de la fila: serializa pedidos de esta tienda para idempotencia,
  -- antiabuso y configuración vigente (abierta/acepta/entrega/pagos).
  select * into v_store from public.stores where id = v_store.id for update;

  select * into v_existing from public.operations
   where store_id = v_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.channel <> 'marketplace' then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'subtotal', v_existing.subtotal,
      'delivery_fee', v_existing.delivery_fee,
      'total', v_existing.total,
      'fulfillment_type', v_existing.fulfillment_type,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta pedidos en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para pedidos en línea.';
  end if;
  if (p_fulfillment_type = 'domicilio' and not v_store.offers_delivery)
     or (p_fulfillment_type = 'recoger' and not v_store.offers_pickup)
     or (p_fulfillment_type = 'comer_dentro' and not v_store.offers_dine_in) then
    raise exception 'Esta tienda no ofrece esa forma de entrega. Elige otra de las opciones disponibles.';
  end if;

  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir pedidos.';
  end if;

  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varios pedidos recientes a esta tienda. Espera unos minutos antes de enviar otro.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchos pedidos en poco tiempo. Inténtalo en unos minutos.';
  end if;

  -- Grupos/opciones/extras de ESA tienda, disponibles; precio desde la
  -- base. Líneas iguales (grupo+opción+extras+comentario) se suman, tope 99.
  for v_product_id, v_variant_id, v_note, v_extra_ids, v_qty in
    select (value ->> 'product_id')::uuid,
           nullif(coalesce(value ->> 'variant_id',
                           value ->> 'product_variant_id'), '')::uuid,
           trim(regexp_replace(coalesce(value ->> 'note', ''),
                               '\s+', ' ', 'g')),
           coalesce((
             select jsonb_agg(e order by e)
               from jsonb_array_elements_text(
                 coalesce(value -> 'extra_ids', '[]'::jsonb)) e
           ), '[]'::jsonb),
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2, 3, 4
     order by 1, 2, 3, 4::text
  loop
    if v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    select * into v_product from public.products
     where id = v_product_id and store_id = v_store.id
     for share;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = v_store.id
       for share;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'Una variante ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id
                     and store_id = v_store.id and is_active) then
      raise exception 'Elige una variante (opción) de un producto de tu pedido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        v_store.id, v_product.id, v_extra_ids, v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total del pedido debe ser mayor que cero.';
  end if;

  -- Envío y mínimo desde la configuración de la tienda, nunca del cliente.
  if p_fulfillment_type = 'domicilio' then
    if v_subtotal < v_store.delivery_minimum then
      raise exception 'El pedido mínimo para envío a domicilio es de $% en productos. Agrega más productos o elige otra forma de entrega.',
        trim(to_char(v_store.delivery_minimum, 'FM999999990.00'));
    end if;
    v_delivery_fee := v_store.delivery_fee;
  end if;
  v_total := v_subtotal + v_delivery_fee;
  if v_total > 50000 then
    raise exception 'El pedido supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       customer_user_id, fulfillment_type, delivery_address,
       delivery_references, delivery_fee, table_label,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       auth.uid(), p_fulfillment_type, v_address,
       nullif(v_references, ''), v_delivery_fee, v_table_label,
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_total, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'subtotal', v_existing.subtotal,
        'delivery_fee', v_existing.delivery_fee,
        'total', v_existing.total,
        'fulfillment_type', v_existing.fulfillment_type,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', v_store.name,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total, variant_id, variant_name, notes, extras)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty,
         p.price + coalesce(v.price_delta, 0) + ex.extras_total,
         round(agg.qty * (p.price + coalesce(v.price_delta, 0)
                          + ex.extras_total), 2),
         v.id, v.name, agg.note, ex.extras_snapshot
    from (
      select (value ->> 'product_id')::uuid as product_id,
             nullif(coalesce(value ->> 'variant_id',
                             value ->> 'product_variant_id'), '')::uuid
               as variant_id,
             trim(regexp_replace(coalesce(value ->> 'note', ''),
                                 '\s+', ' ', 'g')) as note,
             coalesce((
               select jsonb_agg(e order by e)
                 from jsonb_array_elements_text(
                   coalesce(value -> 'extra_ids', '[]'::jsonb)) e
             ), '[]'::jsonb) as extra_ids,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2, 3, 4
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id
    left join public.product_variants v
      on v.id = agg.variant_id and v.product_id = p.id
         and v.store_id = v_store.id
    cross join lateral public.validate_line_extras(
      v_store.id, p.id, agg.extra_ids, p.name) ex;

  -- Auditoría sin datos de contacto ni dirección: folio, montos y entrega.
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'subtotal', v_subtotal,
                        'delivery_fee', v_delivery_fee, 'total', v_total,
                        'fulfillment_type', p_fulfillment_type,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'subtotal', v_subtotal,
    'delivery_fee', v_delivery_fee,
    'total', v_total,
    'fulfillment_type', p_fulfillment_type,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

comment on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text) is
  'Pedido público agrupado: valida tienda, entrega, pago, grupos/opciones/extras y comentario en el servidor; precios (opción + extras) y envío desde la base; sin cobro ni descuento de inventario.';

-- 9) Seguimiento e historial con snapshot de extras -------------------------
create or replace function public.get_public_request_status(
  p_tracking_code uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'subtotal', o.subtotal,
           'delivery_fee', o.delivery_fee,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'payment_method', o.requested_payment_method,
           'fulfillment_type', o.fulfillment_type,
           'delivery_address', o.delivery_address,
           'delivery_references', o.delivery_references,
           'table_label', o.table_label,
           'prep_time_minutes', s.prep_time_minutes,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'created_at', o.created_at,
           'updated_at', o.updated_at,
           'items', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'name', i.product_name,
                      'variant_name', i.variant_name,
                      'extras', i.extras,
                      'note', i.notes,
                      'quantity', i.quantity,
                      'unit_price', i.unit_price,
                      'line_total', i.line_total)
                    order by i.created_at)
               from public.operation_items i
              where i.operation_id = o.id and i.store_id = o.store_id
           ), '[]'::jsonb))
    into v_result
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.channel = 'marketplace';
  return v_result; -- null si el código no existe: no se revela nada más
end;
$$;

drop function if exists public.list_my_public_requests(integer);
create function public.list_my_public_requests(p_limit integer default 50)
returns table (
  folio text,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  payment_method text,
  tracking_code uuid,
  created_at timestamptz,
  items jsonb,
  fulfillment_type text,
  subtotal numeric,
  delivery_fee numeric,
  status_reason text,
  contact_phone text,
  contact_whatsapp text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.status, o.payment_status, o.total, s.name, s.slug,
         o.requested_payment_method, o.public_tracking_code, o.created_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', i.product_name,
                    'variant_name', i.variant_name,
                    'extras', i.extras,
                    'note', i.notes,
                    'quantity', i.quantity,
                    'unit_price', i.unit_price)
                  order by i.created_at)
             from public.operation_items i
            where i.operation_id = o.id and i.store_id = o.store_id
         ), '[]'::jsonb),
         o.fulfillment_type, o.subtotal, o.delivery_fee, o.status_reason,
         s.contact_phone, s.contact_whatsapp
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.channel = 'marketplace'
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- 10) Pedido interno (cocina/mesa) con precios validados en servidor ---------
-- Antes el panel insertaba operación+líneas por RLS con precios del
-- cliente; ahora la RPC recalcula opción+extras desde la base.
create or replace function public.create_internal_operation(
  p_store_id uuid,
  p_branch_id uuid,
  p_channel text,
  p_customer_name text,
  p_table_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
  v_note text;
  v_result public.operations%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'operations.write') then
    raise exception 'Sin permiso para crear pedidos.';
  end if;
  if p_channel is null or p_channel not in ('mesa', 'para_llevar', 'mostrador') then
    raise exception 'Canal de pedido no válido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'El pedido debe incluir entre 1 y 50 productos.';
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_table_id is not null and not exists (
    select 1 from public.restaurant_tables
     where id = p_table_id and store_id = p_store_id
       and branch_id = p_branch_id and is_active
  ) then
    raise exception 'La mesa no pertenece a esta sucursal.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'La opción elegida de «%» no está disponible.', v_product.name;
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id and store_id = p_store_id
                     and is_active) then
      raise exception 'Elige una opción de «%».', v_product.name;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    if v_unit_price < 0 then
      raise exception 'El precio de «%» no es válido.', v_product.name;
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  v_folio := 'P-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  insert into public.operations
    (store_id, branch_id, table_id, operation_type, channel, customer_name,
     status, payment_status, subtotal, discount, tax, total, folio,
     created_by)
  values
    (p_store_id, p_branch_id, p_table_id, 'pedido', p_channel,
     coalesce(nullif(trim(p_customer_name), ''), 'Cliente'),
     'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
     auth.uid())
  returning * into v_result;
  v_operation_id := v_result.id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_unit_price := v_product.price;
    v_variant := null;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      v_unit_price := v_product.price + v_variant.price_delta;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    v_note := left(trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g')), 200);
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot, v_note);
  end loop;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'create_internal_operation', 'operations',
          v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_subtotal,
                             'channel', p_channel));
  return to_jsonb(v_result);
end;
$$;

-- 11) Cocina visible: gastronomia para comida y para quien ya acepta pedidos --
-- Idempotente y sin tocar `contracted` (lo comercial no cambia): solo se
-- activa el módulo operativo donde el pedido en línea ya está encendido o
-- el giro es de comida. Panorama Café queda cubierta por ambas reglas.
insert into public.store_modules (store_id, module_key, contracted, activated)
select s.id, 'gastronomia', false, true
  from public.stores s
 where s.accepts_public_requests
    or lower(trim(coalesce(s.sector, ''))) in
       ('cafeteria', 'restaurante', 'comida', 'bar')
on conflict (store_id, module_key) do update set activated = true;

create or replace function public.create_store_with_owner(
  p_name text,
  p_slug text,
  p_sector text default 'restaurante',
  p_accent_color text default null,
  p_municipality text default null,
  p_state text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_plan_id text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear un establecimiento.';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre del establecimiento es obligatorio.';
  end if;

  begin
    insert into public.stores (slug, name, accent_color, sector, municipality, state)
    values (lower(trim(p_slug)), trim(p_name), p_accent_color,
            coalesce(nullif(trim(p_sector), ''), 'restaurante'), p_municipality, p_state)
    returning id into v_store_id;
  exception when unique_violation then
    raise exception 'Ese identificador (slug) ya está en uso; elige otro.';
  end;

  insert into public.branches (store_id, name) values (v_store_id, 'Principal');
  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, auth.uid(), 'owner');

  select id into v_plan_id from public.plans
   where id = 'basico' and is_active;
  if v_plan_id is not null then
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end)
    values (v_store_id, v_plan_id, 'trial', now(), now() + interval '30 days');
    insert into public.store_modules (store_id, module_key, contracted, activated)
    select v_store_id, module_key, false, true
      from public.plan_modules where plan_id = v_plan_id;
  end if;

  -- Giros de comida: Pedidos y cocina (gastronomia) nace activado; sin
  -- esto la alarma sonaba pero la bandeja no existía para la tienda.
  if lower(trim(coalesce(p_sector, ''))) in
       ('cafeteria', 'restaurante', 'comida', 'bar') then
    insert into public.store_modules (store_id, module_key, contracted, activated)
    values (v_store_id, 'gastronomia', false, true)
    on conflict (store_id, module_key) do update set activated = true;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id)
  values (v_store_id, auth.uid(), 'create_store', 'stores', v_store_id);
  return v_store_id;
end;
$$;

-- 12) Grants mínimos ----------------------------------------------------------
revoke execute on function public.save_catalog_product(uuid, jsonb, jsonb, jsonb)
  from public, anon;
revoke execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  from public, anon;
revoke execute on function public.import_catalog(uuid, jsonb)
  from public, anon;
revoke execute on function public.create_internal_operation(
  uuid, uuid, text, text, uuid, jsonb) from public, anon;
revoke execute on function public.create_store_with_owner(
  text, text, text, text, text, text) from public, anon;
grant execute on function public.save_catalog_product(uuid, jsonb, jsonb, jsonb)
  to authenticated;
grant execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  to authenticated;
grant execute on function public.import_catalog(uuid, jsonb)
  to authenticated;
grant execute on function public.create_internal_operation(
  uuid, uuid, text, text, uuid, jsonb) to authenticated;
grant execute on function public.create_store_with_owner(
  text, text, text, text, text, text) to authenticated;
-- confirm_sale / create_public_request / seguimiento conservan sus grants
-- (create or replace no los pierde); se reafirman los públicos por claridad.
grant execute on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;
revoke execute on function public.list_my_public_requests(integer)
  from public, anon;
grant execute on function public.list_my_public_requests(integer)
  to authenticated;

-- ===== supabase/migrations/20261229001300_choice_groups.sql =====
-- APP RESTAURANTE — Grupos de elección del cliente (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal. Diseño completo en docs/GRUPOS_ELECCION.md.
--
-- * Un producto/grupo puede tener grupos de elección editables con
--   products.write: «Elige tu salsa» (Alitas), «Elige tu sabor»
--   (Malteadas). Cada grupo: nombre, etiqueta de cocina, requerido
--   (min > 0), mínimo y máximo de elecciones, opciones con precio
--   ADICIONAL (0 = incluido) y disponibilidad.
-- * El máximo puede variar según la variante elegida
--   (product_choice_variant_limits): alitas 5 piezas → máx 1 salsa;
--   7/10 piezas → máx 2. Sin fila para una variante manda el máximo
--   general del grupo. En el panel se edita como «Con «5 piezas» puede
--   elegir hasta [1]», sin tecnicismos.
-- * El cliente/POS/pedido interno solo mandan ids
--   (choices: [{group_id, option_ids}]): pertenencia a producto y
--   tienda, disponibilidad, mínimo/máximo según variante y duplicados se
--   validan en la base y el precio se cobra DESDE LA BASE. Cualquier
--   precio manipulado en el payload se ignora.
-- * Snapshot en operation_items.choices
--   ([{group_id, group_name, label, options:[{id,name,price}]}]);
--   unit_price ya incluye elecciones. Cocina/seguimiento/historial/POS
--   muestran «Alitas · 7 piezas · Salsas: BBQ miel, Buffalo clásica» y
--   «Malteadas · Fresa».
-- * anon sigue sin tablas base: solo vistas marketplace_product_choice_*.
-- * Compatibilidad: las RPC anteriores (save 3/4 argumentos) siguen; la
--   app nueva usa save de 5 argumentos y, sin esta migración, explica
--   que falta en vez de perder elecciones en silencio.

-- 1) Grupos, opciones y límites por variante --------------------------------
create table if not exists public.product_choice_groups (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  product_id     uuid not null,
  name           text not null check (length(trim(name)) between 1 and 120),
  kitchen_label  text not null default ''
                 check (length(trim(kitchen_label)) <= 60),
  is_required    boolean not null default true,
  min_selections integer not null default 1
                 check (min_selections between 0 and 20),
  max_selections integer not null default 1
                 check (max_selections between 1 and 20),
  is_active      boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (min_selections <= max_selections),
  check (is_required = (min_selections > 0)),
  unique (id, store_id),
  unique (id, product_id),
  unique (product_id, name),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index if not exists product_choice_groups_product_idx
  on public.product_choice_groups (product_id, sort_order);
create index if not exists product_choice_groups_store_id_idx
  on public.product_choice_groups (store_id);

comment on table public.product_choice_groups is
  'Grupos de elección del cliente por producto (ej. «Elige tu salsa»).';
comment on column public.product_choice_groups.kitchen_label is
  'Cómo se lee en cocina («Salsas: BBQ miel»); vacío = solo la elección.';
comment on column public.product_choice_groups.is_required is
  'Requerido = min_selections > 0 (lo impone el check).';

create table if not exists public.product_choice_options (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  product_id   uuid not null,
  group_id     uuid not null,
  name         text not null check (length(trim(name)) between 1 and 120),
  price        numeric(12,2) not null default 0 check (price >= 0),
  is_available boolean not null default true,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, store_id),
  unique (group_id, name),
  foreign key (group_id, store_id)
    references public.product_choice_groups (id, store_id) on delete cascade,
  foreign key (group_id, product_id)
    references public.product_choice_groups (id, product_id)
    on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index if not exists product_choice_options_group_idx
  on public.product_choice_options (group_id, sort_order);
create index if not exists product_choice_options_store_id_idx
  on public.product_choice_options (store_id);

comment on table public.product_choice_options is
  'Opciones de un grupo de elección con precio adicional por unidad (0 = incluido).';

-- FK compuesta variante↔producto para los límites (integridad multi-tenant).
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'product_variants_id_product_unique'
       and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint product_variants_id_product_unique
      unique (id, product_id);
  end if;
end $$;

create table if not exists public.product_choice_variant_limits (
  id             uuid not null default gen_random_uuid(),
  store_id       uuid not null,
  product_id     uuid not null,
  group_id       uuid not null,
  variant_id     uuid not null,
  max_selections integer not null check (max_selections between 0 and 20),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (group_id, variant_id),
  constraint product_choice_variant_limits_id_unique unique (id),
  foreign key (group_id, store_id)
    references public.product_choice_groups (id, store_id) on delete cascade,
  foreign key (group_id, product_id)
    references public.product_choice_groups (id, product_id)
    on delete cascade,
  foreign key (variant_id, store_id)
    references public.product_variants (id, store_id) on delete cascade,
  foreign key (variant_id, product_id)
    references public.product_variants (id, product_id) on delete cascade
);
create index if not exists product_choice_variant_limits_store_idx
  on public.product_choice_variant_limits (store_id);

comment on table public.product_choice_variant_limits is
  'Máximo de elecciones según la variante (alitas 5 piezas → 1 salsa; 7/10 → 2). Sin fila manda el máximo general del grupo.';

drop trigger if exists product_choice_groups_set_updated_at
  on public.product_choice_groups;
create trigger product_choice_groups_set_updated_at
  before update on public.product_choice_groups
  for each row execute function public.set_updated_at();
drop trigger if exists product_choice_groups_audit
  on public.product_choice_groups;
create trigger product_choice_groups_audit
  after insert or update or delete on public.product_choice_groups
  for each row execute function public.log_audit();
drop trigger if exists product_choice_options_set_updated_at
  on public.product_choice_options;
create trigger product_choice_options_set_updated_at
  before update on public.product_choice_options
  for each row execute function public.set_updated_at();
drop trigger if exists product_choice_options_audit
  on public.product_choice_options;
create trigger product_choice_options_audit
  after insert or update or delete on public.product_choice_options
  for each row execute function public.log_audit();
drop trigger if exists product_choice_variant_limits_set_updated_at
  on public.product_choice_variant_limits;
create trigger product_choice_variant_limits_set_updated_at
  before update on public.product_choice_variant_limits
  for each row execute function public.set_updated_at();
drop trigger if exists product_choice_variant_limits_audit
  on public.product_choice_variant_limits;
create trigger product_choice_variant_limits_audit
  after insert or update or delete on public.product_choice_variant_limits
  for each row execute function public.log_audit();

alter table public.product_choice_groups enable row level security;
drop policy if exists product_choice_groups_select
  on public.product_choice_groups;
create policy product_choice_groups_select on public.product_choice_groups
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_choice_groups_write
  on public.product_choice_groups;
create policy product_choice_groups_write on public.product_choice_groups
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_choice_groups from public, anon;
grant select, insert, update, delete
  on public.product_choice_groups to authenticated;

alter table public.product_choice_options enable row level security;
drop policy if exists product_choice_options_select
  on public.product_choice_options;
create policy product_choice_options_select on public.product_choice_options
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_choice_options_write
  on public.product_choice_options;
create policy product_choice_options_write on public.product_choice_options
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_choice_options from public, anon;
grant select, insert, update, delete
  on public.product_choice_options to authenticated;

alter table public.product_choice_variant_limits enable row level security;
drop policy if exists product_choice_variant_limits_select
  on public.product_choice_variant_limits;
create policy product_choice_variant_limits_select
  on public.product_choice_variant_limits
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_choice_variant_limits_write
  on public.product_choice_variant_limits;
create policy product_choice_variant_limits_write
  on public.product_choice_variant_limits
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_choice_variant_limits from public, anon;
grant select, insert, update, delete
  on public.product_choice_variant_limits to authenticated;

-- 2) Snapshot de elecciones en las líneas -------------------------------------
alter table public.operation_items
  add column if not exists choices jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'operation_items_choices_array_check'
       and conrelid = 'public.operation_items'::regclass
  ) then
    alter table public.operation_items
      add constraint operation_items_choices_array_check
      check (jsonb_typeof(choices) = 'array'
             and jsonb_array_length(choices) <= 10);
  end if;
end $$;
comment on column public.operation_items.choices is
  'Snapshot de elecciones de la línea [{group_id,group_name,label,options:[{id,name,price}]}]; unit_price ya las incluye.';

-- 3) Vistas públicas curadas (anon solo ve esto) ------------------------------
create or replace view public.marketplace_product_choice_groups as
select
  g.id, g.product_id, g.store_id, g.name, g.kitchen_label,
  g.is_required, g.min_selections, g.max_selections, g.sort_order
from public.product_choice_groups g
join public.products p
  on p.id = g.product_id and p.store_id = g.store_id
join public.stores s on s.id = g.store_id
where s.is_public and s.is_active and p.is_active and g.is_active;

create or replace view public.marketplace_product_choice_options as
select
  o.id, o.group_id, o.product_id, o.store_id, o.name, o.price,
  o.is_available, o.sort_order
from public.product_choice_options o
join public.product_choice_groups g
  on g.id = o.group_id and g.store_id = o.store_id
join public.products p
  on p.id = o.product_id and p.store_id = o.store_id
join public.stores s on s.id = o.store_id
where s.is_public and s.is_active and p.is_active
  and g.is_active and o.is_active;

create or replace view public.marketplace_product_choice_variant_limits as
select l.group_id, l.product_id, l.store_id, l.variant_id, l.max_selections
from public.product_choice_variant_limits l
join public.product_choice_groups g
  on g.id = l.group_id and g.store_id = l.store_id
join public.product_variants v
  on v.id = l.variant_id and v.store_id = l.store_id
join public.products p
  on p.id = l.product_id and p.store_id = l.store_id
join public.stores s on s.id = l.store_id
where s.is_public and s.is_active and p.is_active
  and g.is_active and v.is_active;

revoke all on public.marketplace_product_choice_groups from public;
revoke all on public.marketplace_product_choice_options from public;
revoke all on public.marketplace_product_choice_variant_limits from public;
grant select on public.marketplace_product_choice_groups
  to anon, authenticated;
grant select on public.marketplace_product_choice_options
  to anon, authenticated;
grant select on public.marketplace_product_choice_variant_limits
  to anon, authenticated;

-- 4) Validación de elecciones de una línea (uso interno de las RPC) -----------
-- p_choices: [{group_id, option_ids:[uuid]}]. Devuelve total adicional y
-- snapshot desde la base. Rechaza grupo/opción ajenos (otro producto o
-- tienda), retirados, no disponibles, duplicados, falta de requerida y
-- exceso del máximo según la variante elegida.
create or replace function public.validate_line_choices(
  p_store_id uuid,
  p_product_id uuid,
  p_variant_id uuid,
  p_choices jsonb,
  p_product_name text default ''
)
returns table (choices_total numeric, choices_snapshot jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_product_label text := coalesce(nullif(p_product_name, ''), 'un producto');
  v_entry jsonb;
  v_group public.product_choice_groups%rowtype;
  v_option_ids jsonb;
  v_count integer;
  v_distinct integer;
  v_max integer;
  v_total numeric := 0;
  v_group_total numeric := 0;
  v_snapshot jsonb := '[]'::jsonb;
  v_group_snapshot jsonb;
  v_seen_groups uuid[] := '{}';
begin
  if p_choices is null then
    p_choices := '[]'::jsonb;
  end if;
  if jsonb_typeof(p_choices) <> 'array'
     or jsonb_array_length(p_choices) > 10 then
    raise exception 'Las elecciones de «%» no son válidas. Actualiza tu pedido e inténtalo de nuevo.',
      v_product_label;
  end if;

  -- Forma del payload y grupos sin repetir.
  for v_entry in select value from jsonb_array_elements(p_choices) loop
    if jsonb_typeof(v_entry) <> 'object'
       or coalesce(v_entry ->> 'group_id', '')
          !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       or jsonb_typeof(coalesce(v_entry -> 'option_ids', '[]'::jsonb))
          <> 'array' then
      raise exception 'Las elecciones de «%» no son válidas. Actualiza tu pedido e inténtalo de nuevo.',
        v_product_label;
    end if;
    if (v_entry ->> 'group_id')::uuid = any (v_seen_groups) then
      raise exception 'Hay elecciones repetidas en «%». Actualiza tu pedido e inténtalo de nuevo.',
        v_product_label;
    end if;
    v_seen_groups := v_seen_groups || (v_entry ->> 'group_id')::uuid;
    if not exists (
      select 1 from public.product_choice_groups g
       where g.id = (v_entry ->> 'group_id')::uuid
         and g.store_id = p_store_id
         and g.product_id = p_product_id
         and g.is_active
    ) then
      raise exception 'Una elección de «%» ya no está disponible. Actualiza tu pedido e inténtalo de nuevo.',
        v_product_label;
    end if;
  end loop;

  -- Cada grupo activo del producto: mínimo/máximo según variante.
  for v_group in
    select * from public.product_choice_groups g
     where g.store_id = p_store_id and g.product_id = p_product_id
       and g.is_active
     order by g.sort_order, g.name
  loop
    select coalesce(e -> 'option_ids', '[]'::jsonb) into v_option_ids
      from jsonb_array_elements(p_choices) e
     where (e ->> 'group_id')::uuid = v_group.id;
    v_option_ids := coalesce(v_option_ids, '[]'::jsonb);
    v_count := jsonb_array_length(v_option_ids);
    if v_count > 20 then
      raise exception 'En «%», «%» permite hasta 20 elecciones.',
        v_product_label, v_group.name;
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(v_option_ids) o
       where o !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    ) then
      raise exception 'Una opción de «%» en «%» no es válida. Actualiza tu pedido e inténtalo de nuevo.',
        v_group.name, v_product_label;
    end if;
    select count(distinct o) into v_distinct
      from jsonb_array_elements_text(v_option_ids) o;
    if v_distinct <> v_count then
      raise exception 'Hay elecciones repetidas en «%» de «%». Actualiza tu pedido e inténtalo de nuevo.',
        v_group.name, v_product_label;
    end if;
    v_max := coalesce((
      select l.max_selections
        from public.product_choice_variant_limits l
       where l.group_id = v_group.id
         and l.variant_id = p_variant_id
         and l.store_id = p_store_id
    ), v_group.max_selections);
    if v_count < least(v_group.min_selections, v_max) then
      raise exception 'Te falta elegir en «%»: «%» pide al menos % %.',
        v_product_label, v_group.name,
        least(v_group.min_selections, v_max),
        case when least(v_group.min_selections, v_max) = 1
          then 'opción' else 'opciones' end;
    end if;
    if v_count > v_max then
      raise exception 'En «%», «%» permite hasta % con la opción elegida.',
        v_product_label, v_group.name, v_max;
    end if;
    if v_count > 0 then
      if exists (
        select 1
          from jsonb_array_elements_text(v_option_ids) wanted(id)
          left join public.product_choice_options o
            on o.id = wanted.id::uuid
           and o.store_id = p_store_id
           and o.product_id = p_product_id
           and o.group_id = v_group.id
           and o.is_active
           and o.is_available
         where o.id is null
      ) then
        raise exception 'Una opción de «%» en «%» ya no está disponible. Elige otra.',
          v_group.name, v_product_label;
      end if;
      select coalesce(sum(o.price), 0),
             jsonb_build_object(
               'group_id', v_group.id,
               'group_name', v_group.name,
               'label', nullif(trim(v_group.kitchen_label), ''),
               'options', coalesce(jsonb_agg(
                 jsonb_build_object(
                   'id', o.id, 'name', o.name, 'price', o.price)
                 order by o.sort_order, o.name), '[]'::jsonb))
        into v_group_total, v_group_snapshot
        from jsonb_array_elements_text(v_option_ids) wanted(id)
        join public.product_choice_options o
          on o.id = wanted.id::uuid
         and o.store_id = p_store_id
         and o.product_id = p_product_id
         and o.group_id = v_group.id;
      v_total := v_total + v_group_total;
      v_snapshot := v_snapshot || jsonb_build_array(v_group_snapshot);
    end if;
  end loop;

  return query select v_total::numeric, v_snapshot;
end;
$$;
revoke execute on function public.validate_line_choices(
  uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;

-- 5) Guardar grupos de elección de un producto (editor e importación) --------
-- p_groups: [{id?, name, kitchen_label, required, min, max,
--   options: [{id?, name, price (ADICIONAL), available}],
--   variant_limits: [{variant_name, max}]}]
-- p_replace=true (editor): grupos/opciones que no vengan se desactivan
-- (nunca se borran). p_replace=false (importar): solo crea/actualiza lo
-- que viene; lo ausente no se toca. Los límites se resuelven por nombre
-- de variante (el editor/CSV no conocen ids de variantes nuevas).
create or replace function public.save_product_choice_groups(
  p_store_id uuid,
  p_product_id uuid,
  p_groups jsonb,
  p_replace boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group jsonb;
  v_group_id uuid;
  v_group_name text;
  v_min integer;
  v_max integer;
  v_option jsonb;
  v_option_id uuid;
  v_option_name text;
  v_option_price numeric(12,2);
  v_limit jsonb;
  v_variant_id uuid;
  v_seen_groups uuid[] := '{}';
  v_seen_options uuid[] := '{}';
  v_order integer := 0;
  v_option_order integer;
  v_new_groups integer := 0;
  v_updated_groups integer := 0;
  v_new_options integer := 0;
  v_updated_options integer := 0;
  v_existed boolean;
begin
  if p_groups is null or jsonb_typeof(p_groups) <> 'array'
     or jsonb_array_length(p_groups) > 10 then
    raise exception 'Los grupos de elección no son válidos (máximo 10 por producto).';
  end if;
  if exists (
    select 1 from (
      select lower(trim(g ->> 'name')) as n
        from jsonb_array_elements(p_groups) g
       group by 1 having count(*) > 1
    ) dup
  ) then
    raise exception 'Hay grupos de elección con el mismo nombre; déjales nombres distintos.';
  end if;

  for v_group in select value from jsonb_array_elements(p_groups) loop
    v_group_name := trim(coalesce(v_group ->> 'name', ''));
    if length(v_group_name) < 1 or length(v_group_name) > 120 then
      raise exception 'Cada grupo de elección necesita nombre (máx. 120 caracteres), ej. «Elige tu salsa».';
    end if;
    if length(trim(coalesce(v_group ->> 'kitchen_label', ''))) > 60 then
      raise exception 'La etiqueta de cocina de «%» puede tener hasta 60 caracteres.',
        v_group_name;
    end if;
    if jsonb_typeof(v_group -> 'min') is distinct from 'number'
       or jsonb_typeof(v_group -> 'max') is distinct from 'number' then
      raise exception '«%»: indica cuántas debe elegir como mínimo y cuántas puede elegir como máximo.',
        v_group_name;
    end if;
    v_min := (v_group ->> 'min')::integer;
    v_max := (v_group ->> 'max')::integer;
    if (v_group ->> 'min')::numeric <> v_min
       or (v_group ->> 'max')::numeric <> v_max
       or v_min < 0 or v_max < 1 or v_max > 20 or v_min > v_max then
      raise exception '«%»: el mínimo y el máximo deben ser enteros con mínimo ≤ máximo ≤ 20.',
        v_group_name;
    end if;
    if coalesce((v_group ->> 'required')::boolean, v_min > 0)
       <> (v_min > 0) then
      raise exception '«%»: si es obligatorio el mínimo debe ser al menos 1; si es opcional, el mínimo es 0.',
        v_group_name;
    end if;
    if jsonb_typeof(coalesce(v_group -> 'options', '[]'::jsonb)) <> 'array'
       or jsonb_array_length(coalesce(v_group -> 'options', '[]'::jsonb)) = 0
       or jsonb_array_length(coalesce(v_group -> 'options', '[]'::jsonb)) > 50 then
      raise exception '«%» necesita entre 1 y 50 opciones para elegir.',
        v_group_name;
    end if;
    if exists (
      select 1 from (
        select lower(trim(o ->> 'name')) as n
          from jsonb_array_elements(v_group -> 'options') o
         group by 1 having count(*) > 1
      ) dup
    ) then
      raise exception 'Hay opciones repetidas en «%»; déjales nombres distintos.',
        v_group_name;
    end if;

    v_group_id := nullif(v_group ->> 'id', '')::uuid;
    if v_group_id is not null and not exists (
      select 1 from public.product_choice_groups
       where id = v_group_id and store_id = p_store_id
         and product_id = p_product_id
    ) then
      raise exception 'El grupo de elección «%» no pertenece a este producto.',
        v_group_name;
    end if;
    if v_group_id is null then
      select id into v_group_id from public.product_choice_groups
       where product_id = p_product_id and name = v_group_name;
    end if;
    if exists (
      select 1 from public.product_choice_groups
       where product_id = p_product_id
         and lower(name) = lower(v_group_name)
         and id is distinct from v_group_id
    ) then
      raise exception 'Ya existe un grupo de elección llamado «%» en este producto; usa otro nombre.',
        v_group_name;
    end if;
    v_existed := v_group_id is not null;
    insert into public.product_choice_groups (
      id, store_id, product_id, name, kitchen_label, is_required,
      min_selections, max_selections, is_active, sort_order)
    values (
      coalesce(v_group_id, gen_random_uuid()), p_store_id, p_product_id,
      v_group_name, trim(coalesce(v_group ->> 'kitchen_label', '')),
      v_min > 0, v_min, v_max, true, v_order)
    on conflict (id) do update set
      name = excluded.name,
      kitchen_label = excluded.kitchen_label,
      is_required = excluded.is_required,
      min_selections = excluded.min_selections,
      max_selections = excluded.max_selections,
      is_active = true,
      sort_order = excluded.sort_order
    returning id into v_group_id;
    if v_existed then
      v_updated_groups := v_updated_groups + 1;
    else
      v_new_groups := v_new_groups + 1;
    end if;
    v_seen_groups := v_seen_groups || v_group_id;
    v_order := v_order + 1;

    v_seen_options := '{}';
    v_option_order := 0;
    for v_option in
      select value from jsonb_array_elements(v_group -> 'options')
    loop
      v_option_name := trim(coalesce(v_option ->> 'name', ''));
      if length(v_option_name) < 1 or length(v_option_name) > 120 then
        raise exception 'Cada opción de «%» necesita nombre (máx. 120 caracteres).',
          v_group_name;
      end if;
      if jsonb_typeof(v_option -> 'price') is distinct from 'number' then
        raise exception 'El precio adicional de «%» en «%» debe ser un número válido (0 si va incluido).',
          v_option_name, v_group_name;
      end if;
      v_option_price := (v_option ->> 'price')::numeric;
      if v_option_price < 0 then
        raise exception 'El precio adicional de «%» en «%» no puede ser negativo.',
          v_option_name, v_group_name;
      end if;
      v_option_id := nullif(v_option ->> 'id', '')::uuid;
      if v_option_id is not null and not exists (
        select 1 from public.product_choice_options
         where id = v_option_id and store_id = p_store_id
           and product_id = p_product_id and group_id = v_group_id
      ) then
        raise exception 'La opción «%» no pertenece a «%».',
          v_option_name, v_group_name;
      end if;
      if v_option_id is null then
        select id into v_option_id from public.product_choice_options
         where group_id = v_group_id and name = v_option_name;
      end if;
      if exists (
        select 1 from public.product_choice_options
         where group_id = v_group_id
           and lower(name) = lower(v_option_name)
           and id is distinct from v_option_id
      ) then
        raise exception 'Ya existe una opción llamada «%» en «%»; usa otro nombre.',
          v_option_name, v_group_name;
      end if;
      v_existed := v_option_id is not null;
      insert into public.product_choice_options (
        id, store_id, product_id, group_id, name, price,
        is_available, is_active, sort_order)
      values (
        coalesce(v_option_id, gen_random_uuid()), p_store_id, p_product_id,
        v_group_id, v_option_name, v_option_price,
        coalesce((v_option ->> 'available')::boolean, true), true,
        v_option_order)
      on conflict (id) do update set
        name = excluded.name,
        price = excluded.price,
        is_available = excluded.is_available,
        is_active = true,
        sort_order = excluded.sort_order
      returning id into v_option_id;
      if v_existed then
        v_updated_options := v_updated_options + 1;
      else
        v_new_options := v_new_options + 1;
      end if;
      v_seen_options := v_seen_options || v_option_id;
      v_option_order := v_option_order + 1;
    end loop;

    if p_replace then
      update public.product_choice_options
         set is_active = false
       where group_id = v_group_id and store_id = p_store_id and is_active
         and not (id = any (v_seen_options));
    end if;

    -- Mínimo alcanzable con las opciones disponibles que quedaron.
    if v_min > (
      select count(*) from public.product_choice_options
       where group_id = v_group_id and is_active and is_available
    ) then
      raise exception '«%» pide elegir al menos %, pero hay menos opciones disponibles. Agrega opciones o baja el mínimo.',
        v_group_name, v_min;
    end if;

    -- Límites por variante (por nombre): reemplazan los del grupo.
    if v_group ? 'variant_limits' then
      if jsonb_typeof(v_group -> 'variant_limits') <> 'array'
         or jsonb_array_length(v_group -> 'variant_limits') > 50 then
        raise exception 'Los límites por opción de «%» no son válidos.',
          v_group_name;
      end if;
      delete from public.product_choice_variant_limits
       where group_id = v_group_id and store_id = p_store_id;
      for v_limit in
        select value from jsonb_array_elements(v_group -> 'variant_limits')
      loop
        select id into v_variant_id from public.product_variants
         where store_id = p_store_id and product_id = p_product_id
           and is_active
           and lower(name) = lower(trim(coalesce(
             v_limit ->> 'variant_name', '')))
         limit 1;
        if v_variant_id is null then
          raise exception '«%»: la opción «%» no existe en este producto; revisa el límite por opción.',
            v_group_name, coalesce(v_limit ->> 'variant_name', '');
        end if;
        if jsonb_typeof(v_limit -> 'max') is distinct from 'number'
           or (v_limit ->> 'max')::numeric
              <> trunc((v_limit ->> 'max')::numeric)
           or (v_limit ->> 'max')::integer < v_min
           or (v_limit ->> 'max')::integer > 20 then
          raise exception '«%»: el máximo con «%» debe ser un entero entre % y 20.',
            v_group_name, v_limit ->> 'variant_name', v_min;
        end if;
        insert into public.product_choice_variant_limits (
          store_id, product_id, group_id, variant_id, max_selections)
        values (
          p_store_id, p_product_id, v_group_id, v_variant_id,
          (v_limit ->> 'max')::integer)
        on conflict (group_id, variant_id) do update
          set max_selections = excluded.max_selections;
      end loop;
    end if;
  end loop;

  if p_replace then
    update public.product_choice_groups
       set is_active = false
     where product_id = p_product_id and store_id = p_store_id and is_active
       and not (id = any (v_seen_groups));
  end if;

  return jsonb_build_object(
    'new_choice_groups', v_new_groups,
    'updated_choice_groups', v_updated_groups,
    'new_choice_options', v_new_options,
    'updated_choice_options', v_updated_options);
end;
$$;
revoke execute on function public.save_product_choice_groups(
  uuid, uuid, jsonb, boolean) from public, anon, authenticated;

-- Guardar grupo + opciones + extras + elecciones (editor del panel).
-- Reutiliza la RPC de 4 argumentos (migración 012) en la misma
-- transacción: si las elecciones no son válidas, no se guarda nada.
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb,
  p_extras jsonb,
  p_choice_groups jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar el menú/catálogo.';
  end if;
  v_id := public.save_catalog_product(
    p_store_id, p_product, p_variants, p_extras);
  perform public.save_product_choice_groups(
    p_store_id, v_id, coalesce(p_choice_groups, '[]'::jsonb), true);
  return v_id;
end;
$$;

-- 6) Importar catálogo con extras y elecciones (CSV ampliado) --------------
create or replace function public.import_catalog(
  p_store_id uuid,
  p_products jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_variant jsonb;
  v_category_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_price numeric(12,2);
  v_variant_price numeric(12,2);
  v_order integer;
  v_new_products integer := 0;
  v_updated_products integer := 0;
  v_new_variants integer := 0;
  v_updated_variants integer := 0;
  v_new_categories integer := 0;
  v_extra jsonb;
  v_extra_id uuid;
  v_new_extras integer := 0;
  v_updated_extras integer := 0;
  v_choice_counts jsonb;
  v_new_choice_groups integer := 0;
  v_updated_choice_groups integer := 0;
  v_new_choice_options integer := 0;
  v_updated_choice_options integer := 0;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para importar el menú/catálogo.';
  end if;
  if p_products is null or jsonb_typeof(p_products) <> 'array'
     or jsonb_array_length(p_products) = 0
     or jsonb_array_length(p_products) > 1000 then
    raise exception 'El archivo no trae productos válidos para importar (máximo 1000).';
  end if;

  for v_entry in select value from jsonb_array_elements(p_products) loop
    if length(trim(coalesce(v_entry ->> 'name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'name', ''))) > 160
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) > 120 then
      raise exception 'Un producto o categoría del archivo no es válido.';
    end if;
    if jsonb_typeof(v_entry -> 'price') is distinct from 'number'
       or (v_entry ->> 'price')::numeric < 0 then
      raise exception 'Precio inválido para «%».', v_entry ->> 'name';
    end if;
    v_price := (v_entry ->> 'price')::numeric;

    v_category_id := nullif(v_entry ->> 'category_id', '')::uuid;
    if v_category_id is not null then
      if not exists (select 1 from public.categories
                      where id = v_category_id and store_id = p_store_id) then
        raise exception 'Una categoría del archivo no pertenece a este establecimiento.';
      end if;
    else
      select id into v_category_id from public.categories
       where store_id = p_store_id
         and lower(name) = lower(trim(v_entry ->> 'category_name'))
       limit 1;
      if v_category_id is null then
        insert into public.categories (store_id, name)
        values (p_store_id, trim(v_entry ->> 'category_name'))
        returning id into v_category_id;
        v_new_categories := v_new_categories + 1;
      end if;
    end if;

    v_product_id := nullif(v_entry ->> 'product_id', '')::uuid;
    if v_product_id is not null then
      if not exists (select 1 from public.products
                      where id = v_product_id and store_id = p_store_id) then
        raise exception 'Un producto del archivo no pertenece a este establecimiento.';
      end if;
      update public.products set
        category_id = v_category_id,
        name = trim(v_entry ->> 'name'),
        description = coalesce(v_entry ->> 'description', ''),
        price = v_price,
        is_available = coalesce((v_entry ->> 'available')::boolean, true),
        is_active = true
      where id = v_product_id;
      v_updated_products := v_updated_products + 1;
    else
      insert into public.products (
        store_id, category_id, name, description, price, is_available)
      values (
        p_store_id, v_category_id, trim(v_entry ->> 'name'),
        coalesce(v_entry ->> 'description', ''), v_price,
        coalesce((v_entry ->> 'available')::boolean, true))
      returning id into v_product_id;
      v_new_products := v_new_products + 1;
    end if;

    v_order := 0;
    for v_variant in
      select value from jsonb_array_elements(
        coalesce(v_entry -> 'variants', '[]'::jsonb))
    loop
      if length(trim(coalesce(v_variant ->> 'name', ''))) < 1
         or length(trim(coalesce(v_variant ->> 'name', ''))) > 120
         or jsonb_typeof(v_variant -> 'price') is distinct from 'number'
         or (v_variant ->> 'price')::numeric < 0 then
        raise exception 'Una variante de «%» no es válida.', v_entry ->> 'name';
      end if;
      v_variant_price := (v_variant ->> 'price')::numeric;
      v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
      if v_variant_id is not null then
        if not exists (select 1 from public.product_variants
                        where id = v_variant_id and store_id = p_store_id
                          and product_id = v_product_id) then
          raise exception 'Una variante de «%» no pertenece a este producto.',
            v_entry ->> 'name';
        end if;
        update public.product_variants set
          name = trim(v_variant ->> 'name'),
          price_delta = v_variant_price - v_price,
          is_available = coalesce((v_variant ->> 'available')::boolean, true),
          is_active = true,
          sort_order = v_order
        where id = v_variant_id;
        v_updated_variants := v_updated_variants + 1;
      else
        insert into public.product_variants (
          store_id, product_id, name, price_delta, is_available, sort_order)
        values (
          p_store_id, v_product_id, trim(v_variant ->> 'name'),
          v_variant_price - v_price,
          coalesce((v_variant ->> 'available')::boolean, true), v_order)
        on conflict (product_id, name) do update set
          price_delta = excluded.price_delta,
          is_available = excluded.is_available,
          is_active = true,
          sort_order = excluded.sort_order;
        v_new_variants := v_new_variants + 1;
      end if;
      v_order := v_order + 1;
    end loop;

    -- Extras (columnas extra/precio_extra del CSV ampliado). Si la clave
    -- no viene (CSV anterior), los extras existentes no se tocan; nunca
    -- se desactiva ni borra un extra ausente del archivo.
    if v_entry ? 'extras' then
      if jsonb_typeof(v_entry -> 'extras') <> 'array'
         or jsonb_array_length(v_entry -> 'extras') > 50 then
        raise exception 'Los extras de «%» no son válidos.', v_entry ->> 'name';
      end if;
      v_order := 0;
      for v_extra in
        select value from jsonb_array_elements(v_entry -> 'extras')
      loop
        if length(trim(coalesce(v_extra ->> 'name', ''))) < 1
           or length(trim(coalesce(v_extra ->> 'name', ''))) > 120
           or jsonb_typeof(v_extra -> 'price') is distinct from 'number'
           or (v_extra ->> 'price')::numeric < 0 then
          raise exception 'Un extra de «%» no es válido.', v_entry ->> 'name';
        end if;
        v_extra_id := nullif(v_extra ->> 'id', '')::uuid;
        if v_extra_id is not null then
          if not exists (select 1 from public.product_extras
                          where id = v_extra_id and store_id = p_store_id
                            and product_id = v_product_id) then
            raise exception 'Un extra de «%» no pertenece a este grupo.',
              v_entry ->> 'name';
          end if;
          update public.product_extras set
            name = trim(v_extra ->> 'name'),
            price = (v_extra ->> 'price')::numeric,
            is_available = coalesce((v_extra ->> 'available')::boolean, true),
            is_active = true,
            sort_order = v_order
          where id = v_extra_id;
          v_updated_extras := v_updated_extras + 1;
        else
          insert into public.product_extras (
            store_id, product_id, name, price, is_available, sort_order)
          values (
            p_store_id, v_product_id, trim(v_extra ->> 'name'),
            (v_extra ->> 'price')::numeric,
            coalesce((v_extra ->> 'available')::boolean, true), v_order)
          on conflict (product_id, name) do update set
            price = excluded.price,
            is_available = excluded.is_available,
            is_active = true,
            sort_order = excluded.sort_order;
          v_new_extras := v_new_extras + 1;
        end if;
        v_order := v_order + 1;
      end loop;
    end if;
    -- Grupos de elección (columnas eleccion… del CSV ampliado). Si la
    -- clave no viene (CSV anterior), las elecciones existentes no se
    -- tocan; importar nunca desactiva ni borra elecciones ausentes.
    if v_entry ? 'choice_groups' then
      v_choice_counts := public.save_product_choice_groups(
        p_store_id, v_product_id, v_entry -> 'choice_groups', false);
      v_new_choice_groups := v_new_choice_groups
        + (v_choice_counts ->> 'new_choice_groups')::integer;
      v_updated_choice_groups := v_updated_choice_groups
        + (v_choice_counts ->> 'updated_choice_groups')::integer;
      v_new_choice_options := v_new_choice_options
        + (v_choice_counts ->> 'new_choice_options')::integer;
      v_updated_choice_options := v_updated_choice_options
        + (v_choice_counts ->> 'updated_choice_options')::integer;
    end if;
  end loop;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'import_catalog', 'products',
          jsonb_build_object(
            'new_products', v_new_products,
            'updated_products', v_updated_products,
            'new_variants', v_new_variants,
            'updated_variants', v_updated_variants,
            'new_categories', v_new_categories,
            'new_extras', v_new_extras,
            'updated_extras', v_updated_extras,
            'new_choice_groups', v_new_choice_groups,
            'updated_choice_groups', v_updated_choice_groups,
            'new_choice_options', v_new_choice_options,
            'updated_choice_options', v_updated_choice_options));

  return jsonb_build_object(
    'new_products', v_new_products,
    'updated_products', v_updated_products,
    'new_variants', v_new_variants,
    'updated_variants', v_updated_variants,
    'new_categories', v_new_categories,
    'new_extras', v_new_extras,
    'updated_extras', v_updated_extras,
    'new_choice_groups', v_new_choice_groups,
    'updated_choice_groups', v_updated_choice_groups,
    'new_choice_options', v_new_choice_options,
    'updated_choice_options', v_updated_choice_options);
end;
$$;


-- 7) POS con extras y elecciones (precios desde la base) --------------------
create or replace function public.confirm_sale(
  p_store_id uuid,
  p_branch_id uuid,
  p_items jsonb,
  p_discount numeric default 0,
  p_payment_method text default 'efectivo',
  p_idempotency_key text default null,
  p_customer_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.operations%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_reserved jsonb := '{}'::jsonb;
  v_qty numeric;
  v_stock numeric;
  v_subtotal numeric(12,2) := 0;
  v_tax_rate numeric;
  v_tax numeric(12,2);
  v_total numeric(12,2);
  v_operation_id uuid;
  v_folio text;
  v_cash_session uuid;
  v_card public.loyalty_cards%rowtype;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
  v_choices_total numeric(12,2);
  v_choices_snapshot jsonb;
begin
  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar ventas.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta debe incluir al menos un producto.';
  end if;
  if coalesce(p_discount, 0) < 0 then
    raise exception 'El descuento no puede ser negativo.';
  end if;
  if p_payment_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Método de pago no válido: %.', p_payment_method;
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_customer_id is not null and not exists (
       select 1 from public.customers
        where id = p_customer_id and store_id = p_store_id and is_active) then
    raise exception 'El cliente no pertenece a este establecimiento.';
  end if;

  -- Idempotencia: repetir la misma llave devuelve la venta ya registrada.
  if p_idempotency_key is not null then
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
  end if;

  if p_payment_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = p_branch_id and store_id = p_store_id and status = 'abierta';
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  -- Validar productos/stock y calcular subtotal con precios de la base.
  -- Bloqueo en orden de product_id para evitar interbloqueos entre ventas.
  for v_item in
    select value from jsonb_array_elements(p_items)
    order by value ->> 'product_id'
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    -- Variante: obligatoria si el producto tiene variantes activas; debe
    -- pertenecer al producto y a la tienda y estar disponible. El precio
    -- siempre sale de la base (base + delta), nunca del cliente.
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'La variante elegida de "%" no está disponible.', v_product.name;
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'El precio de la variante de "%" no es válido.', v_product.name;
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id and store_id = p_store_id
                     and is_active) then
      raise exception 'Elige una variante de "%" para venderlo.', v_product.name;
    end if;
    -- Extras: solo ids; pertenencia/disponibilidad/precio desde la base.
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    -- Elecciones: solo ids; reglas según variante y precio desde la base.
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
    if v_product.track_inventory then
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (p_store_id, p_branch_id, v_product.id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = p_branch_id and product_id = v_product.id
       for update;
      -- Reserva acumulada: varias líneas/variantes del mismo producto
      -- comparten existencias.
      if v_stock < coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                   + v_qty then
        raise exception 'Inventario insuficiente de "%": hay % y se piden %.',
          v_product.name, v_stock,
          coalesce((v_reserved ->> v_product.id::text)::numeric, 0) + v_qty;
      end if;
      v_reserved := jsonb_set(v_reserved, array[v_product.id::text],
        to_jsonb(coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                 + v_qty));
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if p_discount > v_subtotal then
    raise exception 'El descuento no puede superar el subtotal.';
  end if;
  select tax_rate into v_tax_rate from public.stores where id = p_store_id;
  v_tax := round((v_subtotal - p_discount) * coalesce(v_tax_rate, 0), 2);
  v_total := v_subtotal - p_discount + v_tax;
  v_folio := 'V-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel, status,
       payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (p_store_id, p_branch_id, p_customer_id, 'venta', 'mostrador',
       'finalizada', 'pagada', v_subtotal, p_discount, v_tax, v_total,
       v_folio, p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    -- Carrera con la misma llave de idempotencia: devolver la venta ganadora.
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
    raise;
  end;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      v_unit_price := v_product.price + v_variant.price_delta;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    -- Elecciones: solo ids; reglas según variante y precio desde la base.
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, choices,
       notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot, v_choices_snapshot,
            left(trim(regexp_replace(
              coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g')), 200));
    if v_product.track_inventory then
      update public.inventory_stock
         set quantity = quantity - v_qty
       where branch_id = p_branch_id and product_id = v_product.id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (p_store_id, p_branch_id, v_product.id, v_operation_id, 'venta',
              -v_qty, v_stock, 'Venta ' || v_folio, auth.uid());
    end if;
  end loop;

  insert into public.payments (store_id, operation_id, method, amount, received_by)
  values (p_store_id, v_operation_id, p_payment_method, v_total, auth.uid());

  if p_payment_method = 'efectivo' and v_total > 0 then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
    values (p_store_id, v_cash_session, v_operation_id, 'venta_efectivo',
            v_total, 'Venta ' || v_folio, auth.uid());
  end if;

  -- Sello de lealtad si la venta tiene cliente con tarjeta activa.
  if p_customer_id is not null then
    select * into v_card from public.loyalty_cards
     where customer_id = p_customer_id and store_id = p_store_id and is_active
     for update;
    if found then
      update public.loyalty_cards set stamps = stamps + 1 where id = v_card.id;
      insert into public.loyalty_ledger
        (store_id, customer_id, operation_id, delta, reason, created_by)
      values (p_store_id, p_customer_id, v_operation_id, 1,
              'Sello por venta ' || v_folio, auth.uid());
    end if;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'confirm_sale', 'operations', v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_total));

  return jsonb_build_object('operation_id', v_operation_id, 'folio', v_folio,
                            'total', v_total, 'idempotent_replay', false);
end;
$$;


-- 8) Pedido público con extras y elecciones ----------------------------------
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text,
  p_fulfillment_type text,
  p_delivery_address text,
  p_delivery_references text,
  p_table_label text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_existing public.operations%rowtype;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_note text;
  v_unit_price numeric(12,2);
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_address text;
  v_references text;
  v_table_label text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_delivery_fee numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
  v_extra_ids jsonb;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
  v_choices jsonb;
  v_choices_total numeric(12,2);
  v_choices_snapshot jsonb;
begin
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  v_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;

  if p_fulfillment_type is null
     or p_fulfillment_type not in ('domicilio', 'recoger', 'comer_dentro') then
    raise exception 'Elige cómo quieres recibir tu pedido.';
  end if;

  -- Dirección solo para domicilio (obligatoria); en las demás formas no se
  -- guarda dirección alguna aunque el cliente la mande.
  v_address := trim(regexp_replace(
    coalesce(p_delivery_address, ''), '\s+', ' ', 'g'));
  v_references := trim(regexp_replace(
    coalesce(p_delivery_references, ''), '\s+', ' ', 'g'));
  v_table_label := trim(regexp_replace(
    coalesce(p_table_label, ''), '\s+', ' ', 'g'));
  if p_fulfillment_type = 'domicilio' then
    if length(v_address) < 8 or length(v_address) > 300
       or v_address ~ '[[:cntrl:]]' then
      raise exception 'Escribe la dirección de entrega completa (calle, número y colonia).';
    end if;
    if length(v_references) > 300 or v_references ~ '[[:cntrl:]]' then
      raise exception 'Las referencias pueden tener hasta 300 caracteres.';
    end if;
    v_table_label := null;
  elsif p_fulfillment_type = 'comer_dentro' then
    if length(v_table_label) > 60 or v_table_label ~ '[[:cntrl:]]' then
      raise exception 'La mesa indicada puede tener hasta 60 caracteres.';
    end if;
    v_address := null;
    v_references := null;
    if v_table_label = '' then v_table_label := null; end if;
  else
    v_address := null;
    v_references := null;
    v_table_label := null;
  end if;

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu pedido.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'El pedido puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null
       and coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Una variante del pedido no es válida.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    if v_item ? 'note' and jsonb_typeof(v_item -> 'note') <> 'string'
       and jsonb_typeof(v_item -> 'note') <> 'null' then
      raise exception 'La nota de un producto no es válida.';
    end if;
    v_note := trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g'));
    if length(v_note) > 200 or v_note ~ '[[:cntrl:]]' then
      raise exception 'La nota de cada producto puede tener hasta 200 caracteres.';
    end if;
    -- Extras: solo ids (cualquier precio enviado se ignora).
    if v_item ? 'extra_ids' and jsonb_typeof(v_item -> 'extra_ids') <> 'array' then
      raise exception 'Los extras de un producto no son válidos. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    if jsonb_array_length(coalesce(v_item -> 'extra_ids', '[]'::jsonb)) > 10 then
      raise exception 'Cada producto puede llevar hasta 10 extras.';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(
        coalesce(v_item -> 'extra_ids', '[]'::jsonb)) e
       where e !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    ) then
      raise exception 'Un extra del pedido no es válido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    -- Elecciones: solo ids (cualquier precio enviado se ignora).
    if v_item ? 'choices'
       and jsonb_typeof(v_item -> 'choices') <> 'array' then
      raise exception 'Las elecciones de un producto no son válidas. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    if jsonb_array_length(coalesce(v_item -> 'choices', '[]'::jsonb)) > 10 then
      raise exception 'Cada producto puede llevar hasta 10 grupos de elección.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;

  -- Bloqueo de la fila: serializa pedidos de esta tienda para idempotencia,
  -- antiabuso y configuración vigente (abierta/acepta/entrega/pagos).
  select * into v_store from public.stores where id = v_store.id for update;

  select * into v_existing from public.operations
   where store_id = v_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.channel <> 'marketplace' then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'subtotal', v_existing.subtotal,
      'delivery_fee', v_existing.delivery_fee,
      'total', v_existing.total,
      'fulfillment_type', v_existing.fulfillment_type,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta pedidos en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para pedidos en línea.';
  end if;
  if (p_fulfillment_type = 'domicilio' and not v_store.offers_delivery)
     or (p_fulfillment_type = 'recoger' and not v_store.offers_pickup)
     or (p_fulfillment_type = 'comer_dentro' and not v_store.offers_dine_in) then
    raise exception 'Esta tienda no ofrece esa forma de entrega. Elige otra de las opciones disponibles.';
  end if;

  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir pedidos.';
  end if;

  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varios pedidos recientes a esta tienda. Espera unos minutos antes de enviar otro.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchos pedidos en poco tiempo. Inténtalo en unos minutos.';
  end if;

  -- Grupos/opciones/extras de ESA tienda, disponibles; precio desde la
  -- base. Líneas iguales (grupo+opción+extras+comentario) se suman, tope 99.
  for v_product_id, v_variant_id, v_note, v_extra_ids, v_choices, v_qty in
    select (value ->> 'product_id')::uuid,
           nullif(coalesce(value ->> 'variant_id',
                           value ->> 'product_variant_id'), '')::uuid,
           trim(regexp_replace(coalesce(value ->> 'note', ''),
                               '\s+', ' ', 'g')),
           coalesce((
             select jsonb_agg(e order by e)
               from jsonb_array_elements_text(
                 coalesce(value -> 'extra_ids', '[]'::jsonb)) e
           ), '[]'::jsonb),
           coalesce((
             select jsonb_agg(
                      jsonb_build_object(
                        'group_id', g ->> 'group_id',
                        'option_ids', coalesce((
                          select jsonb_agg(o order by o)
                            from jsonb_array_elements_text(
                              coalesce(g -> 'option_ids', '[]'::jsonb)) o
                        ), '[]'::jsonb))
                      order by g ->> 'group_id')
               from jsonb_array_elements(
                 coalesce(value -> 'choices', '[]'::jsonb)) g
           ), '[]'::jsonb),
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2, 3, 4, 5
     order by 1, 2, 3, 4::text, 5::text
  loop
    if v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    select * into v_product from public.products
     where id = v_product_id and store_id = v_store.id
     for share;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = v_store.id
       for share;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'Una variante ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id
                     and store_id = v_store.id and is_active) then
      raise exception 'Elige una variante (opción) de un producto de tu pedido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        v_store.id, v_product.id, v_extra_ids, v_product.name) e;
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        v_store.id, v_product.id, v_variant_id, v_choices,
        v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total del pedido debe ser mayor que cero.';
  end if;

  -- Envío y mínimo desde la configuración de la tienda, nunca del cliente.
  if p_fulfillment_type = 'domicilio' then
    if v_subtotal < v_store.delivery_minimum then
      raise exception 'El pedido mínimo para envío a domicilio es de $% en productos. Agrega más productos o elige otra forma de entrega.',
        trim(to_char(v_store.delivery_minimum, 'FM999999990.00'));
    end if;
    v_delivery_fee := v_store.delivery_fee;
  end if;
  v_total := v_subtotal + v_delivery_fee;
  if v_total > 50000 then
    raise exception 'El pedido supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       customer_user_id, fulfillment_type, delivery_address,
       delivery_references, delivery_fee, table_label,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       auth.uid(), p_fulfillment_type, v_address,
       nullif(v_references, ''), v_delivery_fee, v_table_label,
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_total, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'subtotal', v_existing.subtotal,
        'delivery_fee', v_existing.delivery_fee,
        'total', v_existing.total,
        'fulfillment_type', v_existing.fulfillment_type,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', v_store.name,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total, variant_id, variant_name, notes, extras,
     choices)
  select v_store.id, v_operation_id, line.product_id, line.product_name,
         line.qty,
         line.base_price + ex.extras_total + ch.choices_total,
         round(line.qty * (line.base_price + ex.extras_total
                           + ch.choices_total), 2),
         line.variant_id, line.variant_name, line.note,
         ex.extras_snapshot, ch.choices_snapshot
    from (
      -- OFFSET 0: barrera para que las validaciones (volátiles, lanzan
      -- error) se evalúen ya con el producto correcto de cada línea.
      select agg.product_id, p.name as product_name,
             p.price + coalesce(v.price_delta, 0) as base_price,
             agg.qty, v.id as variant_id, v.name as variant_name,
             agg.note, agg.extra_ids, agg.choices
        from (
      select (value ->> 'product_id')::uuid as product_id,
             nullif(coalesce(value ->> 'variant_id',
                             value ->> 'product_variant_id'), '')::uuid
               as variant_id,
             trim(regexp_replace(coalesce(value ->> 'note', ''),
                                 '\s+', ' ', 'g')) as note,
             coalesce((
               select jsonb_agg(e order by e)
                 from jsonb_array_elements_text(
                   coalesce(value -> 'extra_ids', '[]'::jsonb)) e
             ), '[]'::jsonb) as extra_ids,
             coalesce((
             select jsonb_agg(
                      jsonb_build_object(
                        'group_id', g ->> 'group_id',
                        'option_ids', coalesce((
                          select jsonb_agg(o order by o)
                            from jsonb_array_elements_text(
                                coalesce(g -> 'option_ids', '[]'::jsonb)) o
                        ), '[]'::jsonb))
                      order by g ->> 'group_id')
               from jsonb_array_elements(
                   coalesce(value -> 'choices', '[]'::jsonb)) g
             ), '[]'::jsonb) as choices,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2, 3, 4, 5
        ) agg
        join public.products p
          on p.id = agg.product_id and p.store_id = v_store.id
        left join public.product_variants v
          on v.id = agg.variant_id and v.product_id = p.id
             and v.store_id = v_store.id
       offset 0
    ) line
    cross join lateral public.validate_line_extras(
      v_store.id, line.product_id, line.extra_ids, line.product_name) ex
    cross join lateral public.validate_line_choices(
      v_store.id, line.product_id, line.variant_id, line.choices,
      line.product_name) ch;

  -- Auditoría sin datos de contacto ni dirección: folio, montos y entrega.
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'subtotal', v_subtotal,
                        'delivery_fee', v_delivery_fee, 'total', v_total,
                        'fulfillment_type', p_fulfillment_type,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'subtotal', v_subtotal,
    'delivery_fee', v_delivery_fee,
    'total', v_total,
    'fulfillment_type', p_fulfillment_type,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

comment on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text) is
  'Pedido público agrupado: valida tienda, entrega, pago, grupos/opciones/extras/elecciones y comentario en el servidor; precios (opción + extras + elecciones) y envío desde la base; sin cobro ni descuento de inventario.';


-- 9) Seguimiento e historial con snapshot de extras y elecciones -------------
create or replace function public.get_public_request_status(
  p_tracking_code uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'subtotal', o.subtotal,
           'delivery_fee', o.delivery_fee,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'payment_method', o.requested_payment_method,
           'fulfillment_type', o.fulfillment_type,
           'delivery_address', o.delivery_address,
           'delivery_references', o.delivery_references,
           'table_label', o.table_label,
           'prep_time_minutes', s.prep_time_minutes,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'created_at', o.created_at,
           'updated_at', o.updated_at,
           'items', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'name', i.product_name,
                      'variant_name', i.variant_name,
                      'extras', i.extras,
                    'choices', i.choices,
                      'choices', i.choices,
                      'note', i.notes,
                      'quantity', i.quantity,
                      'unit_price', i.unit_price,
                      'line_total', i.line_total)
                    order by i.created_at)
               from public.operation_items i
              where i.operation_id = o.id and i.store_id = o.store_id
           ), '[]'::jsonb))
    into v_result
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.channel = 'marketplace';
  return v_result; -- null si el código no existe: no se revela nada más
end;
$$;

drop function if exists public.list_my_public_requests(integer);
create function public.list_my_public_requests(p_limit integer default 50)
returns table (
  folio text,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  payment_method text,
  tracking_code uuid,
  created_at timestamptz,
  items jsonb,
  fulfillment_type text,
  subtotal numeric,
  delivery_fee numeric,
  status_reason text,
  contact_phone text,
  contact_whatsapp text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.status, o.payment_status, o.total, s.name, s.slug,
         o.requested_payment_method, o.public_tracking_code, o.created_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', i.product_name,
                    'variant_name', i.variant_name,
                    'extras', i.extras,
                    'note', i.notes,
                    'quantity', i.quantity,
                    'unit_price', i.unit_price)
                  order by i.created_at)
             from public.operation_items i
            where i.operation_id = o.id and i.store_id = o.store_id
         ), '[]'::jsonb),
         o.fulfillment_type, o.subtotal, o.delivery_fee, o.status_reason,
         s.contact_phone, s.contact_whatsapp
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.channel = 'marketplace'
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;


-- 10) Pedido interno (cocina/mesa) con elecciones validadas en servidor ------
-- Antes el panel insertaba operación+líneas por RLS con precios del
-- cliente; ahora la RPC recalcula opción+extras desde la base.
create or replace function public.create_internal_operation(
  p_store_id uuid,
  p_branch_id uuid,
  p_channel text,
  p_customer_name text,
  p_table_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
  v_choices_total numeric(12,2);
  v_choices_snapshot jsonb;
  v_note text;
  v_result public.operations%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'operations.write') then
    raise exception 'Sin permiso para crear pedidos.';
  end if;
  if p_channel is null or p_channel not in ('mesa', 'para_llevar', 'mostrador') then
    raise exception 'Canal de pedido no válido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'El pedido debe incluir entre 1 y 50 productos.';
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_table_id is not null and not exists (
    select 1 from public.restaurant_tables
     where id = p_table_id and store_id = p_store_id
       and branch_id = p_branch_id and is_active
  ) then
    raise exception 'La mesa no pertenece a esta sucursal.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'La opción elegida de «%» no está disponible.', v_product.name;
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id and store_id = p_store_id
                     and is_active) then
      raise exception 'Elige una opción de «%».', v_product.name;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
    if v_unit_price < 0 then
      raise exception 'El precio de «%» no es válido.', v_product.name;
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  v_folio := 'P-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  insert into public.operations
    (store_id, branch_id, table_id, operation_type, channel, customer_name,
     status, payment_status, subtotal, discount, tax, total, folio,
     created_by)
  values
    (p_store_id, p_branch_id, p_table_id, 'pedido', p_channel,
     coalesce(nullif(trim(p_customer_name), ''), 'Cliente'),
     'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
     auth.uid())
  returning * into v_result;
  v_operation_id := v_result.id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_unit_price := v_product.price;
    v_variant := null;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      v_unit_price := v_product.price + v_variant.price_delta;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
    v_note := left(trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g')), 200);
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, choices,
       notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot, v_choices_snapshot, v_note);
  end loop;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'create_internal_operation', 'operations',
          v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_subtotal,
                             'channel', p_channel));
  return to_jsonb(v_result);
end;
$$;


-- 11) Grants mínimos ----------------------------------------------------------
revoke execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) to authenticated;
-- confirm_sale / create_public_request / create_internal_operation /
-- import_catalog / seguimiento conservan sus grants (create or replace
-- no los pierde); se reafirman los públicos por claridad.
grant execute on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;
revoke execute on function public.list_my_public_requests(integer)
  from public, anon;
grant execute on function public.list_my_public_requests(integer)
  to authenticated;

-- ===== supabase/migrations/20261229001400_menu_media_featured.sql =====
-- APP RESTAURANTE — Fotos, portada/logo y destacados (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal (después de 012 y 013). Diseño en docs/MENU_DESDE_CERO.md y
-- docs/REDISENO_CLIENTE.md.
--
-- * stores.cover_image_url / logo_image_url: foto de portada y logo de la
--   vista cliente. categories.image_url: foto del carrusel de categorías.
--   products.is_featured: destacado elegido por el negocio (único
--   criterio de «Destacados»; sin ventas ni calificaciones inventadas).
-- * Las fotos subidas viven en el bucket PRIVADO `store-media`, ruta
--   <store_id>/<productos|categorias|portada|logo>/<uuid>.<ext>, y en la
--   base se guarda la referencia `storage://store-media/<ruta>` (o una
--   URL https externa pegada a mano). Nunca se guarda una URL firmada.
-- * Políticas de Storage: subir/borrar solo miembros con permiso de ESA
--   tienda (products.write para productos/categorías, settings.write
--   para portada/logo); lectura pública SOLO de fotos referenciadas por
--   un producto/categoría activo o por la portada/logo de una tienda
--   pública y activa. Una foto sin referencia o de tienda privada no se
--   puede leer en público aunque se conozca la ruta.
-- * Guarda: ninguna fila puede referenciar una foto de otra tienda.
-- * Compatibilidad: la app nueva lee con select('*'); sin esta migración
--   no hay portada/destacados y subir foto explica que falta aplicarla.

-- 1) Columnas ---------------------------------------------------------------
alter table public.stores
  add column if not exists cover_image_url text
    check (cover_image_url is null or length(cover_image_url) <= 2048),
  add column if not exists logo_image_url text
    check (logo_image_url is null or length(logo_image_url) <= 2048);

alter table public.categories
  add column if not exists image_url text
    check (image_url is null or length(image_url) <= 2048);

alter table public.products
  add column if not exists is_featured boolean not null default false;

create index if not exists products_store_featured_idx
  on public.products (store_id)
  where is_featured and is_active;

comment on column public.stores.cover_image_url is
  'Portada de la vista cliente: referencia storage://store-media/… o URL https.';
comment on column public.stores.logo_image_url is
  'Logo de la vista cliente: referencia storage://store-media/… o URL https.';
comment on column public.categories.image_url is
  'Foto de la categoría en el carrusel del cliente (o icono si falta).';
comment on column public.products.is_featured is
  'Destacado elegido por el negocio; criterio único de «Destacados».';

-- 2) Helpers de referencias de foto ------------------------------------------
-- Tienda dueña según la ruta (<store_id>/<tipo>/<archivo>); null si la
-- ruta no tiene esa forma (nunca revienta la política con un cast).
create or replace function public.store_media_store_id(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(coalesce(p_name, ''), '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

-- ¿La foto está referenciada por algo público? Solo así anon la lee.
create or replace function public.store_media_is_public(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.stores s
    where s.id = public.store_media_store_id(p_name)
      and s.is_public and s.is_active
      and (
        s.cover_image_url = 'storage://store-media/' || p_name
        or s.logo_image_url = 'storage://store-media/' || p_name
        or exists (
          select 1 from public.products p
          where p.store_id = s.id and p.is_active
            and p.image_url = 'storage://store-media/' || p_name
        )
        or exists (
          select 1 from public.categories c
          where c.store_id = s.id and c.is_active
            and c.image_url = 'storage://store-media/' || p_name
        )
      )
  );
$$;

-- ¿Puede la persona en sesión subir/borrar esta ruta? Permiso según tipo.
create or replace function public.store_media_can_write(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case split_part(coalesce(p_name, ''), '/', 2)
    when 'portada' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'logo' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'productos' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'categorias' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    else false
  end
  and split_part(coalesce(p_name, ''), '/', 3) <> ''
  and p_name !~ '\.\.';
$$;

-- Lectura de miembro (panel): ver las fotos de su tienda aunque aún no
-- estén referenciadas o la tienda no sea pública.
create or replace function public.store_media_can_read_member(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_store_permission(
      public.store_media_store_id(p_name), 'products.read')
    or public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write');
$$;

revoke execute on function public.store_media_store_id(text) from public;
revoke execute on function public.store_media_is_public(text) from public;
revoke execute on function public.store_media_can_write(text) from public;
revoke execute on function public.store_media_can_read_member(text)
  from public;
grant execute on function public.store_media_store_id(text),
  public.store_media_is_public(text),
  public.store_media_can_write(text),
  public.store_media_can_read_member(text)
  to anon, authenticated;

-- 3) Guarda anti-referencia cruzada ------------------------------------------
-- Una fila solo puede referenciar fotos de su propia tienda.
create or replace function public.guard_store_media_ref()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_refs text[];
  v_ref text;
begin
  if tg_table_name = 'stores' then
    v_store_id := new.id;
    v_refs := array[new.cover_image_url, new.logo_image_url];
  else
    v_store_id := new.store_id;
    v_refs := array[new.image_url];
  end if;
  foreach v_ref in array v_refs loop
    if v_ref like 'storage://%'
       and v_ref not like 'storage://store-media/' || v_store_id || '/%' then
      raise exception 'La foto no pertenece a este establecimiento.';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists stores_media_ref_guard on public.stores;
create trigger stores_media_ref_guard
  before insert or update of cover_image_url, logo_image_url
  on public.stores
  for each row execute function public.guard_store_media_ref();

drop trigger if exists products_media_ref_guard on public.products;
create trigger products_media_ref_guard
  before insert or update of image_url
  on public.products
  for each row execute function public.guard_store_media_ref();

drop trigger if exists categories_media_ref_guard on public.categories;
create trigger categories_media_ref_guard
  before insert or update of image_url
  on public.categories
  for each row execute function public.guard_store_media_ref();

-- 4) Vistas públicas (columnas nuevas AL FINAL) -------------------------------
create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open,
  s.accepts_public_requests,
  s.public_payment_methods,
  s.offers_delivery,
  s.delivery_fee,
  s.delivery_minimum,
  s.delivery_zones,
  s.offers_pickup,
  s.offers_dine_in,
  s.prep_time_minutes,
  s.contact_phone,
  s.contact_whatsapp,
  s.cover_image_url,
  s.logo_image_url
from public.stores s
where s.is_public and s.is_active;

create or replace view public.marketplace_categories as
select
  c.id,
  c.store_id,
  c.name,
  c.sort_order,
  c.image_url
from public.categories c
join public.stores s on s.id = c.store_id
where s.is_public and s.is_active and c.is_active;

create or replace view public.marketplace_products as
select
  p.id,
  p.store_id,
  p.category_id,
  p.name,
  p.description,
  p.kind,
  p.price,
  p.unit,
  p.image_url,
  p.is_available,
  p.is_featured
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active;

revoke all on public.marketplace_stores, public.marketplace_categories,
  public.marketplace_products from public;
grant select on public.marketplace_stores, public.marketplace_categories,
  public.marketplace_products to anon, authenticated;

-- 5) Guardar producto con destacado (editor) ---------------------------------
-- Reutiliza la RPC de 5 argumentos de la migración 013 y aplica
-- is_featured solo si viene en el payload (importar/CSV no lo pisa).
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb,
  p_extras jsonb,
  p_choice_groups jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar el menú/catálogo.';
  end if;
  v_id := public.save_catalog_product(
    p_store_id, p_product, p_variants, p_extras);
  perform public.save_product_choice_groups(
    p_store_id, v_id, coalesce(p_choice_groups, '[]'::jsonb), true);
  if p_product ? 'is_featured' then
    update public.products
       set is_featured = coalesce((p_product ->> 'is_featured')::boolean, false)
     where id = v_id and store_id = p_store_id;
  end if;
  return v_id;
end;
$$;

revoke execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- 6) Bucket privado + políticas (solo donde existe Storage) ------------------
-- En el Postgres embebido de pruebas el stub crea storage.buckets/objects;
-- en un Postgres sin Storage este bloque se salta sin romper la migración.
do $$
begin
  if exists (select 1 from information_schema.tables
              where table_schema = 'storage' and table_name = 'buckets')
     and exists (select 1 from information_schema.tables
                  where table_schema = 'storage'
                    and table_name = 'objects') then
    insert into storage.buckets
      (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'store-media', 'store-media', false, 5242880,
      array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set
      public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists store_media_select_public '
      || 'on storage.objects';
    execute 'create policy store_media_select_public '
      || 'on storage.objects for select to anon, authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_is_public(name))';

    execute 'drop policy if exists store_media_select_member '
      || 'on storage.objects';
    execute 'create policy store_media_select_member '
      || 'on storage.objects for select to authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_can_read_member(name))';

    execute 'drop policy if exists store_media_insert on storage.objects';
    execute 'create policy store_media_insert '
      || 'on storage.objects for insert to authenticated '
      || 'with check (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name))';

    execute 'drop policy if exists store_media_update on storage.objects';
    execute 'create policy store_media_update '
      || 'on storage.objects for update to authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name)) '
      || 'with check (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name))';

    execute 'drop policy if exists store_media_delete on storage.objects';
    execute 'create policy store_media_delete '
      || 'on storage.objects for delete to authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name))';
  end if;
end $$;

-- ===== supabase/migrations/20261229001500_import_dedupe.sql =====
-- APP RESTAURANTE — Reimportación sin duplicados (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica el agente principal
-- después de 014. Causa raíz: import_catalog solo actualizaba cuando el
-- payload traía product_id; al cargar el CSV agrupado por script con
-- product_id nulo creó productos nuevos con el mismo nombre+categoría.
-- Corrección: casar por categoría+nombre normalizados (mayúsculas,
-- acentos y espacios) y actualizar el producto más completo. Igual para
-- categoría, variantes y extras sin id. No borra ni desactiva ausentes.

-- 1) Normalización compartida (misma idea que normalizeName en el cliente)
create or replace function public.normalize_catalog_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    translate(
      lower(trim(coalesce(p_name, ''))),
      'áàäâãåéèëêíìïîóòöôõúùüûýÿñç',
      'aaaaaaeeeeiiiiooooouuuuyync'),
    '\s+', ' ', 'g');
$$;

comment on function public.normalize_catalog_name(text) is
  'Nombre normalizado para casar catálogo al importar: minúsculas, sin acentos y espacios simples.';

revoke execute on function public.normalize_catalog_name(text)
  from public, anon;
grant execute on function public.normalize_catalog_name(text)
  to authenticated;

create index if not exists categories_store_normalized_name_idx
  on public.categories (store_id, public.normalize_catalog_name(name));
create index if not exists products_store_normalized_name_idx
  on public.products (store_id, public.normalize_catalog_name(name));

-- 2) import_catalog: misma función de la migración 013, con casado por
-- categoría+nombre normalizados cuando no viene product_id.
create or replace function public.import_catalog(
  p_store_id uuid,
  p_products jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_variant jsonb;
  v_category_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_price numeric(12,2);
  v_variant_price numeric(12,2);
  v_order integer;
  v_new_products integer := 0;
  v_updated_products integer := 0;
  v_new_variants integer := 0;
  v_updated_variants integer := 0;
  v_new_categories integer := 0;
  v_extra jsonb;
  v_extra_id uuid;
  v_new_extras integer := 0;
  v_updated_extras integer := 0;
  v_choice_counts jsonb;
  v_new_choice_groups integer := 0;
  v_updated_choice_groups integer := 0;
  v_new_choice_options integer := 0;
  v_updated_choice_options integer := 0;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para importar el menú/catálogo.';
  end if;
  if p_products is null or jsonb_typeof(p_products) <> 'array'
     or jsonb_array_length(p_products) = 0
     or jsonb_array_length(p_products) > 1000 then
    raise exception 'El archivo no trae productos válidos para importar (máximo 1000).';
  end if;

  for v_entry in select value from jsonb_array_elements(p_products) loop
    if length(trim(coalesce(v_entry ->> 'name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'name', ''))) > 160
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) > 120 then
      raise exception 'Un producto o categoría del archivo no es válido.';
    end if;
    if jsonb_typeof(v_entry -> 'price') is distinct from 'number'
       or (v_entry ->> 'price')::numeric < 0 then
      raise exception 'Precio inválido para «%».', v_entry ->> 'name';
    end if;
    v_price := (v_entry ->> 'price')::numeric;

    v_category_id := nullif(v_entry ->> 'category_id', '')::uuid;
    if v_category_id is not null then
      if not exists (select 1 from public.categories
                      where id = v_category_id and store_id = p_store_id) then
        raise exception 'Una categoría del archivo no pertenece a este establecimiento.';
      end if;
    else
      select id into v_category_id from public.categories
       where store_id = p_store_id
         and public.normalize_catalog_name(name)
           = public.normalize_catalog_name(v_entry ->> 'category_name')
       order by is_active desc, updated_at desc, created_at desc, id
       limit 1;
      if v_category_id is not null then
        update public.categories set is_active = true
         where id = v_category_id and not is_active;
      end if;
      if v_category_id is null then
        insert into public.categories (store_id, name)
        values (p_store_id, trim(v_entry ->> 'category_name'))
        returning id into v_category_id;
        v_new_categories := v_new_categories + 1;
      end if;
    end if;

    v_product_id := nullif(v_entry ->> 'product_id', '')::uuid;
    if v_product_id is null then
      -- Reimportar sin id (CSV/script) casa por categoría+nombre
      -- normalizados y actualiza el más completo; nunca duplica.
      select p.id into v_product_id
        from public.products p
        left join public.categories c
          on c.id = p.category_id and c.store_id = p.store_id
       where p.store_id = p_store_id
         and public.normalize_catalog_name(p.name)
           = public.normalize_catalog_name(v_entry ->> 'name')
         and public.normalize_catalog_name(coalesce(c.name, ''))
           = public.normalize_catalog_name(v_entry ->> 'category_name')
       order by
         (select count(*) from public.product_variants pv
           where pv.product_id = p.id and pv.is_active) desc,
         (select count(*) from public.product_extras pe
           where pe.product_id = p.id and pe.is_active) desc,
         (select count(*) from public.product_choice_groups pg
           where pg.product_id = p.id and pg.is_active) desc,
         (select count(*) from public.product_choice_options po
           where po.product_id = p.id and po.is_active) desc,
         (p.image_url is not null and trim(p.image_url) <> '') desc,
         p.is_featured desc,
         p.is_active desc,
         p.updated_at desc, p.created_at desc, p.id
       limit 1;
    end if;
    if v_product_id is not null then
      if not exists (select 1 from public.products
                      where id = v_product_id and store_id = p_store_id) then
        raise exception 'Un producto del archivo no pertenece a este establecimiento.';
      end if;
      update public.products set
        category_id = v_category_id,
        name = trim(v_entry ->> 'name'),
        description = coalesce(v_entry ->> 'description', ''),
        price = v_price,
        is_available = coalesce((v_entry ->> 'available')::boolean, true),
        is_active = true
      where id = v_product_id;
      v_updated_products := v_updated_products + 1;
    else
      insert into public.products (
        store_id, category_id, name, description, price, is_available)
      values (
        p_store_id, v_category_id, trim(v_entry ->> 'name'),
        coalesce(v_entry ->> 'description', ''), v_price,
        coalesce((v_entry ->> 'available')::boolean, true))
      returning id into v_product_id;
      v_new_products := v_new_products + 1;
    end if;

    v_order := 0;
    for v_variant in
      select value from jsonb_array_elements(
        coalesce(v_entry -> 'variants', '[]'::jsonb))
    loop
      if length(trim(coalesce(v_variant ->> 'name', ''))) < 1
         or length(trim(coalesce(v_variant ->> 'name', ''))) > 120
         or jsonb_typeof(v_variant -> 'price') is distinct from 'number'
         or (v_variant ->> 'price')::numeric < 0 then
        raise exception 'Una variante de «%» no es válida.', v_entry ->> 'name';
      end if;
      v_variant_price := (v_variant ->> 'price')::numeric;
      v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
      if v_variant_id is null then
        select id into v_variant_id from public.product_variants
         where product_id = v_product_id
           and public.normalize_catalog_name(name)
             = public.normalize_catalog_name(v_variant ->> 'name')
         order by is_active desc, updated_at desc, created_at desc, id
         limit 1;
      end if;
      if v_variant_id is not null then
        if not exists (select 1 from public.product_variants
                        where id = v_variant_id and store_id = p_store_id
                          and product_id = v_product_id) then
          raise exception 'Una variante de «%» no pertenece a este producto.',
            v_entry ->> 'name';
        end if;
        update public.product_variants set
          name = trim(v_variant ->> 'name'),
          price_delta = v_variant_price - v_price,
          is_available = coalesce((v_variant ->> 'available')::boolean, true),
          is_active = true,
          sort_order = v_order
        where id = v_variant_id;
        v_updated_variants := v_updated_variants + 1;
      else
        insert into public.product_variants (
          store_id, product_id, name, price_delta, is_available, sort_order)
        values (
          p_store_id, v_product_id, trim(v_variant ->> 'name'),
          v_variant_price - v_price,
          coalesce((v_variant ->> 'available')::boolean, true), v_order)
        on conflict (product_id, name) do update set
          price_delta = excluded.price_delta,
          is_available = excluded.is_available,
          is_active = true,
          sort_order = excluded.sort_order;
        v_new_variants := v_new_variants + 1;
      end if;
      v_order := v_order + 1;
    end loop;

    -- Extras (columnas extra/precio_extra del CSV ampliado). Si la clave
    -- no viene (CSV anterior), los extras existentes no se tocan; nunca
    -- se desactiva ni borra un extra ausente del archivo.
    if v_entry ? 'extras' then
      if jsonb_typeof(v_entry -> 'extras') <> 'array'
         or jsonb_array_length(v_entry -> 'extras') > 50 then
        raise exception 'Los extras de «%» no son válidos.', v_entry ->> 'name';
      end if;
      v_order := 0;
      for v_extra in
        select value from jsonb_array_elements(v_entry -> 'extras')
      loop
        if length(trim(coalesce(v_extra ->> 'name', ''))) < 1
           or length(trim(coalesce(v_extra ->> 'name', ''))) > 120
           or jsonb_typeof(v_extra -> 'price') is distinct from 'number'
           or (v_extra ->> 'price')::numeric < 0 then
          raise exception 'Un extra de «%» no es válido.', v_entry ->> 'name';
        end if;
        v_extra_id := nullif(v_extra ->> 'id', '')::uuid;
        if v_extra_id is null then
          select id into v_extra_id from public.product_extras
           where product_id = v_product_id
             and public.normalize_catalog_name(name)
               = public.normalize_catalog_name(v_extra ->> 'name')
           order by is_active desc, updated_at desc, created_at desc, id
           limit 1;
        end if;
        if v_extra_id is not null then
          if not exists (select 1 from public.product_extras
                          where id = v_extra_id and store_id = p_store_id
                            and product_id = v_product_id) then
            raise exception 'Un extra de «%» no pertenece a este grupo.',
              v_entry ->> 'name';
          end if;
          update public.product_extras set
            name = trim(v_extra ->> 'name'),
            price = (v_extra ->> 'price')::numeric,
            is_available = coalesce((v_extra ->> 'available')::boolean, true),
            is_active = true,
            sort_order = v_order
          where id = v_extra_id;
          v_updated_extras := v_updated_extras + 1;
        else
          insert into public.product_extras (
            store_id, product_id, name, price, is_available, sort_order)
          values (
            p_store_id, v_product_id, trim(v_extra ->> 'name'),
            (v_extra ->> 'price')::numeric,
            coalesce((v_extra ->> 'available')::boolean, true), v_order)
          on conflict (product_id, name) do update set
            price = excluded.price,
            is_available = excluded.is_available,
            is_active = true,
            sort_order = excluded.sort_order;
          v_new_extras := v_new_extras + 1;
        end if;
        v_order := v_order + 1;
      end loop;
    end if;
    -- Grupos de elección (columnas eleccion… del CSV ampliado). Si la
    -- clave no viene (CSV anterior), las elecciones existentes no se
    -- tocan; importar nunca desactiva ni borra elecciones ausentes.
    if v_entry ? 'choice_groups' then
      v_choice_counts := public.save_product_choice_groups(
        p_store_id, v_product_id, v_entry -> 'choice_groups', false);
      v_new_choice_groups := v_new_choice_groups
        + (v_choice_counts ->> 'new_choice_groups')::integer;
      v_updated_choice_groups := v_updated_choice_groups
        + (v_choice_counts ->> 'updated_choice_groups')::integer;
      v_new_choice_options := v_new_choice_options
        + (v_choice_counts ->> 'new_choice_options')::integer;
      v_updated_choice_options := v_updated_choice_options
        + (v_choice_counts ->> 'updated_choice_options')::integer;
    end if;
  end loop;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'import_catalog', 'products',
          jsonb_build_object(
            'new_products', v_new_products,
            'updated_products', v_updated_products,
            'new_variants', v_new_variants,
            'updated_variants', v_updated_variants,
            'new_categories', v_new_categories,
            'new_extras', v_new_extras,
            'updated_extras', v_updated_extras,
            'new_choice_groups', v_new_choice_groups,
            'updated_choice_groups', v_updated_choice_groups,
            'new_choice_options', v_new_choice_options,
            'updated_choice_options', v_updated_choice_options));

  return jsonb_build_object(
    'new_products', v_new_products,
    'updated_products', v_updated_products,
    'new_variants', v_new_variants,
    'updated_variants', v_updated_variants,
    'new_categories', v_new_categories,
    'new_extras', v_new_extras,
    'updated_extras', v_updated_extras,
    'new_choice_groups', v_new_choice_groups,
    'updated_choice_groups', v_updated_choice_groups,
    'new_choice_options', v_new_choice_options,
    'updated_choice_options', v_updated_choice_options);
end;
$$;

revoke execute on function public.import_catalog(uuid, jsonb)
  from public, anon;
grant execute on function public.import_catalog(uuid, jsonb)
  to authenticated;

-- ===== supabase/migrations/20261229001600_registro_negocios_superadmin.sql =====
-- APP RESTAURANTE — Registro de negocios + panel de superadministrador.
-- (Bloque G adelantado en esta parte: alta de establecimientos aprobada.)
--
-- Modelo aprobado por Jordy (29-dic-2026):
-- * Cualquier persona puede SOLICITAR registrar su negocio con un formulario
--   público sencillo. Enviar la solicitud NO crea cuenta ni tienda.
-- * Solo el superadministrador de plataforma (public.platform_admins)
--   revisa solicitudes y decide: ACEPTAR (nace la tienda con su plan y
--   módulos según giro, y la persona responsable queda como propietaria:
--   membresía owner si ya tenía cuenta con ese correo, o invitación de
--   propietario de un solo uso con enlace copiable si no), RECHAZAR con
--   motivo, o CREAR un establecimiento directamente (alta manual).
-- * No hay proveedor de correo conectado: la app NO envía correos. El
--   enlace de invitación se comparte manualmente (copiar / WhatsApp con
--   mensaje prellenado). Nunca se guardan contraseñas ni tokens en claro:
--   en store_invitations solo queda el hash SHA-256 (migración 009).
-- * Aislamiento: lo de un establecimiento no lo ve otro (RLS + FK
--   compuestas existentes). Esta migración además CIERRA el bypass que
--   tenía el admin de plataforma: is_platform_admin() ya NO concede
--   permisos dentro de tiendas ajenas (has_store_permission,
--   is_store_member y store_module_activated dejan de heredarlo). El
--   superadministrador administra la plataforma (solicitudes, tiendas,
--   planes, activar/suspender) sin entrar como dueño a paneles ajenos ni
--   ver ventas, clientes o caja; solo entra a un panel si también es
--   miembro de ese establecimiento. Las guardas de membresías/módulos
--   aceptan la marca transaccional 'app.platform_provisioning' que solo
--   ponen las RPC de esta migración tras verificar platform_admin.
-- * create_store_with_owner queda solo para el superadministrador (crear
--   una tienda propia): sin esto, cualquier cuenta podría saltarse la
--   aprobación creando su tienda directo.
-- * Solicitudes: tabla privada con RLS deny-by-default. anon no lee la
--   tabla: solo ejecuta submit_business_registration (validada y con
--   antiabuso en servidor) y get_business_registration_status (folio +
--   correo exactos, respuesta mínima). Nadie ve solicitudes ajenas.

-- ---------------------------------------------------------------------------
-- 1) Catálogo de giros (sectores) para el formulario y los módulos por giro
-- ---------------------------------------------------------------------------
create table if not exists public.business_sectors (
  key         text primary key check (key ~ '^[a-z0-9_]+$'),
  label       text not null check (length(trim(label)) between 1 and 80),
  group_label text not null default '',
  -- Módulos SaaS que nacen contratados+activados para este giro, además de
  -- los incluidos en el plan inicial.
  module_keys text[] not null default '{}',
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

insert into public.business_sectors (key, label, group_label, module_keys, sort_order) values
  ('cafeteria',       'Cafetería',              'Comida',              array['gastronomia'], 10),
  ('restaurante',     'Restaurante',            'Comida',              array['gastronomia'], 20),
  ('comida',          'Comida / antojitos',     'Comida',              array['gastronomia'], 30),
  ('bar',             'Bar',                    'Comida',              array['gastronomia'], 40),
  ('abarrotes',       'Abarrotes',              'Tiendas y comercio',  array['inventario','proveedores'], 50),
  ('tienda',          'Tienda / comercio',      'Tiendas y comercio',  array['inventario','proveedores'], 60),
  ('papeleria',       'Papelería',              'Tiendas y comercio',  array['inventario','proveedores'], 70),
  ('ropa',            'Ropa',                   'Tiendas y comercio',  array['inventario','proveedores'], 80),
  ('servicios',       'Servicios / taller',     'Servicios',           array['agenda'], 90),
  ('consultorio',     'Consultorio / dentista', 'Salud y belleza',     array['agenda'], 100),
  ('barberia',        'Barbería',               'Salud y belleza',     array['agenda'], 110),
  ('salon',           'Salón de belleza',       'Salud y belleza',     array['agenda'], 120),
  ('hotel',           'Hotel / hospedaje',      'Alojamiento',         array['alojamiento'], 130),
  ('cabanas',         'Cabañas',                'Alojamiento',         array['alojamiento'], 140),
  ('entretenimiento', 'Entretenimiento / eventos', 'Entretenimiento',  array['agenda'], 150),
  ('otro',            'Otro giro',              'Otro',                array[]::text[], 160)
on conflict (key) do update
  set label = excluded.label,
      group_label = excluded.group_label,
      module_keys = excluded.module_keys,
      sort_order = excluded.sort_order;

alter table public.business_sectors enable row level security;
drop policy if exists business_sectors_select on public.business_sectors;
create policy business_sectors_select on public.business_sectors
  for select to anon, authenticated using (is_active);
drop policy if exists business_sectors_write on public.business_sectors;
create policy business_sectors_write on public.business_sectors
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop trigger if exists business_sectors_set_updated_at on public.business_sectors;
create trigger business_sectors_set_updated_at before update on public.business_sectors
  for each row execute function public.set_updated_at();

revoke all on public.business_sectors from public;
grant select on public.business_sectors to anon, authenticated;
grant insert, update, delete on public.business_sectors to authenticated;

comment on table public.business_sectors is
  'Catálogo de giros para registrar un negocio y módulos que nacen según giro. Lectura pública solo de giros activos; escritura solo superadministrador.';

-- ---------------------------------------------------------------------------
-- 2) Solicitudes de registro de negocio (privadas)
-- ---------------------------------------------------------------------------
create table if not exists public.business_registration_requests (
  id               uuid primary key default gen_random_uuid(),
  folio            text not null unique
                   check (folio ~ '^NEG-[0-9A-F]{8}$'),
  business_name    text not null check (length(trim(business_name)) between 2 and 120),
  sector_key       text not null references public.business_sectors (key) on delete restrict,
  municipality     text not null check (length(trim(municipality)) between 2 and 120),
  locality         text check (locality is null or length(trim(locality)) between 1 and 120),
  owner_name       text not null check (length(trim(owner_name)) between 2 and 120),
  phone            text not null check (phone ~ '^[0-9]{10}$'),
  email            text not null
                   check (email = lower(trim(email))
                          and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
                          and length(email) <= 254),
  description      text not null default '' check (length(description) <= 500),
  has_menu         boolean not null default false,
  has_photos       boolean not null default false,
  status           text not null default 'pendiente'
                   check (status in ('pendiente', 'aceptada', 'rechazada')),
  source           text not null default 'publico'
                   check (source in ('publico', 'manual_superadmin')),
  idempotency_key  text unique
                   check (idempotency_key is null
                          or (length(idempotency_key) between 8 and 128
                              and idempotency_key ~ '^[A-Za-z0-9._-]+$')),
  rejection_reason text check (rejection_reason is null
                               or length(trim(rejection_reason)) between 5 and 500),
  reviewed_by      uuid references auth.users (id) on delete set null,
  reviewed_at      timestamptz,
  created_store_id uuid references public.stores (id) on delete set null,
  owner_user_id    uuid references auth.users (id) on delete set null,
  owner_invitation_id uuid references public.store_invitations (id) on delete set null,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'rechazada' or rejection_reason is not null),
  check (status <> 'aceptada' or created_store_id is not null)
);

-- Una sola solicitud pendiente por correo y por teléfono (la RPC lo valida
-- con bloqueo; estos índices lo garantizan sin carreras).
create unique index if not exists business_requests_one_pending_email_idx
  on public.business_registration_requests (email) where status = 'pendiente';
create unique index if not exists business_requests_one_pending_phone_idx
  on public.business_registration_requests (phone) where status = 'pendiente';
create index if not exists business_requests_status_idx
  on public.business_registration_requests (status, created_at desc);
create index if not exists business_requests_recent_idx
  on public.business_registration_requests (email, phone, created_at desc);

alter table public.business_registration_requests enable row level security;

-- Lectura directa: solo el superadministrador. Escritura directa: ninguna;
-- todo pasa por las RPC security definer de este archivo.
drop policy if exists business_requests_select_platform
  on public.business_registration_requests;
create policy business_requests_select_platform
  on public.business_registration_requests
  for select to authenticated using (public.is_platform_admin());

drop trigger if exists business_requests_set_updated_at
  on public.business_registration_requests;
create trigger business_requests_set_updated_at
  before update on public.business_registration_requests
  for each row execute function public.set_updated_at();

revoke all on public.business_registration_requests from public, anon;
grant select on public.business_registration_requests to authenticated;

comment on table public.business_registration_requests is
  'Solicitudes públicas para registrar un negocio. Privadas: solo las lee el superadministrador (RLS) o el solicitante con folio+correo vía RPC mínima. Enviar una solicitud no crea cuenta ni tienda.';

-- ---------------------------------------------------------------------------
-- 3) Cierre del bypass de plataforma dentro de tiendas ajenas
-- ---------------------------------------------------------------------------
-- Ser superadministrador ya NO da permisos de tienda: dentro de un
-- establecimiento manda la membresía y su rol, como para cualquier persona.
create or replace function public.is_store_member(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_members m
    join public.stores s on s.id = m.store_id
    where m.store_id = p_store_id
      and m.user_id = auth.uid()
      and m.is_active
      and s.is_active
  );
$$;

create or replace function public.has_store_permission(p_store_id uuid, p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_member public.store_members%rowtype;
begin
  if auth.uid() is null then
    return false;
  end if;
  -- Sin bypass de plataforma: el superadministrador solo tiene los
  -- permisos de su membresía en ESTA tienda (si es miembro).

  select m.* into v_member
  from public.store_members m
  join public.stores s on s.id = m.store_id
  where m.store_id = p_store_id
    and m.user_id = auth.uid()
    and m.is_active
    and s.is_active;
  if not found then
    return false;
  end if;

  if exists (
    select 1 from public.store_member_permissions
    where store_id = p_store_id and user_id = auth.uid()
      and permission_key = p_permission and effect = 'deny'
  ) then
    return false;
  end if;

  if exists (
    select 1 from public.store_member_permissions
    where store_id = p_store_id and user_id = auth.uid()
      and permission_key = p_permission and effect = 'grant'
  ) then
    return true;
  end if;

  if exists (
    select 1 from public.profile_permissions
    where permission_key = p_permission
      and profile_key = any (v_member.profiles)
  ) then
    return true;
  end if;

  return exists (
    select 1 from public.role_permissions
    where role = v_member.role and permission_key = p_permission
  );
end;
$$;

create or replace function public.store_module_activated(p_store_id uuid, p_module_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.store_modules
    where store_id = p_store_id and module_key = p_module_key and activated
  );
$$;

-- Guardas: la vía de plataforma es la marca transaccional que ponen las RPC
-- de alta tras verificar is_platform_admin(), no el rol por sí solo. Así el
-- superadministrador no puede tocar membresías/módulos ajenos por tabla.
create or replace function public.guard_store_member_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_owners integer;
  v_invitation_id text;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;

  -- Alta aprobada por el superadministrador (RPC de esta migración).
  if nullif(current_setting('app.platform_provisioning', true), '') = 'on'
     and public.is_platform_admin() then
    return coalesce(new, old);
  end if;

  -- Aceptación de invitación (Bloque B): marca transaccional + coincidencia
  -- exacta con una invitación pendiente para el correo en sesión.
  v_invitation_id := nullif(
    current_setting('app.accepting_invitation_id', true), '');
  if v_invitation_id is not null
     and tg_op in ('INSERT', 'UPDATE')
     and new.user_id = auth.uid()
     and exists (
       select 1 from public.store_invitations i
        where i.id::text = v_invitation_id
          and i.store_id = new.store_id
          and i.email = public.current_user_email()
          and i.role = new.role
          and i.profiles = new.profiles
          and i.branch_id is not distinct from new.branch_id
          and i.status = 'pendiente'
          and i.expires_at > now()
     ) then
    return new;
  end if;

  -- Bootstrap: crear la primera membresía owner de una tienda nueva
  -- (flujo de create_store_with_owner, solo superadministrador).
  if tg_op = 'INSERT' and new.user_id = auth.uid() and new.role = 'owner'
     and not exists (select 1 from public.store_members where store_id = new.store_id) then
    return new;
  end if;

  v_actor_role := public.store_role(coalesce(new.store_id, old.store_id));
  if v_actor_role is null
     or not public.has_store_permission(coalesce(new.store_id, old.store_id), 'staff.write') then
    raise exception 'Sin permiso para gestionar el personal de este establecimiento.';
  end if;
  if v_actor_role = 'staff' then
    raise exception 'El personal staff no gestiona membresías.';
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.user_id = auth.uid() then
    raise exception 'Nadie puede modificar su propia membresía.';
  end if;
  if tg_op = 'INSERT' and new.user_id = auth.uid() then
    raise exception 'Nadie puede asignarse una membresía a sí mismo.';
  end if;

  if v_actor_role = 'admin' then
    if tg_op in ('UPDATE', 'DELETE') and old.role in ('admin', 'owner') then
      raise exception 'Un admin no puede modificar a owners ni a otros admins.';
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.role in ('admin', 'owner') then
      raise exception 'Un admin no puede nombrar admins ni owners.';
    end if;
  end if;

  -- Nunca dejar la tienda sin owner activo.
  if tg_op = 'DELETE' and old.role = 'owner' and old.is_active then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and old.is_active
     and (new.role <> 'owner' or not new.is_active) then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

create or replace function public.guard_member_permission_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid := coalesce(new.store_id, old.store_id);
  v_target_user uuid := coalesce(new.user_id, old.user_id);
  v_actor_role text;
  v_target_role text;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if v_target_user = auth.uid() then
    raise exception 'Nadie puede asignarse permisos a sí mismo.';
  end if;
  v_actor_role := public.store_role(v_store_id);
  if v_actor_role is null or v_actor_role = 'staff'
     or not public.has_store_permission(v_store_id, 'staff.write') then
    raise exception 'Sin permiso para modificar permisos del personal.';
  end if;
  select role into v_target_role from public.store_members
   where store_id = v_store_id and user_id = v_target_user;
  if v_actor_role = 'admin' and v_target_role in ('admin', 'owner') then
    raise exception 'Un admin no puede modificar permisos de owners ni de otros admins.';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.effect = 'grant'
     and v_actor_role = 'admin'
     and not public.has_store_permission(v_store_id, new.permission_key) then
    raise exception 'No puedes conceder un permiso que tú no tienes.';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.guard_store_module_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if nullif(current_setting('app.platform_provisioning', true), '') = 'on'
     and public.is_platform_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma.';
  end if;
  if tg_op = 'UPDATE' and new.contracted is distinct from old.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma.';
  end if;
  return new;
end;
$$;

-- Políticas que daban al superadministrador acceso indiscriminado:
-- * stores_delete: ninguna tienda se borra desde la app (suspender sí).
-- * store_subscriptions_write: el plan se cambia por RPC auditada.
-- * platform_admins_write: nombrar superadministradores es operación de
--   servidor (SQL Editor / service_role), nunca desde la app.
-- * audit_log_select: el superadministrador ve la auditoría de plataforma
--   (store_id nulo); la de cada tienda, solo su owner/admin.
-- * store_integrations_select: solo owner/admin de esa tienda.
drop policy if exists stores_delete on public.stores;
drop policy if exists store_subscriptions_write on public.store_subscriptions;
drop policy if exists platform_admins_write on public.platform_admins;

drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log
  for select to authenticated
  using ((store_id is null and public.is_platform_admin())
         or (store_id is not null
             and public.store_role(store_id) in ('owner', 'admin')));

drop policy if exists store_integrations_select on public.store_integrations;
create policy store_integrations_select on public.store_integrations
  for select to authenticated
  using (public.store_role(store_id) in ('owner', 'admin'));

-- Directorio de personal: el correo ya no se expone por ser de plataforma;
-- solo staff.write de esa tienda o la propia persona (y hay que ser miembro).
create or replace function public.list_store_member_directory(p_store_id uuid)
returns table (
  user_id uuid,
  display_name text,
  email text,
  role text,
  branch_id uuid,
  is_active boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_can_see_email boolean;
begin
  if auth.uid() is null or not public.is_store_member(p_store_id) then
    raise exception 'Sin acceso al personal de este establecimiento.';
  end if;
  v_can_see_email := public.has_store_permission(p_store_id, 'staff.write');
  return query
    select m.user_id,
           coalesce(nullif(trim(up.display_name), ''), ''),
           case when v_can_see_email or m.user_id = auth.uid()
                then lower(trim(u.email)) else null end,
           m.role, m.branch_id, m.is_active
      from public.store_members m
      join auth.users u on u.id = m.user_id
      left join public.user_profiles up on up.user_id = m.user_id
     where m.store_id = p_store_id
     order by m.created_at;
end;
$$;

-- Crear tienda propia: solo superadministrador (si no, la aprobación de
-- solicitudes se podría saltar). Los demás negocios nacen al aceptar una
-- solicitud o por alta manual del superadministrador.
create or replace function public.create_store_with_owner(
  p_name text,
  p_slug text,
  p_sector text default 'restaurante',
  p_accent_color text default null,
  p_municipality text default null,
  p_state text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_plan_id text;
  v_sector text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear un establecimiento.';
  end if;
  if not public.is_platform_admin() then
    raise exception 'Los establecimientos nuevos se registran con el formulario «Registra tu negocio» y los aprueba la plataforma.';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre del establecimiento es obligatorio.';
  end if;
  v_sector := coalesce(nullif(lower(trim(p_sector)), ''), 'restaurante');

  begin
    insert into public.stores (slug, name, accent_color, sector, municipality, state)
    values (lower(trim(p_slug)), trim(p_name), p_accent_color,
            v_sector, p_municipality, p_state)
    returning id into v_store_id;
  exception when unique_violation then
    raise exception 'Ese identificador (slug) ya está en uso; elige otro.';
  end;

  insert into public.branches (store_id, name) values (v_store_id, 'Principal');
  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, auth.uid(), 'owner');

  select id into v_plan_id from public.plans
   where id = 'basico' and is_active;
  if v_plan_id is not null then
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end)
    values (v_store_id, v_plan_id, 'trial', now(), now() + interval '30 days');
    insert into public.store_modules (store_id, module_key, contracted, activated)
    select v_store_id, module_key, false, true
      from public.plan_modules where plan_id = v_plan_id;
  end if;

  -- Módulos según giro (catálogo business_sectors; comida → gastronomia).
  insert into public.store_modules (store_id, module_key, contracted, activated)
  select v_store_id, mk, false, true
    from public.business_sectors bs, unnest(bs.module_keys) as mk
   where bs.key = v_sector
  on conflict (store_id, module_key) do update set activated = true;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id)
  values (v_store_id, auth.uid(), 'create_store', 'stores', v_store_id);
  return v_store_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4) Validación/normalización compartida del formulario
-- ---------------------------------------------------------------------------
create or replace function public.normalize_business_registration(
  p_business_name text,
  p_sector_key text,
  p_municipality text,
  p_locality text,
  p_owner_name text,
  p_phone text,
  p_email text,
  p_description text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_business text := trim(regexp_replace(coalesce(p_business_name, ''), '\s+', ' ', 'g'));
  v_sector text := lower(trim(coalesce(p_sector_key, '')));
  v_municipality text := trim(regexp_replace(coalesce(p_municipality, ''), '\s+', ' ', 'g'));
  v_locality text := nullif(trim(regexp_replace(coalesce(p_locality, ''), '\s+', ' ', 'g')), '');
  v_owner text := trim(regexp_replace(coalesce(p_owner_name, ''), '\s+', ' ', 'g'));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_email text := lower(trim(coalesce(p_email, '')));
  v_description text := trim(coalesce(p_description, ''));
begin
  if length(v_business) < 2 or length(v_business) > 120
     or v_business ~ '[[:cntrl:]]' then
    raise exception 'Escribe el nombre de tu negocio (de 2 a 120 caracteres).';
  end if;
  if not exists (select 1 from public.business_sectors
                  where key = v_sector and is_active) then
    raise exception 'Elige el giro de tu negocio de la lista.';
  end if;
  if length(v_municipality) < 2 or length(v_municipality) > 120
     or v_municipality ~ '[[:cntrl:]]' then
    raise exception 'Escribe el municipio donde está tu negocio.';
  end if;
  if v_locality is not null and length(v_locality) > 120 then
    raise exception 'La localidad o colonia es demasiado larga.';
  end if;
  if length(v_owner) < 2 or length(v_owner) > 120
     or v_owner ~ '[[:cntrl:]]' then
    raise exception 'Escribe el nombre de la persona responsable del negocio.';
  end if;
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono o WhatsApp válido de 10 dígitos.';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Escribe un correo electrónico válido.';
  end if;
  if length(v_description) > 500 then
    raise exception 'La descripción breve puede tener hasta 500 caracteres.';
  end if;
  return jsonb_build_object(
    'business_name', v_business, 'sector_key', v_sector,
    'municipality', v_municipality, 'locality', v_locality,
    'owner_name', v_owner, 'phone', v_phone, 'email', v_email,
    'description', v_description);
end;
$$;

revoke execute on function public.normalize_business_registration(
  text, text, text, text, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5) Formulario público: enviar solicitud (anon) y consultar estado
-- ---------------------------------------------------------------------------
create or replace function public.submit_business_registration(
  p_business_name text,
  p_sector_key text,
  p_municipality text,
  p_locality text,
  p_owner_name text,
  p_phone text,
  p_email text,
  p_description text default '',
  p_has_menu boolean default false,
  p_has_photos boolean default false,
  p_idempotency_key text default null,
  p_website text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb;
  v_existing public.business_registration_requests%rowtype;
  v_request public.business_registration_requests%rowtype;
  v_recent integer;
  v_attempt integer;
begin
  -- Trampa anti-robot: el formulario real deja este campo vacío y oculto.
  if coalesce(trim(p_website), '') <> '' then
    raise exception 'No se pudo enviar la solicitud. Inténtalo de nuevo.';
  end if;
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  v_data := public.normalize_business_registration(
    p_business_name, p_sector_key, p_municipality, p_locality,
    p_owner_name, p_phone, p_email, p_description);

  -- Serializa por correo y por teléfono: duplicados y límites sin carreras.
  perform pg_advisory_xact_lock(
    hashtext('bizreg-email:' || (v_data ->> 'email')));
  perform pg_advisory_xact_lock(
    hashtext('bizreg-phone:' || (v_data ->> 'phone')));

  -- Idempotencia: reenviar el mismo formulario devuelve el mismo folio.
  select * into v_existing from public.business_registration_requests
   where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.email <> (v_data ->> 'email')
       or v_existing.phone <> (v_data ->> 'phone') then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio, 'status', v_existing.status,
      'business_name', v_existing.business_name,
      'created_at', v_existing.created_at, 'idempotent_replay', true);
  end if;

  -- Duplicada en revisión: no se crea otra ni se expone el folio ajeno.
  if exists (select 1 from public.business_registration_requests
              where status = 'pendiente'
                and (email = (v_data ->> 'email')
                     or phone = (v_data ->> 'phone'))) then
    raise exception 'Ya tenemos una solicitud en revisión con ese correo o teléfono. Puedes consultar su estado con tu folio; si necesitas corregir un dato, espera a que te contactemos.';
  end if;

  -- Antiabuso básico en servidor (no sustituye rate limiting de borde ni
  -- CAPTCHA si el formulario crece): 3 por correo/teléfono en 24 h y
  -- 60 solicitudes en total por hora.
  select count(*) into v_recent from public.business_registration_requests
   where created_at > now() - interval '24 hours'
     and (email = (v_data ->> 'email') or phone = (v_data ->> 'phone'));
  if v_recent >= 3 then
    raise exception 'Ya recibimos varias solicitudes con ese correo o teléfono. Espera a que te contactemos antes de enviar otra.';
  end if;
  select count(*) into v_recent from public.business_registration_requests
   where created_at > now() - interval '1 hour' and source = 'publico';
  if v_recent >= 60 then
    raise exception 'Estamos recibiendo muchas solicitudes en este momento. Inténtalo un poco más tarde.';
  end if;

  for v_attempt in 1..5 loop
    begin
      insert into public.business_registration_requests
        (folio, business_name, sector_key, municipality, locality,
         owner_name, phone, email, description, has_menu, has_photos,
         status, source, idempotency_key)
      values
        ('NEG-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
         v_data ->> 'business_name', v_data ->> 'sector_key',
         v_data ->> 'municipality', v_data ->> 'locality',
         v_data ->> 'owner_name', v_data ->> 'phone', v_data ->> 'email',
         v_data ->> 'description', coalesce(p_has_menu, false),
         coalesce(p_has_photos, false), 'pendiente', 'publico',
         p_idempotency_key)
      returning * into v_request;
      exit;
    exception when unique_violation then
      -- Colisión de folio (rarísima): reintentar. Duplicado pendiente por
      -- carrera: mensaje claro sin exponer datos.
      if exists (select 1 from public.business_registration_requests
                  where status = 'pendiente'
                    and (email = (v_data ->> 'email')
                         or phone = (v_data ->> 'phone'))) then
        raise exception 'Ya tenemos una solicitud en revisión con ese correo o teléfono. Puedes consultar su estado con tu folio.';
      end if;
      if v_attempt = 5 then raise; end if;
    end;
  end loop;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (null, auth.uid(), 'business_registration_submit',
     'business_registration_requests', v_request.id,
     jsonb_build_object('folio', v_request.folio,
                        'sector_key', v_request.sector_key,
                        'municipality', v_request.municipality));

  return jsonb_build_object(
    'folio', v_request.folio, 'status', v_request.status,
    'business_name', v_request.business_name,
    'created_at', v_request.created_at, 'idempotent_replay', false);
end;
$$;

-- Consulta de estado: folio + correo exactos, respuesta mínima. Sin el
-- correo correcto no se revela si el folio existe.
create or replace function public.get_business_registration_status(
  p_folio text,
  p_email text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_request public.business_registration_requests%rowtype;
  v_store public.stores%rowtype;
begin
  select * into v_request from public.business_registration_requests
   where folio = upper(trim(coalesce(p_folio, '')))
     and email = lower(trim(coalesce(p_email, '')));
  if not found then
    raise exception 'No encontramos una solicitud con ese folio y correo. Revisa ambos datos.';
  end if;
  if v_request.created_store_id is not null then
    select * into v_store from public.stores
     where id = v_request.created_store_id;
  end if;
  return jsonb_build_object(
    'folio', v_request.folio,
    'status', v_request.status,
    'business_name', v_request.business_name,
    'created_at', v_request.created_at,
    'reviewed_at', v_request.reviewed_at,
    'rejection_reason', case when v_request.status = 'rechazada'
                             then v_request.rejection_reason end,
    'store_name', v_store.name,
    'store_slug', v_store.slug);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6) Alta atómica: tienda + sucursal + plan/módulos + propietario/invitación
-- ---------------------------------------------------------------------------
-- Interna: solo la llaman las RPC del superadministrador tras verificar el
-- rol y bloquear la solicitud pendiente. No se concede a ningún rol API.
create or replace function public.provision_business_store(
  p_request_id uuid,
  p_plan_id text default 'basico',
  p_slug text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.business_registration_requests%rowtype;
  v_plan_id text := coalesce(nullif(lower(trim(p_plan_id)), ''), 'basico');
  v_slug text;
  v_base_slug text;
  v_suffix integer := 1;
  v_store public.stores%rowtype;
  v_owner_user_id uuid;
  v_token text;
  v_invitation public.store_invitations%rowtype;
  v_owner_mode text;
begin
  select * into v_request from public.business_registration_requests
   where id = p_request_id for update;
  if not found then
    raise exception 'La solicitud no existe.';
  end if;
  if v_request.status <> 'pendiente' then
    raise exception 'Esta solicitud ya fue revisada (%).', v_request.status;
  end if;
  if not exists (select 1 from public.plans
                  where id = v_plan_id and is_active) then
    raise exception 'Elige un plan válido para el establecimiento.';
  end if;

  -- Slug: el que capture el superadministrador o uno derivado del nombre
  -- (sin acentos), único con sufijo numérico si ya existe.
  if nullif(lower(trim(coalesce(p_slug, ''))), '') is not null then
    v_slug := lower(trim(p_slug));
    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       or length(v_slug) not between 3 and 60 then
      raise exception 'El identificador del negocio solo puede llevar letras minúsculas, números y guiones (de 3 a 60 caracteres).';
    end if;
    if exists (select 1 from public.stores where slug = v_slug) then
      raise exception 'Ese identificador ya lo usa otro establecimiento; elige otro.';
    end if;
  else
    v_base_slug := lower(translate(v_request.business_name,
      'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
    v_base_slug := trim(both '-' from
      regexp_replace(v_base_slug, '[^a-z0-9]+', '-', 'g'));
    v_base_slug := trim(both '-' from left(v_base_slug, 48));
    if length(v_base_slug) < 3 then
      v_base_slug := 'negocio-' || v_base_slug;
      v_base_slug := trim(both '-' from v_base_slug);
    end if;
    v_slug := v_base_slug;
    while exists (select 1 from public.stores where slug = v_slug) loop
      v_suffix := v_suffix + 1;
      v_slug := left(v_base_slug, 54) || '-' || v_suffix;
    end loop;
  end if;

  -- La tienda nace privada (is_public/is_open en false): el propietario
  -- decide cuándo publicarla. El teléfono de la solicitud queda interno;
  -- no se copia a los datos públicos de contacto.
  insert into public.stores
    (slug, name, sector, municipality, locality, phone, is_active)
  values
    (v_slug, v_request.business_name, v_request.sector_key,
     v_request.municipality, v_request.locality, v_request.phone, true)
  returning * into v_store;

  insert into public.branches (store_id, name, phone)
  values (v_store.id, 'Principal', v_request.phone);

  -- Suscripción inicial de prueba y módulos: incluidos en el plan más los
  -- del giro. Sin pasarela: ningún cobro se simula.
  insert into public.store_subscriptions
    (store_id, plan_id, status, current_period_start, current_period_end)
  values (v_store.id, v_plan_id, 'trial', now(), now() + interval '30 days');

  perform set_config('app.platform_provisioning', 'on', true);
  insert into public.store_modules (store_id, module_key, contracted, activated)
  select v_store.id, module_key, false, true
    from public.plan_modules where plan_id = v_plan_id
  on conflict (store_id, module_key) do update set activated = true;
  insert into public.store_modules (store_id, module_key, contracted, activated)
  select v_store.id, mk, true, true
    from public.business_sectors bs, unnest(bs.module_keys) as mk
   where bs.key = v_request.sector_key
     and exists (select 1 from public.modules m where m.key = mk)
  on conflict (store_id, module_key)
    do update set contracted = true, activated = true;

  -- Propietario: si ya tiene cuenta con ese correo, membresía owner directa;
  -- si no, invitación de propietario de un solo uso (token hasheado, 14 días).
  select id into v_owner_user_id from auth.users
   where lower(trim(email)) = v_request.email
   order by id limit 1;

  if v_owner_user_id is not null then
    insert into public.store_members (store_id, user_id, role, is_active)
    values (v_store.id, v_owner_user_id, 'owner', true)
    on conflict (store_id, user_id)
      do update set role = 'owner', is_active = true;
    insert into public.user_profiles (user_id, display_name)
    values (v_owner_user_id, v_request.owner_name)
    on conflict (user_id) do nothing;
    v_owner_mode := 'membresia';
  else
    v_token := replace(gen_random_uuid()::text, '-', '')
               || replace(gen_random_uuid()::text, '-', '');
    insert into public.store_invitations
      (store_id, email, role, profiles, branch_id, token_hash, status,
       expires_at, invited_by)
    values
      (v_store.id, v_request.email, 'owner', '{}', null,
       encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'pendiente',
       now() + interval '14 days', auth.uid())
    returning * into v_invitation;
    v_owner_mode := 'invitacion';
  end if;
  perform set_config('app.platform_provisioning', '', true);

  update public.business_registration_requests
     set status = 'aceptada',
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         created_store_id = v_store.id,
         owner_user_id = v_owner_user_id,
         owner_invitation_id = v_invitation.id
   where id = v_request.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(),
     case when v_request.source = 'manual_superadmin'
          then 'platform_create_business'
          else 'business_registration_accept' end,
     'business_registration_requests', v_request.id,
     jsonb_build_object('folio', v_request.folio, 'slug', v_store.slug,
                        'plan_id', v_plan_id, 'sector_key', v_request.sector_key,
                        'owner_mode', v_owner_mode,
                        'owner_email', v_request.email));

  -- El token en claro se devuelve SOLO aquí, una vez, al superadministrador
  -- para compartir el enlace. No se envió ningún correo.
  return jsonb_build_object(
    'request_id', v_request.id,
    'folio', v_request.folio,
    'status', 'aceptada',
    'store_id', v_store.id,
    'store_slug', v_store.slug,
    'store_name', v_store.name,
    'sector_key', v_request.sector_key,
    'plan_id', v_plan_id,
    'owner_mode', v_owner_mode,
    'owner_name', v_request.owner_name,
    'owner_email', v_request.email,
    'owner_phone', v_request.phone,
    'invitation_token', v_token,
    'invitation_expires_at', v_invitation.expires_at);
end;
$$;

revoke execute on function public.provision_business_store(uuid, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7) RPC del superadministrador
-- ---------------------------------------------------------------------------
create or replace function public.require_platform_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión como superadministrador de la plataforma.';
  end if;
  if not public.is_platform_admin() then
    raise exception 'Solo el superadministrador de la plataforma puede hacer esto.';
  end if;
end;
$$;

revoke execute on function public.require_platform_admin()
  from public, anon, authenticated;

create or replace function public.platform_list_business_requests(
  p_status text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.require_platform_admin();
  if p_status is not null
     and p_status not in ('pendiente', 'aceptada', 'rechazada') then
    raise exception 'Elige un estado válido: pendiente, aceptada o rechazada.';
  end if;
  select coalesce(jsonb_agg(row_to_json(r)::jsonb
                            order by r.created_at desc), '[]'::jsonb)
    into v_result
    from (
      select req.id, req.folio, req.business_name, req.sector_key,
             bs.label as sector_label, req.municipality, req.locality,
             req.owner_name, req.phone, req.email, req.description,
             req.has_menu, req.has_photos, req.status, req.source,
             req.rejection_reason, req.reviewed_at, req.created_at,
             req.created_store_id, s.slug as store_slug, s.name as store_name,
             (req.owner_user_id is not null) as owner_has_account
        from public.business_registration_requests req
        join public.business_sectors bs on bs.key = req.sector_key
        left join public.stores s on s.id = req.created_store_id
       where p_status is null or req.status = p_status
       order by req.created_at desc
       limit 500
    ) r;
  return v_result;
end;
$$;

create or replace function public.platform_accept_business_request(
  p_request_id uuid,
  p_plan_id text default 'basico',
  p_slug text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_platform_admin();
  return public.provision_business_store(p_request_id, p_plan_id, p_slug);
end;
$$;

create or replace function public.platform_reject_business_request(
  p_request_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.business_registration_requests%rowtype;
  v_reason text := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
begin
  perform public.require_platform_admin();
  if length(v_reason) < 5 or length(v_reason) > 500 then
    raise exception 'Escribe el motivo del rechazo (de 5 a 500 caracteres) para poder explicárselo a la persona.';
  end if;
  select * into v_request from public.business_registration_requests
   where id = p_request_id for update;
  if not found then
    raise exception 'La solicitud no existe.';
  end if;
  if v_request.status <> 'pendiente' then
    raise exception 'Esta solicitud ya fue revisada (%).', v_request.status;
  end if;
  update public.business_registration_requests
     set status = 'rechazada', rejection_reason = v_reason,
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = v_request.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (null, auth.uid(), 'business_registration_reject',
     'business_registration_requests', v_request.id,
     jsonb_build_object('folio', v_request.folio, 'reason', v_reason,
                        'owner_email', v_request.email));
  return jsonb_build_object(
    'request_id', v_request.id, 'folio', v_request.folio,
    'status', 'rechazada', 'business_name', v_request.business_name,
    'owner_name', v_request.owner_name, 'owner_email', v_request.email,
    'owner_phone', v_request.phone, 'rejection_reason', v_reason);
end;
$$;

-- Alta manual por el superadministrador: mismos datos que el formulario,
-- mismo resultado que aceptar (tienda + propietario/invitación), con la
-- solicitud registrada como manual para trazabilidad.
create or replace function public.platform_create_business(
  p_business_name text,
  p_sector_key text,
  p_municipality text,
  p_locality text,
  p_owner_name text,
  p_phone text,
  p_email text,
  p_description text default '',
  p_has_menu boolean default false,
  p_has_photos boolean default false,
  p_plan_id text default 'basico',
  p_slug text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb;
  v_existing public.business_registration_requests%rowtype;
  v_request public.business_registration_requests%rowtype;
  v_store public.stores%rowtype;
begin
  perform public.require_platform_admin();
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;
  v_data := public.normalize_business_registration(
    p_business_name, p_sector_key, p_municipality, p_locality,
    p_owner_name, p_phone, p_email, p_description);

  perform pg_advisory_xact_lock(
    hashtext('bizreg-email:' || (v_data ->> 'email')));
  perform pg_advisory_xact_lock(
    hashtext('bizreg-phone:' || (v_data ->> 'phone')));

  select * into v_existing from public.business_registration_requests
   where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.email <> (v_data ->> 'email')
       or v_existing.phone <> (v_data ->> 'phone') then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    select * into v_store from public.stores
     where id = v_existing.created_store_id;
    -- Replay: el token de invitación no se puede volver a mostrar; si el
    -- enlace se perdió, se genera uno nuevo desde Establecimientos.
    return jsonb_build_object(
      'request_id', v_existing.id, 'folio', v_existing.folio,
      'status', v_existing.status, 'store_id', v_store.id,
      'store_slug', v_store.slug, 'store_name', v_store.name,
      'owner_mode', case when v_existing.owner_user_id is not null
                         then 'membresia' else 'invitacion_sin_token' end,
      'owner_name', v_existing.owner_name, 'owner_email', v_existing.email,
      'owner_phone', v_existing.phone, 'idempotent_replay', true);
  end if;

  if exists (select 1 from public.business_registration_requests
              where status = 'pendiente'
                and (email = (v_data ->> 'email')
                     or phone = (v_data ->> 'phone'))) then
    raise exception 'Esa persona ya tiene una solicitud pendiente con ese correo o teléfono. Revísala en Solicitudes y acéptala desde ahí.';
  end if;

  insert into public.business_registration_requests
    (folio, business_name, sector_key, municipality, locality, owner_name,
     phone, email, description, has_menu, has_photos, status, source,
     idempotency_key, created_by)
  values
    ('NEG-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
     v_data ->> 'business_name', v_data ->> 'sector_key',
     v_data ->> 'municipality', v_data ->> 'locality',
     v_data ->> 'owner_name', v_data ->> 'phone', v_data ->> 'email',
     v_data ->> 'description', coalesce(p_has_menu, false),
     coalesce(p_has_photos, false), 'pendiente', 'manual_superadmin',
     p_idempotency_key, auth.uid())
  returning * into v_request;

  return public.provision_business_store(v_request.id, p_plan_id, p_slug);
end;
$$;

-- Establecimientos de la plataforma: solo datos administrativos. Nunca
-- ventas, clientes, caja ni configuración interna del negocio.
create or replace function public.platform_list_stores()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.require_platform_admin();
  select coalesce(jsonb_agg(row_to_json(r)::jsonb
                            order by r.created_at desc), '[]'::jsonb)
    into v_result
    from (
      select s.id, s.slug, s.name, s.sector,
             coalesce(bs.label, s.sector) as sector_label,
             s.municipality, s.locality, s.is_active, s.is_public,
             s.created_at,
             sub.plan_id, p.name as plan_name,
             sub.status as subscription_status,
             sub.current_period_end,
             owner.user_id as owner_user_id,
             owner.email as owner_email,
             owner.display_name as owner_name,
             (owner.user_id is not null) as has_owner,
             pending_inv.email as pending_owner_email,
             (pending_inv.id is not null) as has_pending_owner_invitation,
             (select count(*) from public.store_members m
               where m.store_id = s.id and m.is_active) as member_count
        from public.stores s
        left join public.business_sectors bs on bs.key = s.sector
        left join lateral (
          select * from public.store_subscriptions ss
           where ss.store_id = s.id
             and ss.status in ('trial', 'active', 'past_due')
           order by ss.created_at desc limit 1
        ) sub on true
        left join public.plans p on p.id = sub.plan_id
        left join lateral (
          select m.user_id, lower(trim(u.email)) as email,
                 coalesce(nullif(trim(up.display_name), ''), '') as display_name
            from public.store_members m
            join auth.users u on u.id = m.user_id
            left join public.user_profiles up on up.user_id = m.user_id
           where m.store_id = s.id and m.role = 'owner' and m.is_active
           order by m.created_at limit 1
        ) owner on true
        left join lateral (
          select i.id, i.email
            from public.store_invitations i
           where i.store_id = s.id and i.role = 'owner'
             and i.status = 'pendiente' and i.expires_at > now()
           order by i.created_at desc limit 1
        ) pending_inv on true
       order by s.created_at desc
       limit 500
    ) r;
  return v_result;
end;
$$;

create or replace function public.platform_set_store_active(
  p_store_id uuid,
  p_is_active boolean,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  perform public.require_platform_admin();
  if p_is_active is null then
    raise exception 'Indica si el establecimiento queda activo o suspendido.';
  end if;
  if length(v_reason) > 500 then
    raise exception 'El motivo puede tener hasta 500 caracteres.';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  if v_store.is_active = p_is_active then
    raise exception 'El establecimiento ya está %.',
      case when p_is_active then 'activo' else 'suspendido' end;
  end if;
  update public.stores
     set is_active = p_is_active,
         is_open = case when p_is_active then is_open else false end
   where id = p_store_id
  returning * into v_store;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(),
     case when p_is_active then 'platform_store_activate'
          else 'platform_store_suspend' end,
     'stores', p_store_id,
     jsonb_build_object('slug', v_store.slug, 'reason', v_reason));
  return jsonb_build_object('store_id', v_store.id, 'slug', v_store.slug,
                            'name', v_store.name, 'is_active', v_store.is_active);
end;
$$;

create or replace function public.platform_change_store_plan(
  p_store_id uuid,
  p_plan_id text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_plan_id text := lower(trim(coalesce(p_plan_id, '')));
  v_subscription public.store_subscriptions%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  perform public.require_platform_admin();
  if not exists (select 1 from public.plans
                  where id = v_plan_id and is_active) then
    raise exception 'Elige un plan válido.';
  end if;
  if length(v_reason) > 500 then
    raise exception 'El motivo puede tener hasta 500 caracteres.';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;

  select * into v_subscription from public.store_subscriptions
   where store_id = p_store_id
     and status in ('trial', 'active', 'past_due')
   order by created_at desc limit 1 for update;
  if found then
    if v_subscription.plan_id = v_plan_id then
      raise exception 'El establecimiento ya tiene ese plan.';
    end if;
    update public.store_subscriptions set plan_id = v_plan_id
     where id = v_subscription.id;
  else
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end)
    values (p_store_id, v_plan_id, 'trial', now(), now() + interval '30 days');
  end if;

  -- Módulos del nuevo plan quedan activados; no se apaga nada que el
  -- negocio ya use (eso sería una decisión comercial aparte y trazada).
  perform set_config('app.platform_provisioning', 'on', true);
  insert into public.store_modules (store_id, module_key, contracted, activated)
  select p_store_id, module_key, false, true
    from public.plan_modules where plan_id = v_plan_id
  on conflict (store_id, module_key) do update set activated = true;
  perform set_config('app.platform_provisioning', '', true);

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'platform_store_plan_change', 'stores',
     p_store_id,
     jsonb_build_object('slug', v_store.slug, 'plan_id', v_plan_id,
                        'previous_plan_id', v_subscription.plan_id,
                        'reason', v_reason));
  return jsonb_build_object('store_id', v_store.id, 'slug', v_store.slug,
                            'name', v_store.name, 'plan_id', v_plan_id);
end;
$$;

-- Nuevo enlace de propietario cuando el anterior venció o se perdió.
-- Revoca el pendiente: solo vive un enlace a la vez.
create or replace function public.platform_reissue_owner_invitation(
  p_store_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_email text;
  v_owner_name text;
  v_phone text;
  v_token text;
  v_invitation public.store_invitations%rowtype;
  v_existing_user_id uuid;
begin
  perform public.require_platform_admin();
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  if exists (select 1 from public.store_members
              where store_id = p_store_id and role = 'owner' and is_active) then
    raise exception 'Este establecimiento ya tiene propietario activo; no necesita enlace de invitación.';
  end if;

  select req.email, req.owner_name, req.phone
    into v_email, v_owner_name, v_phone
    from public.business_registration_requests req
   where req.created_store_id = p_store_id
   order by req.created_at desc limit 1;
  if v_email is null then
    select i.email into v_email from public.store_invitations i
     where i.store_id = p_store_id and i.role = 'owner'
     order by i.created_at desc limit 1;
  end if;
  if v_email is null then
    raise exception 'No hay correo de propietario registrado para este establecimiento.';
  end if;
  -- Si la persona ya creó su cuenta con ese correo, queda propietaria
  -- directo, sin enlace.
  select id into v_existing_user_id from auth.users
   where lower(trim(email)) = v_email order by id limit 1;
  if v_existing_user_id is not null then
    perform set_config('app.platform_provisioning', 'on', true);
    insert into public.store_members (store_id, user_id, role, is_active)
    values (p_store_id, v_existing_user_id, 'owner', true)
    on conflict (store_id, user_id)
      do update set role = 'owner', is_active = true;
    perform set_config('app.platform_provisioning', '', true);
    update public.store_invitations
       set status = 'revocada', revoked_by = auth.uid(), revoked_at = now()
     where store_id = p_store_id and email = v_email and status = 'pendiente';
    update public.business_registration_requests
       set owner_user_id = v_existing_user_id
     where created_store_id = p_store_id;
    insert into public.audit_log
      (store_id, actor_user_id, action, entity_type, entity_id, detail)
    values
      (p_store_id, auth.uid(), 'platform_owner_invitation_reissue',
       'stores', p_store_id,
       jsonb_build_object('slug', v_store.slug, 'owner_email', v_email,
                          'owner_mode', 'membresia'));
    return jsonb_build_object(
      'store_id', v_store.id, 'store_slug', v_store.slug,
      'store_name', v_store.name, 'owner_name', v_owner_name,
      'owner_email', v_email, 'owner_phone', v_phone,
      'owner_mode', 'membresia', 'invitation_token', null);
  end if;

  update public.store_invitations
     set status = 'revocada', revoked_by = auth.uid(), revoked_at = now()
   where store_id = p_store_id and email = v_email and status = 'pendiente';

  v_token := replace(gen_random_uuid()::text, '-', '')
             || replace(gen_random_uuid()::text, '-', '');
  insert into public.store_invitations
    (store_id, email, role, profiles, branch_id, token_hash, status,
     expires_at, invited_by)
  values
    (p_store_id, v_email, 'owner', '{}', null,
     encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'pendiente',
     now() + interval '14 days', auth.uid())
  returning * into v_invitation;

  update public.business_registration_requests
     set owner_invitation_id = v_invitation.id
   where created_store_id = p_store_id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'platform_owner_invitation_reissue',
     'store_invitations', v_invitation.id,
     jsonb_build_object('slug', v_store.slug, 'owner_email', v_email));

  return jsonb_build_object(
    'store_id', v_store.id, 'store_slug', v_store.slug,
    'store_name', v_store.name, 'owner_name', v_owner_name,
    'owner_email', v_email, 'owner_phone', v_phone,
    'owner_mode', 'invitacion', 'invitation_token', v_token,
    'invitation_expires_at', v_invitation.expires_at);
end;
$$;

-- Actividad reciente de plataforma (solo acciones administrativas, sin
-- datos privados de los negocios).
create or replace function public.platform_list_audit(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  perform public.require_platform_admin();
  select coalesce(jsonb_agg(row_to_json(r)::jsonb
                            order by r.created_at desc), '[]'::jsonb)
    into v_result
    from (
      select a.id, a.action, a.entity_type, a.detail, a.created_at,
             s.slug as store_slug, s.name as store_name,
             lower(trim(u.email)) as actor_email
        from public.audit_log a
        left join public.stores s on s.id = a.store_id
        left join auth.users u on u.id = a.actor_user_id
       where a.action in (
         'business_registration_submit', 'business_registration_accept',
         'business_registration_reject', 'platform_create_business',
         'platform_store_activate', 'platform_store_suspend',
         'platform_store_plan_change',
         'platform_owner_invitation_reissue')
       order by a.created_at desc
       limit v_limit
    ) r;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8) Grants mínimos
-- ---------------------------------------------------------------------------
revoke execute on function public.submit_business_registration(
  text, text, text, text, text, text, text, text, boolean, boolean, text, text)
  from public;
revoke execute on function public.get_business_registration_status(text, text)
  from public;
grant execute on function public.submit_business_registration(
  text, text, text, text, text, text, text, text, boolean, boolean, text, text)
  to anon, authenticated;
grant execute on function public.get_business_registration_status(text, text)
  to anon, authenticated;

revoke execute on function public.platform_list_business_requests(text)
  from public, anon;
revoke execute on function public.platform_accept_business_request(uuid, text, text)
  from public, anon;
revoke execute on function public.platform_reject_business_request(uuid, text)
  from public, anon;
revoke execute on function public.platform_create_business(
  text, text, text, text, text, text, text, text, boolean, boolean,
  text, text, text) from public, anon;
revoke execute on function public.platform_list_stores() from public, anon;
revoke execute on function public.platform_set_store_active(uuid, boolean, text)
  from public, anon;
revoke execute on function public.platform_change_store_plan(uuid, text, text)
  from public, anon;
revoke execute on function public.platform_reissue_owner_invitation(uuid)
  from public, anon;
revoke execute on function public.platform_list_audit(integer)
  from public, anon;

grant execute on function public.platform_list_business_requests(text)
  to authenticated;
grant execute on function public.platform_accept_business_request(uuid, text, text)
  to authenticated;
grant execute on function public.platform_reject_business_request(uuid, text)
  to authenticated;
grant execute on function public.platform_create_business(
  text, text, text, text, text, text, text, text, boolean, boolean,
  text, text, text) to authenticated;
grant execute on function public.platform_list_stores() to authenticated;
grant execute on function public.platform_set_store_active(uuid, boolean, text)
  to authenticated;
grant execute on function public.platform_change_store_plan(uuid, text, text)
  to authenticated;
grant execute on function public.platform_reissue_owner_invitation(uuid)
  to authenticated;
grant execute on function public.platform_list_audit(integer)
  to authenticated;

-- ===== supabase/migrations/20261229001700_compras_gastos_rentabilidad.sql =====
-- APP RESTAURANTE — Bloque C: compras, gastos y rentabilidad (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal (después de la 016). Diseño en docs/COMPRAS_GASTOS_RENTABILIDAD.md.
--
-- Decisiones:
-- * Compra = recepción inmediata (no hay orden previa en esta etapa): al
--   registrarla entra la mercancía al inventario de la sucursal y queda
--   movimiento trazable ligado a la compra (inventory_movements.purchase_id).
-- * Costo del producto = COSTO PROMEDIO PONDERADO vigente
--   (products.cost): (existencia total × costo anterior + cantidad × costo
--   de compra) / (existencia total + cantidad). Si no había costo registrado
--   (0 = «sin costo») o no había existencias, el costo queda en el costo de
--   esta compra. La cancelación revierte existencia y recalcula el promedio
--   sin esa compra. El costo de lo vendido en reportes usa este promedio
--   vigente: por eso la utilidad es ESTIMADA, nunca exacta.
-- * Insumo no vendible: producto con is_supply=true, is_available=false,
--   precio 0 y control de inventario. No aparece en el menú/POS ni en la
--   vista pública (marketplace_products lo excluye aquí). Si el insumo ya
--   existe como producto se reutiliza; crear un producto vendible al vuelo
--   exige products.write, crear insumo solo purchases.write.
-- * Forma de pago de la compra: efectivo (sale de caja: exige caja abierta
--   en la sucursal y genera salida de caja, igual que el cobro en efectivo
--   exige caja abierta), transferencia (pagada, no mueve caja) o crédito
--   del proveedor (saldo por pagar con abonos registrados; registro
--   administrativo, sin fingir pagos bancarios). Vencimiento opcional.
-- * Cancelación/devolución: no borra historial; revierte inventario y
--   saldo, marca abonos como revertidos y, si hubo efectivo, registra la
--   entrada de reversa en la caja ABIERTA actual (el dinero vuelve a la
--   caja de hoy, no se toca un corte cerrado). Si la mercancía ya se vendió
--   o se usó (existencia insuficiente) la cancelación se rechaza con el
--   motivo: primero se ajusta inventario con su motivo.
-- * Gastos: categoría sencilla editable (semilla por tienda + nuevas al
--   vuelo), monto, fecha, forma de pago, nota y foto de comprobante
--   opcional en el bucket privado store-media bajo
--   <store_id>/comprobantes/…: solo la lee quien tiene expenses.read de esa
--   tienda; nunca es pública (store_media_is_public no la incluye y la
--   guarda impide referenciarla desde productos/portada).
-- * Gastos recurrentes: plantilla mensual + registro manual del periodo
--   (recordatorio en la app). Nunca se cobra ni se registra solo.
-- * Permisos propios: purchases.read/write/cancel y expenses.read/write/
--   cancel. Owner/admin los tienen; staff no, salvo perfil inventario
--   (compras) o reportes (lectura) o concesión individual. El
--   superadministrador no hereda nada dentro de tiendas ajenas (016).
-- * Módulos SaaS nuevos compras/gastos: incluidos en todos los planes
--   (núcleo) y activados para las tiendas existentes; el dueño puede
--   apagarlos en Configuración. Sin esta migración la app no se rompe:
--   los módulos no aparecen y el panel avisa en español.

-- 1) Permisos, módulos y planes ----------------------------------------------
insert into public.permissions (key, description, module_key) values
  ('purchases.read',   'Ver compras y saldos por pagar',        'compras'),
  ('purchases.write',  'Registrar compras y abonos',            'compras'),
  ('purchases.cancel', 'Cancelar/devolver compras',             'compras'),
  ('expenses.read',    'Ver gastos y comprobantes',             'gastos'),
  ('expenses.write',   'Registrar gastos y categorías',         'gastos'),
  ('expenses.cancel',  'Cancelar gastos',                       'gastos')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission_key)
select 'owner', key from public.permissions
 where key in ('purchases.read', 'purchases.write', 'purchases.cancel',
               'expenses.read', 'expenses.write', 'expenses.cancel')
on conflict do nothing;
insert into public.role_permissions (role, permission_key)
select 'admin', key from public.permissions
 where key in ('purchases.read', 'purchases.write', 'purchases.cancel',
               'expenses.read', 'expenses.write', 'expenses.cancel')
on conflict do nothing;
-- Perfiles existentes: inventario recibe mercancía; reportes solo lee.
insert into public.profile_permissions (profile_key, permission_key) values
  ('inventario', 'purchases.read'),
  ('inventario', 'purchases.write'),
  ('inventario', 'suppliers.write'),
  ('reportes',   'purchases.read'),
  ('reportes',   'expenses.read')
on conflict do nothing;

insert into public.modules (key, name, description, sector) values
  ('compras', 'Compras', 'Compras a proveedores, recepción, costos y saldos', 'nucleo'),
  ('gastos',  'Gastos',  'Gastos del negocio, categorías y recurrentes',      'nucleo')
on conflict (key) do nothing;

insert into public.plan_modules (plan_id, module_key)
select p.id, m.key from public.plans p
cross join (values ('compras'), ('gastos')) as m(key)
on conflict do nothing;

-- Tiendas existentes (incluido el piloto): módulos activados, sin contratar
-- nada nuevo. Las tiendas nuevas los reciben por plan_modules.
insert into public.store_modules (store_id, module_key, contracted, activated)
select s.id, m.key, false, true from public.stores s
cross join (values ('compras'), ('gastos')) as m(key)
on conflict (store_id, module_key) do update set activated = true;

-- 2) Producto: insumo no vendible + costo promedio con más precisión ---------
alter table public.products
  add column if not exists is_supply boolean not null default false;
alter table public.products
  alter column cost type numeric(14,4);

comment on column public.products.is_supply is
  'Insumo no vendible (Bloque C): lleva inventario y costo, no se vende ni se publica.';
comment on column public.products.cost is
  'Costo promedio ponderado vigente (Bloque C). 0 = sin costo registrado.';

create index if not exists products_store_supply_idx
  on public.products (store_id) where is_supply;

-- La vista pública nunca expone insumos (mismas columnas y orden que 014).
create or replace view public.marketplace_products as
select
  p.id,
  p.store_id,
  p.category_id,
  p.name,
  p.description,
  p.kind,
  p.price,
  p.unit,
  p.image_url,
  p.is_available,
  p.is_featured
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active and not p.is_supply;

revoke all on public.marketplace_products from public;
grant select on public.marketplace_products to anon, authenticated;

-- 3) Categorías de gasto + plantillas recurrentes ----------------------------
create table if not exists public.expense_categories (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);
create unique index if not exists expense_categories_store_name_idx
  on public.expense_categories (store_id, lower(trim(name)));
create index if not exists expense_categories_store_id_idx
  on public.expense_categories (store_id);

comment on table public.expense_categories is
  'Categorías sencillas de gasto por tienda (renta, luz, …), editables.';

-- Semilla de categorías: tiendas existentes y futuras (trigger). La función
-- es security definer porque al crear la tienda aún no hay membresía.
create or replace function public.seed_expense_categories(p_store_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.expense_categories (store_id, name, sort_order)
  select p_store_id, c.name, c.sort_order
    from (values ('Renta', 0), ('Luz', 1), ('Agua', 2), ('Gas', 3),
                 ('Nómina', 4), ('Transporte', 5), ('Mantenimiento', 6),
                 ('Otros', 7)) as c(name, sort_order)
  on conflict do nothing;
$$;
revoke execute on function public.seed_expense_categories(uuid)
  from public, anon, authenticated;

create or replace function public.seed_expense_categories_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_expense_categories(new.id);
  return new;
end;
$$;
revoke execute on function public.seed_expense_categories_trigger()
  from public, anon, authenticated;

drop trigger if exists stores_seed_expense_categories on public.stores;
create trigger stores_seed_expense_categories
  after insert on public.stores
  for each row execute function public.seed_expense_categories_trigger();

select public.seed_expense_categories(id) from public.stores;

create table if not exists public.recurring_expenses (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores (id) on delete cascade,
  branch_id    uuid not null,
  category_id  uuid,
  category_name text not null default '',
  concept      text not null check (length(trim(concept)) between 1 and 160),
  amount       numeric(12,2) not null check (amount > 0),
  payment_method text not null default 'efectivo'
               check (payment_method in
                      ('efectivo', 'transferencia', 'tarjeta', 'otro')),
  day_of_month integer not null default 1
               check (day_of_month between 1 and 28),
  notes        text not null default '',
  is_active    boolean not null default true,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, store_id),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (category_id, store_id)
    references public.expense_categories (id, store_id) on delete set null
);
create index if not exists recurring_expenses_store_id_idx
  on public.recurring_expenses (store_id);

comment on table public.recurring_expenses is
  'Plantilla de gasto mensual (recordatorio). Registrar el periodo es manual; nunca se cobra solo.';

-- 4) Compras, renglones y abonos ---------------------------------------------
create sequence if not exists public.purchase_folio_seq;

create table if not exists public.purchases (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores (id) on delete cascade,
  branch_id      uuid not null,
  supplier_id    uuid not null,
  folio          text not null,
  purchase_date  date not null default current_date,
  payment_method text not null
                 check (payment_method in
                        ('efectivo', 'transferencia', 'credito')),
  status         text not null default 'registrada'
                 check (status in ('registrada', 'cancelada')),
  total          numeric(12,2) not null check (total > 0),
  amount_paid    numeric(12,2) not null default 0
                 check (amount_paid >= 0 and amount_paid <= total),
  due_date       date,
  invoice_ref    text not null default ''
                 check (length(invoice_ref) <= 120),
  notes          text not null default '' check (length(notes) <= 500),
  cash_session_id uuid,
  idempotency_key text,
  cancelled_at   timestamptz,
  cancelled_by   uuid references auth.users (id) on delete set null,
  cancel_reason  text not null default '',
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, store_id),
  check (payment_method = 'credito' or due_date is null),
  check (due_date is null or due_date >= purchase_date),
  check ((status = 'registrada' and cancelled_at is null)
         or (status = 'cancelada' and cancelled_at is not null)),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (supplier_id, store_id)
    references public.suppliers (id, store_id) on delete restrict,
  foreign key (cash_session_id, store_id)
    references public.cash_sessions (id, store_id) on delete set null
);
create unique index if not exists purchases_store_folio_idx
  on public.purchases (store_id, folio);
create unique index if not exists purchases_idempotency_idx
  on public.purchases (store_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists purchases_store_date_idx
  on public.purchases (store_id, purchase_date desc);
create index if not exists purchases_supplier_balance_idx
  on public.purchases (store_id, supplier_id)
  where status = 'registrada' and payment_method = 'credito';

comment on table public.purchases is
  'Compra a proveedor con recepción inmediata (Bloque C). Saldo = total - amount_paid si está registrada.';
comment on column public.purchases.amount_paid is
  'Efectivo/transferencia: total al registrar. Crédito: suma de abonos registrados.';

create table if not exists public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  purchase_id  uuid not null,
  product_id   uuid not null,
  product_name text not null, -- snapshot
  unit         text not null default 'pieza',
  is_supply    boolean not null default false,
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_cost    numeric(14,4) not null check (unit_cost >= 0),
  line_total   numeric(12,2) not null check (line_total >= 0),
  created_at   timestamptz not null default now(),
  check (line_total = round(quantity * unit_cost, 2)),
  unique (id, store_id),
  foreign key (purchase_id, store_id)
    references public.purchases (id, store_id) on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete restrict
);
create index if not exists purchase_items_purchase_idx
  on public.purchase_items (purchase_id);
create index if not exists purchase_items_store_id_idx
  on public.purchase_items (store_id);

create table if not exists public.purchase_payments (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  purchase_id    uuid not null,
  amount         numeric(12,2) not null check (amount > 0),
  method         text not null check (method in ('efectivo', 'transferencia')),
  paid_on        date not null default current_date,
  notes          text not null default '' check (length(notes) <= 300),
  status         text not null default 'registrado'
                 check (status in ('registrado', 'revertido')),
  cash_session_id uuid,
  idempotency_key text,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (id, store_id),
  foreign key (purchase_id, store_id)
    references public.purchases (id, store_id) on delete cascade,
  foreign key (cash_session_id, store_id)
    references public.cash_sessions (id, store_id) on delete set null
);
create unique index if not exists purchase_payments_idempotency_idx
  on public.purchase_payments (store_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists purchase_payments_purchase_idx
  on public.purchase_payments (purchase_id, paid_on);

comment on table public.purchase_payments is
  'Abonos a compras a crédito (registro administrativo). Al cancelar la compra quedan revertidos, no se borran.';

-- 5) Gastos -------------------------------------------------------------------
create table if not exists public.expenses (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores (id) on delete cascade,
  branch_id      uuid not null,
  category_id    uuid,
  category_name  text not null default '', -- snapshot al registrar
  concept        text not null default ''
                 check (length(concept) <= 160),
  amount         numeric(12,2) not null check (amount > 0),
  expense_date   date not null default current_date,
  payment_method text not null default 'efectivo'
                 check (payment_method in
                        ('efectivo', 'transferencia', 'tarjeta', 'otro')),
  notes          text not null default '' check (length(notes) <= 500),
  receipt_ref    text check (receipt_ref is null
                 or (length(receipt_ref) <= 2048
                     and receipt_ref like
                       'storage://store-media/' || store_id::text
                       || '/comprobantes/%')),
  status         text not null default 'registrado'
                 check (status in ('registrado', 'cancelado')),
  cash_session_id uuid,
  recurring_template_id uuid,
  period_key     text check (period_key is null
                 or period_key ~ '^[0-9]{4}-[0-9]{2}$'),
  idempotency_key text,
  cancelled_at   timestamptz,
  cancelled_by   uuid references auth.users (id) on delete set null,
  cancel_reason  text not null default '',
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, store_id),
  check ((status = 'registrado' and cancelled_at is null)
         or (status = 'cancelado' and cancelled_at is not null)),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (category_id, store_id)
    references public.expense_categories (id, store_id) on delete set null,
  foreign key (cash_session_id, store_id)
    references public.cash_sessions (id, store_id) on delete set null,
  foreign key (recurring_template_id, store_id)
    references public.recurring_expenses (id, store_id) on delete set null
);
create unique index if not exists expenses_idempotency_idx
  on public.expenses (store_id, idempotency_key)
  where idempotency_key is not null;
-- Un gasto recurrente registrado por plantilla y periodo (sin duplicados).
create unique index if not exists expenses_recurring_period_idx
  on public.expenses (recurring_template_id, period_key)
  where recurring_template_id is not null and period_key is not null
    and status = 'registrado';
create index if not exists expenses_store_date_idx
  on public.expenses (store_id, expense_date desc);

comment on table public.expenses is
  'Gasto del negocio (Bloque C). Efectivo sale de caja; el comprobante es privado por tienda.';
comment on column public.expenses.receipt_ref is
  'Referencia storage://store-media/<store_id>/comprobantes/… (bucket privado, nunca pública).';

-- 6) Trazabilidad en inventario y caja ---------------------------------------
alter table public.inventory_movements
  add column if not exists purchase_id uuid,
  add column if not exists unit_cost numeric(14,4);
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'inventory_movements_purchase_fk'
                    and conrelid = 'public.inventory_movements'::regclass) then
    alter table public.inventory_movements
      add constraint inventory_movements_purchase_fk
      foreign key (purchase_id, store_id)
      references public.purchases (id, store_id) on delete set null;
  end if;
end $$;
alter table public.inventory_movements
  drop constraint if exists inventory_movements_movement_type_check;
alter table public.inventory_movements
  add constraint inventory_movements_movement_type_check
  check (movement_type in ('entrada', 'salida', 'ajuste', 'venta',
                           'cancelacion_venta', 'transferencia',
                           'compra', 'devolucion_compra'));
comment on column public.inventory_movements.purchase_id is
  'Compra que originó el movimiento (recepción o devolución), si aplica.';
comment on column public.inventory_movements.unit_cost is
  'Costo unitario de la compra/devolución, si aplica.';

alter table public.cash_movements
  add column if not exists purchase_id uuid,
  add column if not exists purchase_payment_id uuid,
  add column if not exists expense_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'cash_movements_purchase_fk'
                    and conrelid = 'public.cash_movements'::regclass) then
    alter table public.cash_movements
      add constraint cash_movements_purchase_fk
      foreign key (purchase_id, store_id)
      references public.purchases (id, store_id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'cash_movements_purchase_payment_fk'
                    and conrelid = 'public.cash_movements'::regclass) then
    alter table public.cash_movements
      add constraint cash_movements_purchase_payment_fk
      foreign key (purchase_payment_id, store_id)
      references public.purchase_payments (id, store_id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'cash_movements_expense_fk'
                    and conrelid = 'public.cash_movements'::regclass) then
    alter table public.cash_movements
      add constraint cash_movements_expense_fk
      foreign key (expense_id, store_id)
      references public.expenses (id, store_id) on delete set null;
  end if;
end $$;

-- 7) updated_at + auditoría ----------------------------------------------------
drop trigger if exists expense_categories_set_updated_at
  on public.expense_categories;
create trigger expense_categories_set_updated_at
  before update on public.expense_categories
  for each row execute function public.set_updated_at();
drop trigger if exists recurring_expenses_set_updated_at
  on public.recurring_expenses;
create trigger recurring_expenses_set_updated_at
  before update on public.recurring_expenses
  for each row execute function public.set_updated_at();
drop trigger if exists purchases_set_updated_at on public.purchases;
create trigger purchases_set_updated_at
  before update on public.purchases
  for each row execute function public.set_updated_at();
drop trigger if exists expenses_set_updated_at on public.expenses;
create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

drop trigger if exists expense_categories_audit on public.expense_categories;
create trigger expense_categories_audit
  after insert or update or delete on public.expense_categories
  for each row execute function public.log_audit();
drop trigger if exists recurring_expenses_audit on public.recurring_expenses;
create trigger recurring_expenses_audit
  after insert or update or delete on public.recurring_expenses
  for each row execute function public.log_audit();
drop trigger if exists purchases_audit on public.purchases;
create trigger purchases_audit
  after insert or update or delete on public.purchases
  for each row execute function public.log_audit();
drop trigger if exists purchase_payments_audit on public.purchase_payments;
create trigger purchase_payments_audit
  after insert or update or delete on public.purchase_payments
  for each row execute function public.log_audit();
drop trigger if exists expenses_audit on public.expenses;
create trigger expenses_audit
  after insert or update or delete on public.expenses
  for each row execute function public.log_audit();

-- 8) RLS deny-by-default -------------------------------------------------------
-- Compras/gastos solo se escriben por RPC atómica; categorías y plantillas
-- por tabla con permiso (sin DELETE: se desactivan).
alter table public.expense_categories enable row level security;
alter table public.recurring_expenses enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.purchase_payments enable row level security;
alter table public.expenses enable row level security;

drop policy if exists expense_categories_select on public.expense_categories;
create policy expense_categories_select on public.expense_categories
  for select to authenticated
  using (public.has_store_permission(store_id, 'expenses.read'));
drop policy if exists expense_categories_insert on public.expense_categories;
create policy expense_categories_insert on public.expense_categories
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'expenses.write'));
drop policy if exists expense_categories_update on public.expense_categories;
create policy expense_categories_update on public.expense_categories
  for update to authenticated
  using (public.has_store_permission(store_id, 'expenses.write'))
  with check (public.has_store_permission(store_id, 'expenses.write'));

drop policy if exists recurring_expenses_select on public.recurring_expenses;
create policy recurring_expenses_select on public.recurring_expenses
  for select to authenticated
  using (public.has_store_permission(store_id, 'expenses.read'));
drop policy if exists recurring_expenses_insert on public.recurring_expenses;
create policy recurring_expenses_insert on public.recurring_expenses
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'expenses.write'));
drop policy if exists recurring_expenses_update on public.recurring_expenses;
create policy recurring_expenses_update on public.recurring_expenses
  for update to authenticated
  using (public.has_store_permission(store_id, 'expenses.write'))
  with check (public.has_store_permission(store_id, 'expenses.write'));

drop policy if exists purchases_select on public.purchases;
create policy purchases_select on public.purchases
  for select to authenticated
  using (public.has_store_permission(store_id, 'purchases.read'));
drop policy if exists purchase_items_select on public.purchase_items;
create policy purchase_items_select on public.purchase_items
  for select to authenticated
  using (public.has_store_permission(store_id, 'purchases.read'));
drop policy if exists purchase_payments_select on public.purchase_payments;
create policy purchase_payments_select on public.purchase_payments
  for select to authenticated
  using (public.has_store_permission(store_id, 'purchases.read'));
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses
  for select to authenticated
  using (public.has_store_permission(store_id, 'expenses.read'));

revoke all on public.expense_categories, public.recurring_expenses,
  public.purchases, public.purchase_items, public.purchase_payments,
  public.expenses from public, anon;
grant select, insert, update on public.expense_categories,
  public.recurring_expenses to authenticated;
grant select on public.purchases, public.purchase_items,
  public.purchase_payments, public.expenses to authenticated;

-- 9) Comprobantes privados en store-media -------------------------------------
-- Subir/borrar: expenses.write de ESA tienda. Leer (miembro): solo
-- expenses.read para comprobantes; el resto sigue como en 014. La lectura
-- pública (store_media_is_public) no incluye comprobantes.
create or replace function public.store_media_can_write(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case split_part(coalesce(p_name, ''), '/', 2)
    when 'portada' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'logo' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'productos' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'categorias' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'comprobantes' then public.has_store_permission(
      public.store_media_store_id(p_name), 'expenses.write')
    else false
  end
  and split_part(coalesce(p_name, ''), '/', 3) <> ''
  and p_name !~ '\.\.';
$$;

create or replace function public.store_media_can_read_member(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(coalesce(p_name, ''), '/', 2) = 'comprobantes'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'expenses.read')
    else public.has_store_permission(
        public.store_media_store_id(p_name), 'products.read')
      or public.has_store_permission(
        public.store_media_store_id(p_name), 'settings.write')
  end;
$$;

-- Ningún producto/categoría/portada puede referenciar un comprobante
-- (eso lo volvería público por store_media_is_public).
create or replace function public.guard_store_media_ref()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_refs text[];
  v_ref text;
begin
  if tg_table_name = 'stores' then
    v_store_id := new.id;
    v_refs := array[new.cover_image_url, new.logo_image_url];
  else
    v_store_id := new.store_id;
    v_refs := array[new.image_url];
  end if;
  foreach v_ref in array v_refs loop
    if v_ref like 'storage://%'
       and v_ref not like 'storage://store-media/' || v_store_id || '/%' then
      raise exception 'La foto no pertenece a este establecimiento.';
    end if;
    if v_ref like 'storage://store-media/%/comprobantes/%' then
      raise exception 'Un comprobante de gasto es privado y no puede ser foto pública.';
    end if;
  end loop;
  return new;
end;
$$;

revoke execute on function public.store_media_can_write(text) from public;
revoke execute on function public.store_media_can_read_member(text)
  from public;
grant execute on function public.store_media_can_write(text),
  public.store_media_can_read_member(text)
  to anon, authenticated;

-- 10) Ayudante interno de caja -------------------------------------------------
-- Salida/entrada de efectivo ligada a compra/abono/gasto. Exige caja
-- abierta en la sucursal (misma regla que cobrar en efectivo).
create or replace function public.finance_cash_movement(
  p_store_id uuid,
  p_branch_id uuid,
  p_type text,
  p_amount numeric,
  p_reason text,
  p_purchase_id uuid default null,
  p_purchase_payment_id uuid default null,
  p_expense_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session uuid;
begin
  select id into v_session from public.cash_sessions
   where branch_id = p_branch_id and store_id = p_store_id
     and status = 'abierta'
   for update;
  if v_session is null then
    raise exception 'Abre la caja de esta sucursal antes de registrar un pago en efectivo.';
  end if;
  insert into public.cash_movements
    (store_id, session_id, movement_type, amount, reason, created_by,
     purchase_id, purchase_payment_id, expense_id)
  values
    (p_store_id, v_session, p_type, p_amount, left(p_reason, 300),
     auth.uid(), p_purchase_id, p_purchase_payment_id, p_expense_id);
  return v_session;
end;
$$;
revoke execute on function public.finance_cash_movement(
  uuid, uuid, text, numeric, text, uuid, uuid, uuid)
  from public, anon, authenticated;

-- 11) Registrar compra (recepción + inventario + costo + caja/saldo) ----------
-- p_items: [{product_id?, name?, unit?, is_supply?, price?, quantity,
--            unit_cost}] — sin product_id se crea el insumo/producto o se
-- reutiliza el existente con el mismo nombre normalizado.
create or replace function public.register_purchase(
  p_store_id uuid,
  p_branch_id uuid,
  p_supplier_id uuid,
  p_supplier_name text,
  p_purchase_date date,
  p_payment_method text,
  p_due_date date,
  p_invoice_ref text,
  p_notes text,
  p_items jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supplier public.suppliers%rowtype;
  v_supplier_name text;
  v_purchase_id uuid;
  v_folio text;
  v_total numeric(12,2) := 0;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty numeric;
  v_unit_cost numeric;
  v_line_total numeric(12,2);
  v_stock_before numeric;
  v_total_stock numeric;
  v_new_cost numeric;
  v_cash_session uuid;
  v_existing public.purchases%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'purchases.write') then
    raise exception 'Sin permiso para registrar compras en este establecimiento.';
  end if;
  if p_idempotency_key is not null
     and length(trim(p_idempotency_key)) between 8 and 80 then
    select * into v_existing from public.purchases
     where store_id = p_store_id
       and idempotency_key = trim(p_idempotency_key);
    if found then
      return jsonb_build_object(
        'purchase_id', v_existing.id, 'folio', v_existing.folio,
        'total', v_existing.total,
        'balance', case when v_existing.status = 'registrada'
                        then v_existing.total - v_existing.amount_paid
                        else 0 end,
        'supplier_id', v_existing.supplier_id,
        'idempotent_replay', true);
    end if;
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id
                    and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'transferencia', 'credito') then
    raise exception 'Elige cómo pagaste: efectivo de caja, transferencia o crédito del proveedor.';
  end if;
  if p_purchase_date is null
     or p_purchase_date < date '2020-01-01'
     or p_purchase_date > current_date + 1 then
    raise exception 'La fecha de compra no es válida.';
  end if;
  if p_payment_method = 'credito' and p_due_date is not null
     and p_due_date < p_purchase_date then
    raise exception 'La fecha de vencimiento no puede ser antes de la compra.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 50 then
    raise exception 'Agrega al menos un producto o insumo a la compra (máximo 50).';
  end if;

  -- Proveedor existente o nuevo al vuelo (crear exige suppliers.write).
  if p_supplier_id is not null then
    select * into v_supplier from public.suppliers
     where id = p_supplier_id and store_id = p_store_id and is_active;
    if not found then
      raise exception 'El proveedor no pertenece a este establecimiento.';
    end if;
  else
    v_supplier_name := trim(regexp_replace(
      coalesce(p_supplier_name, ''), '\s+', ' ', 'g'));
    if length(v_supplier_name) < 1 or length(v_supplier_name) > 160 then
      raise exception 'Escribe el nombre del proveedor.';
    end if;
    select * into v_supplier from public.suppliers
     where store_id = p_store_id and is_active
       and public.normalize_catalog_name(name)
           = public.normalize_catalog_name(v_supplier_name)
     order by created_at limit 1;
    if not found then
      if not public.has_store_permission(p_store_id, 'suppliers.write') then
        raise exception 'Sin permiso para crear proveedores. Elige uno existente o pide acceso al propietario.';
      end if;
      insert into public.suppliers (store_id, name)
      values (p_store_id, v_supplier_name)
      returning * into v_supplier;
    end if;
  end if;

  -- Total desde los renglones (el cliente no manda el total).
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_unit_cost := (v_item ->> 'unit_cost')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 100000
       or v_unit_cost is null or v_unit_cost < 0 or v_unit_cost > 999999 then
      raise exception 'Revisa cantidades y costos: cantidad mayor que cero y costo válido en cada renglón.';
    end if;
    v_total := v_total + round(v_qty * v_unit_cost, 2);
  end loop;
  if v_total <= 0 then
    raise exception 'El total de la compra debe ser mayor que cero.';
  end if;

  v_folio := 'C-' || lpad(nextval('public.purchase_folio_seq')::text, 6, '0');
  insert into public.purchases
    (store_id, branch_id, supplier_id, folio, purchase_date, payment_method,
     total, amount_paid, due_date, invoice_ref, notes, idempotency_key,
     created_by)
  values
    (p_store_id, p_branch_id, v_supplier.id, v_folio, p_purchase_date,
     p_payment_method, v_total,
     case when p_payment_method = 'credito' then 0 else v_total end,
     case when p_payment_method = 'credito' then p_due_date else null end,
     left(trim(coalesce(p_invoice_ref, '')), 120),
     left(trim(coalesce(p_notes, '')), 500),
     nullif(trim(coalesce(p_idempotency_key, '')), ''), auth.uid())
  returning id into v_purchase_id;

  -- Recepción: inventario de la sucursal + costo promedio ponderado.
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_unit_cost := (v_item ->> 'unit_cost')::numeric;
    v_line_total := round(v_qty * v_unit_cost, 2);

    if nullif(v_item ->> 'product_id', '') is not null then
      select * into v_product from public.products
       where id = (v_item ->> 'product_id')::uuid
         and store_id = p_store_id and is_active
       for update;
      if not found then
        raise exception 'Un producto de la compra no pertenece a este establecimiento.';
      end if;
    else
      if length(trim(coalesce(v_item ->> 'name', ''))) < 1
         or length(trim(v_item ->> 'name')) > 160 then
        raise exception 'Escribe el nombre del producto o insumo nuevo.';
      end if;
      select * into v_product from public.products
       where store_id = p_store_id and is_active
         and public.normalize_catalog_name(name)
             = public.normalize_catalog_name(trim(v_item ->> 'name'))
       order by created_at limit 1
       for update;
      if not found then
        if coalesce((v_item ->> 'is_supply')::boolean, true) then
          insert into public.products
            (store_id, category_id, name, description, kind, price, cost,
             unit, track_inventory, is_available, is_active, is_supply)
          values
            (p_store_id, null, trim(v_item ->> 'name'), '', 'producto', 0, 0,
             coalesce(nullif(trim(v_item ->> 'unit'), ''), 'pieza'),
             true, false, true, true)
          returning * into v_product;
        else
          if not public.has_store_permission(p_store_id, 'products.write') then
            raise exception 'Sin permiso para crear productos vendibles. Regístralo como insumo o pide acceso al propietario.';
          end if;
          insert into public.products
            (store_id, category_id, name, description, kind, price, cost,
             unit, track_inventory, is_available, is_active, is_supply)
          values
            (p_store_id, null, trim(v_item ->> 'name'), '', 'producto',
             greatest(coalesce((v_item ->> 'price')::numeric, 0), 0), 0,
             coalesce(nullif(trim(v_item ->> 'unit'), ''), 'pieza'),
             true,
             coalesce((v_item ->> 'price')::numeric, 0) > 0,
             true, false)
          returning * into v_product;
        end if;
      end if;
    end if;

    if v_product.kind <> 'producto' then
      raise exception '«%» es un servicio y no lleva inventario; regístralo como gasto.', v_product.name;
    end if;

    insert into public.purchase_items
      (store_id, purchase_id, product_id, product_name, unit, is_supply,
       quantity, unit_cost, line_total)
    values
      (p_store_id, v_purchase_id, v_product.id, v_product.name,
       v_product.unit, v_product.is_supply, v_qty, v_unit_cost, v_line_total);

    insert into public.inventory_stock
      (store_id, branch_id, product_id, quantity)
    values (p_store_id, p_branch_id, v_product.id, 0)
    on conflict (branch_id, product_id) do nothing;
    select quantity into v_stock_before from public.inventory_stock
     where branch_id = p_branch_id and product_id = v_product.id
     for update;
    select coalesce(sum(quantity), 0) into v_total_stock
      from public.inventory_stock
     where store_id = p_store_id and product_id = v_product.id;

    -- Costo promedio ponderado sobre la existencia total de la tienda.
    if v_product.cost <= 0 or v_total_stock <= 0 then
      v_new_cost := v_unit_cost;
    else
      v_new_cost := round(
        (v_total_stock * v_product.cost + v_qty * v_unit_cost)
        / (v_total_stock + v_qty), 4);
    end if;
    update public.products
       set cost = v_new_cost, track_inventory = true
     where id = v_product.id and store_id = p_store_id;

    update public.inventory_stock
       set quantity = v_stock_before + v_qty
     where branch_id = p_branch_id and product_id = v_product.id;
    insert into public.inventory_movements
      (store_id, branch_id, product_id, movement_type, quantity_delta,
       stock_after, reason, created_by, purchase_id, unit_cost)
    values
      (p_store_id, p_branch_id, v_product.id, 'compra', v_qty,
       v_stock_before + v_qty,
       'Compra ' || v_folio || ' · ' || v_supplier.name,
       auth.uid(), v_purchase_id, v_unit_cost);
  end loop;

  if p_payment_method = 'efectivo' then
    v_cash_session := public.finance_cash_movement(
      p_store_id, p_branch_id, 'salida', v_total,
      'Compra ' || v_folio || ' · ' || v_supplier.name,
      v_purchase_id, null, null);
    update public.purchases set cash_session_id = v_cash_session
     where id = v_purchase_id;
  end if;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'register_purchase', 'purchases',
     v_purchase_id,
     jsonb_build_object('folio', v_folio, 'total', v_total,
                        'payment_method', p_payment_method,
                        'supplier_id', v_supplier.id));

  return jsonb_build_object(
    'purchase_id', v_purchase_id, 'folio', v_folio, 'total', v_total,
    'balance', case when p_payment_method = 'credito' then v_total else 0 end,
    'supplier_id', v_supplier.id, 'supplier_name', v_supplier.name,
    'cash_movement', p_payment_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;
revoke execute on function public.register_purchase(
  uuid, uuid, uuid, text, date, text, date, text, text, jsonb, text)
  from public, anon;
grant execute on function public.register_purchase(
  uuid, uuid, uuid, text, date, text, date, text, text, jsonb, text)
  to authenticated;
comment on function public.register_purchase(
  uuid, uuid, uuid, text, date, text, date, text, text, jsonb, text) is
  'Compra con recepción inmediata: inventario + costo promedio ponderado + caja (efectivo) o saldo (crédito). Atómica e idempotente.';

-- 12) Abono a compra a crédito -------------------------------------------------
create or replace function public.register_purchase_payment(
  p_purchase_id uuid,
  p_amount numeric,
  p_method text,
  p_paid_on date,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.purchases%rowtype;
  v_payment_id uuid;
  v_cash_session uuid;
  v_balance numeric(12,2);
  v_existing public.purchase_payments%rowtype;
begin
  select * into v_purchase from public.purchases
   where id = p_purchase_id for update;
  if not found then
    raise exception 'La compra no existe.';
  end if;
  if not public.has_store_permission(v_purchase.store_id, 'purchases.write') then
    raise exception 'Sin permiso para registrar abonos en este establecimiento.';
  end if;
  if p_idempotency_key is not null
     and length(trim(p_idempotency_key)) between 8 and 80 then
    select * into v_existing from public.purchase_payments
     where store_id = v_purchase.store_id
       and idempotency_key = trim(p_idempotency_key);
    if found then
      return jsonb_build_object(
        'payment_id', v_existing.id, 'purchase_id', v_purchase.id,
        'amount', v_existing.amount,
        'balance', v_purchase.total - v_purchase.amount_paid,
        'idempotent_replay', true);
    end if;
  end if;
  if v_purchase.status <> 'registrada' then
    raise exception 'Esta compra está cancelada; no admite abonos.';
  end if;
  if v_purchase.payment_method <> 'credito' then
    raise exception 'Esta compra ya se pagó completa; no tiene saldo.';
  end if;
  v_balance := v_purchase.total - v_purchase.amount_paid;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El abono debe ser mayor que cero.';
  end if;
  if round(p_amount, 2) > v_balance then
    raise exception 'El abono supera el saldo pendiente ($%).', v_balance;
  end if;
  if p_method is null or p_method not in ('efectivo', 'transferencia') then
    raise exception 'Elige cómo abonaste: efectivo de caja o transferencia.';
  end if;
  if p_paid_on is null or p_paid_on < v_purchase.purchase_date
     or p_paid_on > current_date + 1 then
    raise exception 'La fecha del abono no es válida.';
  end if;

  insert into public.purchase_payments
    (store_id, purchase_id, amount, method, paid_on, notes,
     idempotency_key, created_by)
  values
    (v_purchase.store_id, v_purchase.id, round(p_amount, 2), p_method,
     p_paid_on, left(trim(coalesce(p_notes, '')), 300),
     nullif(trim(coalesce(p_idempotency_key, '')), ''), auth.uid())
  returning id into v_payment_id;

  if p_method = 'efectivo' then
    v_cash_session := public.finance_cash_movement(
      v_purchase.store_id, v_purchase.branch_id, 'salida',
      round(p_amount, 2),
      'Abono compra ' || v_purchase.folio,
      v_purchase.id, v_payment_id, null);
    update public.purchase_payments set cash_session_id = v_cash_session
     where id = v_payment_id;
  end if;

  update public.purchases
     set amount_paid = amount_paid + round(p_amount, 2)
   where id = v_purchase.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_purchase.store_id, auth.uid(), 'register_purchase_payment',
     'purchases', v_purchase.id,
     jsonb_build_object('folio', v_purchase.folio,
                        'amount', round(p_amount, 2), 'method', p_method,
                        'balance', v_balance - round(p_amount, 2)));

  return jsonb_build_object(
    'payment_id', v_payment_id, 'purchase_id', v_purchase.id,
    'amount', round(p_amount, 2),
    'balance', v_balance - round(p_amount, 2),
    'cash_movement', p_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;
revoke execute on function public.register_purchase_payment(
  uuid, numeric, text, date, text, text) from public, anon;
grant execute on function public.register_purchase_payment(
  uuid, numeric, text, date, text, text) to authenticated;

-- 13) Cancelar/devolver compra --------------------------------------------------
create or replace function public.cancel_purchase(
  p_purchase_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.purchases%rowtype;
  v_reason text;
  v_group record;
  v_product public.products%rowtype;
  v_stock numeric;
  v_total_stock numeric;
  v_new_cost numeric;
  v_cash_paid numeric(12,2) := 0;
  v_cash_session uuid;
begin
  select * into v_purchase from public.purchases
   where id = p_purchase_id for update;
  if not found then
    raise exception 'La compra no existe.';
  end if;
  if not public.has_store_permission(v_purchase.store_id, 'purchases.cancel') then
    raise exception 'Sin permiso para cancelar compras en este establecimiento.';
  end if;
  if v_purchase.status = 'cancelada' then
    raise exception 'Esta compra ya está cancelada.';
  end if;
  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) < 1 or length(v_reason) > 300 then
    raise exception 'Escribe el motivo de la cancelación o devolución.';
  end if;

  -- La mercancía debe seguir en la sucursal para poder devolverla.
  for v_group in
    select product_id, sum(quantity) as qty,
           sum(line_total) as amount
      from public.purchase_items
     where purchase_id = v_purchase.id
     group by product_id
  loop
    select quantity into v_stock from public.inventory_stock
     where branch_id = v_purchase.branch_id
       and product_id = v_group.product_id
     for update;
    if coalesce(v_stock, 0) < v_group.qty then
      select name into v_product.name from public.products
       where id = v_group.product_id;
      raise exception 'No se puede cancelar: de «%» quedan % y la compra fue de %. Ajusta primero el inventario con su motivo si ya se vendió o se usó.',
        v_product.name, coalesce(v_stock, 0), v_group.qty;
    end if;
  end loop;

  -- Efectivo a revertir: compra en efectivo o abonos en efectivo.
  if v_purchase.payment_method = 'efectivo' then
    v_cash_paid := v_purchase.total;
  else
    select coalesce(sum(amount), 0) into v_cash_paid
      from public.purchase_payments
     where purchase_id = v_purchase.id and status = 'registrado'
       and method = 'efectivo';
  end if;

  for v_group in
    select product_id, sum(quantity) as qty, sum(line_total) as amount
      from public.purchase_items
     where purchase_id = v_purchase.id
     group by product_id
  loop
    select * into v_product from public.products
     where id = v_group.product_id for update;
    select quantity into v_stock from public.inventory_stock
     where branch_id = v_purchase.branch_id
       and product_id = v_group.product_id
     for update;
    select coalesce(sum(quantity), 0) into v_total_stock
      from public.inventory_stock
     where store_id = v_purchase.store_id
       and product_id = v_group.product_id;
    -- Recalcular el promedio sin esta compra (si queda existencia).
    if v_total_stock - v_group.qty > 0 then
      v_new_cost := round(
        greatest(v_total_stock * v_product.cost - v_group.amount, 0)
        / (v_total_stock - v_group.qty), 4);
      update public.products set cost = v_new_cost
       where id = v_product.id;
    end if;
    update public.inventory_stock
       set quantity = v_stock - v_group.qty
     where branch_id = v_purchase.branch_id
       and product_id = v_group.product_id;
    insert into public.inventory_movements
      (store_id, branch_id, product_id, movement_type, quantity_delta,
       stock_after, reason, created_by, purchase_id, unit_cost)
    values
      (v_purchase.store_id, v_purchase.branch_id, v_group.product_id,
       'devolucion_compra', -v_group.qty, v_stock - v_group.qty,
       'Cancelación compra ' || v_purchase.folio || ': ' || v_reason,
       auth.uid(), v_purchase.id,
       round(v_group.amount / v_group.qty, 4));
  end loop;

  update public.purchase_payments set status = 'revertido'
   where purchase_id = v_purchase.id and status = 'registrado';
  update public.purchases
     set status = 'cancelada', amount_paid = 0,
         cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = v_reason
   where id = v_purchase.id;

  if v_cash_paid > 0 then
    v_cash_session := public.finance_cash_movement(
      v_purchase.store_id, v_purchase.branch_id, 'entrada', v_cash_paid,
      'Reversa compra ' || v_purchase.folio || ': ' || v_reason,
      v_purchase.id, null, null);
  end if;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_purchase.store_id, auth.uid(), 'cancel_purchase', 'purchases',
     v_purchase.id,
     jsonb_build_object('folio', v_purchase.folio, 'reason', v_reason,
                        'cash_reversed', v_cash_paid));

  return jsonb_build_object(
    'purchase_id', v_purchase.id, 'folio', v_purchase.folio,
    'status', 'cancelada', 'cash_reversed', v_cash_paid);
end;
$$;
revoke execute on function public.cancel_purchase(uuid, text)
  from public, anon;
grant execute on function public.cancel_purchase(uuid, text)
  to authenticated;

-- 14) Gastos: registro, cancelación y recurrentes ------------------------------
-- Creador interno compartido (permiso ya verificado por la RPC pública).
create or replace function public.finance_create_expense(
  p_store_id uuid,
  p_branch_id uuid,
  p_category_id uuid,
  p_category_name text,
  p_concept text,
  p_amount numeric,
  p_expense_date date,
  p_payment_method text,
  p_notes text,
  p_receipt_ref text,
  p_recurring_template_id uuid,
  p_period_key text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.expense_categories%rowtype;
  v_category_name text;
  v_expense_id uuid;
  v_cash_session uuid;
begin
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id
                    and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 9999999 then
    raise exception 'El monto del gasto debe ser mayor que cero.';
  end if;
  if p_expense_date is null or p_expense_date < date '2020-01-01'
     or p_expense_date > current_date + 1 then
    raise exception 'La fecha del gasto no es válida.';
  end if;
  if p_payment_method is null
     or p_payment_method not in
        ('efectivo', 'transferencia', 'tarjeta', 'otro') then
    raise exception 'Elige cómo pagaste el gasto.';
  end if;
  if p_receipt_ref is not null and p_receipt_ref <> ''
     and p_receipt_ref not like
       'storage://store-media/' || p_store_id::text || '/comprobantes/%' then
    raise exception 'El comprobante no pertenece a este establecimiento.';
  end if;

  if p_category_id is not null then
    select * into v_category from public.expense_categories
     where id = p_category_id and store_id = p_store_id and is_active;
    if not found then
      raise exception 'La categoría no pertenece a este establecimiento.';
    end if;
  else
    v_category_name := trim(regexp_replace(
      coalesce(p_category_name, ''), '\s+', ' ', 'g'));
    if length(v_category_name) < 1 or length(v_category_name) > 80 then
      raise exception 'Elige o escribe la categoría del gasto.';
    end if;
    select * into v_category from public.expense_categories
     where store_id = p_store_id
       and lower(trim(name)) = lower(v_category_name)
     order by created_at limit 1;
    if not found then
      insert into public.expense_categories (store_id, name, sort_order)
      values (p_store_id, v_category_name, 99)
      returning * into v_category;
    elsif not v_category.is_active then
      update public.expense_categories set is_active = true
       where id = v_category.id
       returning * into v_category;
    end if;
  end if;

  insert into public.expenses
    (store_id, branch_id, category_id, category_name, concept, amount,
     expense_date, payment_method, notes, receipt_ref,
     recurring_template_id, period_key, idempotency_key, created_by)
  values
    (p_store_id, p_branch_id, v_category.id, v_category.name,
     left(trim(coalesce(p_concept, '')), 160), round(p_amount, 2),
     p_expense_date, p_payment_method,
     left(trim(coalesce(p_notes, '')), 500),
     nullif(trim(coalesce(p_receipt_ref, '')), ''),
     p_recurring_template_id, p_period_key,
     nullif(trim(coalesce(p_idempotency_key, '')), ''), auth.uid())
  returning id into v_expense_id;

  if p_payment_method = 'efectivo' then
    v_cash_session := public.finance_cash_movement(
      p_store_id, p_branch_id, 'salida', round(p_amount, 2),
      'Gasto ' || v_category.name
        || case when trim(coalesce(p_concept, '')) <> ''
                then ': ' || trim(p_concept) else '' end,
      null, null, v_expense_id);
    update public.expenses set cash_session_id = v_cash_session
     where id = v_expense_id;
  end if;
  return v_expense_id;
end;
$$;
revoke execute on function public.finance_create_expense(
  uuid, uuid, uuid, text, text, numeric, date, text, text, text, uuid, text,
  text) from public, anon, authenticated;

create or replace function public.register_expense(
  p_store_id uuid,
  p_branch_id uuid,
  p_category_id uuid,
  p_category_name text,
  p_concept text,
  p_amount numeric,
  p_expense_date date,
  p_payment_method text,
  p_notes text,
  p_receipt_ref text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expense_id uuid;
  v_existing public.expenses%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'expenses.write') then
    raise exception 'Sin permiso para registrar gastos en este establecimiento.';
  end if;
  if p_idempotency_key is not null
     and length(trim(p_idempotency_key)) between 8 and 80 then
    select * into v_existing from public.expenses
     where store_id = p_store_id
       and idempotency_key = trim(p_idempotency_key);
    if found then
      return jsonb_build_object(
        'expense_id', v_existing.id, 'amount', v_existing.amount,
        'category_name', v_existing.category_name,
        'idempotent_replay', true);
    end if;
  end if;
  v_expense_id := public.finance_create_expense(
    p_store_id, p_branch_id, p_category_id, p_category_name, p_concept,
    p_amount, p_expense_date, p_payment_method, p_notes, p_receipt_ref,
    null, null, p_idempotency_key);
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'register_expense', 'expenses', v_expense_id,
     jsonb_build_object('amount', round(p_amount, 2),
                        'payment_method', p_payment_method));
  return jsonb_build_object(
    'expense_id', v_expense_id, 'amount', round(p_amount, 2),
    'cash_movement', p_payment_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;
revoke execute on function public.register_expense(
  uuid, uuid, uuid, text, text, numeric, date, text, text, text, text)
  from public, anon;
grant execute on function public.register_expense(
  uuid, uuid, uuid, text, text, numeric, date, text, text, text, text)
  to authenticated;

create or replace function public.cancel_expense(
  p_expense_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expense public.expenses%rowtype;
  v_reason text;
begin
  select * into v_expense from public.expenses
   where id = p_expense_id for update;
  if not found then
    raise exception 'El gasto no existe.';
  end if;
  if not public.has_store_permission(v_expense.store_id, 'expenses.cancel') then
    raise exception 'Sin permiso para cancelar gastos en este establecimiento.';
  end if;
  if v_expense.status = 'cancelado' then
    raise exception 'Este gasto ya está cancelado.';
  end if;
  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) < 1 or length(v_reason) > 300 then
    raise exception 'Escribe el motivo de la cancelación.';
  end if;
  update public.expenses
     set status = 'cancelado', cancelled_at = now(),
         cancelled_by = auth.uid(), cancel_reason = v_reason
   where id = v_expense.id;
  if v_expense.payment_method = 'efectivo' then
    perform public.finance_cash_movement(
      v_expense.store_id, v_expense.branch_id, 'entrada', v_expense.amount,
      'Reversa gasto ' || v_expense.category_name || ': ' || v_reason,
      null, null, v_expense.id);
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_expense.store_id, auth.uid(), 'cancel_expense', 'expenses',
     v_expense.id, jsonb_build_object('reason', v_reason,
                                      'amount', v_expense.amount));
  return jsonb_build_object(
    'expense_id', v_expense.id, 'status', 'cancelado',
    'cash_reversed',
    case when v_expense.payment_method = 'efectivo'
         then v_expense.amount else 0 end);
end;
$$;
revoke execute on function public.cancel_expense(uuid, text)
  from public, anon;
grant execute on function public.cancel_expense(uuid, text)
  to authenticated;

-- Registrar el periodo de una plantilla recurrente (manual, idempotente).
create or replace function public.register_recurring_expense(
  p_template_id uuid,
  p_period_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template public.recurring_expenses%rowtype;
  v_existing public.expenses%rowtype;
  v_expense_id uuid;
  v_date date;
begin
  select * into v_template from public.recurring_expenses
   where id = p_template_id for update;
  if not found then
    raise exception 'La plantilla de gasto recurrente no existe.';
  end if;
  if not public.has_store_permission(v_template.store_id, 'expenses.write') then
    raise exception 'Sin permiso para registrar gastos en este establecimiento.';
  end if;
  if not v_template.is_active then
    raise exception 'Esta plantilla está desactivada.';
  end if;
  if p_period_key is null or p_period_key !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'El periodo no es válido (formato AAAA-MM).';
  end if;
  select * into v_existing from public.expenses
   where recurring_template_id = v_template.id
     and period_key = p_period_key and status = 'registrado';
  if found then
    return jsonb_build_object(
      'expense_id', v_existing.id, 'amount', v_existing.amount,
      'period_key', p_period_key, 'idempotent_replay', true);
  end if;
  v_date := make_date(
    split_part(p_period_key, '-', 1)::integer,
    split_part(p_period_key, '-', 2)::integer,
    v_template.day_of_month);
  if v_date > current_date + 1 then
    raise exception 'Ese gasto todavía no toca: su fecha es el %.', v_date;
  end if;
  v_expense_id := public.finance_create_expense(
    v_template.store_id, v_template.branch_id, v_template.category_id,
    v_template.category_name, v_template.concept, v_template.amount,
    v_date, v_template.payment_method, v_template.notes, null,
    v_template.id, p_period_key, null);
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_template.store_id, auth.uid(), 'register_recurring_expense',
     'expenses', v_expense_id,
     jsonb_build_object('template_id', v_template.id,
                        'period_key', p_period_key,
                        'amount', v_template.amount));
  return jsonb_build_object(
    'expense_id', v_expense_id, 'amount', v_template.amount,
    'period_key', p_period_key, 'expense_date', v_date,
    'idempotent_replay', false);
end;
$$;
revoke execute on function public.register_recurring_expense(uuid, text)
  from public, anon;
grant execute on function public.register_recurring_expense(uuid, text)
  to authenticated;
comment on function public.register_recurring_expense(uuid, text) is
  'Registra manualmente el gasto del periodo de una plantilla. Nunca automático ni cobro simulado.';

-- ===== supabase/migrations/20261229001800_recetas_mesas.sql =====
-- APP RESTAURANTE — Bloque D: gastronomía avanzada (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal (después de la 017). Diseño en docs/GASTRONOMIA_AVANZADA.md.
--
-- Decisiones:
-- * Receta = renglones recipe_ingredients que cuelgan del producto
--   vendible y, opcionalmente, de UNA variante, UN extra o UNA opción de
--   elección. Sin destino = receta base; la base se multiplica por el
--   factor de la variante (variant_recipe_factors, ej. alitas 5 pzas=1,
--   7=1.4, 10=2) y los ingredientes de variante/extra/elección se SUMAN.
-- * Unidades sencillas: pieza, g, kg, ml, L, cucharada, porción.
--   Conversión documentada: 1 kg=1000 g, 1 L=1000 ml, 1 cucharada=15 ml,
--   1 porción=1 pieza del insumo. Entre familias (pieza→g) no hay
--   conversión honesta: el guardado se rechaza en español.
-- * Descuento por TRIGGER, sin reescribir confirm_sale/pedidos: al
--   insertar líneas de una venta ya finalizada (POS) y al pasar un
--   pedido a 'finalizada' (entregado) se descuentan los ingredientes
--   con movimiento trazable (inventory_movements tipo 'receta') y fila
--   en recipe_consumptions. Al cancelar/rechazar se revierte
--   ('reversa_receta'). Idempotente por línea: nunca descuenta dos veces.
-- * Faltante: por defecto NO bloquea la venta real (política 'avisar'
--   en stores.recipe_stock_policy): se descuenta lo que haya, el
--   faltante queda registrado en recipe_consumptions.shortfall_quantity
--   y en auditoría; jamás existencias negativas silenciosas (la tabla
--   inventory_stock ya prohíbe quantity < 0). Con 'bloquear', la
--   venta/entrega completa se detiene con error claro en español.
-- * Costo: el reporte usa el costo de receta cuando existe (ingredientes
--   × costo promedio de compra vigente, factor y extras/elecciones con
--   receta); si no, el costo directo; si falta, «sin costo registrado».
--   El consumo guarda el costo unitario vigente del ingrediente.
-- * Mesas: restaurant_tables ya existía (002) con RLS operations.read /
--   settings.write; aquí solo se agrega sort_order para la vista visual.
--   El estado libre/ocupada/en curso se deriva del pedido en curso.
-- * Permisos reutilizados (sin permisos nuevos): ver recetas
--   products.read, guardarlas products.write, ver consumos/faltantes
--   inventory.read u operations.read, mesas operations.read y
--   editarlas settings.write, política settings.write. El
--   superadministrador no hereda nada dentro de tiendas ajenas (016):
--   ninguna política lo incluye.

-- 1) Política de faltante + orden de mesas -----------------------------------
alter table public.stores
  add column if not exists recipe_stock_policy text not null default 'avisar'
  check (recipe_stock_policy in ('avisar', 'bloquear'));
comment on column public.stores.recipe_stock_policy is
  'Si faltan insumos de receta al vender/entregar: avisar (defecto, registra faltante) o bloquear.';

alter table public.restaurant_tables
  add column if not exists sort_order integer not null default 0;
comment on column public.restaurant_tables.sort_order is
  'Orden en la vista visual de mesas del salón (Bloque D).';

-- 2) Recetas e ingredientes ----------------------------------------------------
create table if not exists public.recipe_ingredients (
  id                    uuid primary key default gen_random_uuid(),
  store_id              uuid not null,
  product_id            uuid not null,
  variant_id            uuid,
  extra_id              uuid,
  choice_option_id      uuid,
  ingredient_product_id uuid not null,
  quantity              numeric(14,4) not null check (quantity > 0),
  unit                  text not null check (unit in
                          ('pieza', 'g', 'kg', 'ml', 'L', 'cucharada',
                           'porcion')),
  sort_order            integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, store_id),
  check (num_nonnulls(variant_id, extra_id, choice_option_id) <= 1),
  check (ingredient_product_id <> product_id),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade,
  foreign key (variant_id, store_id)
    references public.product_variants (id, store_id) on delete cascade,
  foreign key (extra_id, store_id)
    references public.product_extras (id, store_id) on delete cascade,
  foreign key (choice_option_id, store_id)
    references public.product_choice_options (id, store_id)
    on delete cascade,
  foreign key (ingredient_product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create unique index if not exists recipe_ingredients_target_unique
  on public.recipe_ingredients (
    product_id,
    coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(extra_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(choice_option_id, '00000000-0000-0000-0000-000000000000'::uuid),
    ingredient_product_id);
create index if not exists recipe_ingredients_store_idx
  on public.recipe_ingredients (store_id);
create index if not exists recipe_ingredients_product_idx
  on public.recipe_ingredients (product_id);

comment on table public.recipe_ingredients is
  'Ingredientes de receta por producto/variante/extra/elección (Bloque D). La base se multiplica por el factor de variante; lo demás se suma.';

create table if not exists public.variant_recipe_factors (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null,
  product_id uuid not null,
  variant_id uuid not null,
  factor     numeric(8,4) not null check (factor > 0 and factor <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (variant_id),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade,
  foreign key (variant_id, store_id)
    references public.product_variants (id, store_id) on delete cascade
);
create index if not exists variant_recipe_factors_store_idx
  on public.variant_recipe_factors (store_id);

comment on table public.variant_recipe_factors is
  'Factor de la receta base por variante (alitas 5 pzas=1, 7=1.4, 10=2). Sin fila = 1.';

-- 3) Consumo trazable ----------------------------------------------------------
create table if not exists public.recipe_consumptions (
  id                    uuid primary key default gen_random_uuid(),
  store_id              uuid not null,
  branch_id             uuid not null,
  operation_id          uuid not null,
  operation_item_id     uuid,
  product_id            uuid,
  ingredient_product_id uuid,
  ingredient_name       text not null default '',
  source                text not null check (source in
                          ('base', 'variante', 'extra', 'eleccion')),
  source_id             uuid,
  source_name           text not null default '',
  needed_quantity       numeric(14,4) not null check (needed_quantity >= 0),
  deducted_quantity     numeric(14,4) not null
                          check (deducted_quantity >= 0),
  shortfall_quantity    numeric(14,4) not null
                          check (shortfall_quantity >= 0),
  stock_unit            text not null default 'pieza',
  unit_cost             numeric(14,4),
  status                text not null default 'registrado'
                          check (status in ('registrado', 'revertido')),
  created_at            timestamptz not null default now(),
  reversed_at           timestamptz,
  unique (id, store_id),
  check (deducted_quantity + shortfall_quantity
         >= needed_quantity - 0.0001),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete set null,
  foreign key (ingredient_product_id, store_id)
    references public.products (id, store_id) on delete set null
);
create unique index if not exists recipe_consumptions_item_unique
  on public.recipe_consumptions (
    operation_item_id, source,
    coalesce(source_id, '00000000-0000-0000-0000-000000000000'::uuid),
    ingredient_product_id)
  where operation_item_id is not null;
create index if not exists recipe_consumptions_store_idx
  on public.recipe_consumptions (store_id, created_at desc);
create index if not exists recipe_consumptions_operation_idx
  on public.recipe_consumptions (operation_id);
create index if not exists recipe_consumptions_shortfall_idx
  on public.recipe_consumptions (store_id)
  where shortfall_quantity > 0 and status = 'registrado';

comment on table public.recipe_consumptions is
  'Descuento trazable de ingredientes por línea vendida/entregada, con faltante registrado (Bloque D).';

alter table public.inventory_movements
  add column if not exists recipe_consumption_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'inventory_movements_recipe_fk'
                    and conrelid = 'public.inventory_movements'::regclass) then
    alter table public.inventory_movements
      add constraint inventory_movements_recipe_fk
      foreign key (recipe_consumption_id, store_id)
      references public.recipe_consumptions (id, store_id)
      on delete set null;
  end if;
end $$;
alter table public.inventory_movements
  drop constraint if exists inventory_movements_movement_type_check;
alter table public.inventory_movements
  add constraint inventory_movements_movement_type_check
  check (movement_type in ('entrada', 'salida', 'ajuste', 'venta',
                           'cancelacion_venta', 'transferencia',
                           'compra', 'devolucion_compra',
                           'receta', 'reversa_receta'));
comment on column public.inventory_movements.recipe_consumption_id is
  'Consumo de receta que originó el movimiento (descuento o reversa), si aplica.';

-- 4) updated_at + auditoría ------------------------------------------------------
drop trigger if exists recipe_ingredients_set_updated_at
  on public.recipe_ingredients;
create trigger recipe_ingredients_set_updated_at
  before update on public.recipe_ingredients
  for each row execute function public.set_updated_at();
drop trigger if exists variant_recipe_factors_set_updated_at
  on public.variant_recipe_factors;
create trigger variant_recipe_factors_set_updated_at
  before update on public.variant_recipe_factors
  for each row execute function public.set_updated_at();
drop trigger if exists recipe_ingredients_audit on public.recipe_ingredients;
create trigger recipe_ingredients_audit
  after insert or update or delete on public.recipe_ingredients
  for each row execute function public.log_audit();
drop trigger if exists variant_recipe_factors_audit
  on public.variant_recipe_factors;
create trigger variant_recipe_factors_audit
  after insert or update or delete on public.variant_recipe_factors
  for each row execute function public.log_audit();

-- 5) RLS deny-by-default ---------------------------------------------------------
-- Escritura solo por RPC save_recipe (recetas) y por triggers (consumos);
-- sin políticas de escritura directa. Superadmin sin acceso.
alter table public.recipe_ingredients enable row level security;
alter table public.variant_recipe_factors enable row level security;
alter table public.recipe_consumptions enable row level security;

drop policy if exists recipe_ingredients_select on public.recipe_ingredients;
create policy recipe_ingredients_select on public.recipe_ingredients
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read')
         or public.has_store_permission(store_id, 'inventory.read'));
drop policy if exists variant_recipe_factors_select
  on public.variant_recipe_factors;
create policy variant_recipe_factors_select on public.variant_recipe_factors
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read')
         or public.has_store_permission(store_id, 'inventory.read'));
drop policy if exists recipe_consumptions_select on public.recipe_consumptions;
create policy recipe_consumptions_select on public.recipe_consumptions
  for select to authenticated
  using (public.has_store_permission(store_id, 'inventory.read')
         or public.has_store_permission(store_id, 'operations.read'));

revoke all on public.recipe_ingredients, public.variant_recipe_factors,
  public.recipe_consumptions from public, anon;
grant select on public.recipe_ingredients, public.variant_recipe_factors,
  public.recipe_consumptions to authenticated;

-- 6) Conversión de unidades ------------------------------------------------------
create or replace function public.recipe_normalize_stock_unit(p_unit text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case lower(trim(coalesce(p_unit, '')))
    when 'pieza' then 'pieza' when 'piezas' then 'pieza'
    when 'pza' then 'pieza' when 'pzas' then 'pieza'
    when 'pz' then 'pieza' when 'unidad' then 'pieza'
    when 'unidades' then 'pieza' when 'orden' then 'pieza'
    when 'porción' then 'pieza' when 'porcion' then 'pieza'
    when 'porciones' then 'pieza'
    when 'g' then 'g' when 'gr' then 'g' when 'grs' then 'g'
    when 'gramo' then 'g' when 'gramos' then 'g'
    when 'kg' then 'kg' when 'kgs' then 'kg' when 'kilo' then 'kg'
    when 'kilos' then 'kg' when 'kilogramo' then 'kg'
    when 'kilogramos' then 'kg'
    when 'ml' then 'ml' when 'mililitro' then 'ml'
    when 'mililitros' then 'ml'
    when 'l' then 'L' when 'lt' then 'L' when 'lts' then 'L'
    when 'litro' then 'L' when 'litros' then 'L'
    when 'cucharada' then 'cucharada' when 'cucharadas' then 'cucharada'
    when 'cda' then 'cucharada' when 'cdas' then 'cucharada'
    else null
  end;
$$;

create or replace function public.recipe_unit_family(p_unit text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_unit
    when 'g' then 'masa' when 'kg' then 'masa'
    when 'ml' then 'volumen' when 'L' then 'volumen'
    when 'cucharada' then 'volumen'
    when 'pieza' then 'conteo' when 'porcion' then 'conteo'
    else null
  end;
$$;

create or replace function public.recipe_unit_factor(p_unit text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_unit
    when 'g' then 1 when 'kg' then 1000
    when 'ml' then 1 when 'L' then 1000 when 'cucharada' then 15
    when 'pieza' then 1 when 'porcion' then 1
    else null
  end;
$$;

-- Cantidad de receta -> unidad de existencia del ingrediente.
-- null = no hay conversión honesta entre esas unidades.
create or replace function public.convert_recipe_quantity(
  p_quantity numeric, p_from_unit text, p_stock_unit text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when public.recipe_normalize_stock_unit(p_stock_unit) is null then null
    when public.recipe_unit_family(p_from_unit) is null then null
    when public.recipe_unit_family(p_from_unit)
         <> public.recipe_unit_family(
              public.recipe_normalize_stock_unit(p_stock_unit)) then null
    else round(p_quantity * public.recipe_unit_factor(p_from_unit)
               / public.recipe_unit_factor(
                   public.recipe_normalize_stock_unit(p_stock_unit)), 6)
  end;
$$;

revoke execute on function public.recipe_normalize_stock_unit(text),
  public.recipe_unit_family(text), public.recipe_unit_factor(text),
  public.convert_recipe_quantity(numeric, text, text)
  from public, anon;
grant execute on function public.recipe_normalize_stock_unit(text),
  public.recipe_unit_family(text), public.recipe_unit_factor(text),
  public.convert_recipe_quantity(numeric, text, text)
  to authenticated;

-- 7) Costo unitario vigente (receta base si existe; si no, costo directo) -------
create or replace function public.recipe_product_unit_cost(
  p_store_id uuid, p_product_id uuid, p_seen uuid[] default '{}')
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_product public.products%rowtype;
  v_total numeric := 0;
  v_lines integer := 0;
  v_row record;
  v_converted numeric;
  v_ingredient_cost numeric;
begin
  if p_product_id = any (p_seen) or coalesce(array_length(p_seen, 1), 0) > 8 then
    return null; -- ciclo o demasiado profundo: sin costo, no se inventa
  end if;
  select * into v_product from public.products
   where id = p_product_id and store_id = p_store_id;
  if not found then return null; end if;
  for v_row in
    select r.*, ing.unit as ingredient_unit
      from public.recipe_ingredients r
      join public.products ing
        on ing.id = r.ingredient_product_id and ing.store_id = r.store_id
     where r.store_id = p_store_id and r.product_id = p_product_id
       and r.variant_id is null and r.extra_id is null
       and r.choice_option_id is null
  loop
    v_lines := v_lines + 1;
    v_converted := public.convert_recipe_quantity(
      v_row.quantity, v_row.unit, v_row.ingredient_unit);
    v_ingredient_cost := public.recipe_product_unit_cost(
      p_store_id, v_row.ingredient_product_id, p_seen || p_product_id);
    if v_converted is null or v_ingredient_cost is null then
      return null;
    end if;
    v_total := v_total + v_converted * v_ingredient_cost;
  end loop;
  if v_lines > 0 then return round(v_total, 4); end if;
  return case when v_product.cost > 0 then v_product.cost else null end;
end;
$$;
revoke execute on function
  public.recipe_product_unit_cost(uuid, uuid, uuid[])
  from public, anon, authenticated;

-- 8) Descuento y reversa (solo triggers) -----------------------------------------
create or replace function public.consume_recipe_for_operation(
  p_operation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_policy text;
  v_plan record;
  v_stock numeric;
  v_deducted numeric;
  v_shortfall numeric;
  v_consumption_id uuid;
  v_shortages text;
begin
  select * into v_op from public.operations where id = p_operation_id;
  if not found or v_op.status <> 'finalizada' then return; end if;
  select recipe_stock_policy into v_policy
    from public.stores where id = v_op.store_id;

  -- Política bloquear: primero se verifica todo lo pendiente de esta
  -- operación; si falta algo se detiene sin tocar existencias.
  if v_policy = 'bloquear' then
    select string_agg(
             format('%s (hay %s %s y se necesitan %s %s)',
                    x.ingredient_name, x.available, x.stock_unit,
                    x.needed, x.stock_unit), '; ')
      into v_shortages
      from (
        select ing.name as ingredient_name, ing.unit as stock_unit,
               sum(public.convert_recipe_quantity(
                     r.quantity * x.multiplier * oi.quantity,
                     r.unit, ing.unit)) as needed,
               coalesce((select s.quantity from public.inventory_stock s
                          where s.branch_id = v_op.branch_id
                            and s.product_id = ing.id), 0) as available
          from public.operation_items oi
          join public.recipe_ingredients r
            on r.store_id = oi.store_id and r.product_id = oi.product_id
          join public.products ing
            on ing.id = r.ingredient_product_id and ing.store_id = r.store_id
          cross join lateral (
            select case
              when r.variant_id is null and r.extra_id is null
                   and r.choice_option_id is null
                then coalesce((select f.factor
                                 from public.variant_recipe_factors f
                                where f.variant_id = oi.variant_id
                                  and f.store_id = oi.store_id), 1)
              else 1 end as multiplier,
              case
                when r.variant_id is null and r.extra_id is null
                     and r.choice_option_id is null then true
                when r.variant_id is not null
                  then r.variant_id = oi.variant_id
                when r.extra_id is not null then exists (
                  select 1 from jsonb_array_elements(
                           coalesce(oi.extras, '[]'::jsonb)) e
                   where (e ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                     and (e ->> 'id')::uuid = r.extra_id)
                else exists (
                  select 1
                    from jsonb_array_elements(
                           coalesce(oi.choices, '[]'::jsonb)) c,
                         jsonb_array_elements(
                           coalesce(c -> 'options', '[]'::jsonb)) o
                   where (o ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                     and (o ->> 'id')::uuid = r.choice_option_id)
              end as applies
          ) x
         where oi.operation_id = v_op.id and oi.store_id = v_op.store_id
           and x.applies
           and not exists (select 1 from public.recipe_consumptions rc
                            where rc.operation_item_id = oi.id
                              and rc.status = 'registrado')
         group by ing.id, ing.name, ing.unit
        having sum(public.convert_recipe_quantity(
                     r.quantity * x.multiplier * oi.quantity,
                     r.unit, ing.unit))
               > coalesce((select s.quantity from public.inventory_stock s
                            where s.branch_id = v_op.branch_id
                              and s.product_id = ing.id), 0)
      ) x;
    if v_shortages is not null then
      raise exception 'Faltan insumos y tu negocio está configurado para no vender sin existencias: %. Registra la compra o ajusta el inventario.', v_shortages;
    end if;
  end if;

  for v_plan in
    select oi.id as item_id, oi.product_id, oi.quantity as item_quantity,
           r.ingredient_product_id, r.quantity, r.unit,
           ing.name as ingredient_name, ing.unit as stock_unit,
           case
             when r.variant_id is null and r.extra_id is null
                  and r.choice_option_id is null then 'base'
             when r.variant_id is not null then 'variante'
             when r.extra_id is not null then 'extra'
             else 'eleccion' end as source,
           coalesce(r.variant_id, r.extra_id, r.choice_option_id)
             as source_id,
           case
             when r.variant_id is not null
               then oi.product_name || ' · '
                    || coalesce(oi.variant_name, 'opción')
             when r.extra_id is not null then coalesce(
               (select e.name from public.product_extras e
                 where e.id = r.extra_id), 'Extra')
             when r.choice_option_id is not null then coalesce(
               (select o.name from public.product_choice_options o
                 where o.id = r.choice_option_id), 'Elección')
             else oi.product_name end as source_name,
           case
             when r.variant_id is null and r.extra_id is null
                  and r.choice_option_id is null
               then coalesce((select f.factor
                                from public.variant_recipe_factors f
                               where f.variant_id = oi.variant_id
                                 and f.store_id = oi.store_id), 1)
             else 1 end as multiplier
      from public.operation_items oi
      join public.recipe_ingredients r
        on r.store_id = oi.store_id and r.product_id = oi.product_id
      join public.products ing
        on ing.id = r.ingredient_product_id and ing.store_id = r.store_id
     where oi.operation_id = v_op.id and oi.store_id = v_op.store_id
       and not exists (select 1 from public.recipe_consumptions rc
                        where rc.operation_item_id = oi.id
                          and rc.status = 'registrado')
       and (
         (r.variant_id is null and r.extra_id is null
          and r.choice_option_id is null)
         or (r.variant_id is not null and r.variant_id = oi.variant_id)
         or (r.extra_id is not null and exists (
               select 1 from jsonb_array_elements(
                        coalesce(oi.extras, '[]'::jsonb)) e
                where (e ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                  and (e ->> 'id')::uuid = r.extra_id))
         or (r.choice_option_id is not null and exists (
               select 1
                 from jsonb_array_elements(
                        coalesce(oi.choices, '[]'::jsonb)) c,
                      jsonb_array_elements(
                        coalesce(c -> 'options', '[]'::jsonb)) o
                where (o ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                  and (o ->> 'id')::uuid = r.choice_option_id)))
     order by r.ingredient_product_id, oi.id, r.sort_order
  loop
    declare
      v_needed numeric := public.convert_recipe_quantity(
        v_plan.quantity * v_plan.multiplier * v_plan.item_quantity,
        v_plan.unit, v_plan.stock_unit);
      v_needed_unit text := v_plan.stock_unit;
    begin
      if v_needed is null then
        -- La unidad del insumo cambió y ya no convierte: se registra el
        -- faltante completo en la unidad de la receta, sin inventar.
        v_needed := round(v_plan.quantity * v_plan.multiplier
                          * v_plan.item_quantity, 4);
        v_needed_unit := v_plan.unit;
        v_deducted := 0;
        v_shortfall := v_needed;
        insert into public.recipe_consumptions
          (store_id, branch_id, operation_id, operation_item_id,
           product_id, ingredient_product_id, ingredient_name, source,
           source_id, source_name, needed_quantity, deducted_quantity,
           shortfall_quantity, stock_unit, unit_cost)
        values
          (v_op.store_id, v_op.branch_id, v_op.id, v_plan.item_id,
           v_plan.product_id, v_plan.ingredient_product_id,
           v_plan.ingredient_name, v_plan.source, v_plan.source_id,
           v_plan.source_name, v_needed, 0, v_shortfall, v_needed_unit,
           null)
        on conflict do nothing;
        continue;
      end if;
      insert into public.inventory_stock
        (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id,
              v_plan.ingredient_product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = v_op.branch_id
         and product_id = v_plan.ingredient_product_id
       for update;
      v_deducted := least(v_stock, v_needed);
      v_shortfall := round(v_needed - v_deducted, 4);
      insert into public.recipe_consumptions
        (store_id, branch_id, operation_id, operation_item_id,
         product_id, ingredient_product_id, ingredient_name, source,
         source_id, source_name, needed_quantity, deducted_quantity,
         shortfall_quantity, stock_unit, unit_cost)
      values
        (v_op.store_id, v_op.branch_id, v_op.id, v_plan.item_id,
         v_plan.product_id, v_plan.ingredient_product_id,
         v_plan.ingredient_name, v_plan.source, v_plan.source_id,
         v_plan.source_name, v_needed, v_deducted, v_shortfall,
         v_needed_unit,
         public.recipe_product_unit_cost(
           v_op.store_id, v_plan.ingredient_product_id))
      on conflict do nothing
      returning id into v_consumption_id;
      if v_consumption_id is null then
        continue; -- ya descontado (idempotente)
      end if;
      if v_deducted > 0 then
        update public.inventory_stock
           set quantity = quantity - v_deducted
         where branch_id = v_op.branch_id
           and product_id = v_plan.ingredient_product_id
         returning quantity into v_stock;
        insert into public.inventory_movements
          (store_id, branch_id, product_id, operation_id, movement_type,
           quantity_delta, stock_after, reason, created_by,
           recipe_consumption_id)
        values
          (v_op.store_id, v_op.branch_id, v_plan.ingredient_product_id,
           v_op.id, 'receta', -v_deducted, v_stock,
           'Receta de ' || v_plan.source_name || ' · '
             || coalesce(v_op.folio, '')
             || case when v_shortfall > 0
                  then ' (faltaron ' || v_shortfall || ' '
                       || v_needed_unit || ', quedó registrado)'
                  else '' end,
           auth.uid(), v_consumption_id);
      end if;
    end;
  end loop;

  if exists (select 1 from public.recipe_consumptions
              where operation_id = v_op.id and status = 'registrado'
                and shortfall_quantity > 0) then
    insert into public.audit_log
      (store_id, actor_user_id, action, entity_type, entity_id, detail)
    values (v_op.store_id, auth.uid(), 'recipe_shortfall', 'operations',
            v_op.id, jsonb_build_object('folio', v_op.folio));
  end if;
end;
$$;

create or replace function public.reverse_recipe_for_operation(
  p_operation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_row public.recipe_consumptions%rowtype;
  v_stock numeric;
begin
  select * into v_op from public.operations where id = p_operation_id;
  if not found then return; end if;
  for v_row in
    select * from public.recipe_consumptions
     where operation_id = v_op.id and status = 'registrado'
     order by ingredient_product_id
     for update
  loop
    if v_row.deducted_quantity > 0
       and v_row.ingredient_product_id is not null then
      insert into public.inventory_stock
        (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_row.branch_id,
              v_row.ingredient_product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_row.deducted_quantity
       where branch_id = v_row.branch_id
         and product_id = v_row.ingredient_product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by,
         recipe_consumption_id)
      values
        (v_op.store_id, v_row.branch_id, v_row.ingredient_product_id,
         v_op.id, 'reversa_receta', v_row.deducted_quantity, v_stock,
         'Reversa por cancelación · ' || coalesce(v_op.folio, ''),
         auth.uid(), v_row.id);
    end if;
    update public.recipe_consumptions
       set status = 'revertido', reversed_at = now()
     where id = v_row.id;
  end loop;
end;
$$;

revoke execute on function public.consume_recipe_for_operation(uuid),
  public.reverse_recipe_for_operation(uuid)
  from public, anon, authenticated;

create or replace function public.recipe_on_operation_item_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Venta POS: la operación nace 'finalizada' antes que sus líneas.
  if exists (select 1 from public.operations
              where id = new.operation_id and status = 'finalizada') then
    perform public.consume_recipe_for_operation(new.operation_id);
  end if;
  return new;
end;
$$;

create or replace function public.recipe_on_operation_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'finalizada' and old.status <> 'finalizada' then
    perform public.consume_recipe_for_operation(new.id);
  elsif new.status in ('cancelada', 'rechazada')
        and old.status not in ('cancelada', 'rechazada') then
    perform public.reverse_recipe_for_operation(new.id);
  end if;
  return new;
end;
$$;

revoke execute on function public.recipe_on_operation_item_insert(),
  public.recipe_on_operation_status()
  from public, anon, authenticated;

drop trigger if exists operation_items_recipe_consume
  on public.operation_items;
create trigger operation_items_recipe_consume
  after insert on public.operation_items
  for each row execute function public.recipe_on_operation_item_insert();
drop trigger if exists operations_recipe_status on public.operations;
create trigger operations_recipe_status
  after update of status on public.operations
  for each row execute function public.recipe_on_operation_status();

-- 9) RPC guardar receta ------------------------------------------------------------
create or replace function public.save_recipe(
  p_store_id uuid,
  p_product_id uuid,
  p_variant_id uuid default null,
  p_extra_id uuid default null,
  p_choice_option_id uuid default null,
  p_factor numeric default null,
  p_ingredients jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products%rowtype;
  v_item jsonb;
  v_ingredient public.products%rowtype;
  v_quantity numeric;
  v_unit text;
  v_count integer := 0;
  v_seen uuid[] := '{}';
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar productos y recetas.';
  end if;
  select * into v_product from public.products
   where id = p_product_id and store_id = p_store_id;
  if not found then
    raise exception 'El producto no pertenece a este establecimiento.';
  end if;
  if num_nonnulls(p_variant_id, p_extra_id, p_choice_option_id) > 1 then
    raise exception 'La receta es del producto, de una opción, de un extra o de una elección, no de varios a la vez.';
  end if;
  if p_variant_id is not null and not exists (
       select 1 from public.product_variants
        where id = p_variant_id and product_id = p_product_id
          and store_id = p_store_id) then
    raise exception 'La opción elegida no pertenece a este producto.';
  end if;
  if p_extra_id is not null and not exists (
       select 1 from public.product_extras
        where id = p_extra_id and product_id = p_product_id
          and store_id = p_store_id) then
    raise exception 'El extra elegido no pertenece a este producto.';
  end if;
  if p_choice_option_id is not null and not exists (
       select 1 from public.product_choice_options
        where id = p_choice_option_id and product_id = p_product_id
          and store_id = p_store_id) then
    raise exception 'La elección elegida no pertenece a este producto.';
  end if;
  if p_factor is not null
     and (p_factor <= 0 or p_factor > 100) then
    raise exception 'El factor debe ser mayor que cero (ej. 1, 1.4 o 2).';
  end if;
  if p_ingredients is null or jsonb_typeof(p_ingredients) <> 'array' then
    raise exception 'La lista de ingredientes no es válida.';
  end if;
  if jsonb_array_length(p_ingredients) > 50 then
    raise exception 'Una receta puede llevar hasta 50 ingredientes.';
  end if;

  -- Validar todo antes de reemplazar (atómico, sin medias recetas).
  for v_item in select value from jsonb_array_elements(p_ingredients) loop
    if coalesce(v_item ->> 'ingredient_product_id', '')
         !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Elige el ingrediente de cada renglón.';
    end if;
    if (v_item ->> 'ingredient_product_id')::uuid = p_product_id then
      raise exception 'Un producto no puede ser ingrediente de sí mismo.';
    end if;
    if (v_item ->> 'ingredient_product_id')::uuid = any (v_seen) then
      raise exception 'Hay un ingrediente repetido; junta sus cantidades en un solo renglón.';
    end if;
    v_seen := v_seen || (v_item ->> 'ingredient_product_id')::uuid;
    select * into v_ingredient from public.products
     where id = (v_item ->> 'ingredient_product_id')::uuid
       and store_id = p_store_id and is_active and kind = 'producto';
    if not found then
      raise exception 'Un ingrediente no pertenece a este establecimiento.';
    end if;
    v_quantity := (v_item ->> 'quantity')::numeric;
    v_unit := v_item ->> 'unit';
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Escribe cuánto lleva de % (mayor que cero).',
        v_ingredient.name;
    end if;
    if v_unit not in ('pieza', 'g', 'kg', 'ml', 'L', 'cucharada',
                      'porcion') then
      raise exception 'Elige una unidad sencilla para %: pieza, g, kg, ml, L, cucharada o porción.',
        v_ingredient.name;
    end if;
    if public.convert_recipe_quantity(v_quantity, v_unit,
                                      v_ingredient.unit) is null then
      raise exception 'La unidad de % es «%» y no se puede convertir desde la unidad elegida. Elige una unidad de la misma familia (g/kg, ml/L/cucharada o pieza/porción).',
        v_ingredient.name, v_ingredient.unit;
    end if;
    -- Sin ciclos: el ingrediente no puede llevar (directa o
    -- indirectamente) a este producto en su receta base.
    if exists (
      with recursive chain(product_id) as (
        select r.ingredient_product_id
          from public.recipe_ingredients r
         where r.store_id = p_store_id
           and r.product_id = v_ingredient.id
           and r.variant_id is null and r.extra_id is null
           and r.choice_option_id is null
        union
        select r.ingredient_product_id
          from public.recipe_ingredients r
          join chain c on c.product_id = r.product_id
         where r.store_id = p_store_id
           and r.variant_id is null and r.extra_id is null
           and r.choice_option_id is null
      )
      select 1 from chain where product_id = p_product_id
    ) then
      raise exception 'Esa receta sería circular: % ya lleva este producto entre sus ingredientes.',
        v_ingredient.name;
    end if;
  end loop;

  delete from public.recipe_ingredients
   where store_id = p_store_id and product_id = p_product_id
     and variant_id is not distinct from p_variant_id
     and extra_id is not distinct from p_extra_id
     and choice_option_id is not distinct from p_choice_option_id;
  for v_item in select value from jsonb_array_elements(p_ingredients) loop
    insert into public.recipe_ingredients
      (store_id, product_id, variant_id, extra_id, choice_option_id,
       ingredient_product_id, quantity, unit, sort_order)
    values
      (p_store_id, p_product_id, p_variant_id, p_extra_id,
       p_choice_option_id,
       (v_item ->> 'ingredient_product_id')::uuid,
       (v_item ->> 'quantity')::numeric, v_item ->> 'unit', v_count);
    v_count := v_count + 1;
  end loop;

  if p_variant_id is not null and p_factor is not null then
    if p_factor = 1 then
      delete from public.variant_recipe_factors
       where store_id = p_store_id and variant_id = p_variant_id;
    else
      insert into public.variant_recipe_factors
        (store_id, product_id, variant_id, factor)
      values (p_store_id, p_product_id, p_variant_id, p_factor)
      on conflict (variant_id) do update
        set factor = excluded.factor, product_id = excluded.product_id;
    end if;
  end if;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'save_recipe', 'products', p_product_id,
          jsonb_build_object('ingredients', v_count,
                             'variant_id', p_variant_id,
                             'extra_id', p_extra_id,
                             'choice_option_id', p_choice_option_id,
                             'factor', p_factor));
  return jsonb_build_object('product_id', p_product_id,
                            'ingredients', v_count);
end;
$$;

revoke execute on function
  public.save_recipe(uuid, uuid, uuid, uuid, uuid, numeric, jsonb)
  from public, anon;
grant execute on function
  public.save_recipe(uuid, uuid, uuid, uuid, uuid, numeric, jsonb)
  to authenticated;

comment on function public.save_recipe(uuid, uuid, uuid, uuid, uuid, numeric, jsonb) is
  'Guarda/reemplaza la receta de un destino (base, variante+factor, extra o elección). Permiso products.write; errores en español.';

-- ===== supabase/migrations/20261229001900_agenda_citas.sql =====
-- APP RESTAURANTE — Bloque E: agenda y citas (29-dic-2026).
-- Servicios profesionales, salud y belleza, SOLO administrativo:
-- SIN expediente clínico, diagnósticos ni datos sensibles de salud.
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el coordinador.
--
-- Decisiones:
-- * Modelo propio de agenda conectado al motor transversal: cada cita es
--   una fila en appointments enlazada 1 a 1 con una operations de tipo
--   'cita' (folio CITA-…, estados, historial, alarma, cobro y caja se
--   reutilizan; no se duplica ningún sistema de pagos).
-- * Los servicios agendables NO son productos: nunca aparecen como
--   comida ni entran a un carrito. El snapshot nombre/precio va en
--   operation_items con product_id null.
-- * Anti-doble-reserva transaccional: advisory lock por profesional +
--   revalidación de horario/bloqueos/traslapes dentro de la misma
--   transacción. La disponibilidad que ve el cliente nunca es la verdad.
-- * Sin pago en línea: método habilitado del negocio y cobro registrado
--   al atender con register_operation_payment (efectivo exige caja
--   abierta y genera movimiento; tarjeta/transferencia sin movimiento;
--   idempotente). Quien atiende la agenda (agenda.write) puede registrar
--   el cobro de la cita; la mecánica de caja es la misma que pedidos.
-- * anon sin tablas base: solo vistas públicas curadas (servicios y
--   profesionales publicados) y RPC de disponibilidad/crear/consultar/
--   cancelar la propia cita por código. Nunca nombres ni teléfonos de
--   otros clientes.
-- * Superadministrador sin acceso a citas ajenas: ningún bypass de
--   plataforma en políticas ni RPC de agenda (has_store_permission ya
--   exige membresía en ESTA tienda desde la migración 016).
-- * Reglas seguras por defecto: citas en línea APAGADAS hasta que el
--   dueño configure servicios con precio, profesional con horario y
--   encienda «Aceptar citas en línea». Plantillas en $0/no disponibles.

-- 1) Estado no_asistio y guarda de transiciones por tipo ---------------------
do $$
declare
  v_con record;
begin
  for v_con in
    select conname, pg_get_constraintdef(oid) as def
      from pg_constraint
     where conrelid = 'public.operations'::regclass and contype = 'c'
  loop
    if v_con.def like '%solicitada%' and v_con.def like '%finalizada%'
       and v_con.def not like '%no_asistio%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
  end loop;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_status_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_status_check
      check (status in ('solicitada', 'confirmada', 'en_ejecucion', 'lista',
                        'finalizada', 'rechazada', 'cancelada', 'vencida',
                        'no_asistio'));
  end if;
end $$;

-- Pedidos pasan por «lista» y nunca no_asistio; citas terminan directo
-- desde en_ejecucion, pueden cerrar no_asistio y nunca usan «lista».
create or replace function public.guard_operation_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if old.status = 'finalizada' and new.status = 'cancelada'
       and old.operation_type = 'venta'
       and coalesce(current_setting('app.allow_sale_cancel', true), '') = 'on' then
      null; -- excepción controlada de cancel_operation (venta POS)
    elsif old.operation_type = 'cita' then
      if not (
        (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
        (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida', 'no_asistio')) or
        (old.status = 'en_ejecucion' and new.status in ('finalizada', 'cancelada'))
      ) then
        raise exception 'Transición inválida para una cita: % → %.', old.status, new.status;
      end if;
    elsif not (
      (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
      (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida')) or
      (old.status = 'en_ejecucion' and new.status in ('lista', 'cancelada')) or
      (old.status = 'lista'        and new.status in ('finalizada', 'cancelada'))
    ) then
      raise exception 'Transición inválida: % → %.', old.status, new.status;
    end if;
  end if;
  if new.store_id is distinct from old.store_id then
    raise exception 'Una operación no puede cambiar de establecimiento.';
  end if;
  if new.acknowledged_at is distinct from old.acknowledged_at
     or new.acknowledged_by is distinct from old.acknowledged_by then
    if old.acknowledged_at is not null
       or new.acknowledged_by is distinct from auth.uid()
       or new.acknowledged_at is null
       or new.acknowledged_at < now() - interval '5 minutes'
       or new.acknowledged_at > now() + interval '1 minute' then
      raise exception 'La atención solo la registra quien atiende, una sola vez.';
    end if;
  end if;
  return new;
end;
$$;

create index if not exists operations_unacknowledged_appointments_idx
  on public.operations (store_id, created_at)
  where channel = 'agenda_en_linea' and status = 'solicitada'
    and acknowledged_at is null;

-- 2) Permisos de agenda -------------------------------------------------------
insert into public.permissions (key, description, module_key) values
  ('agenda.read',   'Ver agenda, servicios, profesionales y citas', 'agenda'),
  ('agenda.write',  'Atender citas: aceptar, reprogramar y cobrar', 'agenda'),
  ('agenda.config', 'Configurar servicios, profesionales, horarios y reglas', 'agenda')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission_key) values
  ('owner', 'agenda.read'), ('owner', 'agenda.write'),
  ('owner', 'agenda.config'),
  ('admin', 'agenda.read'), ('admin', 'agenda.write'),
  ('admin', 'agenda.config'),
  -- Staff opera citas a diario; configurar es owner/admin o concesión.
  ('staff', 'agenda.read'), ('staff', 'agenda.write')
on conflict do nothing;

-- Perfil recepción: agenda y clientes, sin configurar.
insert into public.profile_permissions (profile_key, permission_key) values
  ('recepcion', 'agenda.read'), ('recepcion', 'agenda.write'),
  ('recepcion', 'customers.read'), ('recepcion', 'customers.write')
on conflict do nothing;

-- 3) Tablas de agenda ---------------------------------------------------------
create table public.appointment_services (
  id               uuid primary key default gen_random_uuid(),
  store_id         uuid not null references public.stores (id)
                     on delete cascade,
  name             text not null
                     check (length(trim(name)) between 1 and 120),
  description      text not null default ''
                     check (length(description) <= 500),
  duration_minutes integer not null
                     check (duration_minutes between 5 and 480),
  price            numeric(12,2) not null default 0
                     check (price >= 0 and price <= 50000),
  image_ref        text check (image_ref is null
                               or length(image_ref) <= 2048),
  is_available     boolean not null default false,
  is_active        boolean not null default true,
  sort_order       integer not null default 99,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, store_id),
  -- Disponible exige precio real: una plantilla $0 nunca se publica.
  check (not is_available or price > 0)
);
create index appointment_services_store_idx
  on public.appointment_services (store_id, sort_order, name);

create table public.appointment_professionals (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null,
  branch_id  uuid not null,
  name       text not null check (length(trim(name)) between 1 and 80),
  is_active  boolean not null default true,
  sort_order integer not null default 99,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade
);
create index appointment_professionals_store_idx
  on public.appointment_professionals (store_id, sort_order, name);

create table public.appointment_professional_services (
  id uuid not null default gen_random_uuid() unique,
  store_id        uuid not null,
  professional_id uuid not null,
  service_id      uuid not null,
  primary key (professional_id, service_id),
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete cascade,
  foreign key (service_id, store_id)
    references public.appointment_services (id, store_id)
    on delete cascade
);
create index appointment_professional_services_store_idx
  on public.appointment_professional_services (store_id);

create table public.appointment_schedules (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null,
  professional_id uuid not null,
  weekday         integer not null check (weekday between 1 and 7),
  start_time      time not null,
  end_time        time not null,
  created_at      timestamptz not null default now(),
  check (end_time > start_time),
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete cascade
);
create index appointment_schedules_professional_idx
  on public.appointment_schedules (professional_id, weekday, start_time);
create index appointment_schedules_store_idx
  on public.appointment_schedules (store_id);

create table public.appointment_blocks (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null,
  professional_id uuid not null,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  reason          text not null default '' check (length(reason) <= 200),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete cascade
);
create index appointment_blocks_professional_idx
  on public.appointment_blocks (professional_id, starts_at);
create index appointment_blocks_store_idx
  on public.appointment_blocks (store_id);

create table public.agenda_settings (
  id uuid not null default gen_random_uuid() unique,
  store_id                    uuid primary key
                                references public.stores (id)
                                on delete cascade,
  accepts_online_appointments boolean not null default false,
  min_notice_minutes          integer not null default 60
                                check (min_notice_minutes
                                       between 0 and 10080),
  horizon_days                integer not null default 30
                                check (horizon_days between 1 and 180),
  cancel_notice_minutes       integer not null default 120
                                check (cancel_notice_minutes
                                       between 0 and 10080),
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

create table public.appointments (
  id                uuid primary key default gen_random_uuid(),
  store_id          uuid not null,
  branch_id         uuid not null,
  operation_id      uuid not null unique,
  service_id        uuid,
  professional_id   uuid not null,
  service_name      text not null,
  professional_name text not null,
  duration_minutes  integer not null
                      check (duration_minutes between 5 and 480),
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  customer_note     text not null default ''
                      check (length(customer_note) <= 300),
  private_note      text not null default ''
                      check (length(private_note) <= 500),
  channel           text not null
                      check (channel in ('agenda_en_linea',
                                         'agenda_manual')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, store_id),
  check (ends_at > starts_at),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (service_id, store_id)
    references public.appointment_services (id, store_id)
    on delete set null,
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete restrict
);
create index appointments_store_starts_idx
  on public.appointments (store_id, starts_at);
create index appointments_professional_starts_idx
  on public.appointments (professional_id, starts_at);

comment on table public.appointment_services is
  'Servicios agendables del negocio (Bloque E). Modelo propio: nunca son productos ni entran a un carrito. Disponible exige precio > 0.';
comment on table public.appointments is
  'Detalle de agenda de una operations tipo cita (1 a 1). Solo administrativo: sin expediente clínico ni datos de salud. private_note nunca se muestra al cliente.';
comment on column public.appointments.private_note is
  'Nota privada mínima del negocio (administrativa). Nunca visible al cliente ni en seguimiento público.';

create trigger appointment_services_set_updated_at
  before update on public.appointment_services
  for each row execute function public.set_updated_at();
create trigger appointment_professionals_set_updated_at
  before update on public.appointment_professionals
  for each row execute function public.set_updated_at();
create trigger appointment_blocks_set_updated_at
  before update on public.appointment_blocks
  for each row execute function public.set_updated_at();
create trigger agenda_settings_set_updated_at
  before update on public.agenda_settings
  for each row execute function public.set_updated_at();
create trigger appointments_set_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

create trigger appointment_services_audit
  after insert or update or delete on public.appointment_services
  for each row execute function public.log_audit();
create trigger appointment_professionals_audit
  after insert or update or delete on public.appointment_professionals
  for each row execute function public.log_audit();
create trigger agenda_settings_audit
  after insert or update or delete on public.agenda_settings
  for each row execute function public.log_audit();

-- Foto de servicio: misma guarda anti-referencia cruzada de la 014/017.
drop trigger if exists appointment_services_media_ref_guard
  on public.appointment_services;
create trigger appointment_services_media_ref_guard
  before insert or update of image_ref on public.appointment_services
  for each row execute function public.guard_store_media_ref();

-- 4) RLS deny-by-default: lectura interna con agenda.read; escritura solo
--    por RPC validadas (sin políticas de escritura directa). -------------
alter table public.appointment_services enable row level security;
alter table public.appointment_professionals enable row level security;
alter table public.appointment_professional_services
  enable row level security;
alter table public.appointment_schedules enable row level security;
alter table public.appointment_blocks enable row level security;
alter table public.agenda_settings enable row level security;
alter table public.appointments enable row level security;

drop policy if exists appointment_services_select
  on public.appointment_services;
create policy appointment_services_select on public.appointment_services
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_professionals_select
  on public.appointment_professionals;
create policy appointment_professionals_select
  on public.appointment_professionals
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_professional_services_select
  on public.appointment_professional_services;
create policy appointment_professional_services_select
  on public.appointment_professional_services
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_schedules_select
  on public.appointment_schedules;
create policy appointment_schedules_select on public.appointment_schedules
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_blocks_select
  on public.appointment_blocks;
create policy appointment_blocks_select on public.appointment_blocks
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists agenda_settings_select on public.agenda_settings;
create policy agenda_settings_select on public.agenda_settings
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointments_select on public.appointments;
create policy appointments_select on public.appointments
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));

-- Recepción (agenda.read sin operations.read) lee SOLO operaciones,
-- líneas, historial y pagos de tipo cita; pedidos siguen cerrados.
drop policy if exists operations_agenda_select on public.operations;
create policy operations_agenda_select on public.operations
  for select to authenticated
  using (operation_type = 'cita'
         and public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists operation_items_agenda_select
  on public.operation_items;
create policy operation_items_agenda_select on public.operation_items
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_items.operation_id
              and o.store_id = operation_items.store_id
              and o.operation_type = 'cita'));
drop policy if exists operation_history_agenda_select
  on public.operation_history;
create policy operation_history_agenda_select on public.operation_history
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_history.operation_id
              and o.store_id = operation_history.store_id
              and o.operation_type = 'cita'));
drop policy if exists payments_agenda_select on public.payments;
create policy payments_agenda_select on public.payments
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read')
         and exists (
           select 1 from public.operations o
            where o.id = payments.operation_id
              and o.store_id = payments.store_id
              and o.operation_type = 'cita'));

revoke all on public.appointment_services,
  public.appointment_professionals,
  public.appointment_professional_services,
  public.appointment_schedules, public.appointment_blocks,
  public.agenda_settings, public.appointments
from public, anon;
grant select on public.appointment_services,
  public.appointment_professionals,
  public.appointment_professional_services,
  public.appointment_schedules, public.appointment_blocks,
  public.agenda_settings, public.appointments
to authenticated;

-- 5) Helpers internos (sin grant a anon/authenticated) ------------------------
create or replace function public.agenda_clean_text(
  p_value text, p_max integer
)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(trim(regexp_replace(coalesce(p_value, ''), '\s+', ' ', 'g')),
              p_max);
$$;

create or replace function public.agenda_normalize_phone(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_phone text;
begin
  v_phone := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  return v_phone;
end;
$$;

create or replace function public.agenda_require_config(p_store_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_store_permission(p_store_id, 'agenda.config') then
    raise exception 'Sin permiso para configurar la agenda de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'agenda') then
    raise exception 'El módulo Agenda y citas no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

create or replace function public.agenda_require_write(p_store_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_store_permission(p_store_id, 'agenda.write') then
    raise exception 'Sin permiso para atender citas de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'agenda') then
    raise exception 'El módulo Agenda y citas no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

-- ¿El profesional trabaja ese intervalo según su horario semanal, en la
-- zona horaria del negocio? El intervalo debe caber en UN tramo.
create or replace function public.agenda_within_schedule(
  p_professional_id uuid,
  p_timezone text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.appointment_schedules sch
     where sch.professional_id = p_professional_id
       and sch.weekday = extract(isodow from
             (p_starts_at at time zone p_timezone))::integer
       and (p_starts_at at time zone p_timezone)::date
           = (p_ends_at at time zone p_timezone)::date
       and (p_starts_at at time zone p_timezone)::time >= sch.start_time
       and (p_ends_at at time zone p_timezone)::time <= sch.end_time
  );
$$;

-- Choque con bloqueo o cita viva del profesional (excluye una operación
-- al reprogramar). Estados que ocupan: solicitada/confirmada/en curso.
create or replace function public.agenda_has_clash(
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_exclude_operation_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.appointment_blocks b
     where b.professional_id = p_professional_id
       and b.starts_at < p_ends_at and p_starts_at < b.ends_at
  ) or exists (
    select 1
      from public.appointments a
      join public.operations o on o.id = a.operation_id
     where a.professional_id = p_professional_id
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and (p_exclude_operation_id is null
            or a.operation_id <> p_exclude_operation_id)
       and a.starts_at < p_ends_at and p_starts_at < a.ends_at
  );
$$;

revoke execute on function public.agenda_clean_text(text, integer)
  from public, anon, authenticated;
revoke execute on function public.agenda_normalize_phone(text)
  from public, anon, authenticated;
revoke execute on function public.agenda_require_config(uuid)
  from public, anon, authenticated;
revoke execute on function public.agenda_require_write(uuid)
  from public, anon, authenticated;
revoke execute on function public.agenda_within_schedule(
  uuid, text, timestamptz, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.agenda_has_clash(
  uuid, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;

-- 6) Configuración: servicios, profesionales, horarios, bloqueos, reglas -----
create or replace function public.save_appointment_service(
  p_store_id uuid,
  p_service_id uuid,
  p_name text,
  p_description text,
  p_duration_minutes integer,
  p_price numeric,
  p_image_ref text,
  p_is_available boolean,
  p_is_active boolean,
  p_sort_order integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_description text;
  v_row public.appointment_services%rowtype;
begin
  perform public.agenda_require_config(p_store_id);
  v_name := public.agenda_clean_text(p_name, 120);
  v_description := public.agenda_clean_text(p_description, 500);
  if length(v_name) < 1 then
    raise exception 'Escribe el nombre del servicio.';
  end if;
  if p_duration_minutes is null
     or p_duration_minutes not between 5 and 480 then
    raise exception 'La duración debe ser de 5 a 480 minutos.';
  end if;
  if p_price is null or p_price < 0 or p_price > 50000 then
    raise exception 'El precio debe ser de $0 a $50,000.00.';
  end if;
  if coalesce(p_is_available, false) and p_price <= 0 then
    raise exception 'Pon un precio mayor a $0 antes de encender «Disponible».';
  end if;
  if p_service_id is null then
    insert into public.appointment_services
      (store_id, name, description, duration_minutes, price, image_ref,
       is_available, is_active, sort_order)
    values
      (p_store_id, v_name, v_description, p_duration_minutes,
       round(p_price, 2), nullif(trim(coalesce(p_image_ref, '')), ''),
       coalesce(p_is_available, false), coalesce(p_is_active, true),
       coalesce(p_sort_order, 99))
    returning * into v_row;
  else
    update public.appointment_services
       set name = v_name, description = v_description,
           duration_minutes = p_duration_minutes,
           price = round(p_price, 2),
           image_ref = nullif(trim(coalesce(p_image_ref, '')), ''),
           is_available = coalesce(p_is_available, false),
           is_active = coalesce(p_is_active, true),
           sort_order = coalesce(p_sort_order, sort_order)
     where id = p_service_id and store_id = p_store_id
    returning * into v_row;
    if not found then
      raise exception 'El servicio no existe en este establecimiento.';
    end if;
  end if;
  return jsonb_build_object(
    'service_id', v_row.id, 'name', v_row.name,
    'is_available', v_row.is_available);
end;
$$;

create or replace function public.save_appointment_professional(
  p_store_id uuid,
  p_branch_id uuid,
  p_professional_id uuid,
  p_name text,
  p_service_ids uuid[],
  p_is_active boolean,
  p_sort_order integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_row public.appointment_professionals%rowtype;
  v_service_id uuid;
begin
  perform public.agenda_require_config(p_store_id);
  v_name := public.agenda_clean_text(p_name, 80);
  if length(v_name) < 1 then
    raise exception 'Escribe el nombre de quién atiende.';
  end if;
  if not exists (
    select 1 from public.branches
     where id = p_branch_id and store_id = p_store_id and is_active
  ) then
    raise exception 'La sucursal no existe o no está activa en este establecimiento.';
  end if;
  if p_professional_id is null then
    insert into public.appointment_professionals
      (store_id, branch_id, name, is_active, sort_order)
    values
      (p_store_id, p_branch_id, v_name, coalesce(p_is_active, true),
       coalesce(p_sort_order, 99))
    returning * into v_row;
  else
    update public.appointment_professionals
       set branch_id = p_branch_id, name = v_name,
           is_active = coalesce(p_is_active, true),
           sort_order = coalesce(p_sort_order, sort_order)
     where id = p_professional_id and store_id = p_store_id
    returning * into v_row;
    if not found then
      raise exception 'El profesional no existe en este establecimiento.';
    end if;
  end if;
  delete from public.appointment_professional_services
   where professional_id = v_row.id and store_id = p_store_id;
  foreach v_service_id in array coalesce(p_service_ids, '{}'::uuid[]) loop
    if not exists (
      select 1 from public.appointment_services
       where id = v_service_id and store_id = p_store_id
    ) then
      raise exception 'Un servicio elegido no existe en este establecimiento.';
    end if;
    insert into public.appointment_professional_services
      (store_id, professional_id, service_id)
    values (p_store_id, v_row.id, v_service_id)
    on conflict do nothing;
  end loop;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'save_appointment_professional',
     'appointment_professionals', v_row.id,
     jsonb_build_object('name', v_row.name));
  return jsonb_build_object(
    'professional_id', v_row.id, 'name', v_row.name);
end;
$$;

-- Reemplaza el horario semanal completo (atómico).
-- p_ranges: [{"weekday":1,"start_time":"09:00","end_time":"14:00"}, …]
create or replace function public.save_appointment_schedule(
  p_store_id uuid,
  p_professional_id uuid,
  p_ranges jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_weekday integer;
  v_start time;
  v_end time;
  v_count integer := 0;
begin
  perform public.agenda_require_config(p_store_id);
  if not exists (
    select 1 from public.appointment_professionals
     where id = p_professional_id and store_id = p_store_id
  ) then
    raise exception 'El profesional no existe en este establecimiento.';
  end if;
  if p_ranges is null or jsonb_typeof(p_ranges) <> 'array'
     or jsonb_array_length(p_ranges) > 21 then
    raise exception 'El horario semanal no es válido.';
  end if;
  -- Validar todo antes de borrar el horario anterior.
  for v_item in select value from jsonb_array_elements(p_ranges) loop
    begin
      v_weekday := (v_item ->> 'weekday')::integer;
      v_start := (v_item ->> 'start_time')::time;
      v_end := (v_item ->> 'end_time')::time;
    exception when others then
      raise exception 'Escribe las horas en formato 24 h (ej. 09:00 a 18:00).';
    end;
    if v_weekday not between 1 and 7 or v_end <= v_start then
      raise exception 'La hora de término debe ser después de la hora de inicio.';
    end if;
  end loop;
  delete from public.appointment_schedules
   where professional_id = p_professional_id and store_id = p_store_id;
  for v_item in select value from jsonb_array_elements(p_ranges) loop
    insert into public.appointment_schedules
      (store_id, professional_id, weekday, start_time, end_time)
    values
      (p_store_id, p_professional_id,
       (v_item ->> 'weekday')::integer,
       (v_item ->> 'start_time')::time,
       (v_item ->> 'end_time')::time);
    v_count := v_count + 1;
  end loop;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'save_appointment_schedule',
     'appointment_professionals', p_professional_id,
     jsonb_build_object('ranges', v_count));
  return jsonb_build_object(
    'professional_id', p_professional_id, 'ranges', v_count);
end;
$$;

create or replace function public.save_appointment_block(
  p_store_id uuid,
  p_professional_id uuid,
  p_block_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointment_blocks%rowtype;
begin
  perform public.agenda_require_config(p_store_id);
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'El término del bloqueo debe ser después del inicio.';
  end if;
  if not exists (
    select 1 from public.appointment_professionals
     where id = p_professional_id and store_id = p_store_id
  ) then
    raise exception 'El profesional no existe en este establecimiento.';
  end if;
  if p_block_id is null then
    insert into public.appointment_blocks
      (store_id, professional_id, starts_at, ends_at, reason)
    values
      (p_store_id, p_professional_id, p_starts_at, p_ends_at,
       public.agenda_clean_text(p_reason, 200))
    returning * into v_row;
  else
    update public.appointment_blocks
       set professional_id = p_professional_id,
           starts_at = p_starts_at, ends_at = p_ends_at,
           reason = public.agenda_clean_text(p_reason, 200)
     where id = p_block_id and store_id = p_store_id
    returning * into v_row;
    if not found then
      raise exception 'El bloqueo no existe en este establecimiento.';
    end if;
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'save_appointment_block',
     'appointment_blocks', v_row.id, '{}'::jsonb);
  return jsonb_build_object('block_id', v_row.id);
end;
$$;

create or replace function public.delete_appointment_block(
  p_store_id uuid,
  p_block_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.agenda_require_config(p_store_id);
  delete from public.appointment_blocks
   where id = p_block_id and store_id = p_store_id;
  if not found then
    raise exception 'El bloqueo no existe en este establecimiento.';
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'delete_appointment_block',
     'appointment_blocks', p_block_id, '{}'::jsonb);
  return jsonb_build_object('block_id', p_block_id, 'deleted', true);
end;
$$;

create or replace function public.save_agenda_settings(
  p_store_id uuid,
  p_accepts_online_appointments boolean,
  p_min_notice_minutes integer,
  p_horizon_days integer,
  p_cancel_notice_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.agenda_settings%rowtype;
begin
  perform public.agenda_require_config(p_store_id);
  if p_min_notice_minutes is null
     or p_min_notice_minutes not between 0 and 10080 then
    raise exception 'La anticipación mínima debe ser de 0 a 10,080 minutos (7 días).';
  end if;
  if p_horizon_days is null or p_horizon_days not between 1 and 180 then
    raise exception 'Los días para agendar deben ser de 1 a 180.';
  end if;
  if p_cancel_notice_minutes is null
     or p_cancel_notice_minutes not between 0 and 10080 then
    raise exception 'La anticipación para cancelar debe ser de 0 a 10,080 minutos (7 días).';
  end if;
  insert into public.agenda_settings
    (store_id, accepts_online_appointments, min_notice_minutes,
     horizon_days, cancel_notice_minutes)
  values
    (p_store_id, coalesce(p_accepts_online_appointments, false),
     p_min_notice_minutes, p_horizon_days, p_cancel_notice_minutes)
  on conflict (store_id) do update
    set accepts_online_appointments =
          excluded.accepts_online_appointments,
        min_notice_minutes = excluded.min_notice_minutes,
        horizon_days = excluded.horizon_days,
        cancel_notice_minutes = excluded.cancel_notice_minutes
  returning * into v_row;
  return jsonb_build_object(
    'store_id', v_row.store_id,
    'accepts_online_appointments', v_row.accepts_online_appointments,
    'min_notice_minutes', v_row.min_notice_minutes,
    'horizon_days', v_row.horizon_days,
    'cancel_notice_minutes', v_row.cancel_notice_minutes,
    'updated_at', v_row.updated_at);
end;
$$;

-- Plantilla de arranque: servicios de ejemplo en $0 y NO disponibles.
-- Nada se presenta como precio real; el dueño pone precio y enciende.
create or replace function public.apply_agenda_template(
  p_store_id uuid,
  p_template_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_services jsonb;
  v_item jsonb;
  v_created integer := 0;
  v_result jsonb := '[]'::jsonb;
  v_id uuid;
  v_order integer;
begin
  perform public.agenda_require_config(p_store_id);
  v_services := case p_template_id
    when 'barberia' then '[
      {"name":"Corte de cabello","description":"Corte clásico o degradado.","duration":30},
      {"name":"Arreglo de barba","description":"Perfilado y arreglo de barba.","duration":20},
      {"name":"Corte + barba","description":"Servicio completo de corte y barba.","duration":45},
      {"name":"Corte infantil","description":"Corte para niñas y niños.","duration":30}]'::jsonb
    when 'salon' then '[
      {"name":"Corte de cabello","description":"Corte y peinado sencillo.","duration":45},
      {"name":"Tinte / color","description":"Aplicación de color.","duration":90},
      {"name":"Manicura","description":"Arreglo y esmaltado de uñas.","duration":45},
      {"name":"Pedicura","description":"Arreglo de pies y uñas.","duration":60},
      {"name":"Peinado para evento","description":"Peinado para ocasión especial.","duration":60}]'::jsonb
    when 'consultorio' then '[
      {"name":"Consulta / valoración","description":"Primera valoración administrativa.","duration":30},
      {"name":"Limpieza dental","description":"Cita de limpieza programada.","duration":45},
      {"name":"Revisión de seguimiento","description":"Cita de revisión programada.","duration":30},
      {"name":"Urgencia (valoración)","description":"Valoración el mismo día según disponibilidad.","duration":30}]'::jsonb
    when 'taller' then '[
      {"name":"Diagnóstico / revisión","description":"Revisión y presupuesto.","duration":60},
      {"name":"Servicio menor","description":"Trabajo sencillo programado.","duration":60},
      {"name":"Servicio mayor","description":"Trabajo programado de mayor duración.","duration":180},
      {"name":"Entrega / recogida","description":"Cita para entregar o recoger.","duration":15}]'::jsonb
    else null
  end;
  if v_services is null then
    raise exception 'La plantilla no existe. Elige barbería, salón, consultorio o taller.';
  end if;
  select coalesce(max(sort_order), -1) + 1 into v_order
    from public.appointment_services where store_id = p_store_id;
  for v_item in select value from jsonb_array_elements(v_services) loop
    if exists (
      select 1 from public.appointment_services
       where store_id = p_store_id
         and lower(trim(name)) = lower(trim(v_item ->> 'name'))
    ) then
      continue;
    end if;
    insert into public.appointment_services
      (store_id, name, description, duration_minutes, price,
       is_available, is_active, sort_order)
    values
      (p_store_id, v_item ->> 'name', v_item ->> 'description',
       (v_item ->> 'duration')::integer, 0, false, true, v_order)
    returning id into v_id;
    v_order := v_order + 1;
    v_created := v_created + 1;
    v_result := v_result || jsonb_build_object(
      'id', v_id, 'name', v_item ->> 'name');
  end loop;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'apply_agenda_template',
     'appointment_services', null,
     jsonb_build_object('template', p_template_id,
                        'services_created', v_created));
  return jsonb_build_object(
    'template', p_template_id, 'services_created', v_created,
    'services', v_result);
end;
$$;

-- 7) Núcleo atómico de creación de cita ---------------------------------------
-- Valida servicio/profesional/horario/bloqueos/traslape con lock por
-- profesional y crea operations(cita) + operation_items(snapshot) +
-- appointments en la misma transacción. p_online=true aplica reglas
-- públicas (anticipación, horizonte, antiabuso); manual solo exige
-- horario futuro válido. Nunca se confía en precio/hora del cliente:
-- precio y duración salen del servicio en la base.
create or replace function public.agenda_create_appointment(
  p_store public.stores,
  p_branch_id uuid,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_note text,
  p_idempotency_key text,
  p_channel text,
  p_initial_status text,
  p_online boolean,
  p_link_customer boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.agenda_settings%rowtype;
  v_service public.appointment_services%rowtype;
  v_professional public.appointment_professionals%rowtype;
  v_existing public.operations%rowtype;
  v_existing_appt public.appointments%rowtype;
  v_ends_at timestamptz;
  v_name text;
  v_phone text;
  v_note text;
  v_operation_id uuid;
  v_appointment_id uuid;
  v_folio text;
  v_tracking uuid;
  v_customer_id uuid;
  v_recent integer;
  v_active_future integer;
  v_candidate record;
  v_chosen uuid;
begin
  v_name := public.agenda_clean_text(p_customer_name, 80);
  if length(v_name) < 2 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;
  v_phone := public.agenda_normalize_phone(p_customer_phone);
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;
  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;
  if not (p_payment_method = any (p_store.public_payment_methods)) then
    raise exception 'El negocio no acepta ese método de pago. Elige otro de los habilitados.';
  end if;
  v_note := public.agenda_clean_text(p_note, 300);
  if length(coalesce(p_note, '')) > 300 then
    raise exception 'La nota puede tener hasta 300 caracteres.';
  end if;
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;
  if p_starts_at is null then
    raise exception 'Elige el día y la hora de tu cita.';
  end if;

  -- Idempotencia: reintentar el mismo envío devuelve la misma cita.
  select * into v_existing from public.operations
   where store_id = p_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.operation_type <> 'cita'
       or v_existing.channel <> p_channel then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    select * into v_existing_appt from public.appointments
     where operation_id = v_existing.id;
    return jsonb_build_object(
      'appointment_id', v_existing_appt.id,
      'operation_id', v_existing.id,
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', p_store.name,
      'service_name', v_existing_appt.service_name,
      'professional_id', v_existing_appt.professional_id,
      'professional_name', v_existing_appt.professional_name,
      'starts_at', v_existing_appt.starts_at,
      'ends_at', v_existing_appt.ends_at,
      'total', v_existing.total,
      'payment_method', v_existing.requested_payment_method,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  select * into v_settings from public.agenda_settings
   where store_id = p_store.id;
  if not found then
    v_settings.accepts_online_appointments := false;
    v_settings.min_notice_minutes := 60;
    v_settings.horizon_days := 30;
    v_settings.cancel_notice_minutes := 120;
  end if;

  if p_online then
    if not p_store.is_active or not p_store.is_public then
      raise exception 'Este negocio no está disponible para agendar en línea.';
    end if;
    if not public.store_module_activated(p_store.id, 'agenda') then
      raise exception 'Este negocio aún no acepta citas en línea. Contáctalo directamente para agendar.';
    end if;
    if not v_settings.accepts_online_appointments then
      raise exception 'Este negocio aún no acepta citas en línea. Contáctalo directamente para agendar.';
    end if;
    if p_starts_at < now()
         + make_interval(mins => v_settings.min_notice_minutes) then
      raise exception 'Elige una hora con al menos % minutos de anticipación.', v_settings.min_notice_minutes;
    end if;
    if p_starts_at > now()
         + make_interval(days => v_settings.horizon_days) then
      raise exception 'Solo se puede agendar hasta % días adelante. Elige una fecha más cercana.', v_settings.horizon_days;
    end if;
    -- Antiabuso análogo a pedidos: recientes por teléfono y por tienda,
    -- y tope de citas futuras vivas por teléfono en esta tienda.
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'agenda_en_linea'
       and customer_phone = v_phone
       and created_at > now() - interval '15 minutes';
    if v_recent >= 3 then
      raise exception 'Ya enviaste varias citas recientes a este negocio. Espera unos minutos antes de enviar otra.';
    end if;
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'agenda_en_linea'
       and created_at > now() - interval '15 minutes';
    if v_recent >= 60 then
      raise exception 'El negocio recibió muchas citas en poco tiempo. Inténtalo en unos minutos.';
    end if;
    select count(*) into v_active_future
      from public.appointments a
      join public.operations o on o.id = a.operation_id
     where a.store_id = p_store.id
       and o.customer_phone = v_phone
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and a.ends_at > now();
    if v_active_future >= 5 then
      raise exception 'Ya tienes varias citas activas en este negocio. Contacta al negocio si necesitas otra.';
    end if;
  else
    if p_starts_at <= now() then
      raise exception 'Elige una fecha y hora futuras para la cita.';
    end if;
  end if;

  select * into v_service from public.appointment_services
   where id = p_service_id and store_id = p_store.id
   for share;
  if not found or not v_service.is_active
     or not v_service.is_available or v_service.price <= 0 then
    raise exception 'Ese servicio no está disponible para agendar en este negocio.';
  end if;
  v_ends_at := p_starts_at
    + make_interval(mins => v_service.duration_minutes);

  -- El mismo teléfono no puede tener otra cita traslapada en la tienda,
  -- aunque otro profesional esté libre.
  if exists (
    select 1
      from public.appointments a
      join public.operations o on o.id = a.operation_id
     where a.store_id = p_store.id
       and o.customer_phone = v_phone
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and a.starts_at < v_ends_at and p_starts_at < a.ends_at
  ) then
    raise exception 'Ya tienes una cita en ese horario en este negocio. Elige otra hora.';
  end if;

  -- Profesional: el elegido o el primero libre («cualquiera»), en orden
  -- del negocio. Lock por profesional: dos envíos simultáneos al mismo
  -- horario se serializan y el segundo revalida el choque.
  v_chosen := null;
  for v_candidate in
    select pro.*
      from public.appointment_professionals pro
      join public.appointment_professional_services rel
        on rel.professional_id = pro.id and rel.store_id = pro.store_id
     where pro.store_id = p_store.id
       and pro.is_active
       and rel.service_id = v_service.id
       and (p_professional_id is null or pro.id = p_professional_id)
     order by pro.sort_order, pro.name, pro.id
  loop
    perform pg_advisory_xact_lock(
      hashtextextended('agenda:' || v_candidate.id::text, 0));
    if public.agenda_within_schedule(
         v_candidate.id, p_store.timezone, p_starts_at, v_ends_at)
       and not public.agenda_has_clash(
         v_candidate.id, p_starts_at, v_ends_at, null) then
      v_chosen := v_candidate.id;
      v_professional := v_candidate;
      exit;
    end if;
    if p_professional_id is not null then
      exit;
    end if;
  end loop;

  if v_chosen is null then
    if p_professional_id is not null and not exists (
      select 1
        from public.appointment_professionals pro
        join public.appointment_professional_services rel
          on rel.professional_id = pro.id and rel.store_id = pro.store_id
       where pro.id = p_professional_id and pro.store_id = p_store.id
         and pro.is_active and rel.service_id = v_service.id
    ) then
      raise exception 'Ese profesional no realiza este servicio en este negocio.';
    end if;
    if p_professional_id is not null
       and not public.agenda_within_schedule(
         p_professional_id, p_store.timezone, p_starts_at, v_ends_at) then
      raise exception 'Ese horario está fuera del horario del profesional. Elige otra hora.';
    end if;
    raise exception 'Ese horario ya está ocupado. Elige otra hora disponible.';
  end if;

  -- Cliente privado: la cita manual (y la aceptada en línea, en
  -- transition_operation) vincula/crea por teléfono sin pisar nombre.
  if p_link_customer then
    insert into public.customers (store_id, name, phone)
    values (p_store.id, v_name, v_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = p_store.id and phone = v_phone and is_active;
  end if;

  v_folio := 'CITA-'
    || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel,
       customer_name, customer_phone, requested_payment_method,
       public_tracking_code, customer_user_id, status, payment_status,
       subtotal, discount, tax, delivery_fee, total, folio,
       idempotency_key, created_by,
       acknowledged_at, acknowledged_by)
    values
      (p_store.id,
       coalesce(p_branch_id, v_professional.branch_id),
       v_customer_id, 'cita', p_channel,
       v_name, v_phone, p_payment_method,
       v_tracking, auth.uid(), p_initial_status, 'pendiente',
       v_service.price, 0, 0, 0, v_service.price, v_folio,
       p_idempotency_key, auth.uid(),
       case when p_channel = 'agenda_manual' then now() end,
       case when p_channel = 'agenda_manual' then auth.uid() end)
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = p_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.operation_type = 'cita'
       and v_existing.channel = p_channel then
      select * into v_existing_appt from public.appointments
       where operation_id = v_existing.id;
      return jsonb_build_object(
        'appointment_id', v_existing_appt.id,
        'operation_id', v_existing.id,
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', p_store.name,
        'service_name', v_existing_appt.service_name,
        'professional_id', v_existing_appt.professional_id,
        'professional_name', v_existing_appt.professional_name,
        'starts_at', v_existing_appt.starts_at,
        'ends_at', v_existing_appt.ends_at,
        'total', v_existing.total,
        'payment_method', v_existing.requested_payment_method,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total, notes)
  values
    (p_store.id, v_operation_id, null, v_service.name, 1,
     v_service.price, v_service.price, '');

  insert into public.appointments
    (store_id, branch_id, operation_id, service_id, professional_id,
     service_name, professional_name, duration_minutes,
     starts_at, ends_at, customer_note, private_note, channel)
  values
    (p_store.id, coalesce(p_branch_id, v_professional.branch_id),
     v_operation_id, v_service.id, v_professional.id,
     v_service.name, v_professional.name, v_service.duration_minutes,
     p_starts_at, v_ends_at, v_note, '', p_channel)
  returning id into v_appointment_id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store.id, auth.uid(),
     case when p_channel = 'agenda_manual'
          then 'create_manual_appointment'
          else 'create_public_appointment' end,
     'appointments', v_appointment_id,
     jsonb_build_object('folio', v_folio,
                        'service', v_service.name,
                        'professional', v_professional.name,
                        'starts_at', p_starts_at,
                        'total', v_service.price,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'appointment_id', v_appointment_id,
    'operation_id', v_operation_id,
    'folio', v_folio,
    'tracking_code', v_tracking,
    'status', p_initial_status,
    'payment_status', 'pendiente',
    'store_name', p_store.name,
    'service_name', v_service.name,
    'professional_id', v_professional.id,
    'professional_name', v_professional.name,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'total', v_service.price,
    'payment_method', p_payment_method,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

revoke execute on function public.agenda_create_appointment(
  public.stores, uuid, uuid, uuid, timestamptz, text, text, text, text,
  text, text, text, boolean, boolean)
  from public, anon, authenticated;

-- Cita en línea del cliente (anon o con cuenta; sin cuenta obligatoria).
create or replace function public.create_public_appointment(
  p_store_slug text,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_note text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Este negocio no está disponible para agendar en línea.';
  end if;
  select * into v_store from public.stores where id = v_store.id for update;
  return public.agenda_create_appointment(
    v_store, null, p_service_id, p_professional_id, p_starts_at,
    p_customer_name, p_customer_phone, p_payment_method, p_note,
    p_idempotency_key, 'agenda_en_linea', 'solicitada', true, false);
end;
$$;

-- Cita manual del negocio (teléfono/presencial): nace aceptada.
create or replace function public.create_manual_appointment(
  p_store_id uuid,
  p_branch_id uuid,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_note text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
begin
  perform public.agenda_require_write(p_store_id);
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  return public.agenda_create_appointment(
    v_store, p_branch_id, p_service_id, p_professional_id, p_starts_at,
    p_customer_name, p_customer_phone, p_payment_method, p_note,
    p_idempotency_key, 'agenda_manual', 'confirmada', false, true);
end;
$$;

-- Disponibilidad pública mínima: horas libres de un día, sin datos de
-- otros clientes. Paso 15 min (servicios < 30) o 30 min, igual que la UI.
create or replace function public.get_public_appointment_availability(
  p_store_slug text,
  p_service_id uuid,
  p_professional_id uuid,
  p_date date
)
returns table (
  slot_time text,
  starts_at timestamptz,
  ends_at timestamptz,
  professional_id uuid,
  professional_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_settings public.agenda_settings%rowtype;
  v_service public.appointment_services%rowtype;
  v_step integer;
  v_earliest timestamptz;
  v_latest timestamptz;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found or not v_store.is_active or not v_store.is_public
     or not public.store_module_activated(v_store.id, 'agenda') then
    return;
  end if;
  select * into v_settings from public.agenda_settings
   where store_id = v_store.id;
  if not found or not v_settings.accepts_online_appointments then
    return;
  end if;
  select * into v_service from public.appointment_services
   where id = p_service_id and store_id = v_store.id
     and is_active and is_available and price > 0;
  if not found or p_date is null then
    return;
  end if;
  v_step := case when v_service.duration_minutes < 30 then 15 else 30 end;
  v_earliest := now() + make_interval(mins => v_settings.min_notice_minutes);
  v_latest := now() + make_interval(days => v_settings.horizon_days);

  return query
  with candidates as (
    select pro.id, pro.name, pro.sort_order,
           sch.start_time, sch.end_time
      from public.appointment_professionals pro
      join public.appointment_professional_services rel
        on rel.professional_id = pro.id and rel.store_id = pro.store_id
      join public.appointment_schedules sch
        on sch.professional_id = pro.id and sch.store_id = pro.store_id
     where pro.store_id = v_store.id
       and pro.is_active
       and rel.service_id = v_service.id
       and (p_professional_id is null or pro.id = p_professional_id)
       and sch.weekday = extract(isodow from p_date)::integer
  ),
  slots as (
    select c.id as pro_id, c.name as pro_name, c.sort_order,
           ((p_date + slot_start) at time zone v_store.timezone) as starts,
           ((p_date + slot_start
             + make_interval(mins => v_service.duration_minutes))
             at time zone v_store.timezone) as ends,
           to_char(slot_start, 'HH24:MI') as label
      from candidates c
      cross join lateral (
        select gs::time as slot_start
          from generate_series(
            (p_date + c.start_time)::timestamp,
            (p_date + c.end_time
              - make_interval(mins => v_service.duration_minutes))::timestamp,
            make_interval(mins => v_step)) as gs
      ) generated
  ),
  free as (
    select distinct on (s.label)
           s.label, s.starts, s.ends, s.pro_id, s.pro_name
      from slots s
     where s.starts >= v_earliest
       and s.starts <= v_latest
       and not public.agenda_has_clash(s.pro_id, s.starts, s.ends, null)
     order by s.label, s.sort_order, s.pro_name, s.pro_id
  )
  select f.label, f.starts, f.ends, f.pro_id, f.pro_name
    from free f
   order by f.label;
end;
$$;

-- Seguimiento por código: solo la propia cita, sin nota privada.
create or replace function public.get_public_appointment_status(
  p_tracking_code uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'service_name', a.service_name,
           'professional_name', a.professional_name,
           'starts_at', a.starts_at,
           'ends_at', a.ends_at,
           'duration_minutes', a.duration_minutes,
           'payment_method', o.requested_payment_method,
           'customer_note', a.customer_note,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'cancel_notice_minutes',
             coalesce(st.cancel_notice_minutes, 120),
           'created_at', o.created_at,
           'updated_at', o.updated_at)
    into v_result
    from public.operations o
    join public.appointments a on a.operation_id = o.id
    join public.stores s on s.id = o.store_id
    left join public.agenda_settings st on st.store_id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.operation_type = 'cita';
  return v_result;
end;
$$;

-- Cancelación del cliente: solicitada siempre; aceptada solo con la
-- anticipación configurada. Fuera de ventana: contactar al negocio.
create or replace function public.cancel_public_appointment(
  p_tracking_code uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_appt public.appointments%rowtype;
  v_cancel_notice integer;
  v_reason text;
begin
  if p_tracking_code is null then
    raise exception 'No encontramos una cita con ese código de seguimiento.';
  end if;
  v_reason := public.agenda_clean_text(p_reason, 300);
  if length(coalesce(p_reason, '')) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  select * into v_op from public.operations
   where public_tracking_code = p_tracking_code
     and operation_type = 'cita'
   for update;
  if not found then
    raise exception 'No encontramos una cita con ese código de seguimiento.';
  end if;
  if v_op.status = 'cancelada' then
    return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  select * into v_appt from public.appointments
   where operation_id = v_op.id;
  select coalesce(cancel_notice_minutes, 120) into v_cancel_notice
    from public.agenda_settings where store_id = v_op.store_id;
  v_cancel_notice := coalesce(v_cancel_notice, 120);
  if v_op.status = 'confirmada'
     and v_appt.starts_at - now()
         < make_interval(mins => v_cancel_notice) then
    raise exception 'Tu cita ya fue aceptada y falta menos de % minutos para cancelar en línea. Contacta al negocio para cancelarla.', v_cancel_notice;
  end if;
  if v_op.status not in ('solicitada', 'confirmada') then
    raise exception 'Esta cita ya no se puede cancelar desde aquí. Contacta al negocio.';
  end if;
  if v_op.payment_status = 'pagada' then
    raise exception 'Esta cita ya está cobrada. Contacta al negocio para cancelarla y revisar el reembolso.';
  end if;
  update public.operations
     set status = 'cancelada',
         status_reason = case when v_reason <> '' then v_reason
                              else 'Cancelada por el cliente.' end
   where id = v_op.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'cancel_public_appointment',
     'appointments', v_appt.id,
     jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- Historial propio de citas enviadas con sesión de cliente.
create or replace function public.list_my_appointments()
returns table (
  folio text,
  tracking_code uuid,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  service_name text,
  professional_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.public_tracking_code, o.status, o.payment_status,
         o.total, s.name, s.slug, a.service_name, a.professional_name,
         a.starts_at, a.ends_at, o.created_at
    from public.operations o
    join public.appointments a on a.operation_id = o.id
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.operation_type = 'cita'
   order by a.starts_at desc
   limit 50;
$$;

-- Reprogramar (negocio): revalida horario/bloqueo/choque con lock.
create or replace function public.reschedule_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz,
  p_professional_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appt public.appointments%rowtype;
  v_op public.operations%rowtype;
  v_store public.stores%rowtype;
  v_professional public.appointment_professionals%rowtype;
  v_ends_at timestamptz;
begin
  select * into v_appt from public.appointments
   where id = p_appointment_id for update;
  if not found then
    raise exception 'La cita no existe.';
  end if;
  perform public.agenda_require_write(v_appt.store_id);
  select * into v_op from public.operations
   where id = v_appt.operation_id for update;
  if v_op.status not in ('solicitada', 'confirmada') then
    raise exception 'Solo se puede reprogramar una cita solicitada o aceptada.';
  end if;
  if p_starts_at is null or p_starts_at <= now() then
    raise exception 'Elige una fecha y hora futuras para reprogramar.';
  end if;
  select * into v_store from public.stores where id = v_appt.store_id;
  select * into v_professional from public.appointment_professionals
   where id = coalesce(p_professional_id, v_appt.professional_id)
     and store_id = v_appt.store_id and is_active;
  if not found then
    raise exception 'Ese profesional no existe o no está activo en este negocio.';
  end if;
  if v_appt.service_id is not null and not exists (
    select 1 from public.appointment_professional_services
     where professional_id = v_professional.id
       and service_id = v_appt.service_id
       and store_id = v_appt.store_id
  ) then
    raise exception 'Ese profesional no realiza este servicio en este negocio.';
  end if;
  v_ends_at := p_starts_at
    + make_interval(mins => v_appt.duration_minutes);
  perform pg_advisory_xact_lock(
    hashtextextended('agenda:' || v_professional.id::text, 0));
  if not public.agenda_within_schedule(
       v_professional.id, v_store.timezone, p_starts_at, v_ends_at) then
    raise exception 'Ese horario está fuera del horario del profesional. Elige otra hora.';
  end if;
  if public.agenda_has_clash(
       v_professional.id, p_starts_at, v_ends_at, v_op.id) then
    raise exception 'Ese horario ya está ocupado. Elige otra hora disponible.';
  end if;
  update public.appointments
     set starts_at = p_starts_at, ends_at = v_ends_at,
         professional_id = v_professional.id,
         professional_name = v_professional.name,
         branch_id = v_professional.branch_id
   where id = v_appt.id;
  insert into public.operation_history
    (store_id, operation_id, from_status, to_status, payment_status,
     note, created_by)
  values
    (v_appt.store_id, v_op.id, v_op.status, v_op.status,
     v_op.payment_status,
     'Cita reprogramada para '
       || to_char(p_starts_at at time zone v_store.timezone,
                  'DD/MM/YYYY HH24:MI')
       || ' con ' || v_professional.name || '.',
     auth.uid());
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_appt.store_id, auth.uid(), 'reschedule_appointment',
     'appointments', v_appt.id,
     jsonb_build_object('folio', v_op.folio,
                        'from', v_appt.starts_at, 'to', p_starts_at));
  return jsonb_build_object(
    'appointment_id', v_appt.id, 'operation_id', v_op.id,
    'starts_at', p_starts_at, 'ends_at', v_ends_at,
    'professional_name', v_professional.name);
end;
$$;

-- Nota privada mínima (nunca visible al cliente).
create or replace function public.update_appointment_private_note(
  p_appointment_id uuid,
  p_private_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appt public.appointments%rowtype;
begin
  select * into v_appt from public.appointments
   where id = p_appointment_id for update;
  if not found then
    raise exception 'La cita no existe.';
  end if;
  perform public.agenda_require_write(v_appt.store_id);
  if length(coalesce(p_private_note, '')) > 500 then
    raise exception 'La nota privada puede tener hasta 500 caracteres.';
  end if;
  update public.appointments
     set private_note = public.agenda_clean_text(p_private_note, 500)
   where id = v_appt.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_appt.store_id, auth.uid(), 'update_appointment_private_note',
     'appointments', v_appt.id, '{}'::jsonb);
  return jsonb_build_object('appointment_id', v_appt.id, 'saved', true);
end;
$$;

-- 8) Motor transversal extendido a citas --------------------------------------
-- Mismas RPC de pedidos; la rama cita exige agenda.write (no
-- operations.write) y acepta no_asistio / finalizada directa. Pedidos
-- conservan exactamente su comportamiento anterior.
create or replace function public.acknowledge_public_request(
  p_operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
begin
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'El pedido no existe.';
  end if;
  if v_op.channel = 'agenda_en_linea' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para atender citas de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para atender pedidos de este establecimiento.';
  end if;
  if v_op.channel not in ('marketplace', 'agenda_en_linea') then
    raise exception 'Solo los pedidos y citas de clientes tienen alarma de atención.';
  end if;
  if v_op.acknowledged_at is not null then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'acknowledged_at', v_op.acknowledged_at,
      'acknowledged_by', v_op.acknowledged_by,
      'idempotent_replay', true);
  end if;
  if v_op.status <> 'solicitada' then
    raise exception 'Esto ya no está esperando atención.';
  end if;
  update public.operations
     set acknowledged_at = now(), acknowledged_by = auth.uid()
   where id = v_op.id
   returning * into v_op;
  insert into public.operation_history
    (store_id, operation_id, from_status, to_status, payment_status, note,
     created_by)
  values
    (v_op.store_id, v_op.id, v_op.status, v_op.status, v_op.payment_status,
     case when v_op.channel = 'agenda_en_linea'
          then 'Cita atendida desde la alarma del panel.'
          else 'Pedido atendido desde la alarma del panel.' end,
     auth.uid());
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'acknowledge_public_request', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'acknowledged_at', v_op.acknowledged_at,
    'acknowledged_by', v_op.acknowledged_by,
    'idempotent_replay', false);
end;
$$;

create or replace function public.register_operation_payment(
  p_operation_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_cash_session uuid;
  v_payment_id uuid;
begin
  if p_method is null
     or p_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Elige un método de pago válido.';
  end if;
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  -- Cita: agenda.write registra su cobro. Pedido: como antes.
  if v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para registrar cobros de citas de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write')
     or not public.has_store_permission(v_op.store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar cobros de este establecimiento.';
  end if;
  if v_op.payment_status = 'pagada' then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'payment_status', 'pagada', 'total', v_op.total,
      'cash_movement', false, 'idempotent_replay', true);
  end if;
  if v_op.operation_type = 'cita' then
    if v_op.status not in ('confirmada', 'en_ejecucion', 'finalizada') then
      raise exception 'Primero acepta la cita para poder registrar su cobro.';
    end if;
  elsif v_op.status not in ('confirmada', 'en_ejecucion', 'lista', 'finalizada') then
    raise exception 'Primero acepta el pedido para poder registrar su cobro.';
  end if;
  if v_op.total <= 0 then
    raise exception 'El total debe ser mayor que cero para cobrarlo.';
  end if;

  if p_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  insert into public.payments
    (store_id, operation_id, method, amount, received_by)
  values (v_op.store_id, v_op.id, p_method, v_op.total, auth.uid())
  returning id into v_payment_id;

  if p_method = 'efectivo' then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason,
       created_by)
    values
      (v_op.store_id, v_cash_session, v_op.id, 'venta_efectivo', v_op.total,
       case when v_op.operation_type = 'cita'
            then 'Cobro en efectivo de la cita '
            else 'Cobro en efectivo del pedido ' end
         || coalesce(v_op.folio, ''),
       auth.uid());
  end if;

  update public.operations set payment_status = 'pagada' where id = v_op.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'register_operation_payment', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'method', p_method,
                                 'total', v_op.total,
                                 'cash_movement', p_method = 'efectivo'));

  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'payment_id', v_payment_id, 'payment_status', 'pagada',
    'total', v_op.total, 'method', p_method,
    'cash_movement', p_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;

create or replace function public.transition_operation(
  p_operation_id uuid,
  p_new_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_note text;
  v_customer_id uuid;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para atender citas de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para modificar operaciones.';
  end if;
  if p_new_status = 'cancelada' then
    raise exception 'Para cancelar usa cancel_operation, que revierte efectos.';
  end if;
  if v_op.operation_type = 'cita' then
    if p_new_status not in ('confirmada', 'en_ejecucion', 'finalizada',
                            'rechazada', 'vencida', 'no_asistio') then
      raise exception 'Estado no válido para una cita: %.',
        coalesce(p_new_status, '');
    end if;
  elsif p_new_status not in ('confirmada', 'en_ejecucion', 'lista',
                              'finalizada', 'rechazada', 'vencida') then
    raise exception 'Estado no válido: %.', coalesce(p_new_status, '');
  end if;
  v_note := trim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g'));
  if length(v_note) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if p_new_status = 'rechazada' and v_note = '' then
    raise exception 'Escribe el motivo del rechazo para avisarle al cliente.';
  end if;

  -- Al aceptar pedido o cita en línea entra a la cartera privada por
  -- teléfono (sin pisar el nombre de un cliente ya registrado).
  if p_new_status = 'confirmada'
     and v_op.channel in ('marketplace', 'agenda_en_linea')
     and v_op.customer_id is null
     and coalesce(v_op.customer_phone, '') ~ '^[0-9]{10}$' then
    insert into public.customers (store_id, name, phone)
    values (v_op.store_id,
            case when trim(v_op.customer_name) <> ''
                 then v_op.customer_name else 'Cliente' end,
            v_op.customer_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = v_op.store_id and phone = v_op.customer_phone
       and is_active;
  end if;

  update public.operations
     set status = p_new_status,
         customer_id = coalesce(customer_id, v_customer_id),
         acknowledged_at = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         status_reason = case
           when p_new_status in ('rechazada', 'vencida') and v_note <> ''
           then v_note else status_reason end
   where id = v_op.id;

  if v_note <> '' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, note, created_by)
    values (v_op.store_id, v_op.id, v_op.status, p_new_status,
            v_op.payment_status, v_note, auth.uid());
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'transition_operation', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'from', v_op.status,
                                 'to', p_new_status));
  return jsonb_build_object('operation_id', v_op.id, 'status', p_new_status);
end;
$$;

create or replace function public.cancel_operation(
  p_operation_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_item record;
  v_stock numeric;
  v_cash_session uuid;
  v_reason text;
  v_cash_paid boolean;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'venta' then
    if not public.has_store_permission(v_op.store_id, 'sales.cancel') then
      raise exception 'Sin permiso para cancelar ventas.';
    end if;
  elsif v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para cancelar citas de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para cancelar operaciones.';
  end if;

  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if v_op.channel in ('marketplace', 'agenda_en_linea', 'agenda_manual')
     and v_reason = '' then
    raise exception 'Escribe el motivo de la cancelación para avisarle al cliente.';
  end if;

  if v_op.status = 'cancelada' then
    return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status in ('rechazada', 'vencida', 'no_asistio') then
    raise exception 'Una operación % ya no se puede cancelar.', v_op.status;
  end if;
  if v_op.status = 'finalizada' and v_op.operation_type <> 'venta' then
    raise exception 'Esto ya terminó y no se puede cancelar.';
  end if;

  select exists (
    select 1 from public.cash_movements
     where operation_id = v_op.id and movement_type = 'venta_efectivo'
  ) into v_cash_paid;
  if v_cash_paid and v_op.payment_status = 'pagada' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal para registrar el reembolso en efectivo antes de cancelar.';
    end if;
  end if;

  if v_op.operation_type = 'venta' then
    for v_item in
      select oi.product_id, oi.quantity
        from public.operation_items oi
        join public.products p on p.id = oi.product_id
       where oi.operation_id = v_op.id and p.track_inventory
    loop
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_item.quantity
       where branch_id = v_op.branch_id and product_id = v_item.product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, v_op.id,
              'cancelacion_venta', v_item.quantity, v_stock,
              coalesce(nullif(v_reason, ''), 'Cancelación de venta'), auth.uid());
    end loop;
  end if;

  if v_op.payment_status = 'pagada' then
    update public.payments set status = 'reembolsado'
     where operation_id = v_op.id and status = 'completado';
    if v_cash_paid and v_cash_session is not null and v_op.total > 0 then
      insert into public.cash_movements
        (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
      values (v_op.store_id, v_cash_session, v_op.id, 'reembolso', v_op.total,
              coalesce(nullif(v_reason, ''), 'Reembolso por cancelación'), auth.uid());
    end if;
  end if;

  perform set_config('app.allow_sale_cancel', 'on', true);
  update public.operations
     set status = 'cancelada',
         payment_status = case when payment_status = 'pagada'
                               then 'reembolsada' else payment_status end,
         status_reason = case when v_reason <> '' then v_reason
                              else status_reason end,
         acknowledged_at = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         notes = case when v_reason <> ''
                      then notes || ' [Cancelada: ' || v_reason || ']' else notes end
   where id = v_op.id;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_op.store_id, auth.uid(), 'cancel_operation', 'operations', v_op.id,
          jsonb_build_object('folio', v_op.folio, 'reason', v_reason));

  return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- 9) Vistas públicas curadas (columnas de agenda AL FINAL) --------------------
create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open,
  s.accepts_public_requests,
  s.public_payment_methods,
  s.offers_delivery,
  s.delivery_fee,
  s.delivery_minimum,
  s.delivery_zones,
  s.offers_pickup,
  s.offers_dine_in,
  s.prep_time_minutes,
  s.contact_phone,
  s.contact_whatsapp,
  s.cover_image_url,
  s.logo_image_url,
  public.store_module_activated(s.id, 'agenda') as agenda_enabled,
  coalesce(st.accepts_online_appointments, false)
    as accepts_online_appointments,
  coalesce(st.min_notice_minutes, 60) as agenda_min_notice_minutes,
  coalesce(st.horizon_days, 30) as agenda_horizon_days,
  coalesce(st.cancel_notice_minutes, 120) as agenda_cancel_notice_minutes
from public.stores s
left join public.agenda_settings st on st.store_id = s.id
where s.is_public and s.is_active;

-- Solo servicios publicados: activo + disponible + precio > 0, tienda
-- pública con agenda activada y citas en línea encendidas.
create or replace view public.marketplace_appointment_services as
select
  svc.id,
  svc.store_id,
  svc.name,
  svc.description,
  svc.duration_minutes,
  svc.price,
  svc.image_ref,
  svc.sort_order
from public.appointment_services svc
join public.stores s on s.id = svc.store_id
join public.agenda_settings st on st.store_id = svc.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'agenda')
  and st.accepts_online_appointments
  and svc.is_active and svc.is_available and svc.price > 0;

-- Solo profesionales activos que realizan al menos un servicio publicado.
create or replace view public.marketplace_appointment_professionals as
select
  pro.id,
  pro.store_id,
  pro.branch_id,
  pro.name,
  pro.sort_order,
  coalesce((
    select array_agg(rel.service_id order by svc.sort_order, svc.name)
      from public.appointment_professional_services rel
      join public.appointment_services svc
        on svc.id = rel.service_id and svc.store_id = rel.store_id
     where rel.professional_id = pro.id
       and rel.store_id = pro.store_id
       and svc.is_active and svc.is_available and svc.price > 0
  ), '{}'::uuid[]) as service_ids
from public.appointment_professionals pro
join public.stores s on s.id = pro.store_id
join public.agenda_settings st on st.store_id = pro.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'agenda')
  and st.accepts_online_appointments
  and pro.is_active
  and exists (
    select 1
      from public.appointment_professional_services rel
      join public.appointment_services svc
        on svc.id = rel.service_id and svc.store_id = rel.store_id
     where rel.professional_id = pro.id
       and rel.store_id = pro.store_id
       and svc.is_active and svc.is_available and svc.price > 0
  );

revoke all on public.marketplace_stores,
  public.marketplace_appointment_services,
  public.marketplace_appointment_professionals from public;
grant select on public.marketplace_stores,
  public.marketplace_appointment_services,
  public.marketplace_appointment_professionals to anon, authenticated;

comment on view public.marketplace_appointment_services is
  'Servicios agendables publicados (Bloque E): solo activo+disponible+precio>0 de tienda pública con citas en línea. Sin datos de clientes.';
comment on view public.marketplace_appointment_professionals is
  'Profesionales publicados con los servicios que realizan (Bloque E). Sin horarios crudos ni datos de clientes.';

-- 10) Foto de servicio en store-media (tipo «servicios») -----------------------
-- Subir/borrar: agenda.config de ESA tienda. Leer (miembro): agenda.read.
-- Pública solo si está referenciada por un servicio publicado de tienda
-- pública con citas en línea. Comprobantes siguen privados (017).
create or replace function public.store_media_is_public(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.stores s
    where s.id = public.store_media_store_id(p_name)
      and s.is_public and s.is_active
      and (
        s.cover_image_url = 'storage://store-media/' || p_name
        or s.logo_image_url = 'storage://store-media/' || p_name
        or exists (
          select 1 from public.products p
          where p.store_id = s.id and p.is_active
            and p.image_url = 'storage://store-media/' || p_name
        )
        or exists (
          select 1 from public.categories c
          where c.store_id = s.id and c.is_active
            and c.image_url = 'storage://store-media/' || p_name
        )
        or exists (
          select 1
            from public.appointment_services svc
            join public.agenda_settings st on st.store_id = svc.store_id
           where svc.store_id = s.id
             and svc.is_active and svc.is_available and svc.price > 0
             and st.accepts_online_appointments
             and public.store_module_activated(s.id, 'agenda')
             and svc.image_ref = 'storage://store-media/' || p_name
        )
      )
  );
$$;

create or replace function public.store_media_can_write(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case split_part(coalesce(p_name, ''), '/', 2)
    when 'portada' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'logo' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'productos' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'categorias' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'comprobantes' then public.has_store_permission(
      public.store_media_store_id(p_name), 'expenses.write')
    when 'servicios' then public.has_store_permission(
      public.store_media_store_id(p_name), 'agenda.config')
    else false
  end
  and split_part(coalesce(p_name, ''), '/', 3) <> ''
  and p_name !~ '\.\.';
$$;

create or replace function public.store_media_can_read_member(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(coalesce(p_name, ''), '/', 2) = 'comprobantes'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'expenses.read')
    when split_part(coalesce(p_name, ''), '/', 2) = 'servicios'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'agenda.read')
    else public.has_store_permission(
        public.store_media_store_id(p_name), 'products.read')
      or public.has_store_permission(
        public.store_media_store_id(p_name), 'settings.write')
  end;
$$;

-- Ningún producto/categoría/portada/servicio puede referenciar un
-- comprobante privado (eso lo volvería público).
create or replace function public.guard_store_media_ref()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_refs text[];
  v_ref text;
begin
  if tg_table_name = 'stores' then
    v_store_id := new.id;
    v_refs := array[new.cover_image_url, new.logo_image_url];
  elsif tg_table_name = 'appointment_services' then
    v_store_id := new.store_id;
    v_refs := array[new.image_ref];
  else
    v_store_id := new.store_id;
    v_refs := array[new.image_url];
  end if;
  foreach v_ref in array v_refs loop
    if v_ref like 'storage://%'
       and v_ref not like 'storage://store-media/' || v_store_id || '/%' then
      raise exception 'La foto no pertenece a este establecimiento.';
    end if;
    if v_ref like 'storage://store-media/%/comprobantes/%' then
      raise exception 'Un comprobante privado no puede usarse como foto pública.';
    end if;
  end loop;
  return new;
end;
$$;

-- 11) Grants mínimos de RPC ----------------------------------------------------
revoke execute on function public.save_appointment_service(
  uuid, uuid, text, text, integer, numeric, text, boolean, boolean, integer)
  from public, anon;
revoke execute on function public.save_appointment_professional(
  uuid, uuid, uuid, text, uuid[], boolean, integer) from public, anon;
revoke execute on function public.save_appointment_schedule(
  uuid, uuid, jsonb) from public, anon;
revoke execute on function public.save_appointment_block(
  uuid, uuid, uuid, timestamptz, timestamptz, text) from public, anon;
revoke execute on function public.delete_appointment_block(uuid, uuid)
  from public, anon;
revoke execute on function public.save_agenda_settings(
  uuid, boolean, integer, integer, integer) from public, anon;
revoke execute on function public.apply_agenda_template(uuid, text)
  from public, anon;
revoke execute on function public.create_manual_appointment(
  uuid, uuid, uuid, uuid, timestamptz, text, text, text, text, text)
  from public, anon;
revoke execute on function public.reschedule_appointment(
  uuid, timestamptz, uuid) from public, anon;
revoke execute on function public.update_appointment_private_note(
  uuid, text) from public, anon;
revoke execute on function public.list_my_appointments()
  from public, anon;

grant execute on function public.save_appointment_service(
  uuid, uuid, text, text, integer, numeric, text, boolean, boolean, integer)
  to authenticated;
grant execute on function public.save_appointment_professional(
  uuid, uuid, uuid, text, uuid[], boolean, integer) to authenticated;
grant execute on function public.save_appointment_schedule(
  uuid, uuid, jsonb) to authenticated;
grant execute on function public.save_appointment_block(
  uuid, uuid, uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.delete_appointment_block(uuid, uuid)
  to authenticated;
grant execute on function public.save_agenda_settings(
  uuid, boolean, integer, integer, integer) to authenticated;
grant execute on function public.apply_agenda_template(uuid, text)
  to authenticated;
grant execute on function public.create_manual_appointment(
  uuid, uuid, uuid, uuid, timestamptz, text, text, text, text, text)
  to authenticated;
grant execute on function public.reschedule_appointment(
  uuid, timestamptz, uuid) to authenticated;
grant execute on function public.update_appointment_private_note(
  uuid, text) to authenticated;
grant execute on function public.list_my_appointments()
  to authenticated;

-- Públicas: disponibilidad, crear, consultar y cancelar la propia cita.
revoke execute on function public.create_public_appointment(
  text, uuid, uuid, timestamptz, text, text, text, text, text)
  from public;
revoke execute on function public.get_public_appointment_availability(
  text, uuid, uuid, date) from public;
revoke execute on function public.get_public_appointment_status(uuid)
  from public;
revoke execute on function public.cancel_public_appointment(uuid, text)
  from public;
grant execute on function public.create_public_appointment(
  text, uuid, uuid, timestamptz, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_appointment_availability(
  text, uuid, uuid, date) to anon, authenticated;
grant execute on function public.get_public_appointment_status(uuid)
  to anon, authenticated;
grant execute on function public.cancel_public_appointment(uuid, text)
  to anon, authenticated;

comment on function public.create_public_appointment(
  text, uuid, uuid, timestamptz, text, text, text, text, text) is
  'Cita en línea del cliente (Bloque E): valida tienda pública, agenda activada, anticipación/horizonte, servicio/profesional, horario, bloqueos y traslapes con lock por profesional; precio desde la base; sin pago en línea.';
comment on function public.get_public_appointment_availability(
  text, uuid, uuid, date) is
  'Horas libres reales de un día según horario/duración/citas/bloqueos (Bloque E). Sin nombres ni teléfonos de otros clientes.';
comment on function public.cancel_public_appointment(uuid, text) is
  'El cliente cancela su cita por código: solicitada siempre; aceptada solo con la anticipación configurada por el negocio.';
comment on function public.create_manual_appointment(
  uuid, uuid, uuid, uuid, timestamptz, text, text, text, text, text) is
  'Cita manual del negocio (teléfono/presencial): nace aceptada y valida horario, bloqueos y choques igual que la cita en línea.';

-- store_module_activated solo dice si un módulo está activado (ya visible
-- en marketplace_stores.agenda_enabled); anon lo necesita dentro de las
-- RPC públicas de disponibilidad/cita y de store_media_is_public.
revoke execute on function public.store_module_activated(uuid, text)
  from public;
grant execute on function public.store_module_activated(uuid, text)
  to anon, authenticated;

-- ===== supabase/migrations/20261229002000_alojamiento_eventos.sql =====
-- APP RESTAURANTE — Bloque F: alojamiento y eventos (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el coordinador.
--
-- Decisiones (mismo patrón del Bloque E, docs/AGENDA_CITAS.md):
-- * Modelo propio conectado al motor transversal: cada reservación es una
--   fila lodging_reservations enlazada 1 a 1 con una operations de tipo
--   'reservacion' (folio RES-…) y cada compra de boletos una fila
--   event_orders enlazada 1 a 1 con una operations de tipo 'boleto'
--   (folio BOL-…). Folio, idempotencia, código de seguimiento, cliente,
--   historial, auditoría, alarma, cobro y caja se reutilizan; no se
--   duplica ningún sistema de pagos.
-- * Unidades y boletos NO son productos: nunca aparecen como comida ni
--   entran a un carrito. Snapshot nombre/precio en operation_items con
--   product_id null (noches × tarifa; boletos por tipo).
-- * Anti-sobreventa transaccional en servidor: lock de la unidad/sesión
--   + revalidación de ocupación/cupo dentro de la misma transacción.
--   Unidades idénticas respetan su cantidad por noche y los bloqueos de
--   mantenimiento cuentan. En eventos se respeta la capacidad total de
--   la sesión Y el cupo por tipo de boleto por sesión. Lo que ve el
--   cliente nunca es la verdad.
-- * Sin pasarela ni datos de tarjeta: método habilitado del negocio y
--   anticipo/cobro/saldo registrados administrativamente con
--   register_operation_partial_payment (efectivo exige caja abierta y
--   genera movimiento; tarjeta/transferencia sin movimiento; idempotente
--   por clave). El eje de pago suma 'parcial'; el saldo siempre visible.
--   Cancelar con cobro revierte caja por lo realmente cobrado en efectivo.
-- * Cancelación del cliente (regla documentada): solicitada siempre;
--   aceptada solo con la anticipación configurada (horas antes de la
--   entrada/sesión); con cobro registrado contacta al negocio.
-- * Acceso a eventos por código de boleto o folio: marca la entrada una
--   sola vez; el segundo intento avisa que ya entró (sin duplicar).
-- * anon sin tablas base: solo vistas públicas curadas y RPC de
--   disponibilidad mínima, crear, consultar y cancelar lo propio por
--   código. Nunca nombres ni teléfonos de otros clientes.
-- * Superadministrador sin acceso a reservaciones/boletos ajenos: ningún
--   bypass de plataforma en políticas ni RPC (has_store_permission exige
--   membresía en ESTA tienda desde la migración 016).
-- * Reglas seguras por defecto: reservaciones/boletos en línea APAGADOS
--   hasta que el dueño configure tarifas/precios y los encienda.
--   Plantillas en $0/no disponibles: nada se inventa como real.

-- 1) Tipo 'boleto', pago 'parcial' y guarda de transiciones por tipo -------
do $$
declare
  v_con record;
begin
  for v_con in
    select conname, pg_get_constraintdef(oid) as def
      from pg_constraint
     where conrelid = 'public.operations'::regclass and contype = 'c'
  loop
    if v_con.def like '%operation_type%'
       and v_con.def like '%reservacion%'
       and v_con.def not like '%boleto%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
    if v_con.def like '%payment_status%'
       and v_con.def like '%pendiente%'
       and v_con.def not like '%parcial%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
  end loop;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_operation_type_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_operation_type_check
      check (operation_type in ('venta', 'pedido', 'reservacion', 'cita',
                                'compra', 'boleto'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_payment_status_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_payment_status_check
      check (payment_status in ('pendiente', 'parcial', 'pagada',
                                'reembolsada'));
  end if;
end $$;

-- Idempotencia de cobros parciales (anticipo/saldo): reintentar el mismo
-- envío no duplica el cobro ni el movimiento de caja.
alter table public.payments
  add column if not exists idempotency_key text
    check (idempotency_key is null
           or (length(idempotency_key) between 8 and 128
               and idempotency_key ~ '^[A-Za-z0-9._-]+$'));
create unique index if not exists payments_idempotency_idx
  on public.payments (store_id, idempotency_key)
  where idempotency_key is not null;

-- Pedidos pasan por «lista» y nunca no_asistio; citas y reservaciones
-- terminan directo desde en_ejecucion (check-out) y pueden no_asistio;
-- boletos además pueden finalizar desde confirmada (sesión terminada).
create or replace function public.guard_operation_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if old.status = 'finalizada' and new.status = 'cancelada'
       and old.operation_type = 'venta'
       and coalesce(current_setting('app.allow_sale_cancel', true), '') = 'on' then
      null; -- excepción controlada de cancel_operation (venta POS)
    elsif old.operation_type in ('cita', 'reservacion') then
      if not (
        (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
        (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida', 'no_asistio')) or
        (old.status = 'en_ejecucion' and new.status in ('finalizada', 'cancelada'))
      ) then
        raise exception 'Transición inválida para %: % → %.',
          case when old.operation_type = 'cita' then 'una cita'
               else 'una reservación' end, old.status, new.status;
      end if;
    elsif old.operation_type = 'boleto' then
      if not (
        (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
        (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'finalizada', 'cancelada', 'vencida', 'no_asistio')) or
        (old.status = 'en_ejecucion' and new.status in ('finalizada', 'cancelada'))
      ) then
        raise exception 'Transición inválida para boletos: % → %.',
          old.status, new.status;
      end if;
    elsif not (
      (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
      (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida')) or
      (old.status = 'en_ejecucion' and new.status in ('lista', 'cancelada')) or
      (old.status = 'lista'        and new.status in ('finalizada', 'cancelada'))
    ) then
      raise exception 'Transición inválida: % → %.', old.status, new.status;
    end if;
  end if;
  if new.store_id is distinct from old.store_id then
    raise exception 'Una operación no puede cambiar de establecimiento.';
  end if;
  if new.acknowledged_at is distinct from old.acknowledged_at
     or new.acknowledged_by is distinct from old.acknowledged_by then
    if old.acknowledged_at is not null
       or new.acknowledged_by is distinct from auth.uid()
       or new.acknowledged_at is null
       or new.acknowledged_at < now() - interval '5 minutes'
       or new.acknowledged_at > now() + interval '1 minute' then
      raise exception 'La atención solo la registra quien atiende, una sola vez.';
    end if;
  end if;
  return new;
end;
$$;

create index if not exists operations_unacknowledged_bookings_idx
  on public.operations (store_id, created_at)
  where channel in ('alojamiento_en_linea', 'eventos_en_linea')
    and status = 'solicitada' and acknowledged_at is null;

-- 2) Módulos, permisos y giros ---------------------------------------------
insert into public.modules (key, name, description, sector) values
  ('alojamiento', 'Alojamiento',
   'Habitaciones, cabañas, tarifas, reservaciones y ocupación',
   'alojamiento'),
  ('eventos', 'Eventos y entretenimiento',
   'Eventos, sesiones, boletos, cupo y control de acceso',
   'entretenimiento')
on conflict (key) do update
  set name = excluded.name, description = excluded.description,
      sector = excluded.sector;

insert into public.plan_modules (plan_id, module_key) values
  ('negocio', 'alojamiento'), ('negocio', 'eventos'),
  ('pro', 'alojamiento'), ('pro', 'eventos')
on conflict do nothing;

insert into public.permissions (key, description, module_key) values
  ('lodging.read',   'Ver unidades, reservaciones y ocupación', 'alojamiento'),
  ('lodging.write',  'Atender reservaciones: aceptar, check-in/out y cobrar', 'alojamiento'),
  ('lodging.config', 'Configurar unidades, bloqueos y reglas de alojamiento', 'alojamiento'),
  ('events.read',    'Ver eventos, sesiones, boletos y asistentes', 'eventos'),
  ('events.write',   'Vender boletos, validar acceso y cobrar', 'eventos'),
  ('events.config',  'Configurar eventos, sesiones, boletos y reglas', 'eventos')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission_key) values
  ('owner', 'lodging.read'), ('owner', 'lodging.write'),
  ('owner', 'lodging.config'),
  ('owner', 'events.read'), ('owner', 'events.write'),
  ('owner', 'events.config'),
  ('admin', 'lodging.read'), ('admin', 'lodging.write'),
  ('admin', 'lodging.config'),
  ('admin', 'events.read'), ('admin', 'events.write'),
  ('admin', 'events.config'),
  -- Staff/recepción opera a diario; configurar es owner/admin o concesión.
  ('staff', 'lodging.read'), ('staff', 'lodging.write'),
  ('staff', 'events.read'), ('staff', 'events.write')
on conflict do nothing;

insert into public.profile_permissions (profile_key, permission_key) values
  ('recepcion', 'lodging.read'), ('recepcion', 'lodging.write'),
  ('recepcion', 'events.read'), ('recepcion', 'events.write'),
  ('recepcion', 'customers.read'), ('recepcion', 'customers.write')
on conflict do nothing;

-- Giro entretenimiento nace con Eventos (antes agenda); hotel/cabañas ya
-- nacían con Alojamiento. Al aceptar un negocio se activan según giro.
update public.business_sectors
   set module_keys = array['eventos']
 where key = 'entretenimiento';
update public.business_sectors
   set module_keys = array['alojamiento']
 where key in ('hotel', 'cabanas');

-- Tiendas existentes que corresponda: módulo contratado y activado.
-- (La venta en línea sigue apagada hasta que el dueño la encienda.)
insert into public.store_modules (store_id, module_key, contracted, activated)
select s.id, 'alojamiento', true, true
  from public.stores s
 where lower(s.sector) in ('hotel', 'cabanas')
on conflict (store_id, module_key)
  do update set contracted = true, activated = true;
insert into public.store_modules (store_id, module_key, contracted, activated)
select s.id, 'eventos', true, true
  from public.stores s
 where lower(s.sector) = 'entretenimiento'
on conflict (store_id, module_key)
  do update set contracted = true, activated = true;

-- 3) Tablas de alojamiento --------------------------------------------------
create table public.lodging_units (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null,
  branch_id       uuid not null,
  name            text not null
                    check (length(trim(name)) between 1 and 120),
  description     text not null default ''
                    check (length(description) <= 500),
  capacity_guests integer not null default 2
                    check (capacity_guests between 1 and 100),
  nightly_rate    numeric(12,2) not null default 0
                    check (nightly_rate >= 0 and nightly_rate <= 100000),
  -- Cuántas unidades idénticas hay de este tipo.
  quantity        integer not null default 1
                    check (quantity between 1 and 500),
  image_ref       text check (image_ref is null
                              or length(image_ref) <= 2048),
  is_available    boolean not null default false,
  is_active       boolean not null default true,
  sort_order      integer not null default 99,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, store_id),
  check (not is_available or nightly_rate > 0),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade
);
create index lodging_units_store_idx
  on public.lodging_units (store_id, sort_order, name);

create table public.lodging_settings (
  id                    uuid not null default gen_random_uuid() unique,
  store_id              uuid primary key
                          references public.stores (id) on delete cascade,
  accepts_online        boolean not null default false,
  checkin_time          time not null default '15:00',
  checkout_time         time not null default '12:00',
  min_nights            integer not null default 1
                          check (min_nights between 1 and 90),
  max_nights            integer not null default 30
                          check (max_nights between 1 and 365),
  min_notice_days       integer not null default 0
                          check (min_notice_days between 0 and 365),
  horizon_days          integer not null default 180
                          check (horizon_days between 1 and 730),
  cancel_notice_hours   integer not null default 48
                          check (cancel_notice_hours between 0 and 8760),
  deposit_type          text not null default 'ninguno'
                          check (deposit_type in ('ninguno', 'porcentaje',
                                                  'monto')),
  deposit_value         numeric(12,2) not null default 0
                          check (deposit_value >= 0
                                 and deposit_value <= 100000),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (max_nights >= min_nights),
  check (deposit_type <> 'porcentaje' or deposit_value <= 100)
);

create table public.lodging_blocks (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null,
  unit_id    uuid not null,
  -- Fechas inclusivas: bloquea las noches de starts_on a ends_on.
  starts_on  date not null,
  ends_on    date not null,
  quantity   integer not null default 1
               check (quantity between 1 and 500),
  reason     text not null default '' check (length(reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  check (ends_on >= starts_on),
  check (ends_on - starts_on <= 366),
  foreign key (unit_id, store_id)
    references public.lodging_units (id, store_id) on delete cascade
);
create index lodging_blocks_unit_idx
  on public.lodging_blocks (unit_id, starts_on);
create index lodging_blocks_store_idx
  on public.lodging_blocks (store_id);

create table public.lodging_reservations (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null,
  branch_id     uuid not null,
  operation_id  uuid not null unique,
  unit_id       uuid,
  unit_name     text not null,
  -- Salida exclusiva: noches = check_out − check_in.
  check_in      date not null,
  check_out     date not null,
  nights        integer not null check (nights between 1 and 365),
  guests        integer not null check (guests between 1 and 100),
  nightly_rate  numeric(12,2) not null check (nightly_rate > 0),
  deposit_due   numeric(12,2) not null default 0
                  check (deposit_due >= 0),
  customer_note text not null default ''
                  check (length(customer_note) <= 300),
  private_note  text not null default ''
                  check (length(private_note) <= 500),
  channel       text not null
                  check (channel in ('alojamiento_en_linea',
                                     'alojamiento_manual')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, store_id),
  check (check_out > check_in),
  check (nights = check_out - check_in),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (unit_id, store_id)
    references public.lodging_units (id, store_id) on delete set null
);
create index lodging_reservations_store_dates_idx
  on public.lodging_reservations (store_id, check_in, check_out);
create index lodging_reservations_unit_dates_idx
  on public.lodging_reservations (unit_id, check_in, check_out);

-- 4) Tablas de eventos -------------------------------------------------------
create table public.events (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  branch_id    uuid not null,
  name         text not null check (length(trim(name)) between 1 and 160),
  description  text not null default ''
                 check (length(description) <= 1000),
  venue        text not null default '' check (length(venue) <= 200),
  image_ref    text check (image_ref is null
                           or length(image_ref) <= 2048),
  is_available boolean not null default false,
  is_active    boolean not null default true,
  sort_order   integer not null default 99,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, store_id),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade
);
create index events_store_idx
  on public.events (store_id, sort_order, name);

create table public.event_sessions (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  event_id       uuid not null,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  capacity_total integer not null
                   check (capacity_total between 1 and 100000),
  is_available   boolean not null default false,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, store_id),
  check (ends_at > starts_at),
  foreign key (event_id, store_id)
    references public.events (id, store_id) on delete cascade
);
create index event_sessions_event_idx
  on public.event_sessions (event_id, starts_at);
create index event_sessions_store_idx
  on public.event_sessions (store_id, starts_at);

create table public.event_ticket_types (
  id                uuid primary key default gen_random_uuid(),
  store_id          uuid not null,
  event_id          uuid not null,
  name              text not null
                      check (length(trim(name)) between 1 and 120),
  price             numeric(12,2) not null default 0
                      check (price >= 0 and price <= 100000),
  -- Cupo de este tipo en CADA sesión del evento.
  quota_per_session integer not null default 100
                      check (quota_per_session between 1 and 100000),
  is_available      boolean not null default false,
  is_active         boolean not null default true,
  sort_order        integer not null default 99,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, store_id),
  check (not is_available or price > 0),
  foreign key (event_id, store_id)
    references public.events (id, store_id) on delete cascade
);
create index event_ticket_types_event_idx
  on public.event_ticket_types (event_id, sort_order, name);
create index event_ticket_types_store_idx
  on public.event_ticket_types (store_id);

create table public.event_settings (
  id                  uuid not null default gen_random_uuid() unique,
  store_id            uuid primary key
                        references public.stores (id) on delete cascade,
  accepts_online      boolean not null default false,
  min_notice_hours    integer not null default 0
                        check (min_notice_hours between 0 and 8760),
  horizon_days        integer not null default 180
                        check (horizon_days between 1 and 730),
  cancel_notice_hours integer not null default 24
                        check (cancel_notice_hours between 0 and 8760),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.event_orders (
  id                uuid primary key default gen_random_uuid(),
  store_id          uuid not null,
  branch_id         uuid not null,
  operation_id      uuid not null unique,
  event_id          uuid,
  session_id        uuid,
  event_name        text not null,
  venue             text not null default '',
  session_starts_at timestamptz not null,
  session_ends_at   timestamptz not null,
  customer_note     text not null default ''
                      check (length(customer_note) <= 300),
  private_note      text not null default ''
                      check (length(private_note) <= 500),
  channel           text not null
                      check (channel in ('eventos_en_linea',
                                         'eventos_manual')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, store_id),
  check (session_ends_at > session_starts_at),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (event_id, store_id)
    references public.events (id, store_id) on delete set null,
  foreign key (session_id, store_id)
    references public.event_sessions (id, store_id) on delete set null
);
create index event_orders_store_session_idx
  on public.event_orders (store_id, session_id);
create index event_orders_session_idx
  on public.event_orders (session_id);

create table public.event_tickets (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  order_id       uuid not null,
  operation_id   uuid not null,
  ticket_type_id uuid,
  type_name      text not null,
  price          numeric(12,2) not null check (price > 0),
  access_code    uuid not null unique default gen_random_uuid(),
  entered_at     timestamptz,
  entered_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (id, store_id),
  foreign key (order_id, store_id)
    references public.event_orders (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (ticket_type_id, store_id)
    references public.event_ticket_types (id, store_id)
    on delete set null
);
create index event_tickets_order_idx
  on public.event_tickets (order_id);
create index event_tickets_store_idx
  on public.event_tickets (store_id);

comment on table public.lodging_units is
  'Unidades de alojamiento del negocio (Bloque F). Modelo propio: nunca son productos ni entran a un carrito. Disponible exige tarifa > 0; quantity = unidades idénticas.';
comment on table public.lodging_reservations is
  'Detalle de alojamiento de una operations tipo reservacion (1 a 1). Salida exclusiva. private_note nunca se muestra al cliente.';
comment on table public.events is
  'Eventos del negocio (Bloque F). Sesiones con capacidad y tipos de boleto con cupo por sesión; nunca son productos.';
comment on table public.event_tickets is
  'Boleto individual con código de acceso propio (Bloque F). entered_at se marca una sola vez al validar el acceso.';
comment on column public.operations.payment_status is
  'Eje de pago: pendiente, parcial (anticipo registrado con saldo), pagada o reembolsada.';

create trigger lodging_units_set_updated_at
  before update on public.lodging_units
  for each row execute function public.set_updated_at();
create trigger lodging_settings_set_updated_at
  before update on public.lodging_settings
  for each row execute function public.set_updated_at();
create trigger lodging_blocks_set_updated_at
  before update on public.lodging_blocks
  for each row execute function public.set_updated_at();
create trigger lodging_reservations_set_updated_at
  before update on public.lodging_reservations
  for each row execute function public.set_updated_at();
create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();
create trigger event_sessions_set_updated_at
  before update on public.event_sessions
  for each row execute function public.set_updated_at();
create trigger event_ticket_types_set_updated_at
  before update on public.event_ticket_types
  for each row execute function public.set_updated_at();
create trigger event_settings_set_updated_at
  before update on public.event_settings
  for each row execute function public.set_updated_at();
create trigger event_orders_set_updated_at
  before update on public.event_orders
  for each row execute function public.set_updated_at();

create trigger lodging_units_audit
  after insert or update or delete on public.lodging_units
  for each row execute function public.log_audit();
create trigger lodging_settings_audit
  after insert or update or delete on public.lodging_settings
  for each row execute function public.log_audit();
create trigger events_audit
  after insert or update or delete on public.events
  for each row execute function public.log_audit();
create trigger event_sessions_audit
  after insert or update or delete on public.event_sessions
  for each row execute function public.log_audit();
create trigger event_ticket_types_audit
  after insert or update or delete on public.event_ticket_types
  for each row execute function public.log_audit();
create trigger event_settings_audit
  after insert or update or delete on public.event_settings
  for each row execute function public.log_audit();

-- Foto de unidad/evento: misma guarda anti-referencia cruzada de la 014/019.
drop trigger if exists lodging_units_media_ref_guard
  on public.lodging_units;
create trigger lodging_units_media_ref_guard
  before insert or update of image_ref on public.lodging_units
  for each row execute function public.guard_store_media_ref();
drop trigger if exists events_media_ref_guard on public.events;
create trigger events_media_ref_guard
  before insert or update of image_ref on public.events
  for each row execute function public.guard_store_media_ref();

-- 5) RLS deny-by-default: lectura interna con permiso del módulo;
--    escritura solo por RPC validadas (sin políticas de escritura). ------
alter table public.lodging_units enable row level security;
alter table public.lodging_settings enable row level security;
alter table public.lodging_blocks enable row level security;
alter table public.lodging_reservations enable row level security;
alter table public.events enable row level security;
alter table public.event_sessions enable row level security;
alter table public.event_ticket_types enable row level security;
alter table public.event_settings enable row level security;
alter table public.event_orders enable row level security;
alter table public.event_tickets enable row level security;

drop policy if exists lodging_units_select on public.lodging_units;
create policy lodging_units_select on public.lodging_units
  for select to authenticated
  using (public.has_store_permission(store_id, 'lodging.read'));
drop policy if exists lodging_settings_select on public.lodging_settings;
create policy lodging_settings_select on public.lodging_settings
  for select to authenticated
  using (public.has_store_permission(store_id, 'lodging.read'));
drop policy if exists lodging_blocks_select on public.lodging_blocks;
create policy lodging_blocks_select on public.lodging_blocks
  for select to authenticated
  using (public.has_store_permission(store_id, 'lodging.read'));
drop policy if exists lodging_reservations_select
  on public.lodging_reservations;
create policy lodging_reservations_select on public.lodging_reservations
  for select to authenticated
  using (public.has_store_permission(store_id, 'lodging.read'));
drop policy if exists events_select on public.events;
create policy events_select on public.events
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read'));
drop policy if exists event_sessions_select on public.event_sessions;
create policy event_sessions_select on public.event_sessions
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read'));
drop policy if exists event_ticket_types_select
  on public.event_ticket_types;
create policy event_ticket_types_select on public.event_ticket_types
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read'));
drop policy if exists event_settings_select on public.event_settings;
create policy event_settings_select on public.event_settings
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read'));
drop policy if exists event_orders_select on public.event_orders;
create policy event_orders_select on public.event_orders
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read'));
drop policy if exists event_tickets_select on public.event_tickets;
create policy event_tickets_select on public.event_tickets
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read'));

-- Recepción (lodging/events.read sin operations.read) lee SOLO las
-- operaciones, líneas, historial y pagos de su tipo; pedidos y citas
-- siguen cerrados para ese permiso.
drop policy if exists operations_lodging_select on public.operations;
create policy operations_lodging_select on public.operations
  for select to authenticated
  using (operation_type = 'reservacion'
         and public.has_store_permission(store_id, 'lodging.read'));
drop policy if exists operations_events_select on public.operations;
create policy operations_events_select on public.operations
  for select to authenticated
  using (operation_type = 'boleto'
         and public.has_store_permission(store_id, 'events.read'));
drop policy if exists operation_items_lodging_select
  on public.operation_items;
create policy operation_items_lodging_select on public.operation_items
  for select to authenticated
  using (public.has_store_permission(store_id, 'lodging.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_items.operation_id
              and o.store_id = operation_items.store_id
              and o.operation_type = 'reservacion'));
drop policy if exists operation_items_events_select
  on public.operation_items;
create policy operation_items_events_select on public.operation_items
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_items.operation_id
              and o.store_id = operation_items.store_id
              and o.operation_type = 'boleto'));
drop policy if exists operation_history_lodging_select
  on public.operation_history;
create policy operation_history_lodging_select
  on public.operation_history
  for select to authenticated
  using (public.has_store_permission(store_id, 'lodging.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_history.operation_id
              and o.store_id = operation_history.store_id
              and o.operation_type = 'reservacion'));
drop policy if exists operation_history_events_select
  on public.operation_history;
create policy operation_history_events_select
  on public.operation_history
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_history.operation_id
              and o.store_id = operation_history.store_id
              and o.operation_type = 'boleto'));
drop policy if exists payments_lodging_select on public.payments;
create policy payments_lodging_select on public.payments
  for select to authenticated
  using (public.has_store_permission(store_id, 'lodging.read')
         and exists (
           select 1 from public.operations o
            where o.id = payments.operation_id
              and o.store_id = payments.store_id
              and o.operation_type = 'reservacion'));
drop policy if exists payments_events_select on public.payments;
create policy payments_events_select on public.payments
  for select to authenticated
  using (public.has_store_permission(store_id, 'events.read')
         and exists (
           select 1 from public.operations o
            where o.id = payments.operation_id
              and o.store_id = payments.store_id
              and o.operation_type = 'boleto'));

revoke all on public.lodging_units, public.lodging_settings,
  public.lodging_blocks, public.lodging_reservations,
  public.events, public.event_sessions, public.event_ticket_types,
  public.event_settings, public.event_orders, public.event_tickets
from public, anon;
grant select on public.lodging_units, public.lodging_settings,
  public.lodging_blocks, public.lodging_reservations,
  public.events, public.event_sessions, public.event_ticket_types,
  public.event_settings, public.event_orders, public.event_tickets
to authenticated;

-- 6) Helpers internos (sin grant a anon/authenticated) ----------------------
-- Texto/teléfono reutilizan los helpers del Bloque E (misma normalización).
create or replace function public.lodging_require_config(p_store_id uuid)
returns void language plpgsql stable security definer
set search_path = '' as $$
begin
  if not public.has_store_permission(p_store_id, 'lodging.config') then
    raise exception 'Sin permiso para configurar el alojamiento de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'alojamiento') then
    raise exception 'El módulo Alojamiento no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

create or replace function public.lodging_require_write(p_store_id uuid)
returns void language plpgsql stable security definer
set search_path = '' as $$
begin
  if not public.has_store_permission(p_store_id, 'lodging.write') then
    raise exception 'Sin permiso para atender reservaciones de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'alojamiento') then
    raise exception 'El módulo Alojamiento no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

create or replace function public.events_require_config(p_store_id uuid)
returns void language plpgsql stable security definer
set search_path = '' as $$
begin
  if not public.has_store_permission(p_store_id, 'events.config') then
    raise exception 'Sin permiso para configurar eventos de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'eventos') then
    raise exception 'El módulo Eventos no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

create or replace function public.events_require_write(p_store_id uuid)
returns void language plpgsql stable security definer
set search_path = '' as $$
begin
  if not public.has_store_permission(p_store_id, 'events.write') then
    raise exception 'Sin permiso para vender boletos de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'eventos') then
    raise exception 'El módulo Eventos no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

-- Ocupación máxima de una noche en [check_in, check_out): reservaciones
-- vivas (solicitada/confirmada/en curso) + bloqueos cuentan.
create or replace function public.lodging_max_occupied(
  p_unit_id uuid, p_check_in date, p_check_out date,
  p_exclude_operation_id uuid default null,
  p_exclude_block_id uuid default null
)
returns integer language sql stable security definer
set search_path = '' as $$
  select coalesce(max(occupied), 0)::integer from (
    select (
      (select count(*) from public.lodging_reservations r
         join public.operations o on o.id = r.operation_id
        where r.unit_id = p_unit_id
          and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
          and (p_exclude_operation_id is null
               or r.operation_id <> p_exclude_operation_id)
          and r.check_in <= night and night < r.check_out)
      + (select coalesce(sum(b.quantity), 0)
           from public.lodging_blocks b
          where b.unit_id = p_unit_id
            and (p_exclude_block_id is null or b.id <> p_exclude_block_id)
            and b.starts_on <= night and night <= b.ends_on)
    ) as occupied
    from generate_series(p_check_in, p_check_out - 1,
                         interval '1 day') as night
  ) nights;
$$;

create or replace function public.lodging_deposit_due(
  p_total numeric, p_deposit_type text, p_deposit_value numeric
)
returns numeric language sql immutable set search_path = '' as $$
  select case p_deposit_type
    when 'porcentaje' then
      round(p_total * least(100, greatest(0, p_deposit_value)) / 100, 2)
    when 'monto' then least(p_total, greatest(0, p_deposit_value))
    else 0
  end;
$$;

-- Boletos vendidos (operaciones vivas) de una sesión, total o por tipo.
create or replace function public.event_sold_count(
  p_session_id uuid, p_ticket_type_id uuid default null
)
returns integer language sql stable security definer
set search_path = '' as $$
  select count(*)::integer
    from public.event_tickets t
    join public.event_orders eo on eo.id = t.order_id
    join public.operations o on o.id = eo.operation_id
   where eo.session_id = p_session_id
     and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
     and (p_ticket_type_id is null
          or t.ticket_type_id = p_ticket_type_id);
$$;

-- Cobros completados de una operación (para saldo/anticipo).
create or replace function public.operation_paid_amount(
  p_operation_id uuid
)
returns numeric language sql stable security definer
set search_path = '' as $$
  select coalesce(sum(amount), 0)
    from public.payments
   where operation_id = p_operation_id and status = 'completado';
$$;

revoke execute on function public.lodging_require_config(uuid)
  from public, anon, authenticated;
revoke execute on function public.lodging_require_write(uuid)
  from public, anon, authenticated;
revoke execute on function public.events_require_config(uuid)
  from public, anon, authenticated;
revoke execute on function public.events_require_write(uuid)
  from public, anon, authenticated;
revoke execute on function public.lodging_max_occupied(
  uuid, date, date, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.lodging_deposit_due(
  numeric, text, numeric) from public, anon, authenticated;
revoke execute on function public.event_sold_count(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.operation_paid_amount(uuid)
  from public, anon, authenticated;

-- 7) Configuración: unidades, reglas, bloqueos, eventos, sesiones, boletos --
create or replace function public.save_lodging_unit(
  p_store_id uuid, p_branch_id uuid, p_unit_id uuid,
  p_name text, p_description text, p_capacity_guests integer,
  p_nightly_rate numeric, p_quantity integer, p_image_ref text,
  p_is_available boolean, p_is_active boolean, p_sort_order integer
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_name text;
  v_row public.lodging_units%rowtype;
  v_today date;
begin
  perform public.lodging_require_config(p_store_id);
  v_name := public.agenda_clean_text(p_name, 120);
  if length(v_name) < 1 then
    raise exception 'Escribe el nombre de la habitación o cabaña.';
  end if;
  if p_capacity_guests is null
     or p_capacity_guests not between 1 and 100 then
    raise exception 'La capacidad debe ser de 1 a 100 huéspedes.';
  end if;
  if p_nightly_rate is null or p_nightly_rate < 0
     or p_nightly_rate > 100000 then
    raise exception 'La tarifa por noche debe ser de $0 a $100,000.00.';
  end if;
  if p_quantity is null or p_quantity not between 1 and 500 then
    raise exception 'La cantidad de unidades idénticas debe ser de 1 a 500.';
  end if;
  if coalesce(p_is_available, false) and p_nightly_rate <= 0 then
    raise exception 'Pon una tarifa mayor a $0 antes de encender «Disponible».';
  end if;
  if not exists (
    select 1 from public.branches
     where id = p_branch_id and store_id = p_store_id and is_active
  ) then
    raise exception 'La sucursal no existe o no está activa en este establecimiento.';
  end if;
  if p_unit_id is null then
    insert into public.lodging_units
      (store_id, branch_id, name, description, capacity_guests,
       nightly_rate, quantity, image_ref, is_available, is_active,
       sort_order)
    values
      (p_store_id, p_branch_id, v_name,
       public.agenda_clean_text(p_description, 500), p_capacity_guests,
       round(p_nightly_rate, 2), p_quantity,
       nullif(trim(coalesce(p_image_ref, '')), ''),
       coalesce(p_is_available, false), coalesce(p_is_active, true),
       coalesce(p_sort_order, 99))
    returning * into v_row;
  else
    select * into v_row from public.lodging_units
     where id = p_unit_id and store_id = p_store_id for update;
    if not found then
      raise exception 'La unidad no existe en este establecimiento.';
    end if;
    -- Reducir la cantidad no puede dejar reservaciones sin unidad.
    select (now() at time zone timezone)::date into v_today
      from public.stores where id = p_store_id;
    if p_quantity < public.lodging_max_occupied(
         p_unit_id, v_today, v_today + 730) then
      raise exception 'Ya hay noches con más unidades ocupadas o bloqueadas que esa cantidad. Revisa las reservaciones y bloqueos antes de reducirla.';
    end if;
    update public.lodging_units
       set branch_id = p_branch_id, name = v_name,
           description = public.agenda_clean_text(p_description, 500),
           capacity_guests = p_capacity_guests,
           nightly_rate = round(p_nightly_rate, 2),
           quantity = p_quantity,
           image_ref = nullif(trim(coalesce(p_image_ref, '')), ''),
           is_available = coalesce(p_is_available, false),
           is_active = coalesce(p_is_active, true),
           sort_order = coalesce(p_sort_order, sort_order)
     where id = p_unit_id and store_id = p_store_id
    returning * into v_row;
  end if;
  return jsonb_build_object('unit_id', v_row.id, 'name', v_row.name,
                            'is_available', v_row.is_available);
end;
$$;

create or replace function public.save_lodging_settings(
  p_store_id uuid, p_accepts_online boolean,
  p_checkin_time time, p_checkout_time time,
  p_min_nights integer, p_max_nights integer,
  p_min_notice_days integer, p_horizon_days integer,
  p_cancel_notice_hours integer,
  p_deposit_type text, p_deposit_value numeric
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_row public.lodging_settings%rowtype;
begin
  perform public.lodging_require_config(p_store_id);
  if p_checkin_time is null or p_checkout_time is null then
    raise exception 'Escribe las horas de entrada y salida (ej. 15:00 y 12:00).';
  end if;
  if p_min_nights is null or p_min_nights not between 1 and 90 then
    raise exception 'Las noches mínimas deben ser de 1 a 90.';
  end if;
  if p_max_nights is null or p_max_nights < p_min_nights
     or p_max_nights > 365 then
    raise exception 'Las noches máximas deben ser al menos las mínimas y hasta 365.';
  end if;
  if p_min_notice_days is null
     or p_min_notice_days not between 0 and 365 then
    raise exception 'La anticipación mínima debe ser de 0 a 365 días.';
  end if;
  if p_horizon_days is null or p_horizon_days not between 1 and 730 then
    raise exception 'Los días para reservar deben ser de 1 a 730.';
  end if;
  if p_cancel_notice_hours is null
     or p_cancel_notice_hours not between 0 and 8760 then
    raise exception 'La anticipación para cancelar debe ser de 0 a 8,760 horas.';
  end if;
  if p_deposit_type is null
     or p_deposit_type not in ('ninguno', 'porcentaje', 'monto') then
    raise exception 'Elige el tipo de anticipo: ninguno, porcentaje o monto.';
  end if;
  if p_deposit_value is null or p_deposit_value < 0
     or p_deposit_value > 100000
     or (p_deposit_type = 'porcentaje' and p_deposit_value > 100) then
    raise exception 'El anticipo en porcentaje debe ser de 0 a 100%% y en monto de $0 a $100,000.00.';
  end if;
  insert into public.lodging_settings
    (store_id, accepts_online, checkin_time, checkout_time, min_nights,
     max_nights, min_notice_days, horizon_days, cancel_notice_hours,
     deposit_type, deposit_value)
  values
    (p_store_id, coalesce(p_accepts_online, false), p_checkin_time,
     p_checkout_time, p_min_nights, p_max_nights, p_min_notice_days,
     p_horizon_days, p_cancel_notice_hours, p_deposit_type,
     round(p_deposit_value, 2))
  on conflict (store_id) do update
    set accepts_online = excluded.accepts_online,
        checkin_time = excluded.checkin_time,
        checkout_time = excluded.checkout_time,
        min_nights = excluded.min_nights,
        max_nights = excluded.max_nights,
        min_notice_days = excluded.min_notice_days,
        horizon_days = excluded.horizon_days,
        cancel_notice_hours = excluded.cancel_notice_hours,
        deposit_type = excluded.deposit_type,
        deposit_value = excluded.deposit_value
  returning * into v_row;
  return jsonb_build_object(
    'store_id', v_row.store_id,
    'accepts_online', v_row.accepts_online,
    'checkin_time', to_char(v_row.checkin_time, 'HH24:MI'),
    'checkout_time', to_char(v_row.checkout_time, 'HH24:MI'),
    'min_nights', v_row.min_nights, 'max_nights', v_row.max_nights,
    'deposit_type', v_row.deposit_type,
    'deposit_value', v_row.deposit_value,
    'updated_at', v_row.updated_at);
end;
$$;

create or replace function public.save_lodging_block(
  p_store_id uuid, p_unit_id uuid, p_block_id uuid,
  p_starts_on date, p_ends_on date, p_quantity integer, p_reason text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_unit public.lodging_units%rowtype;
  v_row public.lodging_blocks%rowtype;
begin
  perform public.lodging_require_config(p_store_id);
  if p_starts_on is null or p_ends_on is null
     or p_ends_on < p_starts_on then
    raise exception 'La fecha final del bloqueo debe ser el mismo día o después del inicio.';
  end if;
  if p_ends_on - p_starts_on > 366 then
    raise exception 'Un bloqueo puede abarcar hasta un año; crea otro para fechas más lejanas.';
  end if;
  select * into v_unit from public.lodging_units
   where id = p_unit_id and store_id = p_store_id for update;
  if not found then
    raise exception 'La unidad no existe en este establecimiento.';
  end if;
  if p_quantity is null or p_quantity < 1
     or p_quantity > v_unit.quantity then
    raise exception 'Puedes bloquear de 1 a % unidad(es) de este tipo.', v_unit.quantity;
  end if;
  -- El bloqueo no puede dejar sin unidad a una reservación ya aceptada.
  if public.lodging_max_occupied(
       p_unit_id, p_starts_on, p_ends_on + 1, null, p_block_id)
     + p_quantity > v_unit.quantity then
    raise exception 'En esas fechas ya hay reservaciones o bloqueos que ocupan las unidades. Revisa la ocupación antes de bloquear.';
  end if;
  if p_block_id is null then
    insert into public.lodging_blocks
      (store_id, unit_id, starts_on, ends_on, quantity, reason)
    values
      (p_store_id, p_unit_id, p_starts_on, p_ends_on, p_quantity,
       public.agenda_clean_text(p_reason, 200))
    returning * into v_row;
  else
    update public.lodging_blocks
       set unit_id = p_unit_id, starts_on = p_starts_on,
           ends_on = p_ends_on, quantity = p_quantity,
           reason = public.agenda_clean_text(p_reason, 200)
     where id = p_block_id and store_id = p_store_id
    returning * into v_row;
    if not found then
      raise exception 'El bloqueo no existe en este establecimiento.';
    end if;
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'save_lodging_block', 'lodging_blocks',
     v_row.id, jsonb_build_object('unit', v_unit.name,
                                  'starts_on', p_starts_on,
                                  'ends_on', p_ends_on));
  return jsonb_build_object('block_id', v_row.id);
end;
$$;

create or replace function public.delete_lodging_block(
  p_store_id uuid, p_block_id uuid
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
begin
  perform public.lodging_require_config(p_store_id);
  delete from public.lodging_blocks
   where id = p_block_id and store_id = p_store_id;
  if not found then
    raise exception 'El bloqueo no existe en este establecimiento.';
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'delete_lodging_block', 'lodging_blocks',
     p_block_id, '{}'::jsonb);
  return jsonb_build_object('block_id', p_block_id, 'deleted', true);
end;
$$;

-- Plantilla de arranque: unidades de ejemplo en $0 y NO disponibles.
create or replace function public.apply_lodging_template(
  p_store_id uuid, p_branch_id uuid, p_template_id text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_units jsonb;
  v_item jsonb;
  v_created integer := 0;
  v_result jsonb := '[]'::jsonb;
  v_id uuid;
  v_order integer;
begin
  perform public.lodging_require_config(p_store_id);
  if not exists (
    select 1 from public.branches
     where id = p_branch_id and store_id = p_store_id and is_active
  ) then
    raise exception 'La sucursal no existe o no está activa en este establecimiento.';
  end if;
  v_units := case p_template_id
    when 'hotel' then '[
      {"name":"Habitación sencilla","description":"Cama individual o matrimonial.","capacity":2,"quantity":1},
      {"name":"Habitación doble","description":"Dos camas.","capacity":4,"quantity":1},
      {"name":"Habitación familiar","description":"Para familia o grupo.","capacity":6,"quantity":1}]'::jsonb
    when 'cabanas' then '[
      {"name":"Cabaña para 2","description":"Cabaña pequeña para pareja.","capacity":2,"quantity":1},
      {"name":"Cabaña familiar","description":"Cabaña para familia o grupo.","capacity":6,"quantity":1},
      {"name":"Cabaña grande","description":"Cabaña amplia para grupos.","capacity":10,"quantity":1}]'::jsonb
    else null
  end;
  if v_units is null then
    raise exception 'La plantilla no existe. Elige hotel o cabañas.';
  end if;
  select coalesce(max(sort_order), -1) + 1 into v_order
    from public.lodging_units where store_id = p_store_id;
  for v_item in select value from jsonb_array_elements(v_units) loop
    if exists (
      select 1 from public.lodging_units
       where store_id = p_store_id
         and lower(trim(name)) = lower(trim(v_item ->> 'name'))
    ) then
      continue;
    end if;
    insert into public.lodging_units
      (store_id, branch_id, name, description, capacity_guests,
       nightly_rate, quantity, is_available, is_active, sort_order)
    values
      (p_store_id, p_branch_id, v_item ->> 'name',
       v_item ->> 'description', (v_item ->> 'capacity')::integer,
       0, (v_item ->> 'quantity')::integer, false, true, v_order)
    returning id into v_id;
    v_order := v_order + 1;
    v_created := v_created + 1;
    v_result := v_result || jsonb_build_object(
      'id', v_id, 'name', v_item ->> 'name');
  end loop;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'apply_lodging_template', 'lodging_units',
     null, jsonb_build_object('template', p_template_id,
                              'units_created', v_created));
  return jsonb_build_object('template', p_template_id,
                            'units_created', v_created,
                            'units', v_result);
end;
$$;

create or replace function public.save_event(
  p_store_id uuid, p_branch_id uuid, p_event_id uuid,
  p_name text, p_description text, p_venue text, p_image_ref text,
  p_is_available boolean, p_is_active boolean, p_sort_order integer
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_name text;
  v_row public.events%rowtype;
begin
  perform public.events_require_config(p_store_id);
  v_name := public.agenda_clean_text(p_name, 160);
  if length(v_name) < 1 then
    raise exception 'Escribe el nombre del evento.';
  end if;
  if length(coalesce(p_description, '')) > 1000 then
    raise exception 'La descripción puede tener hasta 1,000 caracteres.';
  end if;
  if not exists (
    select 1 from public.branches
     where id = p_branch_id and store_id = p_store_id and is_active
  ) then
    raise exception 'La sucursal no existe o no está activa en este establecimiento.';
  end if;
  if p_event_id is null then
    insert into public.events
      (store_id, branch_id, name, description, venue, image_ref,
       is_available, is_active, sort_order)
    values
      (p_store_id, p_branch_id, v_name,
       public.agenda_clean_text(p_description, 1000),
       public.agenda_clean_text(p_venue, 200),
       nullif(trim(coalesce(p_image_ref, '')), ''),
       coalesce(p_is_available, false), coalesce(p_is_active, true),
       coalesce(p_sort_order, 99))
    returning * into v_row;
  else
    update public.events
       set branch_id = p_branch_id, name = v_name,
           description = public.agenda_clean_text(p_description, 1000),
           venue = public.agenda_clean_text(p_venue, 200),
           image_ref = nullif(trim(coalesce(p_image_ref, '')), ''),
           is_available = coalesce(p_is_available, false),
           is_active = coalesce(p_is_active, true),
           sort_order = coalesce(p_sort_order, sort_order)
     where id = p_event_id and store_id = p_store_id
    returning * into v_row;
    if not found then
      raise exception 'El evento no existe en este establecimiento.';
    end if;
  end if;
  return jsonb_build_object('event_id', v_row.id, 'name', v_row.name,
                            'is_available', v_row.is_available);
end;
$$;

create or replace function public.save_event_session(
  p_store_id uuid, p_event_id uuid, p_session_id uuid,
  p_starts_at timestamptz, p_ends_at timestamptz,
  p_capacity_total integer, p_is_available boolean, p_is_active boolean
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_row public.event_sessions%rowtype;
begin
  perform public.events_require_config(p_store_id);
  if p_starts_at is null or p_ends_at is null
     or p_ends_at <= p_starts_at then
    raise exception 'La sesión debe terminar después de la hora de inicio.';
  end if;
  if p_capacity_total is null
     or p_capacity_total not between 1 and 100000 then
    raise exception 'La capacidad total debe ser de 1 a 100,000 personas.';
  end if;
  if not exists (
    select 1 from public.events
     where id = p_event_id and store_id = p_store_id
  ) then
    raise exception 'El evento no existe en este establecimiento.';
  end if;
  if p_session_id is null then
    insert into public.event_sessions
      (store_id, event_id, starts_at, ends_at, capacity_total,
       is_available, is_active)
    values
      (p_store_id, p_event_id, p_starts_at, p_ends_at, p_capacity_total,
       coalesce(p_is_available, false), coalesce(p_is_active, true))
    returning * into v_row;
  else
    select * into v_row from public.event_sessions
     where id = p_session_id and store_id = p_store_id for update;
    if not found then
      raise exception 'La sesión no existe en este establecimiento.';
    end if;
    if p_capacity_total < public.event_sold_count(p_session_id) then
      raise exception 'Ya se vendieron más boletos que esa capacidad. Revisa las ventas antes de reducirla.';
    end if;
    update public.event_sessions
       set event_id = p_event_id, starts_at = p_starts_at,
           ends_at = p_ends_at, capacity_total = p_capacity_total,
           is_available = coalesce(p_is_available, false),
           is_active = coalesce(p_is_active, true)
     where id = p_session_id and store_id = p_store_id
    returning * into v_row;
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'save_event_session', 'event_sessions',
     v_row.id, jsonb_build_object('starts_at', p_starts_at,
                                  'capacity_total', p_capacity_total));
  return jsonb_build_object('session_id', v_row.id,
                            'starts_at', v_row.starts_at);
end;
$$;

create or replace function public.save_event_ticket_type(
  p_store_id uuid, p_event_id uuid, p_ticket_type_id uuid,
  p_name text, p_price numeric, p_quota_per_session integer,
  p_is_available boolean, p_is_active boolean, p_sort_order integer
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_name text;
  v_row public.event_ticket_types%rowtype;
  v_max_sold integer;
begin
  perform public.events_require_config(p_store_id);
  v_name := public.agenda_clean_text(p_name, 120);
  if length(v_name) < 1 then
    raise exception 'Escribe el nombre del boleto (ej. General).';
  end if;
  if p_price is null or p_price < 0 or p_price > 100000 then
    raise exception 'El precio del boleto debe ser de $0 a $100,000.00.';
  end if;
  if p_quota_per_session is null
     or p_quota_per_session not between 1 and 100000 then
    raise exception 'El cupo por sesión debe ser de 1 a 100,000 boletos.';
  end if;
  if coalesce(p_is_available, false) and p_price <= 0 then
    raise exception 'Pon un precio mayor a $0 antes de encender «Disponible».';
  end if;
  if not exists (
    select 1 from public.events
     where id = p_event_id and store_id = p_store_id
  ) then
    raise exception 'El evento no existe en este establecimiento.';
  end if;
  if p_ticket_type_id is null then
    insert into public.event_ticket_types
      (store_id, event_id, name, price, quota_per_session, is_available,
       is_active, sort_order)
    values
      (p_store_id, p_event_id, v_name, round(p_price, 2),
       p_quota_per_session, coalesce(p_is_available, false),
       coalesce(p_is_active, true), coalesce(p_sort_order, 99))
    returning * into v_row;
  else
    select * into v_row from public.event_ticket_types
     where id = p_ticket_type_id and store_id = p_store_id for update;
    if not found then
      raise exception 'El tipo de boleto no existe en este establecimiento.';
    end if;
    select coalesce(max(public.event_sold_count(s.id, p_ticket_type_id)), 0)
      into v_max_sold
      from public.event_sessions s
     where s.event_id = v_row.event_id and s.store_id = p_store_id;
    if p_quota_per_session < v_max_sold then
      raise exception 'Ya se vendieron más boletos de este tipo en una sesión que ese cupo. Revisa las ventas antes de reducirlo.';
    end if;
    update public.event_ticket_types
       set event_id = p_event_id, name = v_name,
           price = round(p_price, 2),
           quota_per_session = p_quota_per_session,
           is_available = coalesce(p_is_available, false),
           is_active = coalesce(p_is_active, true),
           sort_order = coalesce(p_sort_order, sort_order)
     where id = p_ticket_type_id and store_id = p_store_id
    returning * into v_row;
  end if;
  return jsonb_build_object('ticket_type_id', v_row.id,
                            'name', v_row.name,
                            'is_available', v_row.is_available);
end;
$$;

create or replace function public.save_event_settings(
  p_store_id uuid, p_accepts_online boolean,
  p_min_notice_hours integer, p_horizon_days integer,
  p_cancel_notice_hours integer
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_row public.event_settings%rowtype;
begin
  perform public.events_require_config(p_store_id);
  if p_min_notice_hours is null
     or p_min_notice_hours not between 0 and 8760 then
    raise exception 'La anticipación mínima debe ser de 0 a 8,760 horas.';
  end if;
  if p_horizon_days is null or p_horizon_days not between 1 and 730 then
    raise exception 'Los días para comprar deben ser de 1 a 730.';
  end if;
  if p_cancel_notice_hours is null
     or p_cancel_notice_hours not between 0 and 8760 then
    raise exception 'La anticipación para cancelar debe ser de 0 a 8,760 horas.';
  end if;
  insert into public.event_settings
    (store_id, accepts_online, min_notice_hours, horizon_days,
     cancel_notice_hours)
  values
    (p_store_id, coalesce(p_accepts_online, false), p_min_notice_hours,
     p_horizon_days, p_cancel_notice_hours)
  on conflict (store_id) do update
    set accepts_online = excluded.accepts_online,
        min_notice_hours = excluded.min_notice_hours,
        horizon_days = excluded.horizon_days,
        cancel_notice_hours = excluded.cancel_notice_hours
  returning * into v_row;
  return jsonb_build_object(
    'store_id', v_row.store_id,
    'accepts_online', v_row.accepts_online,
    'min_notice_hours', v_row.min_notice_hours,
    'horizon_days', v_row.horizon_days,
    'cancel_notice_hours', v_row.cancel_notice_hours,
    'updated_at', v_row.updated_at);
end;
$$;

-- Plantilla de arranque: evento y boletos de ejemplo en $0/no disponibles,
-- sin sesión (la fecha la pone el dueño; nada se inventa como real).
create or replace function public.apply_event_template(
  p_store_id uuid, p_branch_id uuid, p_template_id text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_event_id uuid;
  v_created integer := 0;
  v_type record;
begin
  perform public.events_require_config(p_store_id);
  if p_template_id <> 'evento' then
    raise exception 'La plantilla no existe. Elige evento / función.';
  end if;
  if not exists (
    select 1 from public.branches
     where id = p_branch_id and store_id = p_store_id and is_active
  ) then
    raise exception 'La sucursal no existe o no está activa en este establecimiento.';
  end if;
  select id into v_event_id from public.events
   where store_id = p_store_id
     and lower(trim(name)) = 'evento de ejemplo'
   limit 1;
  if v_event_id is null then
    insert into public.events
      (store_id, branch_id, name, description, venue, is_available,
       is_active, sort_order)
    values
      (p_store_id, p_branch_id, 'Evento de ejemplo',
       'Cambia el nombre, la descripción y el lugar por los de tu evento.',
       '', false, true, 0)
    returning id into v_event_id;
    v_created := 1;
  end if;
  for v_type in
    select * from (values
      ('General', 100, 0), ('Preferente', 30, 1), ('Niños', 50, 2)
    ) as t(name, quota, sort_order)
  loop
    if not exists (
      select 1 from public.event_ticket_types
       where event_id = v_event_id and store_id = p_store_id
         and lower(trim(name)) = lower(v_type.name)
    ) then
      insert into public.event_ticket_types
        (store_id, event_id, name, price, quota_per_session,
         is_available, is_active, sort_order)
      values
        (p_store_id, v_event_id, v_type.name, 0, v_type.quota,
         false, true, v_type.sort_order);
      v_created := v_created + 1;
    end if;
  end loop;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'apply_event_template', 'events',
     v_event_id, jsonb_build_object('template', p_template_id,
                                    'created', v_created));
  return jsonb_build_object('template', p_template_id,
                            'event_id', v_event_id,
                            'created', v_created);
end;
$$;

-- 8) Núcleo atómico de reservación de alojamiento ----------------------------
create or replace function public.lodging_create_reservation(
  p_store public.stores,
  p_branch_id uuid,
  p_unit_id uuid,
  p_check_in date,
  p_check_out date,
  p_guests integer,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_note text,
  p_idempotency_key text,
  p_channel text,
  p_initial_status text,
  p_online boolean,
  p_link_customer boolean
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_settings public.lodging_settings%rowtype;
  v_unit public.lodging_units%rowtype;
  v_existing public.operations%rowtype;
  v_existing_res public.lodging_reservations%rowtype;
  v_name text;
  v_phone text;
  v_note text;
  v_nights integer;
  v_total numeric;
  v_deposit numeric;
  v_today date;
  v_operation_id uuid;
  v_reservation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_customer_id uuid;
  v_recent integer;
  v_active_future integer;
begin
  v_name := public.agenda_clean_text(p_customer_name, 80);
  if length(v_name) < 2 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;
  v_phone := public.agenda_normalize_phone(p_customer_phone);
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;
  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;
  if not (p_payment_method = any (p_store.public_payment_methods)) then
    raise exception 'El negocio no acepta ese método de pago. Elige otro de los habilitados.';
  end if;
  v_note := public.agenda_clean_text(p_note, 300);
  if length(coalesce(p_note, '')) > 300 then
    raise exception 'La nota puede tener hasta 300 caracteres.';
  end if;
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;
  if p_check_in is null or p_check_out is null
     or p_check_out <= p_check_in then
    raise exception 'Elige una fecha de salida después de la fecha de entrada.';
  end if;
  v_nights := p_check_out - p_check_in;
  if p_guests is null or p_guests not between 1 and 100 then
    raise exception 'Escribe cuántos huéspedes serán (de 1 a 100).';
  end if;

  -- Idempotencia: reintentar el mismo envío devuelve la misma reservación.
  select * into v_existing from public.operations
   where store_id = p_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.operation_type <> 'reservacion'
       or v_existing.channel <> p_channel then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    select * into v_existing_res from public.lodging_reservations
     where operation_id = v_existing.id;
    select * into v_settings from public.lodging_settings
     where store_id = p_store.id;
    return jsonb_build_object(
      'reservation_id', v_existing_res.id,
      'operation_id', v_existing.id,
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', p_store.name,
      'unit_name', v_existing_res.unit_name,
      'check_in', v_existing_res.check_in,
      'check_out', v_existing_res.check_out,
      'nights', v_existing_res.nights,
      'guests', v_existing_res.guests,
      'nightly_rate', v_existing_res.nightly_rate,
      'total', v_existing.total,
      'deposit_due', v_existing_res.deposit_due,
      'paid', public.operation_paid_amount(v_existing.id),
      'balance_due', greatest(0, v_existing.total
        - public.operation_paid_amount(v_existing.id)),
      'checkin_time', to_char(coalesce(v_settings.checkin_time,
                                       '15:00'::time), 'HH24:MI'),
      'checkout_time', to_char(coalesce(v_settings.checkout_time,
                                        '12:00'::time), 'HH24:MI'),
      'payment_method', v_existing.requested_payment_method,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  select * into v_settings from public.lodging_settings
   where store_id = p_store.id;
  if not found then
    v_settings.accepts_online := false;
    v_settings.checkin_time := '15:00';
    v_settings.checkout_time := '12:00';
    v_settings.min_nights := 1;
    v_settings.max_nights := 30;
    v_settings.min_notice_days := 0;
    v_settings.horizon_days := 180;
    v_settings.cancel_notice_hours := 48;
    v_settings.deposit_type := 'ninguno';
    v_settings.deposit_value := 0;
  end if;
  v_today := (now() at time zone p_store.timezone)::date;

  if p_online then
    if not p_store.is_active or not p_store.is_public then
      raise exception 'Este negocio no está disponible para reservar en línea.';
    end if;
    if not public.store_module_activated(p_store.id, 'alojamiento') then
      raise exception 'Este negocio aún no acepta reservaciones en línea. Contáctalo directamente para reservar.';
    end if;
    if not v_settings.accepts_online then
      raise exception 'Este negocio aún no acepta reservaciones en línea. Contáctalo directamente para reservar.';
    end if;
    if p_check_in < v_today + v_settings.min_notice_days then
      raise exception 'Elige una fecha de entrada con al menos % día(s) de anticipación.', v_settings.min_notice_days;
    end if;
    if p_check_in > v_today + v_settings.horizon_days then
      raise exception 'Solo se puede reservar hasta % días adelante. Elige una fecha más cercana.', v_settings.horizon_days;
    end if;
    if v_nights < v_settings.min_nights then
      raise exception 'La estancia mínima es de % noche(s).', v_settings.min_nights;
    end if;
    if v_nights > v_settings.max_nights then
      raise exception 'La estancia máxima en línea es de % noche(s). Contacta al negocio para una estancia más larga.', v_settings.max_nights;
    end if;
    -- Antiabuso análogo a pedidos/citas.
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'alojamiento_en_linea'
       and customer_phone = v_phone
       and created_at > now() - interval '15 minutes';
    if v_recent >= 3 then
      raise exception 'Ya enviaste varias reservaciones recientes a este negocio. Espera unos minutos antes de enviar otra.';
    end if;
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'alojamiento_en_linea'
       and created_at > now() - interval '15 minutes';
    if v_recent >= 60 then
      raise exception 'El negocio recibió muchas reservaciones en poco tiempo. Inténtalo en unos minutos.';
    end if;
    select count(*) into v_active_future
      from public.lodging_reservations r
      join public.operations o on o.id = r.operation_id
     where r.store_id = p_store.id
       and o.customer_phone = v_phone
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and r.check_out > v_today;
    if v_active_future >= 5 then
      raise exception 'Ya tienes varias reservaciones activas en este negocio. Contacta al negocio si necesitas otra.';
    end if;
  else
    if p_check_in < v_today then
      raise exception 'Elige una fecha de entrada de hoy en adelante.';
    end if;
    if v_nights > 365 then
      raise exception 'Una reservación puede abarcar hasta 365 noches.';
    end if;
  end if;

  -- Lock de la unidad: dos envíos simultáneos se serializan y el segundo
  -- revalida la ocupación (unidades idénticas y bloqueos cuentan).
  select * into v_unit from public.lodging_units
   where id = p_unit_id and store_id = p_store.id for update;
  if not found or not v_unit.is_active or not v_unit.is_available
     or v_unit.nightly_rate <= 0 then
    raise exception 'Esa habitación o cabaña no está disponible para reservar en este negocio.';
  end if;
  if p_branch_id is not null and p_branch_id <> v_unit.branch_id then
    raise exception 'Esa unidad no pertenece a la sucursal elegida.';
  end if;
  if p_guests > v_unit.capacity_guests then
    raise exception 'Esa unidad es para hasta % huésped(es). Elige otra o reduce los huéspedes.', v_unit.capacity_guests;
  end if;
  if public.lodging_max_occupied(v_unit.id, p_check_in, p_check_out)
     >= v_unit.quantity then
    raise exception 'Ya no hay disponibilidad en esas fechas para esa unidad. Elige otras fechas u otra unidad.';
  end if;

  v_total := round(v_nights * v_unit.nightly_rate, 2);
  v_deposit := public.lodging_deposit_due(
    v_total, v_settings.deposit_type, v_settings.deposit_value);

  if p_link_customer then
    insert into public.customers (store_id, name, phone)
    values (p_store.id, v_name, v_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = p_store.id and phone = v_phone and is_active;
  end if;

  v_folio := 'RES-'
    || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel,
       customer_name, customer_phone, requested_payment_method,
       public_tracking_code, customer_user_id, status, payment_status,
       subtotal, discount, tax, delivery_fee, total, folio,
       idempotency_key, created_by,
       acknowledged_at, acknowledged_by)
    values
      (p_store.id, v_unit.branch_id, v_customer_id, 'reservacion',
       p_channel, v_name, v_phone, p_payment_method, v_tracking,
       auth.uid(), p_initial_status, 'pendiente',
       v_total, 0, 0, 0, v_total, v_folio, p_idempotency_key, auth.uid(),
       case when p_channel = 'alojamiento_manual' then now() end,
       case when p_channel = 'alojamiento_manual' then auth.uid() end)
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = p_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.operation_type = 'reservacion'
       and v_existing.channel = p_channel then
      select * into v_existing_res from public.lodging_reservations
       where operation_id = v_existing.id;
      return jsonb_build_object(
        'reservation_id', v_existing_res.id,
        'operation_id', v_existing.id,
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', p_store.name,
        'unit_name', v_existing_res.unit_name,
        'check_in', v_existing_res.check_in,
        'check_out', v_existing_res.check_out,
        'nights', v_existing_res.nights,
        'guests', v_existing_res.guests,
        'nightly_rate', v_existing_res.nightly_rate,
        'total', v_existing.total,
        'deposit_due', v_existing_res.deposit_due,
        'paid', public.operation_paid_amount(v_existing.id),
        'balance_due', greatest(0, v_existing.total
          - public.operation_paid_amount(v_existing.id)),
        'payment_method', v_existing.requested_payment_method,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total, notes)
  values
    (p_store.id, v_operation_id, null, v_unit.name, v_nights,
     v_unit.nightly_rate, v_total, '');

  insert into public.lodging_reservations
    (store_id, branch_id, operation_id, unit_id, unit_name, check_in,
     check_out, nights, guests, nightly_rate, deposit_due, customer_note,
     private_note, channel)
  values
    (p_store.id, v_unit.branch_id, v_operation_id, v_unit.id, v_unit.name,
     p_check_in, p_check_out, v_nights, p_guests, v_unit.nightly_rate,
     v_deposit, v_note, '', p_channel)
  returning id into v_reservation_id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store.id, auth.uid(),
     case when p_channel = 'alojamiento_manual'
          then 'create_manual_lodging_reservation'
          else 'create_public_lodging_reservation' end,
     'lodging_reservations', v_reservation_id,
     jsonb_build_object('folio', v_folio, 'unit', v_unit.name,
                        'check_in', p_check_in, 'check_out', p_check_out,
                        'nights', v_nights, 'total', v_total,
                        'deposit_due', v_deposit,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'reservation_id', v_reservation_id,
    'operation_id', v_operation_id,
    'folio', v_folio,
    'tracking_code', v_tracking,
    'status', p_initial_status,
    'payment_status', 'pendiente',
    'store_name', p_store.name,
    'unit_name', v_unit.name,
    'check_in', p_check_in,
    'check_out', p_check_out,
    'nights', v_nights,
    'guests', p_guests,
    'nightly_rate', v_unit.nightly_rate,
    'total', v_total,
    'deposit_due', v_deposit,
    'paid', 0,
    'balance_due', v_total,
    'checkin_time', to_char(v_settings.checkin_time, 'HH24:MI'),
    'checkout_time', to_char(v_settings.checkout_time, 'HH24:MI'),
    'payment_method', p_payment_method,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

revoke execute on function public.lodging_create_reservation(
  public.stores, uuid, uuid, date, date, integer, text, text, text, text,
  text, text, text, boolean, boolean)
  from public, anon, authenticated;

create or replace function public.create_public_lodging_reservation(
  p_store_slug text, p_unit_id uuid, p_check_in date, p_check_out date,
  p_guests integer, p_customer_name text, p_customer_phone text,
  p_payment_method text, p_note text, p_idempotency_key text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_store public.stores%rowtype;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Este negocio no está disponible para reservar en línea.';
  end if;
  select * into v_store from public.stores where id = v_store.id for update;
  return public.lodging_create_reservation(
    v_store, null, p_unit_id, p_check_in, p_check_out, p_guests,
    p_customer_name, p_customer_phone, p_payment_method, p_note,
    p_idempotency_key, 'alojamiento_en_linea', 'solicitada', true, false);
end;
$$;

-- Reservación manual del negocio (teléfono/presencial): nace aceptada.
create or replace function public.create_manual_lodging_reservation(
  p_store_id uuid, p_branch_id uuid, p_unit_id uuid,
  p_check_in date, p_check_out date, p_guests integer,
  p_customer_name text, p_customer_phone text,
  p_payment_method text, p_note text, p_idempotency_key text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_store public.stores%rowtype;
begin
  perform public.lodging_require_write(p_store_id);
  select * into v_store from public.stores
   where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  return public.lodging_create_reservation(
    v_store, p_branch_id, p_unit_id, p_check_in, p_check_out, p_guests,
    p_customer_name, p_customer_phone, p_payment_method, p_note,
    p_idempotency_key, 'alojamiento_manual', 'confirmada', false, true);
end;
$$;

-- Disponibilidad pública mínima: unidades libres reales en las fechas,
-- total y anticipo calculados en servidor. Sin datos de otros clientes.
create or replace function public.get_public_lodging_availability(
  p_store_slug text, p_check_in date, p_check_out date,
  p_guests integer default 1
)
returns table (
  unit_id uuid, unit_name text, description text,
  capacity_guests integer, nightly_rate numeric, image_ref text,
  available_quantity integer, nights integer, total numeric,
  deposit_due numeric, sort_order integer
)
language plpgsql stable security definer
set search_path = '' as $$
declare
  v_store public.stores%rowtype;
  v_settings public.lodging_settings%rowtype;
  v_nights integer;
  v_today date;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found or not v_store.is_active or not v_store.is_public
     or not public.store_module_activated(v_store.id, 'alojamiento') then
    return;
  end if;
  select * into v_settings from public.lodging_settings
   where store_id = v_store.id;
  if not found or not v_settings.accepts_online then
    return;
  end if;
  if p_check_in is null or p_check_out is null
     or p_check_out <= p_check_in then
    raise exception 'Elige una fecha de salida después de la fecha de entrada.';
  end if;
  v_nights := p_check_out - p_check_in;
  v_today := (now() at time zone v_store.timezone)::date;
  if p_check_in < v_today + v_settings.min_notice_days then
    raise exception 'Elige una fecha de entrada con al menos % día(s) de anticipación.', v_settings.min_notice_days;
  end if;
  if p_check_in > v_today + v_settings.horizon_days then
    raise exception 'Solo se puede reservar hasta % días adelante. Elige una fecha más cercana.', v_settings.horizon_days;
  end if;
  if v_nights < v_settings.min_nights then
    raise exception 'La estancia mínima es de % noche(s).', v_settings.min_nights;
  end if;
  if v_nights > v_settings.max_nights then
    raise exception 'La estancia máxima en línea es de % noche(s). Contacta al negocio para una estancia más larga.', v_settings.max_nights;
  end if;
  if p_guests is null or p_guests not between 1 and 100 then
    raise exception 'Escribe cuántos huéspedes serán (de 1 a 100).';
  end if;
  return query
  select u.id, u.name, u.description, u.capacity_guests, u.nightly_rate,
         u.image_ref,
         greatest(0, u.quantity - public.lodging_max_occupied(
           u.id, p_check_in, p_check_out)),
         v_nights,
         round(v_nights * u.nightly_rate, 2),
         public.lodging_deposit_due(
           round(v_nights * u.nightly_rate, 2),
           v_settings.deposit_type, v_settings.deposit_value),
         u.sort_order
    from public.lodging_units u
   where u.store_id = v_store.id
     and u.is_active and u.is_available and u.nightly_rate > 0
     and u.capacity_guests >= p_guests
     and u.quantity - public.lodging_max_occupied(
           u.id, p_check_in, p_check_out) > 0
   order by u.sort_order, u.name;
end;
$$;

-- Seguimiento por código: solo la propia reservación, sin nota privada.
create or replace function public.get_public_lodging_status(
  p_tracking_code uuid
)
returns jsonb language plpgsql stable security definer
set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'total', o.total,
           'paid', public.operation_paid_amount(o.id),
           'balance_due', greatest(0, o.total
             - public.operation_paid_amount(o.id)),
           'deposit_due', r.deposit_due,
           'store_name', s.name,
           'store_slug', s.slug,
           'unit_name', r.unit_name,
           'check_in', r.check_in,
           'check_out', r.check_out,
           'nights', r.nights,
           'guests', r.guests,
           'nightly_rate', r.nightly_rate,
           'checkin_time', to_char(coalesce(st.checkin_time,
                                            '15:00'::time), 'HH24:MI'),
           'checkout_time', to_char(coalesce(st.checkout_time,
                                             '12:00'::time), 'HH24:MI'),
           'payment_method', o.requested_payment_method,
           'customer_note', r.customer_note,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'cancel_notice_hours', coalesce(st.cancel_notice_hours, 48),
           'created_at', o.created_at,
           'updated_at', o.updated_at)
    into v_result
    from public.operations o
    join public.lodging_reservations r on r.operation_id = o.id
    join public.stores s on s.id = o.store_id
    left join public.lodging_settings st on st.store_id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.operation_type = 'reservacion';
  return v_result;
end;
$$;

create or replace function public.cancel_public_lodging_reservation(
  p_tracking_code uuid, p_reason text default ''
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_op public.operations%rowtype;
  v_res public.lodging_reservations%rowtype;
  v_settings public.lodging_settings%rowtype;
  v_store public.stores%rowtype;
  v_reason text;
  v_starts_at timestamptz;
begin
  if p_tracking_code is null then
    raise exception 'No encontramos una reservación con ese código de seguimiento.';
  end if;
  v_reason := public.agenda_clean_text(p_reason, 300);
  if length(coalesce(p_reason, '')) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  select * into v_op from public.operations
   where public_tracking_code = p_tracking_code
     and operation_type = 'reservacion'
   for update;
  if not found then
    raise exception 'No encontramos una reservación con ese código de seguimiento.';
  end if;
  if v_op.status = 'cancelada' then
    return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  select * into v_res from public.lodging_reservations
   where operation_id = v_op.id;
  select * into v_settings from public.lodging_settings
   where store_id = v_op.store_id;
  select * into v_store from public.stores where id = v_op.store_id;
  v_starts_at := (v_res.check_in
    + coalesce(v_settings.checkin_time, '15:00'::time))
    at time zone v_store.timezone;
  if v_op.status = 'confirmada'
     and v_starts_at - now() < make_interval(
       hours => coalesce(v_settings.cancel_notice_hours, 48)) then
    raise exception 'Tu reservación ya fue aceptada y falta menos de % horas para la entrada. Contacta al negocio para cancelarla.',
      coalesce(v_settings.cancel_notice_hours, 48);
  end if;
  if v_op.status not in ('solicitada', 'confirmada') then
    raise exception 'Esta reservación ya no se puede cancelar desde aquí. Contacta al negocio.';
  end if;
  if public.operation_paid_amount(v_op.id) > 0 then
    raise exception 'Esta reservación ya tiene un cobro registrado. Contacta al negocio para cancelarla y revisar el reembolso.';
  end if;
  update public.operations
     set status = 'cancelada',
         status_reason = case when v_reason <> '' then v_reason
                              else 'Cancelada por el cliente.' end
   where id = v_op.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'cancel_public_lodging_reservation',
     'lodging_reservations', v_res.id,
     jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

create or replace function public.list_my_lodging_reservations()
returns table (
  folio text, tracking_code uuid, status text, payment_status text,
  total numeric, paid numeric, balance_due numeric, deposit_due numeric,
  store_name text, store_slug text, unit_name text,
  check_in date, check_out date, nights integer, guests integer,
  created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select o.folio, o.public_tracking_code, o.status, o.payment_status,
         o.total, public.operation_paid_amount(o.id),
         greatest(0, o.total - public.operation_paid_amount(o.id)),
         r.deposit_due, s.name, s.slug, r.unit_name, r.check_in,
         r.check_out, r.nights, r.guests, o.created_at
    from public.operations o
    join public.lodging_reservations r on r.operation_id = o.id
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.operation_type = 'reservacion'
   order by r.check_in desc
   limit 50;
$$;

create or replace function public.update_lodging_private_note(
  p_reservation_id uuid, p_private_note text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_res public.lodging_reservations%rowtype;
begin
  select * into v_res from public.lodging_reservations
   where id = p_reservation_id for update;
  if not found then
    raise exception 'La reservación no existe.';
  end if;
  perform public.lodging_require_write(v_res.store_id);
  if length(coalesce(p_private_note, '')) > 500 then
    raise exception 'La nota privada puede tener hasta 500 caracteres.';
  end if;
  update public.lodging_reservations
     set private_note = public.agenda_clean_text(p_private_note, 500)
   where id = v_res.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_res.store_id, auth.uid(), 'update_lodging_private_note',
     'lodging_reservations', v_res.id, '{}'::jsonb);
  return jsonb_build_object('reservation_id', v_res.id, 'saved', true);
end;
$$;

-- 9) Núcleo atómico de compra de boletos -------------------------------------
create or replace function public.event_create_order(
  p_store public.stores,
  p_branch_id uuid,
  p_session_id uuid,
  p_selections jsonb,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_note text,
  p_idempotency_key text,
  p_channel text,
  p_initial_status text,
  p_online boolean,
  p_link_customer boolean
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_settings public.event_settings%rowtype;
  v_event public.events%rowtype;
  v_session public.event_sessions%rowtype;
  v_existing public.operations%rowtype;
  v_existing_order public.event_orders%rowtype;
  v_name text;
  v_phone text;
  v_note text;
  v_item jsonb;
  v_type public.event_ticket_types%rowtype;
  v_qty integer;
  v_total_tickets integer := 0;
  v_total numeric := 0;
  v_sold_total integer;
  v_operation_id uuid;
  v_order_id uuid;
  v_folio text;
  v_tracking uuid;
  v_customer_id uuid;
  v_recent integer;
  v_active_future integer;
  v_tickets jsonb := '[]'::jsonb;
  v_ticket_id uuid;
  v_access_code uuid;
  i integer;
begin
  v_name := public.agenda_clean_text(p_customer_name, 80);
  if length(v_name) < 2 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;
  v_phone := public.agenda_normalize_phone(p_customer_phone);
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;
  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;
  if not (p_payment_method = any (p_store.public_payment_methods)) then
    raise exception 'El negocio no acepta ese método de pago. Elige otro de los habilitados.';
  end if;
  v_note := public.agenda_clean_text(p_note, 300);
  if length(coalesce(p_note, '')) > 300 then
    raise exception 'La nota puede tener hasta 300 caracteres.';
  end if;
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;
  if p_selections is null or jsonb_typeof(p_selections) <> 'array'
     or jsonb_array_length(p_selections) < 1
     or jsonb_array_length(p_selections) > 20 then
    raise exception 'Elige al menos un boleto.';
  end if;

  -- Idempotencia: reintentar el mismo envío devuelve la misma compra.
  select * into v_existing from public.operations
   where store_id = p_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.operation_type <> 'boleto'
       or v_existing.channel <> p_channel then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    select * into v_existing_order from public.event_orders
     where operation_id = v_existing.id;
    select coalesce(jsonb_agg(jsonb_build_object(
             'ticket_id', t.id, 'type_name', t.type_name,
             'price', t.price, 'access_code', t.access_code,
             'entered_at', t.entered_at) order by t.created_at, t.id),
           '[]'::jsonb)
      into v_tickets
      from public.event_tickets t where t.order_id = v_existing_order.id;
    return jsonb_build_object(
      'order_id', v_existing_order.id,
      'operation_id', v_existing.id,
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', p_store.name,
      'event_name', v_existing_order.event_name,
      'venue', v_existing_order.venue,
      'session_starts_at', v_existing_order.session_starts_at,
      'session_ends_at', v_existing_order.session_ends_at,
      'total', v_existing.total,
      'paid', public.operation_paid_amount(v_existing.id),
      'balance_due', greatest(0, v_existing.total
        - public.operation_paid_amount(v_existing.id)),
      'tickets', v_tickets,
      'payment_method', v_existing.requested_payment_method,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  select * into v_settings from public.event_settings
   where store_id = p_store.id;
  if not found then
    v_settings.accepts_online := false;
    v_settings.min_notice_hours := 0;
    v_settings.horizon_days := 180;
    v_settings.cancel_notice_hours := 24;
  end if;

  -- Lock de la sesión: dos compras simultáneas se serializan y la segunda
  -- revalida capacidad total y cupo por tipo.
  select * into v_session from public.event_sessions
   where id = p_session_id and store_id = p_store.id for update;
  if not found or not v_session.is_active or not v_session.is_available then
    raise exception 'Esa sesión no está disponible para comprar boletos en este negocio.';
  end if;
  select * into v_event from public.events
   where id = v_session.event_id and store_id = p_store.id for share;
  if not found or not v_event.is_active or not v_event.is_available then
    raise exception 'Ese evento no está disponible para comprar boletos en este negocio.';
  end if;
  if p_branch_id is not null and p_branch_id <> v_event.branch_id then
    raise exception 'Ese evento no pertenece a la sucursal elegida.';
  end if;

  if p_online then
    if not p_store.is_active or not p_store.is_public then
      raise exception 'Este negocio no está disponible para comprar boletos en línea.';
    end if;
    if not public.store_module_activated(p_store.id, 'eventos') then
      raise exception 'Este negocio aún no vende boletos en línea. Contáctalo directamente o compra en taquilla.';
    end if;
    if not v_settings.accepts_online then
      raise exception 'Este negocio aún no vende boletos en línea. Contáctalo directamente o compra en taquilla.';
    end if;
    if v_session.starts_at < now()
         + make_interval(hours => v_settings.min_notice_hours) then
      raise exception 'Elige una sesión con al menos % horas de anticipación.', v_settings.min_notice_hours;
    end if;
    if v_session.starts_at > now()
         + make_interval(days => v_settings.horizon_days) then
      raise exception 'Solo se puede comprar hasta % días adelante. Elige una sesión más cercana.', v_settings.horizon_days;
    end if;
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'eventos_en_linea'
       and customer_phone = v_phone
       and created_at > now() - interval '15 minutes';
    if v_recent >= 3 then
      raise exception 'Ya enviaste varias compras recientes a este negocio. Espera unos minutos antes de enviar otra.';
    end if;
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'eventos_en_linea'
       and created_at > now() - interval '15 minutes';
    if v_recent >= 60 then
      raise exception 'El negocio recibió muchas compras en poco tiempo. Inténtalo en unos minutos.';
    end if;
    select count(*) into v_active_future
      from public.event_orders eo
      join public.operations o on o.id = eo.operation_id
     where eo.store_id = p_store.id
       and o.customer_phone = v_phone
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and eo.session_ends_at > now();
    if v_active_future >= 5 then
      raise exception 'Ya tienes varias compras activas en este negocio. Contacta al negocio si necesitas otra.';
    end if;
  else
    if v_session.ends_at <= now() then
      raise exception 'Esa sesión ya terminó; elige una sesión vigente.';
    end if;
  end if;

  -- Formato de la selección: ids y cantidades válidos, errores en español.
  if exists (
    select 1 from jsonb_array_elements(p_selections) elem
     where coalesce(elem ->> 'ticket_type_id', '')
             !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or coalesce(elem ->> 'quantity', '') !~ '^[0-9]{1,3}$'
  ) then
    raise exception 'La selección de boletos no es válida. Elige los boletos de nuevo.';
  end if;

  -- Validar selección completa (tipos del evento, cupos) antes de crear.
  for v_item in
    select jsonb_build_object(
             'ticket_type_id', ticket_type_id,
             'quantity', sum(quantity)) as merged
      from (
        select (elem ->> 'ticket_type_id')::uuid as ticket_type_id,
               (elem ->> 'quantity')::integer as quantity
          from jsonb_array_elements(p_selections) elem
      ) raw
     group by ticket_type_id
  loop
    begin
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      raise exception 'La cantidad de boletos no es válida.';
    end;
    if v_qty is null or v_qty < 1 or v_qty > 20 then
      raise exception 'Puedes comprar de 1 a 20 boletos por tipo en una compra.';
    end if;
    select * into v_type from public.event_ticket_types
     where id = (v_item ->> 'ticket_type_id')::uuid
       and store_id = p_store.id and event_id = v_event.id
     for share;
    if not found or not v_type.is_active or not v_type.is_available
       or v_type.price <= 0 then
      raise exception 'Ese tipo de boleto no está disponible para esta sesión.';
    end if;
    if public.event_sold_count(v_session.id, v_type.id) + v_qty
       > v_type.quota_per_session then
      raise exception 'Ya no quedan boletos «%» para esta sesión. Elige otro tipo o menos boletos.', v_type.name;
    end if;
    v_total_tickets := v_total_tickets + v_qty;
    v_total := v_total + round(v_qty * v_type.price, 2);
  end loop;
  if v_total_tickets < 1 then
    raise exception 'Elige al menos un boleto.';
  end if;
  if v_total_tickets > 50 then
    raise exception 'Puedes comprar hasta 50 boletos en una compra. Contacta al negocio para un grupo más grande.';
  end if;
  v_sold_total := public.event_sold_count(v_session.id);
  if v_sold_total + v_total_tickets > v_session.capacity_total then
    raise exception 'Ya no hay cupo suficiente en esta sesión. Quedan % lugar(es).',
      greatest(0, v_session.capacity_total - v_sold_total);
  end if;

  if p_link_customer then
    insert into public.customers (store_id, name, phone)
    values (p_store.id, v_name, v_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = p_store.id and phone = v_phone and is_active;
  end if;

  v_folio := 'BOL-'
    || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel,
       customer_name, customer_phone, requested_payment_method,
       public_tracking_code, customer_user_id, status, payment_status,
       subtotal, discount, tax, delivery_fee, total, folio,
       idempotency_key, created_by,
       acknowledged_at, acknowledged_by)
    values
      (p_store.id, v_event.branch_id, v_customer_id, 'boleto', p_channel,
       v_name, v_phone, p_payment_method, v_tracking, auth.uid(),
       p_initial_status, 'pendiente', v_total, 0, 0, 0, v_total, v_folio,
       p_idempotency_key, auth.uid(),
       case when p_channel = 'eventos_manual' then now() end,
       case when p_channel = 'eventos_manual' then auth.uid() end)
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = p_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.operation_type = 'boleto'
       and v_existing.channel = p_channel then
      select * into v_existing_order from public.event_orders
       where operation_id = v_existing.id;
      select coalesce(jsonb_agg(jsonb_build_object(
               'ticket_id', t.id, 'type_name', t.type_name,
               'price', t.price, 'access_code', t.access_code,
               'entered_at', t.entered_at) order by t.created_at, t.id),
             '[]'::jsonb)
        into v_tickets
        from public.event_tickets t
       where t.order_id = v_existing_order.id;
      return jsonb_build_object(
        'order_id', v_existing_order.id,
        'operation_id', v_existing.id,
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', p_store.name,
        'event_name', v_existing_order.event_name,
        'venue', v_existing_order.venue,
        'session_starts_at', v_existing_order.session_starts_at,
        'session_ends_at', v_existing_order.session_ends_at,
        'total', v_existing.total,
        'paid', public.operation_paid_amount(v_existing.id),
        'balance_due', greatest(0, v_existing.total
          - public.operation_paid_amount(v_existing.id)),
        'tickets', v_tickets,
        'payment_method', v_existing.requested_payment_method,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.event_orders
    (store_id, branch_id, operation_id, event_id, session_id, event_name,
     venue, session_starts_at, session_ends_at, customer_note,
     private_note, channel)
  values
    (p_store.id, v_event.branch_id, v_operation_id, v_event.id,
     v_session.id, v_event.name, v_event.venue, v_session.starts_at,
     v_session.ends_at, v_note, '', p_channel)
  returning id into v_order_id;

  for v_item in
    select jsonb_build_object(
             'ticket_type_id', ticket_type_id,
             'quantity', sum(quantity)) as merged
      from (
        select (elem ->> 'ticket_type_id')::uuid as ticket_type_id,
               (elem ->> 'quantity')::integer as quantity
          from jsonb_array_elements(p_selections) elem
      ) raw
     group by ticket_type_id
  loop
    v_qty := (v_item ->> 'quantity')::integer;
    select * into v_type from public.event_ticket_types
     where id = (v_item ->> 'ticket_type_id')::uuid
       and store_id = p_store.id;
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, notes)
    values
      (p_store.id, v_operation_id, null,
       v_event.name || ' · ' || v_type.name, v_qty, v_type.price,
       round(v_qty * v_type.price, 2), '');
    for i in 1..v_qty loop
      insert into public.event_tickets
        (store_id, order_id, operation_id, ticket_type_id, type_name,
         price)
      values
        (p_store.id, v_order_id, v_operation_id, v_type.id, v_type.name,
         v_type.price)
      returning id, access_code into v_ticket_id, v_access_code;
      v_tickets := v_tickets || jsonb_build_object(
        'ticket_id', v_ticket_id, 'type_name', v_type.name,
        'price', v_type.price, 'access_code', v_access_code,
        'entered_at', null);
    end loop;
  end loop;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store.id, auth.uid(),
     case when p_channel = 'eventos_manual'
          then 'create_manual_event_order'
          else 'create_public_event_order' end,
     'event_orders', v_order_id,
     jsonb_build_object('folio', v_folio, 'event', v_event.name,
                        'session_starts_at', v_session.starts_at,
                        'tickets', v_total_tickets, 'total', v_total,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'order_id', v_order_id,
    'operation_id', v_operation_id,
    'folio', v_folio,
    'tracking_code', v_tracking,
    'status', p_initial_status,
    'payment_status', 'pendiente',
    'store_name', p_store.name,
    'event_name', v_event.name,
    'venue', v_event.venue,
    'session_starts_at', v_session.starts_at,
    'session_ends_at', v_session.ends_at,
    'total', v_total,
    'paid', 0,
    'balance_due', v_total,
    'tickets', v_tickets,
    'payment_method', p_payment_method,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

revoke execute on function public.event_create_order(
  public.stores, uuid, uuid, jsonb, text, text, text, text, text, text,
  text, boolean, boolean)
  from public, anon, authenticated;

create or replace function public.create_public_event_order(
  p_store_slug text, p_session_id uuid, p_selections jsonb,
  p_customer_name text, p_customer_phone text,
  p_payment_method text, p_note text, p_idempotency_key text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_store public.stores%rowtype;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Este negocio no está disponible para comprar boletos en línea.';
  end if;
  select * into v_store from public.stores where id = v_store.id for update;
  return public.event_create_order(
    v_store, null, p_session_id, p_selections, p_customer_name,
    p_customer_phone, p_payment_method, p_note, p_idempotency_key,
    'eventos_en_linea', 'solicitada', true, false);
end;
$$;

-- Venta manual en taquilla: nace aceptada y valida cupo igual.
create or replace function public.create_manual_event_order(
  p_store_id uuid, p_branch_id uuid, p_session_id uuid,
  p_selections jsonb, p_customer_name text, p_customer_phone text,
  p_payment_method text, p_note text, p_idempotency_key text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_store public.stores%rowtype;
begin
  perform public.events_require_write(p_store_id);
  select * into v_store from public.stores
   where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  return public.event_create_order(
    v_store, p_branch_id, p_session_id, p_selections, p_customer_name,
    p_customer_phone, p_payment_method, p_note, p_idempotency_key,
    'eventos_manual', 'confirmada', false, true);
end;
$$;

-- Disponibilidad pública mínima de una sesión: cupo restante total y por
-- tipo. Sin nombres ni teléfonos de otros clientes.
create or replace function public.get_public_event_availability(
  p_store_slug text, p_session_id uuid
)
returns table (
  ticket_type_id uuid, type_name text, price numeric,
  quota_per_session integer, remaining integer,
  session_remaining integer, capacity_total integer, sort_order integer
)
language plpgsql stable security definer
set search_path = '' as $$
declare
  v_store public.stores%rowtype;
  v_settings public.event_settings%rowtype;
  v_session public.event_sessions%rowtype;
  v_session_remaining integer;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found or not v_store.is_active or not v_store.is_public
     or not public.store_module_activated(v_store.id, 'eventos') then
    return;
  end if;
  select * into v_settings from public.event_settings
   where store_id = v_store.id;
  if not found or not v_settings.accepts_online then
    return;
  end if;
  select s.* into v_session
    from public.event_sessions s
    join public.events e on e.id = s.event_id and e.store_id = s.store_id
   where s.id = p_session_id and s.store_id = v_store.id
     and s.is_active and s.is_available
     and e.is_active and e.is_available
     and s.ends_at > now();
  if not found then
    return;
  end if;
  v_session_remaining := greatest(
    0, v_session.capacity_total
       - public.event_sold_count(v_session.id));
  return query
  select t.id, t.name, t.price, t.quota_per_session,
         least(v_session_remaining,
               greatest(0, t.quota_per_session
                 - public.event_sold_count(v_session.id, t.id))),
         v_session_remaining, v_session.capacity_total, t.sort_order
    from public.event_ticket_types t
   where t.event_id = v_session.event_id
     and t.store_id = v_store.id
     and t.is_active and t.is_available and t.price > 0
   order by t.sort_order, t.name;
end;
$$;

create or replace function public.get_public_event_status(
  p_tracking_code uuid
)
returns jsonb language plpgsql stable security definer
set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'total', o.total,
           'paid', public.operation_paid_amount(o.id),
           'balance_due', greatest(0, o.total
             - public.operation_paid_amount(o.id)),
           'store_name', s.name,
           'store_slug', s.slug,
           'event_name', eo.event_name,
           'venue', eo.venue,
           'session_starts_at', eo.session_starts_at,
           'session_ends_at', eo.session_ends_at,
           'tickets', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'ticket_id', t.id, 'type_name', t.type_name,
                      'price', t.price, 'access_code', t.access_code,
                      'entered_at', t.entered_at)
                    order by t.created_at, t.id)
               from public.event_tickets t
              where t.order_id = eo.id), '[]'::jsonb),
           'payment_method', o.requested_payment_method,
           'customer_note', eo.customer_note,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'cancel_notice_hours', coalesce(st.cancel_notice_hours, 24),
           'created_at', o.created_at,
           'updated_at', o.updated_at)
    into v_result
    from public.operations o
    join public.event_orders eo on eo.operation_id = o.id
    join public.stores s on s.id = o.store_id
    left join public.event_settings st on st.store_id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.operation_type = 'boleto';
  return v_result;
end;
$$;

create or replace function public.cancel_public_event_order(
  p_tracking_code uuid, p_reason text default ''
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_op public.operations%rowtype;
  v_order public.event_orders%rowtype;
  v_settings public.event_settings%rowtype;
  v_reason text;
begin
  if p_tracking_code is null then
    raise exception 'No encontramos una compra con ese código de seguimiento.';
  end if;
  v_reason := public.agenda_clean_text(p_reason, 300);
  if length(coalesce(p_reason, '')) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  select * into v_op from public.operations
   where public_tracking_code = p_tracking_code
     and operation_type = 'boleto'
   for update;
  if not found then
    raise exception 'No encontramos una compra con ese código de seguimiento.';
  end if;
  if v_op.status = 'cancelada' then
    return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  select * into v_order from public.event_orders
   where operation_id = v_op.id;
  select * into v_settings from public.event_settings
   where store_id = v_op.store_id;
  if v_op.status = 'confirmada'
     and v_order.session_starts_at - now() < make_interval(
       hours => coalesce(v_settings.cancel_notice_hours, 24)) then
    raise exception 'Tu compra ya fue aceptada y falta menos de % horas para la sesión. Contacta al negocio para cancelarla.',
      coalesce(v_settings.cancel_notice_hours, 24);
  end if;
  if v_op.status not in ('solicitada', 'confirmada') then
    raise exception 'Esta compra ya no se puede cancelar desde aquí. Contacta al negocio.';
  end if;
  if public.operation_paid_amount(v_op.id) > 0 then
    raise exception 'Esta compra ya tiene un cobro registrado. Contacta al negocio para cancelarla y revisar el reembolso.';
  end if;
  update public.operations
     set status = 'cancelada',
         status_reason = case when v_reason <> '' then v_reason
                              else 'Cancelada por el cliente.' end
   where id = v_op.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'cancel_public_event_order',
     'event_orders', v_order.id,
     jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

create or replace function public.list_my_event_orders()
returns table (
  folio text, tracking_code uuid, status text, payment_status text,
  total numeric, paid numeric, balance_due numeric,
  store_name text, store_slug text, event_name text, venue text,
  session_starts_at timestamptz, tickets integer,
  created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select o.folio, o.public_tracking_code, o.status, o.payment_status,
         o.total, public.operation_paid_amount(o.id),
         greatest(0, o.total - public.operation_paid_amount(o.id)),
         s.name, s.slug, eo.event_name, eo.venue, eo.session_starts_at,
         (select count(*)::integer from public.event_tickets t
           where t.order_id = eo.id),
         o.created_at
    from public.operations o
    join public.event_orders eo on eo.operation_id = o.id
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.operation_type = 'boleto'
   order by eo.session_starts_at desc
   limit 50;
$$;

create or replace function public.update_event_private_note(
  p_order_id uuid, p_private_note text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_order public.event_orders%rowtype;
begin
  select * into v_order from public.event_orders
   where id = p_order_id for update;
  if not found then
    raise exception 'La compra de boletos no existe.';
  end if;
  perform public.events_require_write(v_order.store_id);
  if length(coalesce(p_private_note, '')) > 500 then
    raise exception 'La nota privada puede tener hasta 500 caracteres.';
  end if;
  update public.event_orders
     set private_note = public.agenda_clean_text(p_private_note, 500)
   where id = v_order.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_order.store_id, auth.uid(), 'update_event_private_note',
     'event_orders', v_order.id, '{}'::jsonb);
  return jsonb_build_object('order_id', v_order.id, 'saved', true);
end;
$$;

-- Validar acceso por código de boleto o folio de la compra: marca la
-- entrada una sola vez; el segundo intento avisa que ya entró.
create or replace function public.validate_event_access(
  p_store_id uuid, p_code text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_code text;
  v_ticket public.event_tickets%rowtype;
  v_order public.event_orders%rowtype;
  v_op public.operations%rowtype;
  v_entered integer := 0;
  v_already integer := 0;
  v_total_tickets integer := 0;
begin
  perform public.events_require_write(p_store_id);
  v_code := trim(coalesce(p_code, ''));
  if v_code = '' then
    raise exception 'Escribe el código del boleto o el folio de la compra.';
  end if;
  if v_code ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v_ticket from public.event_tickets
     where access_code = v_code::uuid and store_id = p_store_id
     for update;
  end if;
  if v_ticket.id is not null then
    select * into v_order from public.event_orders
     where id = v_ticket.order_id and store_id = p_store_id for update;
  else
    select * into v_op from public.operations
     where store_id = p_store_id and operation_type = 'boleto'
       and upper(coalesce(folio, '')) = upper(v_code)
     for update;
    if not found then
      raise exception 'No encontramos boletos con ese código o folio en este negocio. Revisa el código e inténtalo de nuevo.';
    end if;
    select * into v_order from public.event_orders
     where operation_id = v_op.id and store_id = p_store_id for update;
  end if;
  select * into v_op from public.operations
   where id = v_order.operation_id for update;
  if v_op.status = 'solicitada' then
    raise exception 'Esta compra aún no fue aceptada por el negocio. Acéptala primero para validar el acceso.';
  end if;
  if v_op.status not in ('confirmada', 'en_ejecucion') then
    raise exception 'Estos boletos ya no dan acceso (estado: %).', v_op.status;
  end if;

  if v_ticket.id is not null then
    v_total_tickets := 1;
    if v_ticket.entered_at is not null then
      v_already := 1;
    else
      update public.event_tickets
         set entered_at = now(), entered_by = auth.uid()
       where id = v_ticket.id;
      v_entered := 1;
    end if;
  else
    select count(*) into v_total_tickets from public.event_tickets
     where order_id = v_order.id;
    update public.event_tickets
       set entered_at = now(), entered_by = auth.uid()
     where order_id = v_order.id and entered_at is null;
    get diagnostics v_entered = row_count;
    v_already := v_total_tickets - v_entered;
  end if;

  if v_entered > 0 and v_op.status = 'confirmada' then
    update public.operations set status = 'en_ejecucion'
     where id = v_op.id;
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status,
       note, created_by)
    values
      (p_store_id, v_op.id, v_op.status, 'en_ejecucion',
       v_op.payment_status,
       'Acceso validado: entraron ' || v_entered || ' boleto(s).',
       auth.uid());
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'validate_event_access', 'event_orders',
     v_order.id,
     jsonb_build_object('folio', v_op.folio,
                        'entered', v_entered, 'already', v_already));
  return jsonb_build_object(
    'order_id', v_order.id,
    'operation_id', v_op.id,
    'folio', v_op.folio,
    'event_name', v_order.event_name,
    'customer_name', v_op.customer_name,
    'entered_count', v_entered,
    'already_entered_count', v_already,
    'already_entered', v_entered = 0 and v_already > 0,
    'total_tickets', v_total_tickets,
    'status', case when v_entered > 0 then 'en_ejecucion'
                   else v_op.status end);
end;
$$;

-- 10) Motor transversal extendido a reservaciones y boletos ------------------
-- Mismas RPC de pedidos/citas; la rama de cada tipo exige su permiso
-- (lodging.write / events.write). Pedidos y citas conservan su conducta.
create or replace function public.acknowledge_public_request(
  p_operation_id uuid
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_op public.operations%rowtype;
begin
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'El pedido no existe.';
  end if;
  if v_op.channel = 'agenda_en_linea' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para atender citas de este establecimiento.';
    end if;
  elsif v_op.channel = 'alojamiento_en_linea' then
    if not public.has_store_permission(v_op.store_id, 'lodging.write') then
      raise exception 'Sin permiso para atender reservaciones de este establecimiento.';
    end if;
  elsif v_op.channel = 'eventos_en_linea' then
    if not public.has_store_permission(v_op.store_id, 'events.write') then
      raise exception 'Sin permiso para atender compras de boletos de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para atender pedidos de este establecimiento.';
  end if;
  if v_op.channel not in ('marketplace', 'agenda_en_linea',
                          'alojamiento_en_linea', 'eventos_en_linea') then
    raise exception 'Solo los pedidos, citas, reservaciones y boletos de clientes tienen alarma de atención.';
  end if;
  if v_op.acknowledged_at is not null then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'acknowledged_at', v_op.acknowledged_at,
      'acknowledged_by', v_op.acknowledged_by,
      'idempotent_replay', true);
  end if;
  if v_op.status <> 'solicitada' then
    raise exception 'Esto ya no está esperando atención.';
  end if;
  update public.operations
     set acknowledged_at = now(), acknowledged_by = auth.uid()
   where id = v_op.id
   returning * into v_op;
  insert into public.operation_history
    (store_id, operation_id, from_status, to_status, payment_status, note,
     created_by)
  values
    (v_op.store_id, v_op.id, v_op.status, v_op.status, v_op.payment_status,
     case v_op.channel
       when 'agenda_en_linea'
         then 'Cita atendida desde la alarma del panel.'
       when 'alojamiento_en_linea'
         then 'Reservación atendida desde la alarma del panel.'
       when 'eventos_en_linea'
         then 'Compra de boletos atendida desde la alarma del panel.'
       else 'Pedido atendido desde la alarma del panel.' end,
     auth.uid());
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'acknowledge_public_request', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'acknowledged_at', v_op.acknowledged_at,
    'acknowledged_by', v_op.acknowledged_by,
    'idempotent_replay', false);
end;
$$;

-- Cobro completo o saldo restante: si ya hubo anticipo, cobra solo el
-- saldo (nunca duplica lo ya registrado).
create or replace function public.register_operation_payment(
  p_operation_id uuid,
  p_method text
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_op public.operations%rowtype;
  v_cash_session uuid;
  v_payment_id uuid;
  v_paid numeric;
  v_balance numeric;
begin
  if p_method is null
     or p_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Elige un método de pago válido.';
  end if;
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para registrar cobros de citas de este establecimiento.';
    end if;
  elsif v_op.operation_type = 'reservacion' then
    if not public.has_store_permission(v_op.store_id, 'lodging.write') then
      raise exception 'Sin permiso para registrar cobros de reservaciones de este establecimiento.';
    end if;
  elsif v_op.operation_type = 'boleto' then
    if not public.has_store_permission(v_op.store_id, 'events.write') then
      raise exception 'Sin permiso para registrar cobros de boletos de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write')
     or not public.has_store_permission(v_op.store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar cobros de este establecimiento.';
  end if;
  v_paid := public.operation_paid_amount(v_op.id);
  v_balance := round(v_op.total - v_paid, 2);
  if v_op.payment_status = 'pagada' or v_balance <= 0 then
    if v_op.payment_status <> 'pagada' and v_op.total > 0 then
      update public.operations set payment_status = 'pagada'
       where id = v_op.id;
    end if;
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'payment_status', 'pagada', 'total', v_op.total,
      'paid', v_paid, 'balance_due', 0, 'amount', 0,
      'cash_movement', false, 'idempotent_replay', true);
  end if;
  if v_op.operation_type in ('cita', 'reservacion', 'boleto') then
    if v_op.status not in ('confirmada', 'en_ejecucion', 'finalizada') then
      raise exception 'Primero acepta % para poder registrar su cobro.',
        case v_op.operation_type
          when 'cita' then 'la cita'
          when 'reservacion' then 'la reservación'
          else 'la compra de boletos' end;
    end if;
  elsif v_op.status not in ('confirmada', 'en_ejecucion', 'lista', 'finalizada') then
    raise exception 'Primero acepta el pedido para poder registrar su cobro.';
  end if;
  if v_op.total <= 0 then
    raise exception 'El total debe ser mayor que cero para cobrarlo.';
  end if;

  if p_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  insert into public.payments
    (store_id, operation_id, method, amount, received_by)
  values (v_op.store_id, v_op.id, p_method, v_balance, auth.uid())
  returning id into v_payment_id;

  if p_method = 'efectivo' then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason,
       created_by)
    values
      (v_op.store_id, v_cash_session, v_op.id, 'venta_efectivo', v_balance,
       case v_op.operation_type
         when 'cita' then 'Cobro en efectivo de la cita '
         when 'reservacion' then 'Cobro en efectivo de la reservación '
         when 'boleto' then 'Cobro en efectivo de los boletos '
         else 'Cobro en efectivo del pedido ' end
         || coalesce(v_op.folio, ''),
       auth.uid());
  end if;

  update public.operations set payment_status = 'pagada' where id = v_op.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'register_operation_payment', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'method', p_method,
                                 'total', v_op.total, 'amount', v_balance,
                                 'cash_movement', p_method = 'efectivo'));

  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'payment_id', v_payment_id, 'payment_status', 'pagada',
    'total', v_op.total, 'amount', v_balance,
    'paid', v_op.total, 'balance_due', 0, 'method', p_method,
    'cash_movement', p_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;

-- Anticipo / cobro parcial / saldo de reservaciones y boletos: registro
-- administrativo sin pasarela. Efectivo exige caja abierta y genera
-- movimiento por el monto; idempotente por clave de envío.
create or replace function public.register_operation_partial_payment(
  p_operation_id uuid,
  p_method text,
  p_amount numeric,
  p_idempotency_key text,
  p_kind text default 'cobro'
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_op public.operations%rowtype;
  v_existing_payment public.payments%rowtype;
  v_cash_session uuid;
  v_payment_id uuid;
  v_paid numeric;
  v_balance numeric;
  v_amount numeric;
  v_new_status text;
begin
  if p_method is null
     or p_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Elige un método de pago válido.';
  end if;
  if p_kind is null or p_kind not in ('anticipo', 'cobro', 'saldo') then
    raise exception 'Elige si es anticipo, cobro o saldo.';
  end if;
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;
  v_amount := round(coalesce(p_amount, 0), 2);
  if v_amount <= 0 then
    raise exception 'Escribe un monto mayor a $0 para registrar el cobro.';
  end if;
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'reservacion' then
    if not public.has_store_permission(v_op.store_id, 'lodging.write') then
      raise exception 'Sin permiso para registrar cobros de reservaciones de este establecimiento.';
    end if;
  elsif v_op.operation_type = 'boleto' then
    if not public.has_store_permission(v_op.store_id, 'events.write') then
      raise exception 'Sin permiso para registrar cobros de boletos de este establecimiento.';
    end if;
  else
    raise exception 'El anticipo/saldo parcial es para reservaciones y boletos.';
  end if;

  select * into v_existing_payment from public.payments
   where store_id = v_op.store_id
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_payment.operation_id <> v_op.id then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    v_paid := public.operation_paid_amount(v_op.id);
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'payment_id', v_existing_payment.id,
      'payment_status', v_op.payment_status,
      'total', v_op.total, 'amount', v_existing_payment.amount,
      'paid', v_paid,
      'balance_due', greatest(0, round(v_op.total - v_paid, 2)),
      'method', v_existing_payment.method,
      'cash_movement', v_existing_payment.method = 'efectivo',
      'idempotent_replay', true);
  end if;

  if v_op.status not in ('confirmada', 'en_ejecucion', 'finalizada') then
    raise exception 'Primero acepta % para poder registrar el anticipo o cobro.',
      case when v_op.operation_type = 'reservacion'
           then 'la reservación' else 'la compra de boletos' end;
  end if;
  if v_op.payment_status = 'reembolsada' then
    raise exception 'Esto ya fue reembolsado; no se puede cobrar de nuevo.';
  end if;
  v_paid := public.operation_paid_amount(v_op.id);
  v_balance := round(v_op.total - v_paid, 2);
  if v_balance <= 0 or v_op.payment_status = 'pagada' then
    raise exception 'Ya está pagado por completo; no queda saldo por cobrar.';
  end if;
  if v_amount > v_balance then
    raise exception 'El monto supera el saldo pendiente de $%. Escribe un monto igual o menor.',
      to_char(v_balance, 'FM999,999,990.00');
  end if;

  if p_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  insert into public.payments
    (store_id, operation_id, method, amount, received_by,
     idempotency_key)
  values
    (v_op.store_id, v_op.id, p_method, v_amount, auth.uid(),
     p_idempotency_key)
  returning id into v_payment_id;

  if p_method = 'efectivo' then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason,
       created_by)
    values
      (v_op.store_id, v_cash_session, v_op.id, 'venta_efectivo', v_amount,
       case p_kind
         when 'anticipo' then 'Anticipo en efectivo de '
         when 'saldo' then 'Saldo en efectivo de '
         else 'Cobro en efectivo de ' end
       || case when v_op.operation_type = 'reservacion'
               then 'la reservación ' else 'los boletos ' end
       || coalesce(v_op.folio, ''),
       auth.uid());
  end if;

  v_paid := round(v_paid + v_amount, 2);
  v_new_status := case when v_paid >= v_op.total
                       then 'pagada' else 'parcial' end;
  update public.operations set payment_status = v_new_status
   where id = v_op.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'register_operation_partial_payment',
     'operations', v_op.id,
     jsonb_build_object('folio', v_op.folio, 'method', p_method,
                        'kind', p_kind, 'amount', v_amount,
                        'paid', v_paid,
                        'balance_due', round(v_op.total - v_paid, 2),
                        'cash_movement', p_method = 'efectivo'));

  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'payment_id', v_payment_id, 'payment_status', v_new_status,
    'total', v_op.total, 'amount', v_amount, 'paid', v_paid,
    'balance_due', round(v_op.total - v_paid, 2),
    'method', p_method, 'kind', p_kind,
    'cash_movement', p_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;

create or replace function public.transition_operation(
  p_operation_id uuid,
  p_new_status text,
  p_note text default ''
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_op public.operations%rowtype;
  v_note text;
  v_customer_id uuid;
begin
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para atender citas de este establecimiento.';
    end if;
  elsif v_op.operation_type = 'reservacion' then
    if not public.has_store_permission(v_op.store_id, 'lodging.write') then
      raise exception 'Sin permiso para atender reservaciones de este establecimiento.';
    end if;
  elsif v_op.operation_type = 'boleto' then
    if not public.has_store_permission(v_op.store_id, 'events.write') then
      raise exception 'Sin permiso para atender compras de boletos de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para modificar operaciones.';
  end if;
  if p_new_status = 'cancelada' then
    raise exception 'Para cancelar usa cancel_operation, que revierte efectos.';
  end if;
  if v_op.operation_type in ('cita', 'reservacion') then
    if p_new_status not in ('confirmada', 'en_ejecucion', 'finalizada',
                            'rechazada', 'vencida', 'no_asistio') then
      raise exception 'Estado no válido para %: %.',
        case when v_op.operation_type = 'cita' then 'una cita'
             else 'una reservación' end,
        coalesce(p_new_status, '');
    end if;
  elsif v_op.operation_type = 'boleto' then
    if p_new_status not in ('confirmada', 'en_ejecucion', 'finalizada',
                            'rechazada', 'vencida', 'no_asistio') then
      raise exception 'Estado no válido para boletos: %.',
        coalesce(p_new_status, '');
    end if;
  elsif p_new_status not in ('confirmada', 'en_ejecucion', 'lista',
                              'finalizada', 'rechazada', 'vencida') then
    raise exception 'Estado no válido: %.', coalesce(p_new_status, '');
  end if;
  v_note := trim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g'));
  if length(v_note) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if p_new_status = 'rechazada' and v_note = '' then
    raise exception 'Escribe el motivo del rechazo para avisarle al cliente.';
  end if;

  -- Al aceptar en línea entra a la cartera privada por teléfono.
  if p_new_status = 'confirmada'
     and v_op.channel in ('marketplace', 'agenda_en_linea',
                          'alojamiento_en_linea', 'eventos_en_linea')
     and v_op.customer_id is null
     and coalesce(v_op.customer_phone, '') ~ '^[0-9]{10}$' then
    insert into public.customers (store_id, name, phone)
    values (v_op.store_id,
            case when trim(v_op.customer_name) <> ''
                 then v_op.customer_name else 'Cliente' end,
            v_op.customer_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = v_op.store_id and phone = v_op.customer_phone
       and is_active;
  end if;

  update public.operations
     set status = p_new_status,
         customer_id = coalesce(customer_id, v_customer_id),
         acknowledged_at = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea',
                                     'alojamiento_en_linea',
                                     'eventos_en_linea')
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea',
                                     'alojamiento_en_linea',
                                     'eventos_en_linea')
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         status_reason = case
           when p_new_status in ('rechazada', 'vencida') and v_note <> ''
           then v_note else status_reason end
   where id = v_op.id;

  if v_note <> '' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, note,
       created_by)
    values (v_op.store_id, v_op.id, v_op.status, p_new_status,
            v_op.payment_status, v_note, auth.uid());
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'transition_operation', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'from', v_op.status,
                                 'to', p_new_status));
  return jsonb_build_object('operation_id', v_op.id, 'status', p_new_status);
end;
$$;

create or replace function public.cancel_operation(
  p_operation_id uuid,
  p_reason text default ''
)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_op public.operations%rowtype;
  v_item record;
  v_stock numeric;
  v_cash_session uuid;
  v_reason text;
  v_paid numeric;
  v_cash_paid_amount numeric;
begin
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'venta' then
    if not public.has_store_permission(v_op.store_id, 'sales.cancel') then
      raise exception 'Sin permiso para cancelar ventas.';
    end if;
  elsif v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para cancelar citas de este establecimiento.';
    end if;
  elsif v_op.operation_type = 'reservacion' then
    if not public.has_store_permission(v_op.store_id, 'lodging.write') then
      raise exception 'Sin permiso para cancelar reservaciones de este establecimiento.';
    end if;
  elsif v_op.operation_type = 'boleto' then
    if not public.has_store_permission(v_op.store_id, 'events.write') then
      raise exception 'Sin permiso para cancelar compras de boletos de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para cancelar operaciones.';
  end if;

  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if v_op.channel in ('marketplace', 'agenda_en_linea', 'agenda_manual',
                      'alojamiento_en_linea', 'alojamiento_manual',
                      'eventos_en_linea', 'eventos_manual')
     and v_reason = '' then
    raise exception 'Escribe el motivo de la cancelación para avisarle al cliente.';
  end if;

  if v_op.status = 'cancelada' then
    return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status in ('rechazada', 'vencida', 'no_asistio') then
    raise exception 'Una operación % ya no se puede cancelar.', v_op.status;
  end if;
  if v_op.status = 'finalizada' and v_op.operation_type <> 'venta' then
    raise exception 'Esto ya terminó y no se puede cancelar.';
  end if;

  -- Reversa por lo realmente cobrado (anticipo parcial incluido).
  v_paid := public.operation_paid_amount(v_op.id);
  select coalesce(sum(amount), 0) into v_cash_paid_amount
    from public.cash_movements
   where operation_id = v_op.id and movement_type = 'venta_efectivo';
  if v_cash_paid_amount > 0 and v_paid > 0 then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal para registrar el reembolso en efectivo antes de cancelar.';
    end if;
  end if;

  if v_op.operation_type = 'venta' then
    for v_item in
      select oi.product_id, oi.quantity
        from public.operation_items oi
        join public.products p on p.id = oi.product_id
       where oi.operation_id = v_op.id and p.track_inventory
    loop
      insert into public.inventory_stock
        (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_item.quantity
       where branch_id = v_op.branch_id
         and product_id = v_item.product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, v_op.id,
              'cancelacion_venta', v_item.quantity, v_stock,
              coalesce(nullif(v_reason, ''), 'Cancelación de venta'),
              auth.uid());
    end loop;
  end if;

  if v_paid > 0 then
    update public.payments set status = 'reembolsado'
     where operation_id = v_op.id and status = 'completado';
    if v_cash_paid_amount > 0 and v_cash_session is not null then
      insert into public.cash_movements
        (store_id, session_id, operation_id, movement_type, amount, reason,
         created_by)
      values (v_op.store_id, v_cash_session, v_op.id, 'reembolso',
              v_cash_paid_amount,
              coalesce(nullif(v_reason, ''), 'Reembolso por cancelación'),
              auth.uid());
    end if;
  end if;

  perform set_config('app.allow_sale_cancel', 'on', true);
  update public.operations
     set status = 'cancelada',
         payment_status = case when v_paid > 0
                               then 'reembolsada' else payment_status end,
         status_reason = case when v_reason <> '' then v_reason
                              else status_reason end,
         acknowledged_at = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea',
                                     'alojamiento_en_linea',
                                     'eventos_en_linea')
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea',
                                     'alojamiento_en_linea',
                                     'eventos_en_linea')
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         notes = case when v_reason <> ''
                      then notes || ' [Cancelada: ' || v_reason || ']'
                      else notes end
   where id = v_op.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_op.store_id, auth.uid(), 'cancel_operation', 'operations',
          v_op.id,
          jsonb_build_object('folio', v_op.folio, 'reason', v_reason,
                             'refunded', v_paid,
                             'cash_refunded', v_cash_paid_amount));

  return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                            'refunded', v_paid,
                            'cash_refunded', v_cash_paid_amount,
                            'idempotent_replay', false);
end;
$$;

-- 11) Vistas públicas curadas (columnas nuevas AL FINAL) ----------------------
create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open,
  s.accepts_public_requests,
  s.public_payment_methods,
  s.offers_delivery,
  s.delivery_fee,
  s.delivery_minimum,
  s.delivery_zones,
  s.offers_pickup,
  s.offers_dine_in,
  s.prep_time_minutes,
  s.contact_phone,
  s.contact_whatsapp,
  s.cover_image_url,
  s.logo_image_url,
  public.store_module_activated(s.id, 'agenda') as agenda_enabled,
  coalesce(st.accepts_online_appointments, false)
    as accepts_online_appointments,
  coalesce(st.min_notice_minutes, 60) as agenda_min_notice_minutes,
  coalesce(st.horizon_days, 30) as agenda_horizon_days,
  coalesce(st.cancel_notice_minutes, 120) as agenda_cancel_notice_minutes,
  public.store_module_activated(s.id, 'alojamiento') as lodging_enabled,
  coalesce(ls.accepts_online, false) as accepts_online_lodging,
  to_char(coalesce(ls.checkin_time, '15:00'::time), 'HH24:MI')
    as lodging_checkin_time,
  to_char(coalesce(ls.checkout_time, '12:00'::time), 'HH24:MI')
    as lodging_checkout_time,
  coalesce(ls.min_nights, 1) as lodging_min_nights,
  coalesce(ls.max_nights, 30) as lodging_max_nights,
  coalesce(ls.min_notice_days, 0) as lodging_min_notice_days,
  coalesce(ls.horizon_days, 180) as lodging_horizon_days,
  coalesce(ls.cancel_notice_hours, 48) as lodging_cancel_notice_hours,
  coalesce(ls.deposit_type, 'ninguno') as lodging_deposit_type,
  coalesce(ls.deposit_value, 0) as lodging_deposit_value,
  public.store_module_activated(s.id, 'eventos') as events_enabled,
  coalesce(es.accepts_online, false) as accepts_online_events,
  coalesce(es.min_notice_hours, 0) as event_min_notice_hours,
  coalesce(es.horizon_days, 180) as event_horizon_days,
  coalesce(es.cancel_notice_hours, 24) as event_cancel_notice_hours
from public.stores s
left join public.agenda_settings st on st.store_id = s.id
left join public.lodging_settings ls on ls.store_id = s.id
left join public.event_settings es on es.store_id = s.id
where s.is_public and s.is_active;

-- Solo unidades publicadas: activa + disponible + tarifa > 0, tienda
-- pública con alojamiento activado y reservaciones en línea encendidas.
-- Sin cantidad total: la disponibilidad por fechas va por RPC mínima.
create or replace view public.marketplace_lodging_units as
select
  u.id,
  u.store_id,
  u.branch_id,
  u.name,
  u.description,
  u.capacity_guests,
  u.nightly_rate,
  u.image_ref,
  u.sort_order
from public.lodging_units u
join public.stores s on s.id = u.store_id
join public.lodging_settings ls on ls.store_id = u.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'alojamiento')
  and ls.accepts_online
  and u.is_active and u.is_available and u.nightly_rate > 0;

create or replace view public.marketplace_events as
select
  e.id,
  e.store_id,
  e.branch_id,
  e.name,
  e.description,
  e.venue,
  e.image_ref,
  e.sort_order
from public.events e
join public.stores s on s.id = e.store_id
join public.event_settings es on es.store_id = e.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'eventos')
  and es.accepts_online
  and e.is_active and e.is_available
  and exists (
    select 1 from public.event_sessions sess
     where sess.event_id = e.id and sess.store_id = e.store_id
       and sess.is_active and sess.is_available
       and sess.ends_at > now()
  );

create or replace view public.marketplace_event_sessions as
select
  sess.id,
  sess.store_id,
  sess.event_id,
  sess.starts_at,
  sess.ends_at,
  sess.capacity_total,
  greatest(0, sess.capacity_total
    - public.event_sold_count(sess.id)) as remaining
from public.event_sessions sess
join public.events e
  on e.id = sess.event_id and e.store_id = sess.store_id
join public.stores s on s.id = sess.store_id
join public.event_settings es on es.store_id = sess.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'eventos')
  and es.accepts_online
  and e.is_active and e.is_available
  and sess.is_active and sess.is_available
  and sess.ends_at > now();

create or replace view public.marketplace_event_ticket_types as
select
  t.id,
  t.store_id,
  t.event_id,
  t.name,
  t.price,
  t.quota_per_session,
  t.sort_order
from public.event_ticket_types t
join public.events e on e.id = t.event_id and e.store_id = t.store_id
join public.stores s on s.id = t.store_id
join public.event_settings es on es.store_id = t.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'eventos')
  and es.accepts_online
  and e.is_active and e.is_available
  and t.is_active and t.is_available and t.price > 0;

-- Cupo restante por sesión y tipo (disponibilidad mínima, sin clientes).
create or replace view public.marketplace_event_session_tickets as
select
  sess.id as session_id,
  sess.store_id,
  sess.event_id,
  t.id as ticket_type_id,
  least(
    greatest(0, sess.capacity_total
      - public.event_sold_count(sess.id)),
    greatest(0, t.quota_per_session
      - public.event_sold_count(sess.id, t.id))
  ) as remaining
from public.event_sessions sess
join public.event_ticket_types t
  on t.event_id = sess.event_id and t.store_id = sess.store_id
join public.events e
  on e.id = sess.event_id and e.store_id = sess.store_id
join public.stores s on s.id = sess.store_id
join public.event_settings es on es.store_id = sess.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'eventos')
  and es.accepts_online
  and e.is_active and e.is_available
  and sess.is_active and sess.is_available
  and sess.ends_at > now()
  and t.is_active and t.is_available and t.price > 0;

revoke all on public.marketplace_stores,
  public.marketplace_lodging_units, public.marketplace_events,
  public.marketplace_event_sessions,
  public.marketplace_event_ticket_types,
  public.marketplace_event_session_tickets from public;
grant select on public.marketplace_stores,
  public.marketplace_lodging_units, public.marketplace_events,
  public.marketplace_event_sessions,
  public.marketplace_event_ticket_types,
  public.marketplace_event_session_tickets to anon, authenticated;

comment on view public.marketplace_lodging_units is
  'Unidades de alojamiento publicadas (Bloque F): solo activa+disponible+tarifa>0 de tienda pública con reservaciones en línea. Sin datos de clientes.';
comment on view public.marketplace_events is
  'Eventos publicados con sesión vigente (Bloque F). Sin datos de clientes.';
comment on view public.marketplace_event_session_tickets is
  'Cupo restante por sesión y tipo de boleto (Bloque F): disponibilidad mínima, sin nombres ni teléfonos.';

-- 12) Fotos de unidad/evento en store-media (tipos alojamiento/eventos) -----
create or replace function public.store_media_is_public(p_name text)
returns boolean language sql stable security definer
set search_path = '' as $$
  select exists (
    select 1
    from public.stores s
    where s.id = public.store_media_store_id(p_name)
      and s.is_public and s.is_active
      and (
        s.cover_image_url = 'storage://store-media/' || p_name
        or s.logo_image_url = 'storage://store-media/' || p_name
        or exists (
          select 1 from public.products p
          where p.store_id = s.id and p.is_active
            and p.image_url = 'storage://store-media/' || p_name
        )
        or exists (
          select 1 from public.categories c
          where c.store_id = s.id and c.is_active
            and c.image_url = 'storage://store-media/' || p_name
        )
        or exists (
          select 1
            from public.appointment_services svc
            join public.agenda_settings st on st.store_id = svc.store_id
           where svc.store_id = s.id
             and svc.is_active and svc.is_available and svc.price > 0
             and st.accepts_online_appointments
             and public.store_module_activated(s.id, 'agenda')
             and svc.image_ref = 'storage://store-media/' || p_name
        )
        or exists (
          select 1
            from public.lodging_units u
            join public.lodging_settings ls on ls.store_id = u.store_id
           where u.store_id = s.id
             and u.is_active and u.is_available and u.nightly_rate > 0
             and ls.accepts_online
             and public.store_module_activated(s.id, 'alojamiento')
             and u.image_ref = 'storage://store-media/' || p_name
        )
        or exists (
          select 1
            from public.events e
            join public.event_settings es on es.store_id = e.store_id
           where e.store_id = s.id
             and e.is_active and e.is_available
             and es.accepts_online
             and public.store_module_activated(s.id, 'eventos')
             and e.image_ref = 'storage://store-media/' || p_name
        )
      )
  );
$$;

create or replace function public.store_media_can_write(p_name text)
returns boolean language sql stable security definer
set search_path = '' as $$
  select case split_part(coalesce(p_name, ''), '/', 2)
    when 'portada' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'logo' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'productos' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'categorias' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'comprobantes' then public.has_store_permission(
      public.store_media_store_id(p_name), 'expenses.write')
    when 'servicios' then public.has_store_permission(
      public.store_media_store_id(p_name), 'agenda.config')
    when 'alojamiento' then public.has_store_permission(
      public.store_media_store_id(p_name), 'lodging.config')
    when 'eventos' then public.has_store_permission(
      public.store_media_store_id(p_name), 'events.config')
    else false
  end
  and split_part(coalesce(p_name, ''), '/', 3) <> ''
  and p_name !~ '\.\.';
$$;

create or replace function public.store_media_can_read_member(p_name text)
returns boolean language sql stable security definer
set search_path = '' as $$
  select case
    when split_part(coalesce(p_name, ''), '/', 2) = 'comprobantes'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'expenses.read')
    when split_part(coalesce(p_name, ''), '/', 2) = 'servicios'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'agenda.read')
    when split_part(coalesce(p_name, ''), '/', 2) = 'alojamiento'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'lodging.read')
    when split_part(coalesce(p_name, ''), '/', 2) = 'eventos'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'events.read')
    else public.has_store_permission(
        public.store_media_store_id(p_name), 'products.read')
      or public.has_store_permission(
        public.store_media_store_id(p_name), 'settings.write')
  end;
$$;

create or replace function public.guard_store_media_ref()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_store_id uuid;
  v_refs text[];
  v_ref text;
begin
  if tg_table_name = 'stores' then
    v_store_id := new.id;
    v_refs := array[new.cover_image_url, new.logo_image_url];
  elsif tg_table_name in ('appointment_services', 'lodging_units',
                          'events') then
    v_store_id := new.store_id;
    v_refs := array[new.image_ref];
  else
    v_store_id := new.store_id;
    v_refs := array[new.image_url];
  end if;
  foreach v_ref in array v_refs loop
    if v_ref like 'storage://%'
       and v_ref not like 'storage://store-media/' || v_store_id || '/%' then
      raise exception 'La foto no pertenece a este establecimiento.';
    end if;
    if v_ref like 'storage://store-media/%/comprobantes/%' then
      raise exception 'Un comprobante privado no puede usarse como foto pública.';
    end if;
  end loop;
  return new;
end;
$$;

-- 13) Grants mínimos de RPC ---------------------------------------------------
revoke execute on function public.save_lodging_unit(
  uuid, uuid, uuid, text, text, integer, numeric, integer, text,
  boolean, boolean, integer) from public, anon;
revoke execute on function public.save_lodging_settings(
  uuid, boolean, time, time, integer, integer, integer, integer,
  integer, text, numeric) from public, anon;
revoke execute on function public.save_lodging_block(
  uuid, uuid, uuid, date, date, integer, text) from public, anon;
revoke execute on function public.delete_lodging_block(uuid, uuid)
  from public, anon;
revoke execute on function public.apply_lodging_template(
  uuid, uuid, text) from public, anon;
revoke execute on function public.create_manual_lodging_reservation(
  uuid, uuid, uuid, date, date, integer, text, text, text, text, text)
  from public, anon;
revoke execute on function public.list_my_lodging_reservations()
  from public, anon;
revoke execute on function public.update_lodging_private_note(uuid, text)
  from public, anon;
revoke execute on function public.save_event(
  uuid, uuid, uuid, text, text, text, text, boolean, boolean, integer)
  from public, anon;
revoke execute on function public.save_event_session(
  uuid, uuid, uuid, timestamptz, timestamptz, integer, boolean, boolean)
  from public, anon;
revoke execute on function public.save_event_ticket_type(
  uuid, uuid, uuid, text, numeric, integer, boolean, boolean, integer)
  from public, anon;
revoke execute on function public.save_event_settings(
  uuid, boolean, integer, integer, integer) from public, anon;
revoke execute on function public.apply_event_template(uuid, uuid, text)
  from public, anon;
revoke execute on function public.create_manual_event_order(
  uuid, uuid, uuid, jsonb, text, text, text, text, text)
  from public, anon;
revoke execute on function public.list_my_event_orders()
  from public, anon;
revoke execute on function public.update_event_private_note(uuid, text)
  from public, anon;
revoke execute on function public.validate_event_access(uuid, text)
  from public, anon;
revoke execute on function public.register_operation_partial_payment(
  uuid, text, numeric, text, text) from public, anon;

grant execute on function public.save_lodging_unit(
  uuid, uuid, uuid, text, text, integer, numeric, integer, text,
  boolean, boolean, integer) to authenticated;
grant execute on function public.save_lodging_settings(
  uuid, boolean, time, time, integer, integer, integer, integer,
  integer, text, numeric) to authenticated;
grant execute on function public.save_lodging_block(
  uuid, uuid, uuid, date, date, integer, text) to authenticated;
grant execute on function public.delete_lodging_block(uuid, uuid)
  to authenticated;
grant execute on function public.apply_lodging_template(
  uuid, uuid, text) to authenticated;
grant execute on function public.create_manual_lodging_reservation(
  uuid, uuid, uuid, date, date, integer, text, text, text, text, text)
  to authenticated;
grant execute on function public.list_my_lodging_reservations()
  to authenticated;
grant execute on function public.update_lodging_private_note(uuid, text)
  to authenticated;
grant execute on function public.save_event(
  uuid, uuid, uuid, text, text, text, text, boolean, boolean, integer)
  to authenticated;
grant execute on function public.save_event_session(
  uuid, uuid, uuid, timestamptz, timestamptz, integer, boolean, boolean)
  to authenticated;
grant execute on function public.save_event_ticket_type(
  uuid, uuid, uuid, text, numeric, integer, boolean, boolean, integer)
  to authenticated;
grant execute on function public.save_event_settings(
  uuid, boolean, integer, integer, integer) to authenticated;
grant execute on function public.apply_event_template(uuid, uuid, text)
  to authenticated;
grant execute on function public.create_manual_event_order(
  uuid, uuid, uuid, jsonb, text, text, text, text, text)
  to authenticated;
grant execute on function public.list_my_event_orders()
  to authenticated;
grant execute on function public.update_event_private_note(uuid, text)
  to authenticated;
grant execute on function public.validate_event_access(uuid, text)
  to authenticated;
grant execute on function public.register_operation_partial_payment(
  uuid, text, numeric, text, text) to authenticated;

-- Públicas: disponibilidad mínima, crear, consultar y cancelar lo propio.
revoke execute on function public.create_public_lodging_reservation(
  text, uuid, date, date, integer, text, text, text, text, text)
  from public;
revoke execute on function public.get_public_lodging_availability(
  text, date, date, integer) from public;
revoke execute on function public.get_public_lodging_status(uuid)
  from public;
revoke execute on function public.cancel_public_lodging_reservation(
  uuid, text) from public;
revoke execute on function public.create_public_event_order(
  text, uuid, jsonb, text, text, text, text, text) from public;
revoke execute on function public.get_public_event_availability(
  text, uuid) from public;
revoke execute on function public.get_public_event_status(uuid)
  from public;
revoke execute on function public.cancel_public_event_order(uuid, text)
  from public;

grant execute on function public.create_public_lodging_reservation(
  text, uuid, date, date, integer, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_lodging_availability(
  text, date, date, integer) to anon, authenticated;
grant execute on function public.get_public_lodging_status(uuid)
  to anon, authenticated;
grant execute on function public.cancel_public_lodging_reservation(
  uuid, text) to anon, authenticated;
grant execute on function public.create_public_event_order(
  text, uuid, jsonb, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_event_availability(
  text, uuid) to anon, authenticated;
grant execute on function public.get_public_event_status(uuid)
  to anon, authenticated;
grant execute on function public.cancel_public_event_order(uuid, text)
  to anon, authenticated;

comment on function public.create_public_lodging_reservation(
  text, uuid, date, date, integer, text, text, text, text, text) is
  'Reservación en línea del cliente (Bloque F): valida tienda pública, alojamiento activado, anticipación/horizonte/noches, capacidad y ocupación con lock por unidad; total y anticipo desde la base; sin pago en línea.';
comment on function public.get_public_lodging_availability(
  text, date, date, integer) is
  'Unidades libres reales en las fechas con total y anticipo del servidor (Bloque F). Sin datos de otros clientes.';
comment on function public.cancel_public_lodging_reservation(uuid, text) is
  'El cliente cancela su reservación por código: solicitada siempre; aceptada solo con la anticipación configurada; con cobro, contacta al negocio.';
comment on function public.create_public_event_order(
  text, uuid, jsonb, text, text, text, text, text) is
  'Compra de boletos en línea (Bloque F): valida sesión/tipos y cupo total y por tipo con lock por sesión; total desde la base; código de acceso por boleto; sin pago en línea.';
comment on function public.validate_event_access(uuid, text) is
  'Valida acceso por código de boleto o folio (Bloque F): marca la entrada una sola vez; el segundo intento avisa que ya entró.';
comment on function public.register_operation_partial_payment(
  uuid, text, numeric, text, text) is
  'Anticipo/cobro/saldo administrativo de reservaciones y boletos (Bloque F): sin pasarela; efectivo exige caja abierta; idempotente por clave; saldo visible.';

-- ===== supabase/migrations/20261229002100_planes_limites_cobros.sql =====
-- APP RESTAURANTE — Bloque G: administración global SaaS completa.
-- Planes editables por el superadministrador, límites aplicados en
-- servidor, módulos adicionales contratables y cobros de suscripción por
-- registro administrativo (SIN pasarela: nadie paga en línea en la app;
-- el superadministrador registra el pago recibido en efectivo,
-- transferencia u otro medio y eso extiende el vencimiento).
--
-- Reglas de diseño (detalle en docs/PLANES_LIMITES_COBROS.md):
-- * Snapshot de contratación: cada suscripción guarda las condiciones
--   contratadas (nombre y precio del plan, límites, módulos incluidos y
--   días de gracia). Editar un plan NO cambia suscripciones existentes;
--   las condiciones nuevas aplican al cambiar de plan o al renovar
--   (pagar cuando la prueba convierte a pago o cuando el periodo ya
--   venció). Pagar por adelantado dentro del periodo vigente solo
--   extiende la fecha y conserva las condiciones.
-- * Módulos: existente (catálogo) / incluido en el plan contratado
--   (snapshot) / contratado como adicional (store_modules.contracted con
--   precio snapshot) / activado por el negocio (store_modules.activated)
--   / permiso del usuario (permissions). Son capas distintas.
-- * Los módulos del giro (comida→gastronomía, etc.) nacen INCLUIDOS en la
--   suscripción inicial, no como adicionales cobrados. Antes de esta
--   migración el alta los marcaba contracted=true; el grandfathering de
--   abajo lo corrige (nadie había contratado adicionales de pago: no
--   existía esa función) para no cobrarlos por sorpresa.
-- * Límites medibles: sucursales activas, usuarios (miembros activos;
--   las invitaciones pendientes cuentan al invitar), productos/servicios
--   activos (productos vendibles + servicios de agenda; los insumos no
--   cuentan) y operaciones por mes calendario (pedidos, ventas, citas,
--   reservaciones y órdenes de eventos ya son operations). null = sin
--   límite. El servidor rechaza en español explicando el límite y cómo
--   ampliar (Planes y módulos → solicitar ampliación).
-- * Vencimiento: prueba/vigente → periodo de gracia configurable por
--   plan (opera normal, con aviso visible) → suspendida por falta de
--   pago: panel en solo lectura para las escrituras principales y
--   tienda pública oculta (listado, catálogo y pedidos/reservas en
--   línea), sin borrar ningún dato. Al registrar el pago se reactiva
--   todo. El estado se deriva de las fechas; no hay cron.
-- * Grandfathering al aplicar: todo establecimiento existente queda con
--   suscripción vigente o de prueba con al menos 30 días desde la
--   aplicación, límites al menos iguales a su uso actual y módulos
--   activados incluidos en su snapshot. Nadie queda bloqueado de golpe
--   (Panorama Café incluido).
-- * Precios semilla PROVISIONALES y editables: no son oferta definitiva.
-- * Seguridad: precios/contrataciones/pagos solo por RPC del
--   superadministrador; el negocio solo lee lo suyo y solicita cambios;
--   cada cambio queda en audit_log; el superadministrador no gana acceso
--   a ventas, clientes ni caja de ningún negocio.

-- ---------------------------------------------------------------------------
-- 1) Columnas nuevas: planes, módulos adicionales y snapshot
-- ---------------------------------------------------------------------------
alter table public.plans
  add column if not exists description text not null default '',
  add column if not exists trial_days integer not null default 30
    check (trial_days between 0 and 365),
  add column if not exists grace_days integer not null default 7
    check (grace_days between 0 and 90),
  add column if not exists sort_order integer not null default 0,
  add column if not exists is_provisional boolean not null default true;

alter table public.modules
  add column if not exists addon_price_monthly_mxn numeric(12,2)
    not null default 0 check (addon_price_monthly_mxn >= 0),
  add column if not exists is_addon boolean not null default true,
  add column if not exists sort_order integer not null default 0;

alter table public.store_subscriptions
  add column if not exists plan_name_snapshot text,
  add column if not exists price_monthly_snapshot numeric(12,2)
    check (price_monthly_snapshot is null or price_monthly_snapshot >= 0),
  add column if not exists limits_snapshot jsonb,
  add column if not exists modules_snapshot text[],
  add column if not exists grace_days_snapshot integer
    check (grace_days_snapshot is null
           or grace_days_snapshot between 0 and 90),
  add column if not exists snapshot_at timestamptz;

alter table public.store_modules
  add column if not exists addon_price_snapshot numeric(12,2)
    check (addon_price_snapshot is null or addon_price_snapshot >= 0),
  add column if not exists contracted_at timestamptz;

comment on column public.store_subscriptions.limits_snapshot is
  'Límites contratados (snapshot): {branches, users, products, operations_monthly}; null en una clave = sin límite. Editar el plan no toca suscripciones existentes.';
comment on column public.store_subscriptions.modules_snapshot is
  'Módulos incluidos en la contratación (snapshot del plan + módulos del giro al alta).';
comment on column public.modules.addon_price_monthly_mxn is
  'Precio mensual provisional del módulo como adicional; editable por el superadministrador. Al contratar se guarda snapshot en store_modules.';
comment on column public.plans.is_provisional is
  'true mientras el precio/límites sean semilla provisional sin confirmar por la plataforma.';

-- Semillas provisionales (editables; no pisan precios ya capturados).
update public.plans set
  description = case id
    when 'basico' then 'Para empezar: un establecimiento pequeño que vende y cobra.'
    when 'negocio' then 'Para negocios con equipo, inventario y pedidos.'
    when 'pro' then 'Sin límites prácticos para negocios que crecen.'
    else description end,
  sort_order = case id when 'basico' then 10 when 'negocio' then 20
                       when 'pro' then 30 else sort_order end,
  limits = case
    when limits ? 'operations_monthly' then limits
    when id = 'basico' then limits || '{"operations_monthly": 300}'::jsonb
    when id = 'negocio' then limits || '{"operations_monthly": 2000}'::jsonb
    when id = 'pro' then limits || '{"operations_monthly": null}'::jsonb
    else limits end
where id in ('basico', 'negocio', 'pro');

update public.modules set
  is_addon = key not in ('dashboard', 'productos'),
  addon_price_monthly_mxn = case key
    when 'inventario' then 99 when 'ventas' then 99
    when 'clientes' then 49 when 'proveedores' then 49
    when 'compras' then 79 when 'gastos' then 79
    when 'caja' then 49 when 'reportes' then 99
    when 'personal' then 79 when 'gastronomia' then 149
    when 'agenda' then 149 when 'alojamiento' then 199
    when 'eventos' then 149 else 0 end,
  sort_order = case key
    when 'dashboard' then 10 when 'productos' then 20
    when 'ventas' then 30 when 'gastronomia' then 40
    when 'caja' then 50 when 'clientes' then 60
    when 'inventario' then 70 when 'proveedores' then 80
    when 'compras' then 90 when 'gastos' then 100
    when 'personal' then 110 when 'reportes' then 120
    when 'agenda' then 130 when 'alojamiento' then 140
    when 'eventos' then 150 else sort_order end
where addon_price_monthly_mxn = 0;

-- ---------------------------------------------------------------------------
-- 2) Pagos de suscripción y solicitudes de ampliación
-- ---------------------------------------------------------------------------
create sequence if not exists public.subscription_payment_folio_seq;

create table if not exists public.subscription_payments (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null references public.stores (id) on delete cascade,
  subscription_id uuid references public.store_subscriptions (id)
                    on delete set null,
  folio           text not null unique,
  amount_mxn      numeric(12,2) not null check (amount_mxn >= 0),
  method          text not null
                  check (method in ('efectivo', 'transferencia', 'otro')),
  paid_at         date not null,
  months          integer not null check (months between 1 and 24),
  period_start    timestamptz not null,
  period_end      timestamptz not null,
  note            text not null default '' check (length(note) <= 500),
  recorded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (period_end > period_start)
);
create index if not exists subscription_payments_store_idx
  on public.subscription_payments (store_id, paid_at desc);
create index if not exists subscription_payments_paid_idx
  on public.subscription_payments (paid_at desc);

create table if not exists public.subscription_requests (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null references public.stores (id) on delete cascade,
  kind            text not null check (kind in
                    ('cambio_plan', 'modulo_adicional',
                     'ampliacion_limite', 'otro')),
  plan_id         text references public.plans (id) on delete set null,
  module_key      text references public.modules (key) on delete set null,
  message         text not null default '' check (length(message) <= 500),
  status          text not null default 'pendiente'
                  check (status in ('pendiente', 'atendida', 'rechazada')),
  requested_by    uuid references auth.users (id) on delete set null,
  resolved_by     uuid references auth.users (id) on delete set null,
  resolved_at     timestamptz,
  resolution_note text not null default ''
                  check (length(resolution_note) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists subscription_requests_store_idx
  on public.subscription_requests (store_id, created_at desc);
create index if not exists subscription_requests_status_idx
  on public.subscription_requests (status, created_at desc);

drop trigger if exists subscription_requests_set_updated_at
  on public.subscription_requests;
create trigger subscription_requests_set_updated_at
  before update on public.subscription_requests
  for each row execute function public.set_updated_at();

alter table public.subscription_payments enable row level security;
alter table public.subscription_requests enable row level security;

-- Lectura: el negocio ve solo lo suyo; la plataforma ve su facturación.
-- Escritura directa: ninguna; todo pasa por RPC auditadas.
drop policy if exists subscription_payments_select
  on public.subscription_payments;
create policy subscription_payments_select
  on public.subscription_payments
  for select to authenticated
  using (public.is_platform_admin()
         or public.is_store_member(store_id));
drop policy if exists subscription_requests_select
  on public.subscription_requests;
create policy subscription_requests_select
  on public.subscription_requests
  for select to authenticated
  using (public.is_platform_admin()
         or public.is_store_member(store_id));

revoke all on public.subscription_payments,
  public.subscription_requests from public, anon;
grant select on public.subscription_payments,
  public.subscription_requests to authenticated;
revoke all on sequence public.subscription_payment_folio_seq
  from public, anon, authenticated;

comment on table public.subscription_payments is
  'Pagos de suscripción registrados administrativamente por el superadministrador (sin pasarela). Folio interno SUS-000001.';
comment on table public.subscription_requests is
  'Solicitudes del negocio para cambiar de plan, contratar un módulo adicional o ampliar un límite. Las atiende la plataforma; no hay pago en línea.';

-- ---------------------------------------------------------------------------
-- 3) Ayudantes de suscripción: estado, uso, límites y derecho a módulo
-- ---------------------------------------------------------------------------
create or replace function public.live_subscription(p_store_id uuid)
returns public.store_subscriptions
language sql
stable
security definer
set search_path = ''
as $$
  select ss.* from public.store_subscriptions ss
   where ss.store_id = p_store_id
     and ss.status in ('trial', 'active', 'past_due')
   order by ss.created_at desc
   limit 1;
$$;

-- Estado derivado de las fechas (sin cron): prueba / vigente / gracia /
-- suspendida / cancelada / sin_suscripcion.
create or replace function public.store_subscription_state(
  p_store_id uuid,
  p_at timestamptz default now()
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub public.store_subscriptions%rowtype;
  v_grace integer;
begin
  v_sub := public.live_subscription(p_store_id);
  if v_sub.id is null then
    if exists (select 1 from public.store_subscriptions
                where store_id = p_store_id and status = 'cancelled') then
      return 'cancelada';
    end if;
    return 'sin_suscripcion';
  end if;
  if v_sub.current_period_end is null or p_at <= v_sub.current_period_end then
    return case when v_sub.status = 'trial' then 'prueba' else 'vigente' end;
  end if;
  v_grace := coalesce(v_sub.grace_days_snapshot,
                      (select grace_days from public.plans
                        where id = v_sub.plan_id), 7);
  if p_at <= v_sub.current_period_end + make_interval(days => v_grace) then
    return 'gracia';
  end if;
  return 'suspendida';
end;
$$;

-- ¿La tienda puede verse en el marketplace? En gracia sigue visible; al
-- suspenderse por falta de pago deja de aparecer (sin borrar datos). Una
-- tienda sin suscripción registrada (legado) no se oculta de golpe: el
-- grandfathering de esta migración le crea suscripción a todas.
create or replace function public.store_publicly_visible(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.store_subscription_state(p_store_id)
         not in ('suspendida', 'cancelada');
$$;

-- Uso actual medible del establecimiento.
create or replace function public.store_usage(p_store_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'branches', (select count(*) from public.branches
                  where store_id = p_store_id and is_active),
    'users', (select count(*) from public.store_members
               where store_id = p_store_id and is_active),
    'pending_invitations', (select count(*) from public.store_invitations
                             where store_id = p_store_id
                               and status = 'pendiente'
                               and expires_at > now()),
    'products', (select count(*) from public.products
                  where store_id = p_store_id and is_active
                    and not is_supply)
              + (select count(*) from public.appointment_services
                  where store_id = p_store_id and is_active),
    'operations_monthly', (select count(*) from public.operations
                            where store_id = p_store_id
                              and status not in ('cancelada', 'rechazada')
                              and created_at >= date_trunc(
                                    'month',
                                    now() at time zone 'America/Mexico_City')
                                  at time zone 'America/Mexico_City')
  );
$$;

-- Límite contratado para una clave; null = sin límite.
create or replace function public.store_limit(
  p_store_id uuid, p_key text
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub public.store_subscriptions%rowtype;
  v_limits jsonb;
  v_value jsonb;
begin
  v_sub := public.live_subscription(p_store_id);
  if v_sub.id is null then
    return null;
  end if;
  v_limits := coalesce(v_sub.limits_snapshot,
                       (select limits from public.plans
                         where id = v_sub.plan_id), '{}'::jsonb);
  v_value := v_limits -> p_key;
  if v_value is null or v_value = 'null'::jsonb then
    return null;
  end if;
  return (v_value #>> '{}')::integer;
end;
$$;

-- Derecho a usar un módulo: incluido en el snapshot contratado o
-- contratado como adicional. Sin suscripción (legado) no se bloquea.
create or replace function public.store_module_entitled(
  p_store_id uuid, p_module_key text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub public.store_subscriptions%rowtype;
begin
  v_sub := public.live_subscription(p_store_id);
  if v_sub.id is null then
    return true;
  end if;
  if v_sub.modules_snapshot is not null
     and p_module_key = any (v_sub.modules_snapshot) then
    return true;
  end if;
  if v_sub.modules_snapshot is null and exists (
    select 1 from public.plan_modules
     where plan_id = v_sub.plan_id and module_key = p_module_key) then
    return true;
  end if;
  return exists (select 1 from public.store_modules
                  where store_id = p_store_id
                    and module_key = p_module_key and contracted);
end;
$$;

-- Marca transaccional de las RPC de plataforma (tras verificar
-- platform_admin) o de la propia migración: salta las guardas de
-- suscripción, nunca las de permisos de negocio.
create or replace function public.subscription_guard_bypassed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (nullif(current_setting('app.bypass_subscription_guard', true), '')
            = 'on'
          and (auth.uid() is null or public.is_platform_admin()))
      or (nullif(current_setting('app.platform_provisioning', true), '')
            = 'on'
          and public.is_platform_admin());
$$;

-- Solo lectura cuando la suscripción está suspendida o cancelada. Al
-- cliente público se le responde neutro (no se expone la suscripción del
-- negocio); al equipo del negocio se le explica cómo regularizar.
create or replace function public.assert_store_writable(p_store_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_state text;
  v_end timestamptz;
begin
  if public.subscription_guard_bypassed() then
    return;
  end if;
  v_state := public.store_subscription_state(p_store_id);
  if v_state not in ('suspendida', 'cancelada') then
    return;
  end if;
  if auth.uid() is null or not public.is_store_member(p_store_id) then
    raise exception 'Este negocio no está recibiendo pedidos ni reservaciones en línea por ahora.';
  end if;
  select current_period_end into v_end
    from public.store_subscriptions
   where store_id = p_store_id
   order by created_at desc limit 1;
  raise exception 'Tu suscripción venció% y tu panel está en solo lectura: puedes ver tu información, pero no crear ni cambiar registros, y tu tienda no se muestra en la app. Nada se borró. Regulariza tu pago con la plataforma o pide ayuda en «Planes y módulos» para volver a operar.',
    case when v_end is null then ''
         else ' el ' || to_char(v_end at time zone 'America/Mexico_City',
                                'DD/MM/YYYY') end;
end;
$$;

create or replace function public.assert_store_limit(
  p_store_id uuid, p_key text, p_current integer, p_label text
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := public.store_limit(p_store_id, p_key);
begin
  if public.subscription_guard_bypassed() then
    return;
  end if;
  if v_limit is not null and p_current >= v_limit then
    if auth.uid() is null or not public.is_store_member(p_store_id) then
      raise exception 'Este negocio no está recibiendo pedidos ni reservaciones en línea por ahora.';
    end if;
    raise exception 'Alcanzaste el límite de tu plan: % % (tienes %). Para agregar más, pide una ampliación o un plan mayor en «Planes y módulos»; la plataforma lo activa al registrar tu pago.',
      v_limit, p_label, p_current;
  end if;
end;
$$;

create or replace function public.assert_module_entitled(
  p_store_id uuid, p_module_key text
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if public.subscription_guard_bypassed() then
    return;
  end if;
  if public.store_module_entitled(p_store_id, p_module_key) then
    return;
  end if;
  select name into v_name from public.modules where key = p_module_key;
  raise exception 'El módulo «%» no está incluido en tu plan ni contratado como adicional. Pídelo en «Planes y módulos» y la plataforma lo activa al registrar tu pago.',
    coalesce(v_name, p_module_key);
end;
$$;

-- Un módulo es usable si el negocio lo activó, tiene derecho a él
-- (incluido o adicional contratado) y la suscripción no está suspendida.
-- Esto cubre las RPC y vistas de agenda, alojamiento y eventos, que ya
-- consultaban esta función.
create or replace function public.store_module_activated(
  p_store_id uuid, p_module_key text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.store_modules
     where store_id = p_store_id and module_key = p_module_key and activated
  )
  and public.store_module_entitled(p_store_id, p_module_key)
  and public.store_publicly_visible(p_store_id);
$$;

-- Snapshot al nacer una suscripción por cualquier vía que no lo capture.
create or replace function public.fill_subscription_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.plans%rowtype;
begin
  if new.snapshot_at is not null then
    return new;
  end if;
  select * into v_plan from public.plans where id = new.plan_id;
  if not found then
    return new;
  end if;
  new.plan_name_snapshot := coalesce(new.plan_name_snapshot, v_plan.name);
  new.price_monthly_snapshot := coalesce(new.price_monthly_snapshot,
                                         v_plan.price_monthly_mxn);
  new.limits_snapshot := coalesce(new.limits_snapshot, v_plan.limits);
  new.grace_days_snapshot := coalesce(new.grace_days_snapshot,
                                      v_plan.grace_days);
  if new.modules_snapshot is null then
    select coalesce(array_agg(distinct mk), '{}'::text[])
      into new.modules_snapshot
      from (
        select module_key as mk from public.plan_modules
         where plan_id = new.plan_id
        union
        select module_key from public.store_modules
         where store_id = new.store_id and activated
      ) included;
  end if;
  new.snapshot_at := now();
  return new;
end;
$$;

drop trigger if exists store_subscriptions_fill_snapshot
  on public.store_subscriptions;
create trigger store_subscriptions_fill_snapshot
  before insert on public.store_subscriptions
  for each row execute function public.fill_subscription_snapshot();

-- ---------------------------------------------------------------------------
-- 4) Grandfathering: nadie queda bloqueado al aplicar esta migración
-- ---------------------------------------------------------------------------
create or replace function public.apply_subscription_grandfathering()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store record;
  v_sub public.store_subscriptions%rowtype;
  v_plan public.plans%rowtype;
  v_usage jsonb;
  v_limits jsonb;
  v_modules text[];
  v_created integer := 0;
  v_updated integer := 0;
  v_key text;
  v_plan_limit integer;
  v_usage_value integer;
begin
  -- Módulos de giro marcados contracted antes de 021: pasan a incluidos
  -- en el snapshot (abajo), no a adicionales cobrados. Solo en tiendas
  -- aún sin snapshot: un adicional contratado después de 021 no se toca.
  update public.store_modules sm
     set contracted = false, addon_price_snapshot = null,
         contracted_at = null
   where sm.contracted
     and not exists (
       select 1 from public.store_subscriptions ss
        where ss.store_id = sm.store_id
          and ss.status in ('trial', 'active', 'past_due')
          and ss.snapshot_at is not null);

  for v_store in select id, slug from public.stores loop
    v_usage := public.store_usage(v_store.id);
    select coalesce(array_agg(module_key), '{}'::text[]) into v_modules
      from public.store_modules
     where store_id = v_store.id and activated;
    v_sub := public.live_subscription(v_store.id);

    if v_sub.id is null then
      -- Sin suscripción viva: plan amplio provisional, 30 días vigentes.
      select * into v_plan from public.plans
       where is_active order by price_monthly_mxn desc, sort_order desc
       limit 1;
      if v_plan.id is null then
        continue;
      end if;
      v_limits := v_plan.limits;
      foreach v_key in array array['branches', 'users', 'products',
                                   'operations_monthly'] loop
        v_usage_value := coalesce((v_usage ->> v_key)::integer, 0);
        if v_limits -> v_key is not null
           and v_limits -> v_key <> 'null'::jsonb then
          v_plan_limit := (v_limits ->> v_key)::integer;
          if v_usage_value > v_plan_limit then
            v_limits := jsonb_set(v_limits, array[v_key],
                                  to_jsonb(v_usage_value));
          end if;
        end if;
      end loop;
      select coalesce(array_agg(distinct mk), '{}'::text[]) into v_modules
        from (
          select unnest(v_modules) as mk
          union
          select module_key from public.plan_modules
           where plan_id = v_plan.id
        ) included;
      insert into public.store_subscriptions
        (store_id, plan_id, status, current_period_start,
         current_period_end, plan_name_snapshot, price_monthly_snapshot,
         limits_snapshot, modules_snapshot, grace_days_snapshot,
         snapshot_at)
      values
        (v_store.id, v_plan.id, 'active', now(),
         now() + interval '30 days', v_plan.name,
         v_plan.price_monthly_mxn, v_limits, v_modules,
         v_plan.grace_days, now());
      v_created := v_created + 1;
      insert into public.audit_log
        (store_id, actor_user_id, action, entity_type, entity_id, detail)
      values
        (v_store.id, auth.uid(), 'subscription_grandfathering', 'stores',
         v_store.id,
         jsonb_build_object('slug', v_store.slug, 'plan_id', v_plan.id,
                            'created_subscription', true,
                            'usage', v_usage));
    elsif v_sub.snapshot_at is null then
      select * into v_plan from public.plans where id = v_sub.plan_id;
      v_limits := coalesce(v_plan.limits, '{}'::jsonb);
      foreach v_key in array array['branches', 'users', 'products',
                                   'operations_monthly'] loop
        v_usage_value := coalesce((v_usage ->> v_key)::integer, 0);
        if v_limits -> v_key is not null
           and v_limits -> v_key <> 'null'::jsonb then
          v_plan_limit := (v_limits ->> v_key)::integer;
          if v_usage_value > v_plan_limit then
            v_limits := jsonb_set(v_limits, array[v_key],
                                  to_jsonb(v_usage_value));
          end if;
        end if;
      end loop;
      select coalesce(array_agg(distinct mk), '{}'::text[]) into v_modules
        from (
          select unnest(v_modules) as mk
          union
          select module_key from public.plan_modules
           where plan_id = v_sub.plan_id
        ) included;
      update public.store_subscriptions set
        plan_name_snapshot = coalesce(plan_name_snapshot, v_plan.name),
        price_monthly_snapshot = coalesce(price_monthly_snapshot,
                                          v_plan.price_monthly_mxn),
        limits_snapshot = v_limits,
        modules_snapshot = v_modules,
        grace_days_snapshot = coalesce(grace_days_snapshot,
                                       v_plan.grace_days),
        snapshot_at = now(),
        current_period_start = coalesce(current_period_start, now()),
        -- Al menos 30 días vigentes desde la aplicación de la migración.
        current_period_end = greatest(
          coalesce(current_period_end, now() + interval '30 days'),
          now() + interval '30 days')
      where id = v_sub.id;
      v_updated := v_updated + 1;
      insert into public.audit_log
        (store_id, actor_user_id, action, entity_type, entity_id, detail)
      values
        (v_store.id, auth.uid(), 'subscription_grandfathering', 'stores',
         v_store.id,
         jsonb_build_object('slug', v_store.slug,
                            'plan_id', v_sub.plan_id,
                            'created_subscription', false,
                            'usage', v_usage));
    end if;
  end loop;

  return jsonb_build_object('subscriptions_created', v_created,
                            'subscriptions_updated', v_updated);
end;
$$;

revoke execute on function public.apply_subscription_grandfathering()
  from public, anon, authenticated;

select public.apply_subscription_grandfathering();

-- ---------------------------------------------------------------------------
-- 5) Guardas en servidor: solo lectura, límites y módulo no contratado
-- Cobertura exacta documentada en docs/PLANES_LIMITES_COBROS.md.
-- ---------------------------------------------------------------------------
create or replace function public.guard_subscription_writable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
begin
  v_store_id := case when tg_op = 'DELETE' then old.store_id
                     else new.store_id end;
  perform public.assert_store_writable(v_store_id);
  return coalesce(new, old);
end;
$$;

create or replace function public.guard_store_writable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_store_writable(old.id);
  return new;
end;
$$;

-- Límites al crear/reactivar. TG_ARGV: clave, etiqueta en español.
create or replace function public.guard_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := tg_argv[0];
  v_label text := tg_argv[1];
  v_current integer;
begin
  perform public.assert_store_writable(new.store_id);
  -- is_active vía jsonb: operations/store_invitations no tienen la columna.
  if tg_op = 'UPDATE' then
    -- Solo cuenta reactivar algo inactivo.
    if not (coalesce((to_jsonb(new) ->> 'is_active')::boolean, false)
            and not coalesce((to_jsonb(old) ->> 'is_active')::boolean,
                             false)) then
      return new;
    end if;
  elsif tg_table_name in ('branches', 'store_members', 'products',
                          'appointment_services')
        and not coalesce((to_jsonb(new) ->> 'is_active')::boolean, false)
  then
    return new;
  end if;
  v_current := (public.store_usage(new.store_id) ->> v_key)::integer;
  if tg_table_name = 'store_invitations' then
    v_current := v_current
      + (public.store_usage(new.store_id)
           ->> 'pending_invitations')::integer;
  end if;
  perform public.assert_store_limit(new.store_id, v_key, v_current, v_label);
  return new;
end;
$$;

-- Módulo no contratado al crear en su tabla principal. TG_ARGV: módulo.
create or replace function public.guard_module_entitled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_store_writable(new.store_id);
  perform public.assert_module_entitled(new.store_id, tg_argv[0]);
  return new;
end;
$$;

-- Productos/servicios: límite + módulo productos en un solo trigger.
create or replace function public.guard_product_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_store_writable(new.store_id);
  perform public.assert_module_entitled(new.store_id, 'productos');
  if tg_op = 'UPDATE' and not (new.is_active and not old.is_active) then
    return new;
  end if;
  if new.is_active and not new.is_supply then
    perform public.assert_store_limit(
      new.store_id, 'products',
      (public.store_usage(new.store_id) ->> 'products')::integer,
      'productos o servicios activos');
  end if;
  return new;
end;
$$;

create or replace function public.guard_service_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_store_writable(new.store_id);
  perform public.assert_module_entitled(new.store_id, 'agenda');
  if tg_op = 'UPDATE' and not (new.is_active and not old.is_active) then
    return new;
  end if;
  if new.is_active then
    perform public.assert_store_limit(
      new.store_id, 'products',
      (public.store_usage(new.store_id) ->> 'products')::integer,
      'productos o servicios activos');
  end if;
  return new;
end;
$$;

-- Guardas de módulos: contratar es de la plataforma; activar exige
-- derecho (incluido o adicional); en suspensión no se cambia nada.
create or replace function public.guard_store_module_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.subscription_guard_bypassed() then
    return new;
  end if;
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' and new.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma. Pídelo en «Planes y módulos».';
  end if;
  if tg_op = 'UPDATE' and new.contracted is distinct from old.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma. Pídelo en «Planes y módulos».';
  end if;
  perform public.assert_store_writable(new.store_id);
  if new.activated
     and (tg_op = 'INSERT' or not old.activated) then
    perform public.assert_module_entitled(new.store_id, new.module_key);
  end if;
  return new;
end;
$$;

-- Adjuntar guardas. Las tablas con límite llevan su trigger específico en
-- INSERT (y reactivación); el resto, solo-lectura en INSERT/UPDATE/DELETE.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'categories', 'product_variants', 'product_extras',
    'product_choice_groups', 'product_choice_options', 'customers',
    'suppliers', 'restaurant_tables', 'cash_sessions', 'cash_movements',
    'operation_items', 'payments', 'inventory_stock',
    'inventory_movements', 'promotions', 'purchases', 'purchase_items',
    'purchase_payments', 'expenses', 'recurring_expenses',
    'expense_categories', 'recipe_ingredients',
    'appointment_professionals', 'appointment_professional_services',
    'appointment_schedules', 'appointment_blocks', 'agenda_settings',
    'appointments', 'lodging_blocks', 'lodging_settings',
    'lodging_reservations', 'event_sessions', 'event_ticket_types',
    'event_settings', 'event_orders', 'event_tickets'
  ] loop
    execute format(
      'drop trigger if exists %I on public.%I',
      v_table || '_subscription_writable', v_table);
    execute format(
      'create trigger %I before insert or update or delete on public.%I '
      || 'for each row execute function public.guard_subscription_writable()',
      v_table || '_subscription_writable', v_table);
  end loop;

  foreach v_table in array array[
    'branches', 'store_members', 'store_invitations', 'products',
    'appointment_services', 'operations', 'lodging_units', 'events'
  ] loop
    execute format(
      'drop trigger if exists %I on public.%I',
      v_table || '_subscription_writable', v_table);
    execute format(
      'create trigger %I before update or delete on public.%I '
      || 'for each row execute function public.guard_subscription_writable()',
      v_table || '_subscription_writable', v_table);
  end loop;
end;
$$;

drop trigger if exists stores_subscription_writable on public.stores;
create trigger stores_subscription_writable
  before update on public.stores
  for each row execute function public.guard_store_writable();

drop trigger if exists branches_plan_limit on public.branches;
create trigger branches_plan_limit
  before insert or update of is_active on public.branches
  for each row execute function public.guard_plan_limit(
    'branches', 'sucursales activas');

drop trigger if exists store_members_plan_limit on public.store_members;
create trigger store_members_plan_limit
  before insert or update of is_active on public.store_members
  for each row execute function public.guard_plan_limit(
    'users', 'usuarios del equipo');

drop trigger if exists store_invitations_plan_limit
  on public.store_invitations;
create trigger store_invitations_plan_limit
  before insert on public.store_invitations
  for each row execute function public.guard_plan_limit(
    'users', 'usuarios del equipo (incluye invitaciones pendientes)');

drop trigger if exists products_plan_limit on public.products;
create trigger products_plan_limit
  before insert or update of is_active on public.products
  for each row execute function public.guard_product_limit();

drop trigger if exists appointment_services_plan_limit
  on public.appointment_services;
create trigger appointment_services_plan_limit
  before insert or update of is_active on public.appointment_services
  for each row execute function public.guard_service_limit();

drop trigger if exists operations_plan_limit on public.operations;
create trigger operations_plan_limit
  before insert on public.operations
  for each row execute function public.guard_plan_limit(
    'operations_monthly', 'operaciones este mes');

drop trigger if exists lodging_units_module_guard on public.lodging_units;
create trigger lodging_units_module_guard
  before insert on public.lodging_units
  for each row execute function public.guard_module_entitled('alojamiento');

drop trigger if exists events_module_guard on public.events;
create trigger events_module_guard
  before insert on public.events
  for each row execute function public.guard_module_entitled('eventos');

-- ---------------------------------------------------------------------------
-- 6) Altas y cambios de plan con snapshot (redefiniciones de 016)
-- ---------------------------------------------------------------------------
create or replace function public.provision_business_store(
  p_request_id uuid,
  p_plan_id text default 'basico',
  p_slug text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.business_registration_requests%rowtype;
  v_plan_id text := coalesce(nullif(lower(trim(p_plan_id)), ''), 'basico');
  v_plan public.plans%rowtype;
  v_slug text;
  v_base_slug text;
  v_suffix integer := 1;
  v_store public.stores%rowtype;
  v_owner_user_id uuid;
  v_token text;
  v_invitation public.store_invitations%rowtype;
  v_owner_mode text;
  v_modules text[];
begin
  select * into v_request from public.business_registration_requests
   where id = p_request_id for update;
  if not found then
    raise exception 'La solicitud no existe.';
  end if;
  if v_request.status <> 'pendiente' then
    raise exception 'Esta solicitud ya fue revisada (%).', v_request.status;
  end if;
  select * into v_plan from public.plans
   where id = v_plan_id and is_active;
  if not found then
    raise exception 'Elige un plan válido para el establecimiento.';
  end if;

  if nullif(lower(trim(coalesce(p_slug, ''))), '') is not null then
    v_slug := lower(trim(p_slug));
    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       or length(v_slug) not between 3 and 60 then
      raise exception 'El identificador del negocio solo puede llevar letras minúsculas, números y guiones (de 3 a 60 caracteres).';
    end if;
    if exists (select 1 from public.stores where slug = v_slug) then
      raise exception 'Ese identificador ya lo usa otro establecimiento; elige otro.';
    end if;
  else
    v_base_slug := lower(translate(v_request.business_name,
      'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
    v_base_slug := trim(both '-' from
      regexp_replace(v_base_slug, '[^a-z0-9]+', '-', 'g'));
    v_base_slug := trim(both '-' from left(v_base_slug, 48));
    if length(v_base_slug) < 3 then
      v_base_slug := 'negocio-' || v_base_slug;
      v_base_slug := trim(both '-' from v_base_slug);
    end if;
    v_slug := v_base_slug;
    while exists (select 1 from public.stores where slug = v_slug) loop
      v_suffix := v_suffix + 1;
      v_slug := left(v_base_slug, 54) || '-' || v_suffix;
    end loop;
  end if;

  -- La tienda nace privada; el teléfono de la solicitud queda interno.
  insert into public.stores
    (slug, name, sector, municipality, locality, phone, is_active)
  values
    (v_slug, v_request.business_name, v_request.sector_key,
     v_request.municipality, v_request.locality, v_request.phone, true)
  returning * into v_store;

  insert into public.branches (store_id, name, phone)
  values (v_store.id, 'Principal', v_request.phone);

  -- Suscripción de prueba con snapshot: módulos del plan + módulos del
  -- giro incluidos (no como adicionales cobrados). Sin pasarela.
  select coalesce(array_agg(distinct mk), '{}'::text[]) into v_modules
    from (
      select module_key as mk from public.plan_modules
       where plan_id = v_plan_id
      union
      select mk from public.business_sectors bs,
                    unnest(bs.module_keys) as mk
       where bs.key = v_request.sector_key
         and exists (select 1 from public.modules m where m.key = mk)
    ) included;
  insert into public.store_subscriptions
    (store_id, plan_id, status, current_period_start, current_period_end,
     plan_name_snapshot, price_monthly_snapshot, limits_snapshot,
     modules_snapshot, grace_days_snapshot, snapshot_at)
  values
    (v_store.id, v_plan_id, 'trial', now(),
     now() + make_interval(days => v_plan.trial_days),
     v_plan.name, v_plan.price_monthly_mxn, v_plan.limits, v_modules,
     v_plan.grace_days, now());

  perform set_config('app.platform_provisioning', 'on', true);
  insert into public.store_modules (store_id, module_key, contracted, activated)
  select v_store.id, mk, false, true from unnest(v_modules) as mk
  on conflict (store_id, module_key) do update set activated = true;

  select id into v_owner_user_id from auth.users
   where lower(trim(email)) = v_request.email
   order by id limit 1;

  if v_owner_user_id is not null then
    insert into public.store_members (store_id, user_id, role, is_active)
    values (v_store.id, v_owner_user_id, 'owner', true)
    on conflict (store_id, user_id)
      do update set role = 'owner', is_active = true;
    insert into public.user_profiles (user_id, display_name)
    values (v_owner_user_id, v_request.owner_name)
    on conflict (user_id) do nothing;
    v_owner_mode := 'membresia';
  else
    v_token := replace(gen_random_uuid()::text, '-', '')
               || replace(gen_random_uuid()::text, '-', '');
    insert into public.store_invitations
      (store_id, email, role, profiles, branch_id, token_hash, status,
       expires_at, invited_by)
    values
      (v_store.id, v_request.email, 'owner', '{}', null,
       encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'pendiente',
       now() + interval '14 days', auth.uid())
    returning * into v_invitation;
    v_owner_mode := 'invitacion';
  end if;
  perform set_config('app.platform_provisioning', '', true);

  update public.business_registration_requests
     set status = 'aceptada',
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         created_store_id = v_store.id,
         owner_user_id = v_owner_user_id,
         owner_invitation_id = v_invitation.id
   where id = v_request.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(),
     case when v_request.source = 'manual_superadmin'
          then 'platform_create_business'
          else 'business_registration_accept' end,
     'business_registration_requests', v_request.id,
     jsonb_build_object('folio', v_request.folio, 'slug', v_store.slug,
                        'plan_id', v_plan_id, 'sector_key', v_request.sector_key,
                        'owner_mode', v_owner_mode,
                        'owner_email', v_request.email));

  return jsonb_build_object(
    'request_id', v_request.id,
    'folio', v_request.folio,
    'status', 'aceptada',
    'store_id', v_store.id,
    'store_slug', v_store.slug,
    'store_name', v_store.name,
    'sector_key', v_request.sector_key,
    'plan_id', v_plan_id,
    'owner_mode', v_owner_mode,
    'owner_name', v_request.owner_name,
    'owner_email', v_request.email,
    'owner_phone', v_request.phone,
    'invitation_token', v_token,
    'invitation_expires_at', v_invitation.expires_at);
end;
$$;

revoke execute on function public.provision_business_store(uuid, text, text)
  from public, anon, authenticated;

create or replace function public.create_store_with_owner(
  p_name text,
  p_slug text,
  p_sector text default 'restaurante',
  p_accent_color text default null,
  p_municipality text default null,
  p_state text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_plan public.plans%rowtype;
  v_sector text;
  v_modules text[];
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear un establecimiento.';
  end if;
  if not public.is_platform_admin() then
    raise exception 'Los establecimientos nuevos se registran con el formulario «Registra tu negocio» y los aprueba la plataforma.';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre del establecimiento es obligatorio.';
  end if;
  v_sector := coalesce(nullif(lower(trim(p_sector)), ''), 'restaurante');

  begin
    insert into public.stores (slug, name, accent_color, sector, municipality, state)
    values (lower(trim(p_slug)), trim(p_name), p_accent_color,
            v_sector, p_municipality, p_state)
    returning id into v_store_id;
  exception when unique_violation then
    raise exception 'Ese identificador (slug) ya está en uso; elige otro.';
  end;

  insert into public.branches (store_id, name) values (v_store_id, 'Principal');
  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, auth.uid(), 'owner');

  select * into v_plan from public.plans
   where id = 'basico' and is_active;
  if found then
    select coalesce(array_agg(distinct mk), '{}'::text[]) into v_modules
      from (
        select module_key as mk from public.plan_modules
         where plan_id = v_plan.id
        union
        select mk from public.business_sectors bs,
                      unnest(bs.module_keys) as mk
         where bs.key = v_sector
           and exists (select 1 from public.modules m where m.key = mk)
      ) included;
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end,
       plan_name_snapshot, price_monthly_snapshot, limits_snapshot,
       modules_snapshot, grace_days_snapshot, snapshot_at)
    values
      (v_store_id, v_plan.id, 'trial', now(),
       now() + make_interval(days => v_plan.trial_days),
       v_plan.name, v_plan.price_monthly_mxn, v_plan.limits, v_modules,
       v_plan.grace_days, now());
    perform set_config('app.platform_provisioning', 'on', true);
    insert into public.store_modules
      (store_id, module_key, contracted, activated)
    select v_store_id, mk, false, true from unnest(v_modules) as mk
    on conflict (store_id, module_key) do update set activated = true;
    perform set_config('app.platform_provisioning', '', true);
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id)
  values (v_store_id, auth.uid(), 'create_store', 'stores', v_store_id);
  return v_store_id;
end;
$$;

-- Cambiar de plan = nueva contratación: snapshot nuevo del plan elegido,
-- conservando incluidos los módulos que el negocio ya tenía activados
-- (no se apaga nada de golpe; al renovar aplican las condiciones del
-- plan y los adicionales contratados). No extiende el vencimiento ni
-- cobra: el cobro se registra aparte.
create or replace function public.platform_change_store_plan(
  p_store_id uuid,
  p_plan_id text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_plan public.plans%rowtype;
  v_plan_id text := lower(trim(coalesce(p_plan_id, '')));
  v_subscription public.store_subscriptions%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
  v_modules text[];
begin
  perform public.require_platform_admin();
  select * into v_plan from public.plans
   where id = v_plan_id and is_active;
  if not found then
    raise exception 'Elige un plan válido.';
  end if;
  if length(v_reason) > 500 then
    raise exception 'El motivo puede tener hasta 500 caracteres.';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;

  select coalesce(array_agg(distinct mk), '{}'::text[]) into v_modules
    from (
      select module_key as mk from public.plan_modules
       where plan_id = v_plan_id
      union
      select module_key from public.store_modules
       where store_id = p_store_id and activated
    ) included;

  select * into v_subscription from public.store_subscriptions
   where store_id = p_store_id
     and status in ('trial', 'active', 'past_due')
   order by created_at desc limit 1 for update;
  if found then
    if v_subscription.plan_id = v_plan_id then
      raise exception 'El establecimiento ya tiene ese plan.';
    end if;
    update public.store_subscriptions set
      plan_id = v_plan_id,
      plan_name_snapshot = v_plan.name,
      price_monthly_snapshot = v_plan.price_monthly_mxn,
      limits_snapshot = v_plan.limits,
      modules_snapshot = v_modules,
      grace_days_snapshot = v_plan.grace_days,
      snapshot_at = now()
     where id = v_subscription.id;
  else
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end,
       plan_name_snapshot, price_monthly_snapshot, limits_snapshot,
       modules_snapshot, grace_days_snapshot, snapshot_at)
    values
      (p_store_id, v_plan_id, 'trial', now(),
       now() + make_interval(days => v_plan.trial_days),
       v_plan.name, v_plan.price_monthly_mxn, v_plan.limits, v_modules,
       v_plan.grace_days, now());
  end if;

  perform set_config('app.platform_provisioning', 'on', true);
  insert into public.store_modules (store_id, module_key, contracted, activated)
  select p_store_id, module_key, false, true
    from public.plan_modules where plan_id = v_plan_id
  on conflict (store_id, module_key) do update set activated = true;
  perform set_config('app.platform_provisioning', '', true);

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'platform_store_plan_change', 'stores',
     p_store_id,
     jsonb_build_object('slug', v_store.slug, 'plan_id', v_plan_id,
                        'previous_plan_id', v_subscription.plan_id,
                        'reason', v_reason));
  return jsonb_build_object('store_id', v_store.id, 'slug', v_store.slug,
                            'name', v_store.name, 'plan_id', v_plan_id);
end;
$$;

-- Suspender/activar establecimiento (manual, distinto de la suspensión
-- por falta de pago): la marca de plataforma salta la guarda de solo
-- lectura para poder reactivar una tienda vencida.
create or replace function public.platform_set_store_active(
  p_store_id uuid,
  p_is_active boolean,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  perform public.require_platform_admin();
  if p_is_active is null then
    raise exception 'Indica si el establecimiento queda activo o suspendido.';
  end if;
  if length(v_reason) > 500 then
    raise exception 'El motivo puede tener hasta 500 caracteres.';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  if v_store.is_active = p_is_active then
    raise exception 'El establecimiento ya está %.',
      case when p_is_active then 'activo' else 'suspendido' end;
  end if;
  perform set_config('app.platform_provisioning', 'on', true);
  update public.stores
     set is_active = p_is_active,
         is_open = case when p_is_active then is_open else false end
   where id = p_store_id
  returning * into v_store;
  perform set_config('app.platform_provisioning', '', true);
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(),
     case when p_is_active then 'platform_store_activate'
          else 'platform_store_suspend' end,
     'stores', p_store_id,
     jsonb_build_object('slug', v_store.slug, 'reason', v_reason));
  return jsonb_build_object('store_id', v_store.id, 'slug', v_store.slug,
                            'name', v_store.name, 'is_active', v_store.is_active);
end;
$$;

-- Lista de establecimientos con estado de suscripción y contacto del
-- propietario (para recordatorios). Sin datos privados del negocio.
create or replace function public.platform_list_stores()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.require_platform_admin();
  select coalesce(jsonb_agg(row_to_json(r)::jsonb
                            order by r.created_at desc), '[]'::jsonb)
    into v_result
    from (
      select s.id, s.slug, s.name, s.sector,
             coalesce(bs.label, s.sector) as sector_label,
             s.municipality, s.locality, s.is_active, s.is_public,
             s.created_at,
             sub.plan_id,
             coalesce(sub.plan_name_snapshot, p.name) as plan_name,
             sub.status as subscription_status,
             public.store_subscription_state(s.id) as subscription_state,
             sub.current_period_end,
             sub.price_monthly_snapshot,
             owner.user_id as owner_user_id,
             owner.email as owner_email,
             owner.display_name as owner_name,
             coalesce(req.phone, s.phone) as owner_phone,
             (owner.user_id is not null) as has_owner,
             pending_inv.email as pending_owner_email,
             (pending_inv.id is not null) as has_pending_owner_invitation,
             (select count(*) from public.store_members m
               where m.store_id = s.id and m.is_active) as member_count
        from public.stores s
        left join public.business_sectors bs on bs.key = s.sector
        left join lateral (
          select * from public.store_subscriptions ss
           where ss.store_id = s.id
             and ss.status in ('trial', 'active', 'past_due')
           order by ss.created_at desc limit 1
        ) sub on true
        left join public.plans p on p.id = sub.plan_id
        left join lateral (
          select m.user_id, lower(trim(u.email)) as email,
                 coalesce(nullif(trim(up.display_name), ''), '') as display_name
            from public.store_members m
            join auth.users u on u.id = m.user_id
            left join public.user_profiles up on up.user_id = m.user_id
           where m.store_id = s.id and m.role = 'owner' and m.is_active
           order by m.created_at limit 1
        ) owner on true
        left join lateral (
          select r.phone from public.business_registration_requests r
           where r.created_store_id = s.id and r.status = 'aceptada'
           order by r.created_at desc limit 1
        ) req on true
        left join lateral (
          select i.id, i.email
            from public.store_invitations i
           where i.store_id = s.id and i.role = 'owner'
             and i.status = 'pendiente' and i.expires_at > now()
           order by i.created_at desc limit 1
        ) pending_inv on true
       order by s.created_at desc
       limit 500
    ) r;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7) Tienda pública oculta al suspenderse la suscripción
-- Mismas columnas que las definiciones vigentes; solo se agrega la
-- condición de suscripción. Agenda/alojamiento/eventos ya consultan
-- store_module_activated, que ahora incluye el estado.
-- ---------------------------------------------------------------------------
create or replace view public.marketplace_stores as
select
  s.id, s.slug, s.name, s.accent_color, s.sector, s.municipality,
  s.locality, s.state, s.public_description, s.schedule, s.is_open,
  s.accepts_public_requests, s.public_payment_methods, s.offers_delivery,
  s.delivery_fee, s.delivery_minimum, s.delivery_zones, s.offers_pickup,
  s.offers_dine_in, s.prep_time_minutes, s.contact_phone,
  s.contact_whatsapp, s.cover_image_url, s.logo_image_url,
  public.store_module_activated(s.id, 'agenda') as agenda_enabled,
  coalesce(st.accepts_online_appointments, false)
    as accepts_online_appointments,
  coalesce(st.min_notice_minutes, 60) as agenda_min_notice_minutes,
  coalesce(st.horizon_days, 30) as agenda_horizon_days,
  coalesce(st.cancel_notice_minutes, 120) as agenda_cancel_notice_minutes,
  public.store_module_activated(s.id, 'alojamiento') as lodging_enabled,
  coalesce(ls.accepts_online, false) as accepts_online_lodging,
  to_char(coalesce(ls.checkin_time, '15:00'::time), 'HH24:MI')
    as lodging_checkin_time,
  to_char(coalesce(ls.checkout_time, '12:00'::time), 'HH24:MI')
    as lodging_checkout_time,
  coalesce(ls.min_nights, 1) as lodging_min_nights,
  coalesce(ls.max_nights, 30) as lodging_max_nights,
  coalesce(ls.min_notice_days, 0) as lodging_min_notice_days,
  coalesce(ls.horizon_days, 180) as lodging_horizon_days,
  coalesce(ls.cancel_notice_hours, 48) as lodging_cancel_notice_hours,
  coalesce(ls.deposit_type, 'ninguno') as lodging_deposit_type,
  coalesce(ls.deposit_value, 0) as lodging_deposit_value,
  public.store_module_activated(s.id, 'eventos') as events_enabled,
  coalesce(es.accepts_online, false) as accepts_online_events,
  coalesce(es.min_notice_hours, 0) as event_min_notice_hours,
  coalesce(es.horizon_days, 180) as event_horizon_days,
  coalesce(es.cancel_notice_hours, 24) as event_cancel_notice_hours
from public.stores s
left join public.agenda_settings st on st.store_id = s.id
left join public.lodging_settings ls on ls.store_id = s.id
left join public.event_settings es on es.store_id = s.id
where s.is_public and s.is_active
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_branches as
select b.id, b.store_id, b.name, b.address
from public.branches b
join public.stores s on s.id = b.store_id
where s.is_public and s.is_active and b.is_active
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_categories as
select c.id, c.store_id, c.name, c.sort_order, c.image_url
from public.categories c
join public.stores s on s.id = c.store_id
where s.is_public and s.is_active and c.is_active
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_products as
select
  p.id, p.store_id, p.category_id, p.name, p.description, p.kind,
  p.price, p.unit, p.image_url, p.is_available, p.is_featured
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active and not p.is_supply
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_promotions as
select
  pr.id, pr.store_id, pr.name, pr.description, pr.discount_type,
  pr.discount_value, pr.starts_at, pr.ends_at
from public.promotions pr
join public.stores s on s.id = pr.store_id
where s.is_public and s.is_active and pr.is_active
  and (pr.starts_at is null or pr.starts_at <= now())
  and (pr.ends_at is null or pr.ends_at >= now())
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_product_variants as
select
  v.id, v.product_id, v.store_id, v.name,
  (p.price + v.price_delta) as price, v.is_available, v.sort_order
from public.product_variants v
join public.products p
  on p.id = v.product_id and p.store_id = v.store_id
join public.stores s on s.id = v.store_id
where s.is_public and s.is_active and p.is_active and v.is_active
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_product_extras as
select
  e.id, e.product_id, e.store_id, e.name, e.price, e.is_available,
  e.sort_order
from public.product_extras e
join public.products p
  on p.id = e.product_id and p.store_id = e.store_id
join public.stores s on s.id = e.store_id
where s.is_public and s.is_active and p.is_active and e.is_active
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_product_choice_groups as
select
  g.id, g.product_id, g.store_id, g.name, g.kitchen_label,
  g.is_required, g.min_selections, g.max_selections, g.sort_order
from public.product_choice_groups g
join public.products p
  on p.id = g.product_id and p.store_id = g.store_id
join public.stores s on s.id = g.store_id
where s.is_public and s.is_active and p.is_active and g.is_active
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_product_choice_options as
select
  o.id, o.group_id, o.product_id, o.store_id, o.name, o.price,
  o.is_available, o.sort_order
from public.product_choice_options o
join public.product_choice_groups g
  on g.id = o.group_id and g.store_id = o.store_id
join public.products p
  on p.id = o.product_id and p.store_id = o.store_id
join public.stores s on s.id = o.store_id
where s.is_public and s.is_active and p.is_active
  and g.is_active and o.is_active
  and public.store_publicly_visible(s.id);

create or replace view public.marketplace_product_choice_variant_limits as
select l.group_id, l.product_id, l.store_id, l.variant_id, l.max_selections
from public.product_choice_variant_limits l
join public.product_choice_groups g
  on g.id = l.group_id and g.store_id = l.store_id
join public.product_variants v
  on v.id = l.variant_id and v.store_id = l.store_id
join public.products p
  on p.id = l.product_id and p.store_id = l.store_id
join public.stores s on s.id = l.store_id
where s.is_public and s.is_active and p.is_active
  and g.is_active and v.is_active
  and public.store_publicly_visible(s.id);

revoke all on public.marketplace_stores, public.marketplace_branches,
  public.marketplace_categories, public.marketplace_products,
  public.marketplace_promotions, public.marketplace_product_variants,
  public.marketplace_product_extras,
  public.marketplace_product_choice_groups,
  public.marketplace_product_choice_options,
  public.marketplace_product_choice_variant_limits from public;
grant select on public.marketplace_stores, public.marketplace_branches,
  public.marketplace_categories, public.marketplace_products,
  public.marketplace_promotions, public.marketplace_product_variants,
  public.marketplace_product_extras,
  public.marketplace_product_choice_groups,
  public.marketplace_product_choice_options,
  public.marketplace_product_choice_variant_limits
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8) RPC del superadministrador: planes, adicionales y cobros
-- ---------------------------------------------------------------------------
create or replace function public.platform_list_plans()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_platform_admin();
  return jsonb_build_object(
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description,
        'price_monthly_mxn', p.price_monthly_mxn, 'limits', p.limits,
        'trial_days', p.trial_days, 'grace_days', p.grace_days,
        'is_active', p.is_active, 'is_provisional', p.is_provisional,
        'sort_order', p.sort_order,
        'module_keys', coalesce((
          select jsonb_agg(pm.module_key order by pm.module_key)
            from public.plan_modules pm where pm.plan_id = p.id),
          '[]'::jsonb),
        'subscriber_count', (
          select count(*) from public.store_subscriptions ss
           where ss.plan_id = p.id
             and ss.status in ('trial', 'active', 'past_due'))
      ) order by p.sort_order, p.price_monthly_mxn)
      from public.plans p), '[]'::jsonb),
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', m.key, 'name', m.name, 'description', m.description,
        'sector', m.sector, 'is_addon', m.is_addon,
        'addon_price_monthly_mxn', m.addon_price_monthly_mxn,
        'contracted_count', (
          select count(*) from public.store_modules sm
           where sm.module_key = m.key and sm.contracted)
      ) order by m.sort_order, m.name)
      from public.modules m), '[]'::jsonb));
end;
$$;

create or replace function public.platform_save_plan(
  p_id text,
  p_name text,
  p_description text,
  p_price_monthly_mxn numeric,
  p_limits jsonb,
  p_trial_days integer,
  p_grace_days integer,
  p_is_active boolean,
  p_is_provisional boolean,
  p_module_keys text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := lower(trim(coalesce(p_id, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_limits jsonb := coalesce(p_limits, '{}'::jsonb);
  v_key text;
  v_value jsonb;
  v_previous public.plans%rowtype;
  v_created boolean;
begin
  perform public.require_platform_admin();
  if v_id !~ '^[a-z0-9][a-z0-9_-]{2,39}$' then
    raise exception 'El identificador del plan solo puede llevar letras minúsculas, números, guiones y guion bajo (de 3 a 40 caracteres).';
  end if;
  if length(v_name) not between 2 and 80 then
    raise exception 'Escribe el nombre del plan (de 2 a 80 caracteres).';
  end if;
  if length(trim(coalesce(p_description, ''))) > 300 then
    raise exception 'La descripción del plan puede tener hasta 300 caracteres.';
  end if;
  if p_price_monthly_mxn is null or p_price_monthly_mxn < 0
     or p_price_monthly_mxn > 100000 then
    raise exception 'Escribe un precio mensual válido (de $0 a $100,000).';
  end if;
  if p_trial_days is null or p_trial_days not between 0 and 365 then
    raise exception 'Los días de prueba deben estar entre 0 y 365.';
  end if;
  if p_grace_days is null or p_grace_days not between 0 and 90 then
    raise exception 'Los días de gracia deben estar entre 0 y 90.';
  end if;
  if jsonb_typeof(v_limits) <> 'object' then
    raise exception 'Los límites del plan no son válidos.';
  end if;
  for v_key, v_value in select * from jsonb_each(v_limits) loop
    if v_key not in ('branches', 'users', 'products',
                     'operations_monthly') then
      raise exception 'Límite no reconocido: %.', v_key;
    end if;
    if v_value <> 'null'::jsonb
       and (jsonb_typeof(v_value) <> 'number'
            or (v_value #>> '{}')::numeric
               <> floor((v_value #>> '{}')::numeric)
            or (v_value #>> '{}')::numeric < 0
            or (v_value #>> '{}')::numeric > 1000000) then
      raise exception 'El límite % debe ser un número entero o quedar sin límite.', v_key;
    end if;
    if v_key in ('branches', 'users') and v_value <> 'null'::jsonb
       and (v_value #>> '{}')::integer < 1 then
      raise exception 'El plan debe permitir al menos 1 sucursal y 1 usuario.';
    end if;
  end loop;
  if exists (select 1 from unnest(coalesce(p_module_keys, '{}')) as mk
              where not exists (select 1 from public.modules m
                                 where m.key = mk)) then
    raise exception 'Uno de los módulos elegidos no existe.';
  end if;

  select * into v_previous from public.plans where id = v_id;
  v_created := not found;
  insert into public.plans
    (id, name, description, price_monthly_mxn, limits, trial_days,
     grace_days, is_active, is_provisional, sort_order)
  values
    (v_id, v_name, trim(coalesce(p_description, '')),
     p_price_monthly_mxn, v_limits, p_trial_days, p_grace_days,
     coalesce(p_is_active, true), coalesce(p_is_provisional, false),
     coalesce(v_previous.sort_order, 100))
  on conflict (id) do update set
    name = excluded.name,
    description = excluded.description,
    price_monthly_mxn = excluded.price_monthly_mxn,
    limits = excluded.limits,
    trial_days = excluded.trial_days,
    grace_days = excluded.grace_days,
    is_active = excluded.is_active,
    is_provisional = excluded.is_provisional;

  delete from public.plan_modules where plan_id = v_id;
  insert into public.plan_modules (plan_id, module_key)
  select v_id, mk from unnest(coalesce(p_module_keys, '{}')) as mk
  on conflict do nothing;

  -- Editar el plan NO toca suscripciones existentes (snapshot): aplica a
  -- altas nuevas, cambios de plan y renovaciones.
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (null, auth.uid(),
     case when v_created then 'platform_plan_create'
          else 'platform_plan_update' end,
     'plans', null,
     jsonb_build_object(
       'plan_id', v_id, 'name', v_name,
       'price_monthly_mxn', p_price_monthly_mxn,
       'previous_price_monthly_mxn', v_previous.price_monthly_mxn,
       'limits', v_limits, 'trial_days', p_trial_days,
       'grace_days', p_grace_days,
       'is_active', coalesce(p_is_active, true),
       'module_keys', to_jsonb(coalesce(p_module_keys, '{}'))));
  return jsonb_build_object('plan_id', v_id, 'created', v_created);
end;
$$;

create or replace function public.platform_save_module_addon(
  p_module_key text,
  p_addon_price_monthly_mxn numeric,
  p_is_addon boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_module public.modules%rowtype;
begin
  perform public.require_platform_admin();
  select * into v_module from public.modules
   where key = lower(trim(coalesce(p_module_key, ''))) for update;
  if not found then
    raise exception 'El módulo no existe.';
  end if;
  if p_addon_price_monthly_mxn is null
     or p_addon_price_monthly_mxn < 0
     or p_addon_price_monthly_mxn > 100000 then
    raise exception 'Escribe un precio mensual válido para el módulo adicional.';
  end if;
  update public.modules set
    addon_price_monthly_mxn = p_addon_price_monthly_mxn,
    is_addon = coalesce(p_is_addon, is_addon)
   where key = v_module.key;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (null, auth.uid(), 'platform_module_addon_update', 'modules', null,
     jsonb_build_object(
       'module_key', v_module.key,
       'addon_price_monthly_mxn', p_addon_price_monthly_mxn,
       'previous_addon_price_monthly_mxn',
         v_module.addon_price_monthly_mxn,
       'is_addon', coalesce(p_is_addon, v_module.is_addon)));
  return jsonb_build_object('module_key', v_module.key);
end;
$$;

-- Suscripciones de todos los establecimientos para cobrar y dar
-- seguimiento. Solo datos de plataforma: nada de ventas/clientes/caja.
create or replace function public.platform_list_subscriptions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.require_platform_admin();
  select coalesce(jsonb_agg(row_to_json(r)::jsonb
                            order by r.current_period_end nulls last,
                                     r.store_name), '[]'::jsonb)
    into v_result
    from (
      select s.id as store_id, s.slug as store_slug, s.name as store_name,
             s.sector, s.municipality, s.is_active as store_is_active,
             sub.id as subscription_id, sub.plan_id,
             coalesce(sub.plan_name_snapshot, p.name) as plan_name,
             sub.status as subscription_status,
             public.store_subscription_state(s.id) as state,
             sub.current_period_start, sub.current_period_end,
             case when sub.current_period_end is null then null
                  else sub.current_period_end + make_interval(
                    days => coalesce(sub.grace_days_snapshot,
                                     p.grace_days, 7)) end as grace_end,
             coalesce(sub.price_monthly_snapshot,
                      p.price_monthly_mxn, 0) as price_monthly_mxn,
             coalesce(addons.total, 0) as addons_monthly_mxn,
             coalesce(sub.price_monthly_snapshot,
                      p.price_monthly_mxn, 0)
               + coalesce(addons.total, 0) as monthly_total_mxn,
             coalesce(addons.items, '[]'::jsonb) as addons,
             coalesce(sub.limits_snapshot, p.limits, '{}'::jsonb) as limits,
             public.store_usage(s.id) as usage,
             owner.email as owner_email,
             owner.display_name as owner_name,
             coalesce(req.phone, s.phone) as owner_phone,
             (select count(*) from public.subscription_requests sr
               where sr.store_id = s.id and sr.status = 'pendiente')
               as pending_requests,
             (select max(sp.paid_at) from public.subscription_payments sp
               where sp.store_id = s.id) as last_paid_at
        from public.stores s
        left join lateral (
          select * from public.store_subscriptions ss
           where ss.store_id = s.id
             and ss.status in ('trial', 'active', 'past_due')
           order by ss.created_at desc limit 1
        ) sub on true
        left join public.plans p on p.id = sub.plan_id
        left join lateral (
          select sum(coalesce(sm.addon_price_snapshot,
                              m.addon_price_monthly_mxn, 0)) as total,
                 jsonb_agg(jsonb_build_object(
                   'module_key', sm.module_key, 'name', m.name,
                   'price_monthly_mxn',
                     coalesce(sm.addon_price_snapshot,
                              m.addon_price_monthly_mxn, 0),
                   'activated', sm.activated)
                   order by m.sort_order, m.name) as items
            from public.store_modules sm
            join public.modules m on m.key = sm.module_key
           where sm.store_id = s.id and sm.contracted
        ) addons on true
        left join lateral (
          select lower(trim(u.email)) as email,
                 coalesce(nullif(trim(up.display_name), ''), '')
                   as display_name
            from public.store_members mem
            join auth.users u on u.id = mem.user_id
            left join public.user_profiles up on up.user_id = mem.user_id
           where mem.store_id = s.id and mem.role = 'owner'
             and mem.is_active
           order by mem.created_at limit 1
        ) owner on true
        left join lateral (
          select r.phone from public.business_registration_requests r
           where r.created_store_id = s.id and r.status = 'aceptada'
           order by r.created_at desc limit 1
        ) req on true
       limit 500
    ) r;
  return v_result;
end;
$$;

create or replace function public.platform_billing_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_platform_admin();
  return jsonb_build_object(
    'income_by_month', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', to_char(monthly.month_start, 'YYYY-MM'),
        'total_mxn', monthly.total_mxn,
        'payments', monthly.payments) order by monthly.month_start)
      from (
        select month_start,
               coalesce(sum(sp.amount_mxn), 0) as total_mxn,
               count(sp.id) as payments
          from generate_series(
                 date_trunc('month', current_date) - interval '11 months',
                 date_trunc('month', current_date),
                 interval '1 month') as month_start
          left join public.subscription_payments sp
            on date_trunc('month', sp.paid_at) = month_start
         group by month_start
      ) monthly), '[]'::jsonb),
    'due_next_7_days', (
      select count(*) from public.store_subscriptions ss
       where ss.status in ('trial', 'active', 'past_due')
         and ss.current_period_end between now()
             and now() + interval '7 days'),
    'in_grace', (
      select count(*) from public.stores s
       where public.store_subscription_state(s.id) = 'gracia'),
    'suspended', (
      select count(*) from public.stores s
       where public.store_subscription_state(s.id) = 'suspendida'),
    'pending_requests', (
      select count(*) from public.subscription_requests
       where status = 'pendiente'));
end;
$$;

create or replace function public.platform_list_subscription_payments(
  p_store_id uuid default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.require_platform_admin();
  select coalesce(jsonb_agg(row_to_json(r)::jsonb
                            order by r.paid_at desc, r.created_at desc),
                  '[]'::jsonb)
    into v_result
    from (
      select sp.id, sp.store_id, s.name as store_name, s.slug as store_slug,
             sp.folio, sp.amount_mxn, sp.method, sp.paid_at, sp.months,
             sp.period_start, sp.period_end, sp.note, sp.created_at
        from public.subscription_payments sp
        join public.stores s on s.id = sp.store_id
       where p_store_id is null or sp.store_id = p_store_id
       order by sp.paid_at desc, sp.created_at desc
       limit least(greatest(coalesce(p_limit, 100), 1), 500)
    ) r;
  return v_result;
end;
$$;

-- Registrar un pago recibido (efectivo/transferencia/otro) y extender el
-- vencimiento. Sin pasarela: el dinero ya se recibió fuera de la app.
-- Renovar (la prueba convierte a pago o el periodo ya venció) aplica las
-- condiciones actuales del plan y precios actuales de adicionales;
-- pagar por adelantado conserva las condiciones contratadas.
create or replace function public.platform_record_subscription_payment(
  p_store_id uuid,
  p_amount_mxn numeric,
  p_method text,
  p_paid_at date,
  p_months integer default 1,
  p_note text default '',
  p_confirm_refresh boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_sub public.store_subscriptions%rowtype;
  v_plan public.plans%rowtype;
  v_method text := lower(trim(coalesce(p_method, '')));
  v_note text := trim(coalesce(p_note, ''));
  v_paid_ts timestamptz;
  v_base timestamptz;
  v_new_end timestamptz;
  v_refresh boolean;
  v_at_risk text[];
  v_addons_total numeric;
  v_expected numeric;
  v_folio text;
  v_payment public.subscription_payments%rowtype;
  v_warnings text[] := '{}';
  v_usage jsonb;
  v_key text;
  v_limit integer;
begin
  perform public.require_platform_admin();
  if p_amount_mxn is null or p_amount_mxn < 0 or p_amount_mxn > 1000000 then
    raise exception 'Escribe el monto recibido (puede ser $0 si es un mes de cortesía).';
  end if;
  if v_method not in ('efectivo', 'transferencia', 'otro') then
    raise exception 'Elige cómo te pagaron: efectivo, transferencia u otro.';
  end if;
  if p_paid_at is null or p_paid_at > current_date + 1 then
    raise exception 'Escribe la fecha en que recibiste el pago.';
  end if;
  if p_months is null or p_months not between 1 and 24 then
    raise exception 'El pago debe cubrir entre 1 y 24 meses.';
  end if;
  if length(v_note) > 500 then
    raise exception 'La nota puede tener hasta 500 caracteres.';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  select * into v_sub from public.store_subscriptions
   where store_id = p_store_id
     and status in ('trial', 'active', 'past_due')
   order by created_at desc limit 1 for update;
  if not found then
    raise exception 'Este establecimiento no tiene suscripción. Primero asígnale un plan en Establecimientos.';
  end if;
  select * into v_plan from public.plans where id = v_sub.plan_id;

  v_paid_ts := p_paid_at::timestamp at time zone 'America/Mexico_City';
  v_refresh := v_sub.status = 'trial'
               or v_sub.current_period_end is null
               or v_sub.current_period_end <= now();
  if v_sub.current_period_end is not null
     and v_sub.current_period_end > now() then
    -- Por adelantado (o durante la prueba): el mes pagado empieza cuando
    -- termina el periodo actual; no se pierden días.
    v_base := v_sub.current_period_end;
  else
    -- Vencido: si pagó después de vencer, el periodo empieza el día del
    -- pago (los días de gracia no se cobran); si el pago cubre el
    -- vencimiento, la continuidad se conserva.
    v_base := greatest(coalesce(v_sub.current_period_end, v_paid_ts),
                       v_paid_ts);
  end if;
  v_new_end := v_base + make_interval(months => p_months);

  if v_refresh then
    -- Módulos incluidos en el snapshot que el plan actual ya no incluye
    -- y no están contratados como adicionales: dejarían de estar
    -- incluidos al renovar. Se exige confirmación explícita.
    select coalesce(array_agg(m.name order by m.name), '{}'::text[])
      into v_at_risk
      from public.store_modules sm
      join public.modules m on m.key = sm.module_key
     where sm.store_id = p_store_id and sm.activated
       and not sm.contracted
       and v_sub.modules_snapshot is not null
       and sm.module_key = any (v_sub.modules_snapshot)
       and not exists (select 1 from public.plan_modules pm
                        where pm.plan_id = v_sub.plan_id
                          and pm.module_key = sm.module_key);
    if cardinality(v_at_risk) > 0
       and not coalesce(p_confirm_refresh, false) then
      raise exception 'Al renovar se aplican las condiciones actuales del plan «%» y estos módulos dejarían de estar incluidos: %. Contrátalos como adicionales antes de cobrar o confirma el cobro para continuar.',
        coalesce(v_plan.name, v_sub.plan_id),
        array_to_string(v_at_risk, ', ');
    end if;
  end if;

  select coalesce(sum(coalesce(sm.addon_price_snapshot,
                               m.addon_price_monthly_mxn, 0)), 0)
    into v_addons_total
    from public.store_modules sm
    join public.modules m on m.key = sm.module_key
   where sm.store_id = p_store_id and sm.contracted;
  v_expected := (coalesce(case when v_refresh
                               then v_plan.price_monthly_mxn
                               else v_sub.price_monthly_snapshot end,
                          v_plan.price_monthly_mxn, 0)
                 + v_addons_total) * p_months;

  v_folio := 'SUS-' || lpad(
    nextval('public.subscription_payment_folio_seq')::text, 6, '0');
  insert into public.subscription_payments
    (store_id, subscription_id, folio, amount_mxn, method, paid_at,
     months, period_start, period_end, note, recorded_by)
  values
    (p_store_id, v_sub.id, v_folio, p_amount_mxn, v_method, p_paid_at,
     p_months, v_base, v_new_end, v_note, auth.uid())
  returning * into v_payment;

  perform set_config('app.platform_provisioning', 'on', true);
  if v_refresh then
    update public.store_subscriptions set
      status = 'active',
      current_period_start = case
        when v_sub.status = 'trial'
          then coalesce(current_period_start, now())
        else v_base end,
      current_period_end = v_new_end,
      plan_name_snapshot = v_plan.name,
      price_monthly_snapshot = v_plan.price_monthly_mxn,
      limits_snapshot = v_plan.limits,
      modules_snapshot = coalesce((
        select array_agg(module_key) from public.plan_modules
         where plan_id = v_sub.plan_id), '{}'::text[]),
      grace_days_snapshot = v_plan.grace_days,
      snapshot_at = now()
     where id = v_sub.id;
    -- Adicionales contratados: precio actual desde la renovación.
    update public.store_modules sm set
      addon_price_snapshot = m.addon_price_monthly_mxn
      from public.modules m
     where m.key = sm.module_key
       and sm.store_id = p_store_id and sm.contracted;
    -- Avisos si el uso actual supera los límites renovados (no se borra
    -- nada; solo no podrá crear más hasta ampliar).
    v_usage := public.store_usage(p_store_id);
    foreach v_key in array array['branches', 'users', 'products',
                                 'operations_monthly'] loop
      if v_plan.limits -> v_key is not null
         and v_plan.limits -> v_key <> 'null'::jsonb then
        v_limit := (v_plan.limits ->> v_key)::integer;
        if (v_usage ->> v_key)::integer > v_limit then
          v_warnings := v_warnings || format(
            'Su uso actual de %s (%s) supera el límite renovado (%s): no podrá crear más hasta ampliar su plan.',
            v_key, v_usage ->> v_key, v_limit);
        end if;
      end if;
    end loop;
  else
    update public.store_subscriptions set
      status = 'active',
      current_period_end = v_new_end
     where id = v_sub.id;
  end if;
  perform set_config('app.platform_provisioning', '', true);

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'platform_subscription_payment',
     'subscription_payments', v_payment.id,
     jsonb_build_object(
       'slug', v_store.slug, 'folio', v_folio,
       'amount_mxn', p_amount_mxn, 'method', v_method,
       'paid_at', p_paid_at, 'months', p_months,
       'period_start', v_base, 'period_end', v_new_end,
       'refreshed_conditions', v_refresh, 'note', v_note));

  return jsonb_build_object(
    'payment_id', v_payment.id, 'folio', v_folio,
    'store_id', p_store_id, 'store_name', v_store.name,
    'amount_mxn', p_amount_mxn, 'method', v_method,
    'paid_at', p_paid_at, 'months', p_months,
    'period_start', v_base, 'period_end', v_new_end,
    'state', public.store_subscription_state(p_store_id),
    'refreshed_conditions', v_refresh,
    'expected_amount_mxn', v_expected,
    'amount_matches_expected', p_amount_mxn = v_expected,
    'warnings', to_jsonb(v_warnings));
end;
$$;

-- Contratar o retirar un módulo adicional (acción comercial trazada).
create or replace function public.platform_set_store_addon(
  p_store_id uuid,
  p_module_key text,
  p_contracted boolean,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_module public.modules%rowtype;
  v_sub public.store_subscriptions%rowtype;
  v_note text := trim(coalesce(p_note, ''));
begin
  perform public.require_platform_admin();
  if p_contracted is null then
    raise exception 'Indica si el módulo queda contratado o se retira.';
  end if;
  if length(v_note) > 500 then
    raise exception 'La nota puede tener hasta 500 caracteres.';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  select * into v_module from public.modules
   where key = lower(trim(coalesce(p_module_key, '')));
  if not found then
    raise exception 'El módulo no existe.';
  end if;
  v_sub := public.live_subscription(p_store_id);
  if v_sub.id is null then
    raise exception 'Este establecimiento no tiene suscripción. Primero asígnale un plan.';
  end if;
  if p_contracted and v_sub.modules_snapshot is not null
     and v_module.key = any (v_sub.modules_snapshot) then
    raise exception 'El módulo «%» ya está incluido en su plan contratado; no hace falta cobrarlo como adicional.', v_module.name;
  end if;
  if p_contracted and not v_module.is_addon then
    raise exception 'El módulo «%» no se vende como adicional; viene con los planes.', v_module.name;
  end if;

  perform set_config('app.platform_provisioning', 'on', true);
  if p_contracted then
    insert into public.store_modules
      (store_id, module_key, contracted, activated,
       addon_price_snapshot, contracted_at)
    values
      (p_store_id, v_module.key, true, true,
       v_module.addon_price_monthly_mxn, now())
    on conflict (store_id, module_key) do update set
      contracted = true, activated = true,
      addon_price_snapshot = excluded.addon_price_snapshot,
      contracted_at = now();
  else
    update public.store_modules set
      contracted = false,
      addon_price_snapshot = null,
      contracted_at = null,
      activated = case
        when v_sub.modules_snapshot is not null
             and v_module.key = any (v_sub.modules_snapshot)
          then activated else false end
     where store_id = p_store_id and module_key = v_module.key;
  end if;
  perform set_config('app.platform_provisioning', '', true);

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(),
     case when p_contracted then 'platform_addon_contract'
          else 'platform_addon_remove' end,
     'store_modules', p_store_id,
     jsonb_build_object('slug', v_store.slug,
                        'module_key', v_module.key,
                        'addon_price_monthly_mxn',
                          v_module.addon_price_monthly_mxn,
                        'note', v_note));
  return jsonb_build_object(
    'store_id', p_store_id, 'module_key', v_module.key,
    'contracted', p_contracted,
    'addon_price_monthly_mxn', v_module.addon_price_monthly_mxn);
end;
$$;

-- Ajuste manual del vencimiento (extender prueba, cortesía, corrección).
create or replace function public.platform_adjust_subscription_end(
  p_store_id uuid,
  p_new_end date,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_sub public.store_subscriptions%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
  v_new_end timestamptz;
begin
  perform public.require_platform_admin();
  if p_new_end is null then
    raise exception 'Escribe la nueva fecha de vencimiento.';
  end if;
  if length(v_reason) < 5 or length(v_reason) > 500 then
    raise exception 'Escribe el motivo del ajuste (de 5 a 500 caracteres).';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  select * into v_sub from public.store_subscriptions
   where store_id = p_store_id
     and status in ('trial', 'active', 'past_due')
   order by created_at desc limit 1 for update;
  if not found then
    raise exception 'Este establecimiento no tiene suscripción. Primero asígnale un plan.';
  end if;
  v_new_end := (p_new_end + 1)::timestamp
               at time zone 'America/Mexico_City';
  update public.store_subscriptions
     set current_period_end = v_new_end
   where id = v_sub.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'platform_subscription_adjust_end',
     'store_subscriptions', v_sub.id,
     jsonb_build_object('slug', v_store.slug,
                        'previous_period_end', v_sub.current_period_end,
                        'new_period_end', v_new_end,
                        'reason', v_reason));
  return jsonb_build_object(
    'store_id', p_store_id, 'period_end', v_new_end,
    'state', public.store_subscription_state(p_store_id));
end;
$$;

create or replace function public.platform_list_subscription_requests(
  p_status text default 'pendiente'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_status text := lower(trim(coalesce(p_status, 'pendiente')));
begin
  perform public.require_platform_admin();
  if v_status not in ('pendiente', 'atendida', 'rechazada', 'todas') then
    raise exception 'Elige un estado válido para las solicitudes.';
  end if;
  select coalesce(jsonb_agg(row_to_json(r)::jsonb
                            order by r.created_at desc), '[]'::jsonb)
    into v_result
    from (
      select sr.id, sr.store_id, s.name as store_name, s.slug as store_slug,
             sr.kind, sr.plan_id, p.name as plan_name,
             sr.module_key, m.name as module_name, sr.message, sr.status,
             sr.resolution_note, sr.created_at, sr.resolved_at,
             coalesce(req.phone, s.phone) as owner_phone,
             owner.email as owner_email, owner.display_name as owner_name
        from public.subscription_requests sr
        join public.stores s on s.id = sr.store_id
        left join public.plans p on p.id = sr.plan_id
        left join public.modules m on m.key = sr.module_key
        left join lateral (
          select r.phone from public.business_registration_requests r
           where r.created_store_id = s.id and r.status = 'aceptada'
           order by r.created_at desc limit 1
        ) req on true
        left join lateral (
          select lower(trim(u.email)) as email,
                 coalesce(nullif(trim(up.display_name), ''), '')
                   as display_name
            from public.store_members mem
            join auth.users u on u.id = mem.user_id
            left join public.user_profiles up on up.user_id = mem.user_id
           where mem.store_id = s.id and mem.role = 'owner'
             and mem.is_active
           order by mem.created_at limit 1
        ) owner on true
       where v_status = 'todas' or sr.status = v_status
       order by sr.created_at desc
       limit 200
    ) r;
  return v_result;
end;
$$;

create or replace function public.platform_resolve_subscription_request(
  p_request_id uuid,
  p_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.subscription_requests%rowtype;
  v_status text := lower(trim(coalesce(p_status, '')));
  v_note text := trim(coalesce(p_note, ''));
begin
  perform public.require_platform_admin();
  if v_status not in ('atendida', 'rechazada') then
    raise exception 'Marca la solicitud como atendida o rechazada.';
  end if;
  if length(v_note) > 500 then
    raise exception 'La nota puede tener hasta 500 caracteres.';
  end if;
  select * into v_request from public.subscription_requests
   where id = p_request_id for update;
  if not found then
    raise exception 'La solicitud no existe.';
  end if;
  if v_request.status <> 'pendiente' then
    raise exception 'Esta solicitud ya fue atendida (%).', v_request.status;
  end if;
  update public.subscription_requests set
    status = v_status, resolved_by = auth.uid(), resolved_at = now(),
    resolution_note = v_note
   where id = p_request_id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_request.store_id, auth.uid(),
     'platform_subscription_request_resolve',
     'subscription_requests', p_request_id,
     jsonb_build_object('kind', v_request.kind,
                        'plan_id', v_request.plan_id,
                        'module_key', v_request.module_key,
                        'status', v_status, 'note', v_note));
  return jsonb_build_object('request_id', p_request_id,
                            'status', v_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9) RPC del negocio: ver su suscripción y solicitar ampliación
-- ---------------------------------------------------------------------------
create or replace function public.get_my_subscription(p_store_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub public.store_subscriptions%rowtype;
  v_plan public.plans%rowtype;
begin
  if auth.uid() is null
     or not public.has_store_permission(p_store_id, 'plans.read') then
    raise exception 'Sin acceso a la suscripción de este establecimiento.';
  end if;
  v_sub := public.live_subscription(p_store_id);
  select * into v_plan from public.plans where id = v_sub.plan_id;
  return jsonb_build_object(
    'store_id', p_store_id,
    'state', public.store_subscription_state(p_store_id),
    'subscription', case when v_sub.id is null then null
      else jsonb_build_object(
        'id', v_sub.id, 'plan_id', v_sub.plan_id,
        'plan_name', coalesce(v_sub.plan_name_snapshot, v_plan.name),
        'status', v_sub.status,
        'price_monthly_mxn', coalesce(v_sub.price_monthly_snapshot,
                                      v_plan.price_monthly_mxn, 0),
        'limits', coalesce(v_sub.limits_snapshot, v_plan.limits,
                           '{}'::jsonb),
        'current_period_start', v_sub.current_period_start,
        'current_period_end', v_sub.current_period_end,
        'grace_days', coalesce(v_sub.grace_days_snapshot,
                               v_plan.grace_days, 7),
        'grace_end', case when v_sub.current_period_end is null then null
          else v_sub.current_period_end + make_interval(
            days => coalesce(v_sub.grace_days_snapshot,
                             v_plan.grace_days, 7)) end,
        'snapshot_at', v_sub.snapshot_at)
      end,
    'usage', public.store_usage(p_store_id),
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', m.key, 'name', m.name, 'description', m.description,
        'sector', m.sector, 'is_addon', m.is_addon,
        'addon_price_monthly_mxn', m.addon_price_monthly_mxn,
        'included', v_sub.modules_snapshot is not null
                    and m.key = any (v_sub.modules_snapshot),
        'contracted', coalesce(sm.contracted, false),
        'contracted_price_monthly_mxn', sm.addon_price_snapshot,
        'activated', coalesce(sm.activated, false)
      ) order by m.sort_order, m.name)
      from public.modules m
      left join public.store_modules sm
        on sm.store_id = p_store_id and sm.module_key = m.key),
      '[]'::jsonb),
    'monthly_total_mxn',
      coalesce(v_sub.price_monthly_snapshot, v_plan.price_monthly_mxn, 0)
      + coalesce((
          select sum(coalesce(sm.addon_price_snapshot,
                              m.addon_price_monthly_mxn, 0))
            from public.store_modules sm
            join public.modules m on m.key = sm.module_key
           where sm.store_id = p_store_id and sm.contracted), 0),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sp.id, 'folio', sp.folio, 'amount_mxn', sp.amount_mxn,
        'method', sp.method, 'paid_at', sp.paid_at, 'months', sp.months,
        'period_start', sp.period_start, 'period_end', sp.period_end,
        'note', sp.note) order by sp.paid_at desc, sp.created_at desc)
      from (
        select * from public.subscription_payments
         where store_id = p_store_id
         order by paid_at desc, created_at desc limit 24
      ) sp), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sr.id, 'kind', sr.kind, 'plan_id', sr.plan_id,
        'module_key', sr.module_key, 'message', sr.message,
        'status', sr.status, 'resolution_note', sr.resolution_note,
        'created_at', sr.created_at) order by sr.created_at desc)
      from (
        select * from public.subscription_requests
         where store_id = p_store_id
         order by created_at desc limit 10
      ) sr), '[]'::jsonb),
    'available_plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description,
        'price_monthly_mxn', p.price_monthly_mxn, 'limits', p.limits,
        'trial_days', p.trial_days, 'grace_days', p.grace_days,
        'is_provisional', p.is_provisional,
        'module_keys', coalesce((
          select jsonb_agg(pm.module_key order by pm.module_key)
            from public.plan_modules pm where pm.plan_id = p.id),
          '[]'::jsonb)
      ) order by p.sort_order, p.price_monthly_mxn)
      from public.plans p where p.is_active), '[]'::jsonb));
end;
$$;

create or replace function public.request_subscription_change(
  p_store_id uuid,
  p_kind text,
  p_plan_id text default null,
  p_module_key text default null,
  p_message text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_plan_id text := nullif(lower(trim(coalesce(p_plan_id, ''))), '');
  v_module_key text := nullif(lower(trim(coalesce(p_module_key, ''))), '');
  v_message text := trim(coalesce(p_message, ''));
  v_request public.subscription_requests%rowtype;
begin
  if auth.uid() is null
     or not public.has_store_permission(p_store_id, 'plans.read') then
    raise exception 'Sin acceso a la suscripción de este establecimiento.';
  end if;
  if v_kind not in ('cambio_plan', 'modulo_adicional',
                    'ampliacion_limite', 'otro') then
    raise exception 'Elige qué quieres solicitar.';
  end if;
  if v_kind = 'cambio_plan' and (v_plan_id is null or not exists (
    select 1 from public.plans where id = v_plan_id and is_active)) then
    raise exception 'Elige el plan que quieres contratar.';
  end if;
  if v_kind = 'modulo_adicional' and (v_module_key is null or not exists (
    select 1 from public.modules where key = v_module_key and is_addon)) then
    raise exception 'Elige el módulo adicional que quieres contratar.';
  end if;
  if length(v_message) > 500 then
    raise exception 'Tu mensaje puede tener hasta 500 caracteres.';
  end if;
  if (select count(*) from public.subscription_requests
       where store_id = p_store_id and status = 'pendiente') >= 3 then
    raise exception 'Ya tienes 3 solicitudes en revisión. Espera a que la plataforma las atienda.';
  end if;
  insert into public.subscription_requests
    (store_id, kind, plan_id, module_key, message, requested_by)
  values
    (p_store_id, v_kind,
     case when v_kind = 'cambio_plan' then v_plan_id end,
     case when v_kind = 'modulo_adicional' then v_module_key end,
     v_message, auth.uid())
  returning * into v_request;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'subscription_request_create',
     'subscription_requests', v_request.id,
     jsonb_build_object('kind', v_kind, 'plan_id', v_plan_id,
                        'module_key', v_module_key));
  return jsonb_build_object('request_id', v_request.id,
                            'status', 'pendiente');
end;
$$;

-- ---------------------------------------------------------------------------
-- 10) Cierre de escrituras directas y privilegios
-- Precios, planes y adicionales se cambian solo por RPC del
-- superadministrador (auditadas); por tabla solo se lee el catálogo.
-- ---------------------------------------------------------------------------
drop policy if exists plans_write on public.plans;
drop policy if exists plan_modules_write on public.plan_modules;
drop policy if exists modules_write on public.modules;
revoke insert, update, delete on public.plans, public.plan_modules,
  public.modules from authenticated, anon;

revoke execute on function public.live_subscription(uuid)
  from public, anon, authenticated;
revoke execute on function public.store_usage(uuid)
  from public, anon, authenticated;
revoke execute on function public.store_limit(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.store_module_entitled(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.subscription_guard_bypassed()
  from public, anon, authenticated;
revoke execute on function public.assert_store_writable(uuid)
  from public, anon, authenticated;
revoke execute on function public.assert_store_limit(uuid, text, integer, text)
  from public, anon, authenticated;
revoke execute on function public.assert_module_entitled(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.fill_subscription_snapshot()
  from public, anon, authenticated;
revoke execute on function public.guard_subscription_writable()
  from public, anon, authenticated;
revoke execute on function public.guard_store_writable()
  from public, anon, authenticated;
revoke execute on function public.guard_plan_limit()
  from public, anon, authenticated;
revoke execute on function public.guard_module_entitled()
  from public, anon, authenticated;
revoke execute on function public.guard_product_limit()
  from public, anon, authenticated;
revoke execute on function public.guard_service_limit()
  from public, anon, authenticated;

-- Estado y visibilidad: booleanos/texto sin datos privados; las vistas
-- públicas los necesitan para anon.
revoke execute on function public.store_subscription_state(uuid, timestamptz)
  from public;
grant execute on function public.store_subscription_state(uuid, timestamptz)
  to anon, authenticated;
revoke execute on function public.store_publicly_visible(uuid) from public;
grant execute on function public.store_publicly_visible(uuid)
  to anon, authenticated;
revoke execute on function public.store_module_activated(uuid, text)
  from public;
grant execute on function public.store_module_activated(uuid, text)
  to anon, authenticated;

revoke execute on function public.platform_list_plans()
  from public, anon;
grant execute on function public.platform_list_plans() to authenticated;
revoke execute on function public.platform_save_plan(
  text, text, text, numeric, jsonb, integer, integer, boolean, boolean,
  text[]) from public, anon;
grant execute on function public.platform_save_plan(
  text, text, text, numeric, jsonb, integer, integer, boolean, boolean,
  text[]) to authenticated;
revoke execute on function public.platform_save_module_addon(
  text, numeric, boolean) from public, anon;
grant execute on function public.platform_save_module_addon(
  text, numeric, boolean) to authenticated;
revoke execute on function public.platform_list_subscriptions()
  from public, anon;
grant execute on function public.platform_list_subscriptions()
  to authenticated;
revoke execute on function public.platform_billing_overview()
  from public, anon;
grant execute on function public.platform_billing_overview()
  to authenticated;
revoke execute on function public.platform_list_subscription_payments(
  uuid, integer) from public, anon;
grant execute on function public.platform_list_subscription_payments(
  uuid, integer) to authenticated;
revoke execute on function public.platform_record_subscription_payment(
  uuid, numeric, text, date, integer, text, boolean) from public, anon;
grant execute on function public.platform_record_subscription_payment(
  uuid, numeric, text, date, integer, text, boolean) to authenticated;
revoke execute on function public.platform_set_store_addon(
  uuid, text, boolean, text) from public, anon;
grant execute on function public.platform_set_store_addon(
  uuid, text, boolean, text) to authenticated;
revoke execute on function public.platform_adjust_subscription_end(
  uuid, date, text) from public, anon;
grant execute on function public.platform_adjust_subscription_end(
  uuid, date, text) to authenticated;
revoke execute on function public.platform_list_subscription_requests(text)
  from public, anon;
grant execute on function public.platform_list_subscription_requests(text)
  to authenticated;
revoke execute on function public.platform_resolve_subscription_request(
  uuid, text, text) from public, anon;
grant execute on function public.platform_resolve_subscription_request(
  uuid, text, text) to authenticated;
revoke execute on function public.get_my_subscription(uuid)
  from public, anon;
grant execute on function public.get_my_subscription(uuid)
  to authenticated;
revoke execute on function public.request_subscription_change(
  uuid, text, text, text, text) from public, anon;
grant execute on function public.request_subscription_change(
  uuid, text, text, text, text) to authenticated;

comment on function public.platform_record_subscription_payment(
  uuid, numeric, text, date, integer, text, boolean) is
  'Registra un pago de suscripción recibido fuera de la app (sin pasarela), genera folio interno y extiende el vencimiento. Solo superadministrador.';
comment on function public.get_my_subscription(uuid) is
  'Suscripción, límites, uso, módulos, pagos y planes disponibles del propio establecimiento. Requiere plans.read.';
