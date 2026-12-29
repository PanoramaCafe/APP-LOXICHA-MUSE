-- APP RESTAURANTE — Flujo completo del pedido del cliente (29-dic-2026).
-- Especificación: docs/FLUJO_PEDIDO_CLIENTE.md (aprobada por Jordy).
-- SIN APLICAR a Supabase real todavía: la aplica y verifica el coordinador.
--
-- Decisiones:
-- * Configuración de entrega por tienda (interruptores domicilio/pick up/
--   comer dentro, costo y mínimo de envío, zonas en texto, tiempo estimado
--   y teléfono/WhatsApp de contacto). Defectos seguros para tiendas
--   existentes: pick up sí, domicilio y comer dentro no, envío $0. NO se
--   toca is_open ni ningún dato de Panorama Café: el dueño activa envíos y
--   contacto desde Configuración cuando quiera.
-- * El pedido sigue siendo una operación del motor transversal. Nuevo
--   estado «lista» entre en_ejecucion y finalizada (listo según entrega:
--   recoger / sale a domicilio / en mesa), con transiciones validadas por
--   el trigger existente. en_ejecucion ya NO salta directo a finalizada.
-- * total = subtotal - descuento + impuesto + delivery_fee. Precios y
--   costo de envío SIEMPRE desde la base; lo que mande el cliente se ignora.
-- * Sin pasarela: el pago nace pendiente y se registra con
--   register_operation_payment cuando el negocio cobra de verdad. Efectivo
--   exige caja abierta de la sucursal y genera movimiento de caja
--   'venta_efectivo' (igual que confirm_sale del POS); tarjeta/transferencia
--   solo dejan fila en payments, sin movimiento de caja.
-- * Alarma: acknowledged_at/by registran quién atendió y cuándo. Aceptar,
--   rechazar o cancelar desde el panel también cuentan como atendido.
-- * Cliente privado: al ACEPTAR un pedido marketplace se vincula/crea el
--   cliente de la cartera del negocio por teléfono (sin pisar su nombre).
--   Antes de aceptar no se crea nada: un pedido rechazado o de broma no
--   ensucia la cartera.
-- * anon sigue sin tablas base: solo vistas marketplace_* curadas y RPC
--   security definer con search_path fijo. La vista pública solo suma
--   datos de entrega/contacto que el cliente necesita para pedir y
--   contactar (el contacto lo configura el dueño sabiendo que es público).
-- * Compatibilidad: la RPC de 6 argumentos (app publicada anterior) queda
--   como envoltura que pide «recoger»; la nueva exige forma de entrega.

-- 1) Configuración de entrega en stores --------------------------------------
alter table public.stores
  add column if not exists offers_delivery boolean not null default false,
  add column if not exists delivery_fee numeric(12,2) not null default 0
    check (delivery_fee >= 0 and delivery_fee <= 10000),
  add column if not exists delivery_minimum numeric(12,2) not null default 0
    check (delivery_minimum >= 0 and delivery_minimum <= 50000),
  add column if not exists delivery_zones text not null default ''
    check (length(delivery_zones) <= 500),
  add column if not exists offers_pickup boolean not null default true,
  add column if not exists offers_dine_in boolean not null default false,
  add column if not exists prep_time_minutes integer
    check (prep_time_minutes is null
           or prep_time_minutes between 1 and 480),
  add column if not exists contact_phone text
    check (contact_phone is null or contact_phone ~ '^[0-9]{10}$'),
  add column if not exists contact_whatsapp text
    check (contact_whatsapp is null or contact_whatsapp ~ '^[0-9]{10}$');

comment on column public.stores.offers_delivery is
  'El negocio ofrece envíos a domicilio en pedidos de clientes. Por defecto false.';
comment on column public.stores.delivery_fee is
  'Costo de envío a domicilio configurado por el negocio; la RPC lo lee de aquí, nunca del cliente.';
comment on column public.stores.delivery_minimum is
  'Pedido mínimo (subtotal) para envío a domicilio; 0 = sin mínimo.';
comment on column public.stores.delivery_zones is
  'Zonas de reparto en texto simple que ve el cliente (sin mapas en esta fase).';
comment on column public.stores.offers_pickup is
  'El negocio ofrece pick up / pasar a recoger. Por defecto true (comportamiento anterior).';
comment on column public.stores.offers_dine_in is
  'El negocio ofrece comer dentro en pedidos de clientes. Por defecto false.';
comment on column public.stores.prep_time_minutes is
  'Tiempo estimado de preparación en minutos que se muestra al cliente.';
comment on column public.stores.contact_phone is
  'Teléfono público de contacto (10 dígitos) para el botón de llamada del cliente.';
comment on column public.stores.contact_whatsapp is
  'WhatsApp público de contacto (10 dígitos) para el botón wa.me del cliente.';

-- Si acepta pedidos en línea debe ofrecer al menos una forma de entrega.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'stores_fulfillment_offered_check'
       and conrelid = 'public.stores'::regclass
  ) then
    alter table public.stores
      add constraint stores_fulfillment_offered_check
      check (not accepts_public_requests
             or offers_delivery or offers_pickup or offers_dine_in);
  end if;
end $$;

-- 2) Datos del pedido en operations / operation_items -------------------------
alter table public.operations
  add column if not exists fulfillment_type text
    check (fulfillment_type is null
           or fulfillment_type in ('domicilio', 'recoger', 'comer_dentro')),
  add column if not exists delivery_address text
    check (delivery_address is null
           or length(trim(delivery_address)) between 1 and 300),
  add column if not exists delivery_references text
    check (delivery_references is null
           or length(delivery_references) <= 300),
  add column if not exists delivery_fee numeric(12,2) not null default 0
    check (delivery_fee >= 0),
  add column if not exists table_label text
    check (table_label is null or length(trim(table_label)) between 1 and 60),
  add column if not exists acknowledged_at timestamptz,
  add column if not exists acknowledged_by uuid
    references auth.users (id) on delete set null,
  add column if not exists status_reason text not null default ''
    check (length(status_reason) <= 300);

alter table public.operation_items
  add column if not exists notes text not null default ''
    check (length(notes) <= 200);

comment on column public.operations.fulfillment_type is
  'Forma de entrega elegida: domicilio, recoger (pick up) o comer_dentro. Null en operaciones internas anteriores.';
comment on column public.operations.delivery_fee is
  'Costo de envío cobrado en este pedido, copiado de stores.delivery_fee al enviar (snapshot).';
comment on column public.operations.acknowledged_at is
  'Cuándo se atendió la alarma de pedido nuevo (aceptar/rechazar/cancelar o «Ya lo estoy atendiendo»).';
comment on column public.operations.acknowledged_by is
  'Quién atendió la alarma de pedido nuevo.';
comment on column public.operations.status_reason is
  'Motivo de rechazo/cancelación visible para el cliente en su seguimiento.';
comment on column public.operation_items.notes is
  'Nota del cliente para esta línea («sin cebolla»).';

-- Bandeja/alarma: pedidos marketplace sin atender de cada tienda.
create index if not exists operations_unacknowledged_idx
  on public.operations (store_id, created_at)
  where channel = 'marketplace' and status = 'solicitada'
    and acknowledged_at is null;

-- 3) Estado «lista» y total con envío en los checks --------------------------
-- Los checks originales no tienen nombre fijo en el código: se localizan por
-- su definición y se reemplazan por versiones con nombre.
do $$
declare
  v_con record;
begin
  for v_con in
    select conname, pg_get_constraintdef(oid) as def
      from pg_constraint
     where conrelid = 'public.operations'::regclass and contype = 'c'
  loop
    if v_con.def like '%solicitada%' and v_con.def like '%finalizada%'
       and v_con.def not like '%lista%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
    if v_con.def like '%total%' and v_con.def like '%subtotal%'
       and v_con.def not like '%delivery_fee%' then
      execute format('alter table public.operations drop constraint %I',
                     v_con.conname);
    end if;
  end loop;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_status_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_status_check
      check (status in ('solicitada', 'confirmada', 'en_ejecucion', 'lista',
                        'finalizada', 'rechazada', 'cancelada', 'vencida'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'operations_total_check'
       and conrelid = 'public.operations'::regclass
  ) then
    alter table public.operations
      add constraint operations_total_check
      check (total = subtotal - discount + tax + delivery_fee);
  end if;
end $$;

-- 4) Guarda de transiciones con «lista» + atención de alarma no falsificable -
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
      null; -- excepción controlada de cancel_operation (venta POS)
    elsif not (
      (old.status = 'solicitada'   and new.status in ('confirmada', 'rechazada', 'cancelada', 'vencida')) or
      (old.status = 'confirmada'   and new.status in ('en_ejecucion', 'cancelada', 'vencida')) or
      (old.status = 'en_ejecucion' and new.status in ('lista', 'cancelada')) or
      (old.status = 'lista'        and new.status in ('finalizada', 'cancelada'))
    ) then
      raise exception 'Transición inválida: % → %.', old.status, new.status;
    end if;
  end if;
  if new.store_id is distinct from old.store_id then
    raise exception 'Una operación no puede cambiar de establecimiento.';
  end if;
  -- La atención de la alarma solo se registra una vez, por la persona en
  -- sesión y con la hora actual: nadie firma por otro ni pone hora falsa.
  if new.acknowledged_at is distinct from old.acknowledged_at
     or new.acknowledged_by is distinct from old.acknowledged_by then
    if old.acknowledged_at is not null
       or new.acknowledged_by is distinct from auth.uid()
       or new.acknowledged_at is null
       or new.acknowledged_at < now() - interval '5 minutes'
       or new.acknowledged_at > now() + interval '1 minute' then
      raise exception 'La atención del pedido solo la registra quien lo atiende, una sola vez.';
    end if;
  end if;
  return new;
end;
$$;

-- 5) Vista pública: entrega y contacto que el cliente necesita ---------------
-- Columnas AL FINAL para que create or replace view sea compatible.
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
  s.public_payment_methods,
  s.offers_delivery,
  s.delivery_fee,
  s.delivery_minimum,
  s.delivery_zones,
  s.offers_pickup,
  s.offers_dine_in,
  s.prep_time_minutes,
  s.contact_phone,
  s.contact_whatsapp
from public.stores s
where s.is_public and s.is_active;

revoke all on public.marketplace_stores from public;
grant select on public.marketplace_stores to anon, authenticated;

-- 6) RPC de envío del pedido con forma de entrega ----------------------------
-- p_items: [{"product_id": uuid, "variant_id"?: uuid, "quantity": entero,
--            "note"?: "sin cebolla"}]. Precios, envío y total salen de la
-- base; cualquier precio/costo que mande el cliente se ignora.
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

  -- Productos/variantes de ESA tienda, disponibles; precio desde la base.
  -- Líneas iguales (producto+variante+nota) se suman, tope 99.
  for v_product_id, v_variant_id, v_note, v_qty in
    select (value ->> 'product_id')::uuid,
           nullif(coalesce(value ->> 'variant_id',
                           value ->> 'product_variant_id'), '')::uuid,
           trim(regexp_replace(coalesce(value ->> 'note', ''),
                               '\s+', ' ', 'g')),
           sum((value ->> 'quantity')::numeric)
      from jsonb_array_elements(p_items)
     group by 1, 2, 3
     order by 1, 2, 3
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
      raise exception 'Elige una variante de un producto de tu pedido. Actualiza tu carrito e inténtalo de nuevo.';
    end if;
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
     unit_price, line_total, variant_id, variant_name, notes)
  select v_store.id, v_operation_id, p.id, p.name, agg.qty,
         p.price + coalesce(v.price_delta, 0),
         round(agg.qty * (p.price + coalesce(v.price_delta, 0)), 2),
         v.id, v.name, agg.note
    from (
      select (value ->> 'product_id')::uuid as product_id,
             nullif(coalesce(value ->> 'variant_id',
                             value ->> 'product_variant_id'), '')::uuid
               as variant_id,
             trim(regexp_replace(coalesce(value ->> 'note', ''),
                                 '\s+', ' ', 'g')) as note,
             sum((value ->> 'quantity')::numeric) as qty
        from jsonb_array_elements(p_items)
       group by 1, 2, 3
    ) agg
    join public.products p
      on p.id = agg.product_id and p.store_id = v_store.id
    left join public.product_variants v
      on v.id = agg.variant_id and v.product_id = p.id
         and v.store_id = v_store.id;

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
  'Pedido público del marketplace con forma de entrega: valida tienda abierta/aceptando, entrega ofrecida, pago habilitado, productos/variantes y dirección en el servidor; precios y envío desde la base; sin cobro ni descuento de inventario.';

-- Compatibilidad con la app anterior (6 argumentos): recoger, sin dirección.
-- Si la tienda ya no ofrece recoger, la RPC nueva lo rechaza con explicación.
create or replace function public.create_public_request(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.create_public_request(
    p_store_slug, p_customer_name, p_customer_phone, p_payment_method,
    p_items, p_idempotency_key, 'recoger', '', '', '');
$$;

-- 7) Seguimiento por código: estado legible, entrega, productos, contacto ---
-- Solo con el código uuid no adivinable. Nunca nombre/teléfono del cliente.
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

comment on function public.get_public_request_status(uuid) is
  'Seguimiento público por código uuid: estado, entrega, productos con notas, total, pago y contacto del negocio. Sin nombre ni teléfono del cliente.';

-- 8) Cancelación del cliente: solo en «Orden recibida» (solicitada) ----------
create or replace function public.cancel_public_request(
  p_tracking_code uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_reason text;
begin
  if p_tracking_code is null then
    raise exception 'No encontramos un pedido con ese código de seguimiento.';
  end if;
  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) > 300 or v_reason ~ '[[:cntrl:]]' then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  select * into v_op from public.operations
   where public_tracking_code = p_tracking_code
     and channel = 'marketplace'
   for update;
  if not found then
    raise exception 'No encontramos un pedido con ese código de seguimiento.';
  end if;
  if v_op.status = 'cancelada' then
    return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status <> 'solicitada' then
    raise exception 'Tu pedido ya fue aceptado por el negocio y no se puede cancelar desde aquí. Contacta al negocio para cancelarlo.';
  end if;
  update public.operations
     set status = 'cancelada',
         status_reason = case when v_reason <> '' then v_reason
                              else 'Cancelado por el cliente.' end
   where id = v_op.id;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'cancel_public_request', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object('folio', v_op.folio, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

comment on function public.cancel_public_request(uuid, text) is
  'El cliente cancela su pedido por código de seguimiento solo mientras está en Orden recibida (solicitada).';

-- 9) Atención de la alarma: «Ya lo estoy atendiendo» registrado --------------
create or replace function public.acknowledge_public_request(
  p_operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
begin
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'El pedido no existe.';
  end if;
  if not public.has_store_permission(v_op.store_id, 'operations.write') then
    raise exception 'Sin permiso para atender pedidos de este establecimiento.';
  end if;
  if v_op.channel <> 'marketplace' then
    raise exception 'Solo los pedidos de clientes tienen alarma de atención.';
  end if;
  if v_op.acknowledged_at is not null then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'acknowledged_at', v_op.acknowledged_at,
      'acknowledged_by', v_op.acknowledged_by,
      'idempotent_replay', true);
  end if;
  if v_op.status <> 'solicitada' then
    raise exception 'Este pedido ya no está esperando atención.';
  end if;
  update public.operations
     set acknowledged_at = now(), acknowledged_by = auth.uid()
   where id = v_op.id
   returning * into v_op;
  insert into public.operation_history
    (store_id, operation_id, from_status, to_status, payment_status, note,
     created_by)
  values
    (v_op.store_id, v_op.id, v_op.status, v_op.status, v_op.payment_status,
     'Pedido atendido desde la alarma del panel.', auth.uid());
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'acknowledge_public_request', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio));
  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'acknowledged_at', v_op.acknowledged_at,
    'acknowledged_by', v_op.acknowledged_by,
    'idempotent_replay', false);
end;
$$;

comment on function public.acknowledge_public_request(uuid) is
  'Registra quién atiende un pedido nuevo (acknowledged_at/by) y detiene la alarma sin aceptar ni rechazar todavía.';

-- 10) Cobro registrado conectado a caja ---------------------------------------
-- Efectivo: exige caja abierta de la sucursal y genera movimiento
-- 'venta_efectivo' por el total (consistente con confirm_sale del POS).
-- Tarjeta/transferencia/otro: solo fila en payments, sin movimiento de caja.
create or replace function public.register_operation_payment(
  p_operation_id uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operations%rowtype;
  v_cash_session uuid;
  v_payment_id uuid;
begin
  if p_method is null
     or p_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then
    raise exception 'Elige un método de pago válido.';
  end if;
  select * into v_op from public.operations
   where id = p_operation_id for update;
  if not found then
    raise exception 'El pedido no existe.';
  end if;
  if not public.has_store_permission(v_op.store_id, 'operations.write')
     or not public.has_store_permission(v_op.store_id, 'sales.write') then
    raise exception 'Sin permiso para registrar cobros de este establecimiento.';
  end if;
  if v_op.payment_status = 'pagada' then
    return jsonb_build_object(
      'operation_id', v_op.id, 'folio', v_op.folio,
      'payment_status', 'pagada', 'total', v_op.total,
      'cash_movement', false, 'idempotent_replay', true);
  end if;
  if v_op.status not in ('confirmada', 'en_ejecucion', 'lista', 'finalizada') then
    raise exception 'Primero acepta el pedido para poder registrar su cobro.';
  end if;
  if v_op.total <= 0 then
    raise exception 'El total del pedido debe ser mayor que cero para cobrarlo.';
  end if;

  if p_method = 'efectivo' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal antes de cobrar en efectivo.';
    end if;
  end if;

  insert into public.payments
    (store_id, operation_id, method, amount, received_by)
  values (v_op.store_id, v_op.id, p_method, v_op.total, auth.uid())
  returning id into v_payment_id;

  if p_method = 'efectivo' then
    insert into public.cash_movements
      (store_id, session_id, operation_id, movement_type, amount, reason,
       created_by)
    values
      (v_op.store_id, v_cash_session, v_op.id, 'venta_efectivo', v_op.total,
       'Cobro en efectivo del pedido ' || coalesce(v_op.folio, ''),
       auth.uid());
  end if;

  update public.operations set payment_status = 'pagada' where id = v_op.id;

  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'register_operation_payment', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'method', p_method,
                                 'total', v_op.total,
                                 'cash_movement', p_method = 'efectivo'));

  return jsonb_build_object(
    'operation_id', v_op.id, 'folio', v_op.folio,
    'payment_id', v_payment_id, 'payment_status', 'pagada',
    'total', v_op.total, 'method', p_method,
    'cash_movement', p_method = 'efectivo',
    'idempotent_replay', false);
end;
$$;

comment on function public.register_operation_payment(uuid, text) is
  'Registra el cobro real de un pedido: payments append-only + eje de pago; efectivo exige caja abierta y genera movimiento de caja. Sin pasarela.';

-- 11) Transiciones del negocio: motivo, atención y cliente vinculado ---------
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
  v_note text;
  v_customer_id uuid;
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
  if p_new_status not in ('confirmada', 'en_ejecucion', 'lista',
                          'finalizada', 'rechazada', 'vencida') then
    raise exception 'Estado no válido: %.', coalesce(p_new_status, '');
  end if;
  v_note := trim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g'));
  if length(v_note) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if p_new_status = 'rechazada' and v_note = '' then
    raise exception 'Escribe el motivo del rechazo para avisarle al cliente.';
  end if;

  -- Al aceptar un pedido de cliente entra a la cartera privada por teléfono
  -- (sin pisar el nombre de un cliente ya registrado).
  if p_new_status = 'confirmada' and v_op.channel = 'marketplace'
     and v_op.customer_id is null
     and coalesce(v_op.customer_phone, '') ~ '^[0-9]{10}$' then
    insert into public.customers (store_id, name, phone)
    values (v_op.store_id,
            case when trim(v_op.customer_name) <> ''
                 then v_op.customer_name else 'Cliente' end,
            v_op.customer_phone)
    on conflict (store_id, phone)
      where phone is not null and phone <> ''
      do nothing;
    select id into v_customer_id from public.customers
     where store_id = v_op.store_id and phone = v_op.customer_phone
       and is_active;
  end if;

  -- La validez de la transición la impone guard_operation_transition.
  -- Aceptar/rechazar también atiende la alarma (si nadie la atendió antes).
  update public.operations
     set status = p_new_status,
         customer_id = coalesce(customer_id, v_customer_id),
         acknowledged_at = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         status_reason = case
           when p_new_status in ('rechazada', 'vencida') and v_note <> ''
           then v_note else status_reason end
   where id = v_op.id;

  if v_note <> '' then
    insert into public.operation_history
      (store_id, operation_id, from_status, to_status, payment_status, note, created_by)
    values (v_op.store_id, v_op.id, v_op.status, p_new_status,
            v_op.payment_status, v_note, auth.uid());
  end if;
  insert into public.audit_log
    (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values
    (v_op.store_id, auth.uid(), 'transition_operation', 'operations',
     v_op.id, jsonb_build_object('folio', v_op.folio, 'from', v_op.status,
                                 'to', p_new_status));
  return jsonb_build_object('operation_id', v_op.id, 'status', p_new_status);
end;
$$;

-- 12) Cancelación del negocio: motivo visible y reversión de cobro/caja ------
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
  v_reason text;
  v_cash_paid boolean;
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

  v_reason := trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  if length(v_reason) > 300 then
    raise exception 'El motivo puede tener hasta 300 caracteres.';
  end if;
  if v_op.channel = 'marketplace' and v_reason = '' then
    raise exception 'Escribe el motivo de la cancelación para avisarle al cliente.';
  end if;

  if v_op.status = 'cancelada' then
    return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                              'idempotent_replay', true);
  end if;
  if v_op.status in ('rechazada', 'vencida') then
    raise exception 'Una operación % ya no se puede cancelar.', v_op.status;
  end if;
  if v_op.status = 'finalizada' and v_op.operation_type <> 'venta' then
    raise exception 'Un pedido entregado ya no se puede cancelar.';
  end if;

  -- Reembolso en efectivo: necesita caja abierta para registrar la salida;
  -- sin ella se bloquea la cancelación en vez de perder el movimiento.
  select exists (
    select 1 from public.cash_movements
     where operation_id = v_op.id and movement_type = 'venta_efectivo'
  ) into v_cash_paid;
  if v_cash_paid and v_op.payment_status = 'pagada' then
    select id into v_cash_session from public.cash_sessions
     where branch_id = v_op.branch_id and store_id = v_op.store_id
       and status = 'abierta'
     for update;
    if v_cash_session is null then
      raise exception 'Abre la caja de esta sucursal para registrar el reembolso en efectivo antes de cancelar.';
    end if;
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
              coalesce(nullif(v_reason, ''), 'Cancelación de venta'), auth.uid());
    end loop;
  end if;

  -- Cobro revertido en cualquier tipo de operación (venta o pedido).
  if v_op.payment_status = 'pagada' then
    update public.payments set status = 'reembolsado'
     where operation_id = v_op.id and status = 'completado';
    if v_cash_paid and v_cash_session is not null and v_op.total > 0 then
      insert into public.cash_movements
        (store_id, session_id, operation_id, movement_type, amount, reason, created_by)
      values (v_op.store_id, v_cash_session, v_op.id, 'reembolso', v_op.total,
              coalesce(nullif(v_reason, ''), 'Reembolso por cancelación'), auth.uid());
    end if;
  end if;

  perform set_config('app.allow_sale_cancel', 'on', true);
  update public.operations
     set status = 'cancelada',
         payment_status = case when payment_status = 'pagada'
                               then 'reembolsada' else payment_status end,
         status_reason = case when v_reason <> '' then v_reason
                              else status_reason end,
         acknowledged_at = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_at, now()) else acknowledged_at end,
         acknowledged_by = case
           when v_op.status = 'solicitada' and v_op.channel = 'marketplace'
           then coalesce(acknowledged_by, auth.uid()) else acknowledged_by end,
         notes = case when v_reason <> ''
                      then notes || ' [Cancelada: ' || v_reason || ']' else notes end
   where id = v_op.id;

  insert into public.audit_log (store_id, actor_user_id, action, entity_type, entity_id, detail)
  values (v_op.store_id, auth.uid(), 'cancel_operation', 'operations', v_op.id,
          jsonb_build_object('folio', v_op.folio, 'reason', v_reason));

  return jsonb_build_object('operation_id', v_op.id, 'status', 'cancelada',
                            'idempotent_replay', false);
end;
$$;

-- 13) Historial de la cuenta: entrega, motivo, notas y contacto --------------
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

-- 14) Grants mínimos ----------------------------------------------------------
revoke all on public.operations, public.customers, public.payments
  from public, anon;
revoke execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  from public;
revoke execute on function
  public.create_public_request(
    text, text, text, text, jsonb, text, text, text, text, text)
  from public;
revoke execute on function public.get_public_request_status(uuid) from public;
revoke execute on function public.cancel_public_request(uuid, text) from public;
revoke execute on function public.acknowledge_public_request(uuid)
  from public, anon;
revoke execute on function public.register_operation_payment(uuid, text)
  from public, anon;
revoke execute on function public.transition_operation(uuid, text, text)
  from public, anon;
revoke execute on function public.cancel_operation(uuid, text)
  from public, anon;
revoke execute on function public.list_my_public_requests(integer)
  from public, anon;

grant execute on function
  public.create_public_request(text, text, text, text, jsonb, text)
  to anon, authenticated;
grant execute on function
  public.create_public_request(
    text, text, text, text, jsonb, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_request_status(uuid)
  to anon, authenticated;
grant execute on function public.cancel_public_request(uuid, text)
  to anon, authenticated;
grant execute on function public.acknowledge_public_request(uuid)
  to authenticated;
grant execute on function public.register_operation_payment(uuid, text)
  to authenticated;
grant execute on function public.transition_operation(uuid, text, text)
  to authenticated;
grant execute on function public.cancel_operation(uuid, text)
  to authenticated;
grant execute on function public.list_my_public_requests(integer)
  to authenticated;
