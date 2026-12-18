-- Registered plots that have no valid certificate yet: the exact number and the newest few, for Incomplete and
-- Certificates → To issue. Both pages compared only the newest 200–500 plots with part of the certificates, so with
-- 187,832 plots they showed the wrong number and could miss most of the plots.
-- The viewer's permissions and districts are worked out once (not again for every plot, which took 27 seconds): the same
-- plots the parcels and issued_documents rules let staff see.
create or replace function public.parcels_without_certificate(p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_all boolean;
  v_districts uuid[];
  v_out jsonb;
begin
  if not (private.caller_is_active() and public.has_permission('parcels.view') and public.has_permission('parcels.registered')
          and public.has_permission('certificates.view')) then
    return jsonb_build_object('count', 0, 'rows', '[]'::jsonb);
  end if;
  v_all := coalesce(private.viewer_sees_all_districts(), false);
  v_districts := coalesce(private.viewer_district_ids()::uuid[], '{}');
  with missing as materialized (
    select p.id, p.pun, p.area_m2, p.registered_at
      from public.parcels p
     where p.deleted_at is null and p.status = 'registered' and p.layout = 'house' and p.building_state = 'standing'
       and (v_all or p.district_id = any (v_districts))
       and not exists (select 1 from public.issued_documents d
                        where d.parcel_id = p.id and d.type = 'certificate' and d.status = 'valid')
  )
  select jsonb_build_object(
           'count', (select count(*) from missing),
           'rows', coalesce((select jsonb_agg(to_jsonb(m)) from (
                      select * from missing order by registered_at desc nulls last, id limit least(greatest(p_limit, 0), 200)) m), '[]'::jsonb))
    into v_out;
  return v_out;
end;
$$;

revoke all on function public.parcels_without_certificate(int) from public, anon;
grant execute on function public.parcels_without_certificate(int) to authenticated;
