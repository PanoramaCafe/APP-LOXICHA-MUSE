-- Pruebas del Bloque F: alojamiento y eventos (migración 020) para
-- PostgreSQL local. NO correr en producción. Correr con
-- scripts/test-sql.py.
--
-- Cubre: plantillas $0/no disponibles, unidad/boleto $0 no vendibles,
-- disponibilidad real, traslape rechazado, unidades idénticas, bloqueo,
-- salida/entrada mismo día, capacidad, noches mínima/máxima,
-- anticipación/horizonte, total y anticipo del servidor, idempotencia,
-- aceptar/rechazar, check-in/out, no se presentó, cancelar con motivo,
-- cancelación cliente dentro/fuera de regla y con cobro, reservación
-- manual, anticipo/saldo/caja/reversa, sobreventa de boletos por sesión
-- y por tipo, taquilla, validar acceso sin duplicar, aislamiento entre
-- tiendas, sin permiso, anon mínimo, superadmin sin acceso y fotos.

delete from public.stores where slug like 'alojamiento-%';
delete from auth.users where email like '%@aloj.test.mx';

insert into auth.users (id, email) values
  ('a2000000-0000-4000-8000-000000000001', 'super@aloj.test.mx'),
  ('a2000000-0000-4000-8000-000000000002', 'owner-a@aloj.test.mx'),
  ('a2000000-0000-4000-8000-000000000003', 'owner-b@aloj.test.mx'),
  ('a2000000-0000-4000-8000-000000000004', 'recepcion-a@aloj.test.mx'),
  ('a2000000-0000-4000-8000-000000000005', 'cliente@aloj.test.mx'),
  ('a2000000-0000-4000-8000-000000000006', 'sinpermiso-a@aloj.test.mx');
insert into public.platform_admins (user_id)
values ('a2000000-0000-4000-8000-000000000001')
on conflict do nothing;

insert into public.stores
  (id, slug, name, sector, municipality, is_active, is_public, is_open,
   public_payment_methods, contact_phone, contact_whatsapp)
values
  ('a2000000-0000-4000-8000-0000000000f1', 'alojamiento-a', 'Cabañas Prueba A',
   'cabanas', 'San Agustín Loxicha', true, true, true,
   array['efectivo', 'tarjeta', 'transferencia'],
   '9510000000', '9510000000'),
  ('a2000000-0000-4000-8000-0000000000f2', 'alojamiento-b', 'Hotel Prueba B',
   'hotel', 'San Agustín Loxicha', true, true, true,
   array['efectivo'], null, null);
insert into public.branches (id, store_id, name) values
  ('a2000000-0000-4000-8000-0000000000b1',
   'a2000000-0000-4000-8000-0000000000f1', 'Principal'),
  ('a2000000-0000-4000-8000-0000000000b2',
   'a2000000-0000-4000-8000-0000000000f2', 'Principal');
insert into public.store_members (store_id, user_id, role, profiles) values
  ('a2000000-0000-4000-8000-0000000000f1',
   'a2000000-0000-4000-8000-000000000002', 'owner', '{}'),
  ('a2000000-0000-4000-8000-0000000000f1',
   'a2000000-0000-4000-8000-000000000004', 'staff', '{recepcion}'),
  ('a2000000-0000-4000-8000-0000000000f1',
   'a2000000-0000-4000-8000-000000000006', 'staff', '{}'),
  ('a2000000-0000-4000-8000-0000000000f2',
   'a2000000-0000-4000-8000-000000000003', 'owner', '{}');
insert into public.store_modules (store_id, module_key, contracted, activated)
values
  ('a2000000-0000-4000-8000-0000000000f1', 'alojamiento', true, true),
  ('a2000000-0000-4000-8000-0000000000f1', 'eventos', true, true),
  ('a2000000-0000-4000-8000-0000000000f2', 'alojamiento', true, true),
  ('a2000000-0000-4000-8000-0000000000f2', 'eventos', true, true)
on conflict (store_id, module_key) do update set activated = true;
-- Sin permiso: deny explícito prevalece sobre el rol staff.
insert into public.store_member_permissions
  (store_id, user_id, permission_key, effect, created_by)
select 'a2000000-0000-4000-8000-0000000000f1',
       'a2000000-0000-4000-8000-000000000006', permission_key, 'deny',
       'a2000000-0000-4000-8000-000000000002'
  from unnest(array[
    'lodging.read', 'lodging.write', 'lodging.config',
    'events.read', 'events.write', 'events.config']) as permission_key;

create temp table aloj_ids (k text primary key, v uuid);
grant select, insert, update on aloj_ids to anon, authenticated;
create temp table aloj_json (k text primary key, v jsonb);
grant select, insert, update on aloj_json to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Owner A configura alojamiento: plantilla $0, unidad real idéntica x2,
-- unidad familiar x1, reglas con anticipo 30% y bloqueo.
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a2000000-0000-4000-8000-0000000000b1';
  v_result jsonb;
  v_unit uuid;
  v_family uuid;
begin
  v_result := public.apply_lodging_template(v_store, v_branch, 'cabanas');
  if (v_result ->> 'units_created')::integer <> 3 then
    raise exception 'FALLO: plantilla cabañas no creó 3 unidades: %', v_result;
  end if;
  if exists (
    select 1 from public.lodging_units
     where store_id = v_store and (nightly_rate <> 0 or is_available)
  ) then
    raise exception 'FALLO: plantilla debe nacer $0 y no disponible';
  end if;
  v_result := public.apply_lodging_template(v_store, v_branch, 'cabanas');
  if (v_result ->> 'units_created')::integer <> 0 then
    raise exception 'FALLO: plantilla repetida duplicó unidades';
  end if;

  -- Unidad $0 no puede marcarse disponible.
  begin
    perform public.save_lodging_unit(
      v_store, v_branch, null, 'Gratis', '', 2, 0, 1, null,
      true, true, 9);
    raise exception 'FALLO: unidad $0 disponible aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  -- Foto propia sí; foto de otra tienda y comprobante privado no.
  v_result := public.save_lodging_unit(
    v_store, v_branch, null, 'Cabaña prueba', 'Vista al cerro', 2, 650, 2,
    'storage://store-media/' || v_store || '/alojamiento/foto-1.webp',
    true, true, 0);
  v_unit := (v_result ->> 'unit_id')::uuid;
  begin
    perform public.save_lodging_unit(
      v_store, v_branch, null, 'Foto ajena', '', 2, 100, 1,
      'storage://store-media/a2000000-0000-4000-8000-0000000000f2/alojamiento/x.webp',
      true, true, 9);
    raise exception 'FALLO: foto de otra tienda aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.save_lodging_unit(
      v_store, v_branch, null, 'Comprobante', '', 2, 100, 1,
      'storage://store-media/' || v_store || '/comprobantes/x.webp',
      true, true, 9);
    raise exception 'FALLO: comprobante privado como foto aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  v_result := public.save_lodging_unit(
    v_store, v_branch, null, 'Cabaña familiar prueba', '', 6, 950, 1,
    null, true, true, 1);
  v_family := (v_result ->> 'unit_id')::uuid;

  perform public.save_lodging_settings(
    v_store, true, '15:00', '12:00', 1, 30, 0, 180, 48,
    'porcentaje', 30);

  insert into aloj_ids values ('unit', v_unit), ('family', v_family);
end $$;

-- ---------------------------------------------------------------------------
-- Anon: vistas curadas, disponibilidad y reservación en línea.
-- ---------------------------------------------------------------------------
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_unit uuid := (select v from aloj_ids where k = 'unit');
  v_family uuid := (select v from aloj_ids where k = 'family');
  v_day date := (now() at time zone 'America/Mexico_City')::date;
  v_result jsonb;
  v_count integer;
  v_avail record;
begin
  select count(*) into v_count
    from public.marketplace_lodging_units where store_id = v_store;
  if v_count <> 2 then
    raise exception 'FALLO: vista pública debe traer 2 unidades, trae %',
      v_count;
  end if;
  if not exists (
    select 1 from public.marketplace_stores
     where id = v_store and lodging_enabled and accepts_online_lodging
       and lodging_deposit_type = 'porcentaje'
  ) then
    raise exception 'FALLO: marketplace_stores sin columnas de alojamiento';
  end if;
  begin
    perform 1 from public.lodging_reservations limit 1;
    raise exception 'FALLO: anon leyó lodging_reservations';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.lodging_units limit 1;
    raise exception 'FALLO: anon leyó lodging_units';
  exception when insufficient_privilege then null;
  end;

  select * into v_avail
    from public.get_public_lodging_availability(
      'alojamiento-a', v_day + 7, v_day + 9, 2)
   where unit_id = v_unit;
  if v_avail.available_quantity <> 2 or v_avail.nights <> 2
     or v_avail.total <> 1300 or v_avail.deposit_due <> 390 then
    raise exception 'FALLO: disponibilidad/total/anticipo: %', v_avail;
  end if;
  -- Capacidad: 3 huéspedes no caben en la cabaña para 2.
  select count(*) into v_count
    from public.get_public_lodging_availability(
      'alojamiento-a', v_day + 7, v_day + 9, 3)
   where unit_id = v_unit;
  if v_count <> 0 then
    raise exception 'FALLO: capacidad de huéspedes ignorada';
  end if;
  -- Horizonte: 200 días adelante se rechaza en español.
  begin
    perform 1 from public.get_public_lodging_availability(
      'alojamiento-a', v_day + 200, v_day + 202, 2);
    raise exception 'FALLO: horizonte ignorado en disponibilidad';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like '%días adelante%' then
      raise exception 'FALLO: error de horizonte inesperado: %', sqlerrm;
    end if;
  end;

  v_result := public.create_public_lodging_reservation(
    'alojamiento-a', v_unit, v_day + 7, v_day + 9, 2,
    'Cliente Prueba', '9511111111', 'transferencia',
    'Llegamos en la tarde', 'alojamiento-test-0001');
  if v_result ->> 'status' <> 'solicitada'
     or v_result ->> 'folio' not like 'RES-%'
     or (v_result ->> 'total')::numeric <> 1300
     or (v_result ->> 'deposit_due')::numeric <> 390
     or (v_result ->> 'balance_due')::numeric <> 1300 then
    raise exception 'FALLO: reservación en línea inesperada: %', v_result;
  end if;
  insert into aloj_json values ('res_online1', v_result);

  -- Idempotencia.
  v_result := public.create_public_lodging_reservation(
    'alojamiento-a', v_unit, v_day + 7, v_day + 9, 2,
    'Cliente Prueba', '9511111111', 'transferencia',
    'Llegamos en la tarde', 'alojamiento-test-0001');
  if (v_result ->> 'idempotent_replay')::boolean is not true then
    raise exception 'FALLO: idempotencia de reservación';
  end if;

  -- Segunda idéntica cabe (cantidad 2); tercera traslapa: rechazada.
  v_result := public.create_public_lodging_reservation(
    'alojamiento-a', v_unit, v_day + 7, v_day + 9, 2,
    'Cliente Dos', '9512222222', 'efectivo', '', 'alojamiento-test-0002');
  insert into aloj_json values ('res_online2', v_result);
  begin
    perform public.create_public_lodging_reservation(
      'alojamiento-a', v_unit, v_day + 8, v_day + 10, 2,
      'Cliente Tres', '9513333333', 'efectivo', '', 'alojamiento-test-0003');
    raise exception 'FALLO: traslape sobre cantidad aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  -- Entrada el día de salida de las anteriores: libre.
  v_result := public.create_public_lodging_reservation(
    'alojamiento-a', v_unit, v_day + 9, v_day + 10, 2,
    'Cliente Salida', '9514444444', 'efectivo', '', 'alojamiento-test-0004');
  insert into aloj_json values ('res_checkout_day', v_result);

  -- Noches máxima y capacidad en creación.
  begin
    perform public.create_public_lodging_reservation(
      'alojamiento-a', v_family, v_day + 7, v_day + 40, 2,
      'Cliente Largo', '9515555555', 'efectivo', '', 'alojamiento-test-0005');
    raise exception 'FALLO: noches máxima ignorada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.create_public_lodging_reservation(
      'alojamiento-a', v_unit, v_day + 20, v_day + 21, 5,
      'Cliente Muchos', '9516666666', 'efectivo', '', 'alojamiento-test-0006');
    raise exception 'FALLO: capacidad ignorada al crear';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  -- Unidad de otra tienda con slug propio: rechazada.
  begin
    perform public.create_public_lodging_reservation(
      'alojamiento-b', v_unit, v_day + 20, v_day + 21, 2,
      'Cliente Ajeno', '9517777777', 'efectivo', '', 'alojamiento-test-0007');
    raise exception 'FALLO: reservó unidad ajena';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  -- Seguimiento propio por código, sin nota privada.
  v_result := public.get_public_lodging_status(
    ((select v from aloj_json where k = 'res_online1')
      ->> 'tracking_code')::uuid);
  if v_result ->> 'status' <> 'solicitada'
     or v_result ? 'private_note'
     or v_result ? 'customer_phone' then
    raise exception 'FALLO: seguimiento público expone de más: %', v_result;
  end if;

  -- Cancelación cliente en solicitada: siempre.
  v_result := public.cancel_public_lodging_reservation(
    ((select v from aloj_json where k = 'res_checkout_day')
      ->> 'tracking_code')::uuid, 'Cambio de planes');
  if v_result ->> 'status' <> 'cancelada' then
    raise exception 'FALLO: cancelación en solicitada: %', v_result;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Recepción opera: aceptar, anticipo sin/con caja, saldo, check-in/out.
-- ---------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000004', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_op uuid := ((select v from aloj_json where k = 'res_online1')
                ->> 'operation_id')::uuid;
  v_result jsonb;
  v_count integer;
begin
  -- Recepción lee reservaciones pero no configura.
  select count(*) into v_count from public.lodging_reservations
   where store_id = v_store;
  if v_count < 2 then
    raise exception 'FALLO: recepción no lee reservaciones: %', v_count;
  end if;
  begin
    perform public.save_lodging_settings(
      v_store, true, '15:00', '12:00', 1, 30, 0, 180, 48,
      'ninguno', 0);
    raise exception 'FALLO: recepción configuró alojamiento';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  perform public.acknowledge_public_request(v_op);
  perform public.transition_operation(v_op, 'confirmada', '');
  if not exists (
    select 1 from public.customers
     where store_id = v_store and phone = '9511111111'
  ) then
    raise exception 'FALLO: aceptar no vinculó cliente por teléfono';
  end if;
  -- Reservación no usa «lista» ni finaliza desde aceptada.
  begin
    perform public.transition_operation(v_op, 'lista', '');
    raise exception 'FALLO: reservación aceptó estado lista';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.transition_operation(v_op, 'finalizada', '');
    raise exception 'FALLO: reservación finalizó sin check-in';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  -- Anticipo en efectivo sin caja abierta: rechazado.
  begin
    perform public.register_operation_partial_payment(
      v_op, 'efectivo', 390, 'alojamiento-pay-0001', 'anticipo');
    raise exception 'FALLO: anticipo efectivo sin caja aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like '%caja%' then
      raise exception 'FALLO: error de caja inesperado: %', sqlerrm;
    end if;
  end;
  -- Sobrepago rechazado.
  begin
    perform public.register_operation_partial_payment(
      v_op, 'tarjeta', 9999, 'alojamiento-pay-sobre', 'cobro');
    raise exception 'FALLO: sobrepago aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

reset role;
insert into public.cash_sessions (store_id, branch_id, opened_by, opening_amount)
values ('a2000000-0000-4000-8000-0000000000f1',
        'a2000000-0000-4000-8000-0000000000b1',
        'a2000000-0000-4000-8000-000000000002', 500);
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000004', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_op uuid := ((select v from aloj_json where k = 'res_online1')
                ->> 'operation_id')::uuid;
  v_result jsonb;
  v_amount numeric;
begin
  v_result := public.register_operation_partial_payment(
    v_op, 'efectivo', 390, 'alojamiento-pay-0001', 'anticipo');
  if v_result ->> 'payment_status' <> 'parcial'
     or (v_result ->> 'balance_due')::numeric <> 910
     or (v_result ->> 'cash_movement')::boolean is not true then
    raise exception 'FALLO: anticipo parcial inesperado: %', v_result;
  end if;
  select amount into v_amount from public.cash_movements
   where store_id = v_store and operation_id = v_op
     and movement_type = 'venta_efectivo'
   order by created_at desc limit 1;
  if v_amount <> 390 then
    raise exception 'FALLO: movimiento de caja no es el anticipo: %',
      v_amount;
  end if;
  -- Idempotencia del anticipo: no duplica.
  v_result := public.register_operation_partial_payment(
    v_op, 'efectivo', 390, 'alojamiento-pay-0001', 'anticipo');
  if (v_result ->> 'idempotent_replay')::boolean is not true then
    raise exception 'FALLO: anticipo no idempotente';
  end if;

  -- Cobro completo posterior cobra solo el saldo (910), tarjeta sin caja.
  v_result := public.register_operation_payment(v_op, 'tarjeta');
  if (v_result ->> 'amount')::numeric <> 910
     or (v_result ->> 'cash_movement')::boolean is not false then
    raise exception 'FALLO: saldo tras anticipo inesperado: %', v_result;
  end if;

  perform public.transition_operation(v_op, 'en_ejecucion', '');
  perform public.transition_operation(v_op, 'finalizada', '');
end $$;

-- Cancelación cliente aceptada dentro/fuera de regla y con cobro.
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_day date := (now() at time zone 'America/Mexico_City')::date;
  v_family uuid := (select v from aloj_ids where k = 'family');
  v_result jsonb;
begin
  -- Aceptada lejana (manual vía owner en siguiente bloque no aplica a
  -- anon): aquí se crea en línea y se acepta en el bloque del owner.
  v_result := public.create_public_lodging_reservation(
    'alojamiento-a', v_family, v_day + 20, v_day + 22, 4,
    'Cliente Cancelable', '9518888888', 'efectivo', '',
    'alojamiento-test-cancel-ok');
  insert into aloj_json values ('res_cancel_ok', v_result);
  v_result := public.create_public_lodging_reservation(
    'alojamiento-a', v_family, v_day + 1, v_day + 2, 4,
    'Cliente Cercano', '9519999999', 'efectivo', '',
    'alojamiento-test-cancel-late');
  insert into aloj_json values ('res_cancel_late', v_result);
end $$;

reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000002', false);
do $$
declare
  v_ok uuid := ((select v from aloj_json where k = 'res_cancel_ok')
                ->> 'operation_id')::uuid;
  v_late uuid := ((select v from aloj_json where k = 'res_cancel_late')
                  ->> 'operation_id')::uuid;
  v_op2 uuid := ((select v from aloj_json where k = 'res_online2')
                 ->> 'operation_id')::uuid;
begin
  perform public.transition_operation(v_ok, 'confirmada', '');
  perform public.transition_operation(v_late, 'confirmada', '');
  -- Rechazar la segunda en línea con motivo (libera unidad).
  perform public.transition_operation(
    v_op2, 'rechazada', 'Mantenimiento urgente');
end $$;

reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_result jsonb;
begin
  -- Aceptada con anticipación (20 días, regla 48 h): cancela en línea.
  v_result := public.cancel_public_lodging_reservation(
    ((select v from aloj_json where k = 'res_cancel_ok')
      ->> 'tracking_code')::uuid, 'Ya no viajo');
  if v_result ->> 'status' <> 'cancelada' then
    raise exception 'FALLO: cancelación aceptada en regla: %', v_result;
  end if;
  -- Aceptada mañana (fuera de 48 h): rechazada en línea.
  begin
    perform public.cancel_public_lodging_reservation(
      ((select v from aloj_json where k = 'res_cancel_late')
        ->> 'tracking_code')::uuid, 'Tarde');
    raise exception 'FALLO: cancelación fuera de regla aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

-- Manual, bloqueo, no se presentó, cancelar con anticipo y reversa.
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a2000000-0000-4000-8000-0000000000b1';
  v_unit uuid := (select v from aloj_ids where k = 'unit');
  v_family uuid := (select v from aloj_ids where k = 'family');
  v_day date := (now() at time zone 'America/Mexico_City')::date;
  v_result jsonb;
  v_op uuid;
  v_amount numeric;
  v_status text;
begin
  -- Bloqueo de 2 unidades mañana+2: no cabe reservación en esas fechas.
  perform public.save_lodging_block(
    v_store, v_unit, null, v_day + 30, v_day + 31, 2, 'Mantenimiento');
  begin
    perform public.create_manual_lodging_reservation(
      v_store, v_branch, v_unit, v_day + 30, v_day + 32, 2,
      'Cliente Bloqueo', '9511010101', 'efectivo', '',
      'alojamiento-manual-block');
    raise exception 'FALLO: bloqueo no contó contra disponibilidad';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  -- Bloqueo que dejaría sin unidad a una reservación viva: rechazado.
  begin
    perform public.save_lodging_block(
      v_store, v_family, null, v_day + 1, v_day + 1, 1, 'Choque');
    raise exception 'FALLO: bloqueo sobre reservación viva aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;

  -- Manual nace aceptada; no se presentó.
  v_result := public.create_manual_lodging_reservation(
    v_store, v_branch, v_family, v_day + 40, v_day + 42, 4,
    'Cliente Manual', '9512020202', 'efectivo', '',
    'alojamiento-manual-0001');
  if v_result ->> 'status' <> 'confirmada'
     or (v_result ->> 'total')::numeric <> 1900 then
    raise exception 'FALLO: manual inesperada: %', v_result;
  end if;
  v_op := (v_result ->> 'operation_id')::uuid;
  perform public.transition_operation(v_op, 'no_asistio', '');

  -- Cancelar con anticipo en efectivo: reversa por lo cobrado (570).
  v_result := public.create_manual_lodging_reservation(
    v_store, v_branch, v_family, v_day + 50, v_day + 52, 4,
    'Cliente Anticipo', '9513030303', 'efectivo', '',
    'alojamiento-manual-0002');
  v_op := (v_result ->> 'operation_id')::uuid;
  insert into aloj_json values ('res_deposit_cancel', v_result);
  perform public.register_operation_partial_payment(
    v_op, 'efectivo', 570, 'alojamiento-pay-cancel', 'anticipo');
  perform public.cancel_operation(v_op, 'El negocio cerró esas fechas');
  select payment_status into v_status from public.operations
   where id = v_op;
  if v_status <> 'reembolsada' then
    raise exception 'FALLO: payment_status tras cancelar: %', v_status;
  end if;
  select amount into v_amount from public.cash_movements
   where store_id = v_store and operation_id = v_op
     and movement_type = 'reembolso'
   order by created_at desc limit 1;
  if v_amount <> 570 then
    raise exception 'FALLO: reversa no es lo cobrado: %', v_amount;
  end if;
  if exists (
    select 1 from public.payments
     where operation_id = v_op and status = 'completado'
  ) then
    raise exception 'FALLO: pago completado tras cancelación';
  end if;

  -- Reducir cantidad por debajo de ocupación viva: rechazado.
  begin
    perform public.save_lodging_unit(
      v_store, v_branch, v_family, 'Cabaña familiar prueba', '', 6, 950,
      1, null, true, true, 1);
    -- cantidad 1 es la actual: válido; ahora se prueba el bloqueo total
    perform public.save_lodging_block(
      v_store, v_family, null, v_day + 1, v_day + 1, 1, 'Choque');
    raise exception 'FALLO: bloqueo sobre viva aceptado (2)';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

-- Cancelación cliente con cobro: no en línea.
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
begin
  begin
    perform public.cancel_public_lodging_reservation(
      ((select v from aloj_json where k = 'res_online1')
        ->> 'tracking_code')::uuid, 'Quiero cancelar');
    raise exception 'FALLO: canceló en línea con cobro/finalizada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Owner A configura eventos: plantilla $0 sin sesión, evento real,
-- sesión capacidad 5, tipos General cupo 3 / Niños cupo 5.
-- ---------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a2000000-0000-4000-8000-0000000000b1';
  v_result jsonb;
  v_event uuid;
  v_session uuid;
  v_general uuid;
  v_kids uuid;
  v_start timestamptz := ((now() at time zone 'America/Mexico_City')::date
    + 5 + time '19:00') at time zone 'America/Mexico_City';
begin
  v_result := public.apply_event_template(v_store, v_branch, 'evento');
  if exists (
    select 1 from public.event_ticket_types
     where store_id = v_store and (price <> 0 or is_available)
  ) then
    raise exception 'FALLO: plantilla eventos debe nacer $0/no disponible';
  end if;
  if exists (
    select 1 from public.event_sessions where store_id = v_store
  ) then
    raise exception 'FALLO: plantilla eventos no debe inventar sesión';
  end if;
  v_result := public.apply_event_template(v_store, v_branch, 'evento');
  if exists (
    select 1 from public.events
     where store_id = v_store
     group by lower(name) having count(*) > 1
  ) then
    raise exception 'FALLO: plantilla eventos duplicó evento';
  end if;

  v_result := public.save_event(
    v_store, v_branch, null, 'Noche de música prueba', 'En el patio',
    'Patio prueba',
    'storage://store-media/' || v_store || '/eventos/foto-1.webp',
    true, true, 0);
  v_event := (v_result ->> 'event_id')::uuid;
  v_result := public.save_event_session(
    v_store, v_event, null, v_start, v_start + interval '3 hours',
    5, true, true);
  v_session := (v_result ->> 'session_id')::uuid;

  -- Boleto $0 no vendible.
  begin
    perform public.save_event_ticket_type(
      v_store, v_event, null, 'Gratis', 0, 10, true, true, 9);
    raise exception 'FALLO: boleto $0 disponible aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  v_result := public.save_event_ticket_type(
    v_store, v_event, null, 'General', 100, 3, true, true, 0);
  v_general := (v_result ->> 'ticket_type_id')::uuid;
  v_result := public.save_event_ticket_type(
    v_store, v_event, null, 'Niños', 50, 5, true, true, 1);
  v_kids := (v_result ->> 'ticket_type_id')::uuid;

  perform public.save_event_settings(v_store, true, 0, 180, 24);
  insert into aloj_ids values
    ('event', v_event), ('session', v_session),
    ('general', v_general), ('kids', v_kids);
end $$;

-- Anon compra boletos: cupo por tipo y total, idempotencia, sobreventa.
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_session uuid := (select v from aloj_ids where k = 'session');
  v_general uuid := (select v from aloj_ids where k = 'general');
  v_kids uuid := (select v from aloj_ids where k = 'kids');
  v_result jsonb;
  v_count integer;
  v_avail record;
begin
  select count(*) into v_count from public.marketplace_events
   where store_id = v_store;
  if v_count <> 1 then
    raise exception 'FALLO: vista eventos debe traer 1, trae %', v_count;
  end if;
  select * into v_avail
    from public.get_public_event_availability('alojamiento-a', v_session)
   where ticket_type_id = v_general;
  if v_avail.remaining <> 3 or v_avail.session_remaining <> 5 then
    raise exception 'FALLO: cupo inicial inesperado: %', v_avail;
  end if;
  begin
    perform 1 from public.event_tickets limit 1;
    raise exception 'FALLO: anon leyó event_tickets';
  exception when insufficient_privilege then null;
  end;

  v_result := public.create_public_event_order(
    'alojamiento-a', v_session,
    jsonb_build_array(
      jsonb_build_object('ticket_type_id', v_general, 'quantity', 2),
      jsonb_build_object('ticket_type_id', v_kids, 'quantity', 1)),
    'Cliente Boletos', '9511112222', 'tarjeta', '',
    'alojamiento-bol-0001');
  if v_result ->> 'status' <> 'solicitada'
     or v_result ->> 'folio' not like 'BOL-%'
     or (v_result ->> 'total')::numeric <> 250
     or jsonb_array_length(v_result -> 'tickets') <> 3 then
    raise exception 'FALLO: compra en línea inesperada: %', v_result;
  end if;
  insert into aloj_json values ('bol_online1', v_result);

  v_result := public.create_public_event_order(
    'alojamiento-a', v_session,
    jsonb_build_array(
      jsonb_build_object('ticket_type_id', v_general, 'quantity', 2),
      jsonb_build_object('ticket_type_id', v_kids, 'quantity', 1)),
    'Cliente Boletos', '9511112222', 'tarjeta', '',
    'alojamiento-bol-0001');
  if (v_result ->> 'idempotent_replay')::boolean is not true then
    raise exception 'FALLO: idempotencia de compra';
  end if;

  -- Sobreventa por tipo: quedan 1 General, pedir 2 rechaza.
  begin
    perform public.create_public_event_order(
      'alojamiento-a', v_session,
      jsonb_build_array(jsonb_build_object(
        'ticket_type_id', v_general, 'quantity', 2)),
      'Cliente Sobreventa', '9512223333', 'efectivo', '',
      'alojamiento-bol-sobre-tipo');
    raise exception 'FALLO: sobreventa por tipo aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  -- Sobreventa capacidad total: quedan 2 lugares, pedir 3 Niños rechaza
  -- aunque el cupo Niños alcance.
  begin
    perform public.create_public_event_order(
      'alojamiento-a', v_session,
      jsonb_build_array(jsonb_build_object(
        'ticket_type_id', v_kids, 'quantity', 3)),
      'Cliente Sobreventa', '9512223333', 'efectivo', '',
      'alojamiento-bol-sobre-total');
    raise exception 'FALLO: sobreventa capacidad total aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  -- Selección malformada: error en español, no técnico.
  begin
    perform public.create_public_event_order(
      'alojamiento-a', v_session,
      '[{"ticket_type_id":"no-es-uuid","quantity":1}]'::jsonb,
      'Cliente Mal', '9512223333', 'efectivo', '',
      'alojamiento-bol-mal');
    raise exception 'FALLO: selección malformada aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like '%selección de boletos%' then
      raise exception 'FALLO: error malformado no es en español: %',
        sqlerrm;
    end if;
  end;

  -- Seguimiento propio con códigos, sin nota privada/teléfono.
  v_result := public.get_public_event_status(
    ((select v from aloj_json where k = 'bol_online1')
      ->> 'tracking_code')::uuid);
  if jsonb_array_length(v_result -> 'tickets') <> 3
     or v_result ? 'private_note' or v_result ? 'customer_phone' then
    raise exception 'FALLO: seguimiento boletos expone de más: %',
      v_result;
  end if;
end $$;

-- Acceso: solicitada no entra; aceptada entra una vez; folio marca resto.
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000004', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_order jsonb := (select v from aloj_json where k = 'bol_online1');
  v_op uuid := (v_order ->> 'operation_id')::uuid;
  v_code text := v_order -> 'tickets' -> 0 ->> 'access_code';
  v_result jsonb;
begin
  begin
    perform public.validate_event_access(v_store, v_code);
    raise exception 'FALLO: compra solicitada dio acceso';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  perform public.acknowledge_public_request(v_op);
  perform public.transition_operation(v_op, 'confirmada', '');

  v_result := public.validate_event_access(v_store, v_code);
  if (v_result ->> 'entered_count')::integer <> 1
     or (v_result ->> 'already_entered')::boolean is not false then
    raise exception 'FALLO: primer acceso inesperado: %', v_result;
  end if;
  v_result := public.validate_event_access(v_store, v_code);
  if (v_result ->> 'already_entered')::boolean is not true
     or (v_result ->> 'entered_count')::integer <> 0 then
    raise exception 'FALLO: segundo acceso no avisó ya entró: %',
      v_result;
  end if;
  -- Folio marca los restantes del grupo.
  v_result := public.validate_event_access(
    v_store, v_order ->> 'folio');
  if (v_result ->> 'entered_count')::integer <> 2 then
    raise exception 'FALLO: folio no marcó restantes: %', v_result;
  end if;
  v_result := public.validate_event_access(
    v_store, v_order ->> 'folio');
  if (v_result ->> 'already_entered')::boolean is not true then
    raise exception 'FALLO: folio repetido no avisó: %', v_result;
  end if;
  -- Cobro en caja (efectivo con caja abierta) y finalizar.
  v_result := public.register_operation_partial_payment(
    v_op, 'efectivo', 250, 'alojamiento-bol-pay-0001', 'cobro');
  if v_result ->> 'payment_status' <> 'pagada' then
    raise exception 'FALLO: cobro boletos: %', v_result;
  end if;
  perform public.transition_operation(v_op, 'finalizada', '');
end $$;

-- Taquilla, cancelación cliente en regla, cancelar negocio con reversa.
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a2000000-0000-4000-8000-0000000000b1';
  v_session uuid := (select v from aloj_ids where k = 'session');
  v_general uuid := (select v from aloj_ids where k = 'general');
  v_kids uuid := (select v from aloj_ids where k = 'kids');
  v_result jsonb;
  v_op uuid;
  v_amount numeric;
begin
  -- Quedan 2 lugares (capacidad 5, vendidos 3): taquilla 1 General.
  v_result := public.create_manual_event_order(
    v_store, v_branch, v_session,
    jsonb_build_array(jsonb_build_object(
      'ticket_type_id', v_general, 'quantity', 1)),
    'Cliente Taquilla', '9513334444', 'efectivo', '',
    'alojamiento-bol-taquilla-1');
  if v_result ->> 'status' <> 'confirmada'
     or (v_result ->> 'total')::numeric <> 100 then
    raise exception 'FALLO: taquilla inesperada: %', v_result;
  end if;
  v_op := (v_result ->> 'operation_id')::uuid;
  -- Cobrar y cancelar: reversa de caja por lo cobrado.
  perform public.register_operation_partial_payment(
    v_op, 'efectivo', 100, 'alojamiento-bol-pay-taquilla', 'cobro');
  perform public.cancel_operation(v_op, 'Sesión cancelada por lluvia');
  select amount into v_amount from public.cash_movements
   where store_id = v_store and operation_id = v_op and movement_type = 'reembolso'
   order by created_at desc limit 1;
  if v_amount <> 100 then
    raise exception 'FALLO: reversa boletos no es lo cobrado: %', v_amount;
  end if;
  -- Compra viva de 2 Niños para probar reducciones.
  perform public.create_manual_event_order(
    v_store, v_branch, v_session,
    jsonb_build_array(jsonb_build_object(
      'ticket_type_id', v_kids, 'quantity', 2)),
    'Cliente Vivo', '9516667777', 'efectivo', '',
    'alojamiento-bol-vivo-1');
  -- Reducir capacidad por debajo de lo vendido vivo (2): rechazado.
  begin
    perform public.save_event_session(
      v_store, (select v from aloj_ids where k = 'event'), v_session,
      ((now() at time zone 'America/Mexico_City')::date + 5
        + time '19:00') at time zone 'America/Mexico_City',
      ((now() at time zone 'America/Mexico_City')::date + 5
        + time '22:00') at time zone 'America/Mexico_City',
      1, true, true);
    raise exception 'FALLO: capacidad bajo lo vendido aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  -- Reducir cupo Niños bajo lo vendido vivo (2): rechazado.
  begin
    perform public.save_event_ticket_type(
      v_store, (select v from aloj_ids where k = 'event'), v_kids,
      'Niños', 50, 1, true, true, 1);
    raise exception 'FALLO: cupo bajo lo vendido aceptado';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  insert into aloj_json values ('bol_taquilla_cancel', v_result);
end $$;

-- Cancelación cliente de boletos: solicitada siempre; aceptada en regla.
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_session uuid := (select v from aloj_ids where k = 'session');
  v_kids uuid := (select v from aloj_ids where k = 'kids');
  v_result jsonb;
begin
  v_result := public.create_public_event_order(
    'alojamiento-a', v_session,
    jsonb_build_array(jsonb_build_object(
      'ticket_type_id', v_kids, 'quantity', 1)),
    'Cliente Cancelable', '9514445555', 'efectivo', '',
    'alojamiento-bol-cancel-ok');
  insert into aloj_json values ('bol_cancel_ok', v_result);
  v_result := public.cancel_public_event_order(
    (v_result ->> 'tracking_code')::uuid, 'Ya no voy');
  if v_result ->> 'status' <> 'cancelada' then
    raise exception 'FALLO: cancelación boletos solicitada: %', v_result;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Aislamiento, sin permiso, superadmin y foto pública.
-- ---------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000003', false);
do $$
declare
  v_store_a constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_store_b constant uuid := 'a2000000-0000-4000-8000-0000000000f2';
  v_branch_b constant uuid := 'a2000000-0000-4000-8000-0000000000b2';
  v_unit uuid := (select v from aloj_ids where k = 'unit');
  v_session uuid := (select v from aloj_ids where k = 'session');
  v_general uuid := (select v from aloj_ids where k = 'general');
  v_count integer;
begin
  select count(*) into v_count from public.lodging_units
   where store_id = v_store_a;
  if v_count <> 0 then
    raise exception 'FALLO: owner B leyó unidades de A';
  end if;
  select count(*) into v_count from public.event_tickets
   where store_id = v_store_a;
  if v_count <> 0 then
    raise exception 'FALLO: owner B leyó boletos de A';
  end if;
  begin
    perform public.save_lodging_settings(
      v_store_a, true, '15:00', '12:00', 1, 30, 0, 180, 48,
      'ninguno', 0);
    raise exception 'FALLO: owner B configuró A';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.create_manual_lodging_reservation(
      v_store_b, v_branch_b, v_unit,
      (now() at time zone 'America/Mexico_City')::date + 60,
      (now() at time zone 'America/Mexico_City')::date + 61, 2,
      'Cliente Ajeno', '9515556666', 'efectivo', '',
      'alojamiento-ajeno-0001');
    raise exception 'FALLO: manual con unidad ajena aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.validate_event_access(
      v_store_b,
      (select v from aloj_json where k = 'bol_online1') ->> 'folio');
    raise exception 'FALLO: validó acceso de otra tienda';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  begin
    perform public.create_manual_event_order(
      v_store_b, v_branch_b, v_session,
      jsonb_build_array(jsonb_build_object(
        'ticket_type_id', v_general, 'quantity', 1)),
      'Cliente Ajeno', '9515556666', 'efectivo', '',
      'alojamiento-bol-ajeno');
    raise exception 'FALLO: taquilla con sesión ajena aceptada';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000006', false);
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
  v_count integer;
begin
  select count(*) into v_count from public.lodging_units
   where store_id = v_store;
  if v_count <> 0 then
    raise exception 'FALLO: sin permiso leyó unidades (deny)';
  end if;
  select count(*) into v_count from public.event_orders
   where store_id = v_store;
  if v_count <> 0 then
    raise exception 'FALLO: sin permiso leyó compras (deny)';
  end if;
  begin
    perform public.save_event_settings(v_store, true, 0, 180, 24);
    raise exception 'FALLO: sin permiso configuró eventos';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

reset role;
set role authenticated;
select set_config('app.current_user_id',
                  'a2000000-0000-4000-8000-000000000001', false);
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.lodging_reservations;
  if v_count <> 0 then
    raise exception 'FALLO: superadmin leyó reservaciones ajenas';
  end if;
  select count(*) into v_count from public.event_tickets;
  if v_count <> 0 then
    raise exception 'FALLO: superadmin leyó boletos ajenos';
  end if;
  select count(*) into v_count from public.operations
   where operation_type in ('reservacion', 'boleto');
  if v_count <> 0 then
    raise exception 'FALLO: superadmin leyó operaciones F ajenas';
  end if;
end $$;

reset role;
do $$
declare
  v_store constant uuid := 'a2000000-0000-4000-8000-0000000000f1';
begin
  if not public.store_media_is_public(
    v_store || '/alojamiento/foto-1.webp') then
    raise exception 'FALLO: foto de unidad publicada no es pública';
  end if;
  if not public.store_media_is_public(
    v_store || '/eventos/foto-1.webp') then
    raise exception 'FALLO: foto de evento publicado no es pública';
  end if;
  if public.store_media_is_public(
    v_store || '/comprobantes/secreto.webp') then
    raise exception 'FALLO: comprobante privado marcado público';
  end if;
  -- Reservaciones/boletos no son pedidos ni citas a nivel de datos.
  if exists (
    select 1 from public.operations o
     join public.lodging_reservations r on r.operation_id = o.id
     where o.operation_type <> 'reservacion'
  ) or exists (
    select 1 from public.operations o
     join public.event_orders e on e.operation_id = o.id
     where o.operation_type <> 'boleto'
  ) then
    raise exception 'FALLO: tipo de operación F inconsistente';
  end if;
end $$;

reset role;
select set_config('app.current_user_id', '', false);
select 'OK alojamiento_eventos_tests' as resultado;
