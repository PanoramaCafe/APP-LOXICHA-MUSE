-- Panorama Café — Michelada (cerveza + sabor) y Base michelada con sabor.
-- Lo ejecuta el agente principal en Supabase, NO este constructor.
-- Ver docs/GRUPOS_ELECCION.md y docs/menus/README.md.
--
-- Precondiciones:
--   1. Migraciones 20261229001200 (extras) y 20261229001300 (grupos de
--      elección) aplicadas, en ese orden. NO hace
--      falta migración nueva: los grupos ya soportan 2 grupos
--      obligatorios con precio por opción y el servidor suma el total.
--   2. Menú agrupado importado: existen activos «Cervezas» (variantes
--      Corona/Victoria $30, Modelo Negra/Clara $40, Pacífico/Ultra $35)
--      y «Base michelada» $20 en la categoría «Cervezas y micheladas».
--      Si ya reimportaste el CSV actualizado (con Michelada y sabores),
--      este script solo confirma y limpia lo que sobre.
--
-- Qué hace (idempotente, seguro de reejecutar, no borra nada ni toca
-- historial; solo la tienda slug 'panorama-cafe'):
--   * «Cervezas» se queda como hoy: variantes con su precio, sin grupos.
--     Solo confirma precio base $30 y descripciones sin cambios.
--   * Crea/actualiza «Michelada» con precio base $0 y DOS grupos
--     obligatorios (elegir 1 en cada uno):
--       - «Elige tu cerveza» (cocina: «Cerveza»): Corona $30,
--         Victoria $30, Modelo Negra $40, Modelo Clara $40,
--         Pacífico $35, Ultra $35 (precio de la cerveza sola).
--       - «Elige tu sabor» (cocina: «Sabor»): clásica, tamarindo,
--         tamarindo chamoy, mango, mango chamoy, piña, piña chamoy,
--         frutos rojos, manzana verde y maracuyá, cada uno +$20
--         (la base michelada escarchada).
--     Total servidor = cerveza + $20 (desde $50, hasta $60). Cocina ve
--     «Michelada · Cerveza: Corona · Sabor: mango chamoy».
--   * «Base michelada» sola sigue en $20 y gana el grupo obligatorio
--     «Elige tu sabor» con los mismos 10 sabores incluidos ($0).
--   * Desactiva (is_active = false, sin borrar) lo que sobre en esos
--     tres productos: variantes/extras de Michelada y Base michelada,
--     grupos de elección ajenos a los definidos aquí y opciones de
--     cerveza/sabor que ya no estén en la lista real.
--   * No fuerza is_available de productos/opciones existentes: si el
--     negocio apagó algo por agotado, reejecutar no lo revive. Los
--     productos nuevos nacen disponibles.
--
-- Ajusta v_slug si el slug real de la tienda no es 'panorama-cafe'
-- (verifícalo antes en la tienda pública / panel).
do $$
declare
  v_slug constant text := 'panorama-cafe';
  v_store uuid;
  v_category uuid;
  v_cervezas uuid;
  v_michelada uuid;
  v_base uuid;
  v_g_cerveza uuid;
  v_g_sabor_mich uuid;
  v_g_sabor_base uuid;
  v_item record;
  v_count integer;
begin
  select id into v_store from public.stores where slug = v_slug;
  if v_store is null then
    raise exception 'No existe tienda con slug %. Revisa v_slug.', v_slug;
  end if;

  select id into v_category from public.categories
   where store_id = v_store and name = 'Cervezas y micheladas' and is_active;
  if v_category is null then
    raise exception 'No existe la categoría activa «Cervezas y micheladas». Importa primero el menú agrupado.';
  end if;

  select id into v_cervezas from public.products
   where store_id = v_store and name = 'Cervezas' and is_active
   order by created_at limit 1;
  if v_cervezas is null then
    raise exception 'No existe el producto activo «Cervezas». Importa primero el menú agrupado.';
  end if;
  if (select count(*) from public.product_variants
       where store_id = v_store and product_id = v_cervezas and is_active
         and name in ('Corona', 'Victoria', 'Modelo Negra',
                      'Modelo Clara', 'Pacífico', 'Ultra')) <> 6 then
    raise exception '«Cervezas» debe tener activas sus 6 variantes (Corona, Victoria, Modelo Negra, Modelo Clara, Pacífico, Ultra) antes de cargar micheladas.';
  end if;

  select id into v_base from public.products
   where store_id = v_store and name = 'Base michelada' and is_active
   order by created_at limit 1;
  if v_base is null then
    raise exception 'No existe el producto activo «Base michelada». Importa primero el menú agrupado.';
  end if;

  -- ------------------------------------------------------------ Cervezas
  -- Como hoy: variantes con precio propio; sin grupos de elección.
  update public.products set price = 30
   where id = v_cervezas and store_id = v_store;
  update public.product_choice_groups set is_active = false
   where store_id = v_store and product_id = v_cervezas and is_active;

  -- ----------------------------------------------------------- Michelada
  select id into v_michelada from public.products
   where store_id = v_store and name = 'Michelada' and is_active
   order by created_at limit 1;
  if v_michelada is null then
    insert into public.products (
      store_id, category_id, name, description, price,
      is_available, is_active)
    values (
      v_store, v_category, 'Michelada',
      'Cerveza escarchada con hielos. Elige tu cerveza y tu sabor.',
      0, true, true)
    returning id into v_michelada;
  else
    update public.products
       set category_id = v_category,
           description = 'Cerveza escarchada con hielos. Elige tu cerveza y tu sabor.',
           price = 0
     where id = v_michelada and store_id = v_store;
  end if;
  -- Duplicados activos con el mismo nombre: se conserva el primero y se
  -- desactivan los demás (sin borrar; el historial conserva su snapshot).
  update public.products set is_active = false, is_available = false
   where store_id = v_store and name = 'Michelada' and is_active
     and id <> v_michelada;

  -- ------------------------------------------------------- Base michelada
  update public.products
     set category_id = v_category,
         description = 'Escarchado y hielos. Elige tu sabor (incluido).',
         price = 20
   where id = v_base and store_id = v_store;
  update public.products set is_active = false, is_available = false
   where store_id = v_store and name = 'Base michelada' and is_active
     and id <> v_base;

  -- Variantes/extras que sobren en Michelada y Base: desactivar.
  update public.product_variants
     set is_active = false, is_available = false
   where store_id = v_store and product_id in (v_michelada, v_base)
     and is_active;
  update public.product_extras
     set is_active = false, is_available = false
   where store_id = v_store and product_id in (v_michelada, v_base)
     and is_active;

  -- ------------------------------------------- Grupos de elección (3)
  insert into public.product_choice_groups (
    store_id, product_id, name, kitchen_label, is_required,
    min_selections, max_selections, is_active, sort_order)
  values (v_store, v_michelada, 'Elige tu cerveza', 'Cerveza',
          true, 1, 1, true, 0)
  on conflict (product_id, name) do update set
    kitchen_label = excluded.kitchen_label,
    is_required = excluded.is_required,
    min_selections = excluded.min_selections,
    max_selections = excluded.max_selections,
    is_active = true,
    sort_order = excluded.sort_order
  returning id into v_g_cerveza;

  insert into public.product_choice_groups (
    store_id, product_id, name, kitchen_label, is_required,
    min_selections, max_selections, is_active, sort_order)
  values (v_store, v_michelada, 'Elige tu sabor', 'Sabor',
          true, 1, 1, true, 1)
  on conflict (product_id, name) do update set
    kitchen_label = excluded.kitchen_label,
    is_required = excluded.is_required,
    min_selections = excluded.min_selections,
    max_selections = excluded.max_selections,
    is_active = true,
    sort_order = excluded.sort_order
  returning id into v_g_sabor_mich;

  insert into public.product_choice_groups (
    store_id, product_id, name, kitchen_label, is_required,
    min_selections, max_selections, is_active, sort_order)
  values (v_store, v_base, 'Elige tu sabor', 'Sabor',
          true, 1, 1, true, 0)
  on conflict (product_id, name) do update set
    kitchen_label = excluded.kitchen_label,
    is_required = excluded.is_required,
    min_selections = excluded.min_selections,
    max_selections = excluded.max_selections,
    is_active = true,
    sort_order = excluded.sort_order
  returning id into v_g_sabor_base;

  -- Grupos ajenos en Michelada/Base: desactivar (no borrar).
  update public.product_choice_groups set is_active = false
   where store_id = v_store and is_active
     and ((product_id = v_michelada
           and id not in (v_g_cerveza, v_g_sabor_mich))
       or (product_id = v_base and id <> v_g_sabor_base));

  -- ------------------------------------- Opciones: cervezas con precio
  for v_item in
    select * from (values
      ('Corona', 30, 0), ('Victoria', 30, 1), ('Modelo Negra', 40, 2),
      ('Modelo Clara', 40, 3), ('Pacífico', 35, 4), ('Ultra', 35, 5)
    ) as t(name, price, sort_order)
  loop
    insert into public.product_choice_options (
      store_id, product_id, group_id, name, price, is_available,
      is_active, sort_order)
    values (v_store, v_michelada, v_g_cerveza, v_item.name, v_item.price,
            true, true, v_item.sort_order)
    on conflict (group_id, name) do update set
      price = excluded.price,
      is_active = true,
      sort_order = excluded.sort_order;
    -- is_available no se fuerza: una cerveza agotada no revive al reejecutar.
  end loop;
  update public.product_choice_options
     set is_active = false, is_available = false
   where store_id = v_store and group_id = v_g_cerveza and is_active
     and name not in ('Corona', 'Victoria', 'Modelo Negra',
                      'Modelo Clara', 'Pacífico', 'Ultra');

  -- --------------------------- Opciones: sabores (+$20 / incluidos $0)
  for v_item in
    select * from (values
      ('clásica', 0), ('tamarindo', 1), ('tamarindo chamoy', 2),
      ('mango', 3), ('mango chamoy', 4), ('piña', 5),
      ('piña chamoy', 6), ('frutos rojos', 7), ('manzana verde', 8),
      ('maracuyá', 9)
    ) as t(name, sort_order)
  loop
    insert into public.product_choice_options (
      store_id, product_id, group_id, name, price, is_available,
      is_active, sort_order)
    values (v_store, v_michelada, v_g_sabor_mich, v_item.name, 20,
            true, true, v_item.sort_order)
    on conflict (group_id, name) do update set
      price = excluded.price,
      is_active = true,
      sort_order = excluded.sort_order;
    insert into public.product_choice_options (
      store_id, product_id, group_id, name, price, is_available,
      is_active, sort_order)
    values (v_store, v_base, v_g_sabor_base, v_item.name, 0,
            true, true, v_item.sort_order)
    on conflict (group_id, name) do update set
      price = excluded.price,
      is_active = true,
      sort_order = excluded.sort_order;
  end loop;
  update public.product_choice_options
     set is_active = false, is_available = false
   where store_id = v_store
     and group_id in (v_g_sabor_mich, v_g_sabor_base) and is_active
     and name not in ('clásica', 'tamarindo', 'tamarindo chamoy', 'mango',
                      'mango chamoy', 'piña', 'piña chamoy',
                      'frutos rojos', 'manzana verde', 'maracuyá');

  -- ------------------------------------------------------- Verificación
  select count(*) into v_count from public.product_choice_options
   where group_id = v_g_cerveza and is_active;
  raise notice 'Michelada: % cervezas activas (esperado 6), precios 30/30/40/40/35/35.', v_count;
  select count(*) into v_count from public.product_choice_options
   where group_id = v_g_sabor_mich and is_active and price = 20;
  raise notice 'Michelada: % sabores activos a +$20 (esperado 10). Total desde $50 hasta $60.', v_count;
  select count(*) into v_count from public.product_choice_options
   where group_id = v_g_sabor_base and is_active and price = 0;
  raise notice 'Base michelada: % sabores incluidos activos (esperado 10), precio $20.', v_count;
  select count(*) into v_count from public.product_variants
   where store_id = v_store and product_id = v_cervezas and is_active;
  raise notice 'Cervezas sola: % variantes activas (esperado 6), sin grupos.', v_count;
end $$;
