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
