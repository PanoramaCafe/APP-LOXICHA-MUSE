-- Pruebas del Bloque H: horario semanal/emergencia, guardas por módulo
-- tabla por tabla, suscripciones push y respaldo/restauración con
-- aislamiento (migración 022). PostgreSQL local, NO producción.
-- Correr con scripts/test-sql.py.

delete from public.stores where slug like 'bloqueh-%';
delete from auth.users where email like '%@bloqueh.test.mx';

insert into auth.users (id, email) values
  ('a2200000-0000-4000-8000-000000000001', 'super@bloqueh.test.mx'),
  ('a2200000-0000-4000-8000-000000000002', 'owner-a@bloqueh.test.mx'),
  ('a2200000-0000-4000-8000-000000000003', 'owner-b@bloqueh.test.mx'),
  ('a2200000-0000-4000-8000-000000000004', 'staff-a@bloqueh.test.mx');
insert into public.platform_admins (user_id)
values ('a2200000-0000-4000-8000-000000000001')
on conflict do nothing;

-- Tienda A: plan con productos/ventas/caja/clientes/compras/gastos
-- (sin inventario, proveedores, personal, gastronomía ni agenda).
-- Tienda B: otra dueña, para aislamiento de respaldo.
insert into public.stores
  (id, slug, name, sector, municipality, timezone, is_active, is_public,
   is_open, accepts_public_requests)
values
  ('a2200000-0000-4000-8000-0000000000f1', 'bloqueh-a', 'Bloque H A',
   'cafeteria', 'San Agustín Loxicha', 'America/Mexico_City',
   true, true, true, true),
  ('a2200000-0000-4000-8000-0000000000f2', 'bloqueh-b', 'Bloque H B',
   'tienda', 'San Bartolomé Loxicha', 'America/Mexico_City',
   true, true, true, false);
insert into public.branches (id, store_id, name) values
  ('a2200000-0000-4000-8000-0000000000b1',
   'a2200000-0000-4000-8000-0000000000f1', 'Principal'),
  ('a2200000-0000-4000-8000-0000000000b2',
   'a2200000-0000-4000-8000-0000000000f2', 'Principal');
insert into public.store_members (store_id, user_id, role) values
  ('a2200000-0000-4000-8000-0000000000f1',
   'a2200000-0000-4000-8000-000000000002', 'owner'),
  ('a2200000-0000-4000-8000-0000000000f1',
   'a2200000-0000-4000-8000-000000000004', 'staff'),
  ('a2200000-0000-4000-8000-0000000000f2',
   'a2200000-0000-4000-8000-000000000003', 'owner');
insert into public.store_subscriptions
  (store_id, plan_id, status, current_period_start, current_period_end,
   modules_snapshot, snapshot_at)
values
  ('a2200000-0000-4000-8000-0000000000f1', 'basico', 'trial',
   now(), now() + interval '30 days',
   array['dashboard', 'productos', 'ventas', 'caja', 'clientes',
         'compras', 'gastos'], now()),
  ('a2200000-0000-4000-8000-0000000000f2', 'basico', 'trial',
   now(), now() + interval '30 days',
   array['dashboard', 'productos', 'ventas', 'caja', 'clientes',
         'compras', 'gastos'], now());

-- ---------------------------------------------------------------------------
-- Horario semanal: lunes 8–20, martes cerrado, viernes 18–02 (cruza
-- medianoche). 2026-12-28 es lunes; 18:00 UTC = 12:00 en México.
-- ---------------------------------------------------------------------------
update public.stores set opening_hours = '[
  {"weekday":1,"closed":false,"opens":"08:00","closes":"20:00"},
  {"weekday":2,"closed":true,"opens":"08:00","closes":"20:00"},
  {"weekday":5,"closed":false,"opens":"18:00","closes":"02:00"}
]'::jsonb
where id = 'a2200000-0000-4000-8000-0000000000f1';

do $$
declare
  v_a constant uuid := 'a2200000-0000-4000-8000-0000000000f1';
begin
  if not public.store_effectively_open(v_a, '2026-12-28T18:00:00Z') then
    raise exception 'FALLO: lunes mediodía debería estar abierto';
  end if;
  if public.store_effectively_open(v_a, '2026-12-28T13:00:00Z') then
    raise exception 'FALLO: lunes 7:00 México debería estar cerrado';
  end if;
  if public.store_effectively_open(v_a, '2026-12-29T18:00:00Z') then
    raise exception 'FALLO: martes cerrado debería estar cerrado';
  end if;
  -- Sábado 01:00 México (07:00 UTC): tramo del viernes que cruzó.
  if not public.store_effectively_open(v_a, '2027-01-02T07:00:00Z') then
    raise exception 'FALLO: madrugada del sábado debería seguir abierto';
  end if;
  -- La vista pública expone el efectivo + horario.
  if not exists (select 1 from public.marketplace_stores
                  where id = v_a and opening_hours is not null
                    and open_override = 'auto'
                    and timezone = 'America/Mexico_City') then
    raise exception 'FALLO: la vista no expone horario/zona/interruptor';
  end if;
end $$;

-- Emergencia prevalece; legado sin horario manda is_open.
update public.stores set open_override = 'cerrado'
where id = 'a2200000-0000-4000-8000-0000000000f1';
do $$
begin
  if public.store_effectively_open(
       'a2200000-0000-4000-8000-0000000000f1', '2026-12-28T18:00:00Z') then
    raise exception 'FALLO: emergencia cerrado no prevaleció';
  end if;
end $$;
update public.stores set open_override = 'abierto'
where id = 'a2200000-0000-4000-8000-0000000000f1';
do $$
begin
  if not public.store_effectively_open(
       'a2200000-0000-4000-8000-0000000000f1', '2026-12-29T18:00:00Z') then
    raise exception 'FALLO: emergencia abierto no prevaleció';
  end if;
end $$;
update public.stores set open_override = 'auto', opening_hours = null,
  is_open = false
where id = 'a2200000-0000-4000-8000-0000000000f1';
do $$
begin
  if public.store_effectively_open(
       'a2200000-0000-4000-8000-0000000000f1', '2026-12-28T18:00:00Z') then
    raise exception 'FALLO: legado is_open=false debería cerrar';
  end if;
end $$;
update public.stores set is_open = true,
  opening_hours = '[
    {"weekday":1,"closed":false,"opens":"08:00","closes":"20:00"},
    {"weekday":2,"closed":true,"opens":"08:00","closes":"20:00"}
  ]'::jsonb
where id = 'a2200000-0000-4000-8000-0000000000f1';

-- Horario inválido y zona inválida se rechazan en español.
do $$
begin
  begin
    update public.stores
       set opening_hours = '[{"weekday":9,"closed":false,"opens":"08:00","closes":"20:00"}]'::jsonb
     where id = 'a2200000-0000-4000-8000-0000000000f1';
    raise exception 'FALLO: horario con weekday 9 aceptado';
  exception when others then
    if sqlerrm not like '%horario%' then raise; end if;
  end;
  begin
    update public.stores set timezone = 'Marte/Olimpo'
     where id = 'a2200000-0000-4000-8000-0000000000f1';
    raise exception 'FALLO: zona horaria inválida aceptada';
  exception when others then
    if sqlerrm not like '%zona horaria%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Guardas por módulo: sin derecho se rechaza aunque haya permiso;
-- con derecho (o módulo compartido) pasa. Dueña A con todos los permisos
-- de rol, pero su snapshot no trae inventario/proveedores/agenda/etc.
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2200000-0000-4000-8000-0000000000f1';
  v_b1 constant uuid := 'a2200000-0000-4000-8000-0000000000b1';
  v_product uuid;
begin
  -- Con derecho: producto (productos) y cliente (clientes).
  insert into public.products (store_id, name, price)
  values (v_a, 'Café Bloque H', 40) returning id into v_product;
  insert into public.customers (store_id, name) values (v_a, 'Cliente H');
  -- Proveedor: sin proveedores pero CON compras (módulo compartido).
  insert into public.suppliers (store_id, name) values (v_a, 'Proveedor H');
  -- Ajuste de inventario vía RPC: sin inventario pero CON ventas/compras
  -- (módulo compartido) la guarda deja pasar el movimiento interno.
  perform public.adjust_inventory(v_a, v_b1, v_product, 5, 'Prueba H');

  -- Sin derecho: mesa y receta (gastronomía), servicio (agenda),
  -- unidad (alojamiento), evento (eventos), permiso individual (personal).
  begin
    insert into public.restaurant_tables (store_id, branch_id, name)
    values (v_a, v_b1, 'Mesa H');
    raise exception 'FALLO: mesa sin módulo gastronomía';
  exception when others then
    if sqlerrm not like '%Gastronomía%Planes y módulos%' then raise; end if;
  end;
  -- Agenda/alojamiento/eventos se escriben por RPC que ya exige módulo
  -- activado+con derecho; la guarda por tabla es la segunda barrera.
  begin
    perform public.save_appointment_service(
      v_a, null, 'Corte H', '', 30, 100, null, false, true, 0);
    raise exception 'FALLO: servicio sin módulo agenda';
  exception when others then
    if sqlerrm not like '%Agenda%no está activado%' then raise; end if;
  end;
  begin
    perform public.save_lodging_unit(
      v_a, v_b1, null, 'Cabaña H', '', 2, 500, 1, null, false, true, 0);
    raise exception 'FALLO: unidad sin módulo alojamiento';
  exception when others then
    if sqlerrm not like '%Alojamiento%no está activado%' then raise; end if;
  end;
  begin
    perform public.save_event(
      v_a, v_b1, null, 'Evento H', '', '', null, false, true, 0);
    raise exception 'FALLO: evento sin módulo eventos';
  exception when others then
    if sqlerrm not like '%Eventos%no está activado%' then raise; end if;
  end;
  begin
    insert into public.store_member_permissions
      (store_id, user_id, permission_key, effect)
    values (v_a, 'a2200000-0000-4000-8000-000000000004',
            'sales.write', 'grant');
    raise exception 'FALLO: permiso individual sin módulo personal';
  exception when others then
    if sqlerrm not like '%Personal%Planes y módulos%' then raise; end if;
  end;
  -- Actualizar catálogo sin derecho también se rechaza (crear_actualizar):
  -- se prueba con una mesa creada por la vía de plataforma (sin guarda).
  raise notice 'guardas por módulo OK';
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- Mesa creada por la vía de plataforma (marca de aprovisionamiento, como
-- en las RPC del superadministrador): actualizarla como dueña sin
-- gastronomía se rechaza; borrarla (limpieza) no exige módulo.
select set_config('app.bypass_subscription_guard', 'on', false);
insert into public.restaurant_tables (id, store_id, branch_id, name)
values ('a2200000-0000-4000-8000-0000000000c1',
        'a2200000-0000-4000-8000-0000000000f1',
        'a2200000-0000-4000-8000-0000000000b1', 'Mesa previa');
select set_config('app.bypass_subscription_guard', '', false);
set role authenticated;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000002', false);
do $$
begin
  begin
    update public.restaurant_tables set capacity = 6
     where id = 'a2200000-0000-4000-8000-0000000000c1';
    raise exception 'FALLO: actualizar mesa sin gastronomía';
  exception when others then
    if sqlerrm not like '%Gastronomía%' then raise; end if;
  end;
  delete from public.restaurant_tables
   where id = 'a2200000-0000-4000-8000-0000000000c1';
  if exists (select 1 from public.restaurant_tables
              where id = 'a2200000-0000-4000-8000-0000000000c1') then
    raise exception 'FALLO: borrar para limpiar debería permitirse';
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- Suspensión: ni con derecho se escribe (solo lectura), mensaje claro.
update public.store_subscriptions
   set current_period_start = now() - interval '60 days',
       current_period_end = now() - interval '30 days',
       grace_days_snapshot = 0
 where store_id = 'a2200000-0000-4000-8000-0000000000f1';
set role authenticated;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000002', false);
do $$
begin
  begin
    insert into public.products (store_id, name, price)
    values ('a2200000-0000-4000-8000-0000000000f1', 'Suspendido H', 10);
    raise exception 'FALLO: escritura en suspensión';
  exception when others then
    if sqlerrm not like '%solo lectura%' then raise; end if;
  end;
end $$;
reset role;
select set_config('app.current_user_id', '', false);
update public.store_subscriptions
   set current_period_start = now(),
       current_period_end = now() + interval '30 days',
       grace_days_snapshot = 7
 where store_id = 'a2200000-0000-4000-8000-0000000000f1';

-- ---------------------------------------------------------------------------
-- Push: registro propio, aislamiento y rechazo para tienda ajena.
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000002', false);
select public.register_push_subscription(
  'a2200000-0000-4000-8000-0000000000f1',
  'https://push.example.test/endpoint-a',
  '{"p256dh":"clave-publica","auth":"secreto"}'::jsonb, 'Teléfono de prueba');
do $$
begin
  begin
    perform public.register_push_subscription(
      'a2200000-0000-4000-8000-0000000000f2',
      'https://push.example.test/endpoint-ajeno', '{}'::jsonb, '');
    raise exception 'FALLO: push para tienda ajena';
  exception when others then
    if sqlerrm not like '%equipo del establecimiento%' then raise; end if;
  end;
  if (select count(*) from public.push_subscriptions) <> 1 then
    raise exception 'FALLO: la dueña debería ver solo su suscripción';
  end if;
end $$;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000003', false);
do $$
begin
  if (select count(*) from public.push_subscriptions) <> 0 then
    raise exception 'FALLO: otra usuaria ve suscripciones ajenas';
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- ---------------------------------------------------------------------------
-- Respaldo de establecimiento: exportar, restaurar fusionando, aislamiento.
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2200000-0000-4000-8000-0000000000f1';
  v_backup jsonb;
  v_counts jsonb;
begin
  v_backup := public.export_store_backup(v_a);
  if v_backup ->> 'format'
       <> 'app-restaurante-respaldo-establecimiento'
     or jsonb_array_length(v_backup -> 'products') < 1 then
    raise exception 'FALLO: respaldo sin formato/productos';
  end if;
  if v_backup::text like '%Cliente H%' then
    raise exception 'FALLO: el respaldo incluye clientes (no debe)';
  end if;
  -- Restaurar el mismo respaldo: fusiona sin duplicar el producto.
  v_counts := public.import_store_backup(v_a, v_backup);
  if (select count(*) from public.products
       where store_id = v_a and name = 'Café Bloque H') <> 1 then
    raise exception 'FALLO: restaurar duplicó el producto';
  end if;
  -- Archivo ajeno/incompatible se rechaza.
  begin
    perform public.import_store_backup(v_a,
      '{"format":"otro","version":1,"store":{"name":"X"}}'::jsonb);
    raise exception 'FALLO: respaldo incompatible aceptado';
  exception when others then
    if sqlerrm not like '%no es un respaldo%' then raise; end if;
  end;
  raise notice 'respaldo establecimiento OK %', v_counts;
end $$;
-- Otra dueña no exporta el negocio ajeno; el superadministrador tampoco.
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000003', false);
do $$
begin
  begin
    perform public.export_store_backup(
      'a2200000-0000-4000-8000-0000000000f1');
    raise exception 'FALLO: dueña B exportó negocio ajeno';
  exception when others then
    if sqlerrm not like '%equipo con permiso%' then raise; end if;
  end;
end $$;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000001', false);
do $$
declare
  v_platform jsonb;
begin
  begin
    perform public.export_store_backup(
      'a2200000-0000-4000-8000-0000000000f1');
    raise exception 'FALLO: superadmin exportó negocio ajeno';
  exception when others then
    if sqlerrm not like '%equipo con permiso%' then raise; end if;
  end;
  -- Plataforma: solo superadmin, sin datos de negocios.
  v_platform := public.export_platform_backup();
  if v_platform ->> 'format' <> 'app-restaurante-respaldo-plataforma'
     or jsonb_array_length(v_platform -> 'plans') < 1 then
    raise exception 'FALLO: respaldo de plataforma sin planes';
  end if;
  if v_platform::text like '%Bloque H A%' then
    raise exception 'FALLO: respaldo de plataforma expone un negocio';
  end if;
  perform public.import_platform_backup(v_platform);
end $$;
select set_config('app.current_user_id',
                  'a2200000-0000-4000-8000-000000000002', false);
do $$
begin
  begin
    perform public.export_platform_backup();
    raise exception 'FALLO: dueña exportó la plataforma';
  exception when others then
    if sqlerrm not like '%superadministrador%' then raise; end if;
  end;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- Auditoría de respaldo/push registrada.
do $$
begin
  if not exists (select 1 from public.audit_log
                  where action in ('respaldo.exportar', 'respaldo.restaurar')
                    and store_id = 'a2200000-0000-4000-8000-0000000000f1') then
    raise exception 'FALLO: sin auditoría de respaldo';
  end if;
  raise notice 'OK bloque H: horarios, guardas, push y respaldo';
end $$;
