-- APP RESTAURANTE — Bloque D: gastronomía avanzada (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal (después de la 017). Diseño en docs/GASTRONOMIA_AVANZADA.md.
--
-- Decisiones:
-- * Receta = renglones recipe_ingredients que cuelgan del producto
--   vendible y, opcionalmente, de UNA variante, UN extra o UNA opción de
--   elección. Sin destino = receta base; la base se multiplica por el
--   factor de la variante (variant_recipe_factors, ej. alitas 5 pzas=1,
--   7=1.4, 10=2) y los ingredientes de variante/extra/elección se SUMAN.
-- * Unidades sencillas: pieza, g, kg, ml, L, cucharada, porción.
--   Conversión documentada: 1 kg=1000 g, 1 L=1000 ml, 1 cucharada=15 ml,
--   1 porción=1 pieza del insumo. Entre familias (pieza→g) no hay
--   conversión honesta: el guardado se rechaza en español.
-- * Descuento por TRIGGER, sin reescribir confirm_sale/pedidos: al
--   insertar líneas de una venta ya finalizada (POS) y al pasar un
--   pedido a 'finalizada' (entregado) se descuentan los ingredientes
--   con movimiento trazable (inventory_movements tipo 'receta') y fila
--   en recipe_consumptions. Al cancelar/rechazar se revierte
--   ('reversa_receta'). Idempotente por línea: nunca descuenta dos veces.
-- * Faltante: por defecto NO bloquea la venta real (política 'avisar'
--   en stores.recipe_stock_policy): se descuenta lo que haya, el
--   faltante queda registrado en recipe_consumptions.shortfall_quantity
--   y en auditoría; jamás existencias negativas silenciosas (la tabla
--   inventory_stock ya prohíbe quantity < 0). Con 'bloquear', la
--   venta/entrega completa se detiene con error claro en español.
-- * Costo: el reporte usa el costo de receta cuando existe (ingredientes
--   × costo promedio de compra vigente, factor y extras/elecciones con
--   receta); si no, el costo directo; si falta, «sin costo registrado».
--   El consumo guarda el costo unitario vigente del ingrediente.
-- * Mesas: restaurant_tables ya existía (002) con RLS operations.read /
--   settings.write; aquí solo se agrega sort_order para la vista visual.
--   El estado libre/ocupada/en curso se deriva del pedido en curso.
-- * Permisos reutilizados (sin permisos nuevos): ver recetas
--   products.read, guardarlas products.write, ver consumos/faltantes
--   inventory.read u operations.read, mesas operations.read y
--   editarlas settings.write, política settings.write. El
--   superadministrador no hereda nada dentro de tiendas ajenas (016):
--   ninguna política lo incluye.

-- 1) Política de faltante + orden de mesas -----------------------------------
alter table public.stores
  add column if not exists recipe_stock_policy text not null default 'avisar'
  check (recipe_stock_policy in ('avisar', 'bloquear'));
comment on column public.stores.recipe_stock_policy is
  'Si faltan insumos de receta al vender/entregar: avisar (defecto, registra faltante) o bloquear.';

alter table public.restaurant_tables
  add column if not exists sort_order integer not null default 0;
comment on column public.restaurant_tables.sort_order is
  'Orden en la vista visual de mesas del salón (Bloque D).';

-- 2) Recetas e ingredientes ----------------------------------------------------
create table if not exists public.recipe_ingredients (
  id                    uuid primary key default gen_random_uuid(),
  store_id              uuid not null,
  product_id            uuid not null,
  variant_id            uuid,
  extra_id              uuid,
  choice_option_id      uuid,
  ingredient_product_id uuid not null,
  quantity              numeric(14,4) not null check (quantity > 0),
  unit                  text not null check (unit in
                          ('pieza', 'g', 'kg', 'ml', 'L', 'cucharada',
                           'porcion')),
  sort_order            integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, store_id),
  check (num_nonnulls(variant_id, extra_id, choice_option_id) <= 1),
  check (ingredient_product_id <> product_id),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade,
  foreign key (variant_id, store_id)
    references public.product_variants (id, store_id) on delete cascade,
  foreign key (extra_id, store_id)
    references public.product_extras (id, store_id) on delete cascade,
  foreign key (choice_option_id, store_id)
    references public.product_choice_options (id, store_id)
    on delete cascade,
  foreign key (ingredient_product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create unique index if not exists recipe_ingredients_target_unique
  on public.recipe_ingredients (
    product_id,
    coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(extra_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(choice_option_id, '00000000-0000-0000-0000-000000000000'::uuid),
    ingredient_product_id);
create index if not exists recipe_ingredients_store_idx
  on public.recipe_ingredients (store_id);
create index if not exists recipe_ingredients_product_idx
  on public.recipe_ingredients (product_id);

comment on table public.recipe_ingredients is
  'Ingredientes de receta por producto/variante/extra/elección (Bloque D). La base se multiplica por el factor de variante; lo demás se suma.';

create table if not exists public.variant_recipe_factors (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null,
  product_id uuid not null,
  variant_id uuid not null,
  factor     numeric(8,4) not null check (factor > 0 and factor <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (variant_id),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade,
  foreign key (variant_id, store_id)
    references public.product_variants (id, store_id) on delete cascade
);
create index if not exists variant_recipe_factors_store_idx
  on public.variant_recipe_factors (store_id);

comment on table public.variant_recipe_factors is
  'Factor de la receta base por variante (alitas 5 pzas=1, 7=1.4, 10=2). Sin fila = 1.';

-- 3) Consumo trazable ----------------------------------------------------------
create table if not exists public.recipe_consumptions (
  id                    uuid primary key default gen_random_uuid(),
  store_id              uuid not null,
  branch_id             uuid not null,
  operation_id          uuid not null,
  operation_item_id     uuid,
  product_id            uuid,
  ingredient_product_id uuid,
  ingredient_name       text not null default '',
  source                text not null check (source in
                          ('base', 'variante', 'extra', 'eleccion')),
  source_id             uuid,
  source_name           text not null default '',
  needed_quantity       numeric(14,4) not null check (needed_quantity >= 0),
  deducted_quantity     numeric(14,4) not null
                          check (deducted_quantity >= 0),
  shortfall_quantity    numeric(14,4) not null
                          check (shortfall_quantity >= 0),
  stock_unit            text not null default 'pieza',
  unit_cost             numeric(14,4),
  status                text not null default 'registrado'
                          check (status in ('registrado', 'revertido')),
  created_at            timestamptz not null default now(),
  reversed_at           timestamptz,
  unique (id, store_id),
  check (deducted_quantity + shortfall_quantity
         >= needed_quantity - 0.0001),
  foreign key (branch_id, store_id)
    references public.branches (id, store_id) on delete cascade,
  foreign key (operation_id, store_id)
    references public.operations (id, store_id) on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete set null,
  foreign key (ingredient_product_id, store_id)
    references public.products (id, store_id) on delete set null
);
create unique index if not exists recipe_consumptions_item_unique
  on public.recipe_consumptions (
    operation_item_id, source,
    coalesce(source_id, '00000000-0000-0000-0000-000000000000'::uuid),
    ingredient_product_id)
  where operation_item_id is not null;
create index if not exists recipe_consumptions_store_idx
  on public.recipe_consumptions (store_id, created_at desc);
create index if not exists recipe_consumptions_operation_idx
  on public.recipe_consumptions (operation_id);
create index if not exists recipe_consumptions_shortfall_idx
  on public.recipe_consumptions (store_id)
  where shortfall_quantity > 0 and status = 'registrado';

comment on table public.recipe_consumptions is
  'Descuento trazable de ingredientes por línea vendida/entregada, con faltante registrado (Bloque D).';

alter table public.inventory_movements
  add column if not exists recipe_consumption_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'inventory_movements_recipe_fk'
                    and conrelid = 'public.inventory_movements'::regclass) then
    alter table public.inventory_movements
      add constraint inventory_movements_recipe_fk
      foreign key (recipe_consumption_id, store_id)
      references public.recipe_consumptions (id, store_id)
      on delete set null;
  end if;
end $$;
alter table public.inventory_movements
  drop constraint if exists inventory_movements_movement_type_check;
alter table public.inventory_movements
  add constraint inventory_movements_movement_type_check
  check (movement_type in ('entrada', 'salida', 'ajuste', 'venta',
                           'cancelacion_venta', 'transferencia',
                           'compra', 'devolucion_compra',
                           'receta', 'reversa_receta'));
comment on column public.inventory_movements.recipe_consumption_id is
  'Consumo de receta que originó el movimiento (descuento o reversa), si aplica.';

-- 4) updated_at + auditoría ------------------------------------------------------
drop trigger if exists recipe_ingredients_set_updated_at
  on public.recipe_ingredients;
create trigger recipe_ingredients_set_updated_at
  before update on public.recipe_ingredients
  for each row execute function public.set_updated_at();
drop trigger if exists variant_recipe_factors_set_updated_at
  on public.variant_recipe_factors;
create trigger variant_recipe_factors_set_updated_at
  before update on public.variant_recipe_factors
  for each row execute function public.set_updated_at();
drop trigger if exists recipe_ingredients_audit on public.recipe_ingredients;
create trigger recipe_ingredients_audit
  after insert or update or delete on public.recipe_ingredients
  for each row execute function public.log_audit();
drop trigger if exists variant_recipe_factors_audit
  on public.variant_recipe_factors;
create trigger variant_recipe_factors_audit
  after insert or update or delete on public.variant_recipe_factors
  for each row execute function public.log_audit();

-- 5) RLS deny-by-default ---------------------------------------------------------
-- Escritura solo por RPC save_recipe (recetas) y por triggers (consumos);
-- sin políticas de escritura directa. Superadmin sin acceso.
alter table public.recipe_ingredients enable row level security;
alter table public.variant_recipe_factors enable row level security;
alter table public.recipe_consumptions enable row level security;

drop policy if exists recipe_ingredients_select on public.recipe_ingredients;
create policy recipe_ingredients_select on public.recipe_ingredients
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read')
         or public.has_store_permission(store_id, 'inventory.read'));
drop policy if exists variant_recipe_factors_select
  on public.variant_recipe_factors;
create policy variant_recipe_factors_select on public.variant_recipe_factors
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read')
         or public.has_store_permission(store_id, 'inventory.read'));
drop policy if exists recipe_consumptions_select on public.recipe_consumptions;
create policy recipe_consumptions_select on public.recipe_consumptions
  for select to authenticated
  using (public.has_store_permission(store_id, 'inventory.read')
         or public.has_store_permission(store_id, 'operations.read'));

revoke all on public.recipe_ingredients, public.variant_recipe_factors,
  public.recipe_consumptions from public, anon;
grant select on public.recipe_ingredients, public.variant_recipe_factors,
  public.recipe_consumptions to authenticated;

-- 6) Conversión de unidades ------------------------------------------------------
create or replace function public.recipe_normalize_stock_unit(p_unit text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case lower(trim(coalesce(p_unit, '')))
    when 'pieza' then 'pieza' when 'piezas' then 'pieza'
    when 'pza' then 'pieza' when 'pzas' then 'pieza'
    when 'pz' then 'pieza' when 'unidad' then 'pieza'
    when 'unidades' then 'pieza' when 'orden' then 'pieza'
    when 'porción' then 'pieza' when 'porcion' then 'pieza'
    when 'porciones' then 'pieza'
    when 'g' then 'g' when 'gr' then 'g' when 'grs' then 'g'
    when 'gramo' then 'g' when 'gramos' then 'g'
    when 'kg' then 'kg' when 'kgs' then 'kg' when 'kilo' then 'kg'
    when 'kilos' then 'kg' when 'kilogramo' then 'kg'
    when 'kilogramos' then 'kg'
    when 'ml' then 'ml' when 'mililitro' then 'ml'
    when 'mililitros' then 'ml'
    when 'l' then 'L' when 'lt' then 'L' when 'lts' then 'L'
    when 'litro' then 'L' when 'litros' then 'L'
    when 'cucharada' then 'cucharada' when 'cucharadas' then 'cucharada'
    when 'cda' then 'cucharada' when 'cdas' then 'cucharada'
    else null
  end;
$$;

create or replace function public.recipe_unit_family(p_unit text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_unit
    when 'g' then 'masa' when 'kg' then 'masa'
    when 'ml' then 'volumen' when 'L' then 'volumen'
    when 'cucharada' then 'volumen'
    when 'pieza' then 'conteo' when 'porcion' then 'conteo'
    else null
  end;
$$;

create or replace function public.recipe_unit_factor(p_unit text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_unit
    when 'g' then 1 when 'kg' then 1000
    when 'ml' then 1 when 'L' then 1000 when 'cucharada' then 15
    when 'pieza' then 1 when 'porcion' then 1
    else null
  end;
$$;

-- Cantidad de receta -> unidad de existencia del ingrediente.
-- null = no hay conversión honesta entre esas unidades.
create or replace function public.convert_recipe_quantity(
  p_quantity numeric, p_from_unit text, p_stock_unit text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when public.recipe_normalize_stock_unit(p_stock_unit) is null then null
    when public.recipe_unit_family(p_from_unit) is null then null
    when public.recipe_unit_family(p_from_unit)
         <> public.recipe_unit_family(
              public.recipe_normalize_stock_unit(p_stock_unit)) then null
    else round(p_quantity * public.recipe_unit_factor(p_from_unit)
               / public.recipe_unit_factor(
                   public.recipe_normalize_stock_unit(p_stock_unit)), 6)
  end;
$$;

revoke execute on function public.recipe_normalize_stock_unit(text),
  public.recipe_unit_family(text), public.recipe_unit_factor(text),
  public.convert_recipe_quantity(numeric, text, text)
  from public, anon;
grant execute on function public.recipe_normalize_stock_unit(text),
  public.recipe_unit_family(text), public.recipe_unit_factor(text),
  public.convert_recipe_quantity(numeric, text, text)
  to authenticated;

-- 7) Costo unitario vigente (receta base si existe; si no, costo directo) -------
create or replace function public.recipe_product_unit_cost(
  p_store_id uuid, p_product_id uuid, p_seen uuid[] default '{}')
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_product public.products%rowtype;
  v_total numeric := 0;
  v_lines integer := 0;
  v_row record;
  v_converted numeric;
  v_ingredient_cost numeric;
begin
  if p_product_id = any (p_seen) or coalesce(array_length(p_seen, 1), 0) > 8 then
    return null; -- ciclo o demasiado profundo: sin costo, no se inventa
  end if;
  select * into v_product from public.products
   where id = p_product_id and store_id = p_store_id;
  if not found then return null; end if;
  for v_row in
    select r.*, ing.unit as ingredient_unit
      from public.recipe_ingredients r
      join public.products ing
        on ing.id = r.ingredient_product_id and ing.store_id = r.store_id
     where r.store_id = p_store_id and r.product_id = p_product_id
       and r.variant_id is null and r.extra_id is null
       and r.choice_option_id is null
  loop
    v_lines := v_lines + 1;
    v_converted := public.convert_recipe_quantity(
      v_row.quantity, v_row.unit, v_row.ingredient_unit);
    v_ingredient_cost := public.recipe_product_unit_cost(
      p_store_id, v_row.ingredient_product_id, p_seen || p_product_id);
    if v_converted is null or v_ingredient_cost is null then
      return null;
    end if;
    v_total := v_total + v_converted * v_ingredient_cost;
  end loop;
  if v_lines > 0 then return round(v_total, 4); end if;
  return case when v_product.cost > 0 then v_product.cost else null end;
end;
$$;
revoke execute on function
  public.recipe_product_unit_cost(uuid, uuid, uuid[])
  from public, anon, authenticated;

-- 8) Descuento y reversa (solo triggers) -----------------------------------------
create or replace function public.consume_recipe_for_operation(
  p_operation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_policy text;
  v_plan record;
  v_stock numeric;
  v_deducted numeric;
  v_shortfall numeric;
  v_consumption_id uuid;
  v_shortages text;
begin
  select * into v_op from public.operations where id = p_operation_id;
  if not found or v_op.status <> 'finalizada' then return; end if;
  select recipe_stock_policy into v_policy
    from public.stores where id = v_op.store_id;

  -- Política bloquear: primero se verifica todo lo pendiente de esta
  -- operación; si falta algo se detiene sin tocar existencias.
  if v_policy = 'bloquear' then
    select string_agg(
             format('%s (hay %s %s y se necesitan %s %s)',
                    x.ingredient_name, x.available, x.stock_unit,
                    x.needed, x.stock_unit), '; ')
      into v_shortages
      from (
        select ing.name as ingredient_name, ing.unit as stock_unit,
               sum(public.convert_recipe_quantity(
                     r.quantity * x.multiplier * oi.quantity,
                     r.unit, ing.unit)) as needed,
               coalesce((select s.quantity from public.inventory_stock s
                          where s.branch_id = v_op.branch_id
                            and s.product_id = ing.id), 0) as available
          from public.operation_items oi
          join public.recipe_ingredients r
            on r.store_id = oi.store_id and r.product_id = oi.product_id
          join public.products ing
            on ing.id = r.ingredient_product_id and ing.store_id = r.store_id
          cross join lateral (
            select case
              when r.variant_id is null and r.extra_id is null
                   and r.choice_option_id is null
                then coalesce((select f.factor
                                 from public.variant_recipe_factors f
                                where f.variant_id = oi.variant_id
                                  and f.store_id = oi.store_id), 1)
              else 1 end as multiplier,
              case
                when r.variant_id is null and r.extra_id is null
                     and r.choice_option_id is null then true
                when r.variant_id is not null
                  then r.variant_id = oi.variant_id
                when r.extra_id is not null then exists (
                  select 1 from jsonb_array_elements(
                           coalesce(oi.extras, '[]'::jsonb)) e
                   where (e ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                     and (e ->> 'id')::uuid = r.extra_id)
                else exists (
                  select 1
                    from jsonb_array_elements(
                           coalesce(oi.choices, '[]'::jsonb)) c,
                         jsonb_array_elements(
                           coalesce(c -> 'options', '[]'::jsonb)) o
                   where (o ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                     and (o ->> 'id')::uuid = r.choice_option_id)
              end as applies
          ) x
         where oi.operation_id = v_op.id and oi.store_id = v_op.store_id
           and x.applies
           and not exists (select 1 from public.recipe_consumptions rc
                            where rc.operation_item_id = oi.id
                              and rc.status = 'registrado')
         group by ing.id, ing.name, ing.unit
        having sum(public.convert_recipe_quantity(
                     r.quantity * x.multiplier * oi.quantity,
                     r.unit, ing.unit))
               > coalesce((select s.quantity from public.inventory_stock s
                            where s.branch_id = v_op.branch_id
                              and s.product_id = ing.id), 0)
      ) x;
    if v_shortages is not null then
      raise exception 'Faltan insumos y tu negocio está configurado para no vender sin existencias: %. Registra la compra o ajusta el inventario.', v_shortages;
    end if;
  end if;

  for v_plan in
    select oi.id as item_id, oi.product_id, oi.quantity as item_quantity,
           r.ingredient_product_id, r.quantity, r.unit,
           ing.name as ingredient_name, ing.unit as stock_unit,
           case
             when r.variant_id is null and r.extra_id is null
                  and r.choice_option_id is null then 'base'
             when r.variant_id is not null then 'variante'
             when r.extra_id is not null then 'extra'
             else 'eleccion' end as source,
           coalesce(r.variant_id, r.extra_id, r.choice_option_id)
             as source_id,
           case
             when r.variant_id is not null
               then oi.product_name || ' · '
                    || coalesce(oi.variant_name, 'opción')
             when r.extra_id is not null then coalesce(
               (select e.name from public.product_extras e
                 where e.id = r.extra_id), 'Extra')
             when r.choice_option_id is not null then coalesce(
               (select o.name from public.product_choice_options o
                 where o.id = r.choice_option_id), 'Elección')
             else oi.product_name end as source_name,
           case
             when r.variant_id is null and r.extra_id is null
                  and r.choice_option_id is null
               then coalesce((select f.factor
                                from public.variant_recipe_factors f
                               where f.variant_id = oi.variant_id
                                 and f.store_id = oi.store_id), 1)
             else 1 end as multiplier
      from public.operation_items oi
      join public.recipe_ingredients r
        on r.store_id = oi.store_id and r.product_id = oi.product_id
      join public.products ing
        on ing.id = r.ingredient_product_id and ing.store_id = r.store_id
     where oi.operation_id = v_op.id and oi.store_id = v_op.store_id
       and not exists (select 1 from public.recipe_consumptions rc
                        where rc.operation_item_id = oi.id
                          and rc.status = 'registrado')
       and (
         (r.variant_id is null and r.extra_id is null
          and r.choice_option_id is null)
         or (r.variant_id is not null and r.variant_id = oi.variant_id)
         or (r.extra_id is not null and exists (
               select 1 from jsonb_array_elements(
                        coalesce(oi.extras, '[]'::jsonb)) e
                where (e ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                  and (e ->> 'id')::uuid = r.extra_id))
         or (r.choice_option_id is not null and exists (
               select 1
                 from jsonb_array_elements(
                        coalesce(oi.choices, '[]'::jsonb)) c,
                      jsonb_array_elements(
                        coalesce(c -> 'options', '[]'::jsonb)) o
                where (o ->> 'id') ~ '^[0-9a-fA-F-]{36}$'
                  and (o ->> 'id')::uuid = r.choice_option_id)))
     order by r.ingredient_product_id, oi.id, r.sort_order
  loop
    declare
      v_needed numeric := public.convert_recipe_quantity(
        v_plan.quantity * v_plan.multiplier * v_plan.item_quantity,
        v_plan.unit, v_plan.stock_unit);
      v_needed_unit text := v_plan.stock_unit;
    begin
      if v_needed is null then
        -- La unidad del insumo cambió y ya no convierte: se registra el
        -- faltante completo en la unidad de la receta, sin inventar.
        v_needed := round(v_plan.quantity * v_plan.multiplier
                          * v_plan.item_quantity, 4);
        v_needed_unit := v_plan.unit;
        v_deducted := 0;
        v_shortfall := v_needed;
        insert into public.recipe_consumptions
          (store_id, branch_id, operation_id, operation_item_id,
           product_id, ingredient_product_id, ingredient_name, source,
           source_id, source_name, needed_quantity, deducted_quantity,
           shortfall_quantity, stock_unit, unit_cost)
        values
          (v_op.store_id, v_op.branch_id, v_op.id, v_plan.item_id,
           v_plan.product_id, v_plan.ingredient_product_id,
           v_plan.ingredient_name, v_plan.source, v_plan.source_id,
           v_plan.source_name, v_needed, 0, v_shortfall, v_needed_unit,
           null)
        on conflict do nothing;
        continue;
      end if;
      insert into public.inventory_stock
        (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id,
              v_plan.ingredient_product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = v_op.branch_id
         and product_id = v_plan.ingredient_product_id
       for update;
      v_deducted := least(v_stock, v_needed);
      v_shortfall := round(v_needed - v_deducted, 4);
      insert into public.recipe_consumptions
        (store_id, branch_id, operation_id, operation_item_id,
         product_id, ingredient_product_id, ingredient_name, source,
         source_id, source_name, needed_quantity, deducted_quantity,
         shortfall_quantity, stock_unit, unit_cost)
      values
        (v_op.store_id, v_op.branch_id, v_op.id, v_plan.item_id,
         v_plan.product_id, v_plan.ingredient_product_id,
         v_plan.ingredient_name, v_plan.source, v_plan.source_id,
         v_plan.source_name, v_needed, v_deducted, v_shortfall,
         v_needed_unit,
         public.recipe_product_unit_cost(
           v_op.store_id, v_plan.ingredient_product_id))
      on conflict do nothing
      returning id into v_consumption_id;
      if v_consumption_id is null then
        continue; -- ya descontado (idempotente)
      end if;
      if v_deducted > 0 then
        update public.inventory_stock
           set quantity = quantity - v_deducted
         where branch_id = v_op.branch_id
           and product_id = v_plan.ingredient_product_id
         returning quantity into v_stock;
        insert into public.inventory_movements
          (store_id, branch_id, product_id, operation_id, movement_type,
           quantity_delta, stock_after, reason, created_by,
           recipe_consumption_id)
        values
          (v_op.store_id, v_op.branch_id, v_plan.ingredient_product_id,
           v_op.id, 'receta', -v_deducted, v_stock,
           'Receta de ' || v_plan.source_name || ' · '
             || coalesce(v_op.folio, '')
             || case when v_shortfall > 0
                  then ' (faltaron ' || v_shortfall || ' '
                       || v_needed_unit || ', quedó registrado)'
                  else '' end,
           auth.uid(), v_consumption_id);
      end if;
    end;
  end loop;

  if exists (select 1 from public.recipe_consumptions
              where operation_id = v_op.id and status = 'registrado'
                and shortfall_quantity > 0) then
    insert into public.audit_log
      (store_id, actor_user_id, action, entity_type, entity_id, detail)
    values (v_op.store_id, auth.uid(), 'recipe_shortfall', 'operations',
            v_op.id, jsonb_build_object('folio', v_op.folio));
  end if;
end;
$$;

create or replace function public.reverse_recipe_for_operation(
  p_operation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_row public.recipe_consumptions%rowtype;
  v_stock numeric;
begin
  select * into v_op from public.operations where id = p_operation_id;
  if not found then return; end if;
  for v_row in
    select * from public.recipe_consumptions
     where operation_id = v_op.id and status = 'registrado'
     order by ingredient_product_id
     for update
  loop
    if v_row.deducted_quantity > 0
       and v_row.ingredient_product_id is not null then
      insert into public.inventory_stock
        (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_row.branch_id,
              v_row.ingredient_product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_row.deducted_quantity
       where branch_id = v_row.branch_id
         and product_id = v_row.ingredient_product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by,
         recipe_consumption_id)
      values
        (v_op.store_id, v_row.branch_id, v_row.ingredient_product_id,
         v_op.id, 'reversa_receta', v_row.deducted_quantity, v_stock,
         'Reversa por cancelación · ' || coalesce(v_op.folio, ''),
         auth.uid(), v_row.id);
    end if;
    update public.recipe_consumptions
       set status = 'revertido', reversed_at = now()
     where id = v_row.id;
  end loop;
end;
$$;

revoke execute on function public.consume_recipe_for_operation(uuid),
  public.reverse_recipe_for_operation(uuid)
  from public, anon, authenticated;

create or replace function public.recipe_on_operation_item_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Venta POS: la operación nace 'finalizada' antes que sus líneas.
  if exists (select 1 from public.operations
              where id = new.operation_id and status = 'finalizada') then
    perform public.consume_recipe_for_operation(new.operation_id);
  end if;
  return new;
end;
$$;

create or replace function public.recipe_on_operation_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'finalizada' and old.status <> 'finalizada' then
    perform public.consume_recipe_for_operation(new.id);
  elsif new.status in ('cancelada', 'rechazada')
        and old.status not in ('cancelada', 'rechazada') then
    perform public.reverse_recipe_for_operation(new.id);
  end if;
  return new;
end;
$$;

revoke execute on function public.recipe_on_operation_item_insert(),
  public.recipe_on_operation_status()
  from public, anon, authenticated;

drop trigger if exists operation_items_recipe_consume
  on public.operation_items;
create trigger operation_items_recipe_consume
  after insert on public.operation_items
  for each row execute function public.recipe_on_operation_item_insert();
drop trigger if exists operations_recipe_status on public.operations;
create trigger operations_recipe_status
  after update of status on public.operations
  for each row execute function public.recipe_on_operation_status();

-- 9) RPC guardar receta ------------------------------------------------------------
create or replace function public.save_recipe(
  p_store_id uuid,
  p_product_id uuid,
  p_variant_id uuid default null,
  p_extra_id uuid default null,
  p_choice_option_id uuid default null,
  p_factor numeric default null,
  p_ingredients jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products%rowtype;
  v_item jsonb;
  v_ingredient public.products%rowtype;
  v_quantity numeric;
  v_unit text;
  v_count integer := 0;
  v_seen uuid[] := '{}';
begin
  if not public.has_store_permission(p_store_id, 'products.write') then
    raise exception 'Sin permiso para editar productos y recetas.';
  end if;
  select * into v_product from public.products
   where id = p_product_id and store_id = p_store_id;
  if not found then
    raise exception 'El producto no pertenece a este establecimiento.';
  end if;
  if num_nonnulls(p_variant_id, p_extra_id, p_choice_option_id) > 1 then
    raise exception 'La receta es del producto, de una opción, de un extra o de una elección, no de varios a la vez.';
  end if;
  if p_variant_id is not null and not exists (
       select 1 from public.product_variants
        where id = p_variant_id and product_id = p_product_id
          and store_id = p_store_id) then
    raise exception 'La opción elegida no pertenece a este producto.';
  end if;
  if p_extra_id is not null and not exists (
       select 1 from public.product_extras
        where id = p_extra_id and product_id = p_product_id
          and store_id = p_store_id) then
    raise exception 'El extra elegido no pertenece a este producto.';
  end if;
  if p_choice_option_id is not null and not exists (
       select 1 from public.product_choice_options
        where id = p_choice_option_id and product_id = p_product_id
          and store_id = p_store_id) then
    raise exception 'La elección elegida no pertenece a este producto.';
  end if;
  if p_factor is not null
     and (p_factor <= 0 or p_factor > 100) then
    raise exception 'El factor debe ser mayor que cero (ej. 1, 1.4 o 2).';
  end if;
  if p_ingredients is null or jsonb_typeof(p_ingredients) <> 'array' then
    raise exception 'La lista de ingredientes no es válida.';
  end if;
  if jsonb_array_length(p_ingredients) > 50 then
    raise exception 'Una receta puede llevar hasta 50 ingredientes.';
  end if;

  -- Validar todo antes de reemplazar (atómico, sin medias recetas).
  for v_item in select value from jsonb_array_elements(p_ingredients) loop
    if coalesce(v_item ->> 'ingredient_product_id', '')
         !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Elige el ingrediente de cada renglón.';
    end if;
    if (v_item ->> 'ingredient_product_id')::uuid = p_product_id then
      raise exception 'Un producto no puede ser ingrediente de sí mismo.';
    end if;
    if (v_item ->> 'ingredient_product_id')::uuid = any (v_seen) then
      raise exception 'Hay un ingrediente repetido; junta sus cantidades en un solo renglón.';
    end if;
    v_seen := v_seen || (v_item ->> 'ingredient_product_id')::uuid;
    select * into v_ingredient from public.products
     where id = (v_item ->> 'ingredient_product_id')::uuid
       and store_id = p_store_id and is_active and kind = 'producto';
    if not found then
      raise exception 'Un ingrediente no pertenece a este establecimiento.';
    end if;
    v_quantity := (v_item ->> 'quantity')::numeric;
    v_unit := v_item ->> 'unit';
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Escribe cuánto lleva de % (mayor que cero).',
        v_ingredient.name;
    end if;
    if v_unit not in ('pieza', 'g', 'kg', 'ml', 'L', 'cucharada',
                      'porcion') then
      raise exception 'Elige una unidad sencilla para %: pieza, g, kg, ml, L, cucharada o porción.',
        v_ingredient.name;
    end if;
    if public.convert_recipe_quantity(v_quantity, v_unit,
                                      v_ingredient.unit) is null then
      raise exception 'La unidad de % es «%» y no se puede convertir desde la unidad elegida. Elige una unidad de la misma familia (g/kg, ml/L/cucharada o pieza/porción).',
        v_ingredient.name, v_ingredient.unit;
    end if;
    -- Sin ciclos: el ingrediente no puede llevar (directa o
    -- indirectamente) a este producto en su receta base.
    if exists (
      with recursive chain(product_id) as (
        select r.ingredient_product_id
          from public.recipe_ingredients r
         where r.store_id = p_store_id
           and r.product_id = v_ingredient.id
           and r.variant_id is null and r.extra_id is null
           and r.choice_option_id is null
        union
        select r.ingredient_product_id
          from public.recipe_ingredients r
          join chain c on c.product_id = r.product_id
         where r.store_id = p_store_id
           and r.variant_id is null and r.extra_id is null
           and r.choice_option_id is null
      )
      select 1 from chain where product_id = p_product_id
    ) then
      raise exception 'Esa receta sería circular: % ya lleva este producto entre sus ingredientes.',
        v_ingredient.name;
    end if;
  end loop;

  delete from public.recipe_ingredients
   where store_id = p_store_id and product_id = p_product_id
     and variant_id is not distinct from p_variant_id
     and extra_id is not distinct from p_extra_id
     and choice_option_id is not distinct from p_choice_option_id;
  for v_item in select value from jsonb_array_elements(p_ingredients) loop
    insert into public.recipe_ingredients
      (store_id, product_id, variant_id, extra_id, choice_option_id,
       ingredient_product_id, quantity, unit, sort_order)
    values
      (p_store_id, p_product_id, p_variant_id, p_extra_id,
       p_choice_option_id,
       (v_item ->> 'ingredient_product_id')::uuid,
       (v_item ->> 'quantity')::numeric, v_item ->> 'unit', v_count);
    v_count := v_count + 1;
  end loop;

  if p_variant_id is not null and p_factor is not null then
    if p_factor = 1 then
      delete from public.variant_recipe_factors
       where store_id = p_store_id and variant_id = p_variant_id;
    else
      insert into public.variant_recipe_factors
        (store_id, product_id, variant_id, factor)
      values (p_store_id, p_product_id, p_variant_id, p_factor)
      on conflict (variant_id) do update
        set factor = excluded.factor, product_id = excluded.product_id;
    end if;
  end if;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (p_store_id, auth.uid(), 'save_recipe', 'products', p_product_id,
          jsonb_build_object('ingredients', v_count,
                             'variant_id', p_variant_id,
                             'extra_id', p_extra_id,
                             'choice_option_id', p_choice_option_id,
                             'factor', p_factor));
  return jsonb_build_object('product_id', p_product_id,
                            'ingredients', v_count);
end;
$$;

revoke execute on function
  public.save_recipe(uuid, uuid, uuid, uuid, uuid, numeric, jsonb)
  from public, anon;
grant execute on function
  public.save_recipe(uuid, uuid, uuid, uuid, uuid, numeric, jsonb)
  to authenticated;

comment on function public.save_recipe(uuid, uuid, uuid, uuid, uuid, numeric, jsonb) is
  'Guarda/reemplaza la receta de un destino (base, variante+factor, extra o elección). Permiso products.write; errores en español.';
