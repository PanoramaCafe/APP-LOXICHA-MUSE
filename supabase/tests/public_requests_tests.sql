-- Pruebas de solicitudes públicas (Bloque A, migración 20261228000800)
-- para un PostgreSQL local de desarrollo. NO correr en producción: crea
-- tiendas y solicitudes de prueba (con UUID fijos, se limpian al inicio).
--
-- Requiere el stub mínimo de auth descrito en supabase/tests/rls_tests.sql
-- y las migraciones supabase/migrations/*.sql aplicadas en orden.
-- Después corre este archivo con psql -v ON_ERROR_STOP=1 (o cualquier
-- cliente que ejecute el script completo). Cada bloque DO lanza excepción
-- con prefijo FALLO si algo no cumple; al final imprime OK.
--
-- Cubre: tienda cerrada / no visible / no acepta pedidos rechazada,
-- producto de otra tienda rechazado, precio manipulado ignorado (total
-- desde la base), idempotencia sin duplicar, método no aceptado rechazado,
-- cantidades inválidas, variante inexistente rechazada, anon sin lectura de
-- operations/customers/payments, seguimiento solo con el código correcto,
-- sin fila en payments y sin descuento de inventario al solicitar.

-- Limpieza y datos de prueba (como dueño de la base / SQL Editor local).
-- Primero las operaciones: las FK compuestas (product_id, store_id) con
-- ON DELETE SET NULL impedirían borrar la tienda con artículos existentes.
delete from public.operations
 where store_id in (select id from public.stores
                     where slug like 'prueba-publica-%');
-- Productos/caja tienen trigger de auditoría que referencia la tienda:
-- se borran antes que ella (limitación preexistente al borrar tiendas).
delete from public.products
 where store_id in (select id from public.stores
                     where slug like 'prueba-publica-%');
delete from public.cash_sessions
 where store_id in (select id from public.stores
                     where slug like 'prueba-publica-%');
delete from public.stores where slug like 'prueba-publica-%';

insert into public.stores
  (id, slug, name, sector, municipality, state, is_active, is_public,
   is_open, accepts_public_requests, public_payment_methods)
values
  -- A: visible, abierta, acepta efectivo y transferencia (no tarjeta).
  ('a0000000-0000-4000-8000-000000000001', 'prueba-publica-a',
   'Tienda pública A', 'cafeteria', 'San Agustín Loxicha', 'Oaxaca',
   true, true, true, true, array['efectivo', 'transferencia']),
  -- B: otra tienda (su producto no debe poder pedirse en A).
  ('a0000000-0000-4000-8000-000000000002', 'prueba-publica-b',
   'Tienda pública B', 'cafeteria', 'San Agustín Loxicha', 'Oaxaca',
   true, true, true, true, array['efectivo']),
  -- C: visible pero cerrada.
  ('a0000000-0000-4000-8000-000000000003', 'prueba-publica-cerrada',
   'Tienda cerrada', 'cafeteria', 'San Agustín Loxicha', 'Oaxaca',
   true, true, false, true, array['efectivo']),
  -- D: no visible en el marketplace.
  ('a0000000-0000-4000-8000-000000000004', 'prueba-publica-oculta',
   'Tienda oculta', 'cafeteria', 'San Agustín Loxicha', 'Oaxaca',
   true, false, true, true, array['efectivo']),
  -- E: visible y abierta, pero no acepta solicitudes.
  ('a0000000-0000-4000-8000-000000000005', 'prueba-publica-no-acepta',
   'Tienda sin solicitudes', 'cafeteria', 'San Agustín Loxicha', 'Oaxaca',
   true, true, true, false, array['efectivo']);

insert into public.branches (id, store_id, name) values
  ('b0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001', 'Principal'),
  ('b0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000002', 'Principal'),
  ('b0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000003', 'Principal'),
  ('b0000000-0000-4000-8000-000000000004',
   'a0000000-0000-4000-8000-000000000004', 'Principal'),
  ('b0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000005', 'Principal');

insert into public.products (id, store_id, name, price, is_available) values
  ('c0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001', 'Café americano', 45, true),
  ('c0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000001', 'Producto agotado', 25, false),
  ('c0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000002', 'Producto de otra tienda', 10, true),
  ('c0000000-0000-4000-8000-000000000004',
   'a0000000-0000-4000-8000-000000000003', 'Café cerrado', 45, true),
  ('c0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'Café oculto', 45, true),
  ('c0000000-0000-4000-8000-000000000006',
   'a0000000-0000-4000-8000-000000000005', 'Café sin solicitudes', 45, true);

insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
values ('a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', 10);

-- Todo lo siguiente como anon: sin login, igual que el marketplace público.
set role anon;

do $$
declare
  v_result jsonb;
  v_replay jsonb;
  v_status jsonb;
  v_tracking uuid;
  v_cafe constant uuid := 'c0000000-0000-4000-8000-000000000001';
  v_agotado constant uuid := 'c0000000-0000-4000-8000-000000000002';
  v_ajeno constant uuid := 'c0000000-0000-4000-8000-000000000003';
  v_items jsonb;
begin
  -- La vista pública expone si acepta solicitudes y métodos, nada interno.
  if not exists (
    select 1 from public.marketplace_stores
     where slug = 'prueba-publica-a' and accepts_public_requests
       and public_payment_methods = array['efectivo', 'transferencia']
  ) then
    raise exception 'FALLO: marketplace_stores no expone aceptación/métodos';
  end if;
  if exists (select 1 from public.marketplace_stores
              where slug = 'prueba-publica-oculta') then
    raise exception 'FALLO: tienda no visible aparece en marketplace_stores';
  end if;

  -- anon NO puede leer tablas internas.
  begin
    perform 1 from public.operations limit 1;
    raise exception 'FALLO: anon pudo leer operations';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.customers limit 1;
    raise exception 'FALLO: anon pudo leer customers';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.payments limit 1;
    raise exception 'FALLO: anon pudo leer payments';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.stores limit 1;
    raise exception 'FALLO: anon pudo leer stores';
  exception when insufficient_privilege then null;
  end;

  v_items := jsonb_build_array(
    jsonb_build_object('product_id', v_cafe, 'quantity', 2, 'price', 0.01));

  -- Tienda cerrada / no visible / no acepta: rechazadas.
  begin
    perform public.create_public_request('prueba-publica-cerrada',
      'Ana Prueba', '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', 'c0000000-0000-4000-8000-000000000004', 'quantity', 1)),
      'clave-publica-cerrada-1');
    raise exception 'FALLO: se creó la solicitud pese al cierre';
  exception when others then
    if sqlerrm not like '%cerrada%' then raise; end if;
  end;
  begin
    perform public.create_public_request('prueba-publica-oculta',
      'Ana Prueba', '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', 'c0000000-0000-4000-8000-000000000005', 'quantity', 1)),
      'clave-publica-oculta-1');
    raise exception 'FALLO: tienda no visible aceptó la solicitud';
  exception when others then
    if sqlerrm not like '%no está disponible%' then raise; end if;
  end;
  begin
    perform public.create_public_request('prueba-publica-no-acepta',
      'Ana Prueba', '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', 'c0000000-0000-4000-8000-000000000006', 'quantity', 1)),
      'clave-publica-no-acepta-1');
    raise exception 'FALLO: se creó la solicitud sin opt-in del negocio';
  exception when others then
    if sqlerrm not like '%no acepta pedidos%' then raise; end if;
  end;

  -- Producto de otra tienda y producto no disponible: rechazados.
  begin
    perform public.create_public_request('prueba-publica-a',
      'Ana Prueba', '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_ajeno, 'quantity', 1)),
      'clave-publica-ajeno-1');
    raise exception 'FALLO: producto de otra tienda fue aceptado';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;
  begin
    perform public.create_public_request('prueba-publica-a',
      'Ana Prueba', '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_agotado, 'quantity', 1)),
      'clave-publica-agotado-1');
    raise exception 'FALLO: producto no disponible fue aceptado';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;

  -- Método no aceptado por la tienda (tarjeta) y método inválido.
  begin
    perform public.create_public_request('prueba-publica-a',
      'Ana Prueba', '9510000001', 'tarjeta', v_items, 'clave-publica-metodo-1');
    raise exception 'FALLO: método no aceptado fue aceptado';
  exception when others then
    if sqlerrm not like '%no acepta ese método%' then raise; end if;
  end;

  -- Cantidad no entera, variante inexistente y teléfono inválido.
  begin
    perform public.create_public_request('prueba-publica-a',
      'Ana Prueba', '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_cafe, 'quantity', 1.5)),
      'clave-publica-cantidad-1');
    raise exception 'FALLO: cantidad no entera fue aceptada';
  exception when others then
    if sqlerrm not like '%entero entre 1 y 99%' then raise; end if;
  end;
  begin
    perform public.create_public_request('prueba-publica-a',
      'Ana Prueba', '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_cafe, 'quantity', 1,
        'variant_id', 'c0000000-0000-4000-8000-000000000099')),
      'clave-publica-variante-1');
    raise exception 'FALLO: variante fue aceptada/fingida';
  exception when others then
    if sqlerrm not like '%variante%' then raise; end if;
  end;
  begin
    perform public.create_public_request('prueba-publica-a',
      'Ana Prueba', '123', 'efectivo', v_items, 'clave-publica-telefono-1');
    raise exception 'FALLO: teléfono inválido fue aceptado';
  exception when others then
    if sqlerrm not like '%teléfono válido%' then raise; end if;
  end;

  -- Éxito con precio manipulado (0.01): el total sale de la base (2 × 45).
  v_result := public.create_public_request('prueba-publica-a',
    'Ana Prueba', '+52 951 000 0001', 'transferencia', v_items,
    'clave-publica-exito-1');
  if (v_result ->> 'total')::numeric <> 90 then
    raise exception 'FALLO: total esperado 90 desde la base, actual %',
      v_result ->> 'total';
  end if;
  if v_result ->> 'status' <> 'solicitada'
     or v_result ->> 'payment_status' <> 'pendiente'
     or v_result ->> 'folio' not like 'M-%'
     or (v_result ->> 'idempotent_replay')::boolean then
    raise exception 'FALLO: respuesta de éxito inesperada: %', v_result;
  end if;
  v_tracking := (v_result ->> 'tracking_code')::uuid;

  -- Idempotencia: misma clave devuelve la misma solicitud, sin duplicar
  -- (la verificación de conteo va abajo, ya como dueño de la base).
  v_replay := public.create_public_request('prueba-publica-a',
    'Ana Prueba', '9510000001', 'transferencia', v_items, 'clave-publica-exito-1');
  if not (v_replay ->> 'idempotent_replay')::boolean
     or v_replay ->> 'folio' <> v_result ->> 'folio'
     or v_replay ->> 'tracking_code' <> v_result ->> 'tracking_code' then
    raise exception 'FALLO: replay idempotente distinto: %', v_replay;
  end if;

  -- Seguimiento solo con el código correcto y sin datos de contacto.
  v_status := public.get_public_request_status(v_tracking);
  if v_status is null or v_status ->> 'status' <> 'solicitada'
     or v_status ->> 'payment_status' <> 'pendiente'
     or (v_status ->> 'total')::numeric <> 90
     or v_status ? 'customer_phone' or v_status ? 'customer_name'
     or v_status ? 'phone' then
    raise exception 'FALLO: seguimiento inesperado: %', v_status;
  end if;
  if public.get_public_request_status(
       '99999999-9999-4999-8999-999999999999'::uuid) is not null then
    raise exception 'FALLO: código incorrecto devolvió datos';
  end if;

  raise notice 'OK anon: RPC pública, rechazos, idempotencia y seguimiento';
end $$;

reset role;

-- Verificaciones internas (dueño de la base): una sola operación, sin pago,
-- sin descuento de inventario, contacto y método guardados para el negocio.
do $$
declare
  v_count integer;
  v_op public.operations%rowtype;
  v_stock numeric;
begin
  select count(*) into v_count from public.operations
   where store_id = 'a0000000-0000-4000-8000-000000000001'
     and channel = 'marketplace';
  if v_count <> 1 then
    raise exception 'FALLO: se esperaban 1 solicitud (idempotencia), hay %',
      v_count;
  end if;

  select * into v_op from public.operations
   where store_id = 'a0000000-0000-4000-8000-000000000001'
     and channel = 'marketplace';
  if v_op.operation_type <> 'pedido' or v_op.status <> 'solicitada'
     or v_op.payment_status <> 'pendiente' or v_op.total <> 90
     or v_op.customer_name <> 'Ana Prueba'
     or v_op.customer_phone <> '9510000001'
     or v_op.requested_payment_method <> 'transferencia'
     or v_op.public_tracking_code is null
     or v_op.branch_id <> 'b0000000-0000-4000-8000-000000000001' then
    raise exception 'FALLO: operación marketplace inesperada: %', v_op;
  end if;

  if exists (select 1 from public.payments where operation_id = v_op.id) then
    raise exception 'FALLO: la solicitud creó una fila en payments';
  end if;

  select quantity into v_stock from public.inventory_stock
   where branch_id = 'b0000000-0000-4000-8000-000000000001'
     and product_id = 'c0000000-0000-4000-8000-000000000001';
  if v_stock <> 10 then
    raise exception 'FALLO: inventario cambió al solicitar (actual %)', v_stock;
  end if;

  if not has_function_privilege('anon',
       'public.create_public_request(text,text,text,text,jsonb,text)',
       'execute')
     or not has_function_privilege('authenticated',
       'public.create_public_request(text,text,text,text,jsonb,text)',
       'execute')
     or has_function_privilege('public',
       'public.create_public_request(text,text,text,text,jsonb,text)',
       'execute') then
    raise exception 'FALLO: grants de create_public_request incorrectos';
  end if;

  raise notice 'OK interno: sin pago, sin descuento, grants mínimos';
end $$;
