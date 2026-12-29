-- Corrección: al borrar una tienda, el trigger de auditoría intentaba
-- insertar el registro con el store_id ya eliminado y violaba la FK.
-- En ese caso el registro de auditoría queda sin tienda (store_id null).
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
    v_entity_id := coalesce(new.id, old.id);
    v_store_id := case when tg_op = 'DELETE' then null else v_entity_id end;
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
