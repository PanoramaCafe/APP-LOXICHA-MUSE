-- APP RESTAURANTE — Perfil por giro (30-dic-2026).
--
-- Reporte real de Jordy: creó «Integra+» (giro Consultorio) para probar
-- citas y, como cliente, no podía agendar («Este negocio aún no acepta
-- citas en línea»), mientras la tienda mostraba «Acepta pedidos en
-- línea», «Pick up» y «Comer dentro». Causa raíz: no existía un perfil
-- por giro. Los valores de nacimiento eran de comida para todos
-- (offers_pickup nacía en true por la migración 011), la configuración
-- ofrecía entregas de comida a cualquier giro, la tienda pública
-- mostraba insignias sin filtrar por giro, el panel real mostraba todos
-- los módulos, y las citas nacen apagadas (correcto: opt-in) pero sin
-- asistente visible que guiara hasta encenderlas; la plantilla dental
-- existía enterrada en Agenda → Reglas, sin la palabra «odontología».
--
-- Esta migración establece el perfil por giro en el servidor (espejo de
-- src/domain/sectorProfile.ts, fuente única en la app):
-- * comida: pedidos/catálogo; pick up de nacimiento, domicilio y comer
--   dentro según configure. comercio: catálogo/pedidos; recoger de
--   nacimiento, envío según configure, nunca comer dentro.
-- * servicios/salud/belleza (incl. odontología y consultorio): citas;
--   SIN pedidos, pick up, domicilio ni comer dentro de nacimiento.
-- * alojamiento: reservaciones. entretenimiento: boletos. otro: catálogo.
-- * Publicar/abrir/aceptar en línea siguen opt-in del dueño en todo giro.
-- * Negocio mixto: capacidad extra EXPLÍCITA en stores.extra_capabilities
--   (ej. un consultorio que también vende productos: 'pedidos') o módulo
--   especializado activado (agenda/alojamiento/eventos). Sin esa
--   activación consciente, el servidor rechaza pedidos de ese giro
--   aunque queden banderas viejas encendidas.
-- * Corrección de existentes (abajo, criterio exacto): apaga pedidos y
--   entregas solo en giros de citas/alojamiento/eventos sin operaciones
--   de pedido ni catálogo con precios; si hay evidencia de uso real se
--   respeta como negocio mixto y se registra la capacidad extra.
-- No borra datos, no desactiva RLS, no toca comida ni comercio.

-- ---------------------------------------------------------------------------
-- 1) Capacidades extra de negocio mixto
-- ---------------------------------------------------------------------------
alter table public.stores
  add column if not exists extra_capabilities text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'stores_extra_capabilities_check'
       and conrelid = 'public.stores'::regclass
  ) then
    alter table public.stores
      add constraint stores_extra_capabilities_check
      check (extra_capabilities <@ array[
        'pedidos', 'citas', 'reservaciones', 'boletos', 'catalogo']);
  end if;
end $$;

comment on column public.stores.extra_capabilities is
  'Capacidades extra activadas conscientemente por un negocio mixto (ej. consultorio que también vende productos: pedidos). Vacío = solo las de su giro. Ver migración 024 / sectorProfile.';

-- ---------------------------------------------------------------------------
-- 2) Perfil por giro en servidor (espejo de src/domain/sectorProfile.ts)
-- ---------------------------------------------------------------------------
create or replace function public.sector_profile_defaults(p_sector text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with normalized as (
    select trim(both '_' from regexp_replace(
      lower(translate(coalesce(p_sector, ''),
        'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')),
      '[^a-z0-9]+', '_', 'g')) as sector_key
  ), grouped as (
    select sector_key,
      case
        when sector_key in ('cafeteria', 'restaurante', 'comida', 'bar')
          then 'comida'
        when sector_key in ('abarrotes', 'tienda', 'papeleria', 'ropa')
          then 'comercio'
        when sector_key in ('servicios', 'odontologia', 'consultorio',
                            'barberia', 'salon')
          then 'citas'
        when sector_key in ('hotel', 'cabanas') then 'alojamiento'
        when sector_key = 'entretenimiento' then 'entretenimiento'
        else 'otro'
      end as sector_group
    from normalized
  )
  select jsonb_build_object(
    'sector_key', sector_key,
    'group', sector_group,
    'capabilities', case sector_group
      when 'comida' then '["pedidos","catalogo"]'::jsonb
      when 'comercio' then '["pedidos","catalogo"]'::jsonb
      when 'citas' then '["citas"]'::jsonb
      when 'alojamiento' then '["reservaciones"]'::jsonb
      when 'entretenimiento' then '["boletos"]'::jsonb
      else '["catalogo"]'::jsonb end,
    'sector_module_keys', case sector_group
      when 'comida' then '["gastronomia"]'::jsonb
      when 'comercio'
        then '["gastronomia","inventario","proveedores"]'::jsonb
      when 'citas' then '["agenda"]'::jsonb
      when 'alojamiento' then '["alojamiento"]'::jsonb
      when 'entretenimiento' then '["eventos"]'::jsonb
      else '[]'::jsonb end,
    -- Aceptar en línea siempre nace apagado (opt-in del dueño).
    'accepts_public_requests', false,
    'offers_delivery', false,
    'offers_pickup', sector_group in ('comida', 'comercio'),
    'offers_dine_in', false)
  from grouped;
$$;

create or replace function public.store_has_capability(
  p_sector text, p_extra_capabilities text[], p_capability text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (public.sector_profile_defaults(p_sector) -> 'capabilities')
           ? p_capability
      or p_capability = any (coalesce(p_extra_capabilities, '{}'::text[]));
$$;

revoke execute on function public.sector_profile_defaults(text)
  from public, anon, authenticated;
revoke execute on function public.store_has_capability(text, text[], text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Catálogo de giros alineado con el perfil (+ odontología explícita)
-- ---------------------------------------------------------------------------
insert into public.business_sectors
  (key, label, group_label, module_keys, sort_order)
values
  ('odontologia', 'Odontología / dentista', 'Salud y belleza',
   array['agenda'], 95)
on conflict (key) do update
  set label = excluded.label,
      group_label = excluded.group_label,
      module_keys = excluded.module_keys,
      sort_order = excluded.sort_order,
      is_active = true;

update public.business_sectors
   set label = 'Consultorio general / médico',
       module_keys = array['agenda']
 where key = 'consultorio';
update public.business_sectors
   set module_keys = array['gastronomia']
 where key in ('cafeteria', 'restaurante', 'comida', 'bar');
-- Comercio también recibe pedidos: su bandeja es Pedidos (sin mesas).
update public.business_sectors
   set module_keys = array['gastronomia', 'inventario', 'proveedores']
 where key in ('abarrotes', 'tienda', 'papeleria', 'ropa');
update public.business_sectors
   set module_keys = array['agenda']
 where key in ('servicios', 'barberia', 'salon');
update public.business_sectors
   set module_keys = array['alojamiento']
 where key in ('hotel', 'cabanas');
update public.business_sectors
   set module_keys = array['eventos']
 where key = 'entretenimiento';
update public.business_sectors
   set module_keys = array[]::text[]
 where key = 'otro';

-- ---------------------------------------------------------------------------
-- 4) Corrección segura de negocios existentes mal configurados
-- ---------------------------------------------------------------------------
-- Criterio EXACTO para apagar pedidos/entregas (idempotente, sin borrar):
--   giro de citas, alojamiento o entretenimiento
--   Y ninguna operación de tipo 'pedido' en su historial
--   Y ningún producto activo, no insumo, con precio > 0
--     (catálogo con precios reales = evidencia de venta consciente;
--      productos de plantilla en $0 no cuentan).
-- Si SÍ hay esa evidencia, se respeta como negocio mixto: no se apaga
-- nada y se registra 'pedidos' en extra_capabilities.
-- Comida, comercio y otro giro no se tocan. Costo/mínimo/zonas de envío
-- guardados no se borran: solo dejan de mostrarse y de aceptarse.
update public.stores s
   set extra_capabilities = array_append(s.extra_capabilities, 'pedidos')
 where (public.sector_profile_defaults(s.sector) ->> 'group')
       in ('citas', 'alojamiento', 'entretenimiento')
   and not ('pedidos' = any (s.extra_capabilities))
   and (
     exists (select 1 from public.operations o
              where o.store_id = s.id and o.operation_type = 'pedido')
     or exists (select 1 from public.products p
                 where p.store_id = s.id and p.is_active
                   and not coalesce(p.is_supply, false) and p.price > 0)
   );

with corrected as (
  update public.stores s
     set accepts_public_requests = false,
         offers_delivery = false,
         offers_pickup = false,
         offers_dine_in = false,
         extra_capabilities = array_remove(s.extra_capabilities, 'pedidos')
   where (public.sector_profile_defaults(s.sector) ->> 'group')
         in ('citas', 'alojamiento', 'entretenimiento')
     and not exists (select 1 from public.operations o
                      where o.store_id = s.id
                        and o.operation_type = 'pedido')
     and not exists (select 1 from public.products p
                      where p.store_id = s.id and p.is_active
                        and not coalesce(p.is_supply, false)
                        and p.price > 0)
     and (s.accepts_public_requests or s.offers_delivery
          or s.offers_pickup or s.offers_dine_in
          or 'pedidos' = any (s.extra_capabilities))
  returning s.id, s.sector
), deactivated as (
  update public.store_modules sm
     set activated = false
    from corrected c
   where sm.store_id = c.id and sm.module_key = 'gastronomia'
     and sm.activated
  returning sm.store_id
)
insert into public.audit_log
  (store_id, actor_user_id, action, entity_type, entity_id, detail)
select c.id, null, 'sector_profile_correction', 'stores', c.id,
       jsonb_build_object(
         'sector', c.sector,
         'criterion',
         'giro de citas/alojamiento/eventos sin operaciones de pedido '
         || 'ni catálogo con precios: pedidos y entregas apagados '
         || '(migración 024, sin borrar datos)')
  from corrected c;

-- Módulos especializados activados que no son del giro y sin evidencia
-- de uso (ej. Agenda encendida en una cafetería por el plan, o Pedidos
-- en un consultorio): se desactivan para que el panel solo muestre lo
-- del giro. Con evidencia (operaciones o configuración real) se quedan:
-- eso es un negocio mixto consciente. No se toca contracted ni el
-- snapshot de la suscripción: el dueño puede reactivarlos a propósito
-- en Configuración → Activar otro módulo.
with deactivated as (
  update public.store_modules sm
     set activated = false
    from public.stores s
   where sm.store_id = s.id and sm.activated
     and sm.module_key in ('gastronomia', 'agenda', 'alojamiento', 'eventos')
     and not (
       public.sector_profile_defaults(s.sector) -> 'sector_module_keys'
         ? sm.module_key)
     and not (
       (sm.module_key = 'gastronomia' and (
         'pedidos' = any (s.extra_capabilities)
         or exists (select 1 from public.operations o
                     where o.store_id = s.id
                       and o.operation_type = 'pedido')
         or exists (select 1 from public.products p
                     where p.store_id = s.id and p.is_active
                       and not coalesce(p.is_supply, false)
                       and p.price > 0)))
       or (sm.module_key = 'agenda' and (
         exists (select 1 from public.operations o
                  where o.store_id = s.id and o.operation_type = 'cita')
         or exists (select 1 from public.appointment_services x
                     where x.store_id = s.id and x.is_active)
         or exists (select 1 from public.appointment_professionals x
                     where x.store_id = s.id and x.is_active)
         or exists (select 1 from public.agenda_settings x
                     where x.store_id = s.id
                       and x.accepts_online_appointments)))
       or (sm.module_key = 'alojamiento' and (
         exists (select 1 from public.operations o
                  where o.store_id = s.id
                    and o.operation_type = 'reservacion')
         or exists (select 1 from public.lodging_units x
                     where x.store_id = s.id and x.is_active)))
       or (sm.module_key = 'eventos' and (
         exists (select 1 from public.operations o
                  where o.store_id = s.id and o.operation_type = 'boleto')
         or exists (select 1 from public.events x
                     where x.store_id = s.id and x.is_active)))
     )
  returning sm.store_id, sm.module_key
)
insert into public.audit_log
  (store_id, actor_user_id, action, entity_type, entity_id, detail)
select d.store_id, null, 'sector_profile_module_off', 'store_modules',
       d.store_id,
       jsonb_build_object(
         'module_key', d.module_key,
         'criterion',
         'módulo especializado activado fuera de su giro y sin uso '
         || 'registrado: desactivado (migración 024); reactivable en '
         || 'Configuración como negocio mixto')
  from deactivated d;

-- ---------------------------------------------------------------------------
-- 5) Alta de negocios con el perfil de su giro
--    (aceptar solicitud / alta manual / tienda propia del superadmin)
-- ---------------------------------------------------------------------------
-- Igual que la versión vigente (021) salvo: la tienda nace con los
-- valores de su giro y los módulos especializados del plan que no son
-- de su giro quedan incluidos en el snapshot pero NO activados (ej. un
-- consultorio en plan Negocio ya no nace con Pedidos encendido).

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
  v_defaults jsonb;
  v_sector_modules text[];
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

  -- La tienda nace privada y con el perfil de su giro (024): un
  -- consultorio no acepta pedidos ni ofrece pick up/comer dentro; una
  -- cafetería nace con pick up. El teléfono de la solicitud queda interno.
  v_defaults := public.sector_profile_defaults(v_request.sector_key);
  select coalesce(array_agg(value), '{}'::text[]) into v_sector_modules
    from jsonb_array_elements_text(v_defaults -> 'sector_module_keys');
  insert into public.stores
    (slug, name, sector, municipality, locality, phone, is_active,
     accepts_public_requests, offers_delivery, offers_pickup,
     offers_dine_in, extra_capabilities)
  values
    (v_slug, v_request.business_name, v_request.sector_key,
     v_request.municipality, v_request.locality, v_request.phone, true,
     (v_defaults ->> 'accepts_public_requests')::boolean,
     (v_defaults ->> 'offers_delivery')::boolean,
     (v_defaults ->> 'offers_pickup')::boolean,
     (v_defaults ->> 'offers_dine_in')::boolean,
     '{}'::text[])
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
  -- Incluidos en el snapshot: plan + giro. ACTIVADOS de nacimiento: el
  -- núcleo y la especialidad de su giro; las especialidades ajenas que
  -- incluya el plan quedan apagadas hasta que el dueño las active como
  -- negocio mixto (Configuración → Activar otro módulo).
  insert into public.store_modules (store_id, module_key, contracted, activated)
  select v_store.id, mk, false,
         mk not in ('gastronomia', 'agenda', 'alojamiento', 'eventos')
         or mk = any (v_sector_modules)
    from unnest(v_modules) as mk
  on conflict (store_id, module_key)
    do update set activated = excluded.activated;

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
  v_defaults jsonb;
  v_sector_modules text[];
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
  v_defaults := public.sector_profile_defaults(v_sector);
  v_sector := v_defaults ->> 'sector_key';
  select coalesce(array_agg(value), '{}'::text[]) into v_sector_modules
    from jsonb_array_elements_text(v_defaults -> 'sector_module_keys');

  begin
    insert into public.stores
      (slug, name, accent_color, sector, municipality, state,
       accepts_public_requests, offers_delivery, offers_pickup,
       offers_dine_in, extra_capabilities)
    values (lower(trim(p_slug)), trim(p_name), p_accent_color,
            v_sector, p_municipality, p_state,
            (v_defaults ->> 'accepts_public_requests')::boolean,
            (v_defaults ->> 'offers_delivery')::boolean,
            (v_defaults ->> 'offers_pickup')::boolean,
            (v_defaults ->> 'offers_dine_in')::boolean,
            '{}'::text[])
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
    select v_store_id, mk, false,
           mk not in ('gastronomia', 'agenda', 'alojamiento', 'eventos')
           or mk = any (v_sector_modules)
      from unnest(v_modules) as mk
    on conflict (store_id, module_key)
      do update set activated = excluded.activated;
    perform set_config('app.platform_provisioning', '', true);
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id)
  values (v_store_id, auth.uid(), 'create_store', 'stores', v_store_id);
  return v_store_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6) La tienda pública expone las capacidades extra (para insignias y
--    acciones correctas por giro). Columna nueva AL FINAL: las vistas
--    anteriores no se rompen.
-- ---------------------------------------------------------------------------
create or replace view public.marketplace_stores as
select
  s.id, s.slug, s.name, s.accent_color, s.sector, s.municipality,
  s.locality, s.state, s.public_description, s.schedule,
  public.store_effectively_open(s.id) as is_open,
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
  coalesce(es.cancel_notice_hours, 24) as event_cancel_notice_hours,
  s.timezone, s.opening_hours, s.open_override,
  s.extra_capabilities
from public.stores s
left join public.agenda_settings st on st.store_id = s.id
left join public.lodging_settings ls on ls.store_id = s.id
left join public.event_settings es on es.store_id = s.id
where s.is_public and s.is_active
  and public.store_publicly_visible(s.id);

grant select on public.marketplace_stores to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7) Pedido público solo con capacidad de pedidos (defensa en servidor)
-- ---------------------------------------------------------------------------
-- Parche acotado sobre create_public_request vigente, mismo patrón que
-- la migración 022: si el texto esperado no aparece, la migración se
-- detiene con error claro en vez de dejar la función a medias.
do $$
declare
  v_def text;
  v_needle text := 'if not v_store.accepts_public_requests then';
  v_patch text := $patch$if not public.store_has_capability(
       v_store.sector, v_store.extra_capabilities, 'pedidos') then
    raise exception 'Este negocio no vende por pedidos en línea.';
  end if;
  if p_fulfillment_type = 'comer_dentro'
     and (public.sector_profile_defaults(v_store.sector) ->> 'group')
         <> 'comida' then
    raise exception 'Comer dentro solo aplica en negocios de comida.';
  end if;
  if not v_store.accepts_public_requests then$patch$;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'create_public_request'
     and pg_get_function_identity_arguments(p.oid) =
       'p_store_slug text, p_customer_name text, p_customer_phone text, '
       || 'p_payment_method text, p_items jsonb, p_idempotency_key text, '
       || 'p_fulfillment_type text, p_delivery_address text, '
       || 'p_delivery_references text, p_table_label text';
  if v_def is null then
    raise exception 'No existe create_public_request; revisar migraciones.';
  end if;
  if position('store_has_capability' in v_def) > 0 then
    return; -- ya parcheada: idempotente
  end if;
  if position(v_needle in v_def) = 0 then
    raise exception
      'create_public_request no tiene la forma esperada; revisar a mano.';
  end if;
  execute replace(v_def, v_needle, v_patch);
end $$;

-- ---------------------------------------------------------------------------
-- 8) Plantillas de servicios con nombres que el dueño sí busca
-- ---------------------------------------------------------------------------
-- Odontología/dentista explícita (antes «Dentista / consultorio»),
-- consultorio general, barbería, salón de belleza, taller, veterinaria
-- y asesoría. Todo nace en $0 y NO disponible: nada se vende ni se
-- agenda hasta que el dueño ponga precio real y lo encienda. Solo
-- administrativo: sin expediente clínico. «consultorio» queda como
-- alias histórico de odontología para no romper llamadas viejas.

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
    when 'odontologia' then '[
      {"name":"Consulta / valoración dental","description":"Primera visita: valoración y plan de trabajo (administrativo).","duration":30},
      {"name":"Limpieza dental","description":"Limpieza programada.","duration":45},
      {"name":"Revisión / valoración de seguimiento","description":"Cita de revisión programada.","duration":30},
      {"name":"Tratamiento programado","description":"Cita de tratamiento ya acordado con el consultorio.","duration":60},
      {"name":"Urgencia (valoración)","description":"Valoración el mismo día según disponibilidad.","duration":30}]'::jsonb
    -- Alias histórico: la plantilla dental se llamaba «consultorio».
    when 'consultorio' then '[
      {"name":"Consulta / valoración dental","description":"Primera visita: valoración y plan de trabajo (administrativo).","duration":30},
      {"name":"Limpieza dental","description":"Limpieza programada.","duration":45},
      {"name":"Revisión / valoración de seguimiento","description":"Cita de revisión programada.","duration":30},
      {"name":"Tratamiento programado","description":"Cita de tratamiento ya acordado con el consultorio.","duration":60},
      {"name":"Urgencia (valoración)","description":"Valoración el mismo día según disponibilidad.","duration":30}]'::jsonb
    when 'consultorio-general' then '[
      {"name":"Consulta general","description":"Consulta programada (administrativo).","duration":30},
      {"name":"Revisión / seguimiento","description":"Cita de revisión programada.","duration":30},
      {"name":"Certificado / documento","description":"Trámite programado con el consultorio.","duration":20},
      {"name":"Urgencia (valoración)","description":"Valoración el mismo día según disponibilidad.","duration":30}]'::jsonb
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
    when 'taller' then '[
      {"name":"Diagnóstico / revisión","description":"Revisión y presupuesto.","duration":60},
      {"name":"Servicio menor","description":"Trabajo sencillo programado.","duration":60},
      {"name":"Servicio mayor","description":"Trabajo programado de mayor duración.","duration":180},
      {"name":"Entrega / recogida","description":"Cita para entregar o recoger.","duration":15}]'::jsonb
    when 'veterinaria' then '[
      {"name":"Consulta general","description":"Consulta programada (administrativo).","duration":30},
      {"name":"Vacunación","description":"Cita de vacunación programada.","duration":20},
      {"name":"Estética / baño","description":"Baño y arreglo programado.","duration":60},
      {"name":"Revisión de seguimiento","description":"Cita de revisión programada.","duration":30}]'::jsonb
    when 'asesoria' then '[
      {"name":"Primera sesión / valoración","description":"Primera cita para conocer el caso.","duration":60},
      {"name":"Sesión de seguimiento","description":"Cita de seguimiento programada.","duration":60},
      {"name":"Trámite programado","description":"Cita para un trámite acordado.","duration":30}]'::jsonb
    else null
  end;
  if v_services is null then
    raise exception 'La plantilla no existe. Elige odontología, consultorio general, barbería, salón, taller, veterinaria o asesoría.';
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
