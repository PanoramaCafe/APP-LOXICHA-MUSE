-- Pruebas del Bloque C: compras, gastos y rentabilidad (migración 017)
-- para PostgreSQL local de desarrollo. NO correr en producción.
-- Correr con scripts/test-sql.py (Postgres embebido).
--
-- Cubre: recepción alimenta inventario con costo promedio ponderado,
-- insumo no vendible fuera de la vista pública, proveedor nuevo al vuelo,
-- efectivo exige caja abierta y genera salida, transferencia no mueve
-- caja, crédito con saldo/abonos/idempotencia, gasto con comprobante
-- privado, recurrente idempotente, cancelación revierte inventario/saldo/
-- caja sin borrar historial, cancelación imposible sin existencia,
-- permisos (staff sin permiso, perfil inventario sin cancelar),
-- aislamiento entre establecimientos, superadministrador sin acceso y
-- anon sin tablas ni comprobantes.

delete from public.stores where slug like 'finanzas-%';
delete from auth.users where email like '%@finanzas.test.mx';

insert into auth.users (id, email) values
  ('a1700000-0000-4000-8000-000000000001', 'super@finanzas.test.mx'),
  ('a1700000-0000-4000-8000-000000000002', 'owner-a@finanzas.test.mx'),
  ('a1700000-0000-4000-8000-000000000003', 'owner-b@finanzas.test.mx'),
  ('a1700000-0000-4000-8000-000000000004', 'staff-a@finanzas.test.mx'),
  ('a1700000-0000-4000-8000-000000000005', 'inventario-a@finanzas.test.mx');
insert into public.platform_admins (user_id)
values ('a1700000-0000-4000-8000-000000000001')
on conflict do nothing;

insert into public.stores
  (id, slug, name, sector, municipality, is_active, is_public, is_open)
values
  ('a1700000-0000-4000-8000-0000000000f1', 'finanzas-a', 'Café Finanzas A',
   'cafeteria', 'San Agustín Loxicha', true, true, true),
  ('a1700000-0000-4000-8000-0000000000f2', 'finanzas-b', 'Tienda Finanzas B',
   'tienda', 'San Agustín Loxicha', true, true, true);
insert into public.branches (id, store_id, name) values
  ('a1700000-0000-4000-8000-0000000000b1',
   'a1700000-0000-4000-8000-0000000000f1', 'Principal'),
  ('a1700000-0000-4000-8000-0000000000b2',
   'a1700000-0000-4000-8000-0000000000f2', 'Principal');
insert into public.store_members (store_id, user_id, role, profiles) values
  ('a1700000-0000-4000-8000-0000000000f1',
   'a1700000-0000-4000-8000-000000000002', 'owner', '{}'),
  ('a1700000-0000-4000-8000-0000000000f1',
   'a1700000-0000-4000-8000-000000000004', 'staff', '{}'),
  ('a1700000-0000-4000-8000-0000000000f1',
   'a1700000-0000-4000-8000-000000000005', 'staff', '{inventario}'),
  ('a1700000-0000-4000-8000-0000000000f2',
   'a1700000-0000-4000-8000-000000000003', 'owner', '{}');
insert into public.products
  (id, store_id, name, price, cost, unit, is_available)
values
  ('a1700000-0000-4000-8000-0000000000d1',
   'a1700000-0000-4000-8000-0000000000f1', 'Café americano', 45, 14,
   'pieza', true);
insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
values ('a1700000-0000-4000-8000-0000000000f1',
        'a1700000-0000-4000-8000-0000000000b1',
        'a1700000-0000-4000-8000-0000000000d1', 40);
insert into public.suppliers (id, store_id, name) values
  ('a1700000-0000-4000-8000-0000000000e1',
   'a1700000-0000-4000-8000-0000000000f1', 'Café de la región');
insert into public.cash_sessions
  (id, store_id, branch_id, opened_by, opening_amount)
values ('a1700000-0000-4000-8000-0000000000c1',
        'a1700000-0000-4000-8000-0000000000f1',
        'a1700000-0000-4000-8000-0000000000b1',
        'a1700000-0000-4000-8000-000000000002', 1000);

-- Categorías semilla por tienda (trigger de la 017).
do $$
begin
  if (select count(*) from public.expense_categories
       where store_id = 'a1700000-0000-4000-8000-0000000000f1') <> 8 then
    raise exception 'FALLO: la tienda A no tiene sus 8 categorías semilla';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Owner A: compra en efectivo, insumo/proveedor nuevos, crédito y abonos
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a1700000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1700000-0000-4000-8000-0000000000b1';
  v_product constant uuid := 'a1700000-0000-4000-8000-0000000000d1';
  v_supplier constant uuid := 'a1700000-0000-4000-8000-0000000000e1';
  v_result jsonb;
  v_purchase uuid;
  v_stock numeric;
  v_cost numeric;
begin
  -- 40 pza a costo $14 + compra 20 a $20 = 60 pza, promedio $16.
  v_result := public.register_purchase(
    v_store, v_branch, v_supplier, null, current_date, 'efectivo',
    null, '', '',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product, 'quantity', 20, 'unit_cost', 20)),
    'finanzas-compra-efectivo-1');
  v_purchase := (v_result ->> 'purchase_id')::uuid;
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_product;
  select cost into v_cost from public.products where id = v_product;
  if v_stock <> 60 or v_cost <> 16 then
    raise exception 'FALLO: recepción/costo promedio (stock %, costo %)',
      v_stock, v_cost;
  end if;
  if not exists (select 1 from public.inventory_movements
                  where purchase_id = v_purchase
                    and movement_type = 'compra' and unit_cost = 20) then
    raise exception 'FALLO: movimiento de inventario sin ligar a la compra';
  end if;
  if not exists (select 1 from public.cash_movements
                  where purchase_id = v_purchase
                    and movement_type = 'salida' and amount = 400) then
    raise exception 'FALLO: compra en efectivo sin salida de caja';
  end if;
  -- Idempotencia: mismo envío no duplica inventario ni caja.
  v_result := public.register_purchase(
    v_store, v_branch, v_supplier, null, current_date, 'efectivo',
    null, '', '',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product, 'quantity', 20, 'unit_cost', 20)),
    'finanzas-compra-efectivo-1');
  if not (v_result ->> 'idempotent_replay')::boolean then
    raise exception 'FALLO: compra repetida no fue idempotente';
  end if;
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_product;
  if v_stock <> 60 then
    raise exception 'FALLO: la compra idempotente duplicó inventario';
  end if;

  -- Insumo nuevo + proveedor nuevo, por transferencia (no mueve caja).
  v_result := public.register_purchase(
    v_store, v_branch, null, 'Tortillería La Esperanza', current_date,
    'transferencia', null, '', '',
    jsonb_build_array(jsonb_build_object(
      'name', 'Tortilla de maíz', 'unit', 'kg', 'is_supply', true,
      'quantity', 10, 'unit_cost', 22)),
    'finanzas-compra-insumo-1');
  v_purchase := (v_result ->> 'purchase_id')::uuid;
  if not exists (select 1 from public.products
                  where store_id = v_store and is_supply
                    and not is_available and price = 0 and cost = 22) then
    raise exception 'FALLO: insumo no creado como no vendible con costo';
  end if;
  if exists (select 1 from public.marketplace_products
              where store_id = v_store and name = 'Tortilla de maíz') then
    raise exception 'FALLO: el insumo aparece en la vista pública';
  end if;
  if exists (select 1 from public.cash_movements
              where purchase_id = v_purchase) then
    raise exception 'FALLO: transferencia movió la caja';
  end if;

  -- Crédito: saldo, abono en efectivo, sobrepago rechazado, idempotencia.
  v_result := public.register_purchase(
    v_store, v_branch, v_supplier, null, current_date, 'credito',
    current_date + 15, 'NOTA-1', '',
    jsonb_build_array(jsonb_build_object(
      'name', 'Pan dulce', 'unit', 'pieza', 'is_supply', false,
      'price', 25, 'quantity', 10, 'unit_cost', 10)),
    'finanzas-compra-credito-1');
  v_purchase := (v_result ->> 'purchase_id')::uuid;
  if (v_result ->> 'balance')::numeric <> 100 then
    raise exception 'FALLO: compra a crédito sin saldo de 100';
  end if;
  v_result := public.register_purchase_payment(
    v_purchase, 40, 'efectivo', current_date, '',
    'finanzas-abono-1');
  if (v_result ->> 'balance')::numeric <> 60 then
    raise exception 'FALLO: abono no bajó el saldo a 60';
  end if;
  if not exists (select 1 from public.cash_movements
                  where purchase_id = v_purchase
                    and movement_type = 'salida' and amount = 40) then
    raise exception 'FALLO: abono en efectivo sin salida de caja';
  end if;
  begin
    perform public.register_purchase_payment(
      v_purchase, 61, 'transferencia', current_date, '',
      'finanzas-abono-exceso');
    raise exception 'FALLO: abono mayor que el saldo aceptado';
  exception when others then
    if sqlerrm not like '%saldo pendiente%' then raise; end if;
  end;
  v_result := public.register_purchase_payment(
    v_purchase, 40, 'efectivo', current_date, '', 'finanzas-abono-1');
  if not (v_result ->> 'idempotent_replay')::boolean
     or (v_result ->> 'balance')::numeric <> 60 then
    raise exception 'FALLO: abono repetido no fue idempotente';
  end if;
end $$;

-- Owner A: gastos, comprobante, recurrente y cancelaciones
do $$
declare
  v_store constant uuid := 'a1700000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1700000-0000-4000-8000-0000000000b1';
  v_result jsonb;
  v_expense uuid;
  v_template uuid;
  v_period text := to_char(current_date, 'YYYY-MM');
begin
  v_result := public.register_expense(
    v_store, v_branch, null, 'Gas', 'Tanque', 450, current_date,
    'efectivo', '', null, 'finanzas-gasto-1');
  v_expense := (v_result ->> 'expense_id')::uuid;
  if not exists (select 1 from public.cash_movements
                  where expense_id = v_expense
                    and movement_type = 'salida' and amount = 450) then
    raise exception 'FALLO: gasto en efectivo sin salida de caja';
  end if;
  perform public.cancel_expense(v_expense, 'Error de captura');
  if not exists (select 1 from public.cash_movements
                  where expense_id = v_expense
                    and movement_type = 'entrada' and amount = 450) then
    raise exception 'FALLO: cancelar gasto no regresó el efectivo a caja';
  end if;
  begin
    perform public.cancel_expense(v_expense, 'Otra vez');
    raise exception 'FALLO: gasto cancelado dos veces';
  exception when others then
    if sqlerrm not like '%ya está cancelado%' then raise; end if;
  end;

  -- Categoría nueva al vuelo + comprobante propio; ajeno rechazado.
  v_result := public.register_expense(
    v_store, v_branch, null, 'Internet', 'Mensualidad', 299,
    current_date, 'transferencia', '',
    'storage://store-media/' || v_store || '/comprobantes/recibo.jpg',
    'finanzas-gasto-2');
  begin
    perform public.register_expense(
      v_store, v_branch, null, 'Internet', 'Ajeno', 100,
      current_date, 'transferencia', '',
      'storage://store-media/a1700000-0000-4000-8000-0000000000f2'
        || '/comprobantes/recibo.jpg',
      'finanzas-gasto-ajeno');
    raise exception 'FALLO: comprobante de otra tienda aceptado';
  exception when others then
    if sqlerrm not like '%no pertenece%' then raise; end if;
  end;

  -- Plantilla recurrente por tabla (RLS) + registro idempotente.
  insert into public.recurring_expenses
    (store_id, branch_id, category_name, concept, amount,
     payment_method, day_of_month, created_by)
  values (v_store, v_branch, 'Renta', 'Renta del local', 3500,
          'transferencia', 1, auth.uid())
  returning id into v_template;
  v_result := public.register_recurring_expense(v_template, v_period);
  v_expense := (v_result ->> 'expense_id')::uuid;
  v_result := public.register_recurring_expense(v_template, v_period);
  if not (v_result ->> 'idempotent_replay')::boolean
     or (v_result ->> 'expense_id')::uuid <> v_expense then
    raise exception 'FALLO: gasto recurrente duplicado en el periodo';
  end if;
end $$;

-- Cancelar la compra a crédito revierte inventario, saldo, abonos y caja.
do $$
declare
  v_purchase uuid;
  v_pan uuid;
  v_stock numeric;
begin
  select id into v_purchase from public.purchases
   where idempotency_key = 'finanzas-compra-credito-1';
  select product_id into v_pan from public.purchase_items
   where purchase_id = v_purchase;
  perform public.cancel_purchase(v_purchase, 'Llegó dañado');
  if not exists (select 1 from public.purchases
                  where id = v_purchase and status = 'cancelada'
                    and amount_paid = 0) then
    raise exception 'FALLO: compra no quedó cancelada sin saldo';
  end if;
  if exists (select 1 from public.purchase_payments
              where purchase_id = v_purchase
                and status = 'registrado') then
    raise exception 'FALLO: abonos no quedaron revertidos';
  end if;
  select quantity into v_stock from public.inventory_stock
   where product_id = v_pan;
  if coalesce(v_stock, 0) <> 0 then
    raise exception 'FALLO: cancelación no revirtió el inventario (%)',
      v_stock;
  end if;
  if not exists (select 1 from public.cash_movements
                  where purchase_id = v_purchase
                    and movement_type = 'entrada' and amount = 40) then
    raise exception 'FALLO: cancelación no regresó el abono a caja';
  end if;
  if not exists (select 1 from public.inventory_movements
                  where purchase_id = v_purchase
                    and movement_type = 'devolucion_compra') then
    raise exception 'FALLO: sin movimiento de devolución trazable';
  end if;
end $$;
reset role;

-- Compra cuya mercancía ya no está: cancelación rechazada.
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000002', false);
select (public.register_purchase(
  'a1700000-0000-4000-8000-0000000000f1',
  'a1700000-0000-4000-8000-0000000000b1',
  'a1700000-0000-4000-8000-0000000000e1', null, current_date,
  'transferencia', null, '', '',
  jsonb_build_array(jsonb_build_object(
    'name', 'Refresco 600 ml', 'unit', 'pieza', 'is_supply', false,
    'price', 20, 'quantity', 5, 'unit_cost', 12)),
  'finanzas-compra-sin-stock') ->> 'purchase_id') as compra_sin_stock
\gset
select set_config('app.test_compra_sin_stock', :'compra_sin_stock', false);
reset role;
update public.inventory_stock set quantity = 2
 where product_id in (select id from public.products
                       where name = 'Refresco 600 ml');
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000002', false);
do $$
begin
  begin
    perform public.cancel_purchase(
      current_setting('app.test_compra_sin_stock')::uuid, 'Error');
    raise exception 'FALLO: canceló sin existencia suficiente';
  exception when others then
    if sqlerrm not like '%quedan%' then raise; end if;
  end;
end $$;
reset role;

-- Efectivo sin caja abierta (tienda B) se rechaza.
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000003', false);
do $$
declare
  v_store constant uuid := 'a1700000-0000-4000-8000-0000000000f2';
  v_branch constant uuid := 'a1700000-0000-4000-8000-0000000000b2';
  v_supplier uuid;
begin
  insert into public.suppliers (store_id, name)
  values (v_store, 'Proveedor B') returning id into v_supplier;
  begin
    perform public.register_purchase(
      v_store, v_branch, v_supplier, null, current_date, 'efectivo',
      null, '', '',
      jsonb_build_array(jsonb_build_object(
        'name', 'Cuaderno', 'quantity', 1, 'unit_cost', 10)),
      'finanzas-b-sin-caja');
    raise exception 'FALLO: compra en efectivo sin caja abierta aceptada';
  exception when others then
    if sqlerrm not like '%Abre la caja%' then raise; end if;
  end;
  -- Aislamiento: owner B no ve compras ni gastos de A.
  if exists (select 1 from public.purchases
              where store_id = 'a1700000-0000-4000-8000-0000000000f1')
     or exists (select 1 from public.expenses
                 where store_id = 'a1700000-0000-4000-8000-0000000000f1')
     or exists (select 1 from public.purchase_items
                 where store_id = 'a1700000-0000-4000-8000-0000000000f1')
  then
    raise exception 'FALLO: owner B ve finanzas del establecimiento A';
  end if;
  begin
    perform public.register_expense(
      'a1700000-0000-4000-8000-0000000000f1',
      'a1700000-0000-4000-8000-0000000000b1',
      null, 'Gas', 'Intruso', 10, current_date, 'transferencia', '',
      null, 'finanzas-intruso');
    raise exception 'FALLO: owner B registró gasto en A';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
end $$;
reset role;

-- Staff sin permiso: ni ve ni registra. Perfil inventario: compra sí,
-- cancelar no, gastos no.
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000004', false);
do $$
declare
  v_store constant uuid := 'a1700000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1700000-0000-4000-8000-0000000000b1';
begin
  if exists (select 1 from public.purchases where store_id = v_store)
     or exists (select 1 from public.expenses where store_id = v_store)
  then
    raise exception 'FALLO: staff sin permiso ve compras/gastos';
  end if;
  begin
    perform public.register_purchase(
      v_store, v_branch,
      'a1700000-0000-4000-8000-0000000000e1', null, current_date,
      'transferencia', null, '', '',
      jsonb_build_array(jsonb_build_object(
        'name', 'X', 'quantity', 1, 'unit_cost', 1)),
      'finanzas-staff-compra');
    raise exception 'FALLO: staff sin permiso registró compra';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
  begin
    perform public.register_expense(
      v_store, v_branch, null, 'Gas', 'X', 10, current_date,
      'transferencia', '', null, 'finanzas-staff-gasto');
    raise exception 'FALLO: staff sin permiso registró gasto';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
end $$;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000005', false);
do $$
declare
  v_store constant uuid := 'a1700000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1700000-0000-4000-8000-0000000000b1';
  v_result jsonb;
  v_purchase uuid;
begin
  v_result := public.register_purchase(
    v_store, v_branch, 'a1700000-0000-4000-8000-0000000000e1', null,
    current_date, 'transferencia', null, '', '',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'a1700000-0000-4000-8000-0000000000d1',
      'quantity', 1, 'unit_cost', 15)),
    'finanzas-inventario-compra');
  v_purchase := (v_result ->> 'purchase_id')::uuid;
  begin
    perform public.cancel_purchase(v_purchase, 'Me equivoqué');
    raise exception 'FALLO: perfil inventario canceló una compra';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
  begin
    perform public.register_expense(
      v_store, v_branch, null, 'Gas', 'X', 10, current_date,
      'transferencia', '', null, 'finanzas-inventario-gasto');
    raise exception 'FALLO: perfil inventario registró un gasto';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
end $$;
reset role;

-- Superadministrador: no ve ni toca finanzas de tiendas ajenas.
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000001', false);
do $$
begin
  if exists (select 1 from public.purchases)
     or exists (select 1 from public.expenses) then
    raise exception 'FALLO: superadministrador ve finanzas ajenas';
  end if;
  begin
    perform public.register_expense(
      'a1700000-0000-4000-8000-0000000000f1',
      'a1700000-0000-4000-8000-0000000000b1',
      null, 'Gas', 'X', 10, current_date, 'transferencia', '', null,
      'finanzas-super-gasto');
    raise exception 'FALLO: superadministrador registró gasto ajeno';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
end $$;
reset role;

-- Comprobantes en Storage: privado por tienda y permiso.
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000002', false);
insert into storage.objects (bucket_id, name)
values ('store-media',
        'a1700000-0000-4000-8000-0000000000f1/comprobantes/recibo.jpg');
do $$
begin
  if not exists (select 1 from storage.objects
                  where name like '%/comprobantes/recibo.jpg') then
    raise exception 'FALLO: owner no lee su comprobante';
  end if;
  begin
    insert into storage.objects (bucket_id, name)
    values ('store-media',
      'a1700000-0000-4000-8000-0000000000f2/comprobantes/ajeno.jpg');
    raise exception 'FALLO: owner subió comprobante a otra tienda';
  exception when others then
    if sqlerrm not like '%row-level security%'
       and sqlerrm not like '%violates%' then raise; end if;
  end;
end $$;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000004', false);
do $$
begin
  if exists (select 1 from storage.objects
              where name like '%/comprobantes/%') then
    raise exception 'FALLO: staff sin gastos.ver lee comprobantes';
  end if;
end $$;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000003', false);
do $$
begin
  if exists (select 1 from storage.objects
              where name like '%/comprobantes/%') then
    raise exception 'FALLO: owner B lee comprobantes de A';
  end if;
end $$;
reset role;

-- Anon: sin tablas financieras y comprobante nunca público.
set role anon;
select set_config('app.current_user_id', '', false);
do $$
begin
  begin
    perform 1 from public.purchases limit 1;
    raise exception 'FALLO: anon lee compras';
  exception when others then
    if sqlerrm not like '%permission denied%' then raise; end if;
  end;
  begin
    perform 1 from public.expenses limit 1;
    raise exception 'FALLO: anon lee gastos';
  exception when others then
    if sqlerrm not like '%permission denied%' then raise; end if;
  end;
  if exists (select 1 from storage.objects
              where name like '%/comprobantes/%') then
    raise exception 'FALLO: comprobante legible en público';
  end if;
  if exists (select 1 from public.marketplace_products
              where name = 'Tortilla de maíz') then
    raise exception 'FALLO: anon ve el insumo en el marketplace';
  end if;
end $$;
reset role;

-- Tienda nueva (superadministrador): módulos compras/gastos + categorías.
set role authenticated;
select set_config('app.current_user_id',
                  'a1700000-0000-4000-8000-000000000001', false);
select public.create_store_with_owner(
  'Finanzas Nueva', 'finanzas-nueva', 'cafeteria') as tienda_nueva
\gset
select set_config('app.test_tienda_nueva', :'tienda_nueva', false);
reset role;
do $$
begin
  if (select count(*) from public.store_modules
       where store_id = current_setting('app.test_tienda_nueva')::uuid
         and module_key in ('compras', 'gastos') and activated) <> 2 then
    raise exception 'FALLO: tienda nueva sin módulos compras/gastos';
  end if;
  if (select count(*) from public.expense_categories
       where store_id = current_setting('app.test_tienda_nueva')::uuid) <> 8 then
    raise exception 'FALLO: tienda nueva sin categorías de gasto';
  end if;
  if not exists (select 1 from public.audit_log
                  where action = 'register_purchase')
     or not exists (select 1 from public.audit_log
                     where action = 'cancel_purchase')
     or not exists (select 1 from public.audit_log
                     where action = 'register_expense') then
    raise exception 'FALLO: falta auditoría de compras/gastos';
  end if;
end $$;

select 'OK compras_gastos_tests' as resultado;
