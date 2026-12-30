-- Pruebas de menú agrupado con extras (migración 20261229001200) para
-- PostgreSQL local de desarrollo. NO correr en producción: crea tienda y
-- pedidos de prueba (UUID fijos, se limpian al inicio). Correr con
-- scripts/test-sql.py (Postgres embebido).
--
-- Cubre: vista pública de extras, anon sin tabla base, pedido público
-- grupo·opción·extras·comentario con precio manipulado ignorado (total
-- desde BD), extra ajeno/no disponible/duplicado rechazados, snapshot en
-- operation_items y en seguimiento, editor save_catalog_product con
-- extras, importar con extras, POS confirm_sale con extras, pedido
-- interno create_internal_operation con extras, sin permiso rechazado y
-- tienda de comida nueva con módulo gastronomia activado (bug cocina).

delete from public.operations
 where store_id in (select id from public.stores
                     where slug like 'prueba-extras-%');
delete from public.products
 where store_id in (select id from public.stores
                     where slug like 'prueba-extras-%');
delete from public.stores where slug like 'prueba-extras-%';
delete from auth.users where email like '%@extras.test.mx';

insert into auth.users (id, email) values
  ('a1200000-0000-4000-8000-000000000001', 'owner@extras.test.mx'),
  ('a1200000-0000-4000-8000-000000000002', 'ajeno@extras.test.mx');

-- Desde la migración 016 create_store_with_owner es solo del
-- superadministrador; el owner de esta prueba lo es para crear la tienda
-- nueva de comida al final.
insert into public.platform_admins (user_id)
values ('a1200000-0000-4000-8000-000000000001')
on conflict (user_id) do nothing;

insert into public.stores
  (id, slug, name, sector, municipality, state, is_active, is_public,
   is_open, accepts_public_requests, public_payment_methods,
   offers_pickup)
values
  ('a1200000-0000-4000-8000-0000000000f1', 'prueba-extras-a', 'Café Extras',
   'cafeteria', 'San Agustín Loxicha', 'Oaxaca', true, true, true, true,
   array['efectivo', 'tarjeta'], true);

insert into public.branches (id, store_id, name) values
  ('a1200000-0000-4000-8000-0000000000b1',
   'a1200000-0000-4000-8000-0000000000f1', 'Principal');

insert into public.store_members (store_id, user_id, role) values
  ('a1200000-0000-4000-8000-0000000000f1',
   'a1200000-0000-4000-8000-000000000001', 'owner');

-- Grupo Tortas (base $40) con opciones quesillo $50 y tasajo con quesillo $55.
insert into public.products
  (id, store_id, name, price, is_available, track_inventory) values
  ('a1200000-0000-4000-8000-000000000101',
   'a1200000-0000-4000-8000-0000000000f1', 'Tortas', 40, true, false),
  ('a1200000-0000-4000-8000-000000000102',
   'a1200000-0000-4000-8000-0000000000f1', 'Café americano', 35, true, false);

insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available, sort_order)
values
  ('a1200000-0000-4000-8000-000000000201',
   'a1200000-0000-4000-8000-0000000000f1',
   'a1200000-0000-4000-8000-000000000101', 'quesillo', 10, true, 0),
  ('a1200000-0000-4000-8000-000000000202',
   'a1200000-0000-4000-8000-0000000000f1',
   'a1200000-0000-4000-8000-000000000101', 'tasajo con quesillo', 15, true, 1);

insert into public.product_extras
  (id, store_id, product_id, name, price, is_available, sort_order)
values
  ('a1200000-0000-4000-8000-000000000301',
   'a1200000-0000-4000-8000-0000000000f1',
   'a1200000-0000-4000-8000-000000000101', 'chorizo extra', 15, true, 0),
  ('a1200000-0000-4000-8000-000000000302',
   'a1200000-0000-4000-8000-0000000000f1',
   'a1200000-0000-4000-8000-000000000101', 'queso extra', 10, true, 1),
  ('a1200000-0000-4000-8000-000000000303',
   'a1200000-0000-4000-8000-0000000000f1',
   'a1200000-0000-4000-8000-000000000101', 'aguacate extra', 20, false, 2),
  ('a1200000-0000-4000-8000-000000000304',
   'a1200000-0000-4000-8000-0000000000f1',
   'a1200000-0000-4000-8000-000000000102', 'shot extra', 10, true, 0);

-- ===========================================================================
-- Cliente (anon)
-- ===========================================================================
set role anon;

do $$
declare
  v_tortas constant uuid := 'a1200000-0000-4000-8000-000000000101';
  v_tasajo constant uuid := 'a1200000-0000-4000-8000-000000000202';
  v_chorizo constant uuid := 'a1200000-0000-4000-8000-000000000301';
  v_aguacate constant uuid := 'a1200000-0000-4000-8000-000000000303';
  v_shot_ajeno constant uuid := 'a1200000-0000-4000-8000-000000000304';
  v_result jsonb;
  v_status jsonb;
begin
  -- Vista pública: extras del grupo con precio adicional y disponibilidad.
  if (select count(*) from public.marketplace_product_extras
       where product_id = v_tortas) <> 3
     or not exists (select 1 from public.marketplace_product_extras
                     where id = v_chorizo and price = 15 and is_available)
     or not exists (select 1 from public.marketplace_product_extras
                     where id = v_aguacate and not is_available) then
    raise exception 'FALLO: marketplace_product_extras no expone los extras';
  end if;

  -- anon sin tabla base de extras.
  begin
    perform count(*) from public.product_extras;
    raise exception 'FALLO: anon leyó product_extras';
  exception when insufficient_privilege then null;
  end;

  -- 2 × (tasajo con quesillo $55 + chorizo extra $15) = $140, aunque el
  -- payload intente manipular precios.
  v_result := public.create_public_request('prueba-extras-a', 'Ana Prueba',
    '9510000002', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_tortas, 'variant_id', v_tasajo,
      'extra_ids', jsonb_build_array(v_chorizo),
      'quantity', 2, 'note', 'sin cebolla',
      'unit_price', 1, 'price', 1, 'extra_price', 0)),
    'extras-pedido-publico-1', 'recoger', '', '', '');
  if (v_result ->> 'total')::numeric <> 140
     or (v_result ->> 'subtotal')::numeric <> 140 then
    raise exception 'FALLO: total con extras no salió de la BD: %', v_result;
  end if;

  v_status := public.get_public_request_status(
    (v_result ->> 'tracking_code')::uuid);
  if v_status -> 'items' -> 0 ->> 'name' <> 'Tortas'
     or v_status -> 'items' -> 0 ->> 'variant_name' <> 'tasajo con quesillo'
     or v_status -> 'items' -> 0 -> 'extras' -> 0 ->> 'name' <> 'chorizo extra'
     or (v_status -> 'items' -> 0 -> 'extras' -> 0 ->> 'price')::numeric <> 15
     or v_status -> 'items' -> 0 ->> 'note' <> 'sin cebolla'
     or (v_status -> 'items' -> 0 ->> 'unit_price')::numeric <> 70 then
    raise exception 'FALLO: seguimiento sin snapshot de extras: %', v_status;
  end if;

  -- Extra de otro grupo (shot del café en una torta): rechazado.
  begin
    perform public.create_public_request('prueba-extras-a', 'Ana Prueba',
      '9510000002', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tortas, 'variant_id', v_tasajo,
        'extra_ids', jsonb_build_array(v_shot_ajeno), 'quantity', 1)),
      'extras-ajeno-1', 'recoger', '', '', '');
    raise exception 'FALLO: extra ajeno fue aceptado';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;

  -- Extra no disponible: rechazado.
  begin
    perform public.create_public_request('prueba-extras-a', 'Ana Prueba',
      '9510000002', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tortas, 'variant_id', v_tasajo,
        'extra_ids', jsonb_build_array(v_aguacate), 'quantity', 1)),
      'extras-no-disponible-1', 'recoger', '', '', '');
    raise exception 'FALLO: extra no disponible fue aceptado';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;

  -- Extra duplicado: rechazado.
  begin
    perform public.create_public_request('prueba-extras-a', 'Ana Prueba',
      '9510000002', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tortas, 'variant_id', v_tasajo,
        'extra_ids', jsonb_build_array(v_chorizo, v_chorizo), 'quantity', 1)),
      'extras-duplicado-1', 'recoger', '', '', '');
    raise exception 'FALLO: extra duplicado fue aceptado';
  exception when others then
    if sqlerrm not like '%repetidos%' then raise; end if;
  end;
end $$;

reset role;

-- Snapshot persistido en la línea (unit_price incluye extras).
do $$
begin
  if not exists (
    select 1 from public.operation_items i
      join public.operations o on o.id = i.operation_id
     where o.store_id = 'a1200000-0000-4000-8000-0000000000f1'
       and i.product_name = 'Tortas'
       and i.variant_name = 'tasajo con quesillo'
       and i.unit_price = 70 and i.line_total = 140
       and i.extras -> 0 ->> 'name' = 'chorizo extra'
       and (i.extras -> 0 ->> 'price')::numeric = 15
       and i.notes = 'sin cebolla'
  ) then
    raise exception 'FALLO: snapshot de extras no quedó en operation_items';
  end if;
end $$;

-- ===========================================================================
-- Negocio (owner con products.write / operations.write / sales.write)
-- ===========================================================================
set role authenticated;
select set_config('app.current_user_id',
  'a1200000-0000-4000-8000-000000000001', false);

do $$
declare
  v_store constant uuid := 'a1200000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1200000-0000-4000-8000-0000000000b1';
  v_tortas constant uuid := 'a1200000-0000-4000-8000-000000000101';
  v_quesillo constant uuid := 'a1200000-0000-4000-8000-000000000201';
  v_tasajo constant uuid := 'a1200000-0000-4000-8000-000000000202';
  v_chorizo constant uuid := 'a1200000-0000-4000-8000-000000000301';
  v_queso constant uuid := 'a1200000-0000-4000-8000-000000000302';
  v_shot_ajeno constant uuid := 'a1200000-0000-4000-8000-000000000304';
  v_result jsonb;
  v_new_store uuid;
begin
  -- Editor: guardar grupo con extras (actualiza chorizo, quita queso/aguacate
  -- desactivándolos, crea tocino extra).
  perform public.save_catalog_product(v_store,
    jsonb_build_object('id', v_tortas, 'name', 'Tortas', 'price', 40,
      'description', 'Del fogón', 'is_available', true,
      'track_inventory', false),
    jsonb_build_array(
      jsonb_build_object('id', v_quesillo, 'name', 'quesillo',
        'price', 50, 'available', true),
      jsonb_build_object('id', v_tasajo, 'name', 'tasajo con quesillo',
        'price', 55, 'available', true)),
    jsonb_build_array(
      jsonb_build_object('id', v_chorizo, 'name', 'chorizo extra',
        'price', 15, 'available', true),
      jsonb_build_object('name', 'tocino extra',
        'price', 18, 'available', true)));
  if not exists (select 1 from public.product_extras
                  where product_id = v_tortas and name = 'tocino extra'
                    and price = 18 and is_active)
     or exists (select 1 from public.product_extras
                 where id = v_queso and is_active) then
    raise exception 'FALLO: save_catalog_product no guardó/desactivó extras';
  end if;

  -- Importar con extras (CSV ampliado): crea grupo Sándwiches + extra.
  v_result := public.import_catalog(v_store, jsonb_build_array(
    jsonb_build_object(
      'category_name', 'Sándwiches', 'name', 'Sándwiches',
      'description', '', 'price', 35, 'available', true,
      'variants', jsonb_build_array(
        jsonb_build_object('name', 'jamón', 'price', 35, 'available', true),
        jsonb_build_object('name', 'combinado', 'price', 40, 'available', true)),
      'extras', jsonb_build_array(
        jsonb_build_object('name', 'queso extra', 'price', 10,
          'available', true)))));
  if (v_result ->> 'new_extras')::integer <> 1
     or not exists (select 1 from public.product_extras e
                      join public.products p on p.id = e.product_id
                     where p.store_id = v_store and p.name = 'Sándwiches'
                       and e.name = 'queso extra' and e.price = 10) then
    raise exception 'FALLO: import_catalog no importó extras: %', v_result;
  end if;

  -- POS: quesillo $50 + chorizo extra $15 = $65 (tarjeta, sin caja).
  v_result := public.confirm_sale(v_store, v_branch,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_tortas, 'variant_id', v_quesillo,
      'extra_ids', jsonb_build_array(v_chorizo),
      'quantity', 1, 'unit_price', 1)),
    0, 'tarjeta', 'extras-pos-1', null);
  if (v_result ->> 'total')::numeric <> 65 then
    raise exception 'FALLO: POS con extras no cobró desde BD: %', v_result;
  end if;

  -- POS con extra ajeno: rechazado.
  begin
    perform public.confirm_sale(v_store, v_branch,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tortas, 'variant_id', v_quesillo,
        'extra_ids', jsonb_build_array(v_shot_ajeno), 'quantity', 1)),
      0, 'tarjeta', 'extras-pos-ajeno-1', null);
    raise exception 'FALLO: POS aceptó extra ajeno';
  exception when others then
    if sqlerrm not like '%ya no está disponible%' then raise; end if;
  end;

  -- Pedido interno de cocina con extras y comentario: $50 + $15 = $65.
  v_result := public.create_internal_operation(v_store, v_branch, 'mesa',
    'Cliente mesa', null,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_tortas, 'variant_id', v_quesillo,
      'extra_ids', jsonb_build_array(v_chorizo),
      'quantity', 1, 'note', 'bien dorada', 'unit_price', 1)));
  if (v_result ->> 'total')::numeric <> 65
     or (v_result ->> 'status') <> 'solicitada' then
    raise exception 'FALLO: pedido interno con extras: %', v_result;
  end if;

  -- Tienda de comida nueva: gastronomia nace activado (bug cocina).
  v_new_store := public.create_store_with_owner(
    'Café Nuevo Extras', 'prueba-extras-nueva', 'cafeteria', null,
    'San Agustín Loxicha', 'Oaxaca');
  if not exists (select 1 from public.store_modules
                  where store_id = v_new_store
                    and module_key = 'gastronomia' and activated) then
    raise exception 'FALLO: tienda de comida sin gastronomia activado';
  end if;
end $$;

-- Sin membresía/permiso: no puede editar extras ni crear pedidos internos.
select set_config('app.current_user_id',
  'a1200000-0000-4000-8000-000000000002', false);

do $$
declare
  v_store constant uuid := 'a1200000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1200000-0000-4000-8000-0000000000b1';
  v_tortas constant uuid := 'a1200000-0000-4000-8000-000000000101';
begin
  begin
    perform public.save_catalog_product(v_store,
      jsonb_build_object('id', v_tortas, 'name', 'Tortas', 'price', 1),
      '[]'::jsonb, '[]'::jsonb);
    raise exception 'FALLO: ajeno editó el menú/extras';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
  begin
    perform public.create_internal_operation(v_store, v_branch, 'mesa',
      'Intruso', null,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_tortas, 'quantity', 1)));
    raise exception 'FALLO: ajeno creó pedido interno';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
end $$;

select set_config('app.current_user_id', '', false);
reset role;

select 'OK menu_extras_tests' as resultado;
