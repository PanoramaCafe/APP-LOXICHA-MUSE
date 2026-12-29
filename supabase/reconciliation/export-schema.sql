-- APP RESTAURANTE — Exportación de esquema para reconciliar migraciones 001-010
-- SOLO LECTURA: no crea, no modifica y no borra nada. No devuelve datos de
-- tus tablas, solo la estructura (tablas, columnas, RLS, políticas,
-- funciones, restricciones, índices y permisos).
--
-- Cómo usarlo:
-- 1. Entra a tu proyecto en supabase.com -> SQL Editor -> New query.
-- 2. Pega TODO este archivo y pulsa Run.
-- 3. Copia el resultado completo (una sola celda JSON) y guárdalo como
--    schema-export.json, o descárgalo si el editor te lo permite.
-- 4. Súbeme ese archivo al chat. Con eso versiono el esquema en el repo
--    y preparo la migración siguiente sin inventar columnas.

select jsonb_build_object(
  'exported_at', now(),
  'tables', coalesce((
    select jsonb_agg(t order by t->>'table_name')
    from (
      select jsonb_build_object(
        'table_name', c.table_name,
        'rls_enabled', coalesce(pc.relrowsecurity, false),
        'rls_forced', coalesce(pc.relforcerowsecurity, false),
        'columns', jsonb_agg(jsonb_build_object(
          'column_name', c.column_name,
          'ordinal_position', c.ordinal_position,
          'data_type', c.data_type,
          'udt_name', c.udt_name,
          'is_nullable', c.is_nullable,
          'column_default', c.column_default
        ) order by c.ordinal_position)
      ) as t
      from information_schema.columns c
      left join pg_class pc
        on pc.relname = c.table_name
       and pc.relnamespace = 'public'::regnamespace
      where c.table_schema = 'public'
      group by c.table_name, pc.relrowsecurity, pc.relforcerowsecurity
    ) s
  ), '[]'::jsonb),
  'policies', coalesce((
    select jsonb_agg(jsonb_build_object(
      'tablename', tablename, 'policyname', policyname,
      'permissive', permissive, 'roles', roles, 'cmd', cmd,
      'qual', qual, 'with_check', with_check
    ) order by tablename, policyname)
    from pg_policies where schemaname = 'public'
  ), '[]'::jsonb),
  'functions', coalesce((
    select jsonb_agg(jsonb_build_object(
      'function_name', p.proname,
      'identity_arguments', pg_get_function_identity_arguments(p.oid),
      'result_type', pg_get_function_result(p.oid),
      'security_definer', p.prosecdef,
      'definition', pg_get_functiondef(p.oid)
    ) order by p.proname)
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
  ), '[]'::jsonb),
  'constraints', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table_name', rel.relname, 'constraint_name', con.conname,
      'constraint_type', con.contype,
      'definition', pg_get_constraintdef(con.oid)
    ) order by rel.relname, con.conname)
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    where rel.relnamespace = 'public'::regnamespace
  ), '[]'::jsonb),
  'indexes', coalesce((
    select jsonb_agg(jsonb_build_object(
      'tablename', tablename, 'indexname', indexname, 'indexdef', indexdef
    ) order by tablename, indexname)
    from pg_indexes where schemaname = 'public'
  ), '[]'::jsonb),
  'grants', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table_name', table_name, 'grantee', grantee,
      'privilege_type', privilege_type, 'is_grantable', is_grantable
    ) order by table_name, grantee, privilege_type)
    from information_schema.role_table_grants
    where table_schema = 'public'
  ), '[]'::jsonb),
  'enums', coalesce((
    select jsonb_agg(jsonb_build_object(
      'type_name', t.typname,
      'labels', (select jsonb_agg(e.enumlabel order by e.enumsortorder)
                 from pg_enum e where e.enumtypid = t.oid)
    ) order by t.typname)
    from pg_type t
    where t.typnamespace = 'public'::regnamespace and t.typtype = 'e'
  ), '[]'::jsonb),
  'triggers', coalesce((
    select jsonb_agg(jsonb_build_object(
      'event_object_table', event_object_table,
      'trigger_name', trigger_name,
      'action_timing', action_timing,
      'event_manipulation', event_manipulation,
      'action_statement', action_statement
    ) order by event_object_table, trigger_name)
    from information_schema.triggers
    where trigger_schema = 'public'
  ), '[]'::jsonb)
) as schema_export;
