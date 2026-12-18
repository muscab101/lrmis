-- A survey zone is finished once every house of its target is recorded, also when nobody pressed "Mark done": it leaves
-- the open lists, so the dashboard and the surveyor picker stop counting it too. Nothing is closed or changed.
create or replace function private.zone_full(p_neighbourhood uuid, p_target int)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select (select count(*) from public.parcels p
           where p.neighbourhood_id = p_neighbourhood and p.parent_id is null and p.deleted_at is null and p.status <> 'archived') >= p_target;
$$;
revoke all on function private.zone_full(uuid, int) from public, anon;

do $m$
declare s text; n text;
begin
  s := pg_get_functiondef('public.dashboard_work()'::regprocedure);
  if s !~ 'zone_full' then
    n := replace(s, 'where surveyor_id = v_uid and status = ''open'')),', 'where surveyor_id = v_uid and status = ''open'' and not private.zone_full(neighbourhood_id, target))),');
    if n = s then raise exception 'my_zones not found'; end if;
    s := n;
    n := replace(s, 'from public.survey_zones where status = ''open'' and (', 'from public.survey_zones where status = ''open'' and not private.zone_full(neighbourhood_id, target) and (');
    if n = s then raise exception 'zones_open not found'; end if;
    execute n;
  end if;
  s := pg_get_functiondef('public.district_surveyors(uuid)'::regprocedure);
  if s !~ 'zone_full' then
    n := replace(s, 'z.surveyor_id = p.user_id and z.status = ''open'')', 'z.surveyor_id = p.user_id and z.status = ''open'' and not private.zone_full(z.neighbourhood_id, z.target))');
    if n = s then raise exception 'district_surveyors not found'; end if;
    execute n;
  end if;
end $m$;
