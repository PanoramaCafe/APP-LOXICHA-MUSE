-- APP RESTAURANTE — Bloque E: agenda y citas (29-dic-2026).
-- Servicios profesionales, salud y belleza, SOLO administrativo:
-- SIN expediente clínico, diagnósticos ni datos sensibles de salud.
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el coordinador.
--
-- Decisiones:
-- * Modelo propio de agenda conectado al motor transversal: cada cita es
--   una fila en appointments enlazada 1 a 1 con una operations de tipo
--   'cita' (folio CITA-…, estados, historial, alarma, cobro y caja se
--   reutilizan; no se duplica ningún sistema de pagos).
-- * Los servicios agendables NO son productos: nunca aparecen como
--   comida ni entran a un carrito. El snapshot nombre/precio va en
--   operation_items con product_id null.
-- * Anti-doble-reserva transaccional: advisory lock por profesional +
--   revalidación de horario/bloqueos/traslapes dentro de la misma
--   transacción. La disponibilidad que ve el cliente nunca es la verdad.
-- * Sin pago en línea: método habilitado del negocio y cobro registrado
--   al atender con register_operation_payment (efectivo exige caja
--   abierta y genera movimiento; tarjeta/transferencia sin movimiento;
--   idempotente). Quien atiende la agenda (agenda.write) puede registrar
--   el cobro de la cita; la mecánica de caja es la misma que pedidos.
-- * anon sin tablas base: solo vistas públicas curadas (servicios y
--   profesionales publicados) y RPC de disponibilidad/crear/consultar/
--   cancelar la propia cita por código. Nunca nombres ni teléfonos de
--   otros clientes.
-- * Superadministrador sin acceso a citas ajenas: ningún bypass de
--   plataforma en políticas ni RPC de agenda (has_store_permission ya
--   exige membresía en ESTA tienda desde la migración 016).
-- * Reglas seguras por defecto: citas en línea APAGADAS hasta que el
--   dueño configure servicios con precio, profesional con horario y
--   encienda «Aceptar citas en línea». Plantillas en $0/no disponibles.

-- 1) Estado no_asistio y guarda de transiciones por tipo ---------------------
do $$
declare
  v_con record;
begin
  for v_con in
    select conname, pg_get_constraintdef(oid) as def
      from pg_constraint
     where conrelid = 'public.operations'::regclass and contype = 'c'
  loop
    if v_con.def like '%solicitada%' and v_con.def like '%finalizada%'
       and v_con.def not like '%no_asistio%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
  end loop;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_status_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_status_check
      check (status in ('solicitada', 'confirmada', 'en_ejecucion', 'lista',
                        'finalizada', 'rechazada', 'cancelada', 'vencida',
                        'no_asistio'));
  end if;
end $$;

-- Pedidos pasan por «lista» y nunca no_asistio; citas terminan directo
-- desde en_ejecucion, pueden cerrar no_asistio y nunca usan «lista».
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
    elsif old.operation_type = 'cita' then
      if not (
        (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
        (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida', 'no_asistio')) or
        (old.status = 'en_ejecucion' and new.status in ('finalizada', 'cancelada'))
      ) then
        raise exception 'Transición inválida para una cita: % → %.', old.status, new.status;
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

create index if not exists operations_unacknowledged_appointments_idx
  on public.operations (store_id, created_at)
  where channel = 'agenda_en_linea' and status = 'solicitada'
    and acknowledged_at is null;

-- 2) Permisos de agenda -------------------------------------------------------
insert into public.permissions (key, description, module_key) values
  ('agenda.read',   'Ver agenda, servicios, profesionales y citas', 'agenda'),
  ('agenda.write',  'Atender citas: aceptar, reprogramar y cobrar', 'agenda'),
  ('agenda.config', 'Configurar servicios, profesionales, horarios y reglas', 'agenda')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission_key) values
  ('owner', 'agenda.read'), ('owner', 'agenda.write'),
  ('owner', 'agenda.config'),
  ('admin', 'agenda.read'), ('admin', 'agenda.write'),
  ('admin', 'agenda.config'),
  -- Staff opera citas a diario; configurar es owner/admin o concesión.
  ('staff', 'agenda.read'), ('staff', 'agenda.write')
on conflict do nothing;

-- Perfil recepción: agenda y clientes, sin configurar.
insert into public.profile_permissions (profile_key, permission_key) values
  ('recepcion', 'agenda.read'), ('recepcion', 'agenda.write'),
  ('recepcion', 'customers.read'), ('recepcion', 'customers.write')
on conflict do nothing;

-- 3) Tablas de agenda ---------------------------------------------------------
create table public.appointment_services (
  id               uuid primary key default gen_random_uuid(),
  store_id         uuid not null references public.stores (id)
                     on delete cascade,
  name             text not null
                     check (length(trim(name)) between 1 and 120),
  description      text not null default ''
                     check (length(description) <= 500),
  duration_minutes integer not null
                     check (duration_minutes between 5 and 480),
  price            numeric(12,2) not null default 0
                     check (price >= 0 and price <= 50000),
  image_ref        text check (image_ref is null
                               or length(image_ref) <= 2048),
  is_available     boolean not null default false,
  is_active        boolean not null default true,
  sort_order       integer not null default 99,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, store_id),
  -- Disponible exige precio real: una plantilla $0 nunca se publica.
  check (not is_available or price > 0)
);
create index appointment_services_store_idx
  on public.appointment_services (store_id, sort_order, name);

create table public.appointment_professionals (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null,
  branch_id  uuid not null,
  name       text not null check (length(trim(name)) between 1 and 80),
  is_active  boolean not null default true,
  sort_order integer not null default 99,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade
);
create index appointment_professionals_store_idx
  on public.appointment_professionals (store_id, sort_order, name);

create table public.appointment_professional_services (
  id uuid not null default gen_random_uuid() unique,
  store_id        uuid not null,
  professional_id uuid not null,
  service_id      uuid not null,
  primary key (professional_id, service_id),
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete cascade,
  foreign key (service_id, store_id)
    references public.appointment_services (id, store_id)
    on delete cascade
);
create index appointment_professional_services_store_idx
  on public.appointment_professional_services (store_id);

create table public.appointment_schedules (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null,
  professional_id uuid not null,
  weekday         integer not null check (weekday between 1 and 7),
  start_time      time not null,
  end_time        time not null,
  created_at      timestamptz not null default now(),
  check (end_time > start_time),
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete cascade
);
create index appointment_schedules_professional_idx
  on public.appointment_schedules (professional_id, weekday, start_time);
create index appointment_schedules_store_idx
  on public.appointment_schedules (store_id);

create table public.appointment_blocks (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null,
  professional_id uuid not null,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  reason          text not null default '' check (length(reason) <= 200),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete cascade
);
create index appointment_blocks_professional_idx
  on public.appointment_blocks (professional_id, starts_at);
create index appointment_blocks_store_idx
  on public.appointment_blocks (store_id);

create table public.agenda_settings (
  id uuid not null default gen_random_uuid() unique,
  store_id                    uuid primary key
                                references public.stores (id)
                                on delete cascade,
  accepts_online_appointments boolean not null default false,
  min_notice_minutes          integer not null default 60
                                check (min_notice_minutes
                                       between 0 and 10080),
  horizon_days                integer not null default 30
                                check (horizon_days between 1 and 180),
  cancel_notice_minutes       integer not null default 120
                                check (cancel_notice_minutes
                                       between 0 and 10080),
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

create table public.appointments (
  id                uuid primary key default gen_random_uuid(),
  store_id          uuid not null,
  branch_id         uuid not null,
  operation_id      uuid not null unique,
  service_id        uuid,
  professional_id   uuid not null,
  service_name      text not null,
  professional_name text not null,
  duration_minutes  integer not null
                      check (duration_minutes between 5 and 480),
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  customer_note     text not null default ''
                      check (length(customer_note) <= 300),
  private_note      text not null default ''
                      check (length(private_note) <= 500),
  channel           text not null
                      check (channel in ('agenda_en_linea',
                                         'agenda_manual')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, store_id),
  check (ends_at > starts_at),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (service_id, store_id)
    references public.appointment_services (id, store_id)
    on delete set null,
  foreign key (professional_id, store_id)
    references public.appointment_professionals (id, store_id)
    on delete restrict
);
create index appointments_store_starts_idx
  on public.appointments (store_id, starts_at);
create index appointments_professional_starts_idx
  on public.appointments (professional_id, starts_at);

comment on table public.appointment_services is
  'Servicios agendables del negocio (Bloque E). Modelo propio: nunca son productos ni entran a un carrito. Disponible exige precio > 0.';
comment on table public.appointments is
  'Detalle de agenda de una operations tipo cita (1 a 1). Solo administrativo: sin expediente clínico ni datos de salud. private_note nunca se muestra al cliente.';
comment on column public.appointments.private_note is
  'Nota privada mínima del negocio (administrativa). Nunca visible al cliente ni en seguimiento público.';

create trigger appointment_services_set_updated_at
  before update on public.appointment_services
  for each row execute function public.set_updated_at();
create trigger appointment_professionals_set_updated_at
  before update on public.appointment_professionals
  for each row execute function public.set_updated_at();
create trigger appointment_blocks_set_updated_at
  before update on public.appointment_blocks
  for each row execute function public.set_updated_at();
create trigger agenda_settings_set_updated_at
  before update on public.agenda_settings
  for each row execute function public.set_updated_at();
create trigger appointments_set_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

create trigger appointment_services_audit
  after insert or update or delete on public.appointment_services
  for each row execute function public.log_audit();
create trigger appointment_professionals_audit
  after insert or update or delete on public.appointment_professionals
  for each row execute function public.log_audit();
create trigger agenda_settings_audit
  after insert or update or delete on public.agenda_settings
  for each row execute function public.log_audit();

-- Foto de servicio: misma guarda anti-referencia cruzada de la 014/017.
drop trigger if exists appointment_services_media_ref_guard
  on public.appointment_services;
create trigger appointment_services_media_ref_guard
  before insert or update of image_ref on public.appointment_services
  for each row execute function public.guard_store_media_ref();

-- 4) RLS deny-by-default: lectura interna con agenda.read; escritura solo
--    por RPC validadas (sin políticas de escritura directa). -------------
alter table public.appointment_services enable row level security;
alter table public.appointment_professionals enable row level security;
alter table public.appointment_professional_services
  enable row level security;
alter table public.appointment_schedules enable row level security;
alter table public.appointment_blocks enable row level security;
alter table public.agenda_settings enable row level security;
alter table public.appointments enable row level security;

drop policy if exists appointment_services_select
  on public.appointment_services;
create policy appointment_services_select on public.appointment_services
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_professionals_select
  on public.appointment_professionals;
create policy appointment_professionals_select
  on public.appointment_professionals
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_professional_services_select
  on public.appointment_professional_services;
create policy appointment_professional_services_select
  on public.appointment_professional_services
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_schedules_select
  on public.appointment_schedules;
create policy appointment_schedules_select on public.appointment_schedules
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointment_blocks_select
  on public.appointment_blocks;
create policy appointment_blocks_select on public.appointment_blocks
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists agenda_settings_select on public.agenda_settings;
create policy agenda_settings_select on public.agenda_settings
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists appointments_select on public.appointments;
create policy appointments_select on public.appointments
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read'));

-- Recepción (agenda.read sin operations.read) lee SOLO operaciones,
-- líneas, historial y pagos de tipo cita; pedidos siguen cerrados.
drop policy if exists operations_agenda_select on public.operations;
create policy operations_agenda_select on public.operations
  for select to authenticated
  using (operation_type = 'cita'
         and public.has_store_permission(store_id, 'agenda.read'));
drop policy if exists operation_items_agenda_select
  on public.operation_items;
create policy operation_items_agenda_select on public.operation_items
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_items.operation_id
              and o.store_id = operation_items.store_id
              and o.operation_type = 'cita'));
drop policy if exists operation_history_agenda_select
  on public.operation_history;
create policy operation_history_agenda_select on public.operation_history
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read')
         and exists (
           select 1 from public.operations o
            where o.id = operation_history.operation_id
              and o.store_id = operation_history.store_id
              and o.operation_type = 'cita'));
drop policy if exists payments_agenda_select on public.payments;
create policy payments_agenda_select on public.payments
  for select to authenticated
  using (public.has_store_permission(store_id, 'agenda.read')
         and exists (
           select 1 from public.operations o
            where o.id = payments.operation_id
              and o.store_id = payments.store_id
              and o.operation_type = 'cita'));

revoke all on public.appointment_services,
  public.appointment_professionals,
  public.appointment_professional_services,
  public.appointment_schedules, public.appointment_blocks,
  public.agenda_settings, public.appointments
from public, anon;
grant select on public.appointment_services,
  public.appointment_professionals,
  public.appointment_professional_services,
  public.appointment_schedules, public.appointment_blocks,
  public.agenda_settings, public.appointments
to authenticated;

-- 5) Helpers internos (sin grant a anon/authenticated) ------------------------
create or replace function public.agenda_clean_text(
  p_value text, p_max integer
)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(trim(regexp_replace(coalesce(p_value, ''), '\s+', ' ', 'g')),
              p_max);
$$;

create or replace function public.agenda_normalize_phone(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_phone text;
begin
  v_phone := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  return v_phone;
end;
$$;

create or replace function public.agenda_require_config(p_store_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_store_permission(p_store_id, 'agenda.config') then
    raise exception 'Sin permiso para configurar la agenda de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'agenda') then
    raise exception 'El módulo Agenda y citas no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

create or replace function public.agenda_require_write(p_store_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_store_permission(p_store_id, 'agenda.write') then
    raise exception 'Sin permiso para atender citas de este establecimiento.';
  end if;
  if not public.store_module_activated(p_store_id, 'agenda') then
    raise exception 'El módulo Agenda y citas no está activado en este establecimiento. Actívalo en Planes y módulos.';
  end if;
end;
$$;

-- ¿El profesional trabaja ese intervalo según su horario semanal, en la
-- zona horaria del negocio? El intervalo debe caber en UN tramo.
create or replace function public.agenda_within_schedule(
  p_professional_id uuid,
  p_timezone text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.appointment_schedules sch
     where sch.professional_id = p_professional_id
       and sch.weekday = extract(isodow from
             (p_starts_at at time zone p_timezone))::integer
       and (p_starts_at at time zone p_timezone)::date
           = (p_ends_at at time zone p_timezone)::date
       and (p_starts_at at time zone p_timezone)::time >= sch.start_time
       and (p_ends_at at time zone p_timezone)::time <= sch.end_time
  );
$$;

-- Choque con bloqueo o cita viva del profesional (excluye una operación
-- al reprogramar). Estados que ocupan: solicitada/confirmada/en curso.
create or replace function public.agenda_has_clash(
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_exclude_operation_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.appointment_blocks b
     where b.professional_id = p_professional_id
       and b.starts_at < p_ends_at and p_starts_at < b.ends_at
  ) or exists (
    select 1
      from public.appointments a
      join public.operations o on o.id = a.operation_id
     where a.professional_id = p_professional_id
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and (p_exclude_operation_id is null
            or a.operation_id <> p_exclude_operation_id)
       and a.starts_at < p_ends_at and p_starts_at < a.ends_at
  );
$$;

revoke execute on function public.agenda_clean_text(text, integer)
  from public, anon, authenticated;
revoke execute on function public.agenda_normalize_phone(text)
  from public, anon, authenticated;
revoke execute on function public.agenda_require_config(uuid)
  from public, anon, authenticated;
revoke execute on function public.agenda_require_write(uuid)
  from public, anon, authenticated;
revoke execute on function public.agenda_within_schedule(
  uuid, text, timestamptz, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.agenda_has_clash(
  uuid, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;

-- 6) Configuración: servicios, profesionales, horarios, bloqueos, reglas -----
create or replace function public.save_appointment_service(
  p_store_id uuid,
  p_service_id uuid,
  p_name text,
  p_description text,
  p_duration_minutes integer,
  p_price numeric,
  p_image_ref text,
  p_is_available boolean,
  p_is_active boolean,
  p_sort_order integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_description text;
  v_row public.appointment_services%rowtype;
begin
  perform public.agenda_require_config(p_store_id);
  v_name := public.agenda_clean_text(p_name, 120);
  v_description := public.agenda_clean_text(p_description, 500);
  if length(v_name) < 1 then
    raise exception 'Escribe el nombre del servicio.';
  end if;
  if p_duration_minutes is null
     or p_duration_minutes not between 5 and 480 then
    raise exception 'La duración debe ser de 5 a 480 minutos.';
  end if;
  if p_price is null or p_price < 0 or p_price > 50000 then
    raise exception 'El precio debe ser de $0 a $50,000.00.';
  end if;
  if coalesce(p_is_available, false) and p_price <= 0 then
    raise exception 'Pon un precio mayor a $0 antes de encender «Disponible».';
  end if;
  if p_service_id is null then
    insert into public.appointment_services
      (store_id, name, description, duration_minutes, price, image_ref,
       is_available, is_active, sort_order)
    values
      (p_store_id, v_name, v_description, p_duration_minutes,
       round(p_price, 2), nullif(trim(coalesce(p_image_ref, '')), ''),
       coalesce(p_is_available, false), coalesce(p_is_active, true),
       coalesce(p_sort_order, 99))
    returning * into v_row;
  else
    update public.appointment_services
       set name = v_name, description = v_description,
           duration_minutes = p_duration_minutes,
           price = round(p_price, 2),
           image_ref = nullif(trim(coalesce(p_image_ref, '')), ''),
           is_available = coalesce(p_is_available, false),
           is_active = coalesce(p_is_active, true),
           sort_order = coalesce(p_sort_order, sort_order)
     where id = p_service_id and store_id = p_store_id
    returning * into v_row;
    if not found then
      raise exception 'El servicio no existe en este establecimiento.';
    end if;
  end if;
  return jsonb_build_object(
    'service_id', v_row.id, 'name', v_row.name,
    'is_available', v_row.is_available);
end;
$$;

create or replace function public.save_appointment_professional(
  p_store_id uuid,
  p_branch_id uuid,
  p_professional_id uuid,
  p_name text,
  p_service_ids uuid[],
  p_is_active boolean,
  p_sort_order integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_row public.appointment_professionals%rowtype;
  v_service_id uuid;
begin
  perform public.agenda_require_config(p_store_id);
  v_name := public.agenda_clean_text(p_name, 80);
  if length(v_name) < 1 then
    raise exception 'Escribe el nombre de quién atiende.';
  end if;
  if not exists (
    select 1 from public.branches
     where id = p_branch_id and store_id = p_store_id and is_active
  ) then
    raise exception 'La sucursal no existe o no está activa en este establecimiento.';
  end if;
  if p_professional_id is null then
    insert into public.appointment_professionals
      (store_id, branch_id, name, is_active, sort_order)
    values
      (p_store_id, p_branch_id, v_name, coalesce(p_is_active, true),
       coalesce(p_sort_order, 99))
    returning * into v_row;
  else
    update public.appointment_professionals
       set branch_id = p_branch_id, name = v_name,
           is_active = coalesce(p_is_active, true),
           sort_order = coalesce(p_sort_order, sort_order)
     where id = p_professional_id and store_id = p_store_id
    returning * into v_row;
    if not found then
      raise exception 'El profesional no existe en este establecimiento.';
    end if;
  end if;
  delete from public.appointment_professional_services
   where professional_id = v_row.id and store_id = p_store_id;
  foreach v_service_id in array coalesce(p_service_ids, '{}'::uuid[]) loop
    if not exists (
      select 1 from public.appointment_services
       where id = v_service_id and store_id = p_store_id
    ) then
      raise exception 'Un servicio elegido no existe en este establecimiento.';
    end if;
    insert into public.appointment_professional_services
      (store_id, professional_id, service_id)
    values (p_store_id, v_row.id, v_service_id)
    on conflict do nothing;
  end loop;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'save_appointment_professional',
     'appointment_professionals', v_row.id,
     jsonb_build_object('name', v_row.name));
  return jsonb_build_object(
    'professional_id', v_row.id, 'name', v_row.name);
end;
$$;

-- Reemplaza el horario semanal completo (atómico).
-- p_ranges: [{"weekday":1,"start_time":"09:00","end_time":"14:00"}, …]
create or replace function public.save_appointment_schedule(
  p_store_id uuid,
  p_professional_id uuid,
  p_ranges jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_weekday integer;
  v_start time;
  v_end time;
  v_count integer := 0;
begin
  perform public.agenda_require_config(p_store_id);
  if not exists (
    select 1 from public.appointment_professionals
     where id = p_professional_id and store_id = p_store_id
  ) then
    raise exception 'El profesional no existe en este establecimiento.';
  end if;
  if p_ranges is null or jsonb_typeof(p_ranges) <> 'array'
     or jsonb_array_length(p_ranges) > 21 then
    raise exception 'El horario semanal no es válido.';
  end if;
  -- Validar todo antes de borrar el horario anterior.
  for v_item in select value from jsonb_array_elements(p_ranges) loop
    begin
      v_weekday := (v_item ->> 'weekday')::integer;
      v_start := (v_item ->> 'start_time')::time;
      v_end := (v_item ->> 'end_time')::time;
    exception when others then
      raise exception 'Escribe las horas en formato 24 h (ej. 09:00 a 18:00).';
    end;
    if v_weekday not between 1 and 7 or v_end <= v_start then
      raise exception 'La hora de término debe ser después de la hora de inicio.';
    end if;
  end loop;
  delete from public.appointment_schedules
   where professional_id = p_professional_id and store_id = p_store_id;
  for v_item in select value from jsonb_array_elements(p_ranges) loop
    insert into public.appointment_schedules
      (store_id, professional_id, weekday, start_time, end_time)
    values
      (p_store_id, p_professional_id,
       (v_item ->> 'weekday')::integer,
       (v_item ->> 'start_time')::time,
       (v_item ->> 'end_time')::time);
    v_count := v_count + 1;
  end loop;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'save_appointment_schedule',
     'appointment_professionals', p_professional_id,
     jsonb_build_object('ranges', v_count));
  return jsonb_build_object(
    'professional_id', p_professional_id, 'ranges', v_count);
end;
$$;

create or replace function public.save_appointment_block(
  p_store_id uuid,
  p_professional_id uuid,
  p_block_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointment_blocks%rowtype;
begin
  perform public.agenda_require_config(p_store_id);
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'El término del bloqueo debe ser después del inicio.';
  end if;
  if not exists (
    select 1 from public.appointment_professionals
     where id = p_professional_id and store_id = p_store_id
  ) then
    raise exception 'El profesional no existe en este establecimiento.';
  end if;
  if p_block_id is null then
    insert into public.appointment_blocks
      (store_id, professional_id, starts_at, ends_at, reason)
    values
      (p_store_id, p_professional_id, p_starts_at, p_ends_at,
       public.agenda_clean_text(p_reason, 200))
    returning * into v_row;
  else
    update public.appointment_blocks
       set professional_id = p_professional_id,
           starts_at = p_starts_at, ends_at = p_ends_at,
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
    (p_store_id, auth.uid(), 'save_appointment_block',
     'appointment_blocks', v_row.id, '{}'::jsonb);
  return jsonb_build_object('block_id', v_row.id);
end;
$$;

create or replace function public.delete_appointment_block(
  p_store_id uuid,
  p_block_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.agenda_require_config(p_store_id);
  delete from public.appointment_blocks
   where id = p_block_id and store_id = p_store_id;
  if not found then
    raise exception 'El bloqueo no existe en este establecimiento.';
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store_id, auth.uid(), 'delete_appointment_block',
     'appointment_blocks', p_block_id, '{}'::jsonb);
  return jsonb_build_object('block_id', p_block_id, 'deleted', true);
end;
$$;

create or replace function public.save_agenda_settings(
  p_store_id uuid,
  p_accepts_online_appointments boolean,
  p_min_notice_minutes integer,
  p_horizon_days integer,
  p_cancel_notice_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.agenda_settings%rowtype;
begin
  perform public.agenda_require_config(p_store_id);
  if p_min_notice_minutes is null
     or p_min_notice_minutes not between 0 and 10080 then
    raise exception 'La anticipación mínima debe ser de 0 a 10,080 minutos (7 días).';
  end if;
  if p_horizon_days is null or p_horizon_days not between 1 and 180 then
    raise exception 'Los días para agendar deben ser de 1 a 180.';
  end if;
  if p_cancel_notice_minutes is null
     or p_cancel_notice_minutes not between 0 and 10080 then
    raise exception 'La anticipación para cancelar debe ser de 0 a 10,080 minutos (7 días).';
  end if;
  insert into public.agenda_settings
    (store_id, accepts_online_appointments, min_notice_minutes,
     horizon_days, cancel_notice_minutes)
  values
    (p_store_id, coalesce(p_accepts_online_appointments, false),
     p_min_notice_minutes, p_horizon_days, p_cancel_notice_minutes)
  on conflict (store_id) do update
    set accepts_online_appointments =
          excluded.accepts_online_appointments,
        min_notice_minutes = excluded.min_notice_minutes,
        horizon_days = excluded.horizon_days,
        cancel_notice_minutes = excluded.cancel_notice_minutes
  returning * into v_row;
  return jsonb_build_object(
    'store_id', v_row.store_id,
    'accepts_online_appointments', v_row.accepts_online_appointments,
    'min_notice_minutes', v_row.min_notice_minutes,
    'horizon_days', v_row.horizon_days,
    'cancel_notice_minutes', v_row.cancel_notice_minutes,
    'updated_at', v_row.updated_at);
end;
$$;

-- Plantilla de arranque: servicios de ejemplo en $0 y NO disponibles.
-- Nada se presenta como precio real; el dueño pone precio y enciende.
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
    when 'consultorio' then '[
      {"name":"Consulta / valoración","description":"Primera valoración administrativa.","duration":30},
      {"name":"Limpieza dental","description":"Cita de limpieza programada.","duration":45},
      {"name":"Revisión de seguimiento","description":"Cita de revisión programada.","duration":30},
      {"name":"Urgencia (valoración)","description":"Valoración el mismo día según disponibilidad.","duration":30}]'::jsonb
    when 'taller' then '[
      {"name":"Diagnóstico / revisión","description":"Revisión y presupuesto.","duration":60},
      {"name":"Servicio menor","description":"Trabajo sencillo programado.","duration":60},
      {"name":"Servicio mayor","description":"Trabajo programado de mayor duración.","duration":180},
      {"name":"Entrega / recogida","description":"Cita para entregar o recoger.","duration":15}]'::jsonb
    else null
  end;
  if v_services is null then
    raise exception 'La plantilla no existe. Elige barbería, salón, consultorio o taller.';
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

-- 7) Núcleo atómico de creación de cita ---------------------------------------
-- Valida servicio/profesional/horario/bloqueos/traslape con lock por
-- profesional y crea operations(cita) + operation_items(snapshot) +
-- appointments en la misma transacción. p_online=true aplica reglas
-- públicas (anticipación, horizonte, antiabuso); manual solo exige
-- horario futuro válido. Nunca se confía en precio/hora del cliente:
-- precio y duración salen del servicio en la base.
create or replace function public.agenda_create_appointment(
  p_store public.stores,
  p_branch_id uuid,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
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
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.agenda_settings%rowtype;
  v_service public.appointment_services%rowtype;
  v_professional public.appointment_professionals%rowtype;
  v_existing public.operations%rowtype;
  v_existing_appt public.appointments%rowtype;
  v_ends_at timestamptz;
  v_name text;
  v_phone text;
  v_note text;
  v_operation_id uuid;
  v_appointment_id uuid;
  v_folio text;
  v_tracking uuid;
  v_customer_id uuid;
  v_recent integer;
  v_active_future integer;
  v_candidate record;
  v_chosen uuid;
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
  if p_starts_at is null then
    raise exception 'Elige el día y la hora de tu cita.';
  end if;

  -- Idempotencia: reintentar el mismo envío devuelve la misma cita.
  select * into v_existing from public.operations
   where store_id = p_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.operation_type <> 'cita'
       or v_existing.channel <> p_channel then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    select * into v_existing_appt from public.appointments
     where operation_id = v_existing.id;
    return jsonb_build_object(
      'appointment_id', v_existing_appt.id,
      'operation_id', v_existing.id,
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', p_store.name,
      'service_name', v_existing_appt.service_name,
      'professional_id', v_existing_appt.professional_id,
      'professional_name', v_existing_appt.professional_name,
      'starts_at', v_existing_appt.starts_at,
      'ends_at', v_existing_appt.ends_at,
      'total', v_existing.total,
      'payment_method', v_existing.requested_payment_method,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  select * into v_settings from public.agenda_settings
   where store_id = p_store.id;
  if not found then
    v_settings.accepts_online_appointments := false;
    v_settings.min_notice_minutes := 60;
    v_settings.horizon_days := 30;
    v_settings.cancel_notice_minutes := 120;
  end if;

  if p_online then
    if not p_store.is_active or not p_store.is_public then
      raise exception 'Este negocio no está disponible para agendar en línea.';
    end if;
    if not public.store_module_activated(p_store.id, 'agenda') then
      raise exception 'Este negocio aún no acepta citas en línea. Contáctalo directamente para agendar.';
    end if;
    if not v_settings.accepts_online_appointments then
      raise exception 'Este negocio aún no acepta citas en línea. Contáctalo directamente para agendar.';
    end if;
    if p_starts_at < now()
         + make_interval(mins => v_settings.min_notice_minutes) then
      raise exception 'Elige una hora con al menos % minutos de anticipación.', v_settings.min_notice_minutes;
    end if;
    if p_starts_at > now()
         + make_interval(days => v_settings.horizon_days) then
      raise exception 'Solo se puede agendar hasta % días adelante. Elige una fecha más cercana.', v_settings.horizon_days;
    end if;
    -- Antiabuso análogo a pedidos: recientes por teléfono y por tienda,
    -- y tope de citas futuras vivas por teléfono en esta tienda.
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'agenda_en_linea'
       and customer_phone = v_phone
       and created_at > now() - interval '15 minutes';
    if v_recent >= 3 then
      raise exception 'Ya enviaste varias citas recientes a este negocio. Espera unos minutos antes de enviar otra.';
    end if;
    select count(*) into v_recent from public.operations
     where store_id = p_store.id and channel = 'agenda_en_linea'
       and created_at > now() - interval '15 minutes';
    if v_recent >= 60 then
      raise exception 'El negocio recibió muchas citas en poco tiempo. Inténtalo en unos minutos.';
    end if;
    select count(*) into v_active_future
      from public.appointments a
      join public.operations o on o.id = a.operation_id
     where a.store_id = p_store.id
       and o.customer_phone = v_phone
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and a.ends_at > now();
    if v_active_future >= 5 then
      raise exception 'Ya tienes varias citas activas en este negocio. Contacta al negocio si necesitas otra.';
    end if;
  else
    if p_starts_at <= now() then
      raise exception 'Elige una fecha y hora futuras para la cita.';
    end if;
  end if;

  select * into v_service from public.appointment_services
   where id = p_service_id and store_id = p_store.id
   for share;
  if not found or not v_service.is_active
     or not v_service.is_available or v_service.price <= 0 then
    raise exception 'Ese servicio no está disponible para agendar en este negocio.';
  end if;
  v_ends_at := p_starts_at
    + make_interval(mins => v_service.duration_minutes);

  -- El mismo teléfono no puede tener otra cita traslapada en la tienda,
  -- aunque otro profesional esté libre.
  if exists (
    select 1
      from public.appointments a
      join public.operations o on o.id = a.operation_id
     where a.store_id = p_store.id
       and o.customer_phone = v_phone
       and o.status in ('solicitada', 'confirmada', 'en_ejecucion')
       and a.starts_at < v_ends_at and p_starts_at < a.ends_at
  ) then
    raise exception 'Ya tienes una cita en ese horario en este negocio. Elige otra hora.';
  end if;

  -- Profesional: el elegido o el primero libre («cualquiera»), en orden
  -- del negocio. Lock por profesional: dos envíos simultáneos al mismo
  -- horario se serializan y el segundo revalida el choque.
  v_chosen := null;
  for v_candidate in
    select pro.*
      from public.appointment_professionals pro
      join public.appointment_professional_services rel
        on rel.professional_id = pro.id and rel.store_id = pro.store_id
     where pro.store_id = p_store.id
       and pro.is_active
       and rel.service_id = v_service.id
       and (p_professional_id is null or pro.id = p_professional_id)
     order by pro.sort_order, pro.name, pro.id
  loop
    perform pg_advisory_xact_lock(
      hashtextextended('agenda:' || v_candidate.id::text, 0));
    if public.agenda_within_schedule(
         v_candidate.id, p_store.timezone, p_starts_at, v_ends_at)
       and not public.agenda_has_clash(
         v_candidate.id, p_starts_at, v_ends_at, null) then
      v_chosen := v_candidate.id;
      v_professional := v_candidate;
      exit;
    end if;
    if p_professional_id is not null then
      exit;
    end if;
  end loop;

  if v_chosen is null then
    if p_professional_id is not null and not exists (
      select 1
        from public.appointment_professionals pro
        join public.appointment_professional_services rel
          on rel.professional_id = pro.id and rel.store_id = pro.store_id
       where pro.id = p_professional_id and pro.store_id = p_store.id
         and pro.is_active and rel.service_id = v_service.id
    ) then
      raise exception 'Ese profesional no realiza este servicio en este negocio.';
    end if;
    if p_professional_id is not null
       and not public.agenda_within_schedule(
         p_professional_id, p_store.timezone, p_starts_at, v_ends_at) then
      raise exception 'Ese horario está fuera del horario del profesional. Elige otra hora.';
    end if;
    raise exception 'Ese horario ya está ocupado. Elige otra hora disponible.';
  end if;

  -- Cliente privado: la cita manual (y la aceptada en línea, en
  -- transition_operation) vincula/crea por teléfono sin pisar nombre.
  if p_link_customer then
    insert into public.customers (store_id, name, phone)
    values (p_store.id, v_name, v_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = p_store.id and phone = v_phone and is_active;
  end if;

  v_folio := 'CITA-'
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
      (p_store.id,
       coalesce(p_branch_id, v_professional.branch_id),
       v_customer_id, 'cita', p_channel,
       v_name, v_phone, p_payment_method,
       v_tracking, auth.uid(), p_initial_status, 'pendiente',
       v_service.price, 0, 0, 0, v_service.price, v_folio,
       p_idempotency_key, auth.uid(),
       case when p_channel = 'agenda_manual' then now() end,
       case when p_channel = 'agenda_manual' then auth.uid() end)
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = p_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.operation_type = 'cita'
       and v_existing.channel = p_channel then
      select * into v_existing_appt from public.appointments
       where operation_id = v_existing.id;
      return jsonb_build_object(
        'appointment_id', v_existing_appt.id,
        'operation_id', v_existing.id,
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', p_store.name,
        'service_name', v_existing_appt.service_name,
        'professional_id', v_existing_appt.professional_id,
        'professional_name', v_existing_appt.professional_name,
        'starts_at', v_existing_appt.starts_at,
        'ends_at', v_existing_appt.ends_at,
        'total', v_existing.total,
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
    (p_store.id, v_operation_id, null, v_service.name, 1,
     v_service.price, v_service.price, '');

  insert into public.appointments
    (store_id, branch_id, operation_id, service_id, professional_id,
     service_name, professional_name, duration_minutes,
     starts_at, ends_at, customer_note, private_note, channel)
  values
    (p_store.id, coalesce(p_branch_id, v_professional.branch_id),
     v_operation_id, v_service.id, v_professional.id,
     v_service.name, v_professional.name, v_service.duration_minutes,
     p_starts_at, v_ends_at, v_note, '', p_channel)
  returning id into v_appointment_id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (p_store.id, auth.uid(),
     case when p_channel = 'agenda_manual'
          then 'create_manual_appointment'
          else 'create_public_appointment' end,
     'appointments', v_appointment_id,
     jsonb_build_object('folio', v_folio,
                        'service', v_service.name,
                        'professional', v_professional.name,
                        'starts_at', p_starts_at,
                        'total', v_service.price,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'appointment_id', v_appointment_id,
    'operation_id', v_operation_id,
    'folio', v_folio,
    'tracking_code', v_tracking,
    'status', p_initial_status,
    'payment_status', 'pendiente',
    'store_name', p_store.name,
    'service_name', v_service.name,
    'professional_id', v_professional.id,
    'professional_name', v_professional.name,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'total', v_service.price,
    'payment_method', p_payment_method,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

revoke execute on function public.agenda_create_appointment(
  public.stores, uuid, uuid, uuid, timestamptz, text, text, text, text,
  text, text, text, boolean, boolean)
  from public, anon, authenticated;

-- Cita en línea del cliente (anon o con cuenta; sin cuenta obligatoria).
create or replace function public.create_public_appointment(
  p_store_slug text,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_note text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Este negocio no está disponible para agendar en línea.';
  end if;
  select * into v_store from public.stores where id = v_store.id for update;
  return public.agenda_create_appointment(
    v_store, null, p_service_id, p_professional_id, p_starts_at,
    p_customer_name, p_customer_phone, p_payment_method, p_note,
    p_idempotency_key, 'agenda_en_linea', 'solicitada', true, false);
end;
$$;

-- Cita manual del negocio (teléfono/presencial): nace aceptada.
create or replace function public.create_manual_appointment(
  p_store_id uuid,
  p_branch_id uuid,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_note text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
begin
  perform public.agenda_require_write(p_store_id);
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    raise exception 'El establecimiento no existe.';
  end if;
  return public.agenda_create_appointment(
    v_store, p_branch_id, p_service_id, p_professional_id, p_starts_at,
    p_customer_name, p_customer_phone, p_payment_method, p_note,
    p_idempotency_key, 'agenda_manual', 'confirmada', false, true);
end;
$$;

-- Disponibilidad pública mínima: horas libres de un día, sin datos de
-- otros clientes. Paso 15 min (servicios < 30) o 30 min, igual que la UI.
create or replace function public.get_public_appointment_availability(
  p_store_slug text,
  p_service_id uuid,
  p_professional_id uuid,
  p_date date
)
returns table (
  slot_time text,
  starts_at timestamptz,
  ends_at timestamptz,
  professional_id uuid,
  professional_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_settings public.agenda_settings%rowtype;
  v_service public.appointment_services%rowtype;
  v_step integer;
  v_earliest timestamptz;
  v_latest timestamptz;
begin
  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found or not v_store.is_active or not v_store.is_public
     or not public.store_module_activated(v_store.id, 'agenda') then
    return;
  end if;
  select * into v_settings from public.agenda_settings
   where store_id = v_store.id;
  if not found or not v_settings.accepts_online_appointments then
    return;
  end if;
  select * into v_service from public.appointment_services
   where id = p_service_id and store_id = v_store.id
     and is_active and is_available and price > 0;
  if not found or p_date is null then
    return;
  end if;
  v_step := case when v_service.duration_minutes < 30 then 15 else 30 end;
  v_earliest := now() + make_interval(mins => v_settings.min_notice_minutes);
  v_latest := now() + make_interval(days => v_settings.horizon_days);

  return query
  with candidates as (
    select pro.id, pro.name, pro.sort_order,
           sch.start_time, sch.end_time
      from public.appointment_professionals pro
      join public.appointment_professional_services rel
        on rel.professional_id = pro.id and rel.store_id = pro.store_id
      join public.appointment_schedules sch
        on sch.professional_id = pro.id and sch.store_id = pro.store_id
     where pro.store_id = v_store.id
       and pro.is_active
       and rel.service_id = v_service.id
       and (p_professional_id is null or pro.id = p_professional_id)
       and sch.weekday = extract(isodow from p_date)::integer
  ),
  slots as (
    select c.id as pro_id, c.name as pro_name, c.sort_order,
           ((p_date + slot_start) at time zone v_store.timezone) as starts,
           ((p_date + slot_start
             + make_interval(mins => v_service.duration_minutes))
             at time zone v_store.timezone) as ends,
           to_char(slot_start, 'HH24:MI') as label
      from candidates c
      cross join lateral (
        select gs::time as slot_start
          from generate_series(
            (p_date + c.start_time)::timestamp,
            (p_date + c.end_time
              - make_interval(mins => v_service.duration_minutes))::timestamp,
            make_interval(mins => v_step)) as gs
      ) generated
  ),
  free as (
    select distinct on (s.label)
           s.label, s.starts, s.ends, s.pro_id, s.pro_name
      from slots s
     where s.starts >= v_earliest
       and s.starts <= v_latest
       and not public.agenda_has_clash(s.pro_id, s.starts, s.ends, null)
     order by s.label, s.sort_order, s.pro_name, s.pro_id
  )
  select f.label, f.starts, f.ends, f.pro_id, f.pro_name
    from free f
   order by f.label;
end;
$$;

-- Seguimiento por código: solo la propia cita, sin nota privada.
create or replace function public.get_public_appointment_status(
  p_tracking_code uuid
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
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'service_name', a.service_name,
           'professional_name', a.professional_name,
           'starts_at', a.starts_at,
           'ends_at', a.ends_at,
           'duration_minutes', a.duration_minutes,
           'payment_method', o.requested_payment_method,
           'customer_note', a.customer_note,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'cancel_notice_minutes',
             coalesce(st.cancel_notice_minutes, 120),
           'created_at', o.created_at,
           'updated_at', o.updated_at)
    into v_result
    from public.operations o
    join public.appointments a on a.operation_id = o.id
    join public.stores s on s.id = o.store_id
    left join public.agenda_settings st on st.store_id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.operation_type = 'cita';
  return v_result;
end;
$$;

-- Cancelación del cliente: solicitada siempre; aceptada solo con la
-- anticipación configurada. Fuera de ventana: contactar al negocio.
create or replace function public.cancel_public_appointment(
  p_tracking_code uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_appt public.appointments%rowtype;
  v_cancel_notice integer;
  v_reason text;
begin
  if p_tracking_code is null then
    raise exception 'No encontramos una cita con ese código de seguimiento.';
  end if;
  v_reason := public.agenda_clean_text(p_reason, 300);
  if length(coalesce(p_reason, '')) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  select * into v_op from public.operations
   where public_tracking_code = p_tracking_code
     and operation_type = 'cita'
   for update;
  if not found then
    raise exception 'No encontramos una cita con ese código de seguimiento.';
  end if;
  if v_op.status = 'cancelada' then
    return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  select * into v_appt from public.appointments
   where operation_id = v_op.id;
  select coalesce(cancel_notice_minutes, 120) into v_cancel_notice
    from public.agenda_settings where store_id = v_op.store_id;
  v_cancel_notice := coalesce(v_cancel_notice, 120);
  if v_op.status = 'confirmada'
     and v_appt.starts_at - now()
         < make_interval(mins => v_cancel_notice) then
    raise exception 'Tu cita ya fue aceptada y falta menos de % minutos para cancelar en línea. Contacta al negocio para cancelarla.', v_cancel_notice;
  end if;
  if v_op.status not in ('solicitada', 'confirmada') then
    raise exception 'Esta cita ya no se puede cancelar desde aquí. Contacta al negocio.';
  end if;
  if v_op.payment_status = 'pagada' then
    raise exception 'Esta cita ya está cobrada. Contacta al negocio para cancelarla y revisar el reembolso.';
  end if;
  update public.operations
     set status = 'cancelada',
         status_reason = case when v_reason <> '' then v_reason
                              else 'Cancelada por el cliente.' end
   where id = v_op.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'cancel_public_appointment',
     'appointments', v_appt.id,
     jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- Historial propio de citas enviadas con sesión de cliente.
create or replace function public.list_my_appointments()
returns table (
  folio text,
  tracking_code uuid,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  service_name text,
  professional_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.public_tracking_code, o.status, o.payment_status,
         o.total, s.name, s.slug, a.service_name, a.professional_name,
         a.starts_at, a.ends_at, o.created_at
    from public.operations o
    join public.appointments a on a.operation_id = o.id
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.operation_type = 'cita'
   order by a.starts_at desc
   limit 50;
$$;

-- Reprogramar (negocio): revalida horario/bloqueo/choque con lock.
create or replace function public.reschedule_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz,
  p_professional_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appt public.appointments%rowtype;
  v_op public.operations%rowtype;
  v_store public.stores%rowtype;
  v_professional public.appointment_professionals%rowtype;
  v_ends_at timestamptz;
begin
  select * into v_appt from public.appointments
   where id = p_appointment_id for update;
  if not found then
    raise exception 'La cita no existe.';
  end if;
  perform public.agenda_require_write(v_appt.store_id);
  select * into v_op from public.operations
   where id = v_appt.operation_id for update;
  if v_op.status not in ('solicitada', 'confirmada') then
    raise exception 'Solo se puede reprogramar una cita solicitada o aceptada.';
  end if;
  if p_starts_at is null or p_starts_at <= now() then
    raise exception 'Elige una fecha y hora futuras para reprogramar.';
  end if;
  select * into v_store from public.stores where id = v_appt.store_id;
  select * into v_professional from public.appointment_professionals
   where id = coalesce(p_professional_id, v_appt.professional_id)
     and store_id = v_appt.store_id and is_active;
  if not found then
    raise exception 'Ese profesional no existe o no está activo en este negocio.';
  end if;
  if v_appt.service_id is not null and not exists (
    select 1 from public.appointment_professional_services
     where professional_id = v_professional.id
       and service_id = v_appt.service_id
       and store_id = v_appt.store_id
  ) then
    raise exception 'Ese profesional no realiza este servicio en este negocio.';
  end if;
  v_ends_at := p_starts_at
    + make_interval(mins => v_appt.duration_minutes);
  perform pg_advisory_xact_lock(
    hashtextextended('agenda:' || v_professional.id::text, 0));
  if not public.agenda_within_schedule(
       v_professional.id, v_store.timezone, p_starts_at, v_ends_at) then
    raise exception 'Ese horario está fuera del horario del profesional. Elige otra hora.';
  end if;
  if public.agenda_has_clash(
       v_professional.id, p_starts_at, v_ends_at, v_op.id) then
    raise exception 'Ese horario ya está ocupado. Elige otra hora disponible.';
  end if;
  update public.appointments
     set starts_at = p_starts_at, ends_at = v_ends_at,
         professional_id = v_professional.id,
         professional_name = v_professional.name,
         branch_id = v_professional.branch_id
   where id = v_appt.id;
  insert into public.operation_history
    (store_id, operation_id, from_status, to_status, payment_status,
     note, created_by)
  values
    (v_appt.store_id, v_op.id, v_op.status, v_op.status,
     v_op.payment_status,
     'Cita reprogramada para '
       || to_char(p_starts_at at time zone v_store.timezone,
                  'DD/MM/YYYY HH24:MI')
       || ' con ' || v_professional.name || '.',
     auth.uid());
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_appt.store_id, auth.uid(), 'reschedule_appointment',
     'appointments', v_appt.id,
     jsonb_build_object('folio', v_op.folio,
                        'from', v_appt.starts_at, 'to', p_starts_at));
  return jsonb_build_object(
    'appointment_id', v_appt.id, 'operation_id', v_op.id,
    'starts_at', p_starts_at, 'ends_at', v_ends_at,
    'professional_name', v_professional.name);
end;
$$;

-- Nota privada mínima (nunca visible al cliente).
create or replace function public.update_appointment_private_note(
  p_appointment_id uuid,
  p_private_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appt public.appointments%rowtype;
begin
  select * into v_appt from public.appointments
   where id = p_appointment_id for update;
  if not found then
    raise exception 'La cita no existe.';
  end if;
  perform public.agenda_require_write(v_appt.store_id);
  if length(coalesce(p_private_note, '')) > 500 then
    raise exception 'La nota privada puede tener hasta 500 caracteres.';
  end if;
  update public.appointments
     set private_note = public.agenda_clean_text(p_private_note, 500)
   where id = v_appt.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_appt.store_id, auth.uid(), 'update_appointment_private_note',
     'appointments', v_appt.id, '{}'::jsonb);
  return jsonb_build_object('appointment_id', v_appt.id, 'saved', true);
end;
$$;

-- 8) Motor transversal extendido a citas --------------------------------------
-- Mismas RPC de pedidos; la rama cita exige agenda.write (no
-- operations.write) y acepta no_asistio / finalizada directa. Pedidos
-- conservan exactamente su comportamiento anterior.
create or replace function public.acknowledge_public_request(
  p_operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para atender pedidos de este establecimiento.';
  end if;
  if v_op.channel not in ('marketplace', 'agenda_en_linea') then
    raise exception 'Solo los pedidos y citas de clientes tienen alarma de atención.';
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
     case when v_op.channel = 'agenda_en_linea'
          then 'Cita atendida desde la alarma del panel.'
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

create or replace function public.register_operation_payment(
  p_operation_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_cash_session uuid;
  v_payment_id uuid;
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
  -- Cita: agenda.write registra su cobro. Pedido: como antes.
  if v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para registrar cobros de citas de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write')
     or not public.has_store_permission(v_op.store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar cobros de este establecimiento.';
  end if;
  if v_op.payment_status = 'pagada' then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'payment_status', 'pagada', 'total', v_op.total,
      'cash_movement', false, 'idempotent_replay', true);
  end if;
  if v_op.operation_type = 'cita' then
    if v_op.status not in ('confirmada', 'en_ejecucion', 'finalizada') then
      raise exception 'Primero acepta la cita para poder registrar su cobro.';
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
  values (v_op.store_id, v_op.id, p_method, v_op.total, auth.uid())
  returning id into v_payment_id;

  if p_method = 'efectivo' then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason,
       created_by)
    values
      (v_op.store_id, v_cash_session, v_op.id, 'venta_efectivo', v_op.total,
       case when v_op.operation_type = 'cita'
            then 'Cobro en efectivo de la cita '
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
                                 'total', v_op.total,
                                 'cash_movement', p_method = 'efectivo'));

  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'payment_id', v_payment_id, 'payment_status', 'pagada',
    'total', v_op.total, 'method', p_method,
    'cash_movement', p_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;

create or replace function public.transition_operation(
  p_operation_id uuid,
  p_new_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_note text;
  v_customer_id uuid;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'cita' then
    if not public.has_store_permission(v_op.store_id, 'agenda.write') then
      raise exception 'Sin permiso para atender citas de este establecimiento.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para modificar operaciones.';
  end if;
  if p_new_status = 'cancelada' then
    raise exception 'Para cancelar usa cancel_operation, que revierte efectos.';
  end if;
  if v_op.operation_type = 'cita' then
    if p_new_status not in ('confirmada', 'en_ejecucion', 'finalizada',
                            'rechazada', 'vencida', 'no_asistio') then
      raise exception 'Estado no válido para una cita: %.',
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

  -- Al aceptar pedido o cita en línea entra a la cartera privada por
  -- teléfono (sin pisar el nombre de un cliente ya registrado).
  if p_new_status = 'confirmada'
     and v_op.channel in ('marketplace', 'agenda_en_linea')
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
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         status_reason = case
           when p_new_status in ('rechazada', 'vencida') and v_note <> ''
           then v_note else status_reason end
   where id = v_op.id;

  if v_note <> '' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, note, created_by)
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
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_item record;
  v_stock numeric;
  v_cash_session uuid;
  v_reason text;
  v_cash_paid boolean;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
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
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para cancelar operaciones.';
  end if;

  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if v_op.channel in ('marketplace', 'agenda_en_linea', 'agenda_manual')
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

  select exists (
    select 1 from public.cash_movements
     where operation_id = v_op.id and movement_type = 'venta_efectivo'
  ) into v_cash_paid;
  if v_cash_paid and v_op.payment_status = 'pagada' then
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
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_item.quantity
       where branch_id = v_op.branch_id and product_id = v_item.product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, v_op.id,
              'cancelacion_venta', v_item.quantity, v_stock,
              coalesce(nullif(v_reason, ''), 'Cancelación de venta'), auth.uid());
    end loop;
  end if;

  if v_op.payment_status = 'pagada' then
    update public.payments set status = 'reembolsado'
     where operation_id = v_op.id and status = 'completado';
    if v_cash_paid and v_cash_session is not null and v_op.total > 0 then
      insert into public.cash_movements
        (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
      values (v_op.store_id, v_cash_session, v_op.id, 'reembolso', v_op.total,
              coalesce(nullif(v_reason, ''), 'Reembolso por cancelación'), auth.uid());
    end if;
  end if;

  perform set_config('app.allow_sale_cancel', 'on', true);
  update public.operations
     set status = 'cancelada',
         payment_status = case when payment_status = 'pagada'
                               then 'reembolsada' else payment_status end,
         status_reason = case when v_reason <> '' then v_reason
                              else status_reason end,
         acknowledged_at = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada'
                and v_op.channel in ('marketplace', 'agenda_en_linea')
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         notes = case when v_reason <> ''
                      then notes || ' [Cancelada: ' || v_reason || ']' else notes end
   where id = v_op.id;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_op.store_id, auth.uid(), 'cancel_operation', 'operations', v_op.id,
          jsonb_build_object('folio', v_op.folio, 'reason', v_reason));

  return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- 9) Vistas públicas curadas (columnas de agenda AL FINAL) --------------------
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
  coalesce(st.cancel_notice_minutes, 120) as agenda_cancel_notice_minutes
from public.stores s
left join public.agenda_settings st on st.store_id = s.id
where s.is_public and s.is_active;

-- Solo servicios publicados: activo + disponible + precio > 0, tienda
-- pública con agenda activada y citas en línea encendidas.
create or replace view public.marketplace_appointment_services as
select
  svc.id,
  svc.store_id,
  svc.name,
  svc.description,
  svc.duration_minutes,
  svc.price,
  svc.image_ref,
  svc.sort_order
from public.appointment_services svc
join public.stores s on s.id = svc.store_id
join public.agenda_settings st on st.store_id = svc.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'agenda')
  and st.accepts_online_appointments
  and svc.is_active and svc.is_available and svc.price > 0;

-- Solo profesionales activos que realizan al menos un servicio publicado.
create or replace view public.marketplace_appointment_professionals as
select
  pro.id,
  pro.store_id,
  pro.branch_id,
  pro.name,
  pro.sort_order,
  coalesce((
    select array_agg(rel.service_id order by svc.sort_order, svc.name)
      from public.appointment_professional_services rel
      join public.appointment_services svc
        on svc.id = rel.service_id and svc.store_id = rel.store_id
     where rel.professional_id = pro.id
       and rel.store_id = pro.store_id
       and svc.is_active and svc.is_available and svc.price > 0
  ), '{}'::uuid[]) as service_ids
from public.appointment_professionals pro
join public.stores s on s.id = pro.store_id
join public.agenda_settings st on st.store_id = pro.store_id
where s.is_public and s.is_active
  and public.store_module_activated(s.id, 'agenda')
  and st.accepts_online_appointments
  and pro.is_active
  and exists (
    select 1
      from public.appointment_professional_services rel
      join public.appointment_services svc
        on svc.id = rel.service_id and svc.store_id = rel.store_id
     where rel.professional_id = pro.id
       and rel.store_id = pro.store_id
       and svc.is_active and svc.is_available and svc.price > 0
  );

revoke all on public.marketplace_stores,
  public.marketplace_appointment_services,
  public.marketplace_appointment_professionals from public;
grant select on public.marketplace_stores,
  public.marketplace_appointment_services,
  public.marketplace_appointment_professionals to anon, authenticated;

comment on view public.marketplace_appointment_services is
  'Servicios agendables publicados (Bloque E): solo activo+disponible+precio>0 de tienda pública con citas en línea. Sin datos de clientes.';
comment on view public.marketplace_appointment_professionals is
  'Profesionales publicados con los servicios que realizan (Bloque E). Sin horarios crudos ni datos de clientes.';

-- 10) Foto de servicio en store-media (tipo «servicios») -----------------------
-- Subir/borrar: agenda.config de ESA tienda. Leer (miembro): agenda.read.
-- Pública solo si está referenciada por un servicio publicado de tienda
-- pública con citas en línea. Comprobantes siguen privados (017).
create or replace function public.store_media_is_public(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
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
      )
  );
$$;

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
    when 'servicios' then public.has_store_permission(
      public.store_media_store_id(p_name), 'agenda.config')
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
    when split_part(coalesce(p_name, ''), '/', 2) = 'servicios'
      then public.has_store_permission(
        public.store_media_store_id(p_name), 'agenda.read')
    else public.has_store_permission(
        public.store_media_store_id(p_name), 'products.read')
      or public.has_store_permission(
        public.store_media_store_id(p_name), 'settings.write')
  end;
$$;

-- Ningún producto/categoría/portada/servicio puede referenciar un
-- comprobante privado (eso lo volvería público).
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
  elsif tg_table_name = 'appointment_services' then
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

-- 11) Grants mínimos de RPC ----------------------------------------------------
revoke execute on function public.save_appointment_service(
  uuid, uuid, text, text, integer, numeric, text, boolean, boolean, integer)
  from public, anon;
revoke execute on function public.save_appointment_professional(
  uuid, uuid, uuid, text, uuid[], boolean, integer) from public, anon;
revoke execute on function public.save_appointment_schedule(
  uuid, uuid, jsonb) from public, anon;
revoke execute on function public.save_appointment_block(
  uuid, uuid, uuid, timestamptz, timestamptz, text) from public, anon;
revoke execute on function public.delete_appointment_block(uuid, uuid)
  from public, anon;
revoke execute on function public.save_agenda_settings(
  uuid, boolean, integer, integer, integer) from public, anon;
revoke execute on function public.apply_agenda_template(uuid, text)
  from public, anon;
revoke execute on function public.create_manual_appointment(
  uuid, uuid, uuid, uuid, timestamptz, text, text, text, text, text)
  from public, anon;
revoke execute on function public.reschedule_appointment(
  uuid, timestamptz, uuid) from public, anon;
revoke execute on function public.update_appointment_private_note(
  uuid, text) from public, anon;
revoke execute on function public.list_my_appointments()
  from public, anon;

grant execute on function public.save_appointment_service(
  uuid, uuid, text, text, integer, numeric, text, boolean, boolean, integer)
  to authenticated;
grant execute on function public.save_appointment_professional(
  uuid, uuid, uuid, text, uuid[], boolean, integer) to authenticated;
grant execute on function public.save_appointment_schedule(
  uuid, uuid, jsonb) to authenticated;
grant execute on function public.save_appointment_block(
  uuid, uuid, uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.delete_appointment_block(uuid, uuid)
  to authenticated;
grant execute on function public.save_agenda_settings(
  uuid, boolean, integer, integer, integer) to authenticated;
grant execute on function public.apply_agenda_template(uuid, text)
  to authenticated;
grant execute on function public.create_manual_appointment(
  uuid, uuid, uuid, uuid, timestamptz, text, text, text, text, text)
  to authenticated;
grant execute on function public.reschedule_appointment(
  uuid, timestamptz, uuid) to authenticated;
grant execute on function public.update_appointment_private_note(
  uuid, text) to authenticated;
grant execute on function public.list_my_appointments()
  to authenticated;

-- Públicas: disponibilidad, crear, consultar y cancelar la propia cita.
revoke execute on function public.create_public_appointment(
  text, uuid, uuid, timestamptz, text, text, text, text, text)
  from public;
revoke execute on function public.get_public_appointment_availability(
  text, uuid, uuid, date) from public;
revoke execute on function public.get_public_appointment_status(uuid)
  from public;
revoke execute on function public.cancel_public_appointment(uuid, text)
  from public;
grant execute on function public.create_public_appointment(
  text, uuid, uuid, timestamptz, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_appointment_availability(
  text, uuid, uuid, date) to anon, authenticated;
grant execute on function public.get_public_appointment_status(uuid)
  to anon, authenticated;
grant execute on function public.cancel_public_appointment(uuid, text)
  to anon, authenticated;

comment on function public.create_public_appointment(
  text, uuid, uuid, timestamptz, text, text, text, text, text) is
  'Cita en línea del cliente (Bloque E): valida tienda pública, agenda activada, anticipación/horizonte, servicio/profesional, horario, bloqueos y traslapes con lock por profesional; precio desde la base; sin pago en línea.';
comment on function public.get_public_appointment_availability(
  text, uuid, uuid, date) is
  'Horas libres reales de un día según horario/duración/citas/bloqueos (Bloque E). Sin nombres ni teléfonos de otros clientes.';
comment on function public.cancel_public_appointment(uuid, text) is
  'El cliente cancela su cita por código: solicitada siempre; aceptada solo con la anticipación configurada por el negocio.';
comment on function public.create_manual_appointment(
  uuid, uuid, uuid, uuid, timestamptz, text, text, text, text, text) is
  'Cita manual del negocio (teléfono/presencial): nace aceptada y valida horario, bloqueos y choques igual que la cita en línea.';

-- store_module_activated solo dice si un módulo está activado (ya visible
-- en marketplace_stores.agenda_enabled); anon lo necesita dentro de las
-- RPC públicas de disponibilidad/cita y de store_media_is_public.
revoke execute on function public.store_module_activated(uuid, text)
  from public;
grant execute on function public.store_module_activated(uuid, text)
  to anon, authenticated;
