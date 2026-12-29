-- APP RESTAURANTE — Fotos, portada/logo y destacados (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal (después de 012 y 013). Diseño en docs/MENU_DESDE_CERO.md y
-- docs/REDISENO_CLIENTE.md.
--
-- * stores.cover_image_url / logo_image_url: foto de portada y logo de la
--   vista cliente. categories.image_url: foto del carrusel de categorías.
--   products.is_featured: destacado elegido por el negocio (único
--   criterio de «Destacados»; sin ventas ni calificaciones inventadas).
-- * Las fotos subidas viven en el bucket PRIVADO `store-media`, ruta
--   <store_id>/<productos|categorias|portada|logo>/<uuid>.<ext>, y en la
--   base se guarda la referencia `storage://store-media/<ruta>` (o una
--   URL https externa pegada a mano). Nunca se guarda una URL firmada.
-- * Políticas de Storage: subir/borrar solo miembros con permiso de ESA
--   tienda (products.write para productos/categorías, settings.write
--   para portada/logo); lectura pública SOLO de fotos referenciadas por
--   un producto/categoría activo o por la portada/logo de una tienda
--   pública y activa. Una foto sin referencia o de tienda privada no se
--   puede leer en público aunque se conozca la ruta.
-- * Guarda: ninguna fila puede referenciar una foto de otra tienda.
-- * Compatibilidad: la app nueva lee con select('*'); sin esta migración
--   no hay portada/destacados y subir foto explica que falta aplicarla.

-- 1) Columnas ---------------------------------------------------------------
alter table public.stores
  add column if not exists cover_image_url text
    check (cover_image_url is null or length(cover_image_url) <= 2048),
  add column if not exists logo_image_url text
    check (logo_image_url is null or length(logo_image_url) <= 2048);

alter table public.categories
  add column if not exists image_url text
    check (image_url is null or length(image_url) <= 2048);

alter table public.products
  add column if not exists is_featured boolean not null default false;

create index if not exists products_store_featured_idx
  on public.products (store_id)
  where is_featured and is_active;

comment on column public.stores.cover_image_url is
  'Portada de la vista cliente: referencia storage://store-media/… o URL https.';
comment on column public.stores.logo_image_url is
  'Logo de la vista cliente: referencia storage://store-media/… o URL https.';
comment on column public.categories.image_url is
  'Foto de la categoría en el carrusel del cliente (o icono si falta).';
comment on column public.products.is_featured is
  'Destacado elegido por el negocio; criterio único de «Destacados».';

-- 2) Helpers de referencias de foto ------------------------------------------
-- Tienda dueña según la ruta (<store_id>/<tipo>/<archivo>); null si la
-- ruta no tiene esa forma (nunca revienta la política con un cast).
create or replace function public.store_media_store_id(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(coalesce(p_name, ''), '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

-- ¿La foto está referenciada por algo público? Solo así anon la lee.
create or replace function public.store_media_is_public(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.stores s
    where s.id = public.store_media_store_id(p_name)
      and s.is_public and s.is_active
      and (
        s.cover_image_url = 'storage://store-media/' || p_name
        or s.logo_image_url = 'storage://store-media/' || p_name
        or exists (
          select 1 from public.products p
          where p.store_id = s.id and p.is_active
            and p.image_url = 'storage://store-media/' || p_name
        )
        or exists (
          select 1 from public.categories c
          where c.store_id = s.id and c.is_active
            and c.image_url = 'storage://store-media/' || p_name
        )
      )
  );
$$;

-- ¿Puede la persona en sesión subir/borrar esta ruta? Permiso según tipo.
create or replace function public.store_media_can_write(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case split_part(coalesce(p_name, ''), '/', 2)
    when 'portada' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'logo' then public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write')
    when 'productos' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    when 'categorias' then public.has_store_permission(
      public.store_media_store_id(p_name), 'products.write')
    else false
  end
  and split_part(coalesce(p_name, ''), '/', 3) <> ''
  and p_name !~ '\.\.';
$$;

-- Lectura de miembro (panel): ver las fotos de su tienda aunque aún no
-- estén referenciadas o la tienda no sea pública.
create or replace function public.store_media_can_read_member(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_store_permission(
      public.store_media_store_id(p_name), 'products.read')
    or public.has_store_permission(
      public.store_media_store_id(p_name), 'settings.write');
$$;

revoke execute on function public.store_media_store_id(text) from public;
revoke execute on function public.store_media_is_public(text) from public;
revoke execute on function public.store_media_can_write(text) from public;
revoke execute on function public.store_media_can_read_member(text)
  from public;
grant execute on function public.store_media_store_id(text),
  public.store_media_is_public(text),
  public.store_media_can_write(text),
  public.store_media_can_read_member(text)
  to anon, authenticated;

-- 3) Guarda anti-referencia cruzada ------------------------------------------
-- Una fila solo puede referenciar fotos de su propia tienda.
create or replace function public.guard_store_media_ref()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_refs text[];
  v_ref text;
begin
  if tg_table_name = 'stores' then
    v_store_id := new.id;
    v_refs := array[new.cover_image_url, new.logo_image_url];
  else
    v_store_id := new.store_id;
    v_refs := array[new.image_url];
  end if;
  foreach v_ref in array v_refs loop
    if v_ref like 'storage://%'
       and v_ref not like 'storage://store-media/' || v_store_id || '/%' then
      raise exception 'La foto no pertenece a este establecimiento.';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists stores_media_ref_guard on public.stores;
create trigger stores_media_ref_guard
  before insert or update of cover_image_url, logo_image_url
  on public.stores
  for each row execute function public.guard_store_media_ref();

drop trigger if exists products_media_ref_guard on public.products;
create trigger products_media_ref_guard
  before insert or update of image_url
  on public.products
  for each row execute function public.guard_store_media_ref();

drop trigger if exists categories_media_ref_guard on public.categories;
create trigger categories_media_ref_guard
  before insert or update of image_url
  on public.categories
  for each row execute function public.guard_store_media_ref();

-- 4) Vistas públicas (columnas nuevas AL FINAL) -------------------------------
create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open,
  s.accepts_public_requests,
  s.public_payment_methods,
  s.offers_delivery,
  s.delivery_fee,
  s.delivery_minimum,
  s.delivery_zones,
  s.offers_pickup,
  s.offers_dine_in,
  s.prep_time_minutes,
  s.contact_phone,
  s.contact_whatsapp,
  s.cover_image_url,
  s.logo_image_url
from public.stores s
where s.is_public and s.is_active;

create or replace view public.marketplace_categories as
select
  c.id,
  c.store_id,
  c.name,
  c.sort_order,
  c.image_url
from public.categories c
join public.stores s on s.id = c.store_id
where s.is_public and s.is_active and c.is_active;

create or replace view public.marketplace_products as
select
  p.id,
  p.store_id,
  p.category_id,
  p.name,
  p.description,
  p.kind,
  p.price,
  p.unit,
  p.image_url,
  p.is_available,
  p.is_featured
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active;

revoke all on public.marketplace_stores, public.marketplace_categories,
  public.marketplace_products from public;
grant select on public.marketplace_stores, public.marketplace_categories,
  public.marketplace_products to anon, authenticated;

-- 5) Guardar producto con destacado (editor) ---------------------------------
-- Reutiliza la RPC de 5 argumentos de la migración 013 y aplica
-- is_featured solo si viene en el payload (importar/CSV no lo pisa).
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb,
  p_extras jsonb,
  p_choice_groups jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar el menú/catálogo.';
  end if;
  v_id := public.save_catalog_product(
    p_store_id, p_product, p_variants, p_extras);
  perform public.save_product_choice_groups(
    p_store_id, v_id, coalesce(p_choice_groups, '[]'::jsonb), true);
  if p_product ? 'is_featured' then
    update public.products
       set is_featured = coalesce((p_product ->> 'is_featured')::boolean, false)
     where id = v_id and store_id = p_store_id;
  end if;
  return v_id;
end;
$$;

revoke execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- 6) Bucket privado + políticas (solo donde existe Storage) ------------------
-- En el Postgres embebido de pruebas el stub crea storage.buckets/objects;
-- en un Postgres sin Storage este bloque se salta sin romper la migración.
do $$
begin
  if exists (select 1 from information_schema.tables
              where table_schema = 'storage' and table_name = 'buckets')
     and exists (select 1 from information_schema.tables
                  where table_schema = 'storage'
                    and table_name = 'objects') then
    insert into storage.buckets
      (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'store-media', 'store-media', false, 5242880,
      array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set
      public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists store_media_select_public '
      || 'on storage.objects';
    execute 'create policy store_media_select_public '
      || 'on storage.objects for select to anon, authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_is_public(name))';

    execute 'drop policy if exists store_media_select_member '
      || 'on storage.objects';
    execute 'create policy store_media_select_member '
      || 'on storage.objects for select to authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_can_read_member(name))';

    execute 'drop policy if exists store_media_insert on storage.objects';
    execute 'create policy store_media_insert '
      || 'on storage.objects for insert to authenticated '
      || 'with check (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name))';

    execute 'drop policy if exists store_media_update on storage.objects';
    execute 'create policy store_media_update '
      || 'on storage.objects for update to authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name)) '
      || 'with check (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name))';

    execute 'drop policy if exists store_media_delete on storage.objects';
    execute 'create policy store_media_delete '
      || 'on storage.objects for delete to authenticated '
      || 'using (bucket_id = ''store-media'' '
      || 'and public.store_media_can_write(name))';
  end if;
end $$;
