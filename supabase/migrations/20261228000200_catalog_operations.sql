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
