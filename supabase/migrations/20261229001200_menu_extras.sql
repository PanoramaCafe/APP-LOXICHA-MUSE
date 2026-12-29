-- APP RESTAURANTE — Menú agrupado con extras + corrección cocina (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el coordinador.
--
-- Decisiones (correcciones pedidas por Jordy tras probar la app):
-- * El GRUPO del menú es el producto («Tortas») y sus OPCIONES son las
--   variantes existentes con precio final propio («quesillo» $50,
--   «tasajo con quesillo» $55). No se crea una tabla de grupos paralela:
--   reagrupar = crear el grupo con opciones y desactivar los productos
--   sueltos (procedimiento en docs/MENU_AGRUPADO_EXTRAS.md, sin borrar
--   historial: operation_items guarda snapshot de nombre/opción/extras).
-- * EXTRAS nuevos (product_extras): precio ADICIONAL fijo por unidad
--   («chorizo extra» +$15, «queso extra» +$10), marcables una vez por
--   unidad. Editables con products.write (propietario/admin/empleado con
--   permiso), con disponibilidad y orden, igual que las opciones.
-- * El cliente/POS solo manda ids de extras: pertenencia al grupo,
--   disponibilidad y precio se validan y cobran DESDE LA BASE en
--   create_public_request, confirm_sale y create_internal_operation.
--   Cualquier precio manipulado en el payload se ignora.
-- * Snapshot en operation_items.extras (jsonb [{id,name,price}]);
--   unit_price ya incluye opción + extras (line_total intacto).
-- * BUG COCINA (causa raíz): el plan de prueba «basico» no incluye el
--   módulo gastronomia y create_store_with_owner solo activaba módulos
--   del plan, así que Pedidos y cocina no existía en el panel aunque la
--   alarma (consulta directa a operations) sí sonaba; además la UI caía
--   en silencio a Resumen. Corrección: tiendas de comida nacen con
--   gastronomia activado y las que ya aceptan pedidos en línea lo reciben
--   aquí (idempotente, sin tocar contracted). La UI además ya no cae en
--   silencio y la alarma abre directo en el pedido.
-- * anon sigue sin tablas base: solo la vista marketplace_product_extras.

-- 1) Extras por grupo --------------------------------------------------------
create table if not exists public.product_extras (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  product_id   uuid not null,
  name         text not null check (length(trim(name)) between 1 and 120),
  price        numeric(12,2) not null default 0 check (price >= 0),
  is_available boolean not null default true,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, store_id),
  unique (product_id, name),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index if not exists product_extras_product_idx
  on public.product_extras (product_id, sort_order);
create index if not exists product_extras_store_id_idx
  on public.product_extras (store_id);

comment on table public.product_extras is
  'Extras marcables de un grupo del menú con precio adicional por unidad (ej. chorizo extra +$15).';
comment on column public.product_extras.price is
  'Precio ADICIONAL por unidad; el servidor cobra este valor, nunca uno del cliente.';
comment on column public.product_extras.is_available is
  'Disponible para venta/pedido. is_active=false es extra retirado del menú.';

drop trigger if exists product_extras_set_updated_at on public.product_extras;
create trigger product_extras_set_updated_at
  before update on public.product_extras
  for each row execute function public.set_updated_at();
drop trigger if exists product_extras_audit on public.product_extras;
create trigger product_extras_audit
  after insert or update or delete on public.product_extras
  for each row execute function public.log_audit();

alter table public.product_extras enable row level security;
drop policy if exists product_extras_select on public.product_extras;
create policy product_extras_select on public.product_extras
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_extras_write on public.product_extras;
create policy product_extras_write on public.product_extras
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_extras from public, anon;
grant select, insert, update, delete on public.product_extras to authenticated;

-- 2) Snapshot de extras en las líneas ----------------------------------------
alter table public.operation_items
  add column if not exists extras jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'operation_items_extras_array_check'
       and conrelid = 'public.operation_items'::regclass
  ) then
    alter table public.operation_items
      add constraint operation_items_extras_array_check
      check (jsonb_typeof(extras) = 'array'
             and jsonb_array_length(extras) <= 10);
  end if;
end $$;
comment on column public.operation_items.extras is
  'Snapshot de extras de la línea [{id,name,price}] por unidad; unit_price ya los incluye.';

-- 3) Vista pública de extras (columnas curadas, sin costo/stock) -------------
create or replace view public.marketplace_product_extras as
select
  e.id,
  e.product_id,
  e.store_id,
  e.name,
  e.price,
  e.is_available,
  e.sort_order
from public.product_extras e
join public.products p
  on p.id = e.product_id and p.store_id = e.store_id
join public.stores s on s.id = e.store_id
where s.is_public and s.is_active and p.is_active and e.is_active;

revoke all on public.marketplace_product_extras from public;
grant select on public.marketplace_product_extras to anon, authenticated;

-- 4) Validación de extras de una línea (uso interno de las RPC) --------------
-- Devuelve total adicional y snapshot desde la base. Rechaza extra ajeno
-- (de otro grupo/tienda), retirado, no disponible o duplicado.
create or replace function public.validate_line_extras(
  p_store_id uuid,
  p_product_id uuid,
  p_extra_ids jsonb,
  p_product_name text default ''
)
returns table (extras_total numeric, extras_snapshot jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_distinct integer;
begin
  if p_extra_ids is null or jsonb_typeof(p_extra_ids) <> 'array' then
    raise exception 'Los extras de «%» no son válidos. Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  v_count := jsonb_array_length(p_extra_ids);
  if v_count > 10 then
    raise exception 'Cada producto puede llevar hasta 10 extras.';
  end if;
  if v_count = 0 then
    return query select 0::numeric, '[]'::jsonb;
    return;
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(p_extra_ids) e
     where e !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  ) then
    raise exception 'Un extra de «%» no es válido. Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  select count(distinct e) into v_distinct
    from jsonb_array_elements_text(p_extra_ids) e;
  if v_distinct <> v_count then
    raise exception 'Hay extras repetidos en «%». Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  if exists (
    select 1
      from jsonb_array_elements_text(p_extra_ids) wanted(id)
      left join public.product_extras e
        on e.id = wanted.id::uuid
       and e.store_id = p_store_id
       and e.product_id = p_product_id
       and e.is_active
       and e.is_available
     where e.id is null
  ) then
    raise exception 'Un extra de «%» ya no está disponible. Actualiza tu carrito e inténtalo de nuevo.',
      coalesce(nullif(p_product_name, ''), 'un producto');
  end if;
  return query
    select coalesce(sum(e.price), 0)::numeric,
           coalesce(jsonb_agg(
             jsonb_build_object('id', e.id, 'name', e.name, 'price', e.price)
             order by e.sort_order, e.name), '[]'::jsonb)
      from jsonb_array_elements_text(p_extra_ids) wanted(id)
      join public.product_extras e
        on e.id = wanted.id::uuid
       and e.store_id = p_store_id
       and e.product_id = p_product_id;
end;
$$;
revoke execute on function public.validate_line_extras(uuid, uuid, jsonb, text)
  from public, anon, authenticated;

-- 5) Guardar grupo + opciones + extras (editor del panel) --------------------
-- p_extras: [{id?, name, price (ADICIONAL), available}] — los extras
-- activos que no vengan se desactivan (no se borran).
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb,
  p_extras jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text;
  v_price numeric(12,2);
  v_category_id uuid;
  v_variant jsonb;
  v_variant_id uuid;
  v_variant_name text;
  v_variant_price numeric(12,2);
  v_seen uuid[] := '{}';
  v_order integer := 0;
  v_extra jsonb;
  v_extra_id uuid;
  v_extra_name text;
  v_extra_price numeric(12,2);
  v_seen_extras uuid[] := '{}';
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar el menú/catálogo.';
  end if;
  if p_product is null or jsonb_typeof(p_product) <> 'object' then
    raise exception 'Datos del producto no válidos.';
  end if;
  if p_variants is null or jsonb_typeof(p_variants) <> 'array'
     or jsonb_array_length(p_variants) > 50 then
    raise exception 'Las opciones no son válidas (máximo 50 por grupo).';
  end if;
  if p_extras is null or jsonb_typeof(p_extras) <> 'array'
     or jsonb_array_length(p_extras) > 50 then
    raise exception 'Los extras no son válidos (máximo 50 por grupo).';
  end if;
  v_name := trim(coalesce(p_product ->> 'name', ''));
  if length(v_name) < 1 or length(v_name) > 160 then
    raise exception 'El nombre del producto es obligatorio (máx. 160 caracteres).';
  end if;
  if jsonb_typeof(p_product -> 'price') is distinct from 'number' then
    raise exception 'El precio debe ser un número válido.';
  end if;
  v_price := (p_product ->> 'price')::numeric;
  if v_price < 0 then
    raise exception 'El precio no puede ser negativo.';
  end if;
  v_category_id := nullif(p_product ->> 'category_id', '')::uuid;
  if v_category_id is not null and not exists (
    select 1 from public.categories
     where id = v_category_id and store_id = p_store_id
  ) then
    raise exception 'La categoría no pertenece a este establecimiento.';
  end if;
  v_id := nullif(p_product ->> 'id', '')::uuid;
  if v_id is not null and not exists (
    select 1 from public.products where id = v_id and store_id = p_store_id
  ) then
    raise exception 'El producto no pertenece a este establecimiento.';
  end if;

  insert into public.products (
    id, store_id, category_id, name, description, kind, sku, price, cost,
    unit, min_stock, track_inventory, is_available, is_active, image_url)
  values (
    coalesce(v_id, gen_random_uuid()), p_store_id, v_category_id, v_name,
    coalesce(p_product ->> 'description', ''),
    case when p_product ->> 'kind' = 'servicio' then 'servicio' else 'producto' end,
    nullif(trim(coalesce(p_product ->> 'sku', '')), ''),
    v_price,
    greatest(coalesce((p_product ->> 'cost')::numeric, 0), 0),
    coalesce(nullif(trim(p_product ->> 'unit'), ''), 'pieza'),
    greatest(coalesce((p_product ->> 'min_stock')::numeric, 0), 0),
    coalesce((p_product ->> 'track_inventory')::boolean, true),
    coalesce((p_product ->> 'is_available')::boolean, true),
    coalesce((p_product ->> 'is_active')::boolean, true),
    nullif(trim(coalesce(p_product ->> 'image_url', '')), ''))
  on conflict (id) do update set
    category_id = excluded.category_id,
    name = excluded.name,
    description = excluded.description,
    kind = excluded.kind,
    sku = excluded.sku,
    price = excluded.price,
    cost = excluded.cost,
    unit = excluded.unit,
    min_stock = excluded.min_stock,
    track_inventory = excluded.track_inventory,
    is_available = excluded.is_available,
    is_active = excluded.is_active,
    image_url = excluded.image_url
  returning id into v_id;

  for v_variant in select value from jsonb_array_elements(p_variants) loop
    v_variant_name := trim(coalesce(v_variant ->> 'name', ''));
    if length(v_variant_name) < 1 or length(v_variant_name) > 120 then
      raise exception 'Cada variante necesita nombre (máx. 120 caracteres).';
    end if;
    if jsonb_typeof(v_variant -> 'price') is distinct from 'number' then
      raise exception 'El precio de la variante «%» debe ser un número válido.', v_variant_name;
    end if;
    v_variant_price := (v_variant ->> 'price')::numeric;
    if v_variant_price < 0 then
      raise exception 'El precio de la variante «%» no puede ser negativo.', v_variant_name;
    end if;
    v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
    if v_variant_id is not null and not exists (
      select 1 from public.product_variants
       where id = v_variant_id and store_id = p_store_id
         and product_id = v_id
    ) then
      raise exception 'La variante «%» no pertenece a este producto.', v_variant_name;
    end if;
    insert into public.product_variants (
      id, store_id, product_id, name, price_delta, is_available,
      is_active, sort_order)
    values (
      coalesce(v_variant_id, gen_random_uuid()), p_store_id, v_id,
      v_variant_name, v_variant_price - v_price,
      coalesce((v_variant ->> 'available')::boolean, true), true, v_order)
    on conflict (id) do update set
      name = excluded.name,
      price_delta = excluded.price_delta,
      is_available = excluded.is_available,
      is_active = true,
      sort_order = excluded.sort_order
    returning id into v_variant_id;
    v_seen := v_seen || v_variant_id;
    v_order := v_order + 1;
  end loop;

  -- Opciones que el editor quitó: se desactivan, nunca se borran.
  update public.product_variants
     set is_active = false
   where product_id = v_id and store_id = p_store_id and is_active
     and not (id = any (v_seen));

  -- Extras del grupo (precio ADICIONAL por unidad).
  v_order := 0;
  for v_extra in select value from jsonb_array_elements(p_extras) loop
    v_extra_name := trim(coalesce(v_extra ->> 'name', ''));
    if length(v_extra_name) < 1 or length(v_extra_name) > 120 then
      raise exception 'Cada extra necesita nombre (máx. 120 caracteres).';
    end if;
    if jsonb_typeof(v_extra -> 'price') is distinct from 'number' then
      raise exception 'El precio adicional del extra «%» debe ser un número válido.', v_extra_name;
    end if;
    v_extra_price := (v_extra ->> 'price')::numeric;
    if v_extra_price < 0 then
      raise exception 'El precio adicional del extra «%» no puede ser negativo.', v_extra_name;
    end if;
    v_extra_id := nullif(v_extra ->> 'id', '')::uuid;
    if v_extra_id is not null and not exists (
      select 1 from public.product_extras
       where id = v_extra_id and store_id = p_store_id
         and product_id = v_id
    ) then
      raise exception 'El extra «%» no pertenece a este grupo.', v_extra_name;
    end if;
    insert into public.product_extras (
      id, store_id, product_id, name, price, is_available,
      is_active, sort_order)
    values (
      coalesce(v_extra_id, gen_random_uuid()), p_store_id, v_id,
      v_extra_name, v_extra_price,
      coalesce((v_extra ->> 'available')::boolean, true), true, v_order)
    on conflict (id) do update set
      name = excluded.name,
      price = excluded.price,
      is_available = excluded.is_available,
      is_active = true,
      sort_order = excluded.sort_order
    returning id into v_extra_id;
    v_seen_extras := v_seen_extras || v_extra_id;
    v_order := v_order + 1;
  end loop;

  -- Extras que el editor quitó: se desactivan, nunca se borran.
  update public.product_extras
     set is_active = false
   where product_id = v_id and store_id = p_store_id and is_active
     and not (id = any (v_seen_extras));

  return v_id;
end;
$$;

-- Compatibilidad con la app anterior (3 argumentos): sin extras.
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb default '[]'::jsonb
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.save_catalog_product(p_store_id, p_product, p_variants, '[]'::jsonb);
$$;

-- 6) Importar catálogo con extras (CSV ampliado; el anterior sigue válido) ---
create or replace function public.import_catalog(
  p_store_id uuid,
  p_products jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_variant jsonb;
  v_category_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_price numeric(12,2);
  v_variant_price numeric(12,2);
  v_order integer;
  v_new_products integer := 0;
  v_updated_products integer := 0;
  v_new_variants integer := 0;
  v_updated_variants integer := 0;
  v_new_categories integer := 0;
  v_extra jsonb;
  v_extra_id uuid;
  v_new_extras integer := 0;
  v_updated_extras integer := 0;
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para importar el menú/catálogo.';
  end if;
  if p_products is null or jsonb_typeof(p_products) <> 'array'
     or jsonb_array_length(p_products) = 0
     or jsonb_array_length(p_products) > 1000 then
    raise exception 'El archivo no trae productos válidos para importar (máximo 1000).';
  end if;

  for v_entry in select value from jsonb_array_elements(p_products) loop
    if length(trim(coalesce(v_entry ->> 'name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'name', ''))) > 160
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) < 1
       or length(trim(coalesce(v_entry ->> 'category_name', ''))) > 120 then
      raise exception 'Un producto o categoría del archivo no es válido.';
    end if;
    if jsonb_typeof(v_entry -> 'price') is distinct from 'number'
       or (v_entry ->> 'price')::numeric < 0 then
      raise exception 'Precio inválido para «%».', v_entry ->> 'name';
    end if;
    v_price := (v_entry ->> 'price')::numeric;

    v_category_id := nullif(v_entry ->> 'category_id', '')::uuid;
    if v_category_id is not null then
      if not exists (select 1 from public.categories
                      where id = v_category_id and store_id = p_store_id) then
        raise exception 'Una categoría del archivo no pertenece a este establecimiento.';
      end if;
    else
      select id into v_category_id from public.categories
       where store_id = p_store_id
         and lower(name) = lower(trim(v_entry ->> 'category_name'))
       limit 1;
      if v_category_id is null then
        insert into public.categories (store_id, name)
        values (p_store_id, trim(v_entry ->> 'category_name'))
        returning id into v_category_id;
        v_new_categories := v_new_categories + 1;
      end if;
    end if;

    v_product_id := nullif(v_entry ->> 'product_id', '')::uuid;
    if v_product_id is not null then
      if not exists (select 1 from public.products
                      where id = v_product_id and store_id = p_store_id) then
        raise exception 'Un producto del archivo no pertenece a este establecimiento.';
      end if;
      update public.products set
        category_id = v_category_id,
        name = trim(v_entry ->> 'name'),
        description = coalesce(v_entry ->> 'description', ''),
        price = v_price,
        is_available = coalesce((v_entry ->> 'available')::boolean, true),
        is_active = true
      where id = v_product_id;
      v_updated_products := v_updated_products + 1;
    else
      insert into public.products (
        store_id, category_id, name, description, price, is_available)
      values (
        p_store_id, v_category_id, trim(v_entry ->> 'name'),
        coalesce(v_entry ->> 'description', ''), v_price,
        coalesce((v_entry ->> 'available')::boolean, true))
      returning id into v_product_id;
      v_new_products := v_new_products + 1;
    end if;

    v_order := 0;
    for v_variant in
      select value from jsonb_array_elements(
        coalesce(v_entry -> 'variants', '[]'::jsonb))
    loop
      if length(trim(coalesce(v_variant ->> 'name', ''))) < 1
         or length(trim(coalesce(v_variant ->> 'name', ''))) > 120
         or jsonb_typeof(v_variant -> 'price') is distinct from 'number'
         or (v_variant ->> 'price')::numeric < 0 then
        raise exception 'Una variante de «%» no es válida.', v_entry ->> 'name';
      end if;
      v_variant_price := (v_variant ->> 'price')::numeric;
      v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
      if v_variant_id is not null then
        if not exists (select 1 from public.product_variants
                        where id = v_variant_id and store_id = p_store_id
                          and product_id = v_product_id) then
          raise exception 'Una variante de «%» no pertenece a este producto.',
            v_entry ->> 'name';
        end if;
        update public.product_variants set
          name = trim(v_variant ->> 'name'),
          price_delta = v_variant_price - v_price,
          is_available = coalesce((v_variant ->> 'available')::boolean, true),
          is_active = true,
          sort_order = v_order
        where id = v_variant_id;
        v_updated_variants := v_updated_variants + 1;
      else
        insert into public.product_variants (
          store_id, product_id, name, price_delta, is_available, sort_order)
        values (
          p_store_id, v_product_id, trim(v_variant ->> 'name'),
          v_variant_price - v_price,
          coalesce((v_variant ->> 'available')::boolean, true), v_order)
        on conflict (product_id, name) do update set
          price_delta = excluded.price_delta,
          is_available = excluded.is_available,
          is_active = true,
          sort_order = excluded.sort_order;
        v_new_variants := v_new_variants + 1;
      end if;
      v_order := v_order + 1;
    end loop;

    -- Extras (columnas extra/precio_extra del CSV ampliado). Si la clave
    -- no viene (CSV anterior), los extras existentes no se tocan; nunca
    -- se desactiva ni borra un extra ausente del archivo.
    if v_entry ? 'extras' then
      if jsonb_typeof(v_entry -> 'extras') <> 'array'
         or jsonb_array_length(v_entry -> 'extras') > 50 then
        raise exception 'Los extras de «%» no son válidos.', v_entry ->> 'name';
      end if;
      v_order := 0;
      for v_extra in
        select value from jsonb_array_elements(v_entry -> 'extras')
      loop
        if length(trim(coalesce(v_extra ->> 'name', ''))) < 1
           or length(trim(coalesce(v_extra ->> 'name', ''))) > 120
           or jsonb_typeof(v_extra -> 'price') is distinct from 'number'
           or (v_extra ->> 'price')::numeric < 0 then
          raise exception 'Un extra de «%» no es válido.', v_entry ->> 'name';
        end if;
        v_extra_id := nullif(v_extra ->> 'id', '')::uuid;
        if v_extra_id is not null then
          if not exists (select 1 from public.product_extras
                          where id = v_extra_id and store_id = p_store_id
                            and product_id = v_product_id) then
            raise exception 'Un extra de «%» no pertenece a este grupo.',
              v_entry ->> 'name';
          end if;
          update public.product_extras set
            name = trim(v_extra ->> 'name'),
            price = (v_extra ->> 'price')::numeric,
            is_available = coalesce((v_extra ->> 'available')::boolean, true),
            is_active = true,
            sort_order = v_order
          where id = v_extra_id;
          v_updated_extras := v_updated_extras + 1;
        else
          insert into public.product_extras (
            store_id, product_id, name, price, is_available, sort_order)
          values (
            p_store_id, v_product_id, trim(v_extra ->> 'name'),
            (v_extra ->> 'price')::numeric,
            coalesce((v_extra ->> 'available')::boolean, true), v_order)
          on conflict (product_id, name) do update set
            price = excluded.price,
            is_available = excluded.is_available,
            is_active = true,
            sort_order = excluded.sort_order;
          v_new_extras := v_new_extras + 1;
        end if;
        v_order := v_order + 1;
      end loop;
    end if;
  end loop;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'import_catalog', 'products',
          jsonb_build_object(
            'new_products', v_new_products,
            'updated_products', v_updated_products,
            'new_variants', v_new_variants,
            'updated_variants', v_updated_variants,
            'new_categories', v_new_categories,
            'new_extras', v_new_extras,
            'updated_extras', v_updated_extras));

  return jsonb_build_object(
    'new_products', v_new_products,
    'updated_products', v_updated_products,
    'new_variants', v_new_variants,
    'updated_variants', v_updated_variants,
    'new_categories', v_new_categories,
    'new_extras', v_new_extras,
    'updated_extras', v_updated_extras);
end;
$$;

-- 7) POS con extras (precios de opción y extras desde la base) ---------------
create or replace function public.confirm_sale(
  p_store_id uuid,
  p_branch_id uuid,
  p_items jsonb,
  p_discount numeric default 0,
  p_payment_method text default 'efectivo',
  p_idempotency_key text default null,
  p_customer_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.operations%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_reserved jsonb := '{}'::jsonb;
  v_qty numeric;
  v_stock numeric;
  v_subtotal numeric(12,2) := 0;
  v_tax_rate numeric;
  v_tax numeric(12,2);
  v_total numeric(12,2);
  v_operation_id uuid;
  v_folio text;
  v_cash_session uuid;
  v_card public.loyalty_cards%rowtype;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
begin
  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar ventas.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta debe incluir al menos un producto.';
  end if;
  if coalesce(p_discount, 0) < 0 then
    raise exception 'El descuento no puede ser negativo.';
  end if;
  if p_payment_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Método de pago no válido: %.', p_payment_method;
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_customer_id is not null and not exists (
       select 1 from public.customers
        where id = p_customer_id and store_id = p_store_id and is_active) then
    raise exception 'El cliente no pertenece a este establecimiento.';
  end if;

  -- Idempotencia: repetir la misma llave devuelve la venta ya registrada.
  if p_idempotency_key is not null then
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
  end if;

  if p_payment_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = p_branch_id and store_id = p_store_id and status = 'abierta';
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  -- Validar productos/stock y calcular subtotal con precios de la base.
  -- Bloqueo en orden de product_id para evitar interbloqueos entre ventas.
  for v_item in
    select value from jsonb_array_elements(p_items)
    order by value ->> 'product_id'
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    -- Variante: obligatoria si el producto tiene variantes activas; debe
    -- pertenecer al producto y a la tienda y estar disponible. El precio
    -- siempre sale de la base (base + delta), nunca del cliente.
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'La variante elegida de "%" no está disponible.', v_product.name;
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'El precio de la variante de "%" no es válido.', v_product.name;
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id and store_id = p_store_id
                     and is_active) then
      raise exception 'Elige una variante de "%" para venderlo.', v_product.name;
    end if;
    -- Extras: solo ids; pertenencia/disponibilidad/precio desde la base.
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    if v_product.track_inventory then
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (p_store_id, p_branch_id, v_product.id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = p_branch_id and product_id = v_product.id
       for update;
      -- Reserva acumulada: varias líneas/variantes del mismo producto
      -- comparten existencias.
      if v_stock < coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                   + v_qty then
        raise exception 'Inventario insuficiente de "%": hay % y se piden %.',
          v_product.name, v_stock,
          coalesce((v_reserved ->> v_product.id::text)::numeric, 0) + v_qty;
      end if;
      v_reserved := jsonb_set(v_reserved, array[v_product.id::text],
        to_jsonb(coalesce((v_reserved ->> v_product.id::text)::numeric, 0)
                 + v_qty));
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if p_discount > v_subtotal then
    raise exception 'El descuento no puede superar el subtotal.';
  end if;
  select tax_rate into v_tax_rate from public.stores where id = p_store_id;
  v_tax := round((v_subtotal - p_discount) * coalesce(v_tax_rate, 0), 2);
  v_total := v_subtotal - p_discount + v_tax;
  v_folio := 'V-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');

  begin
    insert into public.operations
      (store_id, branch_id, customer_id, operation_type, channel, status,
       payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (p_store_id, p_branch_id, p_customer_id, 'venta', 'mostrador',
       'finalizada', 'pagada', v_subtotal, p_discount, v_tax, v_total,
       v_folio, p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    -- Carrera con la misma llave de idempotencia: devolver la venta ganadora.
    select * into v_existing from public.operations
     where store_id = p_store_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('operation_id', v_existing.id, 'folio', v_existing.folio,
                                'total', v_existing.total, 'idempotent_replay', true);
    end if;
    raise;
  end;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    v_variant_id := nullif(coalesce(v_item ->> 'variant_id',
                                    v_item ->> 'product_variant_id'), '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      v_unit_price := v_product.price + v_variant.price_delta;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot,
            left(trim(regexp_replace(
              coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g')), 200));
    if v_product.track_inventory then
      update public.inventory_stock
         set quantity = quantity - v_qty
       where branch_id = p_branch_id and product_id = v_product.id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (p_store_id, p_branch_id, v_product.id, v_operation_id, 'venta',
              -v_qty, v_stock, 'Venta ' || v_folio, auth.uid());
    end if;
  end loop;

  insert into public.payments (store_id, operation_id, method, amount, received_by)
  values (p_store_id, v_operation_id, p_payment_method, v_total, auth.uid());

  if p_payment_method = 'efectivo' and v_total > 0 then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
    values (p_store_id, v_cash_session, v_operation_id, 'venta_efectivo',
            v_total, 'Venta ' || v_folio, auth.uid());
  end if;

  -- Sello de lealtad si la venta tiene cliente con tarjeta activa.
  if p_customer_id is not null then
    select * into v_card from public.loyalty_cards
     where customer_id = p_customer_id and store_id = p_store_id and is_active
     for update;
    if found then
      update public.loyalty_cards set stamps = stamps + 1 where id = v_card.id;
      insert into public.loyalty_ledger
        (store_id, customer_id, operation_id, delta, reason, created_by)
      values (p_store_id, p_customer_id, v_operation_id, 1,
              'Sello por venta ' || v_folio, auth.uid());
    end if;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'confirm_sale', 'operations', v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_total));

  return jsonb_build_object('operation_id', v_operation_id, 'folio', v_folio,
                            'total', v_total, 'idempotent_replay', false);
end;
$$;

-- 8) Pedido público con extras (grupo · opción · extras · comentario) --------
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text,
  p_fulfillment_type text,
  p_delivery_address text,
  p_delivery_references text,
  p_table_label text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_existing public.operations%rowtype;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_note text;
  v_unit_price numeric(12,2);
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_address text;
  v_references text;
  v_table_label text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_delivery_fee numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
  v_extra_ids jsonb;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
begin
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  v_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '52' then
    v_phone := substring(v_phone from 3);
  elsif length(v_phone) = 13 and left(v_phone, 3) = '521' then
    v_phone := substring(v_phone from 4);
  end if;
  if v_phone !~ '^[0-9]{10}$' then
    raise exception 'Escribe un teléfono válido de 10 dígitos.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia') then
    raise exception 'Elige un método de pago válido.';
  end if;

  if p_fulfillment_type is null
     or p_fulfillment_type not in ('domicilio', 'recoger', 'comer_dentro') then
    raise exception 'Elige cómo quieres recibir tu pedido.';
  end if;

  -- Dirección solo para domicilio (obligatoria); en las demás formas no se
  -- guarda dirección alguna aunque el cliente la mande.
  v_address := trim(regexp_replace(
    coalesce(p_delivery_address, ''), '\s+', ' ', 'g'));
  v_references := trim(regexp_replace(
    coalesce(p_delivery_references, ''), '\s+', ' ', 'g'));
  v_table_label := trim(regexp_replace(
    coalesce(p_table_label, ''), '\s+', ' ', 'g'));
  if p_fulfillment_type = 'domicilio' then
    if length(v_address) < 8 or length(v_address) > 300
       or v_address ~ '[[:cntrl:]]' then
      raise exception 'Escribe la dirección de entrega completa (calle, número y colonia).';
    end if;
    if length(v_references) > 300 or v_references ~ '[[:cntrl:]]' then
      raise exception 'Las referencias pueden tener hasta 300 caracteres.';
    end if;
    v_table_label := null;
  elsif p_fulfillment_type = 'comer_dentro' then
    if length(v_table_label) > 60 or v_table_label ~ '[[:cntrl:]]' then
      raise exception 'La mesa indicada puede tener hasta 60 caracteres.';
    end if;
    v_address := null;
    v_references := null;
    if v_table_label = '' then v_table_label := null; end if;
  else
    v_address := null;
    v_references := null;
    v_table_label := null;
  end if;

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu pedido.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'El pedido puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null
       and coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Una variante del pedido no es válida.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto del pedido no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    if v_item ? 'note' and jsonb_typeof(v_item -> 'note') <> 'string'
       and jsonb_typeof(v_item -> 'note') <> 'null' then
      raise exception 'La nota de un producto no es válida.';
    end if;
    v_note := trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g'));
    if length(v_note) > 200 or v_note ~ '[[:cntrl:]]' then
      raise exception 'La nota de cada producto puede tener hasta 200 caracteres.';
    end if;
    -- Extras: solo ids (cualquier precio enviado se ignora).
    if v_item ? 'extra_ids' and jsonb_typeof(v_item -> 'extra_ids') <> 'array' then
      raise exception 'Los extras de un producto no son válidos. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    if jsonb_array_length(coalesce(v_item -> 'extra_ids', '[]'::jsonb)) > 10 then
      raise exception 'Cada producto puede llevar hasta 10 extras.';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(
        coalesce(v_item -> 'extra_ids', '[]'::jsonb)) e
       where e !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    ) then
      raise exception 'Un extra del pedido no es válido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;

  -- Bloqueo de la fila: serializa pedidos de esta tienda para idempotencia,
  -- antiabuso y configuración vigente (abierta/acepta/entrega/pagos).
  select * into v_store from public.stores where id = v_store.id for update;

  select * into v_existing from public.operations
   where store_id = v_store.id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.channel <> 'marketplace' then
      raise exception 'La clave de envío ya está en uso; recarga la página e inténtalo de nuevo.';
    end if;
    return jsonb_build_object(
      'folio', v_existing.folio,
      'tracking_code', v_existing.public_tracking_code,
      'subtotal', v_existing.subtotal,
      'delivery_fee', v_existing.delivery_fee,
      'total', v_existing.total,
      'fulfillment_type', v_existing.fulfillment_type,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para pedidos.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta pedidos en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para pedidos en línea.';
  end if;
  if (p_fulfillment_type = 'domicilio' and not v_store.offers_delivery)
     or (p_fulfillment_type = 'recoger' and not v_store.offers_pickup)
     or (p_fulfillment_type = 'comer_dentro' and not v_store.offers_dine_in) then
    raise exception 'Esta tienda no ofrece esa forma de entrega. Elige otra de las opciones disponibles.';
  end if;

  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir pedidos.';
  end if;

  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varios pedidos recientes a esta tienda. Espera unos minutos antes de enviar otro.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchos pedidos en poco tiempo. Inténtalo en unos minutos.';
  end if;

  -- Grupos/opciones/extras de ESA tienda, disponibles; precio desde la
  -- base. Líneas iguales (grupo+opción+extras+comentario) se suman, tope 99.
  for v_product_id, v_variant_id, v_note, v_extra_ids, v_qty in
    select (value ->> 'product_id')::uuid,
           nullif(coalesce(value ->> 'variant_id',
                           value ->> 'product_variant_id'), '')::uuid,
           trim(regexp_replace(coalesce(value ->> 'note', ''),
                               '\s+', ' ', 'g')),
           coalesce((
             select jsonb_agg(e order by e)
               from jsonb_array_elements_text(
                 coalesce(value -> 'extra_ids', '[]'::jsonb)) e
           ), '[]'::jsonb),
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2, 3, 4
     order by 1, 2, 3, 4::text
  loop
    if v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    select * into v_product from public.products
     where id = v_product_id and store_id = v_store.id
     for share;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = v_store.id
       for share;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'Una variante ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
      if v_unit_price < 0 then
        raise exception 'Un producto ya no está disponible en esta tienda. Actualiza tu carrito e inténtalo de nuevo.';
      end if;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id
                     and store_id = v_store.id and is_active) then
      raise exception 'Elige una variante (opción) de un producto de tu pedido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        v_store.id, v_product.id, v_extra_ids, v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total del pedido debe ser mayor que cero.';
  end if;

  -- Envío y mínimo desde la configuración de la tienda, nunca del cliente.
  if p_fulfillment_type = 'domicilio' then
    if v_subtotal < v_store.delivery_minimum then
      raise exception 'El pedido mínimo para envío a domicilio es de $% en productos. Agrega más productos o elige otra forma de entrega.',
        trim(to_char(v_store.delivery_minimum, 'FM999999990.00'));
    end if;
    v_delivery_fee := v_store.delivery_fee;
  end if;
  v_total := v_subtotal + v_delivery_fee;
  if v_total > 50000 then
    raise exception 'El pedido supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       customer_user_id, fulfillment_type, delivery_address,
       delivery_references, delivery_fee, table_label,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       auth.uid(), p_fulfillment_type, v_address,
       nullif(v_references, ''), v_delivery_fee, v_table_label,
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_total, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'subtotal', v_existing.subtotal,
        'delivery_fee', v_existing.delivery_fee,
        'total', v_existing.total,
        'fulfillment_type', v_existing.fulfillment_type,
        'status', v_existing.status,
        'payment_status', v_existing.payment_status,
        'store_name', v_store.name,
        'created_at', v_existing.created_at,
        'idempotent_replay', true);
    end if;
    raise;
  end;

  insert into public.operation_items
    (store_id, operation_id, product_id, product_name, quantity,
     unit_price, line_total, variant_id, variant_name, notes, extras)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty,
         p.price + coalesce(v.price_delta, 0) + ex.extras_total,
         round(agg.qty * (p.price + coalesce(v.price_delta, 0)
                          + ex.extras_total), 2),
         v.id, v.name, agg.note, ex.extras_snapshot
    from (
      select (value ->> 'product_id')::uuid as product_id,
             nullif(coalesce(value ->> 'variant_id',
                             value ->> 'product_variant_id'), '')::uuid
               as variant_id,
             trim(regexp_replace(coalesce(value ->> 'note', ''),
                                 '\s+', ' ', 'g')) as note,
             coalesce((
               select jsonb_agg(e order by e)
                 from jsonb_array_elements_text(
                   coalesce(value -> 'extra_ids', '[]'::jsonb)) e
             ), '[]'::jsonb) as extra_ids,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2, 3, 4
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id
    left join public.product_variants v
      on v.id = agg.variant_id and v.product_id = p.id
         and v.store_id = v_store.id
    cross join lateral public.validate_line_extras(
      v_store.id, p.id, agg.extra_ids, p.name) ex;

  -- Auditoría sin datos de contacto ni dirección: folio, montos y entrega.
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'subtotal', v_subtotal,
                        'delivery_fee', v_delivery_fee, 'total', v_total,
                        'fulfillment_type', p_fulfillment_type,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'subtotal', v_subtotal,
    'delivery_fee', v_delivery_fee,
    'total', v_total,
    'fulfillment_type', p_fulfillment_type,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

comment on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text) is
  'Pedido público agrupado: valida tienda, entrega, pago, grupos/opciones/extras y comentario en el servidor; precios (opción + extras) y envío desde la base; sin cobro ni descuento de inventario.';

-- 9) Seguimiento e historial con snapshot de extras -------------------------
create or replace function public.get_public_request_status(
  p_tracking_code uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_tracking_code is null then
    return null;
  end if;
  select jsonb_build_object(
           'folio', o.folio,
           'status', o.status,
           'status_reason', o.status_reason,
           'payment_status', o.payment_status,
           'subtotal', o.subtotal,
           'delivery_fee', o.delivery_fee,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'payment_method', o.requested_payment_method,
           'fulfillment_type', o.fulfillment_type,
           'delivery_address', o.delivery_address,
           'delivery_references', o.delivery_references,
           'table_label', o.table_label,
           'prep_time_minutes', s.prep_time_minutes,
           'contact_phone', s.contact_phone,
           'contact_whatsapp', s.contact_whatsapp,
           'created_at', o.created_at,
           'updated_at', o.updated_at,
           'items', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'name', i.product_name,
                      'variant_name', i.variant_name,
                      'extras', i.extras,
                      'note', i.notes,
                      'quantity', i.quantity,
                      'unit_price', i.unit_price,
                      'line_total', i.line_total)
                    order by i.created_at)
               from public.operation_items i
              where i.operation_id = o.id and i.store_id = o.store_id
           ), '[]'::jsonb))
    into v_result
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.channel = 'marketplace';
  return v_result; -- null si el código no existe: no se revela nada más
end;
$$;

drop function if exists public.list_my_public_requests(integer);
create function public.list_my_public_requests(p_limit integer default 50)
returns table (
  folio text,
  status text,
  payment_status text,
  total numeric,
  store_name text,
  store_slug text,
  payment_method text,
  tracking_code uuid,
  created_at timestamptz,
  items jsonb,
  fulfillment_type text,
  subtotal numeric,
  delivery_fee numeric,
  status_reason text,
  contact_phone text,
  contact_whatsapp text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.folio, o.status, o.payment_status, o.total, s.name, s.slug,
         o.requested_payment_method, o.public_tracking_code, o.created_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', i.product_name,
                    'variant_name', i.variant_name,
                    'extras', i.extras,
                    'note', i.notes,
                    'quantity', i.quantity,
                    'unit_price', i.unit_price)
                  order by i.created_at)
             from public.operation_items i
            where i.operation_id = o.id and i.store_id = o.store_id
         ), '[]'::jsonb),
         o.fulfillment_type, o.subtotal, o.delivery_fee, o.status_reason,
         s.contact_phone, s.contact_whatsapp
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.channel = 'marketplace'
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- 10) Pedido interno (cocina/mesa) con precios validados en servidor ---------
-- Antes el panel insertaba operación+líneas por RLS con precios del
-- cliente; ahora la RPC recalcula opción+extras desde la base.
create or replace function public.create_internal_operation(
  p_store_id uuid,
  p_branch_id uuid,
  p_channel text,
  p_customer_name text,
  p_table_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_unit_price numeric(12,2);
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_extras_total numeric(12,2);
  v_extras_snapshot jsonb;
  v_note text;
  v_result public.operations%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'operations.write') then
    raise exception 'Sin permiso para crear pedidos.';
  end if;
  if p_channel is null or p_channel not in ('mesa', 'para_llevar', 'mostrador') then
    raise exception 'Canal de pedido no válido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'El pedido debe incluir entre 1 y 50 productos.';
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if p_table_id is not null and not exists (
    select 1 from public.restaurant_tables
     where id = p_table_id and store_id = p_store_id
       and branch_id = p_branch_id and is_active
  ) then
    raise exception 'La mesa no pertenece a esta sucursal.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then
      raise exception 'Cada cantidad debe ser mayor que cero.';
    end if;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    if not found or not v_product.is_active or not v_product.is_available then
      raise exception 'Producto no disponible en este establecimiento.';
    end if;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_unit_price := v_product.price;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      if not found or not v_variant.is_active or not v_variant.is_available then
        raise exception 'La opción elegida de «%» no está disponible.', v_product.name;
      end if;
      v_unit_price := v_product.price + v_variant.price_delta;
    elsif exists (select 1 from public.product_variants
                   where product_id = v_product.id and store_id = p_store_id
                     and is_active) then
      raise exception 'Elige una opción de «%».', v_product.name;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    if v_unit_price < 0 then
      raise exception 'El precio de «%» no es válido.', v_product.name;
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  v_folio := 'P-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  insert into public.operations
    (store_id, branch_id, table_id, operation_type, channel, customer_name,
     status, payment_status, subtotal, discount, tax, total, folio,
     created_by)
  values
    (p_store_id, p_branch_id, p_table_id, 'pedido', p_channel,
     coalesce(nullif(trim(p_customer_name), ''), 'Cliente'),
     'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
     auth.uid())
  returning * into v_result;
  v_operation_id := v_result.id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid and store_id = p_store_id;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_unit_price := v_product.price;
    v_variant := null;
    if v_variant_id is not null then
      select * into v_variant from public.product_variants
       where id = v_variant_id and product_id = v_product.id
         and store_id = p_store_id;
      v_unit_price := v_product.price + v_variant.price_delta;
    end if;
    select e.extras_total, e.extras_snapshot
      into v_extras_total, v_extras_snapshot
      from public.validate_line_extras(
        p_store_id, v_product.id,
        coalesce(v_item -> 'extra_ids', '[]'::jsonb), v_product.name) e;
    v_unit_price := v_unit_price + v_extras_total;
    v_note := left(trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g')), 200);
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot, v_note);
  end loop;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'create_internal_operation', 'operations',
          v_operation_id,
          jsonb_build_object('folio', v_folio, 'total', v_subtotal,
                             'channel', p_channel));
  return to_jsonb(v_result);
end;
$$;

-- 11) Cocina visible: gastronomia para comida y para quien ya acepta pedidos --
-- Idempotente y sin tocar `contracted` (lo comercial no cambia): solo se
-- activa el módulo operativo donde el pedido en línea ya está encendido o
-- el giro es de comida. Panorama Café queda cubierta por ambas reglas.
insert into public.store_modules (store_id, module_key, contracted, activated)
select s.id, 'gastronomia', false, true
  from public.stores s
 where s.accepts_public_requests
    or lower(trim(coalesce(s.sector, ''))) in
       ('cafeteria', 'restaurante', 'comida', 'bar')
on conflict (store_id, module_key) do update set activated = true;

create or replace function public.create_store_with_owner(
  p_name text,
  p_slug text,
  p_sector text default 'restaurante',
  p_accent_color text default null,
  p_municipality text default null,
  p_state text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_plan_id text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear un establecimiento.';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre del establecimiento es obligatorio.';
  end if;

  begin
    insert into public.stores (slug, name, accent_color, sector, municipality, state)
    values (lower(trim(p_slug)), trim(p_name), p_accent_color,
            coalesce(nullif(trim(p_sector), ''), 'restaurante'), p_municipality, p_state)
    returning id into v_store_id;
  exception when unique_violation then
    raise exception 'Ese identificador (slug) ya está en uso; elige otro.';
  end;

  insert into public.branches (store_id, name) values (v_store_id, 'Principal');
  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, auth.uid(), 'owner');

  select id into v_plan_id from public.plans
   where id = 'basico' and is_active;
  if v_plan_id is not null then
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end)
    values (v_store_id, v_plan_id, 'trial', now(), now() + interval '30 days');
    insert into public.store_modules (store_id, module_key, contracted, activated)
    select v_store_id, module_key, false, true
      from public.plan_modules where plan_id = v_plan_id;
  end if;

  -- Giros de comida: Pedidos y cocina (gastronomia) nace activado; sin
  -- esto la alarma sonaba pero la bandeja no existía para la tienda.
  if lower(trim(coalesce(p_sector, ''))) in
       ('cafeteria', 'restaurante', 'comida', 'bar') then
    insert into public.store_modules (store_id, module_key, contracted, activated)
    values (v_store_id, 'gastronomia', false, true)
    on conflict (store_id, module_key) do update set activated = true;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id)
  values (v_store_id, auth.uid(), 'create_store', 'stores', v_store_id);
  return v_store_id;
end;
$$;

-- 12) Grants mínimos ----------------------------------------------------------
revoke execute on function public.save_catalog_product(uuid, jsonb, jsonb, jsonb)
  from public, anon;
revoke execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  from public, anon;
revoke execute on function public.import_catalog(uuid, jsonb)
  from public, anon;
revoke execute on function public.create_internal_operation(
  uuid, uuid, text, text, uuid, jsonb) from public, anon;
revoke execute on function public.create_store_with_owner(
  text, text, text, text, text, text) from public, anon;
grant execute on function public.save_catalog_product(uuid, jsonb, jsonb, jsonb)
  to authenticated;
grant execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  to authenticated;
grant execute on function public.import_catalog(uuid, jsonb)
  to authenticated;
grant execute on function public.create_internal_operation(
  uuid, uuid, text, text, uuid, jsonb) to authenticated;
grant execute on function public.create_store_with_owner(
  text, text, text, text, text, text) to authenticated;
-- confirm_sale / create_public_request / seguimiento conservan sus grants
-- (create or replace no los pierde); se reafirman los públicos por claridad.
grant execute on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;
revoke execute on function public.list_my_public_requests(integer)
  from public, anon;
grant execute on function public.list_my_public_requests(integer)
  to authenticated;
