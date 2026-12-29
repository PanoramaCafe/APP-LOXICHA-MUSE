-- Pruebas de grupos de elección (migración 20261229001300) para PostgreSQL
-- local de desarrollo. NO correr en producción: crea tiendas y pedidos de
-- prueba (UUID fijos, se limpian al inicio). Correr con scripts/test-sql.py
-- (Postgres embebido).
--
-- Cubre: vistas públicas y anon sin tablas base, RLS products.read/write,
-- pedido público Alitas (máx. según tamaño) y Malteadas (sabor requerido,
-- +$15 en Gansito) con precio manipulado ignorado y snapshot en
-- seguimiento, rechazos (falta requerida, excede máximo, opción/grupo
-- ajenos, no disponible, duplicados, payload mal formado), editor
-- save_catalog_product con elecciones (incl. rollback), importar con
-- elecciones, POS e interno con elecciones.

delete from public.operations
 where store_id in (select id from public.stores
                     where slug like 'prueba-elecciones-%');
delete from public.products
 where store_id in (select id from public.stores
                     where slug like 'prueba-elecciones-%');
delete from public.stores where slug like 'prueba-elecciones-%';
delete from auth.users where email like '%@elecciones.test.mx';

insert into auth.users (id, email) values
  ('a1300000-0000-4000-8000-000000000001', 'owner@elecciones.test.mx'),
  ('a1300000-0000-4000-8000-000000000002', 'ajeno@elecciones.test.mx');

insert into public.stores
  (id, slug, name, sector, municipality, state, is_active, is_public,
   is_open, accepts_public_requests, public_payment_methods,
   offers_pickup)
values
  ('a1300000-0000-4000-8000-0000000000f1', 'prueba-elecciones-a',
   'Café Elecciones', 'cafeteria', 'San Agustín Loxicha', 'Oaxaca',
   true, true, true, true, array['efectivo', 'tarjeta'], true),
  ('a1300000-0000-4000-8000-0000000000f2', 'prueba-elecciones-b',
   'Otra Tienda', 'cafeteria', 'San Agustín Loxicha', 'Oaxaca',
   true, true, true, true, array['efectivo'], true);

insert into public.branches (id, store_id, name) values
  ('a1300000-0000-4000-8000-0000000000b1',
   'a1300000-0000-4000-8000-0000000000f1', 'Principal');

insert into public.store_members (store_id, user_id, role) values
  ('a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000001', 'owner');

-- Alitas: base $100; 5 pzas $100, 7 pzas $125, 10 pzas $175.
-- Malteadas: precio único $40; el sabor es grupo de elección.
insert into public.products
  (id, store_id, name, price, is_available, track_inventory) values
  ('a1300000-0000-4000-8000-000000000101',
   'a1300000-0000-4000-8000-0000000000f1', 'Alitas', 100, true, false),
  ('a1300000-0000-4000-8000-000000000102',
   'a1300000-0000-4000-8000-0000000000f1', 'Malteadas', 40, true, false),
  ('a1300000-0000-4000-8000-000000000103',
   'a1300000-0000-4000-8000-0000000000f2', 'Alitas otra tienda', 90,
   true, false);

insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available, sort_order)
values
  ('a1300000-0000-4000-8000-000000000201',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101', '5 piezas', 0, true, 0),
  ('a1300000-0000-4000-8000-000000000202',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101', '7 piezas', 25, true, 1),
  ('a1300000-0000-4000-8000-000000000203',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101', '10 piezas', 75, true, 2);

insert into public.product_choice_groups
  (id, store_id, product_id, name, kitchen_label, is_required,
   min_selections, max_selections, is_active, sort_order)
values
  ('a1300000-0000-4000-8000-000000000401',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101', 'Elige tu salsa', 'Salsas',
   true, 1, 2, true, 0),
  ('a1300000-0000-4000-8000-000000000402',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000102', 'Elige tu sabor', '',
   true, 1, 1, true, 0),
  ('a1300000-0000-4000-8000-000000000403',
   'a1300000-0000-4000-8000-0000000000f2',
   'a1300000-0000-4000-8000-000000000103', 'Elige tu salsa', 'Salsas',
   true, 1, 2, true, 0);

insert into public.product_choice_options
  (id, store_id, product_id, group_id, name, price, is_available,
   is_active, sort_order)
values
  ('a1300000-0000-4000-8000-000000000501',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101',
   'a1300000-0000-4000-8000-000000000401', 'BBQ miel', 0, true, true, 0),
  ('a1300000-0000-4000-8000-000000000502',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101',
   'a1300000-0000-4000-8000-000000000401', 'Buffalo clásica', 0, true,
   true, 1),
  ('a1300000-0000-4000-8000-000000000503',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101',
   'a1300000-0000-4000-8000-000000000401', 'habanero', 0, false, true, 2),
  ('a1300000-0000-4000-8000-000000000511',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000102',
   'a1300000-0000-4000-8000-000000000402', 'fresa', 0, true, true, 0),
  ('a1300000-0000-4000-8000-000000000512',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000102',
   'a1300000-0000-4000-8000-000000000402', 'vainilla', 0, true, true, 1),
  ('a1300000-0000-4000-8000-000000000513',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000102',
   'a1300000-0000-4000-8000-000000000402', 'chocolate', 0, true, true, 2),
  ('a1300000-0000-4000-8000-000000000514',
   'a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000102',
   'a1300000-0000-4000-8000-000000000402', 'Gansito', 15, true, true, 3),
  ('a1300000-0000-4000-8000-000000000521',
   'a1300000-0000-4000-8000-0000000000f2',
   'a1300000-0000-4000-8000-000000000103',
   'a1300000-0000-4000-8000-000000000403', 'BBQ miel', 0, true, true, 0);

-- Máximo según tamaño: 5 piezas → 1 salsa; 7 y 10 → 2.
insert into public.product_choice_variant_limits
  (store_id, product_id, group_id, variant_id, max_selections)
values
  ('a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101',
   'a1300000-0000-4000-8000-000000000401',
   'a1300000-0000-4000-8000-000000000201', 1),
  ('a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101',
   'a1300000-0000-4000-8000-000000000401',
   'a1300000-0000-4000-8000-000000000202', 2),
  ('a1300000-0000-4000-8000-0000000000f1',
   'a1300000-0000-4000-8000-000000000101',
   'a1300000-0000-4000-8000-000000000401',
   'a1300000-0000-4000-8000-000000000203', 2);

-- ===========================================================================
-- Cliente (anon)
-- ===========================================================================
set role anon;

do $$
declare
  v_alitas constant uuid := 'a1300000-0000-4000-8000-000000000101';
  v_malteadas constant uuid := 'a1300000-0000-4000-8000-000000000102';
  v_5 constant uuid := 'a1300000-0000-4000-8000-000000000201';
  v_7 constant uuid := 'a1300000-0000-4000-8000-000000000202';
  v_salsas constant uuid := 'a1300000-0000-4000-8000-000000000401';
  v_sabor constant uuid := 'a1300000-0000-4000-8000-000000000402';
  v_salsas_otra constant uuid := 'a1300000-0000-4000-8000-000000000403';
  v_bbq constant uuid := 'a1300000-0000-4000-8000-000000000501';
  v_buffalo constant uuid := 'a1300000-0000-4000-8000-000000000502';
  v_habanero constant uuid := 'a1300000-0000-4000-8000-000000000503';
  v_fresa constant uuid := 'a1300000-0000-4000-8000-000000000511';
  v_vainilla constant uuid := 'a1300000-0000-4000-8000-000000000512';
  v_gansito constant uuid := 'a1300000-0000-4000-8000-000000000514';
  v_bbq_otra constant uuid := 'a1300000-0000-4000-8000-000000000521';
  v_result jsonb;
  v_status jsonb;
begin
  -- Vistas públicas: grupo, opciones (con disponibilidad) y límites.
  if (select count(*) from public.marketplace_product_choice_groups
       where product_id = v_alitas) <> 1
     or (select count(*) from public.marketplace_product_choice_options
          where product_id = v_alitas) <> 3
     or not exists (select 1
                      from public.marketplace_product_choice_options
                     where id = v_habanero and not is_available)
     or not exists (select 1
                      from public.marketplace_product_choice_variant_limits
                     where group_id = v_salsas and variant_id = v_5
                       and max_selections = 1)
     or not exists (select 1
                      from public.marketplace_product_choice_variant_limits
                     where group_id = v_salsas and variant_id = v_7
                       and max_selections = 2) then
    raise exception 'FALLO: vistas públicas de elecciones incompletas';
  end if;

  -- anon sin tablas base.
  begin
    perform count(*) from public.product_choice_groups;
    raise exception 'FALLO: anon leyó product_choice_groups';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.product_choice_options;
    raise exception 'FALLO: anon leyó product_choice_options';
  exception when insufficient_privilege then null;
  end;

  -- Válido: Alitas 7 piezas con 2 salsas ($125) + Malteada Gansito
  -- ($40 + $15 = $55) = $180, aunque el payload manipule precios.
  v_result := public.create_public_request('prueba-elecciones-a',
    'Ana Prueba', '9510000003', 'efectivo',
    jsonb_build_array(
      jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
        'unit_price', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_salsas,
          'option_ids', jsonb_build_array(v_bbq, v_buffalo),
          'price', 999))),
      jsonb_build_object(
        'product_id', v_malteadas, 'quantity', 1, 'unit_price', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_sabor,
          'option_ids', jsonb_build_array(v_gansito))))),
    'elecciones-pedido-1', 'recoger', '', '', '');
  if (v_result ->> 'total')::numeric <> 180
     or (v_result ->> 'subtotal')::numeric <> 180 then
    raise exception 'FALLO: total con elecciones no salió de la BD: %',
      v_result;
  end if;

  -- Snapshot en seguimiento: «Salsas: BBQ miel, Buffalo clásica» y Gansito.
  v_status := public.get_public_request_status(
    (v_result ->> 'tracking_code')::uuid);
  if not exists (
    select 1 from jsonb_array_elements(v_status -> 'items') item
     where item ->> 'name' = 'Alitas'
       and item ->> 'variant_name' = '7 piezas'
       and item -> 'choices' -> 0 ->> 'label' = 'Salsas'
       and item -> 'choices' -> 0 -> 'options' -> 0 ->> 'name' = 'BBQ miel'
       and item -> 'choices' -> 0 -> 'options' -> 1 ->> 'name'
           = 'Buffalo clásica'
       and (item ->> 'unit_price')::numeric = 125)
     or not exists (
    select 1 from jsonb_array_elements(v_status -> 'items') item
     where item ->> 'name' = 'Malteadas'
       and item -> 'choices' -> 0 -> 'options' -> 0 ->> 'name' = 'Gansito'
       and (item -> 'choices' -> 0 -> 'options' -> 0 ->> 'price')::numeric
           = 15
       and (item ->> 'unit_price')::numeric = 55) then
    raise exception 'FALLO: seguimiento sin snapshot de elecciones: %',
      v_status;
  end if;

  -- Falta la elección requerida (alitas sin salsa).
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000004', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_5, 'quantity', 1)),
      'elecciones-falta-1', 'recoger', '', '', '');
    raise exception 'FALLO: alitas sin salsa fue aceptada';
  exception when others then
    if sqlerrm not like '%Elige tu salsa%' then raise; end if;
  end;

  -- Excede el máximo según tamaño: 5 piezas con 2 salsas.
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000005', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_5, 'quantity', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_salsas,
          'option_ids', jsonb_build_array(v_bbq, v_buffalo))))),
      'elecciones-excede-1', 'recoger', '', '', '');
    raise exception 'FALLO: 5 piezas con 2 salsas fue aceptado';
  exception when others then
    if sqlerrm not like '%permite hasta 1%' then raise; end if;
  end;

  -- Malteada con 2 sabores: excede máximo 1.
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000006', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_malteadas, 'quantity', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_sabor,
          'option_ids', jsonb_build_array(v_fresa, v_vainilla))))),
      'elecciones-excede-2', 'recoger', '', '', '');
    raise exception 'FALLO: malteada con 2 sabores fue aceptada';
  exception when others then
    if sqlerrm not like '%permite hasta 1%' then raise; end if;
  end;

  -- Opción ajena: sabor de malteada dentro del grupo de salsas.
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000007', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_salsas,
          'option_ids', jsonb_build_array(v_fresa))))),
      'elecciones-ajena-1', 'recoger', '', '', '');
    raise exception 'FALLO: opción ajena fue aceptada';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;

  -- Grupo ajeno: grupo de sabor en alitas; y grupo de otra tienda.
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000008', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
        'choices', jsonb_build_array(
          jsonb_build_object('group_id', v_salsas,
            'option_ids', jsonb_build_array(v_bbq)),
          jsonb_build_object('group_id', v_sabor,
            'option_ids', jsonb_build_array(v_fresa))))),
      'elecciones-ajena-2', 'recoger', '', '', '');
    raise exception 'FALLO: grupo ajeno fue aceptado';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000009', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_salsas_otra,
          'option_ids', jsonb_build_array(v_bbq_otra))))),
      'elecciones-ajena-3', 'recoger', '', '', '');
    raise exception 'FALLO: grupo de otra tienda fue aceptado';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;

  -- Opción no disponible (habanero agotada).
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000010', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_salsas,
          'option_ids', jsonb_build_array(v_habanero))))),
      'elecciones-nodisp-1', 'recoger', '', '', '');
    raise exception 'FALLO: salsa no disponible fue aceptada';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;

  -- Duplicados: misma salsa dos veces y grupo repetido.
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000011', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_salsas,
          'option_ids', jsonb_build_array(v_bbq, v_bbq))))),
      'elecciones-dup-1', 'recoger', '', '', '');
    raise exception 'FALLO: salsa duplicada fue aceptada';
  exception when others then
    if sqlerrm not like '%repetidas%' then raise; end if;
  end;
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000012', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_7, 'quantity', 1,
        'choices', jsonb_build_array(
          jsonb_build_object('group_id', v_salsas,
            'option_ids', jsonb_build_array(v_bbq)),
          jsonb_build_object('group_id', v_salsas,
            'option_ids', jsonb_build_array(v_buffalo))))),
      'elecciones-dup-2', 'recoger', '', '', '');
    raise exception 'FALLO: grupo duplicado fue aceptado';
  exception when others then
    if sqlerrm not like '%repetidas%' then raise; end if;
  end;

  -- Payload mal formado.
  begin
    perform public.create_public_request('prueba-elecciones-a',
      'Ana Prueba', '9510000013', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_malteadas, 'quantity', 1,
        'choices', jsonb_build_object('group_id', v_sabor))),
      'elecciones-mal-1', 'recoger', '', '', '');
    raise exception 'FALLO: choices mal formado fue aceptado';
  exception when others then
    if sqlerrm not like '%no son válidas%' then raise; end if;
  end;
end $$;

reset role;

-- ===========================================================================
-- Negocio (owner con products.write / sales.write / operations.write)
-- ===========================================================================
set role authenticated;
select set_config('app.current_user_id',
  'a1300000-0000-4000-8000-000000000001', false);

do $$
declare
  v_store constant uuid := 'a1300000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1300000-0000-4000-8000-0000000000b1';
  v_alitas constant uuid := 'a1300000-0000-4000-8000-000000000101';
  v_malteadas constant uuid := 'a1300000-0000-4000-8000-000000000102';
  v_5 constant uuid := 'a1300000-0000-4000-8000-000000000201';
  v_10 constant uuid := 'a1300000-0000-4000-8000-000000000203';
  v_salsas constant uuid := 'a1300000-0000-4000-8000-000000000401';
  v_sabor constant uuid := 'a1300000-0000-4000-8000-000000000402';
  v_bbq constant uuid := 'a1300000-0000-4000-8000-000000000501';
  v_buffalo constant uuid := 'a1300000-0000-4000-8000-000000000502';
  v_fresa constant uuid := 'a1300000-0000-4000-8000-000000000511';
  v_result jsonb;
  v_crepa uuid;
begin
  -- RLS: el owner sí lee sus grupos/opciones.
  if (select count(*) from public.product_choice_groups
       where store_id = v_store) <> 2 then
    raise exception 'FALLO: owner no lee sus grupos de elección';
  end if;

  -- Editor: malteadas agrega sabor mango, quita chocolate (se desactiva),
  -- conserva fresa/vainilla/Gansito con su +$15.
  perform public.save_catalog_product(v_store,
    jsonb_build_object('id', v_malteadas, 'name', 'Malteadas', 'price', 40,
      'description', 'Elaboradas con helado.', 'is_available', true,
      'track_inventory', false),
    '[]'::jsonb, '[]'::jsonb,
    jsonb_build_array(jsonb_build_object(
      'id', v_sabor, 'name', 'Elige tu sabor', 'kitchen_label', '',
      'required', true, 'min', 1, 'max', 1,
      'options', jsonb_build_array(
        jsonb_build_object('id', v_fresa, 'name', 'fresa', 'price', 0,
          'available', true),
        jsonb_build_object('name', 'vainilla', 'price', 0,
          'available', true),
        jsonb_build_object('name', 'mango', 'price', 0,
          'available', true),
        jsonb_build_object('name', 'Gansito', 'price', 15,
          'available', true)),
      'variant_limits', '[]'::jsonb)));
  if not exists (select 1 from public.product_choice_options
                  where group_id = v_sabor and name = 'mango' and is_active)
     or exists (select 1 from public.product_choice_options
                 where group_id = v_sabor and name = 'chocolate'
                   and is_active)
     or not exists (select 1 from public.product_choice_options
                     where group_id = v_sabor and name = 'Gansito'
                       and price = 15 and is_active) then
    raise exception 'FALLO: editor no guardó sabores de malteada';
  end if;

  -- Editor inválido (mínimo 3 con máximo 1): no guarda nada (rollback,
  -- ni el precio del producto cambia).
  begin
    perform public.save_catalog_product(v_store,
      jsonb_build_object('id', v_malteadas, 'name', 'Malteadas',
        'price', 41, 'is_available', true, 'track_inventory', false),
      '[]'::jsonb, '[]'::jsonb,
      jsonb_build_array(jsonb_build_object(
        'id', v_sabor, 'name', 'Elige tu sabor', 'kitchen_label', '',
        'required', true, 'min', 3, 'max', 1,
        'options', jsonb_build_array(
          jsonb_build_object('name', 'fresa', 'price', 0,
            'available', true)),
        'variant_limits', '[]'::jsonb)));
    raise exception 'FALLO: editor aceptó mínimo mayor que máximo';
  exception when others then
    if sqlerrm not like '%mínimo y el máximo%' then raise; end if;
  end;
  if (select price from public.products where id = v_malteadas) <> 40 then
    raise exception 'FALLO: guardado inválido no hizo rollback';
  end if;

  -- Importar con elecciones: crea Crepas con base máx. 2; reimportar
  -- actualiza sin duplicar; importar sin elecciones no las toca.
  v_result := public.import_catalog(v_store, jsonb_build_array(
    jsonb_build_object(
      'category_name', 'Crepas', 'name', 'Crepa dulce clásica',
      'description', '', 'price', 55, 'available', true,
      'variants', '[]'::jsonb, 'extras', '[]'::jsonb,
      'choice_groups', jsonb_build_array(jsonb_build_object(
        'name', 'Elige tu base', 'kitchen_label', 'Base',
        'required', true, 'min', 1, 'max', 2,
        'options', jsonb_build_array(
          jsonb_build_object('name', 'Nutella', 'price', 0,
            'available', true),
          jsonb_build_object('name', 'lechera', 'price', 0,
            'available', true),
          jsonb_build_object('name', 'cajeta', 'price', 0,
            'available', true)),
        'variant_limits', '[]'::jsonb)))));
  if (v_result ->> 'new_choice_groups')::integer <> 1
     or (v_result ->> 'new_choice_options')::integer <> 3 then
    raise exception 'FALLO: import_catalog no importó elecciones: %',
      v_result;
  end if;
  select id into v_crepa from public.products
   where store_id = v_store and name = 'Crepa dulce clásica';
  v_result := public.import_catalog(v_store, jsonb_build_array(
    jsonb_build_object(
      'product_id', v_crepa,
      'category_name', 'Crepas', 'name', 'Crepa dulce clásica',
      'description', '', 'price', 55, 'available', true,
      'variants', '[]'::jsonb, 'extras', '[]'::jsonb,
      'choice_groups', jsonb_build_array(jsonb_build_object(
        'name', 'Elige tu base', 'kitchen_label', 'Base',
        'required', true, 'min', 1, 'max', 2,
        'options', jsonb_build_array(
          jsonb_build_object('name', 'Nutella', 'price', 0,
            'available', true),
          jsonb_build_object('name', 'lechera', 'price', 0,
            'available', true),
          jsonb_build_object('name', 'cajeta', 'price', 0,
            'available', true)),
        'variant_limits', '[]'::jsonb)))));
  if (v_result ->> 'new_choice_groups')::integer <> 0
     or (v_result ->> 'updated_choice_groups')::integer <> 1
     or (select count(*) from public.product_choice_options o
           join public.products p on p.id = o.product_id
          where p.store_id = v_store and p.name = 'Crepa dulce clásica'
            and o.is_active) <> 3 then
    raise exception 'FALLO: reimportar elecciones duplicó: %', v_result;
  end if;
  perform public.import_catalog(v_store, jsonb_build_array(
    jsonb_build_object(
      'product_id', v_crepa,
      'category_name', 'Crepas', 'name', 'Crepa dulce clásica',
      'description', '', 'price', 55, 'available', true,
      'variants', '[]'::jsonb, 'extras', '[]'::jsonb)));
  if (select count(*) from public.product_choice_groups g
        join public.products p on p.id = g.product_id
       where p.store_id = v_store and p.name = 'Crepa dulce clásica'
         and g.is_active) <> 1 then
    raise exception 'FALLO: importar sin elecciones las desactivó';
  end if;

  -- POS: Alitas 10 piezas con 2 salsas ($175) + Malteada fresa ($40)
  -- = $215, precio manipulado ignorado.
  v_result := public.confirm_sale(v_store, v_branch,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', v_alitas, 'variant_id', v_10, 'quantity', 1,
        'unit_price', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_salsas,
          'option_ids', jsonb_build_array(v_bbq, v_buffalo)))),
      jsonb_build_object(
        'product_id', v_malteadas, 'quantity', 1, 'unit_price', 1,
        'choices', jsonb_build_array(jsonb_build_object(
          'group_id', v_sabor,
          'option_ids', jsonb_build_array(v_fresa))))),
    0, 'tarjeta', 'elecciones-pos-1', null);
  if (v_result ->> 'total')::numeric <> 215 then
    raise exception 'FALLO: POS con elecciones no cobró desde BD: %',
      v_result;
  end if;

  -- POS sin sabor: rechazado.
  begin
    perform public.confirm_sale(v_store, v_branch,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_malteadas, 'quantity', 1)),
      0, 'tarjeta', 'elecciones-pos-falta-1', null);
    raise exception 'FALLO: POS aceptó malteada sin sabor';
  exception when others then
    if sqlerrm not like '%Elige tu sabor%' then raise; end if;
  end;

  -- Pedido interno: Alitas 5 piezas con 1 salsa = $100.
  v_result := public.create_internal_operation(v_store, v_branch, 'mesa',
    'Cliente mesa', null,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_alitas, 'variant_id', v_5, 'quantity', 1,
      'unit_price', 1,
      'choices', jsonb_build_array(jsonb_build_object(
        'group_id', v_salsas,
        'option_ids', jsonb_build_array(v_bbq))))));
  if (v_result ->> 'total')::numeric <> 100
     or (v_result ->> 'status') <> 'solicitada' then
    raise exception 'FALLO: pedido interno con elecciones: %', v_result;
  end if;
end $$;

-- Sin membresía/permiso: no lee ni edita elecciones.
select set_config('app.current_user_id',
  'a1300000-0000-4000-8000-000000000002', false);

do $$
declare
  v_store constant uuid := 'a1300000-0000-4000-8000-0000000000f1';
  v_malteadas constant uuid := 'a1300000-0000-4000-8000-000000000102';
begin
  if (select count(*) from public.product_choice_groups
       where store_id = v_store) <> 0 then
    raise exception 'FALLO: ajeno leyó grupos de elección (RLS)';
  end if;
  begin
    perform public.save_catalog_product(v_store,
      jsonb_build_object('id', v_malteadas, 'name', 'Malteadas',
        'price', 1),
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb);
    raise exception 'FALLO: ajeno editó elecciones';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
end $$;

select set_config('app.current_user_id', '', false);
reset role;

-- Snapshot persistido en líneas (cocina/historial leen operation_items).
do $$
begin
  if not exists (
    select 1 from public.operation_items i
     where i.store_id = 'a1300000-0000-4000-8000-0000000000f1'
       and i.product_name = 'Alitas' and i.variant_name = '7 piezas'
       and i.unit_price = 125
       and i.choices -> 0 ->> 'label' = 'Salsas'
       and i.choices -> 0 -> 'options' -> 0 ->> 'name' = 'BBQ miel'
       and i.choices -> 0 -> 'options' -> 1 ->> 'name' = 'Buffalo clásica')
     or not exists (
    select 1 from public.operation_items i
     where i.store_id = 'a1300000-0000-4000-8000-0000000000f1'
       and i.product_name = 'Malteadas' and i.unit_price = 55
       and i.choices -> 0 -> 'options' -> 0 ->> 'name' = 'Gansito') then
    raise exception 'FALLO: snapshot de elecciones no quedó en operation_items';
  end if;
end $$;

select 'OK choice_groups_tests' as resultado;
