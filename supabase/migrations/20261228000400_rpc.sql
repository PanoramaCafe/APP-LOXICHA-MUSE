-- APP RESTAURANTE — RPC transaccionales.
-- Proyecto Supabase NUEVO Y VACÍO. Todas validan membresía/permiso del actor
-- (auth.uid()), son security definer con search_path fijo y devuelven errores
-- claros en español. La atomicidad la da la transacción de cada llamada.

-- Crear establecimiento con su owner, sucursal principal y plan de prueba ----
create or replace function public.create_store_with_owner(
  p_name text,
  p_slug text,
  p_sector text default 'restaurante',
  p_accent_color text default null,
  p_municipality text default null,
  p_state text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_plan_id text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear un establecimiento.';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre del establecimiento es obligatorio.';
  end if;

  begin
    insert into public.stores (slug, name, accent_color, sector, municipality, state)
    values (lower(trim(p_slug)), trim(p_name), p_accent_color,
            coalesce(nullif(trim(p_sector), ''), 'restaurante'), p_municipality, p_state)
    returning id into v_store_id;
  exception when unique_violation then
    raise exception 'Ese identificador (slug) ya está en uso; elige otro.';
  end;

  insert into public.branches (store_id, name) values (v_store_id, 'Principal');
  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, auth.uid(), 'owner');

  select id into v_plan_id from public.plans
   where id = 'basico' and is_active;
  if v_plan_id is not null then
    insert into public.store_subscriptions
      (store_id, plan_id, status, current_period_start, current_period_end)
    values (v_store_id, v_plan_id, 'trial', now(), now() + interval '30 days');
    insert into public.store_modules (store_id, module_key, contracted, activated)
    select v_store_id, module_key, false, true
      from public.plan_modules where plan_id = v_plan_id;
  end if;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id)
  values (v_store_id, auth.uid(), 'create_store', 'stores', v_store_id);
  return v_store_id;
end;
$$;

-- Ajuste de inventario ---------------------------------------------------------
create or replace function public.adjust_inventory(
  p_store_id uuid,
  p_branch_id uuid,
  p_product_id uuid,
  p_quantity_delta numeric,
  p_reason text default ''
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock numeric;
  v_new numeric;
begin
  if not public.has_store_permission(p_store_id, 'inventory.adjust') then
    raise exception 'Sin permiso para ajustar el inventario.';
  end if;
  if p_quantity_delta is null or p_quantity_delta = 0 then
    raise exception 'El ajuste debe ser distinto de cero.';
  end if;
  if not exists (select 1 from public.branches
                  where id = p_branch_id and store_id = p_store_id and is_active) then
    raise exception 'La sucursal no pertenece a este establecimiento.';
  end if;
  if not exists (select 1 from public.products
                  where id = p_product_id and store_id = p_store_id and is_active) then
    raise exception 'El producto no pertenece a este establecimiento.';
  end if;

  insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
  values (p_store_id, p_branch_id, p_product_id, 0)
  on conflict (branch_id, product_id) do nothing;

  select quantity into v_stock from public.inventory_stock
   where branch_id = p_branch_id and product_id = p_product_id
   for update;
  v_new := v_stock + p_quantity_delta;
  if v_new < 0 then
    raise exception 'El ajuste dejaría el inventario en negativo (actual: %).', v_stock;
  end if;

  update public.inventory_stock set quantity = v_new
   where branch_id = p_branch_id and product_id = p_product_id;
  insert into public.inventory_movements
    (store_id, branch_id, product_id, movement_type, quantity_delta,
     stock_after, reason, created_by)
  values (p_store_id, p_branch_id, p_product_id, 'ajuste', p_quantity_delta,
          v_new, coalesce(p_reason, ''), auth.uid());
  return v_new;
end;
$$;

-- Confirmar venta (POS): atómica e idempotente --------------------------------
-- p_items: [{"product_id": uuid, "quantity": n}, ...] — los precios se leen
-- de la base, nunca del cliente. Cobro en efectivo exige caja abierta.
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
    if v_product.track_inventory then
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (p_store_id, p_branch_id, v_product.id, 0)
      on conflict (branch_id, product_id) do nothing;
      select quantity into v_stock from public.inventory_stock
       where branch_id = p_branch_id and product_id = v_product.id
       for update;
      if v_stock < v_qty then
        raise exception 'Inventario insuficiente de "%": hay % y se piden %.',
          v_product.name, v_stock, v_qty;
      end if;
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_product.price, 2);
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
    insert into public.operation_items
      (store_id, operation_id, product_id, product_name, quantity, unit_price, line_total)
    values (p_store_id, v_operation_id, v_product.id, v_product.name, v_qty,
            v_product.price, round(v_qty * v_product.price, 2));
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

-- Cancelar operación: revierte inventario/pago/caja si era venta -------------
create or replace function public.cancel_operation(
  p_operation_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_item record;
  v_stock numeric;
  v_cash_session uuid;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if v_op.operation_type = 'venta' then
    if not public.has_store_permission(v_op.store_id, 'sales.cancel') then
      raise exception 'Sin permiso para cancelar ventas.';
    end if;
  elsif not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para cancelar operaciones.';
  end if;

  if v_op.status = 'cancelada' then
    return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status in ('rechazada', 'vencida') then
    raise exception 'Una operación % ya no se puede cancelar.', v_op.status;
  end if;
  -- Una venta finalizada sí se cancela (con reversión); el resto sigue la
  -- máquina de estados (finalizada no-venta no se cancela).
  if v_op.status = 'finalizada' and v_op.operation_type <> 'venta' then
    raise exception 'Una operación finalizada ya no se puede cancelar.';
  end if;

  if v_op.operation_type = 'venta' then
    for v_item in
      select oi.product_id, oi.quantity
        from public.operation_items oi
        join public.products p on p.id = oi.product_id
       where oi.operation_id = v_op.id and p.track_inventory
    loop
      insert into public.inventory_stock (store_id, branch_id, product_id, quantity)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, 0)
      on conflict (branch_id, product_id) do nothing;
      update public.inventory_stock
         set quantity = quantity + v_item.quantity
       where branch_id = v_op.branch_id and product_id = v_item.product_id
       returning quantity into v_stock;
      insert into public.inventory_movements
        (store_id, branch_id, product_id, operation_id, movement_type,
         quantity_delta, stock_after, reason, created_by)
      values (v_op.store_id, v_op.branch_id, v_item.product_id, v_op.id,
              'cancelacion_venta', v_item.quantity, v_stock,
              coalesce(nullif(p_reason, ''), 'Cancelación de venta'), auth.uid());
    end loop;

    update public.payments set status = 'reembolsado'
     where operation_id = v_op.id and status = 'completado';

    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta';
    if v_cash_session is not null and v_op.total > 0 and exists (
         select 1 from public.cash_movements
          where operation_id = v_op.id and movement_type = 'venta_efectivo') then
      insert into public.cash_movements
        (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
      values (v_op.store_id, v_cash_session, v_op.id, 'reembolso', v_op.total,
              coalesce(nullif(p_reason, ''), 'Reembolso por cancelación'), auth.uid());
    end if;
  end if;

  -- El trigger de transiciones no permite finalizada→cancelada en general;
  -- la cancelación de venta es la excepción controlada de esta RPC.
  perform set_config('app.allow_sale_cancel', 'on', true);
  update public.operations
     set status = 'cancelada',
         payment_status = case when payment_status = 'pagada'
                               then 'reembolsada' else payment_status end,
         notes = case when coalesce(p_reason, '') <> ''
                      then notes || ' [Cancelada: ' || p_reason || ']' else notes end
   where id = v_op.id;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_op.store_id, auth.uid(), 'cancel_operation', 'operations', v_op.id,
          jsonb_build_object('reason', coalesce(p_reason, '')));

  return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- Transición de operación (motor transversal) ----------------------------------
create or replace function public.transition_operation(
  p_operation_id uuid,
  p_new_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
begin
  select * into v_op from public.operations where id = p_operation_id for update;
  if not found then
    raise exception 'La operación no existe.';
  end if;
  if not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para modificar operaciones.';
  end if;
  if p_new_status = 'cancelada' then
    raise exception 'Para cancelar usa cancel_operation, que revierte efectos.';
  end if;
  -- La validez de la transición la impone el trigger guard_operation_transition.
  update public.operations set status = p_new_status where id = v_op.id;
  if coalesce(p_note, '') <> '' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, note, created_by)
    values (v_op.store_id, v_op.id, v_op.status, p_new_status,
            v_op.payment_status, p_note, auth.uid());
  end if;
  return jsonb_build_object('operation_id', v_op.id, 'status', p_new_status);
end;
$$;

-- Cierre de caja con corte calculado -------------------------------------------
create or replace function public.close_cash_session(
  p_session_id uuid,
  p_counted_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_expected numeric(12,2);
begin
  select * into v_session from public.cash_sessions where id = p_session_id for update;
  if not found then
    raise exception 'La sesión de caja no existe.';
  end if;
  if not public.has_store_permission(v_session.store_id, 'cash.write') then
    raise exception 'Sin permiso para operar la caja.';
  end if;
  if v_session.status <> 'abierta' then
    raise exception 'Esta caja ya está cerrada.';
  end if;
  if p_counted_amount is null or p_counted_amount < 0 then
    raise exception 'El monto contado no puede ser negativo.';
  end if;

  select v_session.opening_amount + coalesce(sum(
           case when movement_type in ('entrada', 'venta_efectivo') then amount
                else -amount end), 0)
    into v_expected
    from public.cash_movements where session_id = p_session_id;

  update public.cash_sessions
     set status = 'cerrada', closed_by = auth.uid(), closed_at = now(),
         counted_amount = p_counted_amount, expected_amount = v_expected,
         difference = p_counted_amount - v_expected
   where id = p_session_id;

  return jsonb_build_object('session_id', p_session_id,
                            'expected_amount', v_expected,
                            'counted_amount', p_counted_amount,
                            'difference', p_counted_amount - v_expected);
end;
$$;

-- La cancelación de una venta finalizada es excepción controlada de la RPC:
-- se ajusta la guarda para permitirla solo con la bandera de sesión activa.
create or replace function public.guard_operation_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if old.status = 'finalizada' and new.status = 'cancelada'
       and old.operation_type = 'venta'
       and coalesce(current_setting('app.allow_sale_cancel', true), '') = 'on' then
      return new;
    end if;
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

-- Grants de ejecución: solo usuarios autenticados ------------------------------
revoke execute on function public.create_store_with_owner(text, text, text, text, text, text) from public, anon;
revoke execute on function public.adjust_inventory(uuid, uuid, uuid, numeric, text) from public, anon;
revoke execute on function public.confirm_sale(uuid, uuid, jsonb, numeric, text, text, uuid) from public, anon;
revoke execute on function public.cancel_operation(uuid, text) from public, anon;
revoke execute on function public.transition_operation(uuid, text, text) from public, anon;
revoke execute on function public.close_cash_session(uuid, numeric) from public, anon;
grant execute on function public.create_store_with_owner(text, text, text, text, text, text) to authenticated;
grant execute on function public.adjust_inventory(uuid, uuid, uuid, numeric, text) to authenticated;
grant execute on function public.confirm_sale(uuid, uuid, jsonb, numeric, text, text, uuid) to authenticated;
grant execute on function public.cancel_operation(uuid, text) to authenticated;
grant execute on function public.transition_operation(uuid, text, text) to authenticated;
grant execute on function public.close_cash_session(uuid, numeric) to authenticated;
