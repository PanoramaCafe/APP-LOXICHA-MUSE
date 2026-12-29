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
