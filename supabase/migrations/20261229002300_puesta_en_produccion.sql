-- APP RESTAURANTE — Puesta en producción: auditoría integral
-- (29-dic-2026). SIN APLICAR a Supabase real todavía: la aplica y
-- verifica el agente principal (después de la 022). No toca datos,
-- no desactiva RLS y no cambia comportamiento de negocio.
--
-- Hallazgos de la auditoría que cierra esta migración:
-- 1) Mínimo privilegio: las funciones de trigger heredaban EXECUTE de
--    PUBLIC (default de Postgres). No son llamables como RPC útil
--    (devuelven trigger), pero ninguna función interna debe quedar
--    ejecutable por anon/authenticated «por si acaso». Se revoca; los
--    triggers siguen funcionando porque los ejecuta el motor, no el rol.
-- 2) Índices en llaves foráneas operativas sin índice: sin ellos, cada
--    borrado/actualización del padre y varias consultas del panel hacen
--    escaneo completo de la tabla hija cuando crece. Solo se agregan
--    los de uso operativo real (no created_by y similares).
--
-- La auditoría completa (superficie anon, RLS en 71 tablas, políticas,
-- vistas públicas, anti-abuso) quedó documentada en SECURITY_STATUS.md:
-- fuera de esto no se encontraron huecos que exigieran migración.

-- ---------------------------------------------------------------------------
-- 1) Funciones de trigger: nadie las ejecuta directamente
-- ---------------------------------------------------------------------------
revoke execute on function
  public.set_updated_at(),
  public.guard_store_member_change(),
  public.guard_member_permission_change(),
  public.guard_store_module_change(),
  public.guard_operation_transition(),
  public.guard_store_media_ref(),
  public.log_operation_history(),
  public.log_audit()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Índices FK operativos
-- ---------------------------------------------------------------------------
create index if not exists products_category_idx
  on public.products (category_id);
create index if not exists product_choice_options_product_idx
  on public.product_choice_options (product_id);
create index if not exists product_choice_variant_limits_variant_idx
  on public.product_choice_variant_limits (variant_id);
create index if not exists purchase_items_product_idx
  on public.purchase_items (product_id);
create index if not exists purchases_supplier_idx
  on public.purchases (supplier_id);
create index if not exists purchases_branch_idx
  on public.purchases (branch_id);
create index if not exists purchases_cash_session_idx
  on public.purchases (cash_session_id);
create index if not exists purchase_payments_cash_session_idx
  on public.purchase_payments (cash_session_id);
create index if not exists recipe_ingredients_ingredient_idx
  on public.recipe_ingredients (ingredient_product_id);
create index if not exists recipe_ingredients_variant_idx
  on public.recipe_ingredients (variant_id);
create index if not exists recipe_ingredients_extra_idx
  on public.recipe_ingredients (extra_id);
create index if not exists recipe_ingredients_choice_option_idx
  on public.recipe_ingredients (choice_option_id);
create index if not exists recipe_consumptions_product_idx
  on public.recipe_consumptions (product_id);
create index if not exists recipe_consumptions_ingredient_idx
  on public.recipe_consumptions (ingredient_product_id);
create index if not exists recipe_consumptions_branch_idx
  on public.recipe_consumptions (branch_id);
create index if not exists variant_recipe_factors_product_idx
  on public.variant_recipe_factors (product_id);
create index if not exists recurring_expenses_category_idx
  on public.recurring_expenses (category_id);
create index if not exists recurring_expenses_branch_idx
  on public.recurring_expenses (branch_id);
create index if not exists store_subscriptions_plan_idx
  on public.store_subscriptions (plan_id);
create index if not exists subscription_payments_subscription_idx
  on public.subscription_payments (subscription_id);
create index if not exists store_invitations_branch_idx
  on public.store_invitations (branch_id);
