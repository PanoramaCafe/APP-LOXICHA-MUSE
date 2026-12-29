-- APP RESTAURANTE — Menú/Catálogo: variantes vendibles, disponibilidad e
-- importar/exportar (29-dic-2026). SIN APLICAR a Supabase real todavía:
-- la aplica y verifica el coordinador/agente principal.
--
-- Decisiones:
-- * La UI captura el PRECIO FINAL de cada variante (Alitas 7 piezas $125);
--   en BD se guarda price_delta = precio final − precio base y todo precio
--   cobrado se recalcula aquí desde la base (nunca se acepta del cliente).
-- * Un producto con variantes activas se vende/pide eligiendo una variante.
-- * Producto no disponible: no se vende en POS ni se pide en marketplace;
--   en la tienda pública se muestra atenuado «No disponible» (la vista lo
--   expone con is_available=false, sin poder agregarlo). Variante no
--   disponible: visible en el selector, no seleccionable.
-- * Importar nunca borra productos/variantes ausentes del archivo.
-- * anon sigue sin acceso a tablas base: solo vistas marketplace_* curadas.

-- 1) Disponibilidad y orden de variantes ------------------------------------
alter table public.product_variants
  add column if not exists is_available boolean not null default true,
  add column if not exists sort_order integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'product_variants_id_store_unique'
       and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint product_variants_id_store_unique unique (id, store_id);
  end if;
end $$;

create index if not exists product_variants_product_idx
  on public.product_variants (product_id, sort_order);

comment on column public.product_variants.is_available is
  'Disponible para venta/pedido (interruptor del dueño). is_active=false es variante retirada del catálogo.';
comment on column public.product_variants.price_delta is
  'Delta sobre el precio base; la UI captura/muestra el precio final.';

-- Auditoría también para categorías y variantes (antes solo productos).
drop trigger if exists categories_audit on public.categories;
create trigger categories_audit
  after insert or update or delete on public.categories
  for each row execute function public.log_audit();
drop trigger if exists product_variants_audit on public.product_variants;
create trigger product_variants_audit
  after insert or update or delete on public.product_variants
  for each row execute function public.log_audit();

-- 2) Variante en las líneas de operación (venta/pedido/solicitud) -----------
alter table public.operation_items
  add column if not exists variant_id uuid,
  add column if not exists variant_name text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'operation_items_variant_store_fk'
       and conrelid = 'public.operation_items'::regclass
  ) then
    alter table public.operation_items
      add constraint operation_items_variant_store_fk
      foreign key (variant_id, store_id)
      references public.product_variants (id, store_id)
      on delete set null (variant_id);
  end if;
end $$;

create index if not exists operation_items_variant_idx
  on public.operation_items (variant_id) where variant_id is not null;

comment on column public.operation_items.variant_name is
  'Snapshot del nombre de la variante vendida (historial/cocina no cambian si la variante cambia).';

-- 3) Vistas públicas: disponibilidad visible, variantes curadas -------------
-- marketplace_products ahora incluye productos activos NO disponibles con
-- is_available=false para mostrarlos atenuados; el pedido los rechaza en la
-- RPC. Columnas públicas únicamente (sin costo, stock ni SKU).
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
  p.is_available
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active;

-- Variantes públicas: id, producto, tienda, nombre, PRECIO FINAL,
-- disponibilidad y orden. Sin SKU, costo ni stock. Incluye variantes no
-- disponibles (se ven, no se eligen); excluye variantes/productos
-- desactivados y tiendas no públicas.
create or replace view public.marketplace_product_variants as
select
  v.id,
  v.product_id,
  v.store_id,
  v.name,
  (p.price + v.price_delta) as price,
  v.is_available,
  v.sort_order
from public.product_variants v
join public.products p
  on p.id = v.product_id and p.store_id = v.store_id
join public.stores s on s.id = v.store_id
where s.is_public and s.is_active and p.is_active and v.is_active;

revoke all on public.marketplace_product_variants from public;
grant select on public.marketplace_product_variants to anon, authenticated;
-- La vista de productos conserva su grant; se reafirma por claridad.
grant select on public.marketplace_products to anon, authenticated;

-- 4) Guardar producto + variantes (editor) -----------------------------------
-- p_product: {id?, category_id, name, description, kind, sku, price, cost,
--   min_stock, unit, track_inventory, is_available, is_active, image_url}
-- p_variants: [{id?, name, price (FINAL), available}] — las variantes
-- activas que no vengan se desactivan (no se borran: el historial las usa).
create or replace function public.save_catalog_product(
  p_store_id uuid,
  p_product jsonb,
  p_variants jsonb default '[]'::jsonb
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
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar el menú/catálogo.';
  end if;
  if p_product is null or jsonb_typeof(p_product) <> 'object' then
    raise exception 'Datos del producto no válidos.';
  end if;
  if p_variants is null or jsonb_typeof(p_variants) <> 'array'
     or jsonb_array_length(p_variants) > 50 then
    raise exception 'Las variantes no son válidas (máximo 50 por producto).';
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

  -- Variantes que el editor quitó: se desactivan, nunca se borran.
  update public.product_variants
     set is_active = false
   where product_id = v_id and store_id = p_store_id and is_active
     and not (id = any (v_seen));

  return v_id;
end;
$$;

-- 5) Importar catálogo (CSV ya validado y cruzado por el cliente) ------------
-- p_products: [{category_id?, category_name, product_id?, name, description,
--   price, available, variants: [{id?, name, price (FINAL), available}]}]
-- Crea/actualiza; NUNCA borra ni desactiva lo ausente. Todo o nada.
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
  end loop;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, detail)
  values (p_store_id, auth.uid(), 'import_catalog', 'products',
          jsonb_build_object(
            'new_products', v_new_products,
            'updated_products', v_updated_products,
            'new_variants', v_new_variants,
            'updated_variants', v_updated_variants,
            'new_categories', v_new_categories));

  return jsonb_build_object(
    'new_products', v_new_products,
    'updated_products', v_updated_products,
    'new_variants', v_new_variants,
    'updated_variants', v_updated_variants,
    'new_categories', v_new_categories);
end;
$$;

revoke execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  from public, anon;
revoke execute on function public.import_catalog(uuid, jsonb)
  from public, anon;
grant execute on function public.save_catalog_product(uuid, jsonb, jsonb)
  to authenticated;
grant execute on function public.import_catalog(uuid, jsonb)
  to authenticated;

-- 6) POS con variantes (misma confirm_sale, líneas sin variante intactas) ----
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
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end);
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

-- 7) Solicitud pública con variantes (misma RPC de 008/009: idempotencia,
-- anti-abuso, métodos y customer_user_id intactos) ---------------------------
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text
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
  v_unit_price numeric(12,2);
  v_branch_id uuid;
  v_name text;
  v_phone text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_subtotal numeric(12,2) := 0;
  v_operation_id uuid;
  v_folio text;
  v_tracking uuid;
  v_recent integer;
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

  if p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 128
     or p_idempotency_key !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'La clave de envío no es válida; recarga la página e inténtalo de nuevo.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto a tu solicitud.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'La solicitud puede incluir hasta 30 productos distintos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         is not null
       and coalesce(v_item ->> 'variant_id', v_item ->> 'product_variant_id')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Una variante de la solicitud no es válida.';
    end if;
    if coalesce(v_item ->> 'product_id', '')
         !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Un producto de la solicitud no es válido.';
    end if;
    if jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then
      raise exception 'Cada cantidad debe ser un entero entre 1 y 99.';
    end if;
  end loop;

  select * into v_store from public.stores
   where slug = lower(trim(coalesce(p_store_slug, '')));
  if not found then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;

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
      'total', v_existing.total,
      'status', v_existing.status,
      'payment_status', v_existing.payment_status,
      'store_name', v_store.name,
      'created_at', v_existing.created_at,
      'idempotent_replay', true);
  end if;

  if not v_store.is_active or not v_store.is_public then
    raise exception 'Esta tienda no está disponible para solicitudes.';
  end if;
  if not v_store.is_open then
    raise exception 'La tienda está cerrada en este momento. Inténtalo cuando abra.';
  end if;
  if not v_store.accepts_public_requests then
    raise exception 'Esta tienda aún no acepta solicitudes en línea. Puedes ver su catálogo y visitarla en su local.';
  end if;
  if not (p_payment_method = any (v_store.public_payment_methods)) then
    raise exception 'La tienda no acepta ese método de pago para solicitudes en línea.';
  end if;

  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir solicitudes.';
  end if;

  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and customer_phone = v_phone
     and created_at > now() - interval '15 minutes';
  if v_recent >= 3 then
    raise exception 'Ya enviaste varias solicitudes recientes a esta tienda. Espera unos minutos antes de enviar otra.';
  end if;
  select count(*) into v_recent from public.operations
   where store_id = v_store.id and channel = 'marketplace'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 60 then
    raise exception 'La tienda recibió muchas solicitudes en poco tiempo. Inténtalo en unos minutos.';
  end if;

  for v_product_id, v_variant_id, v_qty in
    select (value ->> 'product_id')::uuid,
           nullif(coalesce(value ->> 'variant_id',
                           value ->> 'product_variant_id'), '')::uuid,
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2
     order by 1, 2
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
    -- Variante: obligatoria si el producto tiene variantes activas; debe
    -- ser de este producto y tienda y estar disponible. Precio desde la
    -- base (base + delta); cualquier precio enviado se ignora.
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
      raise exception 'Elige una variante de un producto de tu solicitud. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
  end loop;

  if v_subtotal <= 0 then
    raise exception 'El total de la solicitud debe ser mayor que cero.';
  end if;
  if v_subtotal > 50000 then
    raise exception 'La solicitud supera el máximo en línea de $50,000.00. Contacta directamente al negocio.';
  end if;

  v_folio := 'M-' || lpad(nextval('public.operation_folio_seq')::text, 6, '0');
  v_tracking := gen_random_uuid();

  begin
    insert into public.operations
      (store_id, branch_id, operation_type, channel, customer_name,
       customer_phone, requested_payment_method, public_tracking_code,
       customer_user_id,
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       auth.uid(),
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    select * into v_existing from public.operations
     where store_id = v_store.id and idempotency_key = p_idempotency_key;
    if found and v_existing.channel = 'marketplace' then
      return jsonb_build_object(
        'folio', v_existing.folio,
        'tracking_code', v_existing.public_tracking_code,
        'total', v_existing.total,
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
     unit_price, line_total, variant_id, variant_name)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty,
         p.price + coalesce(v.price_delta, 0),
         round(agg.qty * (p.price + coalesce(v.price_delta, 0)), 2),
         v.id, v.name
    from (
      select (value ->> 'product_id')::uuid as product_id,
             nullif(coalesce(value ->> 'variant_id',
                             value ->> 'product_variant_id'), '')::uuid
               as variant_id,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id
    left join public.product_variants v
      on v.id = agg.variant_id and v.product_id = p.id
         and v.store_id = v_store.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_store.id, auth.uid(), 'public_request', 'operations', v_operation_id,
     jsonb_build_object('folio', v_folio, 'total', v_subtotal,
                        'payment_method', p_payment_method));

  return jsonb_build_object(
    'folio', v_folio,
    'tracking_code', v_tracking,
    'total', v_subtotal,
    'status', 'solicitada',
    'payment_status', 'pendiente',
    'store_name', v_store.name,
    'created_at', now(),
    'idempotent_replay', false);
end;
$$;

-- 8) Historial de la cuenta: nombre de variante en los artículos ------------
create or replace function public.list_my_public_requests(p_limit integer default 50)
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
  items jsonb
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
                    'quantity', i.quantity,
                    'unit_price', i.unit_price)
                  order by i.created_at)
             from public.operation_items i
            where i.operation_id = o.id and i.store_id = o.store_id
         ), '[]'::jsonb)
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.customer_user_id = auth.uid()
     and o.channel = 'marketplace'
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;
