-- Pruebas de la primera pantalla en una RPC (migración 025)
-- para PostgreSQL local/embebido. NO correr en producción.
-- Cubre: anon puede ejecutarla, tiendas de todos los giros pero
-- catálogo solo de comida, tienda no pública fuera, producto de otro
-- giro fuera, sin columnas internas (costo/SKU/stock) y forma JSON
-- con las 8 llaves que espera el frontend.

delete from public.stores where slug like 'home-%';

insert into public.stores
  (id, slug, name, sector, municipality, is_active, is_public, is_open)
values
  ('e2500000-0000-4000-8000-000000000001', 'home-cafe', 'Home Café',
   'cafeteria', 'San Agustín Loxicha', true, true, true),
  ('e2500000-0000-4000-8000-000000000002', 'home-dental', 'Home Dental',
   'consultorio', 'San Agustín Loxicha', true, true, true),
  ('e2500000-0000-4000-8000-000000000003', 'home-oculta', 'Home Oculta',
   'restaurante', 'San Agustín Loxicha', true, false, true);

insert into public.categories (id, store_id, name, sort_order) values
  ('c2500000-0000-4000-8000-000000000001',
   'e2500000-0000-4000-8000-000000000001', 'Bebidas', 0);

insert into public.products
  (id, store_id, category_id, name, price, cost, sku, track_inventory)
values
  ('c2500000-0000-4000-8000-000000000011',
   'e2500000-0000-4000-8000-000000000001',
   'c2500000-0000-4000-8000-000000000001',
   'Café de prueba', 40, 15, 'SKU-SECRETO', false),
  ('c2500000-0000-4000-8000-000000000012',
   'e2500000-0000-4000-8000-000000000002', null,
   'Limpieza de prueba', 300, 100, null, false),
  ('c2500000-0000-4000-8000-000000000013',
   'e2500000-0000-4000-8000-000000000003', null,
   'Platillo oculto', 90, 30, null, false);

insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available)
values
  ('c2500000-0000-4000-8000-000000000021',
   'e2500000-0000-4000-8000-000000000001',
   'c2500000-0000-4000-8000-000000000011', 'Grande', 10, true);

insert into public.promotions
  (id, store_id, name, discount_type, discount_value, is_active)
values
  ('c2500000-0000-4000-8000-000000000031',
   'e2500000-0000-4000-8000-000000000001',
   'Promo de prueba', 'porcentaje', 10, true);

set role anon;
do $$
declare
  v_home jsonb := public.get_food_home();
  v_text text;
begin
  -- Forma: las 8 llaves, todas arreglos.
  if not (v_home ?& array['stores', 'products', 'categories', 'variants',
          'choice_groups', 'choice_options', 'choice_variant_limits',
          'promotions']) then
    raise exception 'FALLO: faltan llaves en get_food_home: %', v_home;
  end if;

  -- Tiendas: comida + consultorio públicos; la no pública, fuera.
  if not exists (
    select 1 from jsonb_array_elements(v_home -> 'stores') s
     where s ->> 'slug' = 'home-cafe') then
    raise exception 'FALLO: falta la tienda de comida pública';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_home -> 'stores') s
     where s ->> 'slug' = 'home-dental') then
    raise exception 'FALLO: falta la tienda de otro giro (comunidad)';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_home -> 'stores') s
     where s ->> 'slug' = 'home-oculta') then
    raise exception 'FALLO: tienda no pública expuesta';
  end if;

  -- Catálogo: solo comida pública.
  if not exists (
    select 1 from jsonb_array_elements(v_home -> 'products') p
     where p ->> 'name' = 'Café de prueba') then
    raise exception 'FALLO: falta el producto de comida';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_home -> 'products') p
     where p ->> 'name' in ('Limpieza de prueba', 'Platillo oculto')) then
    raise exception 'FALLO: producto de otro giro u oculto en la RPC';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_home -> 'variants') v
     where v ->> 'name' = 'Grande') then
    raise exception 'FALLO: falta la variante del producto de comida';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_home -> 'promotions') p
     where p ->> 'name' = 'Promo de prueba') then
    raise exception 'FALLO: falta la promoción de comida';
  end if;

  -- Nada interno: ni costo, ni SKU, ni stock en toda la respuesta.
  v_text := v_home::text;
  if v_text like '%SKU-SECRETO%' or v_text like '%"cost"%'
      or v_text like '%"sku"%' or v_text like '%min_stock%' then
    raise exception 'FALLO: la RPC expone datos internos';
  end if;
end $$;
reset role;

select 'OK primera_pantalla_rpc' as resultado;
