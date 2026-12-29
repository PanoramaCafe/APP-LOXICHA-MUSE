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
