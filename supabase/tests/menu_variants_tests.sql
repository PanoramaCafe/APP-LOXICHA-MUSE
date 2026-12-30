-- Pruebas del Menú/Catálogo con variantes (migración 20261229001000)
-- para PostgreSQL local/embebido. NO correr en producción.
-- Cubre: guardar producto+variantes (precio final→delta), importar sin
-- borrar, permisos, vistas públicas curadas, anon sin tablas base,
-- solicitud pública con variante (precio desde BD, variante ajena/no
-- disponible/producto no disponible/sin variante rechazados, idempotencia)
-- y POS confirm_sale con variante a precio correcto.

delete from public.operations
 where store_id in (select id from public.stores where slug like 'menu-%');
delete from public.products
 where store_id in (select id from public.stores where slug like 'menu-%');
delete from public.cash_sessions
 where store_id in (select id from public.stores where slug like 'menu-%');
delete from public.stores where slug like 'menu-%';
delete from auth.users where email like '%@menu.test.mx';

insert into auth.users (id, email) values
  ('d1000000-0000-4000-8000-000000000001', 'owner@menu.test.mx'),
  ('d1000000-0000-4000-8000-000000000002', 'staff@menu.test.mx');

insert into public.stores
  (id, slug, name, sector, municipality, state, is_active, is_public,
   is_open, accepts_public_requests, public_payment_methods)
values
  ('e1000000-0000-4000-8000-000000000001', 'menu-a', 'Menú A',
   'cafeteria', 'San Agustín Loxicha', 'Oaxaca', true, true, true, true,
   array['efectivo']),
  ('e1000000-0000-4000-8000-000000000002', 'menu-b', 'Menú B',
   'cafeteria', 'San Agustín Loxicha', 'Oaxaca', true, true, true, true,
   array['efectivo']);

insert into public.branches (id, store_id, name) values
  ('f1000000-0000-4000-8000-000000000001',
   'e1000000-0000-4000-8000-000000000001', 'Principal'),
  ('f1000000-0000-4000-8000-000000000002',
   'e1000000-0000-4000-8000-000000000002', 'Principal');

insert into public.store_members (store_id, user_id, role) values
  ('e1000000-0000-4000-8000-000000000001',
   'd1000000-0000-4000-8000-000000000001', 'owner'),
  ('e1000000-0000-4000-8000-000000000001',
   'd1000000-0000-4000-8000-000000000002', 'staff');

-- Producto de la otra tienda con variante (para rechazos cruzados).
insert into public.products (id, store_id, name, price, track_inventory)
values ('c1000000-0000-4000-8000-0000000000b1',
        'e1000000-0000-4000-8000-000000000002', 'Alitas B', 90, false);
insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available)
values ('c1000000-0000-4000-8000-0000000000b2',
        'e1000000-0000-4000-8000-000000000002',
        'c1000000-0000-4000-8000-0000000000b1', '7 piezas', 20, true);

create temp table menu_ctx (k text primary key, v text);
grant all on menu_ctx to anon, authenticated;

-- ===========================================================================
-- Guardar e importar como owner; staff sin products.write rechazado
-- ===========================================================================
set role authenticated;
select set_config('app.current_user_id',
  'd1000000-0000-4000-8000-000000000001', false); -- owner

do $$
declare
  v_store constant uuid := 'e1000000-0000-4000-8000-000000000001';
  v_product uuid;
  v_summary jsonb;
begin
  v_product := public.save_catalog_product(v_store,
    jsonb_build_object('name', 'Alitas', 'description', 'Con salsa',
      'price', 100, 'is_available', true, 'track_inventory', false),
    jsonb_build_array(
      jsonb_build_object('name', '5 piezas', 'price', 100, 'available', true),
      jsonb_build_object('name', '7 piezas', 'price', 125, 'available', true),
      jsonb_build_object('name', '10 piezas', 'price', 175, 'available', false)));
  insert into menu_ctx values ('alitas', v_product::text);
  insert into menu_ctx
    select 'alitas_7', id::text from public.product_variants
     where product_id = v_product and name = '7 piezas';
  insert into menu_ctx
    select 'alitas_10', id::text from public.product_variants
     where product_id = v_product and name = '10 piezas';

  -- Precio final 125 con base 100 => delta 25 guardado.
  if not exists (select 1 from public.product_variants
                  where product_id = v_product and name = '7 piezas'
                    and price_delta = 25 and is_available) then
    raise exception 'FALLO: delta de variante incorrecto';
  end if;
  if not exists (select 1 from public.product_variants
                  where product_id = v_product and name = '10 piezas'
                    and not is_available) then
    raise exception 'FALLO: variante no disponible no se guardó';
  end if;

  -- Producto no disponible (debe verse atenuado, no pedirse).
  perform public.save_catalog_product(v_store,
    jsonb_build_object('name', 'Pan dulce', 'price', 25,
      'is_available', false, 'track_inventory', false),
    '[]'::jsonb);
  insert into menu_ctx
    select 'pan', id::text from public.products
     where store_id = v_store and name = 'Pan dulce';

  -- Importar: crea categoría/producto/variante; no borra Alitas ni Pan.
  v_summary := public.import_catalog(v_store, jsonb_build_array(
    jsonb_build_object(
      'category_name', 'Bebidas', 'name', 'Café americano',
      'description', '', 'price', 35, 'available', true,
      'variants', jsonb_build_array(
        jsonb_build_object('name', 'Chico', 'price', 35, 'available', true),
        jsonb_build_object('name', 'Grande', 'price', 45, 'available', true)))));
  if (v_summary ->> 'new_products')::int <> 1
     or (v_summary ->> 'new_variants')::int <> 2
     or (v_summary ->> 'new_categories')::int <> 1 then
    raise exception 'FALLO: resumen de importación incorrecto: %', v_summary;
  end if;
  if not exists (select 1 from public.products
                  where store_id = v_store and name = 'Alitas')
     or not exists (select 1 from public.products
                     where store_id = v_store and name = 'Pan dulce') then
    raise exception 'FALLO: importar borró productos ausentes del archivo';
  end if;
  insert into menu_ctx
    select 'cafe', id::text from public.products
     where store_id = v_store and name = 'Café americano';
end $$;

select set_config('app.current_user_id',
  'd1000000-0000-4000-8000-000000000002', false); -- staff sin products.write

do $$
declare
  v_store constant uuid := 'e1000000-0000-4000-8000-000000000001';
begin
  begin
    perform public.save_catalog_product(v_store,
      jsonb_build_object('name', 'Hack', 'price', 1), '[]'::jsonb);
    raise exception 'FALLO: staff sin permiso guardó producto';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
  begin
    perform public.import_catalog(v_store, jsonb_build_array(
      jsonb_build_object('category_name', 'X', 'name', 'Hack',
        'price', 1, 'available', true, 'variants', '[]'::jsonb)));
    raise exception 'FALLO: staff sin permiso importó catálogo';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
end $$;

-- ===========================================================================
-- Vista pública y solicitud con variante (anon)
-- ===========================================================================
set role anon;
select set_config('app.current_user_id', '', false);

do $$
declare
  v_alitas uuid := (select v::uuid from menu_ctx where k = 'alitas');
  v_7 uuid := (select v::uuid from menu_ctx where k = 'alitas_7');
  v_10 uuid := (select v::uuid from menu_ctx where k = 'alitas_10');
  v_pan uuid := (select v::uuid from menu_ctx where k = 'pan');
  v_result jsonb;
  v_replay jsonb;
begin
  -- La vista de variantes expone precio FINAL y disponibilidad.
  if not exists (select 1 from public.marketplace_product_variants
                  where id = v_7 and price = 125 and is_available) then
    raise exception 'FALLO: vista de variantes sin precio final 125';
  end if;
  if not exists (select 1 from public.marketplace_product_variants
                  where id = v_10 and price = 175 and not is_available) then
    raise exception 'FALLO: variante no disponible no visible en la vista';
  end if;
  -- Producto no disponible visible atenuado (is_available=false).
  if not exists (select 1 from public.marketplace_products
                  where id = v_pan and not is_available) then
    raise exception 'FALLO: producto no disponible no visible en la vista';
  end if;
  -- anon NO lee la tabla base de variantes.
  begin
    perform 1 from public.product_variants limit 1;
    raise exception 'FALLO: anon pudo leer product_variants';
  exception when insufficient_privilege then null;
  end;

  -- Éxito con variante y precio manipulado: total desde BD (2 × 125).
  v_result := public.create_public_request('menu-a', 'Ana Prueba',
    '9510000011', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_alitas, 'variant_id', v_7, 'quantity', 2,
      'price', 0.01, 'unit_price', 0.01)),
    'clave-publica-menu-variante-1');
  if (v_result ->> 'total')::numeric <> 250 then
    raise exception 'FALLO: total con variante no salió de la base: %', v_result;
  end if;
  -- Idempotencia: repetir devuelve lo mismo sin duplicar.
  v_replay := public.create_public_request('menu-a', 'Ana Prueba',
    '9510000011', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_alitas, 'variant_id', v_7, 'quantity', 2)),
    'clave-publica-menu-variante-1');
  if not (v_replay ->> 'idempotent_replay')::boolean
     or v_replay ->> 'folio' <> v_result ->> 'folio' then
    raise exception 'FALLO: replay idempotente con variante incorrecto';
  end if;

  -- Variante no disponible rechazada.
  begin
    perform public.create_public_request('menu-a', 'Ana Prueba',
      '9510000012', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_10, 'quantity', 1)),
      'clave-publica-menu-variante-2');
    raise exception 'FALLO: variante no disponible fue aceptada';
  exception when others then
    if sqlerrm not like '%variante ya no está disponible%' then raise; end if;
  end;
  -- Producto con variantes sin elegir variante rechazado.
  begin
    perform public.create_public_request('menu-a', 'Ana Prueba',
      '9510000013', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'quantity', 1)),
      'clave-publica-menu-variante-3');
    raise exception 'FALLO: producto con variantes sin variante fue aceptado';
  exception when others then
    if sqlerrm not like '%Elige una variante%' then raise; end if;
  end;
  -- Variante de otra tienda rechazada.
  begin
    perform public.create_public_request('menu-a', 'Ana Prueba',
      '9510000014', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas,
        'variant_id', 'c1000000-0000-4000-8000-0000000000b2',
        'quantity', 1)),
      'clave-publica-menu-variante-4');
    raise exception 'FALLO: variante de otra tienda fue aceptada';
  exception when others then
    if sqlerrm not like '%variante ya no está disponible%' then raise; end if;
  end;
  -- Producto no disponible rechazado.
  begin
    perform public.create_public_request('menu-a', 'Ana Prueba',
      '9510000015', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_pan, 'quantity', 1)),
      'clave-publica-menu-variante-5');
    raise exception 'FALLO: producto no disponible fue aceptado';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;
end $$;

-- Snapshot de variante en la línea (como dueño de la base).
reset role;
do $$
begin
  if not exists (
    select 1 from public.operation_items oi
      join public.operations o on o.id = oi.operation_id
     where o.channel = 'marketplace'
       and oi.variant_name = '7 piezas' and oi.unit_price = 125
       and oi.quantity = 2 and oi.variant_id is not null
  ) then
    raise exception 'FALLO: snapshot de variante no quedó en operation_items';
  end if;
end $$;

-- ===========================================================================
-- POS confirm_sale con variante (owner, tarjeta para no exigir caja)
-- ===========================================================================
set role authenticated;
select set_config('app.current_user_id',
  'd1000000-0000-4000-8000-000000000001', false); -- owner

do $$
declare
  v_store constant uuid := 'e1000000-0000-4000-8000-000000000001';
  v_branch constant uuid := 'f1000000-0000-4000-8000-000000000001';
  v_alitas uuid := (select v::uuid from menu_ctx where k = 'alitas');
  v_7 uuid := (select v::uuid from menu_ctx where k = 'alitas_7');
  v_10 uuid := (select v::uuid from menu_ctx where k = 'alitas_10');
  v_cafe uuid := (select v::uuid from menu_ctx where k = 'cafe');
  v_result jsonb;
begin
  v_result := public.confirm_sale(v_store, v_branch,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
      'unit_price', 0.01)),
    0, 'tarjeta', 'clave-publica-menu-pos-1', null);
  if (v_result ->> 'total')::numeric <> 125 then
    raise exception 'FALLO: total POS con variante incorrecto: %', v_result;
  end if;
  if not exists (select 1 from public.operation_items
                  where operation_id = (v_result ->> 'operation_id')::uuid
                    and variant_id = v_7 and variant_name = '7 piezas'
                    and unit_price = 125) then
    raise exception 'FALLO: línea POS sin snapshot de variante';
  end if;

  -- Variante no disponible, sin variante y variante ajena: rechazadas.
  begin
    perform public.confirm_sale(v_store, v_branch,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_10, 'quantity', 1)),
      0, 'tarjeta', 'clave-publica-menu-pos-2', null);
    raise exception 'FALLO: POS vendió variante no disponible';
  exception when others then
    if sqlerrm not like '%no está disponible%' then raise; end if;
  end;
  begin
    perform public.confirm_sale(v_store, v_branch,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'quantity', 1)),
      0, 'tarjeta', 'clave-publica-menu-pos-3', null);
    raise exception 'FALLO: POS vendió sin elegir variante';
  exception when others then
    if sqlerrm not like '%Elige una variante%' then raise; end if;
  end;
  begin
    perform public.confirm_sale(v_store, v_branch,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas,
        'variant_id', 'c1000000-0000-4000-8000-0000000000b2',
        'quantity', 1)),
      0, 'tarjeta', 'clave-publica-menu-pos-4', null);
    raise exception 'FALLO: POS vendió variante de otra tienda';
  exception when others then
    if sqlerrm not like '%no está disponible%' then raise; end if;
  end;
  -- Producto con variantes importadas también exige variante en POS.
  begin
    perform public.confirm_sale(v_store, v_branch,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_cafe, 'quantity', 1)),
      0, 'tarjeta', 'clave-publica-menu-pos-5', null);
    raise exception 'FALLO: POS vendió café sin variante';
  exception when others then
    if sqlerrm not like '%Elige una variante%' then raise; end if;
  end;
end $$;

reset role;
select set_config('app.current_user_id', '', false);
select 'OK menu_variants_tests' as resultado;
