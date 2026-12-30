-- Pruebas de reimportación sin duplicados (migración 015) y del script
-- docs/menus/panorama-cafe-deduplicar.sql en PostgreSQL local.
-- NO correr en producción: crea una tienda de prueba con slug
-- panorama-cafe (el que usa el script) y la limpia al inicio.

delete from public.products
 where store_id in (select id from public.stores
                     where slug in ('panorama-cafe', 'prueba-dedupe'));
delete from public.stores
 where slug in ('panorama-cafe', 'prueba-dedupe');
delete from auth.users where email like '%@dedupe.test.mx';

insert into auth.users (id, email) values
  ('a1500000-0000-4000-8000-000000000001', 'owner@dedupe.test.mx');

insert into public.stores
  (id, slug, name, sector, is_active, is_public, is_open,
   accepts_public_requests, public_payment_methods, offers_pickup)
values
  ('a1500000-0000-4000-8000-0000000000f1', 'panorama-cafe',
   'Panorama Café', 'cafeteria', true, true, true, true,
   array['efectivo'], true);

insert into public.branches (id, store_id, name) values
  ('a1500000-0000-4000-8000-0000000000b1',
   'a1500000-0000-4000-8000-0000000000f1', 'Principal');

insert into public.store_members (store_id, user_id, role) values
  ('a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-000000000001', 'owner');

insert into public.categories (id, store_id, name) values
  ('a1500000-0000-4000-8000-0000000000c1',
   'a1500000-0000-4000-8000-0000000000f1', 'Bebidas'),
  ('a1500000-0000-4000-8000-0000000000c2',
   'a1500000-0000-4000-8000-0000000000f1', 'Café'),
  ('a1500000-0000-4000-8000-0000000000c3',
   'a1500000-0000-4000-8000-0000000000f1', 'Alitas y pollo');

-- Duplicado previo: uno simple y reciente, otro completo y anterior.
-- Al reimportar sin id debe actualizarse el completo, no crear un tercero.
insert into public.products
  (id, store_id, category_id, name, description, price, is_available,
   track_inventory, image_url, is_featured, created_at, updated_at)
values
  ('a1500000-0000-4000-8000-000000000101',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-0000000000c1',
   'Agua de jamaica', '', 30, true, false, null, false,
   now(), now()),
  ('a1500000-0000-4000-8000-000000000102',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-0000000000c1',
   'Agua de jamaica', 'Elaborada con fruta natural', 30, true, false,
   'https://example.com/jamaica.webp', true,
   now() - interval '2 days', now() - interval '2 days'),
  ('a1500000-0000-4000-8000-000000000103',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-0000000000c2',
   'Capuchino', '', 40, true, false, null, false, now(), now());

insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available, sort_order)
values
  ('a1500000-0000-4000-8000-000000000201',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-000000000102', 'Grande', 10, true, 0);

insert into public.product_extras
  (id, store_id, product_id, name, price, is_available, sort_order)
values
  ('a1500000-0000-4000-8000-000000000301',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-000000000102', 'Chía', 5, true, 0);

set role authenticated;
select set_config('app.current_user_id',
  'a1500000-0000-4000-8000-000000000001', false);

do $$
declare
  v_store constant uuid := 'a1500000-0000-4000-8000-0000000000f1';
  v_payload jsonb := jsonb_build_array(
    jsonb_build_object(
      'product_id', null, 'category_id', null,
      'category_name', 'bebidas', 'name', 'AGUA DE JAMAICA',
      'description', 'Elaborada con fruta natural', 'price', 32,
      'available', true,
      'variants', jsonb_build_array(jsonb_build_object(
        'id', null, 'name', 'grande', 'price', 42, 'available', true)),
      'extras', jsonb_build_array(jsonb_build_object(
        'id', null, 'name', 'chia', 'price', 6, 'available', true))),
    jsonb_build_object(
      'product_id', null, 'category_id', null,
      'category_name', 'cafe', 'name', 'capuchino',
      'description', '', 'price', 45, 'available', true,
      'variants', '[]'::jsonb, 'extras', '[]'::jsonb));
  v_result jsonb;
  v_count integer;
begin
  -- Primera reimportación sin ids: actualiza, no crea.
  v_result := public.import_catalog(v_store, v_payload);
  if (v_result ->> 'new_products')::integer <> 0
     or (v_result ->> 'updated_products')::integer <> 2
     or (v_result ->> 'new_categories')::integer <> 0
     or (v_result ->> 'new_variants')::integer <> 0
     or (v_result ->> 'updated_variants')::integer <> 1
     or (v_result ->> 'new_extras')::integer <> 0
     or (v_result ->> 'updated_extras')::integer <> 1 then
    raise exception 'FALLO: reimportar sin id duplicó: %', v_result;
  end if;
  select count(*) into v_count from public.products
   where store_id = v_store
     and public.normalize_catalog_name(name) = 'agua de jamaica';
  if v_count <> 2 then
    raise exception 'FALLO: quedaron % Agua de jamaica, esperaba 2', v_count;
  end if;
  if not exists (
    select 1 from public.products
     where id = 'a1500000-0000-4000-8000-000000000102' and price = 32
  ) then
    raise exception 'FALLO: no se actualizó el producto más completo';
  end if;
  if not exists (
    select 1 from public.products
     where id = 'a1500000-0000-4000-8000-000000000103' and price = 45
  ) then
    raise exception 'FALLO: no casó categoría/producto sin acentos';
  end if;

  -- Segunda reimportación idéntica: sigue sin crear nada.
  v_result := public.import_catalog(v_store, v_payload);
  if (v_result ->> 'new_products')::integer <> 0
     or (select count(*) from public.products where store_id = v_store) <> 3
     or (select count(*) from public.categories where store_id = v_store) <> 3
     or (select count(*) from public.product_variants
          where store_id = v_store) <> 1
     or (select count(*) from public.product_extras
          where store_id = v_store) <> 1 then
    raise exception 'FALLO: segunda reimportación duplicó: %', v_result;
  end if;
  raise notice 'OK reimportar sin id actualiza por categoría+nombre';
end $$;

select set_config('app.current_user_id', '', false);
reset role;

-- Duplicados para el script: Alitas completa anterior vs simple reciente,
-- más un producto único que no debe tocarse.
insert into public.products
  (id, store_id, category_id, name, description, price, is_available,
   track_inventory, image_url, is_featured, created_at, updated_at)
values
  ('a1500000-0000-4000-8000-000000000104',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-0000000000c3',
   'Alitas', '', 100, true, false, null, false, now(), now()),
  ('a1500000-0000-4000-8000-000000000105',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-0000000000c3',
   'Alitas', 'Con salsa a elegir', 100, true, false,
   'https://example.com/alitas.webp', true,
   now() - interval '3 days', now() - interval '3 days'),
  ('a1500000-0000-4000-8000-000000000106',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-0000000000c3',
   'Tenders', '', 80, true, false, null, false, now(), now());

insert into public.product_variants
  (id, store_id, product_id, name, price_delta, is_available, sort_order)
values
  ('a1500000-0000-4000-8000-000000000202',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-000000000105', '5 piezas', 0, true, 0),
  ('a1500000-0000-4000-8000-000000000203',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-000000000105', '7 piezas', 25, true, 1);

insert into public.product_choice_groups
  (id, store_id, product_id, name, kitchen_label, is_required,
   min_selections, max_selections, is_active, sort_order)
values
  ('a1500000-0000-4000-8000-000000000401',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-000000000105',
   'Elige tu salsa', 'Salsas', true, 1, 2, true, 0);

insert into public.product_choice_options
  (id, store_id, product_id, group_id, name, price, is_available,
   is_active, sort_order)
values
  ('a1500000-0000-4000-8000-000000000501',
   'a1500000-0000-4000-8000-0000000000f1',
   'a1500000-0000-4000-8000-000000000105',
   'a1500000-0000-4000-8000-000000000401',
   'BBQ miel', 0, true, true, 0);

\i docs/menus/panorama-cafe-deduplicar.sql

do $$
begin
  if (select count(*) from public.products
       where store_id = 'a1500000-0000-4000-8000-0000000000f1'
         and is_active
         and public.normalize_catalog_name(name) = 'agua de jamaica') <> 1
     or (select count(*) from public.products
          where store_id = 'a1500000-0000-4000-8000-0000000000f1'
            and is_active
            and public.normalize_catalog_name(name) = 'alitas') <> 1 then
    raise exception 'FALLO: el script no dejó un activo por duplicado';
  end if;
  if not exists (select 1 from public.products
                  where id = 'a1500000-0000-4000-8000-000000000102'
                    and is_active)
     or not exists (select 1 from public.products
                     where id = 'a1500000-0000-4000-8000-000000000105'
                       and is_active)
     or not exists (select 1 from public.products
                     where id = 'a1500000-0000-4000-8000-000000000106'
                       and is_active) then
    raise exception 'FALLO: el script no conservó el más completo/único';
  end if;
  if exists (select 1 from public.products
              where id in ('a1500000-0000-4000-8000-000000000101',
                           'a1500000-0000-4000-8000-000000000104')
                and (is_active or is_available)) then
    raise exception 'FALLO: duplicados simples siguen activos';
  end if;
  raise notice 'OK script deduplica conservando el más completo';
end $$;

-- Idempotente: correrlo otra vez no desactiva nada más.
\i docs/menus/panorama-cafe-deduplicar.sql

do $$
begin
  if (select count(*) from public.products
       where store_id = 'a1500000-0000-4000-8000-0000000000f1'
         and is_active) <> 4 then
    raise exception 'FALLO: segunda corrida del script tocó productos';
  end if;
  raise notice 'OK script de deduplicación idempotente';
end $$;

select 'OK import_dedupe_tests' as resultado;
