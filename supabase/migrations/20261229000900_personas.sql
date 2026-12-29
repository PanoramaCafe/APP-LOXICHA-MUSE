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
