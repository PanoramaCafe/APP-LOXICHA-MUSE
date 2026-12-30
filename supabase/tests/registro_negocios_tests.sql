-- Pruebas de registro de negocios + superadministrador (migración 016)
-- para PostgreSQL local de desarrollo. NO correr en producción.
-- Correr con scripts/test-sql.py (Postgres embebido).
--
-- Cubre: solicitud pública válida/inválida/duplicada/idempotente,
-- antiabuso, consulta de estado folio+correo, anon sin tabla, no-admin
-- rechazado en todo el panel, aceptar crea tienda+plan+módulos con
-- invitación de propietario (y membresía si ya tenía cuenta), rechazar
-- con motivo, alta manual, suspender/activar, cambiar plan, reemitir
-- enlace, auditoría y AISLAMIENTO: un establecimiento no ve productos,
-- pedidos, clientes, personal, caja ni configuración de otro; el
-- superadministrador no entra como dueño a tiendas ajenas.

delete from public.business_registration_requests
 where email like '%@registro.test.mx';
delete from public.operations
 where store_id in (select id from public.stores where slug like 'registro-%'
                    or slug like 'tacos-la-esquina%' or slug like 'papeleria-sol%');
delete from public.stores
 where slug like 'registro-%' or slug like 'tacos-la-esquina%'
    or slug like 'papeleria-sol%';
delete from auth.users where email like '%@registro.test.mx';

insert into auth.users (id, email) values
  ('a1600000-0000-4000-8000-000000000001', 'super@registro.test.mx'),
  ('a1600000-0000-4000-8000-000000000002', 'owner-a@registro.test.mx'),
  ('a1600000-0000-4000-8000-000000000003', 'owner-b@registro.test.mx'),
  ('a1600000-0000-4000-8000-000000000004', 'staff-a@registro.test.mx'),
  ('a1600000-0000-4000-8000-000000000005', 'cliente@registro.test.mx');

insert into public.platform_admins (user_id)
values ('a1600000-0000-4000-8000-000000000001');

-- Dos establecimientos existentes con datos privados en cada uno.
insert into public.stores (id, slug, name, sector, municipality, is_active, is_public, is_open)
values
  ('a1600000-0000-4000-8000-0000000000f1', 'registro-a', 'Café A', 'cafeteria',
   'San Agustín Loxicha', true, true, true),
  ('a1600000-0000-4000-8000-0000000000f2', 'registro-b', 'Tienda B', 'tienda',
   'San Agustín Loxicha', true, true, true);
insert into public.branches (id, store_id, name) values
  ('a1600000-0000-4000-8000-0000000000b1',
   'a1600000-0000-4000-8000-0000000000f1', 'Principal'),
  ('a1600000-0000-4000-8000-0000000000b2',
   'a1600000-0000-4000-8000-0000000000f2', 'Principal');
insert into public.store_members (store_id, user_id, role) values
  ('a1600000-0000-4000-8000-0000000000f1',
   'a1600000-0000-4000-8000-000000000002', 'owner'),
  ('a1600000-0000-4000-8000-0000000000f1',
   'a1600000-0000-4000-8000-000000000004', 'staff'),
  ('a1600000-0000-4000-8000-0000000000f2',
   'a1600000-0000-4000-8000-000000000003', 'owner');
insert into public.products (store_id, name, price) values
  ('a1600000-0000-4000-8000-0000000000f1', 'Producto secreto A', 50),
  ('a1600000-0000-4000-8000-0000000000f2', 'Producto secreto B', 60);
insert into public.customers (store_id, name, phone) values
  ('a1600000-0000-4000-8000-0000000000f1', 'Cliente secreto A', '9510000001'),
  ('a1600000-0000-4000-8000-0000000000f2', 'Cliente secreto B', '9510000002');
insert into public.cash_sessions (id, store_id, branch_id, opened_by, opening_amount)
values
  ('a1600000-0000-4000-8000-0000000000c1',
   'a1600000-0000-4000-8000-0000000000f1',
   'a1600000-0000-4000-8000-0000000000b1',
   'a1600000-0000-4000-8000-000000000002', 500),
  ('a1600000-0000-4000-8000-0000000000c2',
   'a1600000-0000-4000-8000-0000000000f2',
   'a1600000-0000-4000-8000-0000000000b2',
   'a1600000-0000-4000-8000-000000000003', 700);
insert into public.operations (store_id, branch_id, customer_name, total, folio)
values
  ('a1600000-0000-4000-8000-0000000000f1',
   'a1600000-0000-4000-8000-0000000000b1', 'Pedido secreto A', 50, 'REG-A-1'),
  ('a1600000-0000-4000-8000-0000000000f2',
   'a1600000-0000-4000-8000-0000000000b2', 'Pedido secreto B', 60, 'REG-B-1');
insert into public.store_subscriptions (store_id, plan_id, status)
values ('a1600000-0000-4000-8000-0000000000f2', 'basico', 'trial');

-- ---------------------------------------------------------------------------
-- Aislamiento entre establecimientos (owner A no ve nada de B)
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a1600000-0000-4000-8000-000000000002', false);
do $$
declare
  v_b constant uuid := 'a1600000-0000-4000-8000-0000000000f2';
begin
  if exists (select 1 from public.products where store_id = v_b)
     or exists (select 1 from public.customers where store_id = v_b)
     or exists (select 1 from public.operations where store_id = v_b)
     or exists (select 1 from public.cash_sessions where store_id = v_b)
     or exists (select 1 from public.store_members where store_id = v_b)
     or exists (select 1 from public.branches where store_id = v_b)
     or exists (select 1 from public.stores where id = v_b)
     or exists (select 1 from public.store_subscriptions where store_id = v_b)
  then
    raise exception 'FALLO: owner A ve datos del establecimiento B';
  end if;
  if public.has_store_permission(v_b, 'products.read')
     or public.is_store_member(v_b) then
    raise exception 'FALLO: owner A tiene permiso en el establecimiento B';
  end if;
  -- Un dueño de negocio NO es superadministrador ni ve el panel global.
  begin
    perform public.platform_list_business_requests(null);
    raise exception 'FALLO: owner A listó solicitudes de la plataforma';
  exception when others then
    if sqlerrm not like '%Solo el superadministrador%' then raise; end if;
  end;
  begin
    perform public.platform_list_stores();
    raise exception 'FALLO: owner A listó establecimientos de la plataforma';
  exception when others then
    if sqlerrm not like '%Solo el superadministrador%' then raise; end if;
  end;
  -- Ni puede saltarse la aprobación creando su tienda directo.
  begin
    perform public.create_store_with_owner('Tienda pirata', 'registro-pirata');
    raise exception 'FALLO: owner A creó una tienda sin aprobación';
  exception when others then
    if sqlerrm not like '%Registra tu negocio%' then raise; end if;
  end;
end $$;

-- El superadministrador administra la plataforma, pero NO entra como dueño
-- a tiendas ajenas ni ve sus datos privados.
select set_config('app.current_user_id',
                  'a1600000-0000-4000-8000-000000000001', false);
do $$
declare
  v_a constant uuid := 'a1600000-0000-4000-8000-0000000000f1';
  v_b constant uuid := 'a1600000-0000-4000-8000-0000000000f2';
  v_stores jsonb;
begin
  if exists (select 1 from public.products where store_id in (v_a, v_b))
     or exists (select 1 from public.customers where store_id in (v_a, v_b))
     or exists (select 1 from public.operations where store_id in (v_a, v_b))
     or exists (select 1 from public.cash_sessions where store_id in (v_a, v_b))
     or exists (select 1 from public.store_members where store_id in (v_a, v_b))
     or exists (select 1 from public.stores where id in (v_a, v_b)) then
    raise exception 'FALLO: superadministrador ve datos privados de tiendas ajenas';
  end if;
  if public.has_store_permission(v_a, 'products.read')
     or public.is_store_member(v_a)
     or public.store_module_activated(v_a, 'productos') then
    raise exception 'FALLO: superadministrador heredó permisos de tienda ajena';
  end if;
  v_stores := public.platform_list_stores();
  if v_stores::text like '%secreto%' then
    raise exception 'FALLO: la lista de plataforma expone datos privados: %', v_stores;
  end if;
  if not exists (select 1 from jsonb_array_elements(v_stores) e
                  where e ->> 'slug' = 'registro-a') then
    raise exception 'FALLO: la lista de plataforma no incluye registro-a';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Formulario público como anon: válida, idempotente, duplicada, inválida
-- ---------------------------------------------------------------------------
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare
  v_result jsonb;
  v_folio text;
  v_status jsonb;
begin
  -- Inválidas: teléfono corto, correo malo, giro fuera de catálogo.
  begin
    perform public.submit_business_registration(
      'Tacos La Esquina', 'restaurante', 'San Agustín Loxicha', null,
      'María López', '951123', 'maria@registro.test.mx', '', true, false,
      'registro-invalida-1', '');
    raise exception 'FALLO: teléfono inválido aceptado';
  exception when others then
    if sqlerrm not like '%10 dígitos%' then raise; end if;
  end;
  begin
    perform public.submit_business_registration(
      'Tacos La Esquina', 'restaurante', 'San Agustín Loxicha', null,
      'María López', '9511112233', 'no-es-correo', '', true, false,
      'registro-invalida-2', '');
    raise exception 'FALLO: correo inválido aceptado';
  exception when others then
    if sqlerrm not like '%correo electrónico válido%' then raise; end if;
  end;
  begin
    perform public.submit_business_registration(
      'Tacos La Esquina', 'giro-inventado', 'San Agustín Loxicha', null,
      'María López', '9511112233', 'maria@registro.test.mx', '', true, false,
      'registro-invalida-3', '');
    raise exception 'FALLO: giro fuera de catálogo aceptado';
  exception when others then
    if sqlerrm not like '%giro%' then raise; end if;
  end;

  -- Válida (teléfono con +52 y espacios: se normaliza a 10 dígitos).
  v_result := public.submit_business_registration(
    'Tacos La Esquina', 'restaurante', 'San Agustín Loxicha', 'Centro',
    'María López', '+52 951 111 2233', 'Maria@Registro.Test.Mx',
    'Tacos y tlayudas', true, false, 'registro-tacos-1', '');
  v_folio := v_result ->> 'folio';
  if v_folio !~ '^NEG-[0-9A-F]{12}$' or v_result ->> 'status' <> 'pendiente' then
    raise exception 'FALLO: solicitud válida sin folio pendiente: %', v_result;
  end if;

  -- Idempotencia: mismo envío, mismo folio.
  v_result := public.submit_business_registration(
    'Tacos La Esquina', 'restaurante', 'San Agustín Loxicha', 'Centro',
    'María López', '9511112233', 'maria@registro.test.mx',
    'Tacos y tlayudas', true, false, 'registro-tacos-1', '');
  if (v_result ->> 'folio') <> v_folio
     or (v_result ->> 'idempotent_replay') <> 'true' then
    raise exception 'FALLO: reenvío idempotente creó otra solicitud: %', v_result;
  end if;

  -- Duplicada en revisión con otra clave: rechazada sin exponer el folio.
  begin
    perform public.submit_business_registration(
      'Tacos La Esquina 2', 'restaurante', 'San Agustín Loxicha', null,
      'María López', '9519998877', 'maria@registro.test.mx', '', false, false,
      'registro-tacos-2', '');
    raise exception 'FALLO: duplicada pendiente por correo aceptada';
  exception when others then
    if sqlerrm not like '%ya tenemos una solicitud en revisión%'
       and sqlerrm not like '%Ya tenemos una solicitud en revisión%' then raise; end if;
    if sqlerrm like '%' || v_folio || '%' then
      raise exception 'FALLO: el error de duplicada expone el folio';
    end if;
  end;

  -- Estado: folio+correo correctos sí; correo ajeno no revela nada.
  v_status := public.get_business_registration_status(
    v_folio, 'maria@registro.test.mx');
  if v_status ->> 'status' <> 'pendiente'
     or v_status ? 'phone' or v_status ? 'email' then
    raise exception 'FALLO: estado público incorrecto o expone contacto: %', v_status;
  end if;
  -- 026: no encontrado devuelve found=false (sin raise, para que el
  -- intento cuente en el límite anti-enumeración) y no revela nada.
  v_status := public.get_business_registration_status(
    v_folio, 'otra@registro.test.mx');
  if (v_status ->> 'found') <> 'false' or v_status ? 'business_name' then
    raise exception 'FALLO: estado visible con correo ajeno: %', v_status;
  end if;

  -- anon no lee la tabla de solicitudes ni tiendas base.
  begin
    perform 1 from public.business_registration_requests limit 1;
    raise exception 'FALLO: anon leyó la tabla de solicitudes';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Enviar la solicitud NO creó cuenta ni tienda.
do $$
begin
  if exists (select 1 from public.stores where slug like 'tacos-la-esquina%')
     or exists (select 1 from auth.users where email = 'maria@registro.test.mx') then
    raise exception 'FALLO: la solicitud creó tienda o cuenta antes de aprobarse';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Aceptar: solo superadministrador; crea tienda+plan+módulos+invitación
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('app.current_user_id',
                  'a1600000-0000-4000-8000-000000000002', false);
do $$
declare v_id uuid;
begin
  select id into v_id from public.business_registration_requests
   where email = 'maria@registro.test.mx';
  -- owner A ni siquiera ve la solicitud por tabla (RLS) ...
  if v_id is not null then
    raise exception 'FALLO: un dueño de negocio ve solicitudes ajenas';
  end if;
end $$;
reset role;

do $$
declare
  v_id uuid;
  v_result jsonb;
  v_token text;
  v_store uuid;
begin
  select id into v_id from public.business_registration_requests
   where email = 'maria@registro.test.mx';

  -- No-admin no puede aceptar (se prueba con sesión de owner A vía RPC).
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000002', false);
  begin
    perform public.platform_accept_business_request(v_id, 'basico', null);
    raise exception 'FALLO: no-admin aceptó una solicitud';
  exception when others then
    if sqlerrm not like '%Solo el superadministrador%' then raise; end if;
  end;

  -- Superadministrador acepta.
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000001', false);
  v_result := public.platform_accept_business_request(v_id, 'basico', null);
  v_token := v_result ->> 'invitation_token';
  v_store := (v_result ->> 'store_id')::uuid;
  if v_result ->> 'store_slug' <> 'tacos-la-esquina'
     or v_result ->> 'owner_mode' <> 'invitacion'
     or length(coalesce(v_token, '')) <> 64 then
    raise exception 'FALLO: aceptar no creó tienda/invitación esperada: %', v_result;
  end if;
  if exists (select 1 from public.stores
              where id = v_store and (is_public or is_open or not is_active)) then
    raise exception 'FALLO: la tienda nueva no nació privada y activa';
  end if;
  if not exists (select 1 from public.branches
                  where store_id = v_store and name = 'Principal') then
    raise exception 'FALLO: la tienda nueva no tiene sucursal principal';
  end if;
  if not exists (select 1 from public.store_subscriptions
                  where store_id = v_store and plan_id = 'basico'
                    and status = 'trial') then
    raise exception 'FALLO: la tienda nueva no tiene plan inicial de prueba';
  end if;
  -- Bloque G: el módulo del giro nace INCLUIDO en el snapshot de la
  -- suscripción y activado, no como adicional contratado cobrado.
  if not exists (select 1 from public.store_modules
                  where store_id = v_store and module_key = 'gastronomia'
                    and not contracted and activated)
     or not exists (select 1 from public.store_subscriptions
                     where store_id = v_store
                       and 'gastronomia' = any (modules_snapshot)) then
    raise exception 'FALLO: giro restaurante sin módulo gastronomia incluido+activado';
  end if;
  if not exists (select 1 from public.store_invitations
                  where store_id = v_store and role = 'owner'
                    and email = 'maria@registro.test.mx'
                    and status = 'pendiente'
                    and token_hash <> v_token
                    and token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex')) then
    raise exception 'FALLO: invitación de propietario incorrecta o token en claro guardado';
  end if;
  if not exists (select 1 from public.business_registration_requests
                  where id = v_id and status = 'aceptada'
                    and created_store_id = v_store) then
    raise exception 'FALLO: la solicitud no quedó aceptada con su tienda';
  end if;
  if not exists (select 1 from public.audit_log
                  where action = 'business_registration_accept'
                    and entity_id = v_id) then
    raise exception 'FALLO: aceptar no quedó auditado';
  end if;

  -- Doble aceptación: rechazada.
  begin
    perform public.platform_accept_business_request(v_id, 'basico', null);
    raise exception 'FALLO: solicitud aceptada dos veces';
  exception when others then
    if sqlerrm not like '%ya fue revisada%' then raise; end if;
  end;

  -- La propietaria crea su cuenta con ese correo y acepta el enlace:
  -- queda owner y el enlace no se puede reutilizar.
  insert into auth.users (id, email) values
    ('a1600000-0000-4000-8000-000000000006', 'maria@registro.test.mx');
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000006', false);
  v_result := public.accept_store_invitation(v_token);
  if v_result ->> 'role' <> 'owner'
     or v_result ->> 'store_slug' <> 'tacos-la-esquina' then
    raise exception 'FALLO: la propietaria no quedó owner al aceptar: %', v_result;
  end if;
  begin
    perform public.accept_store_invitation(v_token);
    raise exception 'FALLO: enlace de propietario reutilizado';
  exception when others then
    if sqlerrm not like '%ya fue aceptada%' then raise; end if;
  end;
end $$;

-- Y la nueva propietaria no ve datos de los otros establecimientos.
set role authenticated;
select set_config('app.current_user_id',
                  'a1600000-0000-4000-8000-000000000006', false);
do $$
begin
  if exists (select 1 from public.products
              where name like '%secreto%')
     or exists (select 1 from public.customers)
     or exists (select 1 from public.operations)
     or exists (select 1 from public.cash_sessions) then
    raise exception 'FALLO: la nueva propietaria ve datos ajenos';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Aceptar con cuenta existente: membresía owner directa, sin invitación
-- ---------------------------------------------------------------------------
do $$
declare
  v_submit jsonb;
  v_id uuid;
  v_result jsonb;
begin
  perform set_config('app.current_user_id', '', false);
  v_submit := public.submit_business_registration(
    'Segundo Negocio B', 'abarrotes', 'San Agustín Loxicha', null,
    'Dueño B', '9512223344', 'owner-b@registro.test.mx', '', false, true,
    'registro-segundo-b-1', '');
  select id into v_id from public.business_registration_requests
   where folio = v_submit ->> 'folio';
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000001', false);
  v_result := public.platform_accept_business_request(
    v_id, 'negocio', 'registro-segundo-b');
  if v_result ->> 'owner_mode' <> 'membresia'
     or (v_result -> 'invitation_token') <> 'null'::jsonb then
    raise exception 'FALLO: con cuenta existente debió ser membresía directa: %', v_result;
  end if;
  if not exists (select 1 from public.store_members
                  where store_id = (v_result ->> 'store_id')::uuid
                    and user_id = 'a1600000-0000-4000-8000-000000000003'
                    and role = 'owner' and is_active) then
    raise exception 'FALLO: no quedó membresía owner para la cuenta existente';
  end if;
  -- Bloque G: módulos del giro incluidos en snapshot, no adicionales.
  if (select count(*) from public.store_modules
       where store_id = (v_result ->> 'store_id')::uuid
         and module_key in ('inventario', 'proveedores')
         and not contracted and activated) <> 2 then
    raise exception 'FALLO: giro abarrotes sin inventario/proveedores';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Rechazar con motivo + historial + estado para el solicitante
-- ---------------------------------------------------------------------------
do $$
declare
  v_submit jsonb;
  v_id uuid;
  v_result jsonb;
  v_status jsonb;
  v_list jsonb;
begin
  perform set_config('app.current_user_id', '', false);
  v_submit := public.submit_business_registration(
    'Negocio Rechazado', 'otro', 'San Agustín Loxicha', null,
    'Persona Rechazada', '9513334455', 'rechazado@registro.test.mx', '',
    false, false, 'registro-rechazado-1', '');
  select id into v_id from public.business_registration_requests
   where folio = v_submit ->> 'folio';

  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000001', false);
  begin
    perform public.platform_reject_business_request(v_id, 'no');
    raise exception 'FALLO: rechazo sin motivo suficiente aceptado';
  exception when others then
    if sqlerrm not like '%motivo del rechazo%' then raise; end if;
  end;
  v_result := public.platform_reject_business_request(
    v_id, 'Por ahora solo registramos negocios de comida y comercio de la zona.');
  if v_result ->> 'status' <> 'rechazada' then
    raise exception 'FALLO: rechazo no aplicado: %', v_result;
  end if;
  if exists (select 1 from public.stores where slug like 'negocio-rechazado%') then
    raise exception 'FALLO: un rechazo creó tienda';
  end if;
  v_status := public.get_business_registration_status(
    v_submit ->> 'folio', 'rechazado@registro.test.mx');
  if v_status ->> 'status' <> 'rechazada'
     or (v_status ->> 'rejection_reason') not like '%solo registramos%' then
    raise exception 'FALLO: el solicitante no ve el motivo: %', v_status;
  end if;
  v_list := public.platform_list_business_requests('rechazada');
  if not exists (select 1 from jsonb_array_elements(v_list) e
                  where e ->> 'folio' = v_submit ->> 'folio') then
    raise exception 'FALLO: el historial de rechazadas no incluye la solicitud';
  end if;
  if not exists (select 1 from public.audit_log
                  where action = 'business_registration_reject'
                    and entity_id = v_id) then
    raise exception 'FALLO: rechazar no quedó auditado';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Alta manual del superadministrador + reemitir enlace
-- ---------------------------------------------------------------------------
do $$
declare
  v_result jsonb;
  v_replay jsonb;
  v_store uuid;
  v_old_token text;
  v_new_token text;
begin
  -- No-admin no crea establecimientos a mano.
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000002', false);
  begin
    perform public.platform_create_business(
      'Papelería Sol', 'papeleria', 'San Agustín Loxicha', null,
      'Sol Pérez', '9514445566', 'sol@registro.test.mx', '', false, false,
      'basico', null, 'registro-manual-1');
    raise exception 'FALLO: no-admin creó un establecimiento manual';
  exception when others then
    if sqlerrm not like '%Solo el superadministrador%' then raise; end if;
  end;

  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000001', false);
  v_result := public.platform_create_business(
    'Papelería Sol', 'papeleria', 'San Agustín Loxicha', null,
    'Sol Pérez', '9514445566', 'sol@registro.test.mx', '', false, false,
    'basico', null, 'registro-manual-1');
  v_store := (v_result ->> 'store_id')::uuid;
  v_old_token := v_result ->> 'invitation_token';
  if v_result ->> 'store_slug' <> 'papeleria-sol'
     or v_result ->> 'owner_mode' <> 'invitacion' then
    raise exception 'FALLO: alta manual incorrecta: %', v_result;
  end if;

  -- Replay idempotente: misma tienda, token no se vuelve a mostrar.
  v_replay := public.platform_create_business(
    'Papelería Sol', 'papeleria', 'San Agustín Loxicha', null,
    'Sol Pérez', '9514445566', 'sol@registro.test.mx', '', false, false,
    'basico', null, 'registro-manual-1');
  if (v_replay ->> 'store_id')::uuid <> v_store
     or v_replay ->> 'owner_mode' <> 'invitacion_sin_token' then
    raise exception 'FALLO: replay manual creó otra tienda o mostró token: %', v_replay;
  end if;

  -- Reemitir enlace revoca el anterior.
  v_result := public.platform_reissue_owner_invitation(v_store);
  v_new_token := v_result ->> 'invitation_token';
  if length(coalesce(v_new_token, '')) <> 64 or v_new_token = v_old_token then
    raise exception 'FALLO: reemitir no generó enlace nuevo';
  end if;
  insert into auth.users (id, email) values
    ('a1600000-0000-4000-8000-000000000007', 'sol@registro.test.mx');
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000007', false);
  begin
    perform public.accept_store_invitation(v_old_token);
    raise exception 'FALLO: enlace revocado aceptado';
  exception when others then
    if sqlerrm not like '%revocada%' then raise; end if;
  end;
  v_result := public.accept_store_invitation(v_new_token);
  if v_result ->> 'role' <> 'owner' then
    raise exception 'FALLO: enlace reemitido no dio propiedad: %', v_result;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Suspender / activar / cambiar plan (auditado, solo superadministrador)
-- ---------------------------------------------------------------------------
do $$
declare
  v_b constant uuid := 'a1600000-0000-4000-8000-0000000000f2';
begin
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000003', false);
  begin
    perform public.platform_set_store_active(v_b, false, 'prueba');
    raise exception 'FALLO: el dueño suspendió su tienda por la vía de plataforma';
  exception when others then
    if sqlerrm not like '%Solo el superadministrador%' then raise; end if;
  end;

  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000001', false);
  perform public.platform_set_store_active(v_b, false, 'Prueba de suspensión');
  if exists (select 1 from public.stores
              where id = v_b and (is_active or is_open)) then
    raise exception 'FALLO: suspender no apagó la tienda';
  end if;
  -- Suspendida: ni su dueño entra (is_store_member exige tienda activa).
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000003', false);
  if public.is_store_member(v_b) then
    raise exception 'FALLO: tienda suspendida sigue accesible para su dueño';
  end if;
  perform set_config('app.current_user_id',
                     'a1600000-0000-4000-8000-000000000001', false);
  perform public.platform_set_store_active(v_b, true, 'Reactivada');
  perform public.platform_change_store_plan(v_b, 'pro', 'Prueba de plan');
  if not exists (select 1 from public.store_subscriptions
                  where store_id = v_b and plan_id = 'pro'
                    and status in ('trial', 'active', 'past_due')) then
    raise exception 'FALLO: cambio de plan no aplicado';
  end if;
  if (select count(*) from public.audit_log
       where store_id = v_b
         and action in ('platform_store_suspend', 'platform_store_activate',
                        'platform_store_plan_change')) <> 3 then
    raise exception 'FALLO: suspender/activar/plan no quedaron auditados';
  end if;
  if jsonb_array_length(public.platform_list_audit(50)) = 0 then
    raise exception 'FALLO: la actividad de plataforma viene vacía';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Antiabuso: 3 solicitudes por correo en 24 h y la cuarta se detiene
-- ---------------------------------------------------------------------------
do $$
declare
  v_submit jsonb;
  v_id uuid;
  i integer;
begin
  for i in 1..3 loop
    perform set_config('app.current_user_id', '', false);
    v_submit := public.submit_business_registration(
      'Negocio Límite ' || i, 'otro', 'San Agustín Loxicha', null,
      'Persona Límite', '9515556677', 'limite@registro.test.mx', '',
      false, false, 'registro-limite-' || i, '');
    select id into v_id from public.business_registration_requests
     where folio = v_submit ->> 'folio';
    perform set_config('app.current_user_id',
                       'a1600000-0000-4000-8000-000000000001', false);
    perform public.platform_reject_business_request(
      v_id, 'Motivo de prueba para el límite.');
  end loop;
  perform set_config('app.current_user_id', '', false);
  begin
    perform public.submit_business_registration(
      'Negocio Límite 4', 'otro', 'San Agustín Loxicha', null,
      'Persona Límite', '9515556677', 'limite@registro.test.mx', '',
      false, false, 'registro-limite-4', '');
    raise exception 'FALLO: cuarta solicitud en 24 h aceptada';
  exception when others then
    if sqlerrm not like '%varias solicitudes%' then raise; end if;
  end;
end $$;

select 'OK registro_negocios_tests' as resultado;
