-- Pruebas negativas de la auditoría integral de seguridad (migración
-- 026, 30-dic-2026). PostgreSQL local, NO producción. Cada ataque debe
-- fallar; si alguno pasa, la prueba truena. Correr con scripts/test-sql.py.

insert into auth.users (id, email) values
  ('a2600000-0000-4000-8000-000000000001', 'owner-auditoria@test.mx'),
  ('a2600000-0000-4000-8000-000000000002', 'staff-auditoria@test.mx'),
  ('a2600000-0000-4000-8000-000000000003', 'externo-auditoria@test.mx')
on conflict (id) do nothing;
insert into public.platform_admins (user_id)
values ('a2600000-0000-4000-8000-000000000001')
on conflict (user_id) do nothing;

set role authenticated;
select set_config('app.current_user_id',
                  'a2600000-0000-4000-8000-000000000001', false);
select public.create_store_with_owner(
  'Auditoría Seguridad A', 'auditoria-seguridad-a') as store_a \gset
select public.create_store_with_owner(
  'Auditoría Seguridad B', 'auditoria-seguridad-b') as store_b \gset
select id as branch_a from public.branches
 where store_id = :'store_a' limit 1 \gset
insert into public.store_members (store_id, user_id, role)
values (:'store_a', 'a2600000-0000-4000-8000-000000000002', 'staff')
on conflict (store_id, user_id) do nothing;
insert into public.products (store_id, name, price)
values (:'store_a', 'Producto auditoría', 100)
returning id as product_a \gset
reset role;

-- Operación pagada y sesión de caja sembradas como sistema (postgres).
insert into public.operations
  (store_id, branch_id, channel, status, payment_status, subtotal, total,
   folio, customer_phone, public_tracking_code)
values (:'store_a', :'branch_a', 'marketplace', 'confirmada', 'pagada',
        100, 100, 'AUD-1', '9510000099', gen_random_uuid())
returning id as op_a \gset
insert into public.cash_sessions (store_id, branch_id, opened_by, opening_amount)
values (:'store_a', :'branch_a',
        'a2600000-0000-4000-8000-000000000001', 500)
returning id as cash_a \gset

-- 1) Superficie: anon/authenticated ya no ejecutan el estado de
--    suscripción; anon sigue leyendo el marketplace público.
do $$
begin
  if has_function_privilege('anon',
       'public.store_subscription_state(uuid,timestamptz)'::regprocedure,
       'execute') then
    raise exception 'FALLO: store_subscription_state expuesto a anon';
  end if;
  if exists (select 1 from pg_policy
              where polrelid = 'public.payments'::regclass
                and polcmd = 'a') then
    raise exception 'FALLO: payments sigue aceptando insert directo';
  end if;
  if has_table_privilege('anon', 'public.public_lookup_attempts', 'select')
     or has_table_privilege('authenticated',
          'public.public_lookup_attempts', 'select') then
    raise exception 'FALLO: public_lookup_attempts legible por API';
  end if;
end $$;
set role anon;
select count(*) >= 0 as anon_lee_marketplace
  from public.marketplace_stores \gset
reset role;

-- 2) Escritura directa del dueño: dinero/identidad inmutables, no
--    marcar pagada a mano; el reembolso del panel sí sigue.
set role authenticated;
select set_config('app.current_user_id',
                  'a2600000-0000-4000-8000-000000000001', false);
do $$
declare v_op uuid := (select id from public.operations
                        where folio = 'AUD-1');
begin
  begin
    update public.operations set total = 1 where id = v_op;
    raise exception 'FALLO: total alterado por API directa';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    update public.operations set folio = 'AUD-HACK' where id = v_op;
    raise exception 'FALLO: folio alterado por API directa';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    update public.operations
       set public_tracking_code = gen_random_uuid() where id = v_op;
    raise exception 'FALLO: código de seguimiento alterado';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    update public.operations set customer_phone = '9511111111'
     where id = v_op;
    raise exception 'FALLO: teléfono del cliente alterado';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  -- Reembolso legítimo del panel (pagada → reembolsada) y de vuelta no.
  update public.operations set payment_status = 'reembolsada'
   where id = v_op;
  begin
    update public.operations set payment_status = 'pagada' where id = v_op;
    raise exception 'FALLO: marcada pagada sin pago registrado';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
end $$;

-- 3) Insert directo: nada nace finalizado/pagado, nada en canal
--    público, nada a nombre de otro; el alta manual legítima sí.
do $$
declare
  v_store uuid := (select id from public.stores
                    where slug = 'auditoria-seguridad-a');
  v_branch uuid := (select id from public.branches
                     where store_id = v_store limit 1);
begin
  begin
    insert into public.operations
      (store_id, branch_id, channel, status, payment_status, subtotal,
       total, created_by)
    values (v_store, v_branch, 'mostrador', 'finalizada', 'pagada',
            100, 100, auth.uid());
    raise exception 'FALLO: operación insertada ya pagada';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.operations
      (store_id, branch_id, channel, subtotal, total, created_by)
    values (v_store, v_branch, 'marketplace', 100, 100, auth.uid());
    raise exception 'FALLO: pedido público insertado directo';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.operations
      (store_id, branch_id, channel, subtotal, total, created_by)
    values (v_store, v_branch, 'mostrador', 100, 100,
            'a2600000-0000-4000-8000-000000000002');
    raise exception 'FALLO: created_by falsificado';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.operations
      (store_id, branch_id, channel, subtotal, total, created_by)
    values (v_store, v_branch, 'mostrador', 100, 1, auth.uid());
    raise exception 'FALLO: montos que no cuadran aceptados';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  insert into public.operations
    (store_id, branch_id, channel, subtotal, total, created_by)
  values (v_store, v_branch, 'mostrador', 100, 100, auth.uid());
end $$;

-- 4) Pagos y caja directos.
do $$
declare
  v_store uuid := (select id from public.stores
                    where slug = 'auditoria-seguridad-a');
  v_branch uuid := (select id from public.branches
                     where store_id = v_store limit 1);
  v_op uuid := (select id from public.operations where folio = 'AUD-1');
  v_cash uuid := (select id from public.cash_sessions
                   where store_id = v_store and status = 'abierta'
                   limit 1);
  v_audit integer;
begin
  begin
    insert into public.payments (store_id, operation_id, method, amount)
    values (v_store, v_op, 'efectivo', 100);
    raise exception 'FALLO: pago insertado directo';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    update public.cash_sessions set status = 'cerrada',
      closed_at = now(), counted_amount = 0 where id = v_cash;
    raise exception 'FALLO: caja cerrada directo';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    delete from public.cash_sessions where id = v_cash;
    raise exception 'FALLO: sesión de caja borrada directo';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.cash_movements
      (store_id, session_id, movement_type, amount, created_by)
    values (v_store, v_cash, 'venta_efectivo', 100, auth.uid());
    raise exception 'FALLO: movimiento de venta falsificado';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.cash_movements
      (store_id, session_id, movement_type, amount, created_by)
    values (v_store, v_cash, 'salida', 100,
            'a2600000-0000-4000-8000-000000000002');
    raise exception 'FALLO: movimiento a nombre de otro';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  -- Movimiento manual legítimo: entra y queda auditado.
  insert into public.cash_movements
    (store_id, session_id, movement_type, amount, reason, created_by)
  values (v_store, v_cash, 'entrada', 50, 'Fondo auditoría', auth.uid());
  select count(*) into v_audit from public.audit_log
   where store_id = v_store and entity_type = 'cash_movements';
  if v_audit < 1 then
    raise exception 'FALLO: movimiento de caja sin auditoría';
  end if;
  begin
    insert into public.cash_sessions
      (store_id, branch_id, opened_by, opening_amount, status, closed_at)
    values (v_store, v_branch, auth.uid(), 0, 'cerrada', now());
    raise exception 'FALLO: sesión nacida cerrada';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
end $$;

-- 5) Tienda: slug e is_active no se tocan por tabla; el nombre sí.
do $$
declare v_store uuid := (select id from public.stores
                           where slug = 'auditoria-seguridad-a');
begin
  begin
    update public.stores set slug = 'auditoria-hack' where id = v_store;
    raise exception 'FALLO: slug cambiado directo';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    update public.stores set is_active = false where id = v_store;
    raise exception 'FALLO: tienda desactivada directo';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  update public.stores set name = 'Auditoría Seguridad A'
   where id = v_store;
end $$;

-- 6) Fotos: esquemas peligrosos fuera, https y data:image dentro.
do $$
declare v_store uuid := (select id from public.stores
                           where slug = 'auditoria-seguridad-a');
begin
  begin
    insert into public.products (store_id, name, price, image_url)
    values (v_store, 'XSS', 10, 'javascript:alert(1)');
    raise exception 'FALLO: image_url javascript: aceptada';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.products (store_id, name, price, image_url)
    values (v_store, 'HTTP', 10, 'http://ejemplo.mx/foto.jpg');
    raise exception 'FALLO: image_url http: aceptada';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.products (store_id, name, price, image_url)
    values (v_store, 'DataHTML', 10, 'data:text/html;base64,PHNjcmlwdD4=');
    raise exception 'FALLO: image_url data:text/html aceptada';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  insert into public.products (store_id, name, price, image_url)
  values (v_store, 'Foto https', 10, 'https://ejemplo.mx/foto.jpg');
end $$;
reset role;

-- 7) Cruce de negocios: el externo no ve ni toca la tienda A.
set role authenticated;
select set_config('app.current_user_id',
                  'a2600000-0000-4000-8000-000000000003', false);
do $$
declare v_rows integer;
begin
  if exists (select 1 from public.products
              where store_id = (select id from public.stores
                                 where slug = 'auditoria-seguridad-a')) then
    raise exception 'FALLO: externo ve productos ajenos';
  end if;
  begin
    perform public.store_subscription_state(
      (select id from public.stores
        where slug = 'auditoria-seguridad-a'));
    raise exception 'FALLO: externo leyó estado de suscripción ajeno';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  update public.stores set name = 'Hackeada'
   where slug = 'auditoria-seguridad-a';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'FALLO: externo modificó tienda ajena';
  end if;
end $$;
reset role;

-- 8) Antiabuso global: 9 solicitudes públicas del mismo teléfono
--    rotando canal/tienda pasan; la décima en 15 minutos no.
insert into public.operations
  (store_id, branch_id, channel, customer_phone, status)
select s.id, b.id,
       (array['marketplace', 'agenda_en_linea', 'alojamiento_en_linea',
              'eventos_en_linea'])[1 + (g % 4)],
       '9519998877', 'solicitada'
  from generate_series(1, 9) g
  join public.stores s
    on s.slug = case when g % 2 = 0 then 'auditoria-seguridad-a'
                     else 'auditoria-seguridad-b' end
  join public.branches b on b.store_id = s.id;
do $$
begin
  begin
    insert into public.operations
      (store_id, branch_id, channel, customer_phone, status)
    select s.id, b.id, 'marketplace', '9519998877', 'solicitada'
      from public.stores s join public.branches b on b.store_id = s.id
     where s.slug = 'auditoria-seguridad-a' limit 1;
    raise exception 'FALLO: décima solicitud pública del teléfono pasó';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
    if sqlerrm not like '%varias solicitudes recientes%' then raise; end if;
  end;
end $$;

-- 9) Llave de idempotencia corta en canal público: fuera.
do $$
begin
  begin
    insert into public.operations
      (store_id, branch_id, channel, customer_phone, status,
       idempotency_key)
    select s.id, b.id, 'marketplace', '9519998866', 'solicitada', 'corta-1'
      from public.stores s join public.branches b on b.store_id = s.id
     where s.slug = 'auditoria-seguridad-a' limit 1;
    raise exception 'FALLO: llave de idempotencia corta aceptada';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
end $$;

-- 10) Folio de 12 hex + enumeración limitada por correo.
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_result jsonb;
  v_folio text;
  i integer;
begin
  v_result := public.submit_business_registration(
    'Negocio Auditoría', 'restaurante', 'San Agustín Loxicha', null,
    'Persona Auditoría', '9517776655', 'auditoria-folio@test.mx', '',
    false, false, 'auditoria-folio-clave-1', '');
  v_folio := v_result ->> 'folio';
  if v_folio !~ '^NEG-[0-9A-F]{12}$' then
    raise exception 'FALLO: folio nuevo no es de 12 hex: %', v_folio;
  end if;
  v_result := public.get_business_registration_status(
    v_folio, 'auditoria-folio@test.mx');
  if (v_result ->> 'found') <> 'true' then
    raise exception 'FALLO: consulta legítima de estado rechazada';
  end if;
  for i in 1..9 loop
    v_result := public.get_business_registration_status(
      'NEG-00000000000' || i, 'auditoria-folio@test.mx');
    if (v_result ->> 'found') <> 'false'
       or v_result ? 'business_name' then
      raise exception 'FALLO: folio inventado aceptado o expone datos';
    end if;
  end loop;
  v_result := public.get_business_registration_status(
    v_folio, 'auditoria-folio@test.mx');
  if (v_result ->> 'rate_limited') <> 'true' then
    raise exception 'FALLO: enumeración sin límite de intentos: %',
      v_result;
  end if;
end $$;
reset role;

-- 11) Suspensión: solo lectura también en integraciones/permisos.
update public.store_subscriptions
   set current_period_start = now() - interval '60 days',
       current_period_end = now() - interval '30 days'
 where store_id = :'store_a';
set role authenticated;
select set_config('app.current_user_id',
                  'a2600000-0000-4000-8000-000000000001', false);
do $$
declare v_store uuid := (select id from public.stores
                           where slug = 'auditoria-seguridad-a');
begin
  begin
    insert into public.store_integrations (store_id, integration_key)
    values (v_store, 'auditoria');
    raise exception 'FALLO: tienda suspendida escribió integraciones';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.store_member_permissions
      (store_id, user_id, permission_key, effect)
    values (v_store, 'a2600000-0000-4000-8000-000000000002',
            'products.read', 'grant');
    raise exception 'FALLO: tienda suspendida escribió permisos';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
end $$;
reset role;
update public.store_subscriptions
   set current_period_start = now() - interval '1 day',
       current_period_end = now() + interval '30 days'
 where store_id = :'store_a';

-- 12) Pago de suscripción cruzado y push http: fuera.
do $$
declare
  v_sub_b uuid := (select id from public.store_subscriptions
                    where store_id = (select id from public.stores
                                       where slug = 'auditoria-seguridad-b')
                    limit 1);
  v_store_a uuid := (select id from public.stores
                      where slug = 'auditoria-seguridad-a');
begin
  begin
    insert into public.subscription_payments
      (store_id, subscription_id, folio, amount_mxn, method, paid_at,
       months, period_start, period_end)
    values (v_store_a, v_sub_b, 'AUD-PAGO-1', 149, 'efectivo', now(),
            1, now(), now() + interval '30 days');
    raise exception 'FALLO: pago de suscripción cruzado aceptado';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    insert into public.push_subscriptions (user_id, endpoint)
    values ('a2600000-0000-4000-8000-000000000001',
            'http://inseguro.example/push');
    raise exception 'FALLO: endpoint push http aceptado';
  exception when others then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
end $$;

select 'OK auditoría de seguridad: ataques directos, enumeración, abuso y cruce cerrados' as resultado;
