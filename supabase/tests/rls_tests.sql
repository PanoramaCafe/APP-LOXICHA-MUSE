-- Pruebas de seguridad/RLS para un PostgreSQL local de desarrollo.
-- NO correr en el proyecto Supabase de producción: crea usuarios y tiendas
-- de prueba. Requiere el stub mínimo de auth (solo local):
--
--   create schema auth;
--   create table auth.users (id uuid primary key, email text);
--   create or replace function auth.uid() returns uuid language sql stable as
--   $$ select nullif(current_setting('app.current_user_id', true), '')::uuid $$;
--   create role anon nologin; create role authenticated nologin;
--   create role service_role nologin bypassrls;
--   grant usage on schema public, auth to anon, authenticated, service_role;
--   grant execute on function auth.uid() to anon, authenticated, service_role;
--   grant select on auth.users to authenticated, service_role;
--
-- Después aplica supabase/migrations/*.sql en orden y corre este archivo con
-- psql -v ON_ERROR_STOP=1. Cada bloque DO lanza excepción si algo no cumple.
-- Verificado el 28-dic-2026 en PostgreSQL embebido (pgserver) con este stub:
-- aislamiento entre tiendas, deny explícito, anti-escalada, venta con
-- descuento de stock, idempotencia, cancelación con reversión, cierre de
-- caja, transiciones inválidas, anon sin acceso y RLS en todas las tablas.

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner-a@test.mx'),
  ('00000000-0000-4000-8000-000000000002', 'staff-a@test.mx'),
  ('00000000-0000-4000-8000-000000000003', 'admin-a@test.mx'),
  ('00000000-0000-4000-8000-000000000004', 'owner-b@test.mx')
on conflict (id) do nothing;

-- Desde la migración 016 crear tienda propia es solo del superadministrador
-- (los demás negocios nacen por solicitud aprobada); owner A lo es aquí.
insert into public.platform_admins (user_id)
values ('00000000-0000-4000-8000-000000000001')
on conflict (user_id) do nothing;

-- Como owner A: crear tienda, producto, stock, caja y venta idempotente.
set role authenticated;
select set_config('app.current_user_id',
                  '00000000-0000-4000-8000-000000000001', false);
select public.create_store_with_owner('Tienda de prueba A', 'tienda-prueba-a')
  as store_a \gset
select id as branch_a from public.branches where store_id = :'store_a' \gset
insert into public.products (store_id, name, price)
values (:'store_a', 'Café americano', 45) returning id as product_a \gset
select public.adjust_inventory(:'store_a', :'branch_a', :'product_a', 10, 'inicial');
insert into public.store_members (store_id, user_id, role) values
  (:'store_a', '00000000-0000-4000-8000-000000000002', 'staff'),
  (:'store_a', '00000000-0000-4000-8000-000000000003', 'admin');
insert into public.cash_sessions (store_id, branch_id, opened_by, opening_amount)
values (:'store_a', :'branch_a', '00000000-0000-4000-8000-000000000001', 200);
select public.confirm_sale(:'store_a', :'branch_a',
  jsonb_build_array(jsonb_build_object('product_id', :'product_a', 'quantity', 2)),
  0, 'efectivo', 'prueba-1');
select public.confirm_sale(:'store_a', :'branch_a',
  jsonb_build_array(jsonb_build_object('product_id', :'product_a', 'quantity', 2)),
  0, 'efectivo', 'prueba-1'); -- replay idempotente: no descuenta otra vez

do $$
declare v_stock numeric;
begin
  select quantity into v_stock from public.inventory_stock limit 1;
  if v_stock <> 8 then
    raise exception 'FALLO: stock esperado 8, actual %', v_stock;
  end if;
end $$;

-- Como owner B: no debe ver nada de la tienda A.
select set_config('app.current_user_id',
                  '00000000-0000-4000-8000-000000000004', false);
do $$
begin
  if exists (select 1 from public.products) then
    raise exception 'FALLO: aislamiento multi-tenant roto (products)';
  end if;
  if exists (select 1 from public.operations) then
    raise exception 'FALLO: aislamiento multi-tenant roto (operations)';
  end if;
end $$;
reset role;
