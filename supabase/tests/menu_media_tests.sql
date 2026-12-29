-- Pruebas de fotos/portada/destacados (migración 20261229001400) para
-- PostgreSQL local de desarrollo. NO correr en producción: crea tiendas
-- de prueba (UUID fijos, se limpian al inicio). Correr con
-- scripts/test-sql.py (Postgres embebido con stub de Storage).
--
-- Cubre: columnas y vistas públicas (portada/logo/destacado/foto de
-- categoría), save_catalog_product con is_featured (y sin pisarlo al
-- importar), guarda anti-referencia cruzada, bucket privado con límite
-- de tipo/tamaño, y políticas de Storage: anon solo lee fotos
-- referenciadas por tienda pública, el dueño sube/borra las de su
-- tienda y un ajeno no puede tocarlas.

delete from storage.objects
 where name like 'a1400000-%';
delete from public.products
 where store_id in (select id from public.stores
                     where slug like 'prueba-media-%');
delete from public.stores where slug like 'prueba-media-%';
delete from auth.users where email like '%@media.test.mx';

insert into auth.users (id, email) values
  ('a1400000-0000-4000-8000-000000000001', 'owner@media.test.mx'),
  ('a1400000-0000-4000-8000-000000000002', 'ajeno@media.test.mx');

-- Tienda A pública con portada/logo; tienda B privada.
insert into public.stores
  (id, slug, name, sector, is_active, is_public, is_open,
   accepts_public_requests, public_payment_methods, offers_pickup,
   cover_image_url, logo_image_url)
values
  ('a1400000-0000-4000-8000-0000000000f1', 'prueba-media-a',
   'Café Media', 'cafeteria', true, true, true, true,
   array['efectivo'], true,
   'storage://store-media/a1400000-0000-4000-8000-0000000000f1/portada/portada.webp',
   'storage://store-media/a1400000-0000-4000-8000-0000000000f1/logo/logo.webp'),
  ('a1400000-0000-4000-8000-0000000000f2', 'prueba-media-b',
   'Tienda Privada', 'cafeteria', true, false, false, false,
   array['efectivo'], true,
   'storage://store-media/a1400000-0000-4000-8000-0000000000f2/portada/portada.webp',
   null);

insert into public.branches (id, store_id, name) values
  ('a1400000-0000-4000-8000-0000000000b1',
   'a1400000-0000-4000-8000-0000000000f1', 'Principal');

insert into public.store_members (store_id, user_id, role) values
  ('a1400000-0000-4000-8000-0000000000f1',
   'a1400000-0000-4000-8000-000000000001', 'owner');

insert into public.categories (id, store_id, name, image_url) values
  ('a1400000-0000-4000-8000-0000000000c1',
   'a1400000-0000-4000-8000-0000000000f1', 'Bebidas',
   'storage://store-media/a1400000-0000-4000-8000-0000000000f1/categorias/bebidas.webp');

insert into public.products
  (id, store_id, category_id, name, price, is_available, is_featured,
   track_inventory, image_url)
values
  ('a1400000-0000-4000-8000-000000000101',
   'a1400000-0000-4000-8000-0000000000f1',
   'a1400000-0000-4000-8000-0000000000c1',
   'Café americano', 35, true, true, false,
   'storage://store-media/a1400000-0000-4000-8000-0000000000f1/productos/cafe.webp'),
  ('a1400000-0000-4000-8000-000000000102',
   'a1400000-0000-4000-8000-0000000000f1',
   'a1400000-0000-4000-8000-0000000000c1',
   'Tlayuda', 80, true, false, false, null);

-- Objetos en el bucket: referenciados, sin referencia y de tienda privada.
insert into storage.objects (bucket_id, name) values
  ('store-media',
   'a1400000-0000-4000-8000-0000000000f1/portada/portada.webp'),
  ('store-media',
   'a1400000-0000-4000-8000-0000000000f1/logo/logo.webp'),
  ('store-media',
   'a1400000-0000-4000-8000-0000000000f1/productos/cafe.webp'),
  ('store-media',
   'a1400000-0000-4000-8000-0000000000f1/categorias/bebidas.webp'),
  ('store-media',
   'a1400000-0000-4000-8000-0000000000f1/productos/sin-referencia.webp'),
  ('store-media',
   'a1400000-0000-4000-8000-0000000000f2/portada/portada.webp');

do $$
begin
  -- Bucket privado con límite de tamaño y tipos de imagen.
  if not exists (select 1 from storage.buckets
                  where id = 'store-media' and public = false
                    and file_size_limit = 5242880
                    and allowed_mime_types @> array['image/webp']) then
    raise exception 'FALLO: bucket store-media no es privado o sin límites';
  end if;
  raise notice 'OK bucket privado con límites';
end $$;

-- anon: vistas públicas con portada/logo/destacado; solo fotos referenciadas.
set role anon;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.marketplace_stores
   where slug = 'prueba-media-a'
     and cover_image_url like 'storage://store-media/%/portada/%'
     and logo_image_url like 'storage://store-media/%/logo/%';
  if v_count <> 1 then
    raise exception 'FALLO: marketplace_stores sin portada/logo';
  end if;
  select count(*) into v_count from public.marketplace_products
   where store_id = 'a1400000-0000-4000-8000-0000000000f1'
     and is_featured;
  if v_count <> 1 then
    raise exception 'FALLO: marketplace_products sin destacado';
  end if;
  select count(*) into v_count from public.marketplace_categories
   where store_id = 'a1400000-0000-4000-8000-0000000000f1'
     and image_url is not null;
  if v_count <> 1 then
    raise exception 'FALLO: marketplace_categories sin foto';
  end if;
  -- Fotos referenciadas de tienda pública: 4. Sin referencia y tienda
  -- privada: invisibles para anon aunque conozca la ruta.
  select count(*) into v_count from storage.objects
   where bucket_id = 'store-media' and name like 'a1400000-%';
  if v_count <> 4 then
    raise exception 'FALLO: anon ve % fotos, esperaba 4 referenciadas',
      v_count;
  end if;
  raise notice 'OK anon: vistas y solo fotos públicas referenciadas';
end $$;
reset role;

-- Dueño: sube y borra fotos de su tienda; guarda destacado por RPC.
set role authenticated;
select set_config('app.current_user_id',
  'a1400000-0000-4000-8000-000000000001', false);
insert into storage.objects (bucket_id, name) values
  ('store-media',
   'a1400000-0000-4000-8000-0000000000f1/productos/nueva.webp');
do $$
declare
  v_id uuid;
begin
  -- El dueño sí ve su foto aún sin referencia (panel).
  if not exists (select 1 from storage.objects
                  where name like '%/productos/nueva.webp') then
    raise exception 'FALLO: el dueño no ve su foto sin referencia';
  end if;
  v_id := public.save_catalog_product(
    'a1400000-0000-4000-8000-0000000000f1',
    jsonb_build_object(
      'id', 'a1400000-0000-4000-8000-000000000102',
      'category_id', 'a1400000-0000-4000-8000-0000000000c1',
      'name', 'Tlayuda', 'description', '', 'kind', 'producto',
      'price', 80, 'is_available', true, 'is_active', true,
      'is_featured', true),
    '[]'::jsonb, '[]'::jsonb, '[]'::jsonb);
  if not exists (select 1 from public.products
                  where id = v_id and is_featured) then
    raise exception 'FALLO: save_catalog_product no guardó is_featured';
  end if;
  -- Sin is_featured en el payload no se pisa (importar/CSV).
  perform public.save_catalog_product(
    'a1400000-0000-4000-8000-0000000000f1',
    jsonb_build_object(
      'id', 'a1400000-0000-4000-8000-000000000102',
      'category_id', 'a1400000-0000-4000-8000-0000000000c1',
      'name', 'Tlayuda', 'description', '', 'kind', 'producto',
      'price', 85, 'is_available', true, 'is_active', true),
    '[]'::jsonb, '[]'::jsonb, '[]'::jsonb);
  if not exists (select 1 from public.products
                  where id = v_id and is_featured and price = 85) then
    raise exception 'FALLO: guardar sin is_featured lo pisó';
  end if;
  raise notice 'OK dueño: sube foto y guarda destacado sin pisarlo';
end $$;
delete from storage.objects
 where name = 'a1400000-0000-4000-8000-0000000000f1/productos/nueva.webp';

-- Guarda: referenciar foto de otra tienda se rechaza.
do $$
begin
  begin
    update public.products
       set image_url =
         'storage://store-media/a1400000-0000-4000-8000-0000000000f2/productos/ajena.webp'
     where id = 'a1400000-0000-4000-8000-000000000102';
    raise exception 'FALLO: se aceptó foto de otra tienda';
  exception when others then
    if sqlerrm not like '%no pertenece a este establecimiento%' then
      raise;
    end if;
  end;
  raise notice 'OK guarda anti-referencia cruzada';
end $$;
select set_config('app.current_user_id', '', false);
reset role;

-- Ajeno sin membresía: no sube, no borra, no ve fotos sin referencia.
set role authenticated;
select set_config('app.current_user_id',
  'a1400000-0000-4000-8000-000000000002', false);
do $$
declare
  v_count integer;
begin
  begin
    insert into storage.objects (bucket_id, name) values
      ('store-media',
       'a1400000-0000-4000-8000-0000000000f1/productos/intrusa.webp');
    raise exception 'FALLO: un ajeno subió foto a otra tienda';
  exception when insufficient_privilege then
    null; -- RLS lo rechazó, como debe ser
  end;
  delete from storage.objects
   where name = 'a1400000-0000-4000-8000-0000000000f1/productos/cafe.webp';
  select count(*) into v_count from storage.objects
   where name like 'a1400000-%';
  -- Solo las 4 públicas referenciadas; el delete no borró nada.
  if v_count <> 4 then
    raise exception 'FALLO: ajeno ve/borra % fotos, esperaba 4', v_count;
  end if;
  raise notice 'OK ajeno: sin subida, borrado ni lectura privada';
end $$;
select set_config('app.current_user_id', '', false);
reset role;

select 'OK menu_media_tests' as resultado;
