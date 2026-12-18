-- The cashier's list: how many rows to show, and the true totals of everything still owed (not only the rows shown).
do $do$
declare v text := pg_get_functiondef('public.cashier_to_collect(uuid)'::regprocedure); n text; a int; b int;
begin
  n := replace(v, 'public.cashier_to_collect(p_district uuid DEFAULT NULL::uuid)', 'public.cashier_to_collect(p_district uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 2000)');
  n := replace(n, 'order by place limit 2000', 'order by place limit least(greatest(coalesce(p_limit, 2000), 1), 2000)');
  if n not like '%p_limit integer%' or n not like '%coalesce(p_limit%' then raise exception 'cashier_to_collect not changed'; end if;
  drop function public.cashier_to_collect(uuid);
  execute n;
  revoke all on function public.cashier_to_collect(uuid, integer) from public, anon;
  grant execute on function public.cashier_to_collect(uuid, integer) to authenticated, service_role;

  -- The totals, with the same rules about the desk's district.
  a := strpos(n, '  return query'); b := strpos(n, 'declare');
  execute 'create or replace function public.cashier_collect_totals(p_district uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '''' set work_mem = ''32MB'' as $f$
' || substr(n, b, a - b) || $b$  return (select jsonb_build_object('houses', count(distinct p.id), 'bills', count(*), 'due', coalesce(sum(i.balance), 0))
            from public.invoices i join public.parcels p on p.id = i.parcel_id
           where i.status in ('issued', 'partially_paid') and i.balance > 0
             and p.deleted_at is null and p.status in ('registered', 'disputed') and p.building_state = 'standing'
             and ((select private.viewer_sees_all_districts()) or p.district_id = any ((select private.viewer_district_ids())::uuid[]))
             and (v_district is null or p.district_id = v_district));
end;
$f$$b$;
  revoke all on function public.cashier_collect_totals(uuid) from public, anon;
  grant execute on function public.cashier_collect_totals(uuid) to authenticated;
end $do$;
