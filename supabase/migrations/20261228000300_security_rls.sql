-- APP RESTAURANTE — Seguridad: helpers, guardas anti-escalada, RLS y grants.
-- Proyecto Supabase NUEVO Y VACÍO. Denegación por defecto: RLS habilitado en
-- TODAS las tablas y ninguna política para anon (sin lectura pública).
-- Las funciones helper son security definer con search_path fijo; al no usar
-- FORCE ROW LEVEL SECURITY, leen las tablas de membresía sin recursión de RLS.

-- Helpers ---------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins where user_id = auth.uid()
  );
$$;

create or replace function public.is_store_member(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_admin() or exists (
    select 1
    from public.store_members m
    join public.stores s on s.id = m.store_id
    where m.store_id = p_store_id
      and m.user_id = auth.uid()
      and m.is_active
      and s.is_active
  );
$$;

create or replace function public.store_role(p_store_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.store_members m
  where m.store_id = p_store_id
    and m.user_id = auth.uid()
    and m.is_active;
$$;

-- RBAC + ABAC: la denegación explícita prevalece sobre grant, perfil y rol.
create or replace function public.has_store_permission(p_store_id uuid, p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_member public.store_members%rowtype;
begin
  if auth.uid() is null then
    return false;
  end if;
  if public.is_platform_admin() then
    return true;
  end if;

  select m.* into v_member
  from public.store_members m
  join public.stores s on s.id = m.store_id
  where m.store_id = p_store_id
    and m.user_id = auth.uid()
    and m.is_active
    and s.is_active;
  if not found then
    return false;
  end if;

  if exists (
    select 1 from public.store_member_permissions
    where store_id = p_store_id and user_id = auth.uid()
      and permission_key = p_permission and effect = 'deny'
  ) then
    return false;
  end if;

  if exists (
    select 1 from public.store_member_permissions
    where store_id = p_store_id and user_id = auth.uid()
      and permission_key = p_permission and effect = 'grant'
  ) then
    return true;
  end if;

  if exists (
    select 1 from public.profile_permissions
    where permission_key = p_permission
      and profile_key = any (v_member.profiles)
  ) then
    return true;
  end if;

  return exists (
    select 1 from public.role_permissions
    where role = v_member.role and permission_key = p_permission
  );
end;
$$;

create or replace function public.store_module_activated(p_store_id uuid, p_module_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_admin() or exists (
    select 1 from public.store_modules
    where store_id = p_store_id and module_key = p_module_key and activated
  );
$$;

-- Guarda anti-escalada en membresías ------------------------------------------
-- Nadie eleva sus propios privilegios; admin no nombra admins ni modifica
-- owners/admins; staff no gestiona personal; siempre queda al menos un owner.
-- auth.uid() nulo = SQL Editor / service_role (operación de plataforma).
create or replace function public.guard_store_member_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_owners integer;
begin
  if auth.uid() is null or public.is_platform_admin() then
    return coalesce(new, old);
  end if;

  -- Bootstrap: crear la primera membresía owner de una tienda nueva
  -- (flujo de create_store_with_owner).
  if tg_op = 'INSERT' and new.user_id = auth.uid() and new.role = 'owner'
     and not exists (select 1 from public.store_members where store_id = new.store_id) then
    return new;
  end if;

  v_actor_role := public.store_role(coalesce(new.store_id, old.store_id));
  if v_actor_role is null
     or not public.has_store_permission(coalesce(new.store_id, old.store_id), 'staff.write') then
    raise exception 'Sin permiso para gestionar el personal de este establecimiento.';
  end if;
  if v_actor_role = 'staff' then
    raise exception 'El personal staff no gestiona membresías.';
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.user_id = auth.uid() then
    raise exception 'Nadie puede modificar su propia membresía.';
  end if;
  if tg_op = 'INSERT' and new.user_id = auth.uid() then
    raise exception 'Nadie puede asignarse una membresía a sí mismo.';
  end if;

  if v_actor_role = 'admin' then
    if tg_op in ('UPDATE', 'DELETE') and old.role in ('admin', 'owner') then
      raise exception 'Un admin no puede modificar a owners ni a otros admins.';
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.role in ('admin', 'owner') then
      raise exception 'Un admin no puede nombrar admins ni owners.';
    end if;
  end if;

  -- Nunca dejar la tienda sin owner activo.
  if tg_op = 'DELETE' and old.role = 'owner' and old.is_active then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and old.is_active
     and (new.role <> 'owner' or not new.is_active) then
    select count(*) into v_owners from public.store_members
     where store_id = old.store_id and role = 'owner' and is_active
       and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'El establecimiento debe conservar al menos un owner activo.';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

create trigger store_members_guard
  before insert or update or delete on public.store_members
  for each row execute function public.guard_store_member_change();

-- Guarda en excepciones de permisos individuales ------------------------------
create or replace function public.guard_member_permission_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid := coalesce(new.store_id, old.store_id);
  v_target_user uuid := coalesce(new.user_id, old.user_id);
  v_actor_role text;
  v_target_role text;
begin
  if auth.uid() is null or public.is_platform_admin() then
    return coalesce(new, old);
  end if;
  if v_target_user = auth.uid() then
    raise exception 'Nadie puede asignarse permisos a sí mismo.';
  end if;
  v_actor_role := public.store_role(v_store_id);
  if v_actor_role is null or v_actor_role = 'staff'
     or not public.has_store_permission(v_store_id, 'staff.write') then
    raise exception 'Sin permiso para modificar permisos del personal.';
  end if;
  select role into v_target_role from public.store_members
   where store_id = v_store_id and user_id = v_target_user;
  if v_actor_role = 'admin' and v_target_role in ('admin', 'owner') then
    raise exception 'Un admin no puede modificar permisos de owners ni de otros admins.';
  end if;
  -- Un admin solo concede permisos que él mismo tiene.
  if tg_op in ('INSERT', 'UPDATE') and new.effect = 'grant'
     and v_actor_role = 'admin'
     and not public.has_store_permission(v_store_id, new.permission_key) then
    raise exception 'No puedes conceder un permiso que tú no tienes.';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger store_member_permissions_guard
  before insert or update or delete on public.store_member_permissions
  for each row execute function public.guard_member_permission_change();

-- Contratar módulos es comercial (plataforma); activarlos es del owner. -------
create or replace function public.guard_store_module_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_platform_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma.';
  end if;
  if tg_op = 'UPDATE' and new.contracted is distinct from old.contracted then
    raise exception 'Contratar módulos es una acción comercial de la plataforma.';
  end if;
  return new;
end;
$$;

create trigger store_modules_guard
  before insert or update on public.store_modules
  for each row execute function public.guard_store_module_change();

-- Transiciones válidas de operaciones, también en UPDATE directo -------------
create or replace function public.guard_operation_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if not (
      (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
      (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida')) or
      (old.status = 'en_ejecucion' and new.status in ('finalizada', 'cancelada'))
    ) then
      raise exception 'Transición inválida: % → %.', old.status, new.status;
    end if;
  end if;
  if new.store_id is distinct from old.store_id then
    raise exception 'Una operación no puede cambiar de establecimiento.';
  end if;
  return new;
end;
$$;

create trigger operations_guard_transition
  before update on public.operations
  for each row execute function public.guard_operation_transition();

-- Historial automático de operaciones -----------------------------------------
create or replace function public.log_operation_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, created_by)
    values (new.store_id, new.id, null, new.status, new.payment_status, auth.uid());
  elsif new.status is distinct from old.status
     or new.payment_status is distinct from old.payment_status then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, created_by)
    values (new.store_id, new.id, old.status, new.status, new.payment_status, auth.uid());
  end if;
  return new;
end;
$$;

create trigger operations_log_history
  after insert or update on public.operations
  for each row execute function public.log_operation_history();

-- Auditoría genérica de entidades sensibles -----------------------------------
create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_entity_id uuid;
begin
  if tg_table_name = 'stores' then
    v_store_id := coalesce(new.id, old.id);
    v_entity_id := v_store_id;
  else
    v_store_id := coalesce(new.store_id, old.store_id);
    v_entity_id := coalesce(new.id, old.id);
  end if;
  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_store_id, auth.uid(), lower(tg_op), tg_table_name, v_entity_id,
          jsonb_build_object('table', tg_table_name, 'op', tg_op));
  return coalesce(new, old);
end;
$$;

create trigger stores_audit after insert or update or delete on public.stores
  for each row execute function public.log_audit();
create trigger products_audit after insert or update or delete on public.products
  for each row execute function public.log_audit();
create trigger cash_sessions_audit after insert or update or delete on public.cash_sessions
  for each row execute function public.log_audit();

-- RLS en todas las tablas ------------------------------------------------------
alter table public.platform_admins enable row level security;
alter table public.stores enable row level security;
alter table public.branches enable row level security;
alter table public.store_members enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profile_permissions enable row level security;
alter table public.store_member_permissions enable row level security;
alter table public.modules enable row level security;
alter table public.plans enable row level security;
alter table public.plan_modules enable row level security;
alter table public.store_subscriptions enable row level security;
alter table public.store_modules enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.inventory_stock enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.customers enable row level security;
alter table public.loyalty_cards enable row level security;
alter table public.loyalty_ledger enable row level security;
alter table public.suppliers enable row level security;
alter table public.restaurant_tables enable row level security;
alter table public.cash_sessions enable row level security;
alter table public.cash_movements enable row level security;
alter table public.operations enable row level security;
alter table public.operation_items enable row level security;
alter table public.operation_history enable row level security;
alter table public.payments enable row level security;
alter table public.promotions enable row level security;
alter table public.audit_log enable row level security;
alter table public.store_integrations enable row level security;

-- Políticas: catálogos (lectura autenticada, escritura solo plataforma) -------
create policy permissions_select on public.permissions
  for select to authenticated using (true);
create policy permissions_write on public.permissions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy role_permissions_select on public.role_permissions
  for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy profile_permissions_select on public.profile_permissions
  for select to authenticated using (true);
create policy profile_permissions_write on public.profile_permissions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy modules_select on public.modules
  for select to authenticated using (true);
create policy modules_write on public.modules
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy plans_select on public.plans
  for select to authenticated using (true);
create policy plans_write on public.plans
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy plan_modules_select on public.plan_modules
  for select to authenticated using (true);
create policy plan_modules_write on public.plan_modules
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy platform_admins_select on public.platform_admins
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
create policy platform_admins_write on public.platform_admins
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Tienda y estructura ----------------------------------------------------------
create policy stores_select on public.stores
  for select to authenticated using (public.is_store_member(id));
-- Sin política de INSERT: las tiendas nacen por create_store_with_owner (RPC).
create policy stores_update on public.stores
  for update to authenticated
  using (public.has_store_permission(id, 'settings.write'))
  with check (public.has_store_permission(id, 'settings.write'));
create policy stores_delete on public.stores
  for delete to authenticated using (public.is_platform_admin());

create policy branches_select on public.branches
  for select to authenticated using (public.is_store_member(store_id));
create policy branches_write on public.branches
  for all to authenticated
  using (public.has_store_permission(store_id, 'settings.write'))
  with check (public.has_store_permission(store_id, 'settings.write'));

create policy store_members_select on public.store_members
  for select to authenticated using (public.is_store_member(store_id));
create policy store_members_write on public.store_members
  for all to authenticated
  using (public.has_store_permission(store_id, 'staff.write'))
  with check (public.has_store_permission(store_id, 'staff.write'));

create policy store_member_permissions_select on public.store_member_permissions
  for select to authenticated using (public.is_store_member(store_id));
create policy store_member_permissions_write on public.store_member_permissions
  for all to authenticated
  using (public.has_store_permission(store_id, 'staff.write'))
  with check (public.has_store_permission(store_id, 'staff.write'));

create policy store_subscriptions_select on public.store_subscriptions
  for select to authenticated using (public.is_store_member(store_id));
create policy store_subscriptions_write on public.store_subscriptions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy store_modules_select on public.store_modules
  for select to authenticated using (public.is_store_member(store_id));
create policy store_modules_write on public.store_modules
  for all to authenticated
  using (public.has_store_permission(store_id, 'modules.write'))
  with check (public.has_store_permission(store_id, 'modules.write'));

-- Datos del negocio por permiso ------------------------------------------------
create policy categories_select on public.categories
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy categories_write on public.categories
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

create policy products_select on public.products
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy products_write on public.products
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

create policy product_variants_select on public.product_variants
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy product_variants_write on public.product_variants
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

-- Inventario: lectura por permiso; escritura solo vía RPC transaccionales.
create policy inventory_stock_select on public.inventory_stock
  for select to authenticated using (public.has_store_permission(store_id, 'inventory.read'));
create policy inventory_movements_select on public.inventory_movements
  for select to authenticated using (public.has_store_permission(store_id, 'inventory.read'));

create policy customers_select on public.customers
  for select to authenticated using (public.has_store_permission(store_id, 'customers.read'));
create policy customers_write on public.customers
  for all to authenticated
  using (public.has_store_permission(store_id, 'customers.write'))
  with check (public.has_store_permission(store_id, 'customers.write'));

create policy loyalty_cards_select on public.loyalty_cards
  for select to authenticated using (public.has_store_permission(store_id, 'customers.read'));
create policy loyalty_cards_write on public.loyalty_cards
  for all to authenticated
  using (public.has_store_permission(store_id, 'customers.write'))
  with check (public.has_store_permission(store_id, 'customers.write'));
create policy loyalty_ledger_select on public.loyalty_ledger
  for select to authenticated using (public.has_store_permission(store_id, 'customers.read'));

create policy suppliers_select on public.suppliers
  for select to authenticated using (public.has_store_permission(store_id, 'suppliers.read'));
create policy suppliers_write on public.suppliers
  for all to authenticated
  using (public.has_store_permission(store_id, 'suppliers.write'))
  with check (public.has_store_permission(store_id, 'suppliers.write'));

create policy restaurant_tables_select on public.restaurant_tables
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
create policy restaurant_tables_write on public.restaurant_tables
  for all to authenticated
  using (public.has_store_permission(store_id, 'settings.write'))
  with check (public.has_store_permission(store_id, 'settings.write'));

create policy cash_sessions_select on public.cash_sessions
  for select to authenticated using (public.has_store_permission(store_id, 'cash.read'));
create policy cash_sessions_write on public.cash_sessions
  for all to authenticated
  using (public.has_store_permission(store_id, 'cash.write'))
  with check (public.has_store_permission(store_id, 'cash.write'));

create policy cash_movements_select on public.cash_movements
  for select to authenticated using (public.has_store_permission(store_id, 'cash.read'));
create policy cash_movements_insert on public.cash_movements
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'cash.write'));
-- Sin UPDATE/DELETE: los movimientos de caja son append-only.

create policy operations_select on public.operations
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
create policy operations_insert on public.operations
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'operations.write'));
create policy operations_update on public.operations
  for update to authenticated
  using (public.has_store_permission(store_id, 'operations.write'))
  with check (public.has_store_permission(store_id, 'operations.write'));
-- Sin DELETE: cancelar es un estado, no un borrado.

create policy operation_items_select on public.operation_items
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
create policy operation_items_insert on public.operation_items
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'operations.write'));

create policy operation_history_select on public.operation_history
  for select to authenticated using (public.has_store_permission(store_id, 'operations.read'));
-- Historial append-only, escrito por trigger.

create policy payments_select on public.payments
  for select to authenticated
  using (public.has_store_permission(store_id, 'sales.read')
         or public.has_store_permission(store_id, 'operations.read'));
create policy payments_insert on public.payments
  for insert to authenticated
  with check (public.has_store_permission(store_id, 'sales.write'));
-- Sin UPDATE/DELETE directos: reembolsos vía cancel_operation.

create policy promotions_select on public.promotions
  for select to authenticated using (public.has_store_permission(store_id, 'products.read'));
create policy promotions_write on public.promotions
  for all to authenticated
  using (public.has_store_permission(store_id, 'products.write'))
  with check (public.has_store_permission(store_id, 'products.write'));

create policy audit_log_select on public.audit_log
  for select to authenticated
  using (public.is_platform_admin()
         or (store_id is not null and public.store_role(store_id) in ('owner', 'admin')));
-- Auditoría append-only, escrita por triggers/RPC.

create policy store_integrations_select on public.store_integrations
  for select to authenticated
  using (public.store_role(store_id) in ('owner', 'admin')
         or public.is_platform_admin());
create policy store_integrations_write on public.store_integrations
  for all to authenticated
  using (public.has_store_permission(store_id, 'settings.write'))
  with check (public.has_store_permission(store_id, 'settings.write'));

-- Grants mínimos ---------------------------------------------------------------
-- anon: nada. authenticated: lo que RLS filtra. service_role (solo servidor)
-- conserva su acceso por diseño de Supabase; nunca va en el frontend.
revoke all on all tables in schema public from public, anon;
revoke all on all sequences in schema public from public, anon, authenticated;

grant select, insert, update, delete on
  public.platform_admins, public.stores, public.branches, public.store_members,
  public.permissions, public.role_permissions, public.profile_permissions,
  public.store_member_permissions, public.modules, public.plans,
  public.plan_modules, public.store_subscriptions, public.store_modules,
  public.categories, public.products, public.product_variants,
  public.customers, public.loyalty_cards, public.suppliers,
  public.restaurant_tables, public.cash_sessions, public.promotions,
  public.store_integrations
to authenticated;

grant select, insert, update on public.operations to authenticated;
grant select, insert on
  public.operation_items, public.payments, public.cash_movements
to authenticated;
grant select on
  public.inventory_stock, public.inventory_movements, public.loyalty_ledger,
  public.operation_history, public.audit_log
to authenticated;

revoke execute on function public.is_platform_admin() from public, anon;
revoke execute on function public.is_store_member(uuid) from public, anon;
revoke execute on function public.store_role(uuid) from public, anon;
revoke execute on function public.has_store_permission(uuid, text) from public, anon;
revoke execute on function public.store_module_activated(uuid, text) from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.is_store_member(uuid) to authenticated;
grant execute on function public.store_role(uuid) to authenticated;
grant execute on function public.has_store_permission(uuid, text) to authenticated;
grant execute on function public.store_module_activated(uuid, text) to authenticated;
