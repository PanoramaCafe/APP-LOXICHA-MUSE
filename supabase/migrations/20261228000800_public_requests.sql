-- APP RESTAURANTE — Bloque A: solicitudes públicas desde el marketplace.
--
-- Diseño y decisiones (seguridad primero):
-- * Opt-in por tienda: accepts_public_requests nace en false. Solo el negocio
--   (permiso settings.write / configuracion.editar, política stores_update
--   existente) puede activarlo y elegir métodos de pago. Panorama Café queda
--   activada de forma idempotente si existe, igual que en la migración 007.
-- * Métodos de pago: arreglo validado con check (solo efectivo / tarjeta /
--   transferencia, 1 a 3 valores). El defecto es SOLO efectivo: es el método
--   que todo negocio puede recibir sin terminal ni cuenta para transferencia;
--   habilitar tarjeta/transferencia es una decisión consciente del negocio.
--   "Tarjeta" significa terminal física del negocio y "transferencia" es
--   directa al negocio, que la verifica. En la app NO se cobra nada y jamás
--   se piden ni se guardan datos de tarjeta.
-- * anon sigue SIN acceso a tablas base (operations, customers, payments,
--   products, stores...). Solo lee las vistas marketplace_* y puede ejecutar
--   las dos RPC de este archivo, security definer con search_path fijo, que
--   validan todo en el servidor: tienda visible + abierta + acepta
--   solicitudes, sucursal activa de esa tienda, productos activos y
--   disponibles DE ESA tienda, precios SIEMPRE desde la base (cualquier
--   precio que mande el cliente se ignora), cantidades enteras acotadas,
--   método dentro de los aceptados e idempotencia por clave del cliente.
-- * La solicitud entra como operations tipo 'pedido', channel 'marketplace',
--   status 'solicitada', payment_status 'pendiente', SIN fila en payments y
--   SIN descontar inventario. Al confirmar, el negocio usa la transición
--   existente (transition_operation: solicitada → confirmada → en_ejecucion
--   → finalizada) y sigue el flujo de cocina; el pago se registra cuando el
--   negocio cobra de verdad, con el flujo append-only existente
--   (payments + payment_status), usando el método elegido como preselección.
--   El flujo actual de pedidos (internos y marketplace) NO descuenta
--   inventario al crear/confirmar/cobrar: solo confirm_sale (POS) lo hace.
--   El descuento para pedidos queda para un bloque posterior, sin romper
--   confirm_sale; mientras tanto la disponibilidad la controla el negocio
--   con products.is_available.
-- * Precios publicados = precio final al cliente: no se suma impuesto encima
--   (igual que el pedido interno actual, que guarda tax = 0). confirm_sale
--   del POS sí aplica stores.tax_rate; esa diferencia ya existía.
-- * Variantes de producto: el marketplace aún no las expone (la vista de
--   productos no las incluye), así que la RPC las RECHAZA en vez de fingirlas
--   o cobrar mal. Quedan para el bloque de gastronomía/catálogo.
-- * Antiabuso básico en Postgres: máximo 3 solicitudes por tienda+teléfono
--   y 60 por tienda en 15 minutos, serializado con bloqueo de la fila de la
--   tienda. Esto NO sustituye rate limiting de borde ni CAPTCHA si el
--   marketplace crece; es una primera barrera, no la única.
-- * Seguimiento: código uuid no adivinable por solicitud; la RPC de lectura
--   devuelve solo folio, estados, total, tienda, método elegido y fecha.
--   Nunca teléfono, nombre ni datos de otras solicitudes.

-- Configuración por tienda ----------------------------------------------------
alter table public.stores
  add column if not exists accepts_public_requests boolean not null default false,
  add column if not exists public_payment_methods text[] not null
    default array['efectivo']::text[]
    check (cardinality(public_payment_methods) between 1 and 3
           and public_payment_methods
               <@ array['efectivo', 'tarjeta', 'transferencia']::text[]);

comment on column public.stores.accepts_public_requests is
  'Opt-in del negocio: acepta solicitudes públicas desde el marketplace. Por defecto false.';
comment on column public.stores.public_payment_methods is
  'Métodos que el negocio acepta para solicitudes públicas: efectivo en el negocio, tarjeta en su terminal, transferencia directa verificada por el negocio. Sin cobro en la app.';

-- Campos de la solicitud en operations ----------------------------------------
alter table public.operations
  add column if not exists customer_phone text
    check (customer_phone is null or customer_phone ~ '^[0-9]{10}$'),
  add column if not exists requested_payment_method text
    check (requested_payment_method is null
           or requested_payment_method in ('efectivo', 'tarjeta', 'transferencia')),
  add column if not exists public_tracking_code uuid;

comment on column public.operations.customer_phone is
  'Teléfono de contacto (10 dígitos, México) de una solicitud pública. Solo lo ve el negocio dueño de la operación.';
comment on column public.operations.requested_payment_method is
  'Método elegido por el cliente en el marketplace; el pago real se registra después en payments cuando el negocio cobra.';
comment on column public.operations.public_tracking_code is
  'Código uuid no adivinable para seguimiento público de la solicitud. Solo solicitudes marketplace.';

create unique index if not exists operations_public_tracking_idx
  on public.operations (public_tracking_code)
  where public_tracking_code is not null;

-- Soporte del antiabuso (conteo reciente por tienda y teléfono).
create index if not exists operations_marketplace_recent_idx
  on public.operations (store_id, customer_phone, created_at desc)
  where channel = 'marketplace';

-- Vista pública: se agregan columnas AL FINAL para que create or replace
-- view sea compatible con la vista de la migración 007.
create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open,
  s.accepts_public_requests,
  s.public_payment_methods
from public.stores s
where s.is_public and s.is_active;

revoke all on public.marketplace_stores from public;
grant select on public.marketplace_stores to anon, authenticated;

-- RPC pública: crear solicitud -------------------------------------------------
-- p_items: [{"product_id": uuid, "quantity": entero}, ...]. Cualquier campo
-- de precio en p_items se ignora; el precio sale de public.products.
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
  -- Nombre: 2 a 80 caracteres, espacios normalizados, sin controles.
  v_name := trim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  if length(v_name) < 2 or length(v_name) > 80
     or v_name ~ '[[:cntrl:]]' then
    raise exception 'Escribe tu nombre (de 2 a 80 caracteres).';
  end if;

  -- Teléfono México: se acepta con espacios/guiones y lada +52 (o 521);
  -- se guarda normalizado a 10 dígitos.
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
         is not null then
      raise exception 'Las variantes de producto aún no están disponibles en el marketplace.';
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

  -- Bloqueo de la fila de la tienda: serializa las solicitudes públicas de
  -- esta tienda para que idempotencia y antiabuso cuenten sin carreras, y
  -- la configuración leída (abierta/acepta/métodos) sea la vigente.
  select * into v_store from public.stores where id = v_store.id for update;

  -- Idempotencia: misma clave + tienda devuelve la solicitud ya creada,
  -- aunque la tienda haya cerrado después. La clave la genera el cliente
  -- (uuid) y solo quien la tiene puede ver este resumen mínimo.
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

  -- Sucursal principal: la activa más antigua de ESA tienda.
  select id into v_branch_id from public.branches
   where store_id = v_store.id and is_active
   order by created_at, id
   limit 1;
  if v_branch_id is null then
    raise exception 'La tienda aún no tiene una sucursal activa para recibir solicitudes.';
  end if;

  -- Antiabuso básico (no sustituye rate limiting de borde/CAPTCHA).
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

  -- Productos de ESA tienda, activos y disponibles; precio desde la base.
  -- Líneas duplicadas del mismo producto se suman (tope 99 por producto).
  for v_product_id, v_qty in
    select (value ->> 'product_id')::uuid,
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1
     order by 1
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
    v_subtotal := v_subtotal + round(v_qty * v_product.price, 2);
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
       status, payment_status, subtotal, discount, tax, total, folio,
       idempotency_key, created_by)
    values
      (v_store.id, v_branch_id, 'pedido', 'marketplace', v_name,
       v_phone, p_payment_method, v_tracking,
       'solicitada', 'pendiente', v_subtotal, 0, 0, v_subtotal, v_folio,
       p_idempotency_key, auth.uid())
    returning id into v_operation_id;
  exception when unique_violation then
    -- Carrera residual con la misma clave: devolver la solicitud ganadora.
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
     unit_price, line_total)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty, p.price,
         round(agg.qty * p.price, 2)
    from (
      select (value ->> 'product_id')::uuid as product_id,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id;

  -- Auditoría sin datos de contacto: solo folio, total y método elegido.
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

comment on function public.create_public_request(text, text, text, text, jsonb, text) is
  'Solicitud pública del marketplace: valida tienda/productos/método en el servidor, precios desde la base, sin cobro ni descuento de inventario. Devuelve folio, código de seguimiento, total y estado.';

-- RPC pública: seguimiento por código no adivinable ---------------------------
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
           'payment_status', o.payment_status,
           'total', o.total,
           'store_name', s.name,
           'store_slug', s.slug,
           'payment_method', o.requested_payment_method,
           'created_at', o.created_at)
    into v_result
    from public.operations o
    join public.stores s on s.id = o.store_id
   where o.public_tracking_code = p_tracking_code
     and o.channel = 'marketplace';
  return v_result; -- null si el código no existe: no se revela nada más
end;
$$;

comment on function public.get_public_request_status(uuid) is
  'Seguimiento público de una solicitud por su código uuid: solo estados, total, tienda y fecha. Sin teléfono ni nombre.';

-- Grants mínimos: anon/authenticated solo ejecutan estas RPC; las tablas
-- internas siguen cerradas a anon (se reafirma por claridad).
revoke all on public.operations, public.customers, public.payments
  from public, anon;
revoke execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  from public;
revoke execute on function public.get_public_request_status(uuid) from public;
grant execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;

-- Panorama Café (primer negocio de validación) acepta solicitudes.
-- Idempotente: si la tienda aún no existe, no hace nada. No toca los métodos
-- de pago: quedan en el defecto (efectivo) hasta que el negocio habilite
-- tarjeta/transferencia desde Configuración.
update public.stores
set accepts_public_requests = true
where slug = 'panorama-cafe';
