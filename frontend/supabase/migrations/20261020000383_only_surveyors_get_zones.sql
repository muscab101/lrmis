-- Zones and remapping go to surveyors only: people who hold the Surveyor role. Before, anyone allowed to survey was
-- listed, Admins too. The lists and the checks on saving use the same rule; work already given out stays as it is.
create or replace function private.is_surveyor(p_user_id uuid)
returns boolean
language sql stable security definer set search_path to ''
as $$
  select private.user_has_permission(p_user_id, 'surveys.create')
     and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
                  where ur.user_id = p_user_id and r.key = 'surveyor');
$$;
revoke all on function private.is_surveyor(uuid) from public, anon;

-- Only that one condition changes in each function; everything else stays word for word.
do $do$
declare
  f text;
  v_old text;
  v_new text;
begin
  foreach f in array array[
    'public.district_surveyors(uuid)',
    'public.survey_zone_assign(uuid, uuid, integer, text)',
    'public.parcel_remap_candidates(uuid)',
    'public.parcel_remap_assign(uuid, uuid, text)',
    'public.neighbourhood_remap_assign(uuid, uuid, text, boolean)',
    'public.area_remap_assign(text, uuid, uuid, text, boolean)'
  ] loop
    v_old := pg_get_functiondef(f::regprocedure);
    v_new := regexp_replace(v_old, 'private\.user_has_permission\(([a-z_.]+), ''surveys\.create''\)', 'private.is_surveyor(\1)', 'g');
    if v_new = v_old then
      raise exception 'surveyor check not found in %', f;
    end if;
    execute v_new;
  end loop;
end;
$do$;
