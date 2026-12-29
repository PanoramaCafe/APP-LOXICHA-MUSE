-- Pruebas del Bloque E: agenda y citas (migración 019) para PostgreSQL
-- local. NO correr en producción. Correr con scripts/test-sql.py.
--
-- Cubre: plantilla $0/no disponible, servicio $0 no agendable,
-- disponibilidad real, doble reserva rechazada, fuera de horario,
-- bloqueo, anticipación/horizonte, profesional cualquiera, idempotencia,
-- cancelación cliente (solicitada y aceptada con anticipación),
-- reprogramar válido y con choque, cita manual, aceptar/empezar/
-- terminar/no asistió/rechazar, cobro efectivo con y sin caja,
-- tarjeta sin movimiento, idempotencia de cobro, aislamiento
-- multiempresa, sin permiso, anon solo disponibilidad y su cita por
-- código, superadmin sin acceso a citas ajenas, foto de servicio.

delete from public.stores where slug like 'agenda-%';
delete from auth.users where email like '%@agenda.test.mx';

insert into auth.users (id, email) values
  ('a1900000-0000-4000-8000-000000000001', 'super@agenda.test.mx'),
  ('a1900000-0000-4000-8000-000000000002', 'owner-a@agenda.test.mx'),
  ('a1900000-0000-4000-8000-000000000003', 'owner-b@agenda.test.mx'),
  ('a1900000-0000-4000-8000-000000000004', 'recepcion-a@agenda.test.mx'),
  ('a1900000-0000-4000-8000-000000000005', 'cliente@agenda.test.mx'),
  ('a1900000-0000-4000-8000-000000000006', 'sinpermiso-a@agenda.test.mx');
insert into public.platform_admins (user_id)
values ('a1900000-0000-4000-8000-000000000001')
on conflict do nothing;

insert into public.stores
  (id, slug, name, sector, municipality, is_active, is_public, is_open,
   public_payment_methods, contact_phone, contact_whatsapp)
values
  ('a1900000-0000-4000-8000-0000000000f1', 'agenda-a', 'Barbería Agenda A',
   'barberia', 'San Agustín Loxicha', true, true, true,
   array['efectivo', 'tarjeta', 'transferencia'],
   '9510000000', '9510000000'),
  ('a1900000-0000-4000-8000-0000000000f2', 'agenda-b', 'Salón Agenda B',
   'salon', 'San Agustín Loxicha', true, true, true,
   array['efectivo'], null, null);
insert into public.branches (id, store_id, name) values
  ('a1900000-0000-4000-8000-0000000000b1',
   'a1900000-0000-4000-8000-0000000000f1', 'Principal'),
  ('a1900000-0000-4000-8000-0000000000b2',
   'a1900000-0000-4000-8000-0000000000f2', 'Principal');
insert into public.store_members (store_id, user_id, role, profiles) values
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000002', 'owner', '{}'),
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000004', 'staff', '{recepcion}'),
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000006', 'staff', '{}'),
  ('a1900000-0000-4000-8000-0000000000f2',
   'a1900000-0000-4000-8000-000000000003', 'owner', '{}');
insert into public.store_modules (store_id, module_key, contracted, activated)
values
  ('a1900000-0000-4000-8000-0000000000f1', 'agenda', true, true),
  ('a1900000-0000-4000-8000-0000000000f2', 'agenda', true, true)
on conflict (store_id, module_key) do update set activated = true;
-- Recepción sin operaciones de pedidos: solo agenda (deny prevalece).
insert into public.store_member_permissions
  (store_id, user_id, permission_key, effect, created_by)
values
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000004', 'operations.read', 'deny',
   'a1900000-0000-4000-8000-000000000002'),
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000004', 'operations.write', 'deny',
   'a1900000-0000-4000-8000-000000000002'),
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000006', 'agenda.read', 'deny',
   'a1900000-0000-4000-8000-000000000002'),
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000006', 'agenda.write', 'deny',
   'a1900000-0000-4000-8000-000000000002'),
  ('a1900000-0000-4000-8000-0000000000f1',
   'a1900000-0000-4000-8000-000000000006', 'agenda.config', 'deny',
   'a1900000-0000-4000-8000-000000000002');

-- ---------------------------------------------------------------------------
-- Owner A configura: plantilla, servicio real, profesionales, horarios,
-- bloqueo y reglas con citas en línea.
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1900000-0000-4000-8000-0000000000b1';
  v_result jsonb;
  v_service uuid;
  v_pro1 uuid;
  v_pro2 uuid;
  v_ranges jsonb;
begin
  v_result := public.apply_agenda_template(v_store, 'barberia');
  if (v_result ->> 'services_created')::integer <> 4 then
    raise exception 'FALLO: plantilla barbería no creó 4 servicios: %', v_result;
  end if;
  if exists (
    select 1 from public.appointment_services
     where store_id = v_store and (price <> 0 or is_available)
  ) then
    raise exception 'FALLO: plantilla debe nacer $0 y no disponible';
  end if;
  -- Repetir plantilla no duplica.
  v_result := public.apply_agenda_template(v_store, 'barberia');
  if (v_result ->> 'services_created')::integer <> 0 then
    raise exception 'FALLO: plantilla repetida duplicó servicios';
  end if;

  -- Servicio real con precio y foto propia.
  v_result := public.save_appointment_service(
    v_store, null, 'Corte de prueba', 'Servicio de prueba', 30, 120,
    'storage://store-media/' || v_store || '/servicios/foto-1.webp',
    true, true, 0);
  v_service := (v_result ->> 'service_id')::uuid;

  -- Foto de otra tienda: rechazada por la guarda.
  begin
    perform public.save_appointment_service(
      v_store, null, 'Foto ajena', '', 30, 100,
      'storage://store-media/a1900000-0000-4000-8000-0000000000f2/servicios/x.webp',
      true, true, 9);
    raise exception 'FALLO: foto de otra tienda aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  v_result := public.save_appointment_professional(
    v_store, v_branch, null, 'Profesional Uno', array[v_service], true, 0);
  v_pro1 := (v_result ->> 'professional_id')::uuid;
  v_result := public.save_appointment_professional(
    v_store, v_branch, null, 'Profesional Dos', array[v_service], true, 1);
  v_pro2 := (v_result ->> 'professional_id')::uuid;

  select jsonb_agg(jsonb_build_object(
           'weekday', d, 'start_time', '09:00', 'end_time', '19:00'))
    into v_ranges from generate_series(1, 7) d;
  perform public.save_appointment_schedule(v_store, v_pro1, v_ranges);
  perform public.save_appointment_schedule(v_store, v_pro2, v_ranges);

  perform public.save_agenda_settings(v_store, true, 60, 30, 120);

  -- Guardar ids para los siguientes bloques vía tabla temporal de sesión.
  create temp table agenda_ids (k text primary key, v uuid);
  grant select, insert, update on agenda_ids to anon, authenticated;
  insert into agenda_ids values
    ('service', v_service), ('pro1', v_pro1), ('pro2', v_pro2);
end $$;

-- ---------------------------------------------------------------------------
-- Anon: disponibilidad pública mínima y cita en línea.
-- ---------------------------------------------------------------------------
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
  v_service uuid := (select v from agenda_ids where k = 'service');
  v_pro1 uuid := (select v from agenda_ids where k = 'pro1');
  v_day date := (now() at time zone 'America/Mexico_City')::date + 2;
  v_start timestamptz;
  v_result jsonb;
  v_slots integer;
begin
  -- Vistas públicas: solo el servicio publicado, no la plantilla $0.
  select count(*) into v_slots
    from public.marketplace_appointment_services
   where store_id = v_store;
  if v_slots <> 1 then
    raise exception 'FALLO: vista pública debe traer 1 servicio, trae %', v_slots;
  end if;
  if not exists (
    select 1 from public.marketplace_stores
     where id = v_store and agenda_enabled
       and accepts_online_appointments
  ) then
    raise exception 'FALLO: marketplace_stores sin columnas de agenda';
  end if;
  -- Anon no lee tablas base.
  begin
    perform 1 from public.appointments limit 1;
    raise exception 'FALLO: anon leyó appointments';
  exception when insufficient_privilege then null;
  end;

  select count(*) into v_slots
    from public.get_public_appointment_availability(
      'agenda-a', v_service, null, v_day);
  if v_slots < 10 then
    raise exception 'FALLO: disponibilidad pública vacía: %', v_slots;
  end if;

  v_start := ((v_day + time '10:00') at time zone 'America/Mexico_City');
  v_result := public.create_public_appointment(
    'agenda-a', v_service, v_pro1, v_start,
    'Cliente Prueba', '9511111111', 'efectivo',
    'Nota administrativa', 'agenda-test-0001');
  if v_result ->> 'status' <> 'solicitada'
     or v_result ->> 'folio' not like 'CITA-%'
     or (v_result ->> 'total')::numeric <> 120 then
    raise exception 'FALLO: cita en línea inesperada: %', v_result;
  end if;
  create temp table agenda_appts (k text primary key, v jsonb);
  grant select, insert, update on agenda_appts to anon, authenticated;
  insert into agenda_appts values ('online1', v_result);

  -- Idempotencia: mismo envío, misma cita.
  v_result := public.create_public_appointment(
    'agenda-a', v_service, v_pro1, v_start,
    'Cliente Prueba', '9511111111', 'efectivo',
    'Nota administrativa', 'agenda-test-0001');
  if (v_result ->> 'idempotent_replay')::boolean is not true then
    raise exception 'FALLO: idempotencia de cita en línea';
  end if;

  -- Doble reserva mismo profesional/horario: rechazada.
  begin
    perform public.create_public_appointment(
      'agenda-a', v_service, v_pro1, v_start,
      'Otro Cliente', '9512222222', 'tarjeta', '', 'agenda-test-0002');
    raise exception 'FALLO: doble reserva aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like '%ocupado%' then
      raise exception 'FALLO: doble reserva con error inesperado: %', sqlerrm;
    end if;
  end;

  -- Mismo teléfono traslapado con otro profesional: rechazada.
  begin
    perform public.create_public_appointment(
      'agenda-a', v_service, null, v_start + interval '15 minutes',
      'Cliente Prueba', '9511111111', 'efectivo', '', 'agenda-test-0003');
    raise exception 'FALLO: mismo teléfono traslapado aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  -- «Cualquiera» a las 10:00 asigna al profesional Dos (Uno ocupado).
  v_result := public.create_public_appointment(
    'agenda-a', v_service, null, v_start,
    'Segunda Cliente', '9513333333', 'tarjeta', '', 'agenda-test-0004');
  if v_result ->> 'professional_name' <> 'Profesional Dos' then
    raise exception 'FALLO: cualquiera no asignó al libre: %', v_result;
  end if;
  insert into agenda_appts values ('online2', v_result);

  -- Fuera de horario (20:00) y anticipación/horizonte.
  begin
    perform public.create_public_appointment(
      'agenda-a', v_service, v_pro1,
      ((v_day + time '20:00') at time zone 'America/Mexico_City'),
      'Fuera Horario', '9514444444', 'efectivo', '', 'agenda-test-0005');
    raise exception 'FALLO: fuera de horario aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.create_public_appointment(
      'agenda-a', v_service, v_pro1, now() + interval '10 minutes',
      'Sin Anticipación', '9514444444', 'efectivo', '', 'agenda-test-0006');
    raise exception 'FALLO: anticipación mínima no aplicada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.create_public_appointment(
      'agenda-a', v_service, v_pro1,
      ((v_day + 60 + time '10:00') at time zone 'America/Mexico_City'),
      'Muy Lejos', '9514444444', 'efectivo', '', 'agenda-test-0007');
    raise exception 'FALLO: horizonte no aplicado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

end $$;

-- Servicio $0 no agendable (id conocido como owner, intento como anon).
reset role;
do $$
declare
  v_template uuid;
begin
  select id into v_template from public.appointment_services
   where store_id = 'a1900000-0000-4000-8000-0000000000f1'
     and price = 0 limit 1;
  insert into agenda_ids values ('template', v_template)
  on conflict (k) do update set v = excluded.v;
end $$;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_template uuid := (select v from agenda_ids where k = 'template');
  v_day date := (now() at time zone 'America/Mexico_City')::date + 2;
begin
  begin
    perform public.create_public_appointment(
      'agenda-a', v_template, null,
      ((v_day + time '12:00') at time zone 'America/Mexico_City'),
      'Cliente Plantilla', '9515555555', 'efectivo', '',
      'agenda-test-0008');
    raise exception 'FALLO: servicio $0 agendado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  -- Seguimiento por código: propia cita, sin nota privada ni teléfono.
  declare
    v_code uuid := ((select v from agenda_appts where k = 'online1')
                    ->> 'tracking_code')::uuid;
    v_status jsonb;
  begin
    v_status := public.get_public_appointment_status(v_code);
    if v_status ->> 'status' <> 'solicitada'
       or v_status ? 'private_note' or v_status ? 'customer_phone' then
      raise exception 'FALLO: seguimiento público expone de más: %', v_status;
    end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Recepción atiende: aceptar (vincula cliente), cobrar sin caja falla,
-- con caja cobra efectivo una sola vez, empezar/terminar.
-- ---------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000004', false);
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1900000-0000-4000-8000-0000000000b1';
  v_op uuid := ((select v from agenda_appts where k = 'online1')
                ->> 'operation_id')::uuid;
  v_result jsonb;
  v_count integer;
begin
  -- Recepción lee citas pero no pedidos (deny operations.read).
  select count(*) into v_count from public.operations
   where store_id = v_store and operation_type = 'cita';
  if v_count < 2 then
    raise exception 'FALLO: recepción no lee citas: %', v_count;
  end if;
  select count(*) into v_count from public.operations
   where store_id = v_store and operation_type <> 'cita';
  if v_count <> 0 then
    raise exception 'FALLO: recepción leyó operaciones que no son cita';
  end if;
  -- Configurar no puede.
  begin
    perform public.save_agenda_settings(v_store, true, 60, 30, 120);
    raise exception 'FALLO: recepción configuró la agenda';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  perform public.transition_operation(v_op, 'confirmada', '');
  if not exists (
    select 1 from public.customers
     where store_id = v_store and phone = '9511111111'
  ) then
    raise exception 'FALLO: aceptar cita no vinculó cliente por teléfono';
  end if;

  -- Cobro efectivo sin caja abierta: rechazado.
  begin
    perform public.register_operation_payment(v_op, 'efectivo');
    raise exception 'FALLO: cobro efectivo sin caja aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like '%caja%' then
      raise exception 'FALLO: error de caja inesperado: %', sqlerrm;
    end if;
  end;

end $$;
reset role;
insert into public.cash_sessions (store_id, branch_id, opened_by, opening_amount)
values ('a1900000-0000-4000-8000-0000000000f1',
        'a1900000-0000-4000-8000-0000000000b1',
        'a1900000-0000-4000-8000-000000000002', 500);
set role authenticated;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000004', false);
do $$
declare
  v_op uuid := ((select v from agenda_appts where k = 'online1')
                ->> 'operation_id')::uuid;
  v_result jsonb;
begin
  v_result := public.register_operation_payment(v_op, 'efectivo');
  if (v_result ->> 'cash_movement')::boolean is not true then
    raise exception 'FALLO: cobro efectivo sin movimiento: %', v_result;
  end if;
  -- Idempotente: segundo cobro no duplica pago ni movimiento.
  v_result := public.register_operation_payment(v_op, 'efectivo');
  if (v_result ->> 'idempotent_replay')::boolean is not true then
    raise exception 'FALLO: cobro no idempotente';
  end if;

  perform public.transition_operation(v_op, 'en_ejecucion', '');
  perform public.transition_operation(v_op, 'finalizada', '');
  -- Cita no usa «lista» ni salta estados.
  begin
    perform public.transition_operation(v_op, 'lista', '');
    raise exception 'FALLO: cita aceptó estado lista';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

reset role;
do $$
declare
  v_op uuid := ((select v from agenda_appts where k = 'online1')
                ->> 'operation_id')::uuid;
  v_count integer;
begin
  select count(*) into v_count from public.payments
   where operation_id = v_op and status = 'completado';
  if v_count <> 1 then
    raise exception 'FALLO: pagos duplicados: %', v_count;
  end if;
  select count(*) into v_count from public.cash_movements
   where operation_id = v_op and movement_type = 'venta_efectivo';
  if v_count <> 1 then
    raise exception 'FALLO: movimientos de caja duplicados: %', v_count;
  end if;
end $$;

-- Cancelación cliente: aceptada dentro de ventana sí; fuera no.
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_code uuid := ((select v from agenda_appts where k = 'online2')
                  ->> 'tracking_code')::uuid;
  v_result jsonb;
begin
  -- online2 está solicitada: cancela siempre.
  v_result := public.cancel_public_appointment(v_code, 'Imprevisto');
  if v_result ->> 'status' <> 'cancelada' then
    raise exception 'FALLO: cancelación solicitada: %', v_result;
  end if;
  v_result := public.cancel_public_appointment(v_code, '');
  if (v_result ->> 'idempotent_replay')::boolean is not true then
    raise exception 'FALLO: cancelación no idempotente';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Owner: bloqueo, cita manual, reprogramar, no asistió, rechazar,
-- cancelar con reembolso, cobro tarjeta sin movimiento.
-- ---------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1900000-0000-4000-8000-0000000000b1';
  v_service uuid := (select v from agenda_ids where k = 'service');
  v_pro1 uuid := (select v from agenda_ids where k = 'pro1');
  v_day date := (now() at time zone 'America/Mexico_City')::date + 3;
  v_result jsonb;
  v_manual jsonb;
  v_op uuid;
  v_count integer;
begin
  -- Bloqueo 12:00–13:00 del profesional Uno.
  perform public.save_appointment_block(
    v_store, v_pro1, null,
    ((v_day + time '12:00') at time zone 'America/Mexico_City'),
    ((v_day + time '13:00') at time zone 'America/Mexico_City'),
    'Comida');
  begin
    perform public.create_manual_appointment(
      v_store, v_branch, v_service, v_pro1,
      ((v_day + time '12:00') at time zone 'America/Mexico_City'),
      'Cliente Bloqueo', '9516666666', 'efectivo', '',
      'agenda-manual-bloqueo');
    raise exception 'FALLO: cita en bloqueo aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  -- Cita manual nace aceptada y vincula cliente.
  v_manual := public.create_manual_appointment(
    v_store, v_branch, v_service, v_pro1,
    ((v_day + time '10:00') at time zone 'America/Mexico_City'),
    'Cliente Manual', '9517777777', 'tarjeta', '',
    'agenda-manual-0001');
  if v_manual ->> 'status' <> 'confirmada' then
    raise exception 'FALLO: cita manual no nació aceptada: %', v_manual;
  end if;
  insert into agenda_appts values ('manual1', v_manual);
  v_op := (v_manual ->> 'operation_id')::uuid;

  -- Cobro tarjeta: sin movimiento de caja.
  v_result := public.register_operation_payment(v_op, 'tarjeta');
  if (v_result ->> 'cash_movement')::boolean is not false then
    raise exception 'FALLO: tarjeta generó movimiento: %', v_result;
  end if;
  select count(*) into v_count from public.cash_movements
   where operation_id = v_op;
  if v_count <> 0 then
    raise exception 'FALLO: tarjeta dejó movimiento de caja';
  end if;

  -- Reprogramar a hora libre sí; a hora ocupada/bloqueada no.
  v_result := public.reschedule_appointment(
    (v_manual ->> 'appointment_id')::uuid,
    ((v_day + time '11:00') at time zone 'America/Mexico_City'), null);
  begin
    perform public.reschedule_appointment(
      (v_manual ->> 'appointment_id')::uuid,
      ((v_day + time '12:00') at time zone 'America/Mexico_City'), null);
    raise exception 'FALLO: reprogramar a bloqueo aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  -- Nota privada guardada (nunca en seguimiento público).
  perform public.update_appointment_private_note(
    (v_manual ->> 'appointment_id')::uuid, 'Nota privada de prueba');

  -- No asistió cierra la cita.
  perform public.transition_operation(v_op, 'no_asistio', '');

  -- Rechazar exige motivo; cancelar exige motivo y revierte cobro.
  v_manual := public.create_manual_appointment(
    v_store, v_branch, v_service, v_pro1,
    ((v_day + time '14:00') at time zone 'America/Mexico_City'),
    'Cliente Cancelar', '9518888888', 'efectivo', '',
    'agenda-manual-0002');
  v_op := (v_manual ->> 'operation_id')::uuid;
  perform public.register_operation_payment(v_op, 'efectivo');
  begin
    perform public.cancel_operation(v_op, '');
    raise exception 'FALLO: cancelar cita sin motivo aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  perform public.cancel_operation(v_op, 'El negocio cerró ese día');
  select count(*) into v_count from public.cash_movements
   where operation_id = v_op and movement_type = 'reembolso';
  if v_count <> 1 then
    raise exception 'FALLO: cancelación no revirtió caja: %', v_count;
  end if;
  if not exists (
    select 1 from public.operations
     where id = v_op and status = 'cancelada'
       and payment_status = 'reembolsada'
  ) then
    raise exception 'FALLO: cancelación no reembolsó el eje de pago';
  end if;
end $$;

-- Rechazo con motivo de una cita en línea nueva.
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_service uuid := (select v from agenda_ids where k = 'service');
  v_day date := (now() at time zone 'America/Mexico_City')::date + 4;
  v_result jsonb;
begin
  v_result := public.create_public_appointment(
    'agenda-a', v_service, null,
    ((v_day + time '10:00') at time zone 'America/Mexico_City'),
    'Cliente Rechazo', '9519999999', 'efectivo', '',
    'agenda-test-rechazo');
  insert into agenda_appts values ('rechazo', v_result);
end $$;
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000002', false);
do $$
declare
  v_op uuid := ((select v from agenda_appts where k = 'rechazo')
                ->> 'operation_id')::uuid;
begin
  begin
    perform public.transition_operation(v_op, 'rechazada', '');
    raise exception 'FALLO: rechazar sin motivo aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  perform public.transition_operation(
    v_op, 'rechazada', 'Ese día no abrimos');
end $$;

-- Cancelación cliente de cita aceptada: fuera de ventana no, dentro sí.
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1900000-0000-4000-8000-0000000000b1';
  v_service uuid := (select v from agenda_ids where k = 'service');
  v_day date := (now() at time zone 'America/Mexico_City')::date + 5;
  v_manual jsonb;
begin
  v_manual := public.create_manual_appointment(
    v_store, v_branch, v_service, null,
    ((v_day + time '10:00') at time zone 'America/Mexico_City'),
    'Cliente Ventana', '9511212121', 'efectivo', '',
    'agenda-manual-ventana');
  insert into agenda_appts values ('ventana', v_manual);
  perform public.save_agenda_settings(v_store, true, 60, 30, 10080);
end $$;
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_code uuid := ((select v from agenda_appts where k = 'ventana')
                  ->> 'tracking_code')::uuid;
begin
  begin
    perform public.cancel_public_appointment(v_code, 'Imprevisto');
    raise exception 'FALLO: cancelación fuera de ventana aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000002', false);
select public.save_agenda_settings(
  'a1900000-0000-4000-8000-0000000000f1', true, 60, 30, 120);
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_code uuid := ((select v from agenda_appts where k = 'ventana')
                  ->> 'tracking_code')::uuid;
  v_result jsonb;
begin
  v_result := public.cancel_public_appointment(v_code, 'Imprevisto');
  if v_result ->> 'status' <> 'cancelada' then
    raise exception 'FALLO: cancelación dentro de ventana: %', v_result;
  end if;
end $$;
reset role;
set role authenticated;

-- ---------------------------------------------------------------------------
-- Aislamiento: owner B, sin permiso y superadmin no ven citas de A.
-- ---------------------------------------------------------------------------
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000003', false);
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.appointments
   where store_id = 'a1900000-0000-4000-8000-0000000000f1';
  if v_count <> 0 then
    raise exception 'FALLO: owner B leyó citas de A';
  end if;
  begin
    perform public.create_manual_appointment(
      'a1900000-0000-4000-8000-0000000000f1',
      'a1900000-0000-4000-8000-0000000000b1',
      (select v from agenda_ids where k = 'service'), null,
      now() + interval '2 days', 'Intruso', '9510001111', 'efectivo', '',
      'agenda-intruso-01');
    raise exception 'FALLO: owner B creó cita en A';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000006', false);
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.appointments
   where store_id = 'a1900000-0000-4000-8000-0000000000f1';
  if v_count <> 0 then
    raise exception 'FALLO: usuario sin permiso leyó citas';
  end if;
  begin
    perform public.save_agenda_settings(
      'a1900000-0000-4000-8000-0000000000f1', true, 60, 30, 120);
    raise exception 'FALLO: usuario sin permiso configuró agenda';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000001', false);
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.appointments
   where store_id = 'a1900000-0000-4000-8000-0000000000f1';
  if v_count <> 0 then
    raise exception 'FALLO: superadmin leyó citas ajenas';
  end if;
  select count(*) into v_count from public.appointment_services
   where store_id = 'a1900000-0000-4000-8000-0000000000f1';
  if v_count <> 0 then
    raise exception 'FALLO: superadmin leyó servicios ajenos';
  end if;
  begin
    perform public.transition_operation(
      ((select v from agenda_appts where k = 'manual1')
       ->> 'operation_id')::uuid, 'confirmada', '');
    raise exception 'FALLO: superadmin movió una cita ajena';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

-- Foto de servicio: pública solo referenciada por servicio publicado.
reset role;
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
begin
  if not public.store_media_is_public(
       v_store || '/servicios/foto-1.webp') then
    raise exception 'FALLO: foto de servicio publicado no es pública';
  end if;
  if public.store_media_is_public(
       v_store || '/servicios/no-referenciada.webp') then
    raise exception 'FALLO: foto sin referencia es pública';
  end if;
  if public.store_media_is_public(
       v_store || '/comprobantes/secreto.webp') then
    raise exception 'FALLO: comprobante privado es público';
  end if;
end $$;
set role authenticated;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
begin
  if not public.store_media_can_write(
       v_store || '/servicios/nueva.webp') then
    raise exception 'FALLO: owner no puede subir foto de servicio';
  end if;
end $$;
select set_config('app.current_user_id',
                  'a1900000-0000-4000-8000-000000000004', false);
do $$
declare
  v_store constant uuid := 'a1900000-0000-4000-8000-0000000000f1';
begin
  if public.store_media_can_write(
       v_store || '/servicios/nueva.webp') then
    raise exception 'FALLO: recepción subió foto sin agenda.config';
  end if;
  if not public.store_media_can_read_member(
       v_store || '/servicios/foto-1.webp') then
    raise exception 'FALLO: recepción no lee foto de servicio';
  end if;
end $$;

reset role;
select 'OK agenda_citas_tests' as resultado;
