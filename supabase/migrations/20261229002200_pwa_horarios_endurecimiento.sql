-- APP RESTAURANTE — Bloque H: PWA, conectividad y endurecimiento
-- (29-dic-2026). SIN APLICAR a Supabase real todavía: la aplica y
-- verifica el agente principal (después de la 021).
--
-- * Horario semanal estructurado por establecimiento (opening_hours
--   jsonb: [{weekday 0=domingo..6, closed, opens 'HH:MM', closes}]) +
--   interruptor manual de emergencia (open_override) que PREVALECE
--   siempre. Sin horario semanal manda el legado is_open: nadie se
--   cierra de golpe. store_effectively_open() es la única regla y la
--   usan la vista pública y la RPC de pedidos; el cliente la espeja
--   (src/domain/openingHours.ts) solo para mostrar «Abre/Cierra a las…».
-- * Guardas por módulo tabla por tabla (pendiente del Bloque G): las
--   escrituras internas verifican derecho al módulo además del permiso
--   (RLS) y de la suspensión (solo lectura). Tablas compartidas por
--   varios flujos aceptan cualquiera de sus módulos (ej. inventory_stock
--   se mueve al vender, comprar o cocinar). En tablas transaccionales
--   la guarda es al CREAR: atender/cancelar/cobrar lo ya creado nunca
--   queda atrapado si cambia el plan. Borrar no exige módulo (limpieza
--   de datos propios; RLS y suspensión siguen aplicando donde ya lo
--   hacían). Sin suscripción (legado) no se bloquea, como en la 021.
--   Personal básico (miembros/invitaciones) y configuración son núcleo:
--   límite de usuarios + permiso + suspensión, sin módulo; los permisos
--   individuales sí exigen el módulo personal. Reportes/dashboard no
--   tienen tablas de escritura que guardar.
-- * push_subscriptions: registro de suscripciones push por usuario y
--   establecimiento (RLS deny-by-default, cada quien solo la suya).
--   El ENVÍO con la app cerrada requiere servidor con claves VAPID que
--   GitHub Pages no da: aquí solo queda el registro preparado, sin
--   fingir que los avisos ya llegan.
-- * Respaldo/restauración por RPC auditadas: establecimiento
--   (configuración + catálogo, fusión por nombre, sin ventas/clientes/
--   caja) solo para su equipo con settings.write — el superadministrador
--   NO exporta negocios ajenos — y plataforma (planes/módulos/giros)
--   solo para platform_admins. Procedimiento: docs/RESPALDO_RESTAURACION.md.

-- ---------------------------------------------------------------------------
-- 1) Horario semanal + interruptor de emergencia
-- ---------------------------------------------------------------------------
alter table public.stores
  add column if not exists opening_hours jsonb,
  add column if not exists open_override text not null default 'auto'
    check (open_override in ('auto', 'abierto', 'cerrado'));

comment on column public.stores.opening_hours is
  'Horario semanal [{weekday 0=domingo..6, closed, opens HH:MM, closes HH:MM}] en la zona horaria de la tienda. Null/vacío = sin horario, manda is_open legado.';
comment on column public.stores.open_override is
  'Interruptor manual de emergencia: abierto/cerrado prevalece siempre sobre el horario; auto = según horario (o legado is_open sin horario).';

create or replace function public.validate_store_opening_hours()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day jsonb;
  v_weekdays integer[] := '{}';
begin
  if tg_op = 'UPDATE'
     and new.opening_hours is not distinct from old.opening_hours
     and new.timezone is not distinct from old.timezone then
    return new;
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names
                  where name = new.timezone) then
    raise exception 'La zona horaria «%» no es válida. Usa una como America/Mexico_City.',
      new.timezone;
  end if;
  if new.opening_hours is null then
    return new;
  end if;
  if jsonb_typeof(new.opening_hours) <> 'array'
     or jsonb_array_length(new.opening_hours) > 7 then
    raise exception 'El horario semanal debe ser una lista de hasta 7 días.';
  end if;
  for v_day in select value from jsonb_array_elements(new.opening_hours) loop
    if jsonb_typeof(v_day) <> 'object'
       or (v_day ->> 'weekday') !~ '^[0-6]$'
       or (v_day ->> 'opens') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       or (v_day ->> 'closes') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       or jsonb_typeof(v_day -> 'closed') is distinct from 'boolean' then
      raise exception 'Cada día del horario necesita weekday (0 a 6), opens y closes en formato HH:MM y closed verdadero/falso.';
    end if;
    if (v_day ->> 'weekday')::integer = any (v_weekdays) then
      raise exception 'El horario semanal repite un día de la semana.';
    end if;
    v_weekdays := v_weekdays || (v_day ->> 'weekday')::integer;
  end loop;
  return new;
end;
$$;

drop trigger if exists stores_validate_opening_hours on public.stores;
create trigger stores_validate_opening_hours
  before insert or update of opening_hours, timezone on public.stores
  for each row execute function public.validate_store_opening_hours();

-- Única regla de abierto/cerrado efectivo (espejo de openingHours.ts).
create or replace function public.store_effectively_open(
  p_store_id uuid,
  p_at timestamptz default now()
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_zone text;
  v_local timestamp;
  v_weekday integer;
  v_minutes integer;
  v_day jsonb;
  v_start integer;
  v_end integer;
  v_now integer;
  v_days_back integer;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found or not v_store.is_active then
    return false;
  end if;
  if v_store.open_override = 'cerrado' then
    return false;
  end if;
  if v_store.open_override = 'abierto' then
    return true;
  end if;
  if v_store.opening_hours is null
     or jsonb_typeof(v_store.opening_hours) <> 'array'
     or jsonb_array_length(v_store.opening_hours) = 0 then
    return v_store.is_open;
  end if;
  v_zone := case when exists (
      select 1 from pg_catalog.pg_timezone_names
       where name = v_store.timezone)
    then v_store.timezone else 'America/Mexico_City' end;
  v_local := p_at at time zone v_zone;
  v_weekday := extract(dow from v_local)::integer;
  v_minutes := extract(hour from v_local)::integer * 60
    + extract(minute from v_local)::integer;
  -- Tramo de hoy y tramo de ayer que cruzó medianoche.
  for v_days_back in 0..1 loop
    select value into v_day
      from jsonb_array_elements(v_store.opening_hours)
     where (value ->> 'weekday')::integer
       = (v_weekday - v_days_back + 7) % 7
     limit 1;
    if v_day is null or (v_day ->> 'closed')::boolean then
      v_day := null;
      continue;
    end if;
    v_start := split_part(v_day ->> 'opens', ':', 1)::integer * 60
      + split_part(v_day ->> 'opens', ':', 2)::integer;
    v_end := split_part(v_day ->> 'closes', ':', 1)::integer * 60
      + split_part(v_day ->> 'closes', ':', 2)::integer;
    if v_end <= v_start then
      v_end := v_end + 24 * 60;
    end if;
    v_now := v_minutes + v_days_back * 24 * 60;
    if v_now >= v_start and v_now < v_end then
      return true;
    end if;
    v_day := null;
  end loop;
  return false;
end;
$$;

revoke execute on function public.validate_store_opening_hours()
  from public, anon, authenticated;
revoke execute on function public.store_effectively_open(uuid, timestamptz)
  from public;
-- Solo revela si una tienda pública está abierta: información pública.
grant execute on function public.store_effectively_open(uuid, timestamptz)
  to anon, authenticated;

-- Vista pública: is_open pasa a ser el efectivo y se exponen horario,
-- interruptor y zona para mostrar «Abre/Cierra a las…». Columnas nuevas
-- al final (create or replace view no reordena las existentes).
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
  s.timezone, s.opening_hours, s.open_override
from public.stores s
left join public.agenda_settings st on st.store_id = s.id
left join public.lodging_settings ls on ls.store_id = s.id
left join public.event_settings es on es.store_id = s.id
where s.is_public and s.is_active
  and public.store_publicly_visible(s.id);

-- La RPC de pedidos valida el abierto EFECTIVO (horario/emergencia), no
-- solo el interruptor legado. Parche acotado sobre la definición vigente
-- (013): si el texto esperado no aparece, la migración se detiene en vez
-- de dejar la regla a medias.
do $$
declare
  v_def text;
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
    raise exception 'No se encontró create_public_request vigente para aplicar el horario.';
  end if;
  if position('store_effectively_open(v_store.id)' in v_def) > 0 then
    return; -- ya parcheada (reaplicación)
  end if;
  if position('if not v_store.is_open then' in v_def) = 0 then
    raise exception 'create_public_request no trae el chequeo de abierto esperado; revisar a mano antes de aplicar la 022.';
  end if;
  v_def := replace(v_def, 'if not v_store.is_open then',
    'if not public.store_effectively_open(v_store.id) then');
  execute v_def;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2) Guardas por módulo tabla por tabla (cierre del pendiente Bloque G)
-- ---------------------------------------------------------------------------
-- Derecho a CUALQUIERA de los módulos dados + tienda escribible
-- (suspensión en solo lectura, con mensaje neutro al cliente público).
create or replace function public.assert_any_module_entitled(
  p_store_id uuid, p_module_keys text[]
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_names text;
begin
  perform public.assert_store_writable(p_store_id);
  if public.subscription_guard_bypassed() then
    return;
  end if;
  foreach v_key in array p_module_keys loop
    if public.store_module_entitled(p_store_id, v_key) then
      return;
    end if;
  end loop;
  select string_agg('«' || coalesce(m.name, k.key) || '»', ' o ')
    into v_names
    from unnest(p_module_keys) as k(key)
    left join public.modules m on m.key = k.key;
  if auth.uid() is null or not public.is_store_member(p_store_id) then
    raise exception 'Este negocio no está recibiendo pedidos ni reservaciones en línea por ahora.';
  end if;
  raise exception 'El módulo % no está incluido en tu plan ni contratado como adicional. Pídelo en «Planes y módulos» y la plataforma lo activa al registrar tu pago.',
    coalesce(v_names, p_module_keys[1]);
end;
$$;

create or replace function public.guard_any_module_entitled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_any_module_entitled(new.store_id, tg_argv);
  return new;
end;
$$;

revoke execute on function public.assert_any_module_entitled(uuid, text[])
  from public, anon, authenticated;
revoke execute on function public.guard_any_module_entitled()
  from public, anon, authenticated;

-- Adjuntar guardas. Mapa tabla -> módulos que habilitan la escritura.
-- 'crear' = solo INSERT (transaccional); 'crear_actualizar' = INSERT/UPDATE
-- (catálogo/configuración del módulo). El permiso del usuario lo sigue
-- imponiendo RLS y la suspensión, assert_store_writable dentro de la guarda
-- (además de los triggers de solo lectura de la 021 donde ya existían).
do $$
declare
  v_row record;
begin
  for v_row in
    select * from (values
      -- Catálogo y configuración de cada módulo (crear + actualizar)
      ('categories', 'crear_actualizar', array['productos']),
      ('products', 'crear_actualizar', array['productos']),
      ('product_variants', 'crear_actualizar', array['productos']),
      ('product_extras', 'crear_actualizar', array['productos']),
      ('product_choice_groups', 'crear_actualizar', array['productos']),
      ('product_choice_options', 'crear_actualizar', array['productos']),
      ('product_choice_variant_limits', 'crear_actualizar', array['productos']),
      ('promotions', 'crear_actualizar', array['productos', 'gastronomia', 'ventas']),
      ('suppliers', 'crear_actualizar', array['proveedores', 'compras']),
      ('customers', 'crear_actualizar',
        array['clientes', 'ventas', 'gastronomia', 'agenda', 'alojamiento', 'eventos']),
      ('loyalty_cards', 'crear_actualizar', array['clientes']),
      ('restaurant_tables', 'crear_actualizar', array['gastronomia']),
      ('recipe_ingredients', 'crear_actualizar', array['gastronomia']),
      ('variant_recipe_factors', 'crear_actualizar', array['gastronomia']),
      ('expense_categories', 'crear_actualizar', array['gastos']),
      ('recurring_expenses', 'crear_actualizar', array['gastos']),
      ('appointment_services', 'crear_actualizar', array['agenda']),
      ('appointment_professionals', 'crear_actualizar', array['agenda']),
      ('appointment_professional_services', 'crear_actualizar', array['agenda']),
      ('appointment_schedules', 'crear_actualizar', array['agenda']),
      ('appointment_blocks', 'crear_actualizar', array['agenda']),
      ('agenda_settings', 'crear_actualizar', array['agenda']),
      ('lodging_units', 'crear_actualizar', array['alojamiento']),
      ('lodging_settings', 'crear_actualizar', array['alojamiento']),
      ('lodging_blocks', 'crear_actualizar', array['alojamiento']),
      ('events', 'crear_actualizar', array['eventos']),
      ('event_sessions', 'crear_actualizar', array['eventos']),
      ('event_ticket_types', 'crear_actualizar', array['eventos']),
      ('event_settings', 'crear_actualizar', array['eventos']),
      ('store_member_permissions', 'crear_actualizar', array['personal']),
      ('inventory_stock', 'crear_actualizar',
        array['inventario', 'ventas', 'compras', 'gastronomia']),
      -- Transaccionales: la guarda es al crear; lo ya creado se puede
      -- atender, cancelar y cobrar aunque cambie el plan.
      ('operations', 'crear',
        array['ventas', 'gastronomia', 'agenda', 'alojamiento', 'eventos']),
      ('operation_items', 'crear',
        array['ventas', 'gastronomia', 'agenda', 'alojamiento', 'eventos']),
      ('operation_history', 'crear',
        array['ventas', 'gastronomia', 'agenda', 'alojamiento', 'eventos']),
      ('payments', 'crear',
        array['caja', 'ventas', 'gastronomia', 'agenda', 'alojamiento', 'eventos']),
      ('cash_sessions', 'crear', array['caja', 'ventas']),
      ('cash_movements', 'crear', array['caja', 'ventas']),
      ('inventory_movements', 'crear',
        array['inventario', 'ventas', 'compras', 'gastronomia']),
      ('recipe_consumptions', 'crear', array['gastronomia', 'ventas']),
      ('loyalty_ledger', 'crear', array['clientes', 'ventas']),
      ('purchases', 'crear', array['compras']),
      ('purchase_items', 'crear', array['compras']),
      ('purchase_payments', 'crear', array['compras']),
      ('expenses', 'crear', array['gastos']),
      ('appointments', 'crear', array['agenda']),
      ('lodging_reservations', 'crear', array['alojamiento']),
      ('event_orders', 'crear', array['eventos']),
      ('event_tickets', 'crear', array['eventos'])
    ) as t(table_name, mode, module_keys)
  loop
    execute format('drop trigger if exists %I on public.%I',
      v_row.table_name || '_module_entitled', v_row.table_name);
    execute format(
      'create trigger %I before %s on public.%I for each row '
      || 'execute function public.guard_any_module_entitled(%s)',
      v_row.table_name || '_module_entitled',
      case when v_row.mode = 'crear_actualizar'
        then 'insert or update' else 'insert' end,
      v_row.table_name,
      (select string_agg(quote_literal(k), ', ')
         from unnest(v_row.module_keys) as k));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) Suscripciones push (registro preparado; envío requiere servidor VAPID)
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  store_id     uuid references public.stores (id) on delete cascade,
  endpoint     text not null check (length(endpoint) between 10 and 2000),
  keys         jsonb not null default '{}'::jsonb,
  user_agent   text not null default '' check (length(user_agent) <= 300),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at   timestamptz,
  unique (user_id, endpoint)
);
create index if not exists push_subscriptions_store_idx
  on public.push_subscriptions (store_id) where revoked_at is null;
create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id) where revoked_at is null;

comment on table public.push_subscriptions is
  'Suscripciones Web Push por usuario/establecimiento. El envío requiere servidor con claves VAPID (no disponible en GitHub Pages); sin ese servidor nadie manda push y la app no lo finge.';

alter table public.push_subscriptions enable row level security;
-- Deny-by-default: cada quien ve/gestiona solo sus suscripciones; el
-- servidor de envío futuro leerá con service_role, nunca el cliente.
drop policy if exists push_subscriptions_own_select
  on public.push_subscriptions;
create policy push_subscriptions_own_select on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());
drop policy if exists push_subscriptions_own_delete
  on public.push_subscriptions;
create policy push_subscriptions_own_delete on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

create or replace function public.register_push_subscription(
  p_store_id uuid,
  p_endpoint text,
  p_keys jsonb,
  p_user_agent text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para activar los avisos push.';
  end if;
  if p_store_id is not null and not exists (
    select 1 from public.store_members
     where store_id = p_store_id and user_id = auth.uid() and is_active
  ) then
    raise exception 'Solo el equipo del establecimiento puede activar avisos de ese negocio.';
  end if;
  if length(trim(coalesce(p_endpoint, ''))) < 10
     or p_endpoint !~ '^https://' then
    raise exception 'La suscripción push no es válida.';
  end if;
  insert into public.push_subscriptions
    (user_id, store_id, endpoint, keys, user_agent)
  values (auth.uid(), p_store_id, trim(p_endpoint),
          coalesce(p_keys, '{}'::jsonb),
          left(coalesce(p_user_agent, ''), 300))
  on conflict (user_id, endpoint) do update
    set store_id = excluded.store_id, keys = excluded.keys,
        user_agent = excluded.user_agent, last_seen_at = now(),
        revoked_at = null
  returning id into v_id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'push.suscribir', 'push_subscriptions',
          v_id, jsonb_build_object('endpoint_host',
            split_part(split_part(p_endpoint, '://', 2), '/', 1)));
  return jsonb_build_object('id', v_id, 'registered', true);
end;
$$;

create or replace function public.unregister_push_subscription(
  p_endpoint text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para desactivar los avisos push.';
  end if;
  update public.push_subscriptions
     set revoked_at = now()
   where user_id = auth.uid() and endpoint = trim(p_endpoint)
     and revoked_at is null;
  get diagnostics v_count = row_count;
  return jsonb_build_object('revoked', v_count);
end;
$$;

revoke execute on function public.register_push_subscription(
  uuid, text, jsonb, text) from public, anon;
revoke execute on function public.unregister_push_subscription(text)
  from public, anon;
grant execute on function public.register_push_subscription(
  uuid, text, jsonb, text) to authenticated;
grant execute on function public.unregister_push_subscription(text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4) Respaldo/restauración (RPC auditadas, sin exponer ajenos)
-- ---------------------------------------------------------------------------
-- Acceso al respaldo de UN establecimiento: miembro real de su equipo con
-- settings.write. El superadministrador sin membresía NO exporta ni
-- restaura negocios ajenos (has_store_permission le daría paso: por eso
-- aquí se exige la membresía explícita).
create or replace function public.assert_store_backup_access(
  p_store_id uuid
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.store_members
     where store_id = p_store_id and user_id = auth.uid() and is_active
  ) or not public.has_store_permission(p_store_id, 'settings.write') then
    raise exception 'Solo el equipo con permiso de configuración de este establecimiento puede respaldarlo o restaurarlo.';
  end if;
end;
$$;

revoke execute on function public.assert_store_backup_access(uuid)
  from public, anon, authenticated;

create or replace function public.export_store_backup(p_store_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_result jsonb;
begin
  perform public.assert_store_backup_access(p_store_id);
  select * into v_store from public.stores where id = p_store_id;
  if not found then
    raise exception 'Establecimiento no encontrado.';
  end if;
  v_result := jsonb_build_object(
    'format', 'app-restaurante-respaldo-establecimiento',
    'version', 1,
    'exported_at', now(),
    'store', jsonb_build_object(
      'name', v_store.name, 'slug', v_store.slug,
      'sector', v_store.sector, 'municipality', v_store.municipality,
      'state', v_store.state, 'locality', v_store.locality,
      'timezone', v_store.timezone, 'currency', v_store.currency,
      'schedule', v_store.schedule,
      'public_description', v_store.public_description,
      'opening_hours', v_store.opening_hours,
      'open_override', v_store.open_override,
      'phone', v_store.phone,
      'contact_phone', v_store.contact_phone,
      'contact_whatsapp', v_store.contact_whatsapp,
      'offers_delivery', v_store.offers_delivery,
      'delivery_fee', v_store.delivery_fee,
      'delivery_minimum', v_store.delivery_minimum,
      'delivery_zones', v_store.delivery_zones,
      'offers_pickup', v_store.offers_pickup,
      'offers_dine_in', v_store.offers_dine_in,
      'prep_time_minutes', v_store.prep_time_minutes,
      'public_payment_methods', v_store.public_payment_methods
    ),
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', b.name, 'address', b.address, 'phone', b.phone,
        'is_active', b.is_active) order by b.name)
      from public.branches b where b.store_id = p_store_id), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', c.name, 'sort_order', c.sort_order,
        'is_active', c.is_active) order by c.sort_order, c.name)
      from public.categories c where c.store_id = p_store_id), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', p.name, 'description', p.description, 'kind', p.kind,
        'category_name', (select c.name from public.categories c
                           where c.id = p.category_id),
        'price', p.price, 'unit', p.unit,
        'is_available', p.is_available, 'is_active', p.is_active,
        'is_featured', p.is_featured, 'is_supply', p.is_supply,
        'variants', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', v.name, 'price', p.price + v.price_delta,
            'is_available', v.is_available, 'is_active', v.is_active,
            'sort_order', v.sort_order) order by v.sort_order, v.name)
          from public.product_variants v where v.product_id = p.id),
          '[]'::jsonb),
        'extras', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', e.name, 'price', e.price,
            'is_available', e.is_available, 'is_active', e.is_active,
            'sort_order', e.sort_order) order by e.sort_order, e.name)
          from public.product_extras e where e.product_id = p.id),
          '[]'::jsonb),
        'choice_groups', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', g.name, 'kitchen_label', g.kitchen_label,
            'is_required', g.is_required,
            'min_selections', g.min_selections,
            'max_selections', g.max_selections,
            'is_active', g.is_active, 'sort_order', g.sort_order,
            'options', coalesce((
              select jsonb_agg(jsonb_build_object(
                'name', o.name, 'price', o.price,
                'is_available', o.is_available, 'is_active', o.is_active,
                'sort_order', o.sort_order) order by o.sort_order, o.name)
              from public.product_choice_options o where o.group_id = g.id),
              '[]'::jsonb),
            'variant_limits', coalesce((
              select jsonb_agg(jsonb_build_object(
                'variant_name', v.name,
                'max_selections', l.max_selections))
              from public.product_choice_variant_limits l
              join public.product_variants v on v.id = l.variant_id
              where l.group_id = g.id), '[]'::jsonb)
          ) order by g.sort_order, g.name)
          from public.product_choice_groups g where g.product_id = p.id),
          '[]'::jsonb)
      ) order by p.name)
      from public.products p where p.store_id = p_store_id), '[]'::jsonb),
    'promotions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', pr.name, 'description', pr.description,
        'discount_type', pr.discount_type,
        'discount_value', pr.discount_value,
        'starts_at', pr.starts_at, 'ends_at', pr.ends_at,
        'is_active', pr.is_active) order by pr.name)
      from public.promotions pr where pr.store_id = p_store_id), '[]'::jsonb),
    'restaurant_tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', t.name, 'capacity', t.capacity,
        'branch_name', (select b.name from public.branches b
                         where b.id = t.branch_id),
        'is_active', t.is_active) order by t.name)
      from public.restaurant_tables t where t.store_id = p_store_id),
      '[]'::jsonb)
  );
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'respaldo.exportar', 'stores',
          jsonb_build_object('products',
            jsonb_array_length(v_result -> 'products')));
  return v_result;
end;
$$;

create or replace function public.import_store_backup(
  p_store_id uuid, p_backup jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store jsonb := coalesce(p_backup -> 'store', '{}'::jsonb);
  v_item jsonb;
  v_sub jsonb;
  v_opt jsonb;
  v_category_id uuid;
  v_product_id uuid;
  v_branch_id uuid;
  v_group_id uuid;
  v_variant_id uuid;
  v_counts jsonb := jsonb_build_object(
    'branches', 0, 'categories', 0, 'products', 0, 'promotions', 0,
    'restaurant_tables', 0, 'skipped_tables', 0);
begin
  perform public.assert_store_backup_access(p_store_id);
  perform public.assert_store_writable(p_store_id);
  if p_backup ->> 'format'
       is distinct from 'app-restaurante-respaldo-establecimiento'
     or (p_backup ->> 'version') is distinct from '1' then
    raise exception 'Este archivo no es un respaldo de establecimiento compatible de APP RESTAURANTE.';
  end if;
  if length(trim(coalesce(v_store ->> 'name', ''))) = 0 then
    raise exception 'El respaldo no trae los datos del establecimiento.';
  end if;

  -- Configuración (lista blanca). NO se restauran is_public/is_open ni
  -- accepts_public_requests: publicar y abrir lo decide el dueño a mano
  -- después de revisar la restauración.
  update public.stores set
    name = left(trim(v_store ->> 'name'), 120),
    sector = coalesce(nullif(trim(v_store ->> 'sector'), ''), sector),
    municipality = v_store ->> 'municipality',
    state = v_store ->> 'state',
    locality = v_store ->> 'locality',
    timezone = coalesce(nullif(trim(v_store ->> 'timezone'), ''), timezone),
    currency = coalesce(nullif(trim(v_store ->> 'currency'), ''), currency),
    schedule = v_store ->> 'schedule',
    public_description = coalesce(v_store ->> 'public_description', ''),
    opening_hours = v_store -> 'opening_hours',
    open_override = case when v_store ->> 'open_override'
        in ('auto', 'abierto', 'cerrado')
      then v_store ->> 'open_override' else 'auto' end,
    phone = v_store ->> 'phone',
    contact_phone = v_store ->> 'contact_phone',
    contact_whatsapp = v_store ->> 'contact_whatsapp',
    offers_delivery = coalesce((v_store ->> 'offers_delivery')::boolean, false),
    delivery_fee = greatest(0, coalesce((v_store ->> 'delivery_fee')::numeric, 0)),
    delivery_minimum = greatest(0, coalesce((v_store ->> 'delivery_minimum')::numeric, 0)),
    delivery_zones = coalesce(v_store ->> 'delivery_zones', ''),
    offers_pickup = coalesce((v_store ->> 'offers_pickup')::boolean, true),
    offers_dine_in = coalesce((v_store ->> 'offers_dine_in')::boolean, false),
    prep_time_minutes = (v_store ->> 'prep_time_minutes')::integer,
    public_payment_methods = case
      when jsonb_typeof(v_store -> 'public_payment_methods') = 'array'
        and jsonb_array_length(v_store -> 'public_payment_methods') > 0
      then array(select jsonb_array_elements_text(
             v_store -> 'public_payment_methods'))
      else public_payment_methods end
  where id = p_store_id;

  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'branches', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'name', ''))) = 0 then continue; end if;
    -- Existente se actualiza sin pasar por el límite de sucursales de
    -- una inserción nueva (restaurar en el límite debe funcionar).
    if exists (select 1 from public.branches
                where store_id = p_store_id
                  and name = trim(v_item ->> 'name')) then
      update public.branches set
        address = v_item ->> 'address', phone = v_item ->> 'phone',
        is_active = coalesce((v_item ->> 'is_active')::boolean, true)
      where store_id = p_store_id and name = trim(v_item ->> 'name');
    else
      insert into public.branches (store_id, name, address, phone, is_active)
      values (p_store_id, trim(v_item ->> 'name'), v_item ->> 'address',
              v_item ->> 'phone',
              coalesce((v_item ->> 'is_active')::boolean, true));
    end if;
    v_counts := jsonb_set(v_counts, '{branches}',
      to_jsonb((v_counts ->> 'branches')::integer + 1));
  end loop;

  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'categories', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'name', ''))) = 0 then continue; end if;
    insert into public.categories (store_id, name, sort_order, is_active)
    values (p_store_id, trim(v_item ->> 'name'),
            coalesce((v_item ->> 'sort_order')::integer, 0),
            coalesce((v_item ->> 'is_active')::boolean, true))
    on conflict (store_id, name) do update
      set sort_order = excluded.sort_order, is_active = excluded.is_active;
    v_counts := jsonb_set(v_counts, '{categories}',
      to_jsonb((v_counts ->> 'categories')::integer + 1));
  end loop;

  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'products', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'name', ''))) = 0 then continue; end if;
    select id into v_category_id from public.categories
     where store_id = p_store_id
       and lower(name) = lower(trim(coalesce(v_item ->> 'category_name', '')))
     limit 1;
    select id into v_product_id from public.products
     where store_id = p_store_id
       and lower(name) = lower(trim(v_item ->> 'name'))
       and category_id is not distinct from v_category_id
     limit 1;
    if v_product_id is null then
      insert into public.products
        (store_id, category_id, name, description, kind, price, unit,
         is_available, is_active, is_featured, is_supply)
      values (p_store_id, v_category_id, trim(v_item ->> 'name'),
        coalesce(v_item ->> 'description', ''),
        case when v_item ->> 'kind' = 'servicio' then 'servicio'
             else 'producto' end,
        greatest(0, coalesce((v_item ->> 'price')::numeric, 0)),
        coalesce(nullif(trim(v_item ->> 'unit'), ''), 'pieza'),
        coalesce((v_item ->> 'is_available')::boolean, true),
        coalesce((v_item ->> 'is_active')::boolean, true),
        coalesce((v_item ->> 'is_featured')::boolean, false),
        coalesce((v_item ->> 'is_supply')::boolean, false))
      returning id into v_product_id;
    else
      update public.products set
        description = coalesce(v_item ->> 'description', description),
        price = greatest(0, coalesce((v_item ->> 'price')::numeric, price)),
        unit = coalesce(nullif(trim(v_item ->> 'unit'), ''), unit),
        is_available = coalesce((v_item ->> 'is_available')::boolean, is_available),
        is_active = coalesce((v_item ->> 'is_active')::boolean, is_active),
        is_featured = coalesce((v_item ->> 'is_featured')::boolean, is_featured),
        is_supply = coalesce((v_item ->> 'is_supply')::boolean, is_supply)
      where id = v_product_id;
    end if;

    for v_sub in select value from jsonb_array_elements(
        coalesce(v_item -> 'variants', '[]'::jsonb)) loop
      if length(trim(coalesce(v_sub ->> 'name', ''))) = 0 then continue; end if;
      insert into public.product_variants
        (store_id, product_id, name, price_delta, is_available,
         is_active, sort_order)
      values (p_store_id, v_product_id, trim(v_sub ->> 'name'),
        coalesce((v_sub ->> 'price')::numeric, 0)
          - greatest(0, coalesce((v_item ->> 'price')::numeric, 0)),
        coalesce((v_sub ->> 'is_available')::boolean, true),
        coalesce((v_sub ->> 'is_active')::boolean, true),
        coalesce((v_sub ->> 'sort_order')::integer, 0))
      on conflict (product_id, name) do update
        set price_delta = excluded.price_delta,
            is_available = excluded.is_available,
            is_active = excluded.is_active,
            sort_order = excluded.sort_order;
    end loop;

    for v_sub in select value from jsonb_array_elements(
        coalesce(v_item -> 'extras', '[]'::jsonb)) loop
      if length(trim(coalesce(v_sub ->> 'name', ''))) = 0 then continue; end if;
      insert into public.product_extras
        (store_id, product_id, name, price, is_available, is_active, sort_order)
      values (p_store_id, v_product_id, trim(v_sub ->> 'name'),
        greatest(0, coalesce((v_sub ->> 'price')::numeric, 0)),
        coalesce((v_sub ->> 'is_available')::boolean, true),
        coalesce((v_sub ->> 'is_active')::boolean, true),
        coalesce((v_sub ->> 'sort_order')::integer, 0))
      on conflict (product_id, name) do update
        set price = excluded.price, is_available = excluded.is_available,
            is_active = excluded.is_active, sort_order = excluded.sort_order;
    end loop;

    for v_sub in select value from jsonb_array_elements(
        coalesce(v_item -> 'choice_groups', '[]'::jsonb)) loop
      if length(trim(coalesce(v_sub ->> 'name', ''))) = 0 then continue; end if;
      insert into public.product_choice_groups
        (store_id, product_id, name, kitchen_label, is_required,
         min_selections, max_selections, is_active, sort_order)
      values (p_store_id, v_product_id, trim(v_sub ->> 'name'),
        coalesce(v_sub ->> 'kitchen_label', ''),
        coalesce((v_sub ->> 'is_required')::boolean, true),
        coalesce((v_sub ->> 'min_selections')::integer, 1),
        greatest(1, coalesce((v_sub ->> 'max_selections')::integer, 1)),
        coalesce((v_sub ->> 'is_active')::boolean, true),
        coalesce((v_sub ->> 'sort_order')::integer, 0))
      on conflict (product_id, name) do update
        set kitchen_label = excluded.kitchen_label,
            is_required = excluded.is_required,
            min_selections = excluded.min_selections,
            max_selections = excluded.max_selections,
            is_active = excluded.is_active, sort_order = excluded.sort_order
      returning id into v_group_id;
      for v_opt in select value from jsonb_array_elements(
          coalesce(v_sub -> 'options', '[]'::jsonb)) loop
        if length(trim(coalesce(v_opt ->> 'name', ''))) = 0 then continue; end if;
        insert into public.product_choice_options
          (store_id, product_id, group_id, name, price, is_available,
           is_active, sort_order)
        values (p_store_id, v_product_id, v_group_id, trim(v_opt ->> 'name'),
          greatest(0, coalesce((v_opt ->> 'price')::numeric, 0)),
          coalesce((v_opt ->> 'is_available')::boolean, true),
          coalesce((v_opt ->> 'is_active')::boolean, true),
          coalesce((v_opt ->> 'sort_order')::integer, 0))
        on conflict (group_id, name) do update
          set price = excluded.price,
              is_available = excluded.is_available,
              is_active = excluded.is_active,
              sort_order = excluded.sort_order;
      end loop;
      for v_opt in select value from jsonb_array_elements(
          coalesce(v_sub -> 'variant_limits', '[]'::jsonb)) loop
        select id into v_variant_id from public.product_variants
         where product_id = v_product_id
           and lower(name) = lower(trim(coalesce(v_opt ->> 'variant_name', '')))
         limit 1;
        if v_variant_id is null then continue; end if;
        insert into public.product_choice_variant_limits
          (store_id, product_id, group_id, variant_id, max_selections)
        values (p_store_id, v_product_id, v_group_id, v_variant_id,
          greatest(0, coalesce((v_opt ->> 'max_selections')::integer, 0)))
        on conflict (group_id, variant_id) do update
          set max_selections = excluded.max_selections;
      end loop;
    end loop;

    v_counts := jsonb_set(v_counts, '{products}',
      to_jsonb((v_counts ->> 'products')::integer + 1));
    v_category_id := null;
    v_product_id := null;
  end loop;

  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'promotions', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'name', ''))) = 0
       or v_item ->> 'discount_type' not in ('porcentaje', 'monto')
       or coalesce((v_item ->> 'discount_value')::numeric, 0) <= 0 then
      continue;
    end if;
    if exists (select 1 from public.promotions
                where store_id = p_store_id
                  and lower(name) = lower(trim(v_item ->> 'name'))) then
      update public.promotions set
        description = coalesce(v_item ->> 'description', ''),
        discount_type = v_item ->> 'discount_type',
        discount_value = (v_item ->> 'discount_value')::numeric,
        starts_at = (v_item ->> 'starts_at')::timestamptz,
        ends_at = (v_item ->> 'ends_at')::timestamptz,
        is_active = coalesce((v_item ->> 'is_active')::boolean, true)
      where store_id = p_store_id
        and lower(name) = lower(trim(v_item ->> 'name'));
    else
      insert into public.promotions
        (store_id, name, description, discount_type, discount_value,
         starts_at, ends_at, is_active)
      values (p_store_id, trim(v_item ->> 'name'),
        coalesce(v_item ->> 'description', ''),
        v_item ->> 'discount_type',
        (v_item ->> 'discount_value')::numeric,
        (v_item ->> 'starts_at')::timestamptz,
        (v_item ->> 'ends_at')::timestamptz,
        coalesce((v_item ->> 'is_active')::boolean, true));
    end if;
    v_counts := jsonb_set(v_counts, '{promotions}',
      to_jsonb((v_counts ->> 'promotions')::integer + 1));
  end loop;

  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'restaurant_tables', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'name', ''))) = 0 then continue; end if;
    select id into v_branch_id from public.branches
     where store_id = p_store_id
       and lower(name) = lower(trim(coalesce(v_item ->> 'branch_name', '')))
     limit 1;
    if v_branch_id is null then
      select id into v_branch_id from public.branches
       where store_id = p_store_id and is_active
       order by created_at limit 1;
    end if;
    if v_branch_id is null then
      v_counts := jsonb_set(v_counts, '{skipped_tables}',
        to_jsonb((v_counts ->> 'skipped_tables')::integer + 1));
      continue;
    end if;
    insert into public.restaurant_tables
      (store_id, branch_id, name, capacity, is_active)
    values (p_store_id, v_branch_id, trim(v_item ->> 'name'),
      greatest(1, coalesce((v_item ->> 'capacity')::integer, 2)),
      coalesce((v_item ->> 'is_active')::boolean, true))
    on conflict (branch_id, name) do update
      set capacity = excluded.capacity, is_active = excluded.is_active;
    v_counts := jsonb_set(v_counts, '{restaurant_tables}',
      to_jsonb((v_counts ->> 'restaurant_tables')::integer + 1));
    v_branch_id := null;
  end loop;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'respaldo.restaurar', 'stores', v_counts);
  return v_counts;
end;
$$;

revoke execute on function public.export_store_backup(uuid)
  from public, anon;
revoke execute on function public.import_store_backup(uuid, jsonb)
  from public, anon;
grant execute on function public.export_store_backup(uuid) to authenticated;
grant execute on function public.import_store_backup(uuid, jsonb)
  to authenticated;

create or replace function public.export_platform_backup()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Solo el superadministrador de la plataforma puede respaldar planes, módulos y giros.';
  end if;
  v_result := jsonb_build_object(
    'format', 'app-restaurante-respaldo-plataforma',
    'version', 1,
    'exported_at', now(),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description,
        'price_monthly_mxn', p.price_monthly_mxn, 'limits', p.limits,
        'trial_days', p.trial_days, 'grace_days', p.grace_days,
        'is_active', p.is_active, 'is_provisional', p.is_provisional,
        'sort_order', p.sort_order,
        'module_keys', coalesce((
          select jsonb_agg(pm.module_key order by pm.module_key)
          from public.plan_modules pm where pm.plan_id = p.id), '[]'::jsonb)
      ) order by p.sort_order, p.id)
      from public.plans p), '[]'::jsonb),
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', m.key, 'name', m.name, 'description', m.description,
        'sector', m.sector,
        'addon_price_monthly_mxn', m.addon_price_monthly_mxn,
        'is_addon', m.is_addon, 'sort_order', m.sort_order)
        order by m.sort_order, m.key)
      from public.modules m), '[]'::jsonb),
    'business_sectors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', bs.key, 'label', bs.label, 'group_label', bs.group_label,
        'module_keys', bs.module_keys, 'sort_order', bs.sort_order,
        'is_active', bs.is_active) order by bs.sort_order, bs.key)
      from public.business_sectors bs), '[]'::jsonb)
  );
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, detail)
  values (null, auth.uid(), 'respaldo.plataforma_exportar', 'platform',
          jsonb_build_object('plans',
            jsonb_array_length(v_result -> 'plans')));
  return v_result;
end;
$$;

create or replace function public.import_platform_backup(p_backup jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_counts jsonb := jsonb_build_object(
    'plans', 0, 'modules', 0, 'business_sectors', 0);
begin
  if not public.is_platform_admin() then
    raise exception 'Solo el superadministrador de la plataforma puede restaurar planes, módulos y giros.';
  end if;
  if p_backup ->> 'format'
       is distinct from 'app-restaurante-respaldo-plataforma'
     or (p_backup ->> 'version') is distinct from '1' then
    raise exception 'Este archivo no es un respaldo de plataforma compatible de APP RESTAURANTE.';
  end if;
  -- Solo catálogos de plataforma: establecimientos, suscripciones y
  -- cobros jamás se tocan desde un archivo.
  perform set_config('app.bypass_subscription_guard', 'on', true);
  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'modules', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'key', ''))) = 0 then continue; end if;
    insert into public.modules
      (key, name, description, sector, addon_price_monthly_mxn,
       is_addon, sort_order)
    values (trim(v_item ->> 'key'),
      coalesce(nullif(trim(v_item ->> 'name'), ''), trim(v_item ->> 'key')),
      coalesce(v_item ->> 'description', ''),
      coalesce(nullif(trim(v_item ->> 'sector'), ''), 'nucleo'),
      (v_item ->> 'addon_price_monthly_mxn')::numeric,
      coalesce((v_item ->> 'is_addon')::boolean, true),
      coalesce((v_item ->> 'sort_order')::integer, 0))
    on conflict (key) do update
      set name = excluded.name, description = excluded.description,
          sector = excluded.sector,
          addon_price_monthly_mxn = excluded.addon_price_monthly_mxn,
          is_addon = excluded.is_addon, sort_order = excluded.sort_order;
    v_counts := jsonb_set(v_counts, '{modules}',
      to_jsonb((v_counts ->> 'modules')::integer + 1));
  end loop;
  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'plans', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'id', ''))) = 0 then continue; end if;
    insert into public.plans
      (id, name, description, price_monthly_mxn, limits, trial_days,
       grace_days, is_active, is_provisional, sort_order)
    values (trim(v_item ->> 'id'),
      coalesce(nullif(trim(v_item ->> 'name'), ''), trim(v_item ->> 'id')),
      coalesce(v_item ->> 'description', ''),
      greatest(0, coalesce((v_item ->> 'price_monthly_mxn')::numeric, 0)),
      coalesce(v_item -> 'limits', '{}'::jsonb),
      greatest(0, coalesce((v_item ->> 'trial_days')::integer, 30)),
      greatest(0, coalesce((v_item ->> 'grace_days')::integer, 7)),
      coalesce((v_item ->> 'is_active')::boolean, true),
      coalesce((v_item ->> 'is_provisional')::boolean, true),
      coalesce((v_item ->> 'sort_order')::integer, 0))
    on conflict (id) do update
      set name = excluded.name, description = excluded.description,
          price_monthly_mxn = excluded.price_monthly_mxn,
          limits = excluded.limits, trial_days = excluded.trial_days,
          grace_days = excluded.grace_days, is_active = excluded.is_active,
          is_provisional = excluded.is_provisional,
          sort_order = excluded.sort_order;
    delete from public.plan_modules where plan_id = trim(v_item ->> 'id');
    insert into public.plan_modules (plan_id, module_key)
    select trim(v_item ->> 'id'), mk
      from jsonb_array_elements_text(
        coalesce(v_item -> 'module_keys', '[]'::jsonb)) as mk
     where exists (select 1 from public.modules m where m.key = mk)
    on conflict do nothing;
    v_counts := jsonb_set(v_counts, '{plans}',
      to_jsonb((v_counts ->> 'plans')::integer + 1));
  end loop;
  for v_item in select value from jsonb_array_elements(
      coalesce(p_backup -> 'business_sectors', '[]'::jsonb)) loop
    if length(trim(coalesce(v_item ->> 'key', ''))) = 0 then continue; end if;
    insert into public.business_sectors
      (key, label, group_label, module_keys, sort_order, is_active)
    values (trim(v_item ->> 'key'),
      coalesce(nullif(trim(v_item ->> 'label'), ''), trim(v_item ->> 'key')),
      coalesce(v_item ->> 'group_label', ''),
      coalesce(array(select jsonb_array_elements_text(
        coalesce(v_item -> 'module_keys', '[]'::jsonb))), '{}'),
      coalesce((v_item ->> 'sort_order')::integer, 0),
      coalesce((v_item ->> 'is_active')::boolean, true))
    on conflict (key) do update
      set label = excluded.label, group_label = excluded.group_label,
          module_keys = excluded.module_keys,
          sort_order = excluded.sort_order, is_active = excluded.is_active;
    v_counts := jsonb_set(v_counts, '{business_sectors}',
      to_jsonb((v_counts ->> 'business_sectors')::integer + 1));
  end loop;
  perform set_config('app.bypass_subscription_guard', '', true);
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, detail)
  values (null, auth.uid(), 'respaldo.plataforma_restaurar', 'platform',
          v_counts);
  return v_counts;
end;
$$;

revoke execute on function public.export_platform_backup()
  from public, anon;
revoke execute on function public.import_platform_backup(jsonb)
  from public, anon;
grant execute on function public.export_platform_backup() to authenticated;
grant execute on function public.import_platform_backup(jsonb)
  to authenticated;
