-- Pruebas de perfil por giro (migración 024) para PostgreSQL local.
-- NO correr en producción. Correr con scripts/test-sql.py.
--
-- Cubre: alta/aceptación de odontología sin pedidos/pick up/comer
-- dentro (aunque el plan incluya especialidades), comida/comercio
-- intactos, corrección segura de existentes tipo «Integra+»
-- (reaplicando la migración, idempotente), negocio mixto con catálogo
-- con precios respetado, pedido público rechazado sin capacidad de
-- pedidos, comer dentro solo comida, plantilla odontología $0/no
-- disponible y vista pública con extra_capabilities.

delete from public.business_registration_requests
 where email like '%@perfil.test.mx';
delete from public.operations
 where store_id in (select id from public.stores
                     where slug like 'perfil-%');
delete from public.stores where slug like 'perfil-%';
delete from auth.users where email like '%@perfil.test.mx';

insert into auth.users (id, email) values
  ('a2400000-0000-4000-8000-000000000001', 'super@perfil.test.mx'),
  ('a2400000-0000-4000-8000-000000000002', 'dental@perfil.test.mx');
insert into public.platform_admins (user_id)
values ('a2400000-0000-4000-8000-000000000001')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Aceptar odontología en plan Pro: nace de citas, no de comida
-- ---------------------------------------------------------------------------
do $$
declare
  v_submit jsonb;
  v_id uuid;
  v_result jsonb;
  v_store uuid;
begin
  perform set_config('app.current_user_id', '', false);
  v_submit := public.submit_business_registration(
    'Dental Prueba Perfil', 'odontologia', 'San Agustín Loxicha',
    'Barrio Santa María', 'Dueña Dental', '9512223355',
    'dental@perfil.test.mx', '', false, true,
    'perfil-dental-clave-1', '');
  select id into v_id from public.business_registration_requests
   where folio = v_submit ->> 'folio';
  perform set_config('app.current_user_id',
                     'a2400000-0000-4000-8000-000000000001', false);
  v_result := public.platform_accept_business_request(
    v_id, 'pro', 'perfil-dental');
  v_store := (v_result ->> 'store_id')::uuid;
  if exists (select 1 from public.stores
              where id = v_store and (
                is_public or accepts_public_requests or offers_delivery
                or offers_pickup or offers_dine_in
                or extra_capabilities <> '{}'::text[])) then
    raise exception 'FALLO: odontología nació con pedidos/entregas';
  end if;
  if not exists (select 1 from public.store_modules
                  where store_id = v_store and module_key = 'agenda'
                    and activated) then
    raise exception 'FALLO: odontología sin módulo agenda activado';
  end if;
  -- El plan Pro incluye gastronomía en el snapshot, pero NO activada:
  -- un consultorio no nace con Pedidos encendido.
  if exists (select 1 from public.store_modules
              where store_id = v_store and module_key = 'gastronomia'
                and activated) then
    raise exception 'FALLO: odontología nació con gastronomía activada';
  end if;
  if not exists (select 1 from public.store_subscriptions
                  where store_id = v_store
                    and 'agenda' = any (modules_snapshot)) then
    raise exception 'FALLO: snapshot sin agenda incluida por giro';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Alta manual comida/comercio: intactos (pick up sí, comer dentro no
-- de nacimiento; comercio sin mesas en su perfil)
-- ---------------------------------------------------------------------------
do $$
declare
  v_cafe uuid;
  v_tienda uuid;
begin
  perform set_config('app.current_user_id',
                     'a2400000-0000-4000-8000-000000000001', false);
  v_cafe := public.create_store_with_owner(
    'Café Perfil', 'perfil-cafe-alta', 'cafeteria');
  v_tienda := public.create_store_with_owner(
    'Tienda Perfil', 'perfil-tienda-alta', 'tienda');
  if not exists (select 1 from public.stores
                  where id = v_cafe and offers_pickup
                    and not offers_dine_in
                    and not accepts_public_requests) then
    raise exception 'FALLO: cafetería no nació con pick up de comida';
  end if;
  if not exists (select 1 from public.store_modules
                  where store_id = v_cafe and module_key = 'gastronomia'
                    and activated) then
    raise exception 'FALLO: cafetería sin gastronomía activada';
  end if;
  if not exists (select 1 from public.stores
                  where id = v_tienda and offers_pickup
                    and not offers_dine_in) then
    raise exception 'FALLO: comercio no nació recoger sin comer dentro';
  end if;
  if not exists (select 1 from public.store_modules
                  where store_id = v_tienda
                    and module_key = 'gastronomia' and activated) then
    raise exception 'FALLO: comercio sin bandeja de pedidos activada';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Existentes mal configurados: sembrar y reaplicar la migración 024
-- ---------------------------------------------------------------------------
insert into public.stores
  (id, slug, name, sector, municipality, is_active, is_public, is_open,
   accepts_public_requests, public_payment_methods,
   offers_delivery, offers_pickup, offers_dine_in)
values
  -- Tipo Integra+: consultorio público con todo lo de comida encendido,
  -- sin pedidos ni catálogo con precios (solo plantilla $0).
  ('a2400000-0000-4000-8000-0000000000f1', 'perfil-integra', 'Integra+',
   'consultorio', 'San Agustín Loxicha', true, true, true,
   true, array['efectivo'], true, true, true),
  -- Mixto consciente: consultorio con catálogo con precio real.
  ('a2400000-0000-4000-8000-0000000000f2', 'perfil-mixto', 'Dental Mixto',
   'consultorio', 'San Agustín Loxicha', true, true, true,
   true, array['efectivo'], false, true, false),
  -- Comida intacta, pero con Agenda activada por plan y sin uso.
  ('a2400000-0000-4000-8000-0000000000f3', 'perfil-cafe', 'Café Perfil',
   'cafeteria', 'San Agustín Loxicha', true, true, true,
   true, array['efectivo'], true, true, true),
  -- Alojamiento con pick up heredado, sin evidencia de pedidos.
  ('a2400000-0000-4000-8000-0000000000f4', 'perfil-hotel', 'Hotel Perfil',
   'hotel', 'San Agustín Loxicha', true, true, true,
   true, array['efectivo'], false, true, false);

insert into public.branches (store_id, name)
select id, 'Principal' from public.stores where slug like 'perfil-%'
  and slug not in ('perfil-dental', 'perfil-cafe-alta',
                   'perfil-tienda-alta');

insert into public.products (store_id, name, price, is_available) values
  ('a2400000-0000-4000-8000-0000000000f1', 'Plantilla $0', 0, false),
  ('a2400000-0000-4000-8000-0000000000f2', 'Kit dental', 120, true),
  ('a2400000-0000-4000-8000-0000000000f3', 'Café americano', 45, true);

insert into public.store_modules (store_id, module_key, contracted, activated)
values
  ('a2400000-0000-4000-8000-0000000000f1', 'gastronomia', false, true),
  ('a2400000-0000-4000-8000-0000000000f1', 'agenda', false, true),
  ('a2400000-0000-4000-8000-0000000000f2', 'gastronomia', false, true),
  ('a2400000-0000-4000-8000-0000000000f3', 'gastronomia', false, true),
  ('a2400000-0000-4000-8000-0000000000f3', 'agenda', false, true)
on conflict (store_id, module_key) do update set activated = true;

\i supabase/migrations/20261230002400_perfil_por_giro.sql

do $$
begin
  -- Integra+ corregido: sin pedidos ni entregas, agenda sigue, datos no
  -- borrados (la plantilla $0 sigue ahí).
  if exists (select 1 from public.stores
              where slug = 'perfil-integra' and (
                accepts_public_requests or offers_delivery
                or offers_pickup or offers_dine_in
                or 'pedidos' = any (extra_capabilities))) then
    raise exception 'FALLO: consultorio tipo Integra+ no fue corregido';
  end if;
  if exists (select 1 from public.store_modules sm
              join public.stores s on s.id = sm.store_id
              where s.slug = 'perfil-integra'
                and sm.module_key = 'gastronomia' and sm.activated) then
    raise exception 'FALLO: gastronomía sigue activada en consultorio';
  end if;
  if not exists (select 1 from public.store_modules sm
                  join public.stores s on s.id = sm.store_id
                  where s.slug = 'perfil-integra'
                    and sm.module_key = 'agenda' and sm.activated) then
    raise exception 'FALLO: agenda se apagó en el consultorio corregido';
  end if;
  if not exists (select 1 from public.products p
                  join public.stores s on s.id = p.store_id
                  where s.slug = 'perfil-integra') then
    raise exception 'FALLO: la corrección borró datos';
  end if;
  if not exists (select 1 from public.audit_log a
                  join public.stores s on s.id = a.store_id
                  where s.slug = 'perfil-integra'
                    and a.action = 'sector_profile_correction') then
    raise exception 'FALLO: corrección sin auditoría';
  end if;
  -- Mixto respetado y registrado.
  if not exists (select 1 from public.stores
                  where slug = 'perfil-mixto'
                    and accepts_public_requests and offers_pickup
                    and 'pedidos' = any (extra_capabilities)) then
    raise exception 'FALLO: mixto con catálogo no fue respetado';
  end if;
  -- Comida intacta; su agenda sin uso se desactivó.
  if not exists (select 1 from public.stores
                  where slug = 'perfil-cafe'
                    and accepts_public_requests and offers_delivery
                    and offers_pickup and offers_dine_in) then
    raise exception 'FALLO: la corrección tocó a la comida';
  end if;
  if exists (select 1 from public.store_modules sm
              join public.stores s on s.id = sm.store_id
              where s.slug = 'perfil-cafe'
                and sm.module_key = 'agenda' and sm.activated) then
    raise exception 'FALLO: cafetería conserva agenda sin uso activada';
  end if;
  -- Alojamiento corregido.
  if exists (select 1 from public.stores
              where slug = 'perfil-hotel' and (
                accepts_public_requests or offers_pickup)) then
    raise exception 'FALLO: hotel no fue corregido';
  end if;
  -- La vista pública expone extra_capabilities.
  if not exists (select 1 from public.marketplace_stores
                  where slug = 'perfil-mixto'
                    and 'pedidos' = any (extra_capabilities)) then
    raise exception 'FALLO: vista pública sin extra_capabilities';
  end if;
end $$;

-- Idempotencia: reaplicar no corrige dos veces ni duplica auditoría.
\i supabase/migrations/20261230002400_perfil_por_giro.sql

do $$
begin
  if (select count(*) from public.audit_log a
        join public.stores s on s.id = a.store_id
       where s.slug = 'perfil-integra'
         and a.action = 'sector_profile_correction') <> 1 then
    raise exception 'FALLO: corrección no idempotente';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Defensa en servidor: pedido público solo con capacidad de pedidos
-- ---------------------------------------------------------------------------
update public.stores
   set accepts_public_requests = true, offers_pickup = true,
       offers_dine_in = true
 where slug = 'perfil-integra';
insert into public.products (id, store_id, name, price, is_available)
select 'a2400000-0000-4000-8000-0000000000a1', id, 'Producto prueba',
       50, true
  from public.stores where slug = 'perfil-integra';

set role anon;
do $$
declare
  v_product constant uuid := 'a2400000-0000-4000-8000-0000000000a1';
begin
  begin
    perform public.create_public_request('perfil-integra', 'Ana Prueba',
      '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_product, 'quantity', 1)),
      'perfil-sin-capacidad-1', 'recoger', '', '', '');
    raise exception 'FALLO: consultorio sin extra aceptó un pedido';
  exception when others then
    if sqlerrm not like '%no vende por pedidos%' then raise; end if;
  end;
end $$;
reset role;

-- Con capacidad extra explícita sí puede (mixto), pero comer dentro no.
update public.stores
   set extra_capabilities = array['pedidos']
 where slug = 'perfil-integra';
set role anon;
do $$
declare
  v_product constant uuid := 'a2400000-0000-4000-8000-0000000000a1';
  v_result jsonb;
begin
  v_result := public.create_public_request('perfil-integra', 'Ana Prueba',
    '9510000001', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product, 'quantity', 1)),
    'perfil-mixto-clave-1', 'recoger', '', '', '');
  if v_result ->> 'fulfillment_type' <> 'recoger' then
    raise exception 'FALLO: mixto con extra no pudo recibir pedido';
  end if;
  begin
    perform public.create_public_request('perfil-integra', 'Ana Prueba',
      '9510000001', 'efectivo',
      jsonb_build_array(jsonb_build_object(
        'product_id', v_product, 'quantity', 1)),
      'perfil-comer-dentro-1', 'comer_dentro', '', '', 'Mesa 1');
    raise exception 'FALLO: consultorio mixto aceptó comer dentro';
  exception when others then
    if sqlerrm not like '%Comer dentro solo aplica%' then raise; end if;
  end;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Plantilla odontología: $0, no disponible, sin duplicar
-- ---------------------------------------------------------------------------
do $$
declare
  v_store uuid;
  v_result jsonb;
begin
  select id into v_store from public.stores where slug = 'perfil-dental';
  perform set_config('app.current_user_id',
                     'a2400000-0000-4000-8000-000000000002', false);
  v_result := public.apply_agenda_template(v_store, 'odontologia');
  if (v_result ->> 'services_created')::integer <> 5 then
    raise exception 'FALLO: plantilla odontología no creó 5 servicios: %',
      v_result;
  end if;
  if exists (select 1 from public.appointment_services
              where store_id = v_store
                and (price <> 0 or is_available)) then
    raise exception 'FALLO: plantilla nació con precio o disponible';
  end if;
  if not exists (select 1 from public.appointment_services
                  where store_id = v_store
                    and name = 'Limpieza dental') then
    raise exception 'FALLO: plantilla sin limpieza dental';
  end if;
  v_result := public.apply_agenda_template(v_store, 'odontologia');
  if (v_result ->> 'services_created')::integer <> 0 then
    raise exception 'FALLO: plantilla duplicó servicios';
  end if;
  -- Alias histórico.
  v_result := public.apply_agenda_template(v_store, 'consultorio');
  if (v_result ->> 'services_created')::integer <> 0 then
    raise exception 'FALLO: alias consultorio duplicó servicios';
  end if;
end $$;

select 'perfil_por_giro_tests OK' as result;
