-- Pruebas del Bloque B (Personas, migración 20261229000900)
-- para un PostgreSQL local de desarrollo. NO correr en producción: crea
-- usuarios, tiendas e invitaciones de prueba (UUID fijos, se limpian al
-- inicio). Requiere el stub mínimo de auth de supabase/tests/rls_tests.sql
-- y las migraciones aplicadas en orden. Correr con psql -v ON_ERROR_STOP=1
-- o con scripts/test-sql.py (Postgres embebido).
--
-- Cubre: invitación aceptada solo por el correo correcto, token hasheado,
-- reutilización rechazada, expiración, revocación, reinvitación que revoca
-- la anterior, admin no invita admins, staff no invita, nadie se invita a
-- sí mismo, ya-miembro rechazado, sucursal de otra tienda imposible (RPC y
-- FK), directorio con nombre real y correo acotado, favoritos/historial
-- solo propios, solicitud con sesión vinculada y sin sesión no vinculada,
-- anon bloqueado en tablas y RPC nuevas.

-- Limpieza (como dueño de la base / SQL Editor local).
delete from public.operations
 where store_id in (select id from public.stores where slug like 'personas-%');
delete from public.products
 where store_id in (select id from public.stores where slug like 'personas-%');
delete from public.cash_sessions
 where store_id in (select id from public.stores where slug like 'personas-%');
delete from public.stores where slug like 'personas-%';
delete from auth.users where email like '%@personas.test.mx';

insert into auth.users (id, email) values
  ('d0000000-0000-4000-8000-000000000001', 'owner@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000002', 'admin@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000003', 'staff@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000004', 'nueva@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000005', 'otro@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000006', 'cliente1@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000007', 'cliente2@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000008', 'temporal@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000009', 'expira@personas.test.mx'),
  ('d0000000-0000-4000-8000-000000000010', 'reinvitada@personas.test.mx');

insert into public.stores
  (id, slug, name, sector, municipality, state, is_active, is_public,
   is_open, accepts_public_requests, public_payment_methods)
values
  ('e0000000-0000-4000-8000-000000000001', 'personas-a', 'Tienda Personas A',
   'cafeteria', 'San Agustín Loxicha', 'Oaxaca', true, true, true, true,
   array['efectivo']),
  ('e0000000-0000-4000-8000-000000000002', 'personas-b', 'Tienda Personas B',
   'cafeteria', 'San Agustín Loxicha', 'Oaxaca', true, true, true, true,
   array['efectivo']),
  ('e0000000-0000-4000-8000-000000000003', 'personas-oculta', 'Tienda Oculta',
   'cafeteria', 'San Agustín Loxicha', 'Oaxaca', true, false, false, false,
   array['efectivo']);

insert into public.branches (id, store_id, name) values
  ('f0000000-0000-4000-8000-000000000001',
   'e0000000-0000-4000-8000-000000000001', 'Principal'),
  ('f0000000-0000-4000-8000-000000000002',
   'e0000000-0000-4000-8000-000000000001', 'Norte'),
  ('f0000000-0000-4000-8000-000000000003',
   'e0000000-0000-4000-8000-000000000002', 'Principal B');

insert into public.store_members (store_id, user_id, role) values
  ('e0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000001', 'owner'),
  ('e0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000002', 'admin'),
  ('e0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000003', 'staff');

insert into public.products (id, store_id, name, price, is_available) values
  ('c1000000-0000-4000-8000-000000000001',
   'e0000000-0000-4000-8000-000000000001', 'Café personas', 40, true);

create temp table personas_ctx (k text primary key, v text);
grant all on personas_ctx to anon, authenticated;

-- ===========================================================================
-- Invitaciones: creación con jerarquía
-- ===========================================================================
set role authenticated;
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000001', false); -- owner

do $$
declare
  v_result jsonb;
  v_store constant uuid := 'e0000000-0000-4000-8000-000000000001';
  v_norte constant uuid := 'f0000000-0000-4000-8000-000000000002';
  v_branch_b constant uuid := 'f0000000-0000-4000-8000-000000000003';
  v_ok boolean;
begin
  -- Owner invita staff con perfil cajero y sucursal Norte.
  v_result := public.create_store_invitation(
    v_store, '  Nueva@Personas.Test.MX ', 'staff', array['cajero'], v_norte, 7);
  if v_result ->> 'email' <> 'nueva@personas.test.mx'
     or v_result ->> 'token' !~ '^[0-9a-f]{64}$' then
    raise exception 'FALLO: invitación no normalizó correo o token inválido: %', v_result;
  end if;
  insert into personas_ctx values ('token_nueva', v_result ->> 'token');

  -- En la tabla solo queda el hash, nunca el token en claro.
  if exists (select 1 from public.store_invitations
              where token_hash = v_result ->> 'token') then
    raise exception 'FALLO: el token en claro quedó guardado';
  end if;
  if not exists (select 1 from public.store_invitations
                  where email = 'nueva@personas.test.mx'
                    and status = 'pendiente' and branch_id = v_norte
                    and token_hash = encode(
                      sha256(convert_to(v_result ->> 'token', 'UTF8')), 'hex')) then
    raise exception 'FALLO: invitación pendiente/hash/sucursal incorrectos';
  end if;

  -- Nadie se invita a sí mismo.
  v_ok := false;
  begin
    perform public.create_store_invitation(
      v_store, 'owner@personas.test.mx', 'owner');
  exception when others then v_ok := sqlerrm like '%a ti mismo%';
  end;
  if not v_ok then raise exception 'FALLO: owner pudo invitarse a sí mismo'; end if;

  -- Ya miembro activo: no se invita, se edita.
  v_ok := false;
  begin
    perform public.create_store_invitation(
      v_store, 'staff@personas.test.mx', 'admin');
  exception when others then v_ok := sqlerrm like '%ya es miembro%';
  end;
  if not v_ok then raise exception 'FALLO: se invitó a un miembro activo'; end if;

  -- Perfil inválido y sucursal de otra tienda: rechazados.
  v_ok := false;
  begin
    perform public.create_store_invitation(
      v_store, 'x@personas.test.mx', 'staff', array['inventado']);
  exception when others then v_ok := sqlerrm like '%perfil no es válido%';
  end;
  if not v_ok then raise exception 'FALLO: perfil inválido aceptado'; end if;

  v_ok := false;
  begin
    perform public.create_store_invitation(
      v_store, 'x@personas.test.mx', 'staff', '{}', v_branch_b);
  exception when others then v_ok := sqlerrm like '%no pertenece%';
  end;
  if not v_ok then raise exception 'FALLO: sucursal de otra tienda aceptada'; end if;
end $$;

-- Admin: no invita admins/owners; sí staff; puede revocar la suya.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000002', false); -- admin
do $$
declare
  v_result jsonb;
  v_store constant uuid := 'e0000000-0000-4000-8000-000000000001';
  v_ok boolean;
begin
  v_ok := false;
  begin
    perform public.create_store_invitation(
      v_store, 'temporal@personas.test.mx', 'admin');
  exception when others then v_ok := sqlerrm like '%admin no puede invitar%';
  end;
  if not v_ok then raise exception 'FALLO: admin invitó a un admin'; end if;

  v_result := public.create_store_invitation(
    v_store, 'temporal@personas.test.mx', 'staff');
  insert into personas_ctx values ('token_temporal', v_result ->> 'token');
  perform public.revoke_store_invitation((v_result ->> 'id')::uuid);
end $$;

-- Staff no invita.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000003', false); -- staff
do $$
declare v_ok boolean := false;
begin
  begin
    perform public.create_store_invitation(
      'e0000000-0000-4000-8000-000000000001', 'x@personas.test.mx', 'staff');
  exception when others then v_ok := true;
  end;
  if not v_ok then raise exception 'FALLO: staff pudo invitar'; end if;
end $$;

-- ===========================================================================
-- Aceptación: correo correcto, un solo uso, revocada, expirada, reinvitación
-- ===========================================================================
-- Otro correo con el enlace: rechazado.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000005', false); -- otro
do $$
declare
  v_token text;
  v_ok boolean := false;
begin
  select v into v_token from personas_ctx where k = 'token_nueva';
  begin
    perform public.accept_store_invitation(v_token);
  exception when others then v_ok := sqlerrm like '%otro correo%';
  end;
  if not v_ok then raise exception 'FALLO: aceptó una cuenta con otro correo'; end if;
end $$;

-- Invitada correcta: entra como staff/cajero en sucursal Norte.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000004', false); -- nueva
do $$
declare
  v_token text;
  v_result jsonb;
  v_ok boolean := false;
begin
  select v into v_token from personas_ctx where k = 'token_nueva';
  v_result := public.accept_store_invitation(v_token);
  if v_result ->> 'store_slug' <> 'personas-a'
     or v_result ->> 'role' <> 'staff' then
    raise exception 'FALLO: aceptación devolvió datos incorrectos: %', v_result;
  end if;
  if not exists (
    select 1 from public.store_members
     where store_id = 'e0000000-0000-4000-8000-000000000001'
       and user_id = 'd0000000-0000-4000-8000-000000000004'
       and role = 'staff' and profiles = array['cajero']
       and branch_id = 'f0000000-0000-4000-8000-000000000002'
       and is_active) then
    raise exception 'FALLO: membresía creada distinta a la invitada';
  end if;
  -- Reutilizar el enlace: rechazado (un solo uso).
  begin
    perform public.accept_store_invitation(v_token);
  exception when others then v_ok := sqlerrm like '%ya fue aceptada%';
  end;
  if not v_ok then raise exception 'FALLO: el enlace se pudo reutilizar'; end if;
end $$;

-- Invitación revocada: no se puede aceptar.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000008', false); -- temporal
do $$
declare
  v_token text;
  v_ok boolean := false;
begin
  select v into v_token from personas_ctx where k = 'token_temporal';
  begin
    perform public.accept_store_invitation(v_token);
  exception when others then v_ok := sqlerrm like '%revocada%';
  end;
  if not v_ok then raise exception 'FALLO: se aceptó una invitación revocada'; end if;
end $$;

-- Expiración validada en servidor.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000001', false); -- owner
do $$
declare v_result jsonb;
begin
  v_result := public.create_store_invitation(
    'e0000000-0000-4000-8000-000000000001', 'expira@personas.test.mx', 'staff');
  insert into personas_ctx values ('token_expira', v_result ->> 'token');
  -- Reinvitación: la segunda revoca la primera.
  v_result := public.create_store_invitation(
    'e0000000-0000-4000-8000-000000000001', 'reinvitada@personas.test.mx', 'staff');
  insert into personas_ctx values ('token_re_a', v_result ->> 'token');
  v_result := public.create_store_invitation(
    'e0000000-0000-4000-8000-000000000001', 'reinvitada@personas.test.mx', 'staff');
  insert into personas_ctx values ('token_re_b', v_result ->> 'token');
end $$;
reset role;
update public.store_invitations
   set expires_at = now() - interval '1 minute',
       created_at = now() - interval '2 days'
 where email = 'expira@personas.test.mx' and status = 'pendiente';
set role authenticated;

select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000009', false); -- expira
do $$
declare
  v_token text;
  v_ok boolean := false;
begin
  select v into v_token from personas_ctx where k = 'token_expira';
  begin
    perform public.accept_store_invitation(v_token);
  exception when others then v_ok := sqlerrm like '%venció%';
  end;
  if not v_ok then raise exception 'FALLO: se aceptó una invitación vencida'; end if;
end $$;

select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000010', false); -- reinvitada
do $$
declare
  v_token_a text;
  v_token_b text;
  v_ok boolean := false;
begin
  select v into v_token_a from personas_ctx where k = 'token_re_a';
  select v into v_token_b from personas_ctx where k = 'token_re_b';
  begin
    perform public.accept_store_invitation(v_token_a);
  exception when others then v_ok := sqlerrm like '%revocada%';
  end;
  if not v_ok then
    raise exception 'FALLO: el enlace anterior siguió válido tras reinvitar';
  end if;
  perform public.accept_store_invitation(v_token_b);
end $$;

-- FK compuesta: ni el owner puede asignar una sucursal de otra tienda.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000001', false); -- owner
do $$
declare v_ok boolean := false;
begin
  begin
    update public.store_members
       set branch_id = 'f0000000-0000-4000-8000-000000000003'
     where store_id = 'e0000000-0000-4000-8000-000000000001'
       and user_id = 'd0000000-0000-4000-8000-000000000003';
  exception when foreign_key_violation then v_ok := true;
  end;
  if not v_ok then
    raise exception 'FALLO: FK permitió sucursal de otra tienda';
  end if;
end $$;

-- ===========================================================================
-- Directorio: nombre real para compañeros, correo solo con staff.write
-- ===========================================================================
insert into public.user_profiles (user_id, display_name)
values ('d0000000-0000-4000-8000-000000000001', 'Olivia Owner')
on conflict (user_id) do update set display_name = excluded.display_name;

select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000004', false); -- nueva
insert into public.user_profiles (user_id, display_name)
values ('d0000000-0000-4000-8000-000000000004', 'Nadia Nueva')
on conflict (user_id) do update set display_name = excluded.display_name;

select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000003', false); -- staff (sin staff.write)
do $$
declare v_row record;
begin
  select * into v_row from public.list_store_member_directory(
    'e0000000-0000-4000-8000-000000000001')
   where user_id = 'd0000000-0000-4000-8000-000000000001';
  if v_row.display_name <> 'Olivia Owner' or v_row.email is not null then
    raise exception 'FALLO: staff ve nombre/correo incorrectos del owner: %', v_row;
  end if;
  select * into v_row from public.list_store_member_directory(
    'e0000000-0000-4000-8000-000000000001')
   where user_id = 'd0000000-0000-4000-8000-000000000004';
  if v_row.display_name <> 'Nadia Nueva' or v_row.email is not null then
    raise exception 'FALLO: staff ve nombre/correo incorrectos de Nadia: %', v_row;
  end if;
end $$;

select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000001', false); -- owner (staff.write)
do $$
declare v_row record;
begin
  select * into v_row from public.list_store_member_directory(
    'e0000000-0000-4000-8000-000000000001')
   where user_id = 'd0000000-0000-4000-8000-000000000004';
  if v_row.email <> 'nueva@personas.test.mx' then
    raise exception 'FALLO: owner no ve el correo de su personal';
  end if;
end $$;

-- Quien no es miembro no ve el directorio.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000006', false); -- cliente1
do $$
declare v_ok boolean := false;
begin
  begin
    perform 1 from public.list_store_member_directory(
      'e0000000-0000-4000-8000-000000000001');
  exception when others then v_ok := sqlerrm like '%Sin acceso%';
  end;
  if not v_ok then raise exception 'FALLO: un cliente vio el directorio'; end if;
end $$;

-- ===========================================================================
-- Cuenta de cliente: perfil, favoritos e historial solo propios
-- ===========================================================================
-- cliente1: perfil propio + favorito de tienda pública.
insert into public.customer_profiles (user_id, display_name, phone)
values ('d0000000-0000-4000-8000-000000000006', 'Carmen Cliente', '9511234567')
on conflict (user_id) do update
  set display_name = excluded.display_name, phone = excluded.phone;
insert into public.customer_favorites (user_id, store_id)
values ('d0000000-0000-4000-8000-000000000006',
        'e0000000-0000-4000-8000-000000000001')
on conflict do nothing;

do $$
declare v_ok boolean := false;
begin
  -- Tienda no pública: no se puede marcar favorita (ni sondear).
  begin
    insert into public.customer_favorites (user_id, store_id)
    values ('d0000000-0000-4000-8000-000000000006',
            'e0000000-0000-4000-8000-000000000003');
  exception when others then v_ok := true; -- RLS
  end;
  if not v_ok then raise exception 'FALLO: favorita de tienda oculta aceptada'; end if;

  if not exists (select 1 from public.list_my_favorite_stores()
                  where slug = 'personas-a') then
    raise exception 'FALLO: cliente1 no ve su favorita';
  end if;
end $$;

-- Solicitud pública CON sesión: queda vinculada a la cuenta.
do $$
declare v_result jsonb;
begin
  v_result := public.create_public_request(
    'personas-a', 'Carmen Cliente', '9511234567', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'c1000000-0000-4000-8000-000000000001', 'quantity', 2)),
    'personas-cliente1-1');
  insert into personas_ctx values ('folio_cliente1', v_result ->> 'folio');
  if not exists (select 1 from public.list_my_public_requests()
                  where folio = v_result ->> 'folio' and total = 80) then
    raise exception 'FALLO: la solicitud con sesión no apareció en el historial propio';
  end if;
end $$;

-- cliente2: no ve favoritos, perfil ni historial de cliente1.
select set_config('app.current_user_id',
  'd0000000-0000-4000-8000-000000000007', false); -- cliente2
do $$
declare v_ok boolean := false;
begin
  if exists (select 1 from public.customer_favorites) then
    raise exception 'FALLO: cliente2 ve favoritos ajenos';
  end if;
  if exists (select 1 from public.customer_profiles) then
    raise exception 'FALLO: cliente2 ve perfiles ajenos';
  end if;
  if exists (select 1 from public.list_my_favorite_stores()) then
    raise exception 'FALLO: cliente2 ve favoritas ajenas por RPC';
  end if;
  if exists (select 1 from public.list_my_public_requests()) then
    raise exception 'FALLO: cliente2 ve historial ajeno';
  end if;
  -- No puede crear favoritos a nombre de cliente1.
  begin
    insert into public.customer_favorites (user_id, store_id)
    values ('d0000000-0000-4000-8000-000000000006',
            'e0000000-0000-4000-8000-000000000002');
  exception when others then v_ok := true; -- RLS
  end;
  if not v_ok then raise exception 'FALLO: cliente2 escribió favoritos ajenos'; end if;
  -- Actualizar el perfil ajeno afecta 0 filas.
  update public.customer_profiles set display_name = 'Hackeado'
   where user_id = 'd0000000-0000-4000-8000-000000000006';
  if found then raise exception 'FALLO: cliente2 actualizó un perfil ajeno'; end if;
end $$;

-- Solicitud SIN sesión (anon): no se vincula a ninguna cuenta.
reset role;
set role anon;
select set_config('app.current_user_id', '', false);
do $$
declare v_result jsonb;
begin
  v_result := public.create_public_request(
    'personas-a', 'Visitante Sin Cuenta', '9517654321', 'efectivo',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'c1000000-0000-4000-8000-000000000001', 'quantity', 1)),
    'personas-anon-publico-1');
  insert into personas_ctx values ('folio_anon', v_result ->> 'folio');
end $$;

-- anon bloqueado en tablas y RPC nuevas.
do $$
declare v_ok boolean;
begin
  v_ok := false;
  begin perform 1 from public.store_invitations limit 1;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FALLO: anon leyó store_invitations'; end if;

  v_ok := false;
  begin perform 1 from public.customer_favorites limit 1;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FALLO: anon leyó customer_favorites'; end if;

  v_ok := false;
  begin perform 1 from public.customer_profiles limit 1;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FALLO: anon leyó customer_profiles'; end if;

  v_ok := false;
  begin perform 1 from public.user_profiles limit 1;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FALLO: anon leyó user_profiles'; end if;

  v_ok := false;
  begin perform public.accept_store_invitation(repeat('a', 64));
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FALLO: anon ejecutó accept_store_invitation'; end if;

  v_ok := false;
  begin perform 1 from public.list_my_public_requests();
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FALLO: anon ejecutó list_my_public_requests'; end if;
end $$;
reset role;

-- La solicitud anon no apareció en el historial de cliente1 (sin vínculo
-- por teléfono/correo) y su customer_user_id es null.
do $$
declare
  v_folio_anon text;
  v_folio_cliente text;
begin
  select v into v_folio_anon from personas_ctx where k = 'folio_anon';
  select v into v_folio_cliente from personas_ctx where k = 'folio_cliente1';
  if not exists (select 1 from public.operations
                  where folio = v_folio_anon and customer_user_id is null) then
    raise exception 'FALLO: la solicitud sin sesión quedó vinculada a una cuenta';
  end if;
  if not exists (select 1 from public.operations
                  where folio = v_folio_cliente
                    and customer_user_id =
                      'd0000000-0000-4000-8000-000000000006') then
    raise exception 'FALLO: la solicitud con sesión no quedó vinculada';
  end if;
  -- RLS activo en las tablas nuevas.
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname in ('user_profiles', 'store_invitations',
                         'customer_profiles', 'customer_favorites')
       and not c.relrowsecurity) then
    raise exception 'FALLO: alguna tabla nueva no tiene RLS';
  end if;
end $$;

select 'OK personas_tests' as resultado;
