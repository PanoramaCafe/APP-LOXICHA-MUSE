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
