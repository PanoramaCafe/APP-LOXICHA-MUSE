-- APP RESTAURANTE — Migración 025: primera pantalla en una sola RPC.
--
-- Problema (30-dic-2026, reporte de Jordy: «carga lenta»): la primera
-- pantalla hacía 9 peticiones en 2 oleadas contra las vistas públicas
-- (marketplace_stores y luego productos/categorías/variantes/extras/
-- grupos de elección/opciones/límites/promociones de las tiendas de
-- comida). Medido contra el proyecto real con la clave pública (anon,
-- solo lectura): 2 tiendas, 54 productos, 21 categorías, 103 variantes,
-- 14 extras, 5 grupos, 48 opciones, 3 límites, 0 promociones;
-- ~65 KB de JSON (~16.7 KB comprimidos) en total, pero 0.65–0.9 s por
-- petición desde el entorno de medición: el costo es la latencia por
-- petición y las oleadas, no el tamaño.
--
-- Esta RPC junta todo en UNA petición. Lee SOLO las vistas públicas
-- marketplace_* que anon ya puede leer directamente, con las mismas
-- columnas: no amplía la exposición de datos (sin costos, stock, SKU
-- ni datos internos; tiendas opt-in como en las vistas). No incluye
-- extras: la primera pantalla no los pinta (se piden al abrir la
-- tienda). Límites razonables y deterministas para que la respuesta
-- nunca crezca sin control; hoy sobran (2 tiendas / 54 productos).
-- Si algún día se rebasan, la primera pantalla muestra los primeros
-- según el orden de siempre y la búsqueda completa sigue en
-- /marketplace (vistas paginadas), sin fingir que es todo.
--
-- El frontend la usa con respaldo honesto: si esta migración aún no
-- está aplicada, cae al camino de vistas anterior y nada se rompe.
-- Idempotente (create or replace): reaplicarla no cambia datos.
-- NO destructiva: no toca tablas ni datos reales.

create or replace function public.get_food_home()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with limited_stores as (
    select s.*
      from public.marketplace_stores s
     order by s.is_open desc, s.name, s.slug
     limit 300
  ),
  food_stores as (
    -- Espejo de FOOD_SECTORS + normalizeSector del frontend
    -- (src/shared/catalogLabels.ts): minúsculas y sin acentos.
    select ls.id
      from limited_stores ls
     where translate(lower(trim(ls.sector)),
             'áéíóúüñ', 'aeiouun')
           in ('cafeteria', 'restaurante', 'comida', 'bar')
  )
  select jsonb_build_object(
    'stores', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.is_open desc, x.name, x.slug)
        from limited_stores x
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.name, x.id)
        from (
          select p.*
            from public.marketplace_products p
           where p.store_id in (select id from food_stores)
           order by p.name, p.id
           limit 1000
        ) x
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.sort_order, x.name, x.id)
        from (
          select c.*
            from public.marketplace_categories c
           where c.store_id in (select id from food_stores)
           order by c.sort_order, c.name, c.id
           limit 1000
        ) x
    ), '[]'::jsonb),
    'variants', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.sort_order, x.id)
        from (
          select v.*
            from public.marketplace_product_variants v
           where v.store_id in (select id from food_stores)
           order by v.sort_order, v.id
           limit 4000
        ) x
    ), '[]'::jsonb),
    'choice_groups', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.sort_order, x.id)
        from (
          select g.*
            from public.marketplace_product_choice_groups g
           where g.store_id in (select id from food_stores)
           order by g.sort_order, g.id
           limit 1000
        ) x
    ), '[]'::jsonb),
    'choice_options', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.sort_order, x.id)
        from (
          select o.*
            from public.marketplace_product_choice_options o
           where o.store_id in (select id from food_stores)
           order by o.sort_order, o.id
           limit 4000
        ) x
    ), '[]'::jsonb),
    'choice_variant_limits', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.group_id, x.variant_id)
        from (
          select l.*
            from public.marketplace_product_choice_variant_limits l
           where l.store_id in (select id from food_stores)
           order by l.group_id, l.variant_id
           limit 2000
        ) x
    ), '[]'::jsonb),
    'promotions', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.name, x.id)
        from (
          select pr.*
            from public.marketplace_promotions pr
           where pr.store_id in (select id from food_stores)
           order by pr.name, pr.id
           limit 200
        ) x
    ), '[]'::jsonb)
  );
$$;

comment on function public.get_food_home() is
  'Primera pantalla en una petición (migración 025): mismas filas '
  'públicas de las vistas marketplace_* (tiendas de todos los giros; '
  'catálogo solo de comida, sin extras), con límites. Anon solo lee '
  'lo que ya podía leer vista por vista.';

revoke all on function public.get_food_home() from public;
grant execute on function public.get_food_home() to anon, authenticated;
