-- A zone given to the wrong surveyor can be handed to another one: the zone, its target and the land already added stay.
create or replace function public.survey_zone_reassign(p_id uuid, p_surveyor uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v public.survey_zones;
  v_n public.neighbourhoods;
begin
  perform private.assert_permission('surveys.assign');
  select * into v from public.survey_zones where id = p_id for update;
  if v.id is null or not public.can_access_district(v.district_id) then
    perform private.raise_app_error('NOT_FOUND', 'zone');
  end if;
  if v.status <> 'open' then
    perform private.raise_app_error('CONFLICT', 'status');
  end if;
  if p_surveyor is null or p_surveyor = v.surveyor_id or not exists (
       select 1 from public.profiles p
        where p.user_id = p_surveyor and p.kind = 'staff' and p.status = 'active' and p.deleted_at is null
          and private.is_surveyor(p.user_id)
          and private.user_can_access_district(p.user_id, v.district_id)) then
    perform private.raise_app_error('VALIDATION', 'surveyor');
  end if;
  select * into v_n from public.neighbourhoods where id = v.neighbourhood_id;
  update public.survey_zones set surveyor_id = p_surveyor, assigned_by = auth.uid(), assigned_at = now() where id = p_id;
  insert into public.notifications (user_id, kind, title_so, title_en, body_so, body_en, link)
  values
    (p_surveyor, 'survey_zone.assigned', 'Aag lagu xilsaaray', 'Zone assigned to you',
     v_n.name_so || ' · ' || v.target || ' guri', v_n.name_en || ' · ' || v.target || ' houses', '/surveys?status=zones'),
    (v.surveyor_id, 'survey_zone.removed', 'Aag lagaa wareejiyay', 'Zone given to someone else',
     v_n.name_so, v_n.name_en, '/surveys?status=zones');
end;
$$;
revoke all on function public.survey_zone_reassign(uuid, uuid) from public, anon;
grant execute on function public.survey_zone_reassign(uuid, uuid) to authenticated;
