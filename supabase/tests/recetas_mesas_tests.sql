-- Pruebas del Bloque D: recetas, descuento de insumos y mesas
-- (migración 018) para PostgreSQL local. NO correr en producción.
-- Correr con scripts/test-sql.py (Postgres embebido).
--
-- Cubre: conversión g↔kg/ml↔L/cucharada/porción y rechazo entre
-- familias, guardar receta base/variante con factor/extra/elección,
-- descuento en POS y al entregar pedido en mesa, reversa al cancelar
-- venta, faltante registrado sin negativos (avisar) y bloqueo
-- configurable, sin permiso, aislamiento entre tiendas, superadmin y
-- anon sin acceso, mesas con RLS.

delete from public.stores where slug like 'recetas-%';
delete from auth.users where email like '%@recetas.test.mx';

insert into auth.users (id, email) values
  ('a1800000-0000-4000-8000-000000000001', 'super@recetas.test.mx'),
  ('a1800000-0000-4000-8000-000000000002', 'owner-a@recetas.test.mx'),
  ('a1800000-0000-4000-8000-000000000003', 'owner-b@recetas.test.mx'),
  ('a1800000-0000-4000-8000-000000000004', 'staff-a@recetas.test.mx');
insert into public.platform_admins (user_id)
values ('a1800000-0000-4000-8000-000000000001')
on conflict do nothing;

insert into public.stores
  (id, slug, name, sector, municipality, is_active, is_public, is_open)
values
  ('a1800000-0000-4000-8000-0000000000f1', 'recetas-a', 'Café Recetas A',
   'cafeteria', 'San Agustín Loxicha', true, true, true),
  ('a1800000-0000-4000-8000-0000000000f2', 'recetas-b', 'Café Recetas B',
   'cafeteria', 'San Agustín Loxicha', true, true, true);
insert into public.branches (id, store_id, name) values
  ('a1800000-0000-4000-8000-0000000000b1',
   'a1800000-0000-4000-8000-0000000000f1', 'Principal'),
  ('a1800000-0000-4000-8000-0000000000b2',
   'a1800000-0000-4000-8000-0000000000f2', 'Principal');
insert into public.store_members (store_id, user_id, role, profiles) values
  ('a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-000000000002', 'owner', '{}'),
  ('a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-000000000004', 'staff', '{}'),
  ('a1800000-0000-4000-8000-0000000000f2',
   'a1800000-0000-4000-8000-000000000003', 'owner', '{}');

-- Productos vendibles con receta (sin existencias de platillo) e insumos.
insert into public.products
  (id, store_id, name, price, cost, unit, is_available, track_inventory,
   is_supply)
values
  ('a1800000-0000-4000-8000-0000000000d1',
   'a1800000-0000-4000-8000-0000000000f1', 'Café americano', 45, 14,
   'pieza', true, false, false),
  ('a1800000-0000-4000-8000-0000000000d2',
   'a1800000-0000-4000-8000-0000000000f1', 'Alitas', 100, 45,
   'orden', true, false, false),
  ('a1800000-0000-4000-8000-0000000000d3',
   'a1800000-0000-4000-8000-0000000000f1', 'Café en grano', 0, 180,
   'kg', false, true, true),
  ('a1800000-0000-4000-8000-0000000000d4',
   'a1800000-0000-4000-8000-0000000000f1', 'Azúcar', 0, 24,
   'kg', false, true, true),
  ('a1800000-0000-4000-8000-0000000000d5',
   'a1800000-0000-4000-8000-0000000000f1', 'Pollo', 0, 95,
   'kg', false, true, true),
  ('a1800000-0000-4000-8000-0000000000d6',
   'a1800000-0000-4000-8000-0000000000f1', 'Salsa BBQ', 0, 60,
   'L', false, true, true),
  ('a1800000-0000-4000-8000-0000000000d7',
   'a1800000-0000-4000-8000-0000000000f2', 'Insumo tienda B', 0, 10,
   'kg', false, true, true);
insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
values
  ('a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000b1',
   'a1800000-0000-4000-8000-0000000000d3', 1),
  ('a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000b1',
   'a1800000-0000-4000-8000-0000000000d4', 1),
  ('a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000b1',
   'a1800000-0000-4000-8000-0000000000d5', 2),
  ('a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000b1',
   'a1800000-0000-4000-8000-0000000000d6', 1);
insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available, sort_order)
values
  ('a1800000-0000-4000-8000-0000000000a5',
   'a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000d2', '5 piezas', 0, true, 0),
  ('a1800000-0000-4000-8000-0000000000a6',
   'a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000d2', '10 piezas', 75, true, 1);
insert into public.product_choice_groups
  (id, store_id, product_id, name, kitchen_label, is_required,
   min_selections, max_selections)
values
  ('a1800000-0000-4000-8000-0000000000e1',
   'a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000d2', 'Elige tu salsa', 'Salsas',
   true, 1, 2);
insert into public.product_choice_options
  (id, store_id, product_id, group_id, name, price, is_available)
values
  ('a1800000-0000-4000-8000-0000000000e2',
   'a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000d2',
   'a1800000-0000-4000-8000-0000000000e1', 'BBQ', 0, true);
insert into public.restaurant_tables
  (id, store_id, branch_id, name, capacity, sort_order)
values
  ('a1800000-0000-4000-8000-0000000000c1',
   'a1800000-0000-4000-8000-0000000000f1',
   'a1800000-0000-4000-8000-0000000000b1', 'Mesa 1', 4, 1);

-- Conversión documentada.
do $$
begin
  if public.convert_recipe_quantity(18, 'g', 'kg') <> 0.018
     or public.convert_recipe_quantity(150, 'ml', 'L') <> 0.15
     or public.convert_recipe_quantity(2, 'cucharada', 'ml') <> 30
     or public.convert_recipe_quantity(3, 'porcion', 'pza') <> 3
     or public.convert_recipe_quantity(1, 'pieza', 'kg') is not null
     or public.convert_recipe_quantity(100, 'g', 'ml') is not null then
    raise exception 'FALLO: conversión de unidades de receta';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Owner A: guardar recetas y vender en POS
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a1800000-0000-4000-8000-000000000002', false);
do $$
declare
  v_store constant uuid := 'a1800000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1800000-0000-4000-8000-0000000000b1';
  v_cafe constant uuid := 'a1800000-0000-4000-8000-0000000000d1';
  v_alitas constant uuid := 'a1800000-0000-4000-8000-0000000000d2';
  v_grano constant uuid := 'a1800000-0000-4000-8000-0000000000d3';
  v_azucar constant uuid := 'a1800000-0000-4000-8000-0000000000d4';
  v_pollo constant uuid := 'a1800000-0000-4000-8000-0000000000d5';
  v_salsa constant uuid := 'a1800000-0000-4000-8000-0000000000d6';
  v_var10 constant uuid := 'a1800000-0000-4000-8000-0000000000a6';
  v_grupo constant uuid := 'a1800000-0000-4000-8000-0000000000e1';
  v_opcion constant uuid := 'a1800000-0000-4000-8000-0000000000e2';
  v_result jsonb;
  v_sale uuid;
  v_stock numeric;
begin
  perform public.save_recipe(v_store, v_cafe, null, null, null, null,
    jsonb_build_array(
      jsonb_build_object('ingredient_product_id', v_grano,
                         'quantity', 18, 'unit', 'g'),
      jsonb_build_object('ingredient_product_id', v_azucar,
                         'quantity', 10, 'unit', 'g')));
  perform public.save_recipe(v_store, v_alitas, null, null, null, null,
    jsonb_build_array(jsonb_build_object(
      'ingredient_product_id', v_pollo, 'quantity', 400, 'unit', 'g')));
  -- Factor de la orden de 10 piezas = 2 (sin ingredientes propios).
  perform public.save_recipe(v_store, v_alitas, v_var10, null, null, 2,
    '[]'::jsonb);
  -- La elección BBQ lleva 30 ml de salsa.
  perform public.save_recipe(v_store, v_alitas, null, null, v_opcion,
    null, jsonb_build_array(jsonb_build_object(
      'ingredient_product_id', v_salsa, 'quantity', 30, 'unit', 'ml')));

  -- Unidad no convertible: rechazo en español, sin guardar.
  begin
    perform public.save_recipe(v_store, v_cafe, null, null, null, null,
      jsonb_build_array(jsonb_build_object(
        'ingredient_product_id', v_grano, 'quantity', 1, 'unit', 'pieza')));
    raise exception 'FALLO: receta con unidad no convertible se guardó';
  exception when others then
    if sqlerrm not like '%no se puede convertir%' then raise; end if;
  end;
  -- Ingrediente de otra tienda: rechazo.
  begin
    perform public.save_recipe(v_store, v_cafe, null, null, null, null,
      jsonb_build_array(jsonb_build_object(
        'ingredient_product_id',
        'a1800000-0000-4000-8000-0000000000d7',
        'quantity', 10, 'unit', 'g')));
    raise exception 'FALLO: ingrediente de otra tienda se guardó';
  exception when others then
    if sqlerrm not like '%no pertenece%' then raise; end if;
  end;
  if (select count(*) from public.recipe_ingredients
       where store_id = v_store and product_id = v_cafe) <> 2 then
    raise exception 'FALLO: la receta del café cambió tras un rechazo';
  end if;

  -- POS: 2 cafés descuentan 36 g de grano y 20 g de azúcar.
  v_result := public.confirm_sale(v_store, v_branch,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_cafe, 'quantity', 2)),
    0, 'tarjeta', 'recetas-pos-cafe-1', null);
  v_sale := (v_result ->> 'operation_id')::uuid;
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_grano;
  if v_stock <> 0.964 then
    raise exception 'FALLO: descuento POS de grano (stock %)', v_stock;
  end if;
  if (select count(*) from public.recipe_consumptions
       where operation_id = v_sale and status = 'registrado') <> 2
     or not exists (select 1 from public.inventory_movements
                     where operation_id = v_sale
                       and movement_type = 'receta'
                       and recipe_consumption_id is not null) then
    raise exception 'FALLO: consumo POS sin trazabilidad';
  end if;
  if exists (select 1 from public.recipe_consumptions
              where operation_id = v_sale and unit_cost is null) then
    raise exception 'FALLO: consumo sin costo unitario vigente';
  end if;

  -- Cancelar la venta revierte ingredientes con historial.
  perform public.cancel_operation(v_sale, 'Cancelación de prueba');
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_grano;
  if v_stock <> 1
     or exists (select 1 from public.recipe_consumptions
                 where operation_id = v_sale and status = 'registrado')
     or not exists (select 1 from public.inventory_movements
                     where operation_id = v_sale
                       and movement_type = 'reversa_receta') then
    raise exception 'FALLO: reversa de receta al cancelar (stock %)', v_stock;
  end if;

  -- POS alitas 10 piezas con salsa: pollo 400 g × factor 2 = 800 g,
  -- salsa 30 ml.
  v_result := public.confirm_sale(v_store, v_branch,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_alitas, 'variant_id', v_var10, 'quantity', 1,
      'choices', jsonb_build_array(jsonb_build_object(
        'group_id', v_grupo,
        'option_ids', jsonb_build_array(v_opcion))))),
    0, 'tarjeta', 'recetas-pos-alitas-1', null);
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_pollo;
  if v_stock <> 1.2 then
    raise exception 'FALLO: factor de variante (pollo %)', v_stock;
  end if;
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_salsa;
  if v_stock <> 0.97 then
    raise exception 'FALLO: ingrediente de elección (salsa %)', v_stock;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Pedido en mesa: descuenta al entregar, no al crearlo
-- ---------------------------------------------------------------------------
do $$
declare
  v_store constant uuid := 'a1800000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1800000-0000-4000-8000-0000000000b1';
  v_cafe constant uuid := 'a1800000-0000-4000-8000-0000000000d1';
  v_grano constant uuid := 'a1800000-0000-4000-8000-0000000000d3';
  v_mesa constant uuid := 'a1800000-0000-4000-8000-0000000000c1';
  v_result jsonb;
  v_op uuid;
  v_stock numeric;
begin
  v_result := public.create_internal_operation(v_store, v_branch, 'mesa',
    'Cliente mesa', v_mesa,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_cafe, 'quantity', 1)));
  v_op := (v_result ->> 'id')::uuid;
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_grano;
  if v_stock <> 1 then
    raise exception 'FALLO: el pedido descontó antes de entregarse (%)',
      v_stock;
  end if;
  perform public.transition_operation(v_op, 'confirmada');
  perform public.transition_operation(v_op, 'en_ejecucion');
  perform public.transition_operation(v_op, 'lista');
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_grano;
  if v_stock <> 1 then
    raise exception 'FALLO: descontó antes de entregar (%)', v_stock;
  end if;
  perform public.transition_operation(v_op, 'finalizada');
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_grano;
  if v_stock <> 0.982 then
    raise exception 'FALLO: no descontó al entregar (%)', v_stock;
  end if;
  if (select table_id from public.operations where id = v_op) <> v_mesa then
    raise exception 'FALLO: el pedido no quedó ligado a la mesa';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Faltante: avisar registra sin negativos; bloquear detiene la venta
-- ---------------------------------------------------------------------------
do $$
declare
  v_store constant uuid := 'a1800000-0000-4000-8000-0000000000f1';
  v_branch constant uuid := 'a1800000-0000-4000-8000-0000000000b1';
  v_cafe constant uuid := 'a1800000-0000-4000-8000-0000000000d1';
  v_grano constant uuid := 'a1800000-0000-4000-8000-0000000000d3';
  v_result jsonb;
  v_sale uuid;
  v_stock numeric;
begin
  -- Preparación del escenario (la app ajusta por RPC; aquí directo).
  reset role;
  update public.inventory_stock set quantity = 0.01
   where branch_id = v_branch and product_id = v_grano;
  set role authenticated;
  perform set_config('app.current_user_id',
                     'a1800000-0000-4000-8000-000000000002', false);
  -- Política avisar (defecto): la venta pasa, descuenta 10 g y registra
  -- el faltante de 26 g.
  v_result := public.confirm_sale(v_store, v_branch,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_cafe, 'quantity', 2)),
    0, 'tarjeta', 'recetas-pos-faltante-1', null);
  v_sale := (v_result ->> 'operation_id')::uuid;
  select quantity into v_stock from public.inventory_stock
   where branch_id = v_branch and product_id = v_grano;
  if v_stock <> 0 then
    raise exception 'FALLO: existencias negativas o sin descontar (%)',
      v_stock;
  end if;
  if not exists (select 1 from public.recipe_consumptions
                  where operation_id = v_sale
                    and ingredient_product_id = v_grano
                    and needed_quantity = 0.036
                    and deducted_quantity = 0.01
                    and shortfall_quantity = 0.026) then
    raise exception 'FALLO: faltante no registrado con detalle';
  end if;

  -- Política bloquear: la venta completa se detiene.
  update public.stores set recipe_stock_policy = 'bloquear'
   where id = v_store;
  begin
    perform public.confirm_sale(v_store, v_branch,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_cafe, 'quantity', 1)),
      0, 'tarjeta', 'recetas-pos-bloqueo-1', null);
    raise exception 'FALLO: vendió sin existencias con bloqueo activo';
  exception when others then
    if sqlerrm not like '%Faltan insumos%' then raise; end if;
  end;
  if exists (select 1 from public.operations
              where store_id = v_store
                and idempotency_key = 'recetas-pos-bloqueo-1') then
    raise exception 'FALLO: la venta bloqueada quedó registrada';
  end if;
  update public.stores set recipe_stock_policy = 'avisar'
   where id = v_store;
  reset role;
  update public.inventory_stock set quantity = 1
   where branch_id = v_branch and product_id = v_grano;
  set role authenticated;
  perform set_config('app.current_user_id',
                     'a1800000-0000-4000-8000-000000000002', false);
end $$;

-- ---------------------------------------------------------------------------
-- Staff sin products.write no guarda recetas; sí ve mesas (operations.read)
-- ---------------------------------------------------------------------------
select set_config('app.current_user_id',
                  'a1800000-0000-4000-8000-000000000004', false);
do $$
declare
  v_store constant uuid := 'a1800000-0000-4000-8000-0000000000f1';
begin
  begin
    perform public.save_recipe(v_store,
      'a1800000-0000-4000-8000-0000000000d1', null, null, null, null,
      '[]'::jsonb);
    raise exception 'FALLO: staff guardó una receta sin permiso';
  exception when others then
    if sqlerrm not like '%Sin permiso%' then raise; end if;
  end;
  if (select count(*) from public.restaurant_tables
       where store_id = v_store) <> 1 then
    raise exception 'FALLO: staff no ve las mesas de su tienda';
  end if;
  -- Editar mesas exige settings.write: RLS lo impide en silencio (0 filas).
  update public.restaurant_tables set name = 'Mesa hackeada'
   where store_id = v_store;
  if exists (select 1 from public.restaurant_tables
              where store_id = v_store and name = 'Mesa hackeada') then
    raise exception 'FALLO: staff editó una mesa sin permiso';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Aislamiento: owner B, superadmin y anon no ven recetas/consumos de A
-- ---------------------------------------------------------------------------
select set_config('app.current_user_id',
                  'a1800000-0000-4000-8000-000000000003', false);
do $$
begin
  if exists (select 1 from public.recipe_ingredients
              where store_id = 'a1800000-0000-4000-8000-0000000000f1')
     or exists (select 1 from public.recipe_consumptions
                 where store_id = 'a1800000-0000-4000-8000-0000000000f1')
     or exists (select 1 from public.restaurant_tables
                 where store_id = 'a1800000-0000-4000-8000-0000000000f1') then
    raise exception 'FALLO: otra tienda ve recetas/mesas ajenas';
  end if;
end $$;

select set_config('app.current_user_id',
                  'a1800000-0000-4000-8000-000000000001', false);
do $$
begin
  if exists (select 1 from public.recipe_ingredients)
     or exists (select 1 from public.recipe_consumptions)
     or exists (select 1 from public.variant_recipe_factors) then
    raise exception 'FALLO: el superadministrador ve recetas de tiendas';
  end if;
end $$;

reset role;
set role anon;
do $$
begin
  begin
    perform count(*) from public.recipe_ingredients;
    raise exception 'FALLO: anon lee recetas';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.recipe_consumptions;
    raise exception 'FALLO: anon lee consumos';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'OK recetas_mesas_tests' as resultado;
