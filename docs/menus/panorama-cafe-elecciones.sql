-- Panorama Café — grupos de elección de Alitas y Malteadas (migración 013).
-- Lo ejecuta el agente principal en Supabase, NO este constructor
-- (ver docs/GRUPOS_ELECCION.md y docs/menus/README.md).
--
-- Precondiciones:
--   1. Migraciones 20261229001200 (extras) y 20261229001300 (elecciones)
--      aplicadas, en ese orden.
--   2. Menú agrupado importado: existen activos los productos «Alitas»
--      (variantes 5/7/10 piezas) y «Malteadas». Si ya importaste el CSV
--      actualizado (con columnas eleccion…), este script solo confirma y
--      limpia; si importaste el CSV anterior, este script crea las
--      elecciones sin reimportar todo.
--
-- Qué hace (idempotente, seguro de reejecutar, no borra nada):
--   * Alitas: grupo requerido «Elige tu salsa» (etiqueta cocina «Salsas»),
--     mínimo 1, máximo general 2 y máximo por tamaño: 5 piezas → 1,
--     7 y 10 piezas → 2. Las 15 salsas del menú real, precio adicional $0.
--     Descripción corta sin «Escríbela en comentarios».
--   * Malteadas: precio único $40 y grupo requerido «Elige tu sabor»,
--     elegir 1. Sabores del menú real: fresa, vainilla, galleta,
--     napolitano y chocolate incluidos ($0); Gansito y Ferrero +$15
--     (en el menú real cuestan $55, no $40: se conserva ese precio).
--     Desactiva las variantes viejas por sabor (is_active = false) para
--     que el sabor se elija solo en el grupo; el historial no se toca.
--
-- Ajusta v_slug si el slug real de la tienda no es 'panorama-cafe'
-- (verifícalo antes en la tienda pública / panel).

do $$
declare
  v_slug constant text := 'panorama-cafe';
  v_store uuid;
  v_alitas uuid;
  v_malteadas uuid;
  v_salsas uuid;
  v_sabor uuid;
  v_item record;
  v_count integer;
begin
  select id into v_store from public.stores where slug = v_slug;
  if v_store is null then
    raise exception 'No existe tienda con slug %. Revisa v_slug.', v_slug;
  end if;

  select id into v_alitas from public.products
   where store_id = v_store and name = 'Alitas' and is_active;
  if v_alitas is null then
    raise exception 'No existe el producto activo «Alitas». Importa primero el menú agrupado.';
  end if;
  select id into v_malteadas from public.products
   where store_id = v_store and name = 'Malteadas' and is_active;
  if v_malteadas is null then
    raise exception 'No existe el producto activo «Malteadas». Importa primero el menú agrupado.';
  end if;
  if (select count(*) from public.product_variants
       where store_id = v_store and product_id = v_alitas and is_active
         and name in ('5 piezas', '7 piezas', '10 piezas')) <> 3 then
    raise exception '«Alitas» debe tener activas las variantes 5, 7 y 10 piezas antes de cargar las salsas.';
  end if;

  -- ------------------------------------------------------------ Alitas
  update public.products
     set description = 'Cocinadas al momento, bañadas en la salsa de tu preferencia, con papitas tipo Ruffles. Elige tu salsa al pedir.'
   where id = v_alitas and store_id = v_store;

  insert into public.product_choice_groups (
    store_id, product_id, name, kitchen_label, is_required,
    min_selections, max_selections, is_active, sort_order)
  values (v_store, v_alitas, 'Elige tu salsa', 'Salsas', true, 1, 2, true, 0)
  on conflict (product_id, name) do update set
    kitchen_label = excluded.kitchen_label,
    is_required = excluded.is_required,
    min_selections = excluded.min_selections,
    max_selections = excluded.max_selections,
    is_active = true,
    sort_order = excluded.sort_order
  returning id into v_salsas;

  for v_item in
    select * from (values
      ('natural', 0), ('BBQ original', 1), ('BBQ miel', 2),
      ('BBQ chipotle', 3), ('BBQ picante', 4), ('Buffalo clásica', 5),
      ('Buffalo red', 6), ('BBQ habanero', 7), ('Valentina clásica', 8),
      ('salsa brava', 9), ('mango habanero dulce', 10),
      ('extrapicante', 11), ('tamarindo habanero', 12),
      ('mango habanero infierno', 13), ('habanero', 14)
    ) as t(name, sort_order)
  loop
    insert into public.product_choice_options (
      store_id, product_id, group_id, name, price, is_available,
      is_active, sort_order)
    values (v_store, v_alitas, v_salsas, v_item.name, 0, true, true,
            v_item.sort_order)
    on conflict (group_id, name) do update set
      price = excluded.price,
      is_active = true,
      sort_order = excluded.sort_order;
    -- is_available no se fuerza: si el negocio marcó una salsa agotada,
    -- reejecutar este script no la revive.
  end loop;

  for v_item in
    select * from (values
      ('5 piezas', 1), ('7 piezas', 2), ('10 piezas', 2)
    ) as t(variant_name, max_selections)
  loop
    insert into public.product_choice_variant_limits (
      store_id, product_id, group_id, variant_id, max_selections)
    select v_store, v_alitas, v_salsas, pv.id, v_item.max_selections
      from public.product_variants pv
     where pv.store_id = v_store and pv.product_id = v_alitas
       and pv.is_active and pv.name = v_item.variant_name
    on conflict (group_id, variant_id) do update set
      max_selections = excluded.max_selections;
  end loop;

  -- --------------------------------------------------------- Malteadas
  update public.products
     set price = 40,
         description = 'Elaboradas con helado. Elige tu sabor al pedir.'
   where id = v_malteadas and store_id = v_store;

  insert into public.product_choice_groups (
    store_id, product_id, name, kitchen_label, is_required,
    min_selections, max_selections, is_active, sort_order)
  values (v_store, v_malteadas, 'Elige tu sabor', '', true, 1, 1, true, 0)
  on conflict (product_id, name) do update set
    kitchen_label = excluded.kitchen_label,
    is_required = excluded.is_required,
    min_selections = excluded.min_selections,
    max_selections = excluded.max_selections,
    is_active = true,
    sort_order = excluded.sort_order
  returning id into v_sabor;

  for v_item in
    select * from (values
      ('fresa', 0, 0), ('vainilla', 0, 1), ('galleta', 0, 2),
      ('napolitano', 0, 3), ('chocolate', 0, 4),
      ('Gansito', 15, 5), ('Ferrero', 15, 6)
    ) as t(name, price, sort_order)
  loop
    insert into public.product_choice_options (
      store_id, product_id, group_id, name, price, is_available,
      is_active, sort_order)
    values (v_store, v_malteadas, v_sabor, v_item.name, v_item.price,
            true, true, v_item.sort_order)
    on conflict (group_id, name) do update set
      price = excluded.price,
      is_active = true,
      sort_order = excluded.sort_order;
  end loop;

  -- El sabor ya no es variante: desactivar las variantes viejas conocidas
  -- (no se borran; pedidos/ventas anteriores conservan su snapshot).
  update public.product_variants
     set is_active = false, is_available = false
   where store_id = v_store and product_id = v_malteadas
     and name in ('fresa', 'vainilla', 'galleta', 'napolitano',
                  'chocolate', 'Gansito', 'Ferrero');

  -- ------------------------------------------------------- Verificación
  select count(*) into v_count from public.product_choice_options
   where group_id = v_salsas and is_active;
  raise notice 'Alitas: % salsas activas (esperado 15), máximo 5 pzas=1, 7/10 pzas=2.', v_count;
  select count(*) into v_count from public.product_choice_options
   where group_id = v_sabor and is_active;
  raise notice 'Malteadas: % sabores activos (esperado 7), precio $40, Gansito/Ferrero +$15.', v_count;
  select count(*) into v_count from public.product_variants
   where store_id = v_store and product_id = v_malteadas and is_active;
  raise notice 'Malteadas: % variantes activas restantes (esperado 0).', v_count;
end $$;
