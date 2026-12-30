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
