-- Pruebas del flujo del pedido del cliente (migración 20261229001100)
-- para PostgreSQL local de desarrollo. NO correr en producción: crea tienda,
-- pedidos y caja de prueba (UUID fijos, se limpian al inicio). Requiere el
-- stub mínimo de auth de supabase/tests/rls_tests.sql y las migraciones
-- aplicadas en orden. Correr con psql -v ON_ERROR_STOP=1 o con
-- scripts/test-sql.py (Postgres embebido).
--
-- Cubre: entrega no ofrecida rechazada, domicilio sin dirección rechazado,
-- teléfono inválido, precio/envío manipulados ignorados (total desde BD),
-- pedido mínimo de envío, notas y variantes guardadas, idempotencia,
-- seguimiento solo con código y sin datos del cliente, cancelación del
-- cliente solo en Orden recibida, transiciones inválidas (saltar «lista»),
-- rechazo con motivo visible, atención de alarma registrada e idempotente,
-- cliente privado vinculado/creado por teléfono al aceptar, cobro efectivo
-- con caja (movimiento venta_efectivo) y sin caja rechazado, cobro con
-- tarjeta sin movimiento, cancelación pagada con reversión de caja,
-- anon sin tablas base y sin RPC del negocio.

-- Limpieza (como dueño de la base / SQL Editor local).
delete from public.operations
 where store_id in (select id from public.stores
                     where slug like 'prueba-flujo-%');
delete from public.products
 where store_id in (select id from public.stores
                     where slug like 'prueba-flujo-%');
delete from public.cash_sessions
 where store_id in (select id from public.stores
                     where slug like 'prueba-flujo-%');
delete from public.stores where slug like 'prueba-flujo-%';
delete from auth.users where email like '%@flujo.test.mx';

insert into auth.users (id, email) values
  ('d9000000-0000-4000-8000-000000000001', 'owner@flujo.test.mx'),
  ('d9000000-0000-4000-8000-000000000002', 'ajeno@flujo.test.mx');

-- Tienda con domicilio y pick up (sin comer dentro), envío $25, mínimo $80.
insert into public.stores
  (id, slug, name, sector, municipality, state, is_active, is_public,
   is_open, accepts_public_requests, public_payment_methods,
   offers_delivery, delivery_fee, delivery_minimum, delivery_zones,
   offers_pickup, offers_dine_in, prep_time_minutes,
   contact_phone, contact_whatsapp)
values
  ('e9000000-0000-4000-8000-0000000000f1', 'prueba-flujo-a', 'Café Flujo',
   'cafeteria', 'San Agustín Loxicha', 'Oaxaca', true, true, true, true,
   array['efectivo', 'tarjeta'], true, 25, 80, 'Centro y barrios cercanos',
   true, false, 20, '9510000099', '9510000099');

insert into public.branches (id, store_id, name) values
  ('f9000000-0000-4000-8000-0000000000f1',
   'e9000000-0000-4000-8000-0000000000f1', 'Principal');

insert into public.store_members (store_id, user_id, role) values
  ('e9000000-0000-4000-8000-0000000000f1',
   'd9000000-0000-4000-8000-000000000001', 'owner');

insert into public.products (id, store_id, name, price, is_available) values
  ('c9000000-0000-4000-8000-000000000001',
   'e9000000-0000-4000-8000-0000000000f1', 'Café americano', 45, true),
  ('c9000000-0000-4000-8000-000000000002',
   'e9000000-0000-4000-8000-0000000000f1', 'Tlayuda', 95, true);

insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available)
values ('c9000000-0000-4000-8000-0000000000b1',
        'e9000000-0000-4000-8000-0000000000f1',
        'c9000000-0000-4000-8000-000000000002', 'Con tasajo', 20, true);

create temp table flujo_ctx (k text primary key, v text);
grant all on flujo_ctx to anon, authenticated;

-- ===========================================================================
-- Cliente (anon): validaciones del checkout en servidor
-- ===========================================================================
set role anon;

do $$
declare
  v_cafe constant uuid := 'c9000000-0000-4000-8000-000000000001';
  v_tlayuda constant uuid := 'c9000000-0000-4000-8000-000000000002';
  v_variant constant uuid := 'c9000000-0000-4000-8000-0000000000b1';
  v_result jsonb;
  v_replay jsonb;
  v_status jsonb;
begin
  -- La vista pública expone entrega/contacto configurados, nada interno.
  if not exists (
    select 1 from public.marketplace_stores
     where slug = 'prueba-flujo-a' and offers_delivery and offers_pickup
       and not offers_dine_in and delivery_fee = 25
       and delivery_minimum = 80 and contact_whatsapp = '9510000099'
       and prep_time_minutes = 20
  ) then
    raise exception 'FALLO: marketplace_stores no expone entrega/contacto';
  end if;

  -- Entrega no ofrecida (comer dentro desactivado): rechazada.
  begin
    perform public.create_public_request('prueba-flujo-a', 'Ana Prueba',
      '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tlayuda, 'quantity', 1)),
      'flujo-publico-no-ofrecida-1', 'comer_dentro', '', '', 'Mesa 3');
    raise exception 'FALLO: entrega no ofrecida fue aceptada';
  exception when others then
    if sqlerrm not like '%no ofrece esa forma de entrega%' then raise; end if;
  end;

  -- Domicilio sin dirección: rechazado.
  begin
    perform public.create_public_request('prueba-flujo-a', 'Ana Prueba',
      '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tlayuda, 'quantity', 1)),
      'flujo-publico-sin-direccion-1', 'domicilio', 'Corta', '', '');
    raise exception 'FALLO: domicilio sin dirección fue aceptado';
  exception when others then
    if sqlerrm not like '%dirección de entrega%' then raise; end if;
  end;

  -- Teléfono inválido: rechazado.
  begin
    perform public.create_public_request('prueba-flujo-a', 'Ana Prueba',
      '12345', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tlayuda, 'quantity', 1)),
      'flujo-publico-telefono-1', 'recoger', '', '', '');
    raise exception 'FALLO: teléfono inválido fue aceptado';
  exception when others then
    if sqlerrm not like '%10 dígitos%' then raise; end if;
  end;

  -- Bajo el mínimo de envío ($45 < $80): rechazado con el monto.
  begin
    perform public.create_public_request('prueba-flujo-a', 'Ana Prueba',
      '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_cafe, 'quantity', 1)),
      'flujo-publico-minimo-1', 'domicilio', 'Calle Hidalgo 12, Centro', '', '');
    raise exception 'FALLO: pedido bajo el mínimo de envío fue aceptado';
  exception when others then
    if sqlerrm not like '%pedido mínimo para envío%' then raise; end if;
  end;

  -- Pedido a domicilio válido con precio/envío manipulados en el payload:
  -- se ignoran; subtotal 95+20=115, envío 25 desde BD, total 140.
  v_result := public.create_public_request('prueba-flujo-a', 'Ana Prueba',
    '+52 951 000 0001', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_tlayuda, 'variant_id', v_variant, 'quantity', 1,
      'price', 0.01, 'delivery_fee', 0, 'note', 'Sin cebolla')),
    'flujo-publico-domicilio-1', 'domicilio', 'Calle Hidalgo 12, Centro',
    'Casa azul, junto a la tienda', '');
  if (v_result ->> 'subtotal')::numeric <> 115
     or (v_result ->> 'delivery_fee')::numeric <> 25
     or (v_result ->> 'total')::numeric <> 140
     or v_result ->> 'fulfillment_type' <> 'domicilio' then
    raise exception 'FALLO: totales/envío no salieron de la BD: %', v_result;
  end if;
  insert into flujo_ctx values
    ('tracking_1', v_result ->> 'tracking_code'),
    ('folio_1', v_result ->> 'folio');

  -- Idempotencia: misma clave devuelve el mismo pedido, sin duplicar.
  v_replay := public.create_public_request('prueba-flujo-a', 'Ana Prueba',
    '9510000001', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_tlayuda, 'variant_id', v_variant, 'quantity', 1,
      'note', 'Sin cebolla')),
    'flujo-publico-domicilio-1', 'domicilio', 'Calle Hidalgo 12, Centro',
    'Casa azul, junto a la tienda', '');
  if v_replay ->> 'tracking_code' <> v_result ->> 'tracking_code'
     or not (v_replay ->> 'replayed')::boolean then
    raise exception 'FALLO: idempotencia no devolvió el mismo pedido';
  end if;

  -- Seguimiento con el código correcto: estado, variante/nota, contacto
  -- del negocio; sin nombre ni teléfono del cliente.
  v_status := public.get_public_request_status(
    (v_result ->> 'tracking_code')::uuid);
  if v_status ->> 'status' <> 'solicitada'
     or v_status ->> 'contact_whatsapp' <> '9510000099'
     or v_status -> 'items' -> 0 ->> 'note' <> 'Sin cebolla'
     or v_status -> 'items' -> 0 ->> 'variant_name' <> 'Con tasajo'
     or v_status ? 'customer_phone' or v_status ? 'customer_name' then
    raise exception 'FALLO: seguimiento incorrecto o expone al cliente: %',
      v_status;
  end if;
  if public.get_public_request_status(
       '99999999-9999-4999-8999-999999999999'::uuid) is not null then
    raise exception 'FALLO: código incorrecto devolvió seguimiento';
  end if;

  -- anon no atiende alarma ni cobra ni transiciona.
  begin
    perform public.acknowledge_public_request(
      '99999999-9999-4999-8999-999999999999'::uuid);
    raise exception 'FALLO: anon pudo atender la alarma';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.register_operation_payment(
      '99999999-9999-4999-8999-999999999999'::uuid, 'efectivo');
    raise exception 'FALLO: anon pudo registrar cobro';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Pedido 2 (pick up) para cancelación del cliente en Orden recibida.
do $$
declare
  v_result jsonb;
  v_status jsonb;
begin
  v_result := public.create_public_request('prueba-flujo-a', 'Beto Prueba',
    '9510000002', 'tarjeta',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'c9000000-0000-4000-8000-000000000001', 'quantity', 2)),
    'flujo-publico-pickup-1', 'recoger', 'Dirección que no debe guardarse', '', '');
  if (v_result ->> 'delivery_fee')::numeric <> 0
     or (v_result ->> 'total')::numeric <> 90 then
    raise exception 'FALLO: pick up cobró envío: %', v_result;
  end if;
  insert into flujo_ctx values
    ('tracking_2', v_result ->> 'tracking_code');
  v_status := public.get_public_request_status(
    (v_result ->> 'tracking_code')::uuid);
  if v_status ->> 'delivery_address' <> '' then
    raise exception 'FALLO: se guardó dirección en un pedido pick up';
  end if;
  -- Cancelación del cliente en Orden recibida: permitida e idempotente.
  v_status := public.cancel_public_request(
    (v_result ->> 'tracking_code')::uuid, 'Me equivoqué de producto');
  if v_status ->> 'status' <> 'cancelada' then
    raise exception 'FALLO: el cliente no pudo cancelar en Orden recibida';
  end if;
  v_status := public.cancel_public_request(
    (v_result ->> 'tracking_code')::uuid, '');
  if v_status ->> 'status' <> 'cancelada' then
    raise exception 'FALLO: cancelar dos veces no fue idempotente';
  end if;
end $$;

-- ===========================================================================
-- Negocio (owner): alarma, estados, cliente vinculado, cobro y caja
-- ===========================================================================
set role authenticated;
select set_config('app.current_user_id',
  'd9000000-0000-4000-8000-000000000001', false); -- owner

do $$
declare
  v_store constant uuid := 'e9000000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'f9000000-0000-4000-8000-0000000000f1';
  v_owner constant uuid := 'd9000000-0000-4000-8000-000000000001';
  v_op uuid;
  v_ack jsonb;
  v_pay jsonb;
  v_cash uuid;
  v_customers integer;
begin
  select id into v_op from public.operations
   where store_id = v_store
     and public_tracking_code = (select v::uuid from flujo_ctx
                           where k = 'tracking_1');
  if v_op is null then
    raise exception 'FALLO: no se encontró el pedido a domicilio';
  end if;
  insert into flujo_ctx values ('op_1', v_op::text);

  -- Sin atender: la alarma lo cuenta (acknowledged_at nulo).
  if not exists (select 1 from public.operations
                  where id = v_op and acknowledged_at is null) then
    raise exception 'FALLO: el pedido nuevo ya nació atendido';
  end if;

  -- «Ya lo estoy atendiendo»: registra quién/cuándo; segundo intento igual.
  v_ack := public.acknowledge_public_request(v_op);
  if v_ack ->> 'acknowledged_by' <> v_owner::text
     or (v_ack ->> 'acknowledged_at') is null then
    raise exception 'FALLO: atención de alarma no registrada: %', v_ack;
  end if;
  v_ack := public.acknowledge_public_request(v_op);
  if not (v_ack ->> 'already_acknowledged')::boolean then
    raise exception 'FALLO: atender dos veces no fue idempotente';
  end if;

  -- No se puede saltar a preparación/entregado sin aceptar ni saltar lista.
  begin
    perform public.transition_operation(v_op, 'en_ejecucion');
    raise exception 'FALLO: se saltó la aceptación';
  exception when others then
    if sqlerrm not like '%inválida%' then raise; end if;
  end;

  -- Aceptar: vincula/crea cliente privado por teléfono normalizado.
  perform public.transition_operation(v_op, 'confirmada');
  select count(*) into v_customers from public.customers
   where store_id = v_store and phone = '9510000001';
  if v_customers <> 1 then
    raise exception 'FALLO: cliente privado no creado al aceptar (%)',
      v_customers;
  end if;
  if not exists (select 1 from public.operations o
                   join public.customers c on c.id = o.customer_id
                  where o.id = v_op and c.phone = '9510000001') then
    raise exception 'FALLO: pedido no vinculado al cliente privado';
  end if;

  -- Ya aceptado, el cliente ya no puede cancelar por código.
  begin
    perform public.cancel_public_request(
      (select v::uuid from flujo_ctx where k = 'tracking_1'), '');
    raise exception 'FALLO: el cliente canceló un pedido aceptado';
  exception when others then
    if sqlerrm not like '%ya fue aceptado%' then raise; end if;
  end;

  perform public.transition_operation(v_op, 'en_ejecucion');
  begin
    perform public.transition_operation(v_op, 'finalizada');
    raise exception 'FALLO: se saltó el estado lista';
  exception when others then
    if sqlerrm not like '%inválida%' then raise; end if;
  end;
  perform public.transition_operation(v_op, 'lista');

  -- Cobro en efectivo sin caja abierta: rechazado (consistente con POS).
  begin
    perform public.register_operation_payment(v_op, 'efectivo');
    raise exception 'FALLO: cobro en efectivo sin caja abierta';
  exception when others then
    if sqlerrm not like '%caja%' then raise; end if;
  end;

  -- Con caja abierta: pago + movimiento venta_efectivo por el total (140).
  insert into public.cash_sessions
    (store_id, branch_id, opened_by, opening_amount)
  values (v_store, v_branch, v_owner, 200)
  returning id into v_cash;
  v_pay := public.register_operation_payment(v_op, 'efectivo');
  if v_pay ->> 'payment_status' <> 'pagada'
     or (v_pay ->> 'amount')::numeric <> 140
     or not (v_pay ->> 'cash_movement')::boolean then
    raise exception 'FALLO: cobro en efectivo incorrecto: %', v_pay;
  end if;
  if not exists (select 1 from public.cash_movements
                  where session_id = v_cash
                    and movement_type = 'venta_efectivo'
                    and amount = 140 and operation_id = v_op) then
    raise exception 'FALLO: no se generó el movimiento de caja';
  end if;
  -- Cobrar dos veces: idempotente, sin duplicar pago ni movimiento.
  v_pay := public.register_operation_payment(v_op, 'efectivo');
  if not (v_pay ->> 'already_paid')::boolean
     or (select count(*) from public.payments
          where operation_id = v_op and status = 'completado') <> 1
     or (select count(*) from public.cash_movements
          where operation_id = v_op
            and movement_type = 'venta_efectivo') <> 1 then
    raise exception 'FALLO: cobro duplicado al repetir';
  end if;

  perform public.transition_operation(v_op, 'finalizada');
  insert into flujo_ctx values ('cash_1', v_cash::text);
end $$;

-- Rechazo con motivo obligatorio y visible al cliente; cobro con tarjeta
-- sin movimiento de caja; cancelación pagada con reversión.
do $$
declare
  v_store constant uuid := 'e9000000-0000-4000-8000-0000000000f1';
  v_result jsonb;
  v_op uuid;
  v_status jsonb;
  v_pay jsonb;
begin
  -- Pedido 3: se rechaza. Sin motivo no se puede; con motivo, el cliente
  -- lo ve en el seguimiento y la alarma queda atendida.
  v_result := public.create_public_request('prueba-flujo-a', 'Carla Prueba',
    '9510000003', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'c9000000-0000-4000-8000-000000000001', 'quantity', 1)),
    'flujo-publico-rechazo-1', 'recoger', '', '', '');
  select id into v_op from public.operations
   where public_tracking_code = (v_result ->> 'tracking_code')::uuid;
  begin
    perform public.transition_operation(v_op, 'rechazada', '');
    raise exception 'FALLO: rechazo sin motivo aceptado';
  exception when others then
    if sqlerrm not like '%motivo%' then raise; end if;
  end;
  perform public.transition_operation(v_op, 'rechazada',
    'Se acabó el tasajo por hoy');
  v_status := public.get_public_request_status(
    (v_result ->> 'tracking_code')::uuid);
  if v_status ->> 'status' <> 'rechazada'
     or v_status ->> 'status_reason' <> 'Se acabó el tasajo por hoy' then
    raise exception 'FALLO: motivo de rechazo no visible al cliente';
  end if;
  if not exists (select 1 from public.operations
                  where id = v_op and acknowledged_at is not null) then
    raise exception 'FALLO: rechazar no contó como atender la alarma';
  end if;
  -- Rechazado no crea cliente privado.
  if exists (select 1 from public.customers
              where store_id = v_store and phone = '9510000003') then
    raise exception 'FALLO: un rechazo creó cliente privado';
  end if;

  -- Pedido 4: tarjeta no genera movimiento de caja.
  v_result := public.create_public_request('prueba-flujo-a', 'Dario Prueba',
    '9510000004', 'tarjeta',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'c9000000-0000-4000-8000-000000000001', 'quantity', 1)),
    'flujo-publico-tarjeta-1', 'recoger', '', '', '');
  select id into v_op from public.operations
   where public_tracking_code = (v_result ->> 'tracking_code')::uuid;
  perform public.transition_operation(v_op, 'confirmada');
  v_pay := public.register_operation_payment(v_op, 'tarjeta');
  if (v_pay ->> 'cash_movement')::boolean
     or exists (select 1 from public.cash_movements
                 where operation_id = v_op) then
    raise exception 'FALLO: cobro con tarjeta movió la caja';
  end if;
  insert into flujo_ctx values ('op_tarjeta', v_op::text);

  -- Pedido 5: efectivo pagado y luego cancelado por el negocio con motivo:
  -- pago reembolsado y movimiento de reembolso en caja.
  v_result := public.create_public_request('prueba-flujo-a', 'Ana Prueba',
    '9510000001', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'c9000000-0000-4000-8000-000000000001', 'quantity', 2)),
    'flujo-publico-cancel-pagado-1', 'recoger', '', '', '');
  select id into v_op from public.operations
   where public_tracking_code = (v_result ->> 'tracking_code')::uuid;
  perform public.transition_operation(v_op, 'confirmada');
  perform public.register_operation_payment(v_op, 'efectivo');
  begin
    perform public.cancel_operation(v_op, '');
    raise exception 'FALLO: cancelación del negocio sin motivo aceptada';
  exception when others then
    if sqlerrm not like '%motivo%' then raise; end if;
  end;
  perform public.cancel_operation(v_op, 'Cliente no llegó por su pedido');
  if not exists (select 1 from public.payments
                  where operation_id = v_op and status = 'reembolsado')
     or not exists (select 1 from public.cash_movements
                     where operation_id = v_op
                       and movement_type = 'reembolso' and amount = 90) then
    raise exception 'FALLO: cancelación pagada no revirtió pago/caja';
  end if;
  v_status := public.get_public_request_status(
    (v_result ->> 'tracking_code')::uuid);
  if v_status ->> 'status_reason' <> 'Cliente no llegó por su pedido' then
    raise exception 'FALLO: motivo de cancelación no visible al cliente';
  end if;
  -- Segundo pedido de Ana no duplicó su cliente privado.
  if (select count(*) from public.customers
       where store_id = v_store and phone = '9510000001') <> 1 then
    raise exception 'FALLO: cliente privado duplicado por teléfono';
  end if;
end $$;

-- Usuario ajeno autenticado: no atiende, no cobra, no ve el pedido.
select set_config('app.current_user_id',
  'd9000000-0000-4000-8000-000000000002', false); -- ajeno, sin membresía

do $$
declare
  v_op uuid := (select v::uuid from flujo_ctx where k = 'op_tarjeta');
begin
  begin
    perform public.acknowledge_public_request(v_op);
    raise exception 'FALLO: usuario ajeno atendió la alarma';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
  begin
    perform public.register_operation_payment(v_op, 'tarjeta');
    raise exception 'FALLO: usuario ajeno registró cobro';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
  if exists (select 1 from public.operations where id = v_op) then
    raise exception 'FALLO: usuario ajeno ve pedidos de otra tienda';
  end if;
end $$;

reset role;
select set_config('app.current_user_id', '', false);

select 'OK order_flow_tests' as resultado;
