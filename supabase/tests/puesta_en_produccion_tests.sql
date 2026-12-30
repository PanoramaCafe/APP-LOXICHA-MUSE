-- Pruebas de puesta en producción (migración 023): mínimo privilegio en
-- funciones de trigger e índices FK operativos. PostgreSQL local, NO
-- producción. Correr con scripts/test-sql.py.
--
-- Además deja la auditoría de superficie como regresión permanente:
-- anon solo ejecuta las RPC públicas conocidas, no escribe tablas y
-- todas las tablas públicas tienen RLS. (30-dic-2026: se agregó
-- get_food_home de la migración 025 a la lista, revisada a propósito:
-- solo lee las vistas públicas que anon ya podía leer. 30-dic-2026
-- auditoría (026): store_subscription_state salió de la superficie
-- anon/authenticated; las vistas lo usan por dentro.)

do $$
declare
  v_fn text;
  v_anon text[];
  v_esperadas text[] := array[
    'cancel_public_appointment', 'cancel_public_event_order',
    'cancel_public_lodging_reservation', 'cancel_public_request',
    'create_public_appointment', 'create_public_event_order',
    'create_public_lodging_reservation', 'create_public_request',
    'get_business_registration_status', 'get_food_home',
    'get_public_appointment_availability', 'get_public_appointment_status',
    'get_public_event_availability', 'get_public_event_status',
    'get_public_lodging_availability', 'get_public_lodging_status',
    'get_public_request_status', 'store_effectively_open',
    'store_media_can_read_member', 'store_media_can_write',
    'store_media_is_public', 'store_media_store_id',
    'store_module_activated', 'store_publicly_visible',
    'submit_business_registration'
  ];
begin
  -- 1) Funciones de trigger: ni anon ni authenticated las ejecutan.
  foreach v_fn in array array[
    'set_updated_at', 'guard_store_member_change',
    'guard_member_permission_change', 'guard_store_module_change',
    'guard_operation_transition', 'guard_store_media_ref',
    'log_operation_history', 'log_audit'
  ] loop
    if has_function_privilege('anon',
         ('public.' || v_fn || '()')::regprocedure, 'execute')
       or has_function_privilege('authenticated',
         ('public.' || v_fn || '()')::regprocedure, 'execute') then
      raise exception 'FALLO: % sigue ejecutable por anon/authenticated', v_fn;
    end if;
  end loop;

  -- 2) Superficie anon exacta: cualquier RPC nueva expuesta a anon sin
  --    pasar por esta lista rompe la prueba a propósito (revisar antes).
  select array_agg(distinct p.proname order by p.proname) into v_anon
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and has_function_privilege('anon', p.oid, 'execute');
  if v_anon is distinct from v_esperadas then
    raise exception 'FALLO: superficie anon cambió: %', v_anon;
  end if;

  -- 3) anon no escribe ninguna tabla y todas tienen RLS.
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and (has_table_privilege('anon', c.oid, 'insert')
        or has_table_privilege('anon', c.oid, 'update')
        or has_table_privilege('anon', c.oid, 'delete'))
  ) then
    raise exception 'FALLO: anon puede escribir una tabla';
  end if;
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and not c.relrowsecurity
  ) then
    raise exception 'FALLO: hay una tabla pública sin RLS';
  end if;

  -- 4) Ninguna función security definer sin search_path fijo.
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}')) cfg
        where cfg like 'search_path=%')
  ) then
    raise exception 'FALLO: security definer sin search_path';
  end if;

  -- 5) Índices FK operativos de la 023 existen.
  foreach v_fn in array array[
    'products_category_idx', 'product_choice_options_product_idx',
    'product_choice_variant_limits_variant_idx',
    'purchase_items_product_idx', 'purchases_supplier_idx',
    'purchases_branch_idx', 'purchases_cash_session_idx',
    'purchase_payments_cash_session_idx',
    'recipe_ingredients_ingredient_idx', 'recipe_ingredients_variant_idx',
    'recipe_ingredients_extra_idx', 'recipe_ingredients_choice_option_idx',
    'recipe_consumptions_product_idx', 'recipe_consumptions_ingredient_idx',
    'recipe_consumptions_branch_idx', 'variant_recipe_factors_product_idx',
    'recurring_expenses_category_idx', 'recurring_expenses_branch_idx',
    'store_subscriptions_plan_idx',
    'subscription_payments_subscription_idx',
    'store_invitations_branch_idx'
  ] loop
    if not exists (select 1 from pg_indexes
                    where schemaname = 'public' and indexname = v_fn) then
      raise exception 'FALLO: falta el índice %', v_fn;
    end if;
  end loop;

  raise notice 'OK puesta en producción: privilegios, superficie anon, RLS e índices';
end $$;
