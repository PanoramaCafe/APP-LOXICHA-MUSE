-- Pruebas del Bloque G: planes editables, límites en servidor, módulos
-- adicionales, cobros de suscripción, gracia/suspensión, grandfathering
-- y aislamiento (migración 021). PostgreSQL local, NO producción.
-- Correr con scripts/test-sql.py.

delete from public.stores where slug like 'planes-%';
delete from auth.users where email like '%@planes.test.mx';
delete from public.plans where id in ('prueba-g', 'mini-g');

insert into auth.users (id, email) values
  ('a2100000-0000-4000-8000-000000000001', 'super@planes.test.mx'),
  ('a2100000-0000-4000-8000-000000000002', 'owner-a@planes.test.mx'),
  ('a2100000-0000-4000-8000-000000000003', 'owner-b@planes.test.mx'),
  ('a2100000-0000-4000-8000-000000000005', 'owner-c@planes.test.mx');
insert into public.platform_admins (user_id)
values ('a2100000-0000-4000-8000-000000000001')
on conflict do nothing;

-- Superadministrador crea un plan de prueba con límites chicos.
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000001', false);
select public.platform_save_plan(
  'prueba-g', 'Plan Prueba G', 'Plan de prueba del Bloque G', 200,
  '{"branches":1,"users":2,"products":3,"operations_monthly":3}'::jsonb,
  15, 5, true, false,
  array['dashboard', 'productos', 'ventas', 'caja', 'clientes']);
select public.platform_save_plan(
  'mini-g', 'Plan Mini G', '', 100,
  '{"branches":1,"users":1,"products":2,"operations_monthly":1}'::jsonb,
  15, 5, true, false, array['dashboard', 'productos']);
reset role;
select set_config('app.current_user_id', '', false);

-- Tienda A en prueba con ese plan; gastronomía incluida en snapshot
-- (como nace un negocio de comida), agenda NO incluida.
insert into public.stores
  (id, slug, name, sector, municipality, is_active, is_public, is_open)
values
  ('a2100000-0000-4000-8000-0000000000f1', 'planes-a', 'Planes A',
   'restaurante', 'San Agustín Loxicha', true, true, true),
  ('a2100000-0000-4000-8000-0000000000f2', 'planes-b', 'Planes B',
   'tienda', 'San Agustín Loxicha', true, true, true);
insert into public.branches (id, store_id, name) values
  ('a2100000-0000-4000-8000-0000000000b1',
   'a2100000-0000-4000-8000-0000000000f1', 'Principal'),
  ('a2100000-0000-4000-8000-0000000000b2',
   'a2100000-0000-4000-8000-0000000000f2', 'Principal');
insert into public.store_members (store_id, user_id, role) values
  ('a2100000-0000-4000-8000-0000000000f1',
   'a2100000-0000-4000-8000-000000000002', 'owner'),
  ('a2100000-0000-4000-8000-0000000000f2',
   'a2100000-0000-4000-8000-000000000003', 'owner');
insert into public.store_modules (store_id, module_key, contracted, activated)
values
  ('a2100000-0000-4000-8000-0000000000f1', 'dashboard', false, true),
  ('a2100000-0000-4000-8000-0000000000f1', 'productos', false, true),
  ('a2100000-0000-4000-8000-0000000000f1', 'gastronomia', false, true),
  ('a2100000-0000-4000-8000-0000000000f2', 'dashboard', false, true),
  ('a2100000-0000-4000-8000-0000000000f2', 'productos', false, true);
insert into public.store_subscriptions
  (store_id, plan_id, status, current_period_start, current_period_end,
   modules_snapshot, snapshot_at)
values
  ('a2100000-0000-4000-8000-0000000000f1', 'prueba-g', 'trial',
   now(), now() + interval '15 days',
   array['dashboard', 'productos', 'ventas', 'caja', 'clientes',
         'gastronomia'], now()),
  ('a2100000-0000-4000-8000-0000000000f2', 'basico', 'trial',
   now(), now() + interval '30 days', null, null);

-- ---------------------------------------------------------------------------
-- No-superadministrador rechazado en precios, cobros y adicionales
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
begin
  begin
    perform public.platform_save_plan('x-plan', 'X', '', 1, '{}'::jsonb,
                                      0, 0, true, false, '{}');
    raise exception 'FALLO: owner editó un plan';
  exception when others then
    if sqlerrm not like '%superadministrador%' then raise; end if;
  end;
  begin
    perform public.platform_record_subscription_payment(
      v_a, 200, 'efectivo', current_date, 1, '', false);
    raise exception 'FALLO: owner registró un pago de suscripción';
  exception when others then
    if sqlerrm not like '%superadministrador%' then raise; end if;
  end;
  begin
    perform public.platform_set_store_addon(v_a, 'agenda', true, '');
    raise exception 'FALLO: owner contrató un adicional';
  exception when others then
    if sqlerrm not like '%superadministrador%' then raise; end if;
  end;
  begin
    perform public.platform_list_subscriptions();
    raise exception 'FALLO: owner listó suscripciones de la plataforma';
  exception when others then
    if sqlerrm not like '%superadministrador%' then raise; end if;
  end;
  -- Escritura directa de precios por tabla: cerrada.
  begin
    update public.plans set price_monthly_mxn = 1 where id = 'prueba-g';
    if (select price_monthly_mxn from public.plans
         where id = 'prueba-g') = 1 then
      raise exception 'FALLO: owner cambió el precio por tabla';
    end if;
  exception when insufficient_privilege then
    null; -- sin privilegio de escritura: correcto
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Límites aplicados en servidor (sucursales, productos, usuarios,
-- operaciones del mes) con mensajes en español accionables
-- ---------------------------------------------------------------------------
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
  v_b1 constant uuid := 'a2100000-0000-4000-8000-0000000000b1';
  i integer;
begin
  begin
    insert into public.branches (store_id, name) values (v_a, 'Segunda');
    raise exception 'FALLO: segunda sucursal sobre el límite';
  exception when others then
    if sqlerrm not like '%límite de tu plan%sucursales%' then raise; end if;
  end;

  for i in 1..3 loop
    insert into public.products (store_id, name, price)
    values (v_a, 'Producto G ' || i, 10);
  end loop;
  begin
    insert into public.products (store_id, name, price)
    values (v_a, 'Producto G 4', 10);
    raise exception 'FALLO: cuarto producto sobre el límite';
  exception when others then
    if sqlerrm not like '%límite de tu plan%productos%' then raise; end if;
  end;

  -- Usuarios: 1 miembro + 1 invitación pendiente = límite 2.
  perform public.create_store_invitation(
    v_a, 'equipo1@planes.test.mx', 'staff', '{}', null, 7);
  begin
    perform public.create_store_invitation(
      v_a, 'equipo2@planes.test.mx', 'staff', '{}', null, 7);
    raise exception 'FALLO: invitación sobre el límite de usuarios';
  exception when others then
    if sqlerrm not like '%límite de tu plan%usuarios%' then raise; end if;
  end;

  for i in 1..3 loop
    insert into public.operations (store_id, branch_id, customer_name)
    values (v_a, v_b1, 'Operación G ' || i);
  end loop;
  begin
    insert into public.operations (store_id, branch_id, customer_name)
    values (v_a, v_b1, 'Operación G 4');
    raise exception 'FALLO: cuarta operación del mes sobre el límite';
  exception when others then
    if sqlerrm not like '%límite de tu plan%operaciones%' then raise; end if;
  end;

  -- Módulo no contratado: activar agenda sin contratarla se rechaza.
  begin
    insert into public.store_modules
      (store_id, module_key, contracted, activated)
    values (v_a, 'agenda', false, true);
    raise exception 'FALLO: activó agenda sin contratarla';
  exception when others then
    if sqlerrm not like '%no está incluido en tu plan%' then raise; end if;
  end;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- ---------------------------------------------------------------------------
-- Solicitud de ampliación del negocio + vista propia de suscripción
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
  v_mine jsonb;
  v_req jsonb;
begin
  v_mine := public.get_my_subscription(v_a);
  if v_mine ->> 'state' <> 'prueba'
     or (v_mine -> 'usage' ->> 'products')::integer <> 3
     or (v_mine -> 'subscription' ->> 'price_monthly_mxn')::numeric <> 200
  then
    raise exception 'FALLO: vista de suscripción del negocio: %', v_mine;
  end if;
  v_req := public.request_subscription_change(
    v_a, 'modulo_adicional', null, 'agenda', 'Quiero citas en línea');
  if v_req ->> 'status' <> 'pendiente' then
    raise exception 'FALLO: solicitud de módulo no quedó pendiente';
  end if;
end $$;
-- Owner B no ve la suscripción ni los pagos/solicitudes de A.
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000003', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
begin
  begin
    perform public.get_my_subscription(v_a);
    raise exception 'FALLO: owner B vio la suscripción de A';
  exception when others then
    if sqlerrm not like '%Sin acceso%' then raise; end if;
  end;
  if exists (select 1 from public.subscription_requests
              where store_id = v_a)
     or exists (select 1 from public.subscription_payments
                 where store_id = v_a) then
    raise exception 'FALLO: owner B ve pagos/solicitudes de A por tabla';
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- ---------------------------------------------------------------------------
-- Adicional contratado por la plataforma: agenda usable; al retirarlo,
-- deja de ser usable. Incluido/no vendible se rechaza cobrarlo.
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000001', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
  v_req_id uuid;
begin
  select id into v_req_id from public.subscription_requests
   where store_id = v_a and status = 'pendiente' limit 1;
  perform public.platform_resolve_subscription_request(
    v_req_id, 'atendida', 'Se contrata agenda como adicional.');
  begin
    perform public.platform_set_store_addon(v_a, 'productos', true, '');
    raise exception 'FALLO: cobró como adicional un módulo incluido';
  exception when others then
    if sqlerrm not like '%ya está incluido%' then raise; end if;
  end;
  begin
    perform public.platform_set_store_addon(v_a, 'dashboard', true, '');
    raise exception 'FALLO: vendió dashboard como adicional';
  exception when others then
    if sqlerrm not like '%ya está incluido%'
       and sqlerrm not like '%no se vende como adicional%' then raise;
    end if;
  end;
  perform public.platform_set_store_addon(v_a, 'agenda', true, 'Prueba G');
end $$;
reset role;
select set_config('app.current_user_id', '', false);
do $$
begin
  if not exists (select 1 from public.store_modules
                  where store_id = 'a2100000-0000-4000-8000-0000000000f1'
                    and module_key = 'agenda'
                    and contracted and activated
                    and addon_price_snapshot = 149) then
    raise exception 'FALLO: agenda no quedó contratada con snapshot';
  end if;
end $$;

-- Con agenda contratada, el negocio crea un servicio (libera un producto
-- para no chocar con el límite de productos/servicios).
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
begin
  update public.products set is_active = false
   where store_id = v_a and name = 'Producto G 3';
  perform public.save_appointment_service(
    v_a, null, 'Corte G', '', 30, 100, null, true, true, 0);
  if not public.store_module_activated(v_a, 'agenda') then
    raise exception 'FALLO: agenda contratada no está usable';
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000001', false);
select public.platform_set_store_addon(
  'a2100000-0000-4000-8000-0000000000f1', 'agenda', false, 'Fin de prueba');
reset role;
select set_config('app.current_user_id', '', false);

set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
begin
  if public.store_module_activated(v_a, 'agenda') then
    raise exception 'FALLO: agenda sigue usable tras retirar el adicional';
  end if;
  begin
    perform public.save_appointment_service(
      v_a, null, 'Barba G', '', 30, 80, null, true, true, 0);
    raise exception 'FALLO: creó servicio sin módulo agenda';
  exception when others then
    if sqlerrm not like '%Agenda%' then raise; end if;
  end;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- ---------------------------------------------------------------------------
-- Editar el plan no rompe la suscripción (snapshot); cobrar convierte la
-- prueba y renueva condiciones con confirmación por módulos en riesgo
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000001', false);
select public.platform_save_plan(
  'prueba-g', 'Plan Prueba G', 'Precio nuevo', 250,
  '{"branches":2,"users":5,"products":10,"operations_monthly":100}'::jsonb,
  15, 5, true, false,
  array['dashboard', 'productos', 'ventas', 'caja', 'clientes']);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
  v_sub public.store_subscriptions%rowtype;
  v_pay jsonb;
  v_trial_end timestamptz;
begin
  select * into v_sub from public.store_subscriptions
   where store_id = v_a and status = 'trial';
  if v_sub.price_monthly_snapshot <> 200
     or (v_sub.limits_snapshot ->> 'products')::integer <> 3 then
    raise exception 'FALLO: editar el plan cambió el snapshot contratado';
  end if;
  v_trial_end := v_sub.current_period_end;

  -- Gastronomía estaba incluida en el snapshot y el plan ya no la
  -- incluye: renovar sin confirmar se rechaza explicándolo.
  begin
    perform public.platform_record_subscription_payment(
      v_a, 250, 'efectivo', current_date, 1, '', false);
    raise exception 'FALLO: renovó sin confirmar módulos en riesgo';
  exception when others then
    if sqlerrm not like '%dejarían de estar incluidos%Gastronomía%'
    then raise; end if;
  end;

  v_pay := public.platform_record_subscription_payment(
    v_a, 250, 'efectivo', current_date, 1, 'Primer mes', true);
  if v_pay ->> 'folio' not like 'SUS-%'
     or v_pay ->> 'state' <> 'vigente'
     or (v_pay ->> 'refreshed_conditions')::boolean is not true
     or (v_pay ->> 'expected_amount_mxn')::numeric <> 250
     or (v_pay ->> 'period_end')::timestamptz
        <> v_trial_end + interval '1 month' then
    raise exception 'FALLO: pago no extendió/renovó como se espera: %', v_pay;
  end if;
  select * into v_sub from public.store_subscriptions
   where store_id = v_a and status = 'active';
  if v_sub.price_monthly_snapshot <> 250
     or (v_sub.limits_snapshot ->> 'products')::integer <> 10
     or 'gastronomia' = any (v_sub.modules_snapshot) then
    raise exception 'FALLO: la renovación no aplicó condiciones actuales';
  end if;
end $$;

-- Pago por adelantado: extiende y conserva condiciones aunque el plan
-- vuelva a cambiar de precio.
select public.platform_save_plan(
  'prueba-g', 'Plan Prueba G', 'Precio nuevo', 300,
  '{"branches":2,"users":5,"products":10,"operations_monthly":100}'::jsonb,
  15, 5, true, false,
  array['dashboard', 'productos', 'ventas', 'caja', 'clientes']);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
  v_before timestamptz;
  v_pay jsonb;
begin
  select current_period_end into v_before
    from public.store_subscriptions
   where store_id = v_a and status = 'active';
  v_pay := public.platform_record_subscription_payment(
    v_a, 250, 'transferencia', current_date, 1, 'Adelantado', false);
  if (v_pay ->> 'refreshed_conditions')::boolean is not false
     or (v_pay ->> 'period_end')::timestamptz
        <> v_before + interval '1 month'
     or (select price_monthly_snapshot from public.store_subscriptions
          where store_id = v_a and status = 'active') <> 250 then
    raise exception 'FALLO: pago adelantado no conservó condiciones: %',
      v_pay;
  end if;
  -- Ingresos del mes e historial visibles para la plataforma.
  if jsonb_array_length(
       public.platform_list_subscription_payments(v_a, 10)) <> 2 then
    raise exception 'FALLO: historial de pagos de A no trae 2 pagos';
  end if;
  if not exists (
    select 1
      from jsonb_array_elements(
             public.platform_billing_overview() -> 'income_by_month') m
     where (m ->> 'total_mxn')::numeric >= 500) then
    raise exception 'FALLO: ingresos de suscripción del mes no cuadran';
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- El negocio ve su historial; el otro negocio no ve pagos ajenos.
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
  v_mine jsonb := public.get_my_subscription(v_a);
begin
  if jsonb_array_length(v_mine -> 'payments') <> 2
     or v_mine ->> 'state' <> 'vigente' then
    raise exception 'FALLO: el negocio no ve su historial de pagos';
  end if;
end $$;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000003', false);
do $$
begin
  if exists (select 1 from public.subscription_payments
              where store_id = 'a2100000-0000-4000-8000-0000000000f1') then
    raise exception 'FALLO: owner B ve pagos de A';
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- ---------------------------------------------------------------------------
-- Gracia: opera con aviso. Suspensión: solo lectura + tienda pública
-- oculta + pedido en línea rechazado neutro. Pago reactiva todo.
-- ---------------------------------------------------------------------------
update public.store_subscriptions
   set current_period_start = now() - interval '32 days',
       current_period_end = now() - interval '2 days'
 where store_id = 'a2100000-0000-4000-8000-0000000000f1'
   and status = 'active';
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
begin
  if public.store_subscription_state(v_a) <> 'gracia' then
    raise exception 'FALLO: no entró en periodo de gracia';
  end if;
  insert into public.products (store_id, name, price)
  values (v_a, 'Producto en gracia', 10);
end $$;
reset role;
select set_config('app.current_user_id', '', false);

update public.store_subscriptions
   set current_period_start = now() - interval '40 days',
       current_period_end = now() - interval '10 days'
 where store_id = 'a2100000-0000-4000-8000-0000000000f1'
   and status = 'active';
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
begin
  if public.store_subscription_state(v_a) <> 'suspendida' then
    raise exception 'FALLO: no se suspendió tras la gracia';
  end if;
  begin
    insert into public.products (store_id, name, price)
    values (v_a, 'Producto suspendido', 10);
    raise exception 'FALLO: escribió en suspensión';
  exception when others then
    if sqlerrm not like '%solo lectura%' then raise; end if;
  end;
  begin
    update public.products set price = 99
     where store_id = v_a and name = 'Producto G 1';
    raise exception 'FALLO: editó en suspensión';
  exception when others then
    if sqlerrm not like '%solo lectura%' then raise; end if;
  end;
  -- Leer sí puede (solo lectura, sin borrar datos).
  if (select count(*) from public.products where store_id = v_a) < 3 then
    raise exception 'FALLO: en suspensión no puede ni leer su catálogo';
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);

-- Tienda pública oculta para anon y pedido en línea rechazado neutro.
set role anon;
do $$
begin
  if exists (select 1 from public.marketplace_stores
              where slug = 'planes-a')
     or exists (select 1 from public.marketplace_products
                 where store_id = 'a2100000-0000-4000-8000-0000000000f1')
  then
    raise exception 'FALLO: tienda suspendida sigue pública';
  end if;
end $$;
reset role;
do $$
begin
  begin
    insert into public.operations (store_id, branch_id, customer_name)
    values ('a2100000-0000-4000-8000-0000000000f1',
            'a2100000-0000-4000-8000-0000000000b1', 'Pedido en línea');
    raise exception 'FALLO: pedido en línea en tienda suspendida';
  exception when others then
    if sqlerrm not like '%no está recibiendo pedidos%' then raise; end if;
  end;
end $$;

-- Pagar reactiva: periodo desde el día del pago, condiciones actuales.
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000001', false);
do $$
declare
  v_a constant uuid := 'a2100000-0000-4000-8000-0000000000f1';
  v_pay jsonb;
begin
  v_pay := public.platform_record_subscription_payment(
    v_a, 300, 'efectivo', current_date, 1, 'Regulariza', false);
  if v_pay ->> 'state' <> 'vigente'
     or (select price_monthly_snapshot from public.store_subscriptions
          where store_id = v_a and status = 'active') <> 300 then
    raise exception 'FALLO: el pago no reactivó con precio actual: %', v_pay;
  end if;
end $$;
reset role;
select set_config('app.current_user_id', '', false);
set role authenticated;
select set_config('app.current_user_id',
                  'a2100000-0000-4000-8000-000000000002', false);
insert into public.products (store_id, name, price)
values ('a2100000-0000-4000-8000-0000000000f1', 'Producto reactivado', 10);
reset role;
select set_config('app.current_user_id', '', false);
set role anon;
do $$
begin
  if not exists (select 1 from public.marketplace_stores
                  where slug = 'planes-a') then
    raise exception 'FALLO: tienda reactivada no volvió al marketplace';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Grandfathering: tienda legada vencida y sobre el límite, y tienda sin
-- suscripción, quedan vigentes con límites >= uso y módulos incluidos
-- ---------------------------------------------------------------------------
insert into public.stores (id, slug, name, sector, is_active, is_public)
values
  ('a2100000-0000-4000-8000-0000000000f3', 'planes-c', 'Planes C legado',
   'restaurante', true, true),
  ('a2100000-0000-4000-8000-0000000000f4', 'planes-d', 'Planes D sin sub',
   'tienda', true, false);
insert into public.branches (store_id, name) values
  ('a2100000-0000-4000-8000-0000000000f3', 'Principal'),
  ('a2100000-0000-4000-8000-0000000000f4', 'Principal');
insert into public.store_members (store_id, user_id, role) values
  ('a2100000-0000-4000-8000-0000000000f3',
   'a2100000-0000-4000-8000-000000000005', 'owner');
insert into public.products (store_id, name, price)
select 'a2100000-0000-4000-8000-0000000000f3', 'Legado ' || i, 10
  from generate_series(1, 5) i;
insert into public.store_modules (store_id, module_key, contracted, activated)
values ('a2100000-0000-4000-8000-0000000000f3', 'gastronomia', true, true);
insert into public.store_subscriptions
  (store_id, plan_id, status, current_period_start, current_period_end)
values ('a2100000-0000-4000-8000-0000000000f3', 'mini-g', 'trial',
        now() - interval '60 days', now() - interval '30 days');
-- Simula la fila anterior a la migración 021 (sin snapshot).
update public.store_subscriptions set
  plan_name_snapshot = null, price_monthly_snapshot = null,
  limits_snapshot = null, modules_snapshot = null,
  grace_days_snapshot = null, snapshot_at = null
 where store_id = 'a2100000-0000-4000-8000-0000000000f3';

select public.apply_subscription_grandfathering();

do $$
declare
  v_c constant uuid := 'a2100000-0000-4000-8000-0000000000f3';
  v_d constant uuid := 'a2100000-0000-4000-8000-0000000000f4';
  v_sub public.store_subscriptions%rowtype;
begin
  select * into v_sub from public.store_subscriptions
   where store_id = v_c and status in ('trial', 'active', 'past_due');
  if v_sub.current_period_end < now() + interval '29 days'
     or (v_sub.limits_snapshot ->> 'products')::integer < 5
     or not ('gastronomia' = any (v_sub.modules_snapshot)) then
    raise exception 'FALLO: grandfathering C incompleto: %', v_sub;
  end if;
  if exists (select 1 from public.store_modules
              where store_id = v_c and module_key = 'gastronomia'
                and contracted) then
    raise exception 'FALLO: módulo de giro legado quedó como adicional cobrado';
  end if;
  if public.store_subscription_state(v_c) not in ('prueba', 'vigente') then
    raise exception 'FALLO: tienda legada quedó bloqueada';
  end if;
  select * into v_sub from public.store_subscriptions
   where store_id = v_d and status in ('trial', 'active', 'past_due');
  if v_sub.id is null
     or v_sub.current_period_end < now() + interval '29 days'
     or public.store_subscription_state(v_d) <> 'vigente' then
    raise exception 'FALLO: tienda sin suscripción no recibió grandfathering';
  end if;
end $$;

-- Auditoría de cada cambio comercial.
do $$
begin
  if not exists (select 1 from public.audit_log
                  where action = 'platform_plan_update')
     or not exists (select 1 from public.audit_log
                     where action = 'platform_subscription_payment')
     or not exists (select 1 from public.audit_log
                     where action = 'platform_addon_contract')
     or not exists (select 1 from public.audit_log
                     where action = 'subscription_request_create')
     or not exists (select 1 from public.audit_log
                     where action = 'subscription_grandfathering') then
    raise exception 'FALLO: falta auditoría de cambios de suscripción';
  end if;
end $$;

select 'OK planes_limites_cobros_tests' as resultado;
