-- APP RESTAURANTE — Grupos de elección del cliente (29-dic-2026).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el agente
-- principal. Diseño completo en docs/GRUPOS_ELECCION.md.
--
-- * Un producto/grupo puede tener grupos de elección editables con
--   products.write: «Elige tu salsa» (Alitas), «Elige tu sabor»
--   (Malteadas). Cada grupo: nombre, etiqueta de cocina, requerido
--   (min > 0), mínimo y máximo de elecciones, opciones con precio
--   ADICIONAL (0 = incluido) y disponibilidad.
-- * El máximo puede variar según la variante elegida
--   (product_choice_variant_limits): alitas 5 piezas → máx 1 salsa;
--   7/10 piezas → máx 2. Sin fila para una variante manda el máximo
--   general del grupo. En el panel se edita como «Con «5 piezas» puede
--   elegir hasta [1]», sin tecnicismos.
-- * El cliente/POS/pedido interno solo mandan ids
--   (choices: [{group_id, option_ids}]): pertenencia a producto y
--   tienda, disponibilidad, mínimo/máximo según variante y duplicados se
--   validan en la base y el precio se cobra DESDE LA BASE. Cualquier
--   precio manipulado en el payload se ignora.
-- * Snapshot en operation_items.choices
--   ([{group_id, group_name, label, options:[{id,name,price}]}]);
--   unit_price ya incluye elecciones. Cocina/seguimiento/historial/POS
--   muestran «Alitas · 7 piezas · Salsas: BBQ miel, Buffalo clásica» y
--   «Malteadas · Fresa».
-- * anon sigue sin tablas base: solo vistas marketplace_product_choice_*.
-- * Compatibilidad: las RPC anteriores (save 3/4 argumentos) siguen; la
--   app nueva usa save de 5 argumentos y, sin esta migración, explica
--   que falta en vez de perder elecciones en silencio.

-- 1) Grupos, opciones y límites por variante --------------------------------
create table if not exists public.product_choice_groups (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null,
  product_id     uuid not null,
  name           text not null check (length(trim(name)) between 1 and 120),
  kitchen_label  text not null default ''
                 check (length(trim(kitchen_label)) <= 60),
  is_required    boolean not null default true,
  min_selections integer not null default 1
                 check (min_selections between 0 and 20),
  max_selections integer not null default 1
                 check (max_selections between 1 and 20),
  is_active      boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (min_selections <= max_selections),
  check (is_required = (min_selections > 0)),
  unique (id, store_id),
  unique (id, product_id),
  unique (product_id, name),
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index if not exists product_choice_groups_product_idx
  on public.product_choice_groups (product_id, sort_order);
create index if not exists product_choice_groups_store_id_idx
  on public.product_choice_groups (store_id);

comment on table public.product_choice_groups is
  'Grupos de elección del cliente por producto (ej. «Elige tu salsa»).';
comment on column public.product_choice_groups.kitchen_label is
  'Cómo se lee en cocina («Salsas: BBQ miel»); vacío = solo la elección.';
comment on column public.product_choice_groups.is_required is
  'Requerido = min_selections > 0 (lo impone el check).';

create table if not exists public.product_choice_options (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null,
  product_id   uuid not null,
  group_id     uuid not null,
  name         text not null check (length(trim(name)) between 1 and 120),
  price        numeric(12,2) not null default 0 check (price >= 0),
  is_available boolean not null default true,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, store_id),
  unique (group_id, name),
  foreign key (group_id, store_id)
    references public.product_choice_groups (id, store_id) on delete cascade,
  foreign key (group_id, product_id)
    references public.product_choice_groups (id, product_id)
    on delete cascade,
  foreign key (product_id, store_id)
    references public.products (id, store_id) on delete cascade
);
create index if not exists product_choice_options_group_idx
  on public.product_choice_options (group_id, sort_order);
create index if not exists product_choice_options_store_id_idx
  on public.product_choice_options (store_id);

comment on table public.product_choice_options is
  'Opciones de un grupo de elección con precio adicional por unidad (0 = incluido).';

-- FK compuesta variante↔producto para los límites (integridad multi-tenant).
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'product_variants_id_product_unique'
       and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint product_variants_id_product_unique
      unique (id, product_id);
  end if;
end $$;

create table if not exists public.product_choice_variant_limits (
  id             uuid not null default gen_random_uuid(),
  store_id       uuid not null,
  product_id     uuid not null,
  group_id       uuid not null,
  variant_id     uuid not null,
  max_selections integer not null check (max_selections between 0 and 20),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (group_id, variant_id),
  constraint product_choice_variant_limits_id_unique unique (id),
  foreign key (group_id, store_id)
    references public.product_choice_groups (id, store_id) on delete cascade,
  foreign key (group_id, product_id)
    references public.product_choice_groups (id, product_id)
    on delete cascade,
  foreign key (variant_id, store_id)
    references public.product_variants (id, store_id) on delete cascade,
  foreign key (variant_id, product_id)
    references public.product_variants (id, product_id) on delete cascade
);
create index if not exists product_choice_variant_limits_store_idx
  on public.product_choice_variant_limits (store_id);

comment on table public.product_choice_variant_limits is
  'Máximo de elecciones según la variante (alitas 5 piezas → 1 salsa; 7/10 → 2). Sin fila manda el máximo general del grupo.';

drop trigger if exists product_choice_groups_set_updated_at
  on public.product_choice_groups;
create trigger product_choice_groups_set_updated_at
  before update on public.product_choice_groups
  for each row execute function public.set_updated_at();
drop trigger if exists product_choice_groups_audit
  on public.product_choice_groups;
create trigger product_choice_groups_audit
  after insert or update or delete on public.product_choice_groups
  for each row execute function public.log_audit();
drop trigger if exists product_choice_options_set_updated_at
  on public.product_choice_options;
create trigger product_choice_options_set_updated_at
  before update on public.product_choice_options
  for each row execute function public.set_updated_at();
drop trigger if exists product_choice_options_audit
  on public.product_choice_options;
create trigger product_choice_options_audit
  after insert or update or delete on public.product_choice_options
  for each row execute function public.log_audit();
drop trigger if exists product_choice_variant_limits_set_updated_at
  on public.product_choice_variant_limits;
create trigger product_choice_variant_limits_set_updated_at
  before update on public.product_choice_variant_limits
  for each row execute function public.set_updated_at();
drop trigger if exists product_choice_variant_limits_audit
  on public.product_choice_variant_limits;
create trigger product_choice_variant_limits_audit
  after insert or update or delete on public.product_choice_variant_limits
  for each row execute function public.log_audit();

alter table public.product_choice_groups enable row level security;
drop policy if exists product_choice_groups_select
  on public.product_choice_groups;
create policy product_choice_groups_select on public.product_choice_groups
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_choice_groups_write
  on public.product_choice_groups;
create policy product_choice_groups_write on public.product_choice_groups
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_choice_groups from public, anon;
grant select, insert, update, delete
  on public.product_choice_groups to authenticated;

alter table public.product_choice_options enable row level security;
drop policy if exists product_choice_options_select
  on public.product_choice_options;
create policy product_choice_options_select on public.product_choice_options
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_choice_options_write
  on public.product_choice_options;
create policy product_choice_options_write on public.product_choice_options
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_choice_options from public, anon;
grant select, insert, update, delete
  on public.product_choice_options to authenticated;

alter table public.product_choice_variant_limits enable row level security;
drop policy if exists product_choice_variant_limits_select
  on public.product_choice_variant_limits;
create policy product_choice_variant_limits_select
  on public.product_choice_variant_limits
  for select to authenticated
  using (public.has_store_permission(store_id, 'products.read'));
drop policy if exists product_choice_variant_limits_write
  on public.product_choice_variant_limits;
create policy product_choice_variant_limits_write
  on public.product_choice_variant_limits
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));
revoke all on public.product_choice_variant_limits from public, anon;
grant select, insert, update, delete
  on public.product_choice_variant_limits to authenticated;

-- 2) Snapshot de elecciones en las líneas -------------------------------------
alter table public.operation_items
  add column if not exists choices jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'operation_items_choices_array_check'
       and conrelid = 'public.operation_items'::regclass
  ) then
    alter table public.operation_items
      add constraint operation_items_choices_array_check
      check (jsonb_typeof(choices) = 'array'
             and jsonb_array_length(choices) <= 10);
  end if;
end $$;
comment on column public.operation_items.choices is
  'Snapshot de elecciones de la línea [{group_id,group_name,label,options:[{id,name,price}]}]; unit_price ya las incluye.';

-- 3) Vistas públicas curadas (anon solo ve esto) ------------------------------
create or replace view public.marketplace_product_choice_groups as
select
  g.id, g.product_id, g.store_id, g.name, g.kitchen_label,
  g.is_required, g.min_selections, g.max_selections, g.sort_order
from public.product_choice_groups g
join public.products p
  on p.id = g.product_id and p.store_id = g.store_id
join public.stores s on s.id = g.store_id
where s.is_public and s.is_active and p.is_active and g.is_active;

create or replace view public.marketplace_product_choice_options as
select
  o.id, o.group_id, o.product_id, o.store_id, o.name, o.price,
  o.is_available, o.sort_order
from public.product_choice_options o
join public.product_choice_groups g
  on g.id = o.group_id and g.store_id = o.store_id
join public.products p
  on p.id = o.product_id and p.store_id = o.store_id
join public.stores s on s.id = o.store_id
where s.is_public and s.is_active and p.is_active
  and g.is_active and o.is_active;

create or replace view public.marketplace_product_choice_variant_limits as
select l.group_id, l.product_id, l.store_id, l.variant_id, l.max_selections
from public.product_choice_variant_limits l
join public.product_choice_groups g
  on g.id = l.group_id and g.store_id = l.store_id
join public.product_variants v
  on v.id = l.variant_id and v.store_id = l.store_id
join public.products p
  on p.id = l.product_id and p.store_id = l.store_id
join public.stores s on s.id = l.store_id
where s.is_public and s.is_active and p.is_active
  and g.is_active and v.is_active;

revoke all on public.marketplace_product_choice_groups from public;
revoke all on public.marketplace_product_choice_options from public;
revoke all on public.marketplace_product_choice_variant_limits from public;
grant select on public.marketplace_product_choice_groups
  to anon, authenticated;
grant select on public.marketplace_product_choice_options
  to anon, authenticated;
grant select on public.marketplace_product_choice_variant_limits
  to anon, authenticated;

-- 4) Validación de elecciones de una línea (uso interno de las RPC) -----------
-- p_choices: [{group_id, option_ids:[uuid]}]. Devuelve total adicional y
-- snapshot desde la base. Rechaza grupo/opción ajenos (otro producto o
-- tienda), retirados, no disponibles, duplicados, falta de requerida y
-- exceso del máximo según la variante elegida.
create or replace function public.validate_line_choices(
  p_store_id uuid,
  p_product_id uuid,
  p_variant_id uuid,
  p_choices jsonb,
  p_product_name text default ''
)
returns table (choices_total numeric, choices_snapshot jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_product_label text := coalesce(nullif(p_product_name, ''), 'un producto');
  v_entry jsonb;
  v_group public.product_choice_groups%rowtype;
  v_option_ids jsonb;
  v_count integer;
  v_distinct integer;
  v_max integer;
  v_total numeric := 0;
  v_group_total numeric := 0;
  v_snapshot jsonb := '[]'::jsonb;
  v_group_snapshot jsonb;
  v_seen_groups uuid[] := '{}';
begin
  if p_choices is null then
    p_choices := '[]'::jsonb;
  end if;
  if jsonb_typeof(p_choices) <> 'array'
     or jsonb_array_length(p_choices) > 10 then
    raise exception 'Las elecciones de «%» no son válidas. Actualiza tu pedido e inténtalo de nuevo.',
      v_product_label;
  end if;

  -- Forma del payload y grupos sin repetir.
  for v_entry in select value from jsonb_array_elements(p_choices) loop
    if jsonb_typeof(v_entry) <> 'object'
       or coalesce(v_entry ->> 'group_id', '')
          !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       or jsonb_typeof(coalesce(v_entry -> 'option_ids', '[]'::jsonb))
          <> 'array' then
      raise exception 'Las elecciones de «%» no son válidas. Actualiza tu pedido e inténtalo de nuevo.',
        v_product_label;
    end if;
    if (v_entry ->> 'group_id')::uuid = any (v_seen_groups) then
      raise exception 'Hay elecciones repetidas en «%». Actualiza tu pedido e inténtalo de nuevo.',
        v_product_label;
    end if;
    v_seen_groups := v_seen_groups || (v_entry ->> 'group_id')::uuid;
    if not exists (
      select 1 from public.product_choice_groups g
       where g.id = (v_entry ->> 'group_id')::uuid
         and g.store_id = p_store_id
         and g.product_id = p_product_id
         and g.is_active
    ) then
      raise exception 'Una elección de «%» ya no está disponible. Actualiza tu pedido e inténtalo de nuevo.',
        v_product_label;
    end if;
  end loop;

  -- Cada grupo activo del producto: mínimo/máximo según variante.
  for v_group in
    select * from public.product_choice_groups g
     where g.store_id = p_store_id and g.product_id = p_product_id
       and g.is_active
     order by g.sort_order, g.name
  loop
    select coalesce(e -> 'option_ids', '[]'::jsonb) into v_option_ids
      from jsonb_array_elements(p_choices) e
     where (e ->> 'group_id')::uuid = v_group.id;
    v_option_ids := coalesce(v_option_ids, '[]'::jsonb);
    v_count := jsonb_array_length(v_option_ids);
    if v_count > 20 then
      raise exception 'En «%», «%» permite hasta 20 elecciones.',
        v_product_label, v_group.name;
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(v_option_ids) o
       where o !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    ) then
      raise exception 'Una opción de «%» en «%» no es válida. Actualiza tu pedido e inténtalo de nuevo.',
        v_group.name, v_product_label;
    end if;
    select count(distinct o) into v_distinct
      from jsonb_array_elements_text(v_option_ids) o;
    if v_distinct <> v_count then
      raise exception 'Hay elecciones repetidas en «%» de «%». Actualiza tu pedido e inténtalo de nuevo.',
        v_group.name, v_product_label;
    end if;
    v_max := coalesce((
      select l.max_selections
        from public.product_choice_variant_limits l
       where l.group_id = v_group.id
         and l.variant_id = p_variant_id
         and l.store_id = p_store_id
    ), v_group.max_selections);
    if v_count < least(v_group.min_selections, v_max) then
      raise exception 'Te falta elegir en «%»: «%» pide al menos % %.',
        v_product_label, v_group.name,
        least(v_group.min_selections, v_max),
        case when least(v_group.min_selections, v_max) = 1
          then 'opción' else 'opciones' end;
    end if;
    if v_count > v_max then
      raise exception 'En «%», «%» permite hasta % con la opción elegida.',
        v_product_label, v_group.name, v_max;
    end if;
    if v_count > 0 then
      if exists (
        select 1
          from jsonb_array_elements_text(v_option_ids) wanted(id)
          left join public.product_choice_options o
            on o.id = wanted.id::uuid
           and o.store_id = p_store_id
           and o.product_id = p_product_id
           and o.group_id = v_group.id
           and o.is_active
           and o.is_available
         where o.id is null
      ) then
        raise exception 'Una opción de «%» en «%» ya no está disponible. Elige otra.',
          v_group.name, v_product_label;
      end if;
      select coalesce(sum(o.price), 0),
             jsonb_build_object(
               'group_id', v_group.id,
               'group_name', v_group.name,
               'label', nullif(trim(v_group.kitchen_label), ''),
               'options', coalesce(jsonb_agg(
                 jsonb_build_object(
                   'id', o.id, 'name', o.name, 'price', o.price)
                 order by o.sort_order, o.name), '[]'::jsonb))
        into v_group_total, v_group_snapshot
        from jsonb_array_elements_text(v_option_ids) wanted(id)
        join public.product_choice_options o
          on o.id = wanted.id::uuid
         and o.store_id = p_store_id
         and o.product_id = p_product_id
         and o.group_id = v_group.id;
      v_total := v_total + v_group_total;
      v_snapshot := v_snapshot || jsonb_build_array(v_group_snapshot);
    end if;
  end loop;

  return query select v_total::numeric, v_snapshot;
end;
$$;
revoke execute on function public.validate_line_choices(
  uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;

-- 5) Guardar grupos de elección de un producto (editor e importación) --------
-- p_groups: [{id?, name, kitchen_label, required, min, max,
--   options: [{id?, name, price (ADICIONAL), available}],
--   variant_limits: [{variant_name, max}]}]
-- p_replace=true (editor): grupos/opciones que no vengan se desactivan
-- (nunca se borran). p_replace=false (importar): solo crea/actualiza lo
-- que viene; lo ausente no se toca. Los límites se resuelven por nombre
-- de variante (el editor/CSV no conocen ids de variantes nuevas).
create or replace function public.save_product_choice_groups(
  p_store_id uuid,
  p_product_id uuid,
  p_groups jsonb,
  p_replace boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group jsonb;
  v_group_id uuid;
  v_group_name text;
  v_min integer;
  v_max integer;
  v_option jsonb;
  v_option_id uuid;
  v_option_name text;
  v_option_price numeric(12,2);
  v_limit jsonb;
  v_variant_id uuid;
  v_seen_groups uuid[] := '{}';
  v_seen_options uuid[] := '{}';
  v_order integer := 0;
  v_option_order integer;
  v_new_groups integer := 0;
  v_updated_groups integer := 0;
  v_new_options integer := 0;
  v_updated_options integer := 0;
  v_existed boolean;
begin
  if p_groups is null or jsonb_typeof(p_groups) <> 'array'
     or jsonb_array_length(p_groups) > 10 then
    raise exception 'Los grupos de elección no son válidos (máximo 10 por producto).';
  end if;
  if exists (
    select 1 from (
      select lower(trim(g ->> 'name')) as n
        from jsonb_array_elements(p_groups) g
       group by 1 having count(*) > 1
    ) dup
  ) then
    raise exception 'Hay grupos de elección con el mismo nombre; déjales nombres distintos.';
  end if;

  for v_group in select value from jsonb_array_elements(p_groups) loop
    v_group_name := trim(coalesce(v_group ->> 'name', ''));
    if length(v_group_name) < 1 or length(v_group_name) > 120 then
      raise exception 'Cada grupo de elección necesita nombre (máx. 120 caracteres), ej. «Elige tu salsa».';
    end if;
    if length(trim(coalesce(v_group ->> 'kitchen_label', ''))) > 60 then
      raise exception 'La etiqueta de cocina de «%» puede tener hasta 60 caracteres.',
        v_group_name;
    end if;
    if jsonb_typeof(v_group -> 'min') is distinct from 'number'
       or jsonb_typeof(v_group -> 'max') is distinct from 'number' then
      raise exception '«%»: indica cuántas debe elegir como mínimo y cuántas puede elegir como máximo.',
        v_group_name;
    end if;
    v_min := (v_group ->> 'min')::integer;
    v_max := (v_group ->> 'max')::integer;
    if (v_group ->> 'min')::numeric <> v_min
       or (v_group ->> 'max')::numeric <> v_max
       or v_min < 0 or v_max < 1 or v_max > 20 or v_min > v_max then
      raise exception '«%»: el mínimo y el máximo deben ser enteros con mínimo ≤ máximo ≤ 20.',
        v_group_name;
    end if;
    if coalesce((v_group ->> 'required')::boolean, v_min > 0)
       <> (v_min > 0) then
      raise exception '«%»: si es obligatorio el mínimo debe ser al menos 1; si es opcional, el mínimo es 0.',
        v_group_name;
    end if;
    if jsonb_typeof(coalesce(v_group -> 'options', '[]'::jsonb)) <> 'array'
       or jsonb_array_length(coalesce(v_group -> 'options', '[]'::jsonb)) = 0
       or jsonb_array_length(coalesce(v_group -> 'options', '[]'::jsonb)) > 50 then
      raise exception '«%» necesita entre 1 y 50 opciones para elegir.',
        v_group_name;
    end if;
    if exists (
      select 1 from (
        select lower(trim(o ->> 'name')) as n
          from jsonb_array_elements(v_group -> 'options') o
         group by 1 having count(*) > 1
      ) dup
    ) then
      raise exception 'Hay opciones repetidas en «%»; déjales nombres distintos.',
        v_group_name;
    end if;

    v_group_id := nullif(v_group ->> 'id', '')::uuid;
    if v_group_id is not null and not exists (
      select 1 from public.product_choice_groups
       where id = v_group_id and store_id = p_store_id
         and product_id = p_product_id
    ) then
      raise exception 'El grupo de elección «%» no pertenece a este producto.',
        v_group_name;
    end if;
    if v_group_id is null then
      select id into v_group_id from public.product_choice_groups
       where product_id = p_product_id and name = v_group_name;
    end if;
    if exists (
      select 1 from public.product_choice_groups
       where product_id = p_product_id
         and lower(name) = lower(v_group_name)
         and id is distinct from v_group_id
    ) then
      raise exception 'Ya existe un grupo de elección llamado «%» en este producto; usa otro nombre.',
        v_group_name;
    end if;
    v_existed := v_group_id is not null;
    insert into public.product_choice_groups (
      id, store_id, product_id, name, kitchen_label, is_required,
      min_selections, max_selections, is_active, sort_order)
    values (
      coalesce(v_group_id, gen_random_uuid()), p_store_id, p_product_id,
      v_group_name, trim(coalesce(v_group ->> 'kitchen_label', '')),
      v_min > 0, v_min, v_max, true, v_order)
    on conflict (id) do update set
      name = excluded.name,
      kitchen_label = excluded.kitchen_label,
      is_required = excluded.is_required,
      min_selections = excluded.min_selections,
      max_selections = excluded.max_selections,
      is_active = true,
      sort_order = excluded.sort_order
    returning id into v_group_id;
    if v_existed then
      v_updated_groups := v_updated_groups + 1;
    else
      v_new_groups := v_new_groups + 1;
    end if;
    v_seen_groups := v_seen_groups || v_group_id;
    v_order := v_order + 1;

    v_seen_options := '{}';
    v_option_order := 0;
    for v_option in
      select value from jsonb_array_elements(v_group -> 'options')
    loop
      v_option_name := trim(coalesce(v_option ->> 'name', ''));
      if length(v_option_name) < 1 or length(v_option_name) > 120 then
        raise exception 'Cada opción de «%» necesita nombre (máx. 120 caracteres).',
          v_group_name;
      end if;
      if jsonb_typeof(v_option -> 'price') is distinct from 'number' then
        raise exception 'El precio adicional de «%» en «%» debe ser un número válido (0 si va incluido).',
          v_option_name, v_group_name;
      end if;
      v_option_price := (v_option ->> 'price')::numeric;
      if v_option_price < 0 then
        raise exception 'El precio adicional de «%» en «%» no puede ser negativo.',
          v_option_name, v_group_name;
      end if;
      v_option_id := nullif(v_option ->> 'id', '')::uuid;
      if v_option_id is not null and not exists (
        select 1 from public.product_choice_options
         where id = v_option_id and store_id = p_store_id
           and product_id = p_product_id and group_id = v_group_id
      ) then
        raise exception 'La opción «%» no pertenece a «%».',
          v_option_name, v_group_name;
      end if;
      if v_option_id is null then
        select id into v_option_id from public.product_choice_options
         where group_id = v_group_id and name = v_option_name;
      end if;
      if exists (
        select 1 from public.product_choice_options
         where group_id = v_group_id
           and lower(name) = lower(v_option_name)
           and id is distinct from v_option_id
      ) then
        raise exception 'Ya existe una opción llamada «%» en «%»; usa otro nombre.',
          v_option_name, v_group_name;
      end if;
      v_existed := v_option_id is not null;
      insert into public.product_choice_options (
        id, store_id, product_id, group_id, name, price,
        is_available, is_active, sort_order)
      values (
        coalesce(v_option_id, gen_random_uuid()), p_store_id, p_product_id,
        v_group_id, v_option_name, v_option_price,
        coalesce((v_option ->> 'available')::boolean, true), true,
        v_option_order)
      on conflict (id) do update set
        name = excluded.name,
        price = excluded.price,
        is_available = excluded.is_available,
        is_active = true,
        sort_order = excluded.sort_order
      returning id into v_option_id;
      if v_existed then
        v_updated_options := v_updated_options + 1;
      else
        v_new_options := v_new_options + 1;
      end if;
      v_seen_options := v_seen_options || v_option_id;
      v_option_order := v_option_order + 1;
    end loop;

    if p_replace then
      update public.product_choice_options
         set is_active = false
       where group_id = v_group_id and store_id = p_store_id and is_active
         and not (id = any (v_seen_options));
    end if;

    -- Mínimo alcanzable con las opciones disponibles que quedaron.
    if v_min > (
      select count(*) from public.product_choice_options
       where group_id = v_group_id and is_active and is_available
    ) then
      raise exception '«%» pide elegir al menos %, pero hay menos opciones disponibles. Agrega opciones o baja el mínimo.',
        v_group_name, v_min;
    end if;

    -- Límites por variante (por nombre): reemplazan los del grupo.
    if v_group ? 'variant_limits' then
      if jsonb_typeof(v_group -> 'variant_limits') <> 'array'
         or jsonb_array_length(v_group -> 'variant_limits') > 50 then
        raise exception 'Los límites por opción de «%» no son válidos.',
          v_group_name;
      end if;
      delete from public.product_choice_variant_limits
       where group_id = v_group_id and store_id = p_store_id;
      for v_limit in
        select value from jsonb_array_elements(v_group -> 'variant_limits')
      loop
        select id into v_variant_id from public.product_variants
         where store_id = p_store_id and product_id = p_product_id
           and is_active
           and lower(name) = lower(trim(coalesce(
             v_limit ->> 'variant_name', '')))
         limit 1;
        if v_variant_id is null then
          raise exception '«%»: la opción «%» no existe en este producto; revisa el límite por opción.',
            v_group_name, coalesce(v_limit ->> 'variant_name', '');
        end if;
        if jsonb_typeof(v_limit -> 'max') is distinct from 'number'
           or (v_limit ->> 'max')::numeric
              <> trunc((v_limit ->> 'max')::numeric)
           or (v_limit ->> 'max')::integer < v_min
           or (v_limit ->> 'max')::integer > 20 then
          raise exception '«%»: el máximo con «%» debe ser un entero entre % y 20.',
            v_group_name, v_limit ->> 'variant_name', v_min;
        end if;
        insert into public.product_choice_variant_limits (
          store_id, product_id, group_id, variant_id, max_selections)
        values (
          p_store_id, p_product_id, v_group_id, v_variant_id,
          (v_limit ->> 'max')::integer)
        on conflict (group_id, variant_id) do update
          set max_selections = excluded.max_selections;
      end loop;
    end if;
  end loop;

  if p_replace then
    update public.product_choice_groups
       set is_active = false
     where product_id = p_product_id and store_id = p_store_id and is_active
       and not (id = any (v_seen_groups));
  end if;

  return jsonb_build_object(
    'new_choice_groups', v_new_groups,
    'updated_choice_groups', v_updated_groups,
    'new_choice_options', v_new_options,
    'updated_choice_options', v_updated_options);
end;
$$;
revoke execute on function public.save_product_choice_groups(
  uuid, uuid, jsonb, boolean) from public, anon, authenticated;

-- Guardar grupo + opciones + extras + elecciones (editor del panel).
-- Reutiliza la RPC de 4 argumentos (migración 012) en la misma
-- transacción: si las elecciones no son válidas, no se guarda nada.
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
  return v_id;
end;
$$;

-- 6) Importar catálogo con extras y elecciones (CSV ampliado) --------------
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


-- 7) POS con extras y elecciones (precios desde la base) --------------------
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
  v_choices_total numeric(12,2);
  v_choices_snapshot jsonb;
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
    -- Elecciones: solo ids; reglas según variante y precio desde la base.
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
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
    -- Elecciones: solo ids; reglas según variante y precio desde la base.
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, choices,
       notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot, v_choices_snapshot,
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


-- 8) Pedido público con extras y elecciones ----------------------------------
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
  v_choices jsonb;
  v_choices_total numeric(12,2);
  v_choices_snapshot jsonb;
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
    -- Elecciones: solo ids (cualquier precio enviado se ignora).
    if v_item ? 'choices'
       and jsonb_typeof(v_item -> 'choices') <> 'array' then
      raise exception 'Las elecciones de un producto no son válidas. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
    if jsonb_array_length(coalesce(v_item -> 'choices', '[]'::jsonb)) > 10 then
      raise exception 'Cada producto puede llevar hasta 10 grupos de elección.';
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
  for v_product_id, v_variant_id, v_note, v_extra_ids, v_choices, v_qty in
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
           coalesce((
             select jsonb_agg(
                      jsonb_build_object(
                        'group_id', g ->> 'group_id',
                        'option_ids', coalesce((
                          select jsonb_agg(o order by o)
                            from jsonb_array_elements_text(
                              coalesce(g -> 'option_ids', '[]'::jsonb)) o
                        ), '[]'::jsonb))
                      order by g ->> 'group_id')
               from jsonb_array_elements(
                 coalesce(value -> 'choices', '[]'::jsonb)) g
           ), '[]'::jsonb),
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2, 3, 4, 5
     order by 1, 2, 3, 4::text, 5::text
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
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        v_store.id, v_product.id, v_variant_id, v_choices,
        v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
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
     unit_price, line_total, variant_id, variant_name, notes, extras,
     choices)
  select v_store.id, v_operation_id, line.product_id, line.product_name,
         line.qty,
         line.base_price + ex.extras_total + ch.choices_total,
         round(line.qty * (line.base_price + ex.extras_total
                           + ch.choices_total), 2),
         line.variant_id, line.variant_name, line.note,
         ex.extras_snapshot, ch.choices_snapshot
    from (
      -- OFFSET 0: barrera para que las validaciones (volátiles, lanzan
      -- error) se evalúen ya con el producto correcto de cada línea.
      select agg.product_id, p.name as product_name,
             p.price + coalesce(v.price_delta, 0) as base_price,
             agg.qty, v.id as variant_id, v.name as variant_name,
             agg.note, agg.extra_ids, agg.choices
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
             coalesce((
             select jsonb_agg(
                      jsonb_build_object(
                        'group_id', g ->> 'group_id',
                        'option_ids', coalesce((
                          select jsonb_agg(o order by o)
                            from jsonb_array_elements_text(
                                coalesce(g -> 'option_ids', '[]'::jsonb)) o
                        ), '[]'::jsonb))
                      order by g ->> 'group_id')
               from jsonb_array_elements(
                   coalesce(value -> 'choices', '[]'::jsonb)) g
             ), '[]'::jsonb) as choices,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2, 3, 4, 5
        ) agg
        join public.products p
          on p.id = agg.product_id and p.store_id = v_store.id
        left join public.product_variants v
          on v.id = agg.variant_id and v.product_id = p.id
             and v.store_id = v_store.id
       offset 0
    ) line
    cross join lateral public.validate_line_extras(
      v_store.id, line.product_id, line.extra_ids, line.product_name) ex
    cross join lateral public.validate_line_choices(
      v_store.id, line.product_id, line.variant_id, line.choices,
      line.product_name) ch;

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
  'Pedido público agrupado: valida tienda, entrega, pago, grupos/opciones/extras/elecciones y comentario en el servidor; precios (opción + extras + elecciones) y envío desde la base; sin cobro ni descuento de inventario.';


-- 9) Seguimiento e historial con snapshot de extras y elecciones -------------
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
                    'choices', i.choices,
                      'choices', i.choices,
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


-- 10) Pedido interno (cocina/mesa) con elecciones validadas en servidor ------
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
  v_choices_total numeric(12,2);
  v_choices_snapshot jsonb;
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
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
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
    select c.choices_total, c.choices_snapshot
      into v_choices_total, v_choices_snapshot
      from public.validate_line_choices(
        p_store_id, v_product.id, v_variant_id,
        coalesce(v_item -> 'choices', '[]'::jsonb), v_product.name) c;
    v_unit_price := v_unit_price + v_extras_total + v_choices_total;
    v_note := left(trim(regexp_replace(
      coalesce(v_item ->> 'note', ''), '\s+', ' ', 'g')), 200);
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity,
       unit_price, line_total, variant_id, variant_name, extras, choices,
       notes)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_unit_price, round(v_qty * v_unit_price, 2),
            v_variant_id,
            case when v_variant_id is null then null else v_variant.name end,
            v_extras_snapshot, v_choices_snapshot, v_note);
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


-- 11) Grants mínimos ----------------------------------------------------------
revoke execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_catalog_product(
  uuid, jsonb, jsonb, jsonb, jsonb) to authenticated;
-- confirm_sale / create_public_request / create_internal_operation /
-- import_catalog / seguimiento conservan sus grants (create or replace
-- no los pierde); se reafirman los públicos por claridad.
grant execute on function public.create_public_request(
  text, text, text, text, jsonb, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;
revoke execute on function public.list_my_public_requests(integer)
  from public, anon;
grant execute on function public.list_my_public_requests(integer)
  to authenticated;
