-- APP RESTAURANTE — Reimportación sin duplicados (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica el agente principal
-- después de 014. Causa raíz: import_catalog solo actualizaba cuando el
-- payload traía product_id; al cargar el CSV agrupado por script con
-- product_id nulo creó productos nuevos con el mismo nombre+categoría.
-- Corrección: casar por categoría+nombre normalizados (mayúsculas,
-- acentos y espacios) y actualizar el producto más completo. Igual para
-- categoría, variantes y extras sin id. No borra ni desactiva ausentes.

-- 1) Normalización compartida (misma idea que normalizeName en el cliente)
create or replace function public.normalize_catalog_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    translate(
      lower(trim(coalesce(p_name, ''))),
      'áàäâãåéèëêíìïîóòöôõúùüûýÿñç',
      'aaaaaaeeeeiiiiooooouuuuyync'),
    '\s+', ' ', 'g');
$$;

comment on function public.normalize_catalog_name(text) is
  'Nombre normalizado para casar catálogo al importar: minúsculas, sin acentos y espacios simples.';

revoke execute on function public.normalize_catalog_name(text)
  from public, anon;
grant execute on function public.normalize_catalog_name(text)
  to authenticated;

create index if not exists categories_store_normalized_name_idx
  on public.categories (store_id, public.normalize_catalog_name(name));
create index if not exists products_store_normalized_name_idx
  on public.products (store_id, public.normalize_catalog_name(name));

-- 2) import_catalog: misma función de la migración 013, con casado por
-- categoría+nombre normalizados cuando no viene product_id.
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
  v_choice_counts jsonb;
  v_new_choice_groups integer := 0;
  v_updated_choice_groups integer := 0;
  v_new_choice_options integer := 0;
  v_updated_choice_options integer := 0;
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
         and public.normalize_catalog_name(name)
           = public.normalize_catalog_name(v_entry ->> 'category_name')
       order by is_active desc, updated_at desc, created_at desc, id
       limit 1;
      if v_category_id is not null then
        update public.categories set is_active = true
         where id = v_category_id and not is_active;
      end if;
      if v_category_id is null then
        insert into public.categories (store_id, name)
        values (p_store_id, trim(v_entry ->> 'category_name'))
        returning id into v_category_id;
        v_new_categories := v_new_categories + 1;
      end if;
    end if;

    v_product_id := nullif(v_entry ->> 'product_id', '')::uuid;
    if v_product_id is null then
      -- Reimportar sin id (CSV/script) casa por categoría+nombre
      -- normalizados y actualiza el más completo; nunca duplica.
      select p.id into v_product_id
        from public.products p
        left join public.categories c
          on c.id = p.category_id and c.store_id = p.store_id
       where p.store_id = p_store_id
         and public.normalize_catalog_name(p.name)
           = public.normalize_catalog_name(v_entry ->> 'name')
         and public.normalize_catalog_name(coalesce(c.name, ''))
           = public.normalize_catalog_name(v_entry ->> 'category_name')
       order by
         (select count(*) from public.product_variants pv
           where pv.product_id = p.id and pv.is_active) desc,
         (select count(*) from public.product_extras pe
           where pe.product_id = p.id and pe.is_active) desc,
         (select count(*) from public.product_choice_groups pg
           where pg.product_id = p.id and pg.is_active) desc,
         (select count(*) from public.product_choice_options po
           where po.product_id = p.id and po.is_active) desc,
         (p.image_url is not null and trim(p.image_url) <> '') desc,
         p.is_featured desc,
         p.is_active desc,
         p.updated_at desc, p.created_at desc, p.id
       limit 1;
    end if;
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
      if v_variant_id is null then
        select id into v_variant_id from public.product_variants
         where product_id = v_product_id
           and public.normalize_catalog_name(name)
             = public.normalize_catalog_name(v_variant ->> 'name')
         order by is_active desc, updated_at desc, created_at desc, id
         limit 1;
      end if;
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
        if v_extra_id is null then
          select id into v_extra_id from public.product_extras
           where product_id = v_product_id
             and public.normalize_catalog_name(name)
               = public.normalize_catalog_name(v_extra ->> 'name')
           order by is_active desc, updated_at desc, created_at desc, id
           limit 1;
        end if;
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
    -- Grupos de elección (columnas eleccion… del CSV ampliado). Si la
    -- clave no viene (CSV anterior), las elecciones existentes no se
    -- tocan; importar nunca desactiva ni borra elecciones ausentes.
    if v_entry ? 'choice_groups' then
      v_choice_counts := public.save_product_choice_groups(
        p_store_id, v_product_id, v_entry -> 'choice_groups', false);
      v_new_choice_groups := v_new_choice_groups
        + (v_choice_counts ->> 'new_choice_groups')::integer;
      v_updated_choice_groups := v_updated_choice_groups
        + (v_choice_counts ->> 'updated_choice_groups')::integer;
      v_new_choice_options := v_new_choice_options
        + (v_choice_counts ->> 'new_choice_options')::integer;
      v_updated_choice_options := v_updated_choice_options
        + (v_choice_counts ->> 'updated_choice_options')::integer;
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
            'updated_extras', v_updated_extras,
            'new_choice_groups', v_new_choice_groups,
            'updated_choice_groups', v_updated_choice_groups,
            'new_choice_options', v_new_choice_options,
            'updated_choice_options', v_updated_choice_options));

  return jsonb_build_object(
    'new_products', v_new_products,
    'updated_products', v_updated_products,
    'new_variants', v_new_variants,
    'updated_variants', v_updated_variants,
    'new_categories', v_new_categories,
    'new_extras', v_new_extras,
    'updated_extras', v_updated_extras,
    'new_choice_groups', v_new_choice_groups,
    'updated_choice_groups', v_updated_choice_groups,
    'new_choice_options', v_new_choice_options,
    'updated_choice_options', v_updated_choice_options);
end;
$$;

revoke execute on function public.import_catalog(uuid, jsonb)
  from public, anon;
grant execute on function public.import_catalog(uuid, jsonb)
  to authenticated;
