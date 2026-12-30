-- APP RESTAURANTE — Auditoría integral de seguridad (30-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal (después de la 025). Idempotente y no destructiva: no borra
-- datos, no desactiva RLS y no cambia firmas RPC. Informe completo en
-- docs/AUDITORIA_SEGURIDAD_2026-12-30.md.
--
-- Hallazgos que cierra (ver informe para el detalle y la severidad):
--  1) Folio de registro de negocio de 8 hex (32 bits) enumerable con el
--     correo conocido y sin límite de consultas: folios nuevos de 12 hex
--     (48 bits; los viejos siguen válidos) + límite de intentos por
--     correo/folio en la consulta pública de estado.
--  2) Escritura directa por API (PostgREST) de personal con permiso:
--     podía alterar totales, folio, código de seguimiento y marcar
--     «pagada» una operación sin pago, insertar pagos sueltos, cerrar o
--     borrar sesiones de caja, falsificar created_by y cambiar slug o
--     desactivar la tienda. Las RPC security definer siguen igual: la
--     guarda solo actúa cuando current_user es anon/authenticated
--     (escritura directa), no cuando el dueño de la función (postgres)
--     ejecuta una RPC revisada.
--  3) Antiabuso público por canal: rotando de canal (pedido/cita/
--     reservación/boleto) y de tienda se multiplicaba el límite por
--     teléfono. Tope global por teléfono entre canales públicos.
--  4) Tablas con escritura directa sin guarda de suspensión de
--     suscripción (lealtad, integraciones, permisos, límites de
--     variante, recetas): la tienda suspendida es solo lectura también
--     ahí.
--  5) Referencias de foto con esquema peligroso (javascript:, data:
--     no-imagen, http:) guardables en columnas de imagen: lista blanca
--     https / storage propio / data:image pequeña.
--  6) store_subscription_state ejecutable por anon/authenticated:
--     revelaba si cualquier tienda (uuid público en el marketplace)
--     está suspendida. Las vistas y RPC lo siguen usando por dentro.
--  7) Llaves de idempotencia cortas (8) en flujos públicos: el replay
--     devuelve folio/código de seguimiento, así que la llave es un
--     secreto; mínimo 16 en registros nuevos (NOT VALID: no toca los
--     existentes). El frontend ya genera UUID.
--  8) Auditoría: pagos, movimientos de caja, membresías y permisos
--     directos quedan en audit_log (sin PII, como el resto).
--  9) subscription_payments: el pago de suscripción no puede apuntar a
--     la suscripción de otra tienda (única FK simple entre tablas con
--     store_id). Push: endpoint solo https.

-- ---------------------------------------------------------------------------
-- 1) Folio más largo + límite de intentos en la consulta de estado
-- ---------------------------------------------------------------------------
alter table public.business_registration_requests
  drop constraint if exists business_registration_requests_folio_check;
alter table public.business_registration_requests
  add constraint business_registration_requests_folio_check
  check (folio ~ '^NEG-[0-9A-F]{8,12}$');

-- Las RPC existentes generan 8 hex; la guarda los extiende a 12 con
-- aleatoriedad nueva antes de insertar (RETURNING devuelve el folio
-- final). Un folio ya de 12 (o manual) no se toca.
create or replace function public.extend_business_folio()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.folio ~ '^NEG-[0-9A-F]{8}$' then
    new.folio := 'NEG-' || upper(substr(
      replace(gen_random_uuid()::text, '-', ''), 1, 12));
  end if;
  return new;
end;
$$;
revoke execute on function public.extend_business_folio()
  from public, anon, authenticated;

drop trigger if exists business_requests_extend_folio
  on public.business_registration_requests;
create trigger business_requests_extend_folio
  before insert on public.business_registration_requests
  for each row execute function public.extend_business_folio();

-- Registro de intentos de consulta pública (folio+correo). Solo guarda
-- el hash del correo, nunca el correo. Sin políticas ni grants: nadie
-- lo lee ni escribe por API; solo la RPC security definer.
create table if not exists public.public_lookup_attempts (
  id         bigint generated always as identity primary key,
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  folio      text not null check (length(folio) <= 32),
  created_at timestamptz not null default now()
);
alter table public.public_lookup_attempts enable row level security;
revoke all on public.public_lookup_attempts from public, anon, authenticated;
create index if not exists public_lookup_attempts_email_idx
  on public.public_lookup_attempts (email_hash, created_at desc);
create index if not exists public_lookup_attempts_folio_idx
  on public.public_lookup_attempts (folio, created_at desc);
create index if not exists public_lookup_attempts_created_idx
  on public.public_lookup_attempts (created_at);

comment on table public.public_lookup_attempts is
  'Intentos de consulta pública folio+correo (hash del correo, sin PII) para limitar enumeración. Privada: sin políticas ni grants; solo la RPC get_business_registration_status. Se limpia a las 24 h.';

create or replace function public.get_business_registration_status(
  p_folio text,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.business_registration_requests%rowtype;
  v_store public.stores%rowtype;
  v_folio text := upper(trim(coalesce(p_folio, '')));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_email_hash text := encode(sha256(convert_to(v_email, 'UTF8')), 'hex');
  v_attempts integer;
begin
  -- Anti-enumeración: para acertar hay que usar el correo real del
  -- solicitante, así que limitar por correo (y por folio) corta la
  -- búsqueda del folio sin afectar la consulta legítima ocasional.
  select count(*) into v_attempts
    from public.public_lookup_attempts
   where created_at > now() - interval '1 hour'
     and (email_hash = v_email_hash or folio = v_folio);
  if v_attempts >= 10 then
    -- Sin raise: lanzar revertiría el registro del intento y el
    -- límite nunca contaría los fallos. Se devuelve found=false.
    return jsonb_build_object('found', false, 'rate_limited', true,
      'message', 'Demasiadas consultas seguidas. Espera una hora e inténtalo de nuevo con tu folio y correo.');
  end if;
  insert into public.public_lookup_attempts (email_hash, folio)
  values (v_email_hash, left(v_folio, 32));
  delete from public.public_lookup_attempts
   where created_at < now() - interval '24 hours';

  select * into v_request from public.business_registration_requests
   where folio = v_folio and email = v_email;
  if not found then
    return jsonb_build_object('found', false, 'rate_limited', false,
      'message', 'No encontramos una solicitud con ese folio y correo. Revisa ambos datos.');
  end if;
  if v_request.created_store_id is not null then
    select * into v_store from public.stores
     where id = v_request.created_store_id;
  end if;
  return jsonb_build_object(
    'found', true,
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
revoke execute on function public.get_business_registration_status(text, text)
  from public;
grant execute on function public.get_business_registration_status(text, text)
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Escritura directa: operaciones, caja y tienda
-- ---------------------------------------------------------------------------
-- Discriminador: en una RPC security definer current_user es el dueño
-- (postgres); en PostgREST directo es anon/authenticated. La guarda
-- solo limita la vía directa; las RPC revisadas no cambian.
create or replace function public.guard_operation_direct_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    if new.channel in ('marketplace', 'agenda_en_linea',
                       'alojamiento_en_linea', 'eventos_en_linea') then
      raise exception 'Las solicitudes en línea se crean desde la vista del cliente, no directamente.';
    end if;
    if new.status <> 'solicitada' or new.payment_status <> 'pendiente' then
      raise exception 'Una operación nueva nace solicitada y con pago pendiente; los cobros se registran con el flujo de cobro.';
    end if;
    if (new.created_by is not null
        and new.created_by is distinct from auth.uid())
       or new.customer_user_id is not null
       or new.acknowledged_at is not null
       or new.acknowledged_by is not null then
      raise exception 'La operación debe registrarse a tu nombre.';
    end if;
    if new.discount > new.subtotal
       or abs(new.total - (new.subtotal - new.discount + new.tax
                           + new.delivery_fee)) > 0.01 then
      raise exception 'Los montos de la operación no cuadran.';
    end if;
    return new;
  end if;
  -- UPDATE directo: identidad y dinero inmutables. El estado sigue la
  -- máquina de transiciones existente; el eje de pago solo admite el
  -- reembolso que ya ofrece el panel (pagada → reembolsada), nunca
  -- marcar pagada sin registrar el pago.
  if new.id is distinct from old.id
     or new.store_id is distinct from old.store_id
     or new.branch_id is distinct from old.branch_id
     or new.customer_id is distinct from old.customer_id
     or new.table_id is distinct from old.table_id
     or new.operation_type is distinct from old.operation_type
     or new.channel is distinct from old.channel
     or new.folio is distinct from old.folio
     or new.idempotency_key is distinct from old.idempotency_key
     or new.public_tracking_code is distinct from old.public_tracking_code
     or new.customer_user_id is distinct from old.customer_user_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.subtotal is distinct from old.subtotal
     or new.discount is distinct from old.discount
     or new.tax is distinct from old.tax
     or new.delivery_fee is distinct from old.delivery_fee
     or new.total is distinct from old.total
     or new.fulfillment_type is distinct from old.fulfillment_type
     or new.customer_name is distinct from old.customer_name
     or new.customer_phone is distinct from old.customer_phone
     or new.delivery_address is distinct from old.delivery_address then
    raise exception 'Esos datos de la operación no se pueden cambiar directamente.';
  end if;
  if new.payment_status is distinct from old.payment_status
     and not (old.payment_status = 'pagada'
              and new.payment_status = 'reembolsada') then
    raise exception 'El pago se registra con el flujo de cobro, no cambiando el estado a mano.';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_operation_direct_write()
  from public, anon, authenticated;

drop trigger if exists operations_direct_write_guard on public.operations;
create trigger operations_direct_write_guard
  before insert or update on public.operations
  for each row execute function public.guard_operation_direct_write();

-- Pagos: append-only y solo por RPC (confirm_sale /
-- register_operation_payment calculan el monto en servidor). El
-- frontend nunca inserta pagos directos.
drop policy if exists payments_insert on public.payments;

create or replace function public.guard_cash_direct_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'cash_sessions' then
    if tg_op <> 'INSERT' then
      raise exception 'La sesión de caja se cierra con el flujo de cierre, no directamente.';
    end if;
    if new.opened_by is distinct from auth.uid()
       or new.status <> 'abierta'
       or new.closed_by is not null or new.closed_at is not null
       or new.counted_amount is not null
       or new.expected_amount is not null
       or new.difference is not null then
      raise exception 'Una sesión de caja nueva nace abierta y a tu nombre.';
    end if;
    return new;
  end if;
  -- cash_movements: solo movimientos manuales en sesión abierta.
  if tg_op <> 'INSERT' then
    raise exception 'Los movimientos de caja no se editan ni se borran.';
  end if;
  if new.created_by is distinct from auth.uid() then
    raise exception 'El movimiento debe registrarse a tu nombre.';
  end if;
  if new.movement_type not in ('entrada', 'salida', 'retiro')
     or new.operation_id is not null
     or new.purchase_id is not null
     or new.purchase_payment_id is not null
     or new.expense_id is not null then
    raise exception 'Ese tipo de movimiento lo registra el sistema al cobrar o pagar.';
  end if;
  if not exists (select 1 from public.cash_sessions s
                  where s.id = new.session_id
                    and s.store_id = new.store_id
                    and s.status = 'abierta') then
    raise exception 'La sesión de caja no está abierta.';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_cash_direct_write()
  from public, anon, authenticated;

drop trigger if exists cash_sessions_direct_write_guard
  on public.cash_sessions;
create trigger cash_sessions_direct_write_guard
  before insert or update or delete on public.cash_sessions
  for each row execute function public.guard_cash_direct_write();

drop trigger if exists cash_movements_direct_write_guard
  on public.cash_movements;
create trigger cash_movements_direct_write_guard
  before insert or update or delete on public.cash_movements
  for each row execute function public.guard_cash_direct_write();

-- Tienda: slug e is_active no se cambian por tabla. El slug sostiene
-- enlaces públicos y de seguimiento; activar/suspender es de la
-- plataforma (RPC) o del alta, no de settings.write.
create or replace function public.guard_store_direct_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if new.slug is distinct from old.slug then
    raise exception 'El identificador público (slug) del negocio no se puede cambiar.';
  end if;
  if new.is_active is distinct from old.is_active then
    raise exception 'Activar o suspender el establecimiento lo hace la plataforma.';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_store_direct_write()
  from public, anon, authenticated;

drop trigger if exists stores_direct_write_guard on public.stores;
create trigger stores_direct_write_guard
  before update on public.stores
  for each row execute function public.guard_store_direct_write();

-- ---------------------------------------------------------------------------
-- 3) Antiabuso público global por teléfono (todos los canales/tiendas)
-- ---------------------------------------------------------------------------
create or replace function public.guard_public_request_abuse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
begin
  if new.channel not in ('marketplace', 'agenda_en_linea',
                         'alojamiento_en_linea', 'eventos_en_linea')
     or new.customer_phone is null then
    return new;
  end if;
  select count(*) into v_recent
    from public.operations
   where channel in ('marketplace', 'agenda_en_linea',
                     'alojamiento_en_linea', 'eventos_en_linea')
     and customer_phone = new.customer_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 9 then
    raise exception 'Ya enviaste varias solicitudes recientes. Espera unos minutos antes de enviar otra.';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_public_request_abuse()
  from public, anon, authenticated;

drop trigger if exists operations_public_abuse_guard on public.operations;
create trigger operations_public_abuse_guard
  before insert on public.operations
  for each row execute function public.guard_public_request_abuse();

-- ---------------------------------------------------------------------------
-- 4) Suspensión = solo lectura también en tablas que faltaban
-- ---------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'loyalty_cards', 'loyalty_ledger', 'store_integrations',
    'store_member_permissions', 'product_choice_variant_limits',
    'variant_recipe_factors', 'recipe_consumptions'
  ] loop
    execute format(
      'drop trigger if exists %I on public.%I',
      v_table || '_subscription_writable', v_table);
    execute format(
      'create trigger %I before insert or update or delete '
      || 'on public.%I for each row '
      || 'execute function public.guard_subscription_writable()',
      v_table || '_subscription_writable', v_table);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Fotos: lista blanca de esquemas
-- ---------------------------------------------------------------------------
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
  elsif tg_table_name in ('appointment_services', 'lodging_units',
                          'events') then
    v_store_id := new.store_id;
    v_refs := array[new.image_ref];
  else
    v_store_id := new.store_id;
    v_refs := array[new.image_url];
  end if;
  foreach v_ref in array v_refs loop
    if v_ref is null or v_ref = '' then
      continue;
    end if;
    -- Solo https externa, foto propia del bucket o data:image pequeña.
    -- javascript:, data:text/html, http: y demás esquemas no entran:
    -- la referencia se pinta como imagen/enlace en sesiones ajenas.
    if v_ref like 'storage://%'
       and v_ref not like 'storage://store-media/' || v_store_id || '/%' then
      raise exception 'La foto no pertenece a este establecimiento.';
    end if;
    if v_ref !~ '^https://[^[:space:]]+$'
       and v_ref !~ '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$'
       and v_ref not like 'storage://store-media/' || v_store_id || '/%' then
      raise exception 'La foto debe ser una subida de la app o una URL https.';
    end if;
    if v_ref like 'storage://store-media/%/comprobantes/%' then
      raise exception 'Un comprobante privado no puede usarse como foto pública.';
    end if;
  end loop;
  return new;
end;
$$;
revoke execute on function public.guard_store_media_ref()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6) Estado de suscripción: no es información pública
-- ---------------------------------------------------------------------------
-- anon ya no la ejecuta. authenticated sí, pero la función misma exige
-- membresía de esa tienda o plataforma en llamada directa; el uso
-- interno (vistas públicas vía store_publicly_visible, RPC públicas
-- sin sesión) se marca con una bandera transaccional que solo pone
-- store_publicly_visible, así un cliente con sesión sigue viendo el
-- marketplace sin poder consultar el estado de una tienda ajena.
revoke execute on function public.store_subscription_state(uuid, timestamptz)
  from public, anon;
grant execute on function public.store_subscription_state(uuid, timestamptz)
  to authenticated;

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
  if auth.uid() is not null
     and coalesce(nullif(current_setting(
           'app.subscription_internal', true), ''), '') <> 'on'
     and not public.is_store_member(p_store_id)
     and not public.is_platform_admin() then
    raise exception 'Sin acceso al estado de suscripción de este establecimiento.';
  end if;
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
revoke execute on function public.store_subscription_state(uuid, timestamptz)
  from public, anon;
grant execute on function public.store_subscription_state(uuid, timestamptz)
  to authenticated;

create or replace function public.store_publicly_visible(p_store_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.subscription_internal', 'on', true);
  return public.store_subscription_state(p_store_id)
         not in ('suspendida', 'cancelada');
end;
$$;
revoke execute on function public.store_publicly_visible(uuid) from public;
grant execute on function public.store_publicly_visible(uuid)
  to anon, authenticated;

-- assert_store_writable también consulta el estado por dentro (triggers
-- de suspensión y RPC públicas con cliente en sesión): misma marca
-- interna, cuerpo idéntico al de la migración 021.
create or replace function public.assert_store_writable(p_store_id uuid)
returns void
language plpgsql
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
  perform set_config('app.subscription_internal', 'on', true);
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
revoke execute on function public.assert_store_writable(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7) Llaves de idempotencia públicas con entropía mínima
-- ---------------------------------------------------------------------------
alter table public.business_registration_requests
  drop constraint if exists
    business_registration_requests_idempotency_key_check;
alter table public.business_registration_requests
  add constraint business_registration_requests_idempotency_key_check
  check (idempotency_key is null
         or (length(idempotency_key) between 16 and 128
             and idempotency_key ~ '^[A-Za-z0-9._-]+$'))
  not valid;

alter table public.operations
  drop constraint if exists operations_idempotency_key_length_check;
alter table public.operations
  add constraint operations_idempotency_key_length_check
  check (idempotency_key is null
         or channel not in ('marketplace', 'agenda_en_linea',
                            'alojamiento_en_linea', 'eventos_en_linea')
         or length(idempotency_key) between 16 and 128)
  not valid;

-- ---------------------------------------------------------------------------
-- 8) Auditoría de dinero y personal (sin PII en el detalle)
-- ---------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'payments', 'cash_movements', 'store_members',
    'store_member_permissions'
  ] loop
    execute format('drop trigger if exists %I on public.%I',
                   v_table || '_audit', v_table);
    execute format(
      'create trigger %I after insert or update or delete '
      || 'on public.%I for each row '
      || 'execute function public.log_audit()',
      v_table || '_audit', v_table);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 9) Pago de suscripción de la misma tienda + push solo https
-- ---------------------------------------------------------------------------
create or replace function public.guard_subscription_payment_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.subscription_id is not null and not exists (
    select 1 from public.store_subscriptions s
     where s.id = new.subscription_id and s.store_id = new.store_id
  ) then
    raise exception 'El pago no corresponde a una suscripción de este establecimiento.';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_subscription_payment_store()
  from public, anon, authenticated;

drop trigger if exists subscription_payments_store_guard
  on public.subscription_payments;
create trigger subscription_payments_store_guard
  before insert or update on public.subscription_payments
  for each row execute function public.guard_subscription_payment_store();

alter table public.push_subscriptions
  drop constraint if exists push_subscriptions_endpoint_https_check;
alter table public.push_subscriptions
  add constraint push_subscriptions_endpoint_https_check
  check (endpoint ~ '^https://[^[:space:]]+$'
         and length(endpoint) <= 2048)
  not valid;
