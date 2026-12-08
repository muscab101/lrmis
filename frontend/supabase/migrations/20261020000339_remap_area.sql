-- Remapping by area (owner, 2026-12-08): the remapping of a whole district, section or sector (not only one
-- neighbourhood) goes to one surveyor in one go, and the Remapping page lists every land that has no real map yet
-- (placed by guess, e.g. imported from Excel), given out or not. Same rules as neighbourhood_remap_assign (0264):
-- only standing, unlocked, not archived land with a place on the map; land already with a surveyor is left as it is.

-- The neighbourhoods of an area (null for a whole district: land is matched on its district then) and its district.
create or replace function private.remap_area(p_level text, p_id uuid, out district_id uuid, out nbhds uuid[], out name_so text, out name_en text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_level = 'district' then
    select d.id, null, d.name_so, d.name_en into district_id, nbhds, name_so, name_en
      from public.districts d where d.id = p_id and d.deleted_at is null;
  elsif p_level = 'section' then
    select s.district_id, (select coalesce(array_agg(n.id), '{}') from public.neighbourhoods n join public.sectors k on k.id = n.sector_id where k.section_id = s.id),
           s.name_so, s.name_en
      into district_id, nbhds, name_so, name_en
      from public.sections s where s.id = p_id;
  elsif p_level = 'sector' then
    select s.district_id, (select coalesce(array_agg(n.id), '{}') from public.neighbourhoods n where n.sector_id = k.id), k.name_so, k.name_en
      into district_id, nbhds, name_so, name_en
      from public.sectors k join public.sections s on s.id = k.section_id where k.id = p_id;
  elsif p_level = 'neighbourhood' then
    select s.district_id, array[n.id], n.name_so, n.name_en into district_id, nbhds, name_so, name_en
      from public.neighbourhoods n join public.sectors k on k.id = n.sector_id join public.sections s on s.id = k.section_id
     where n.id = p_id;
  end if;
end;
$$;
revoke all on function private.remap_area(text, uuid) from public, anon, authenticated;

-- What an area has to remap: all remappable land, land placed by guess, land already given out.
create or replace function public.area_remap_summary(p_level text, p_id uuid)
returns table(total bigint, guessed bigint, assigned bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a record;
begin
  if not private.can_assign_remap() then
    perform private.raise_app_error('PERMISSION_DENIED', 'remap_assign');
  end if;
  a := private.remap_area(p_level, p_id);
  if a.district_id is null or not public.can_access_district(a.district_id) then
    perform private.raise_app_error('NOT_FOUND', 'area');
  end if;
  return query
    select count(*) filter (where p.remap_status is distinct from 'assigned'),
           count(*) filter (where p.remap_status is distinct from 'assigned' and p.geom_provisional),
           count(*) filter (where p.remap_status = 'assigned')
      from public.parcels p
     where p.district_id = a.district_id and (a.nbhds is null or p.neighbourhood_id = any(a.nbhds))
       and p.deleted_at is null and p.parent_id is null
       and p.locked_at is null and p.status <> 'archived' and p.building_state is distinct from 'demolished'
       and p.geom is not null;
end;
$$;
revoke all on function public.area_remap_summary(text, uuid) from public, anon;
grant execute on function public.area_remap_summary(text, uuid) to authenticated;

create or replace function public.area_remap_assign(p_level text, p_id uuid, p_surveyor uuid, p_note text default null,
                                                    p_only_guessed boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_ids uuid[];
  v_id uuid;
begin
  if not private.can_assign_remap() then
    perform private.raise_app_error('PERMISSION_DENIED', 'remap_assign');
  end if;
  a := private.remap_area(p_level, p_id);
  if a.district_id is null or not public.can_access_district(a.district_id) then
    perform private.raise_app_error('NOT_FOUND', 'area');
  end if;
  if p_surveyor is null
     or not exists (select 1 from public.profiles p where p.user_id = p_surveyor and p.kind = 'staff' and p.status = 'active' and p.deleted_at is null)
     or not (private.user_has_permission(p_surveyor, 'surveys.create')
             and private.user_has_permission(p_surveyor, 'applications.capture_location')
             and private.user_can_access_district(p_surveyor, a.district_id)) then
    perform private.raise_app_error('VALIDATION', 'not_a_surveyor');
  end if;
  if length(coalesce(v_note, '')) > 400 then
    perform private.raise_app_error('VALIDATION', 'too_long');
  end if;

  with picked as (
    select p.id from public.parcels p
     where p.district_id = a.district_id and (a.nbhds is null or p.neighbourhood_id = any(a.nbhds))
       and p.deleted_at is null and p.parent_id is null
       and p.locked_at is null and p.status <> 'archived' and p.building_state is distinct from 'demolished'
       and p.geom is not null and p.remap_status is distinct from 'assigned'
       and (not p_only_guessed or p.geom_provisional)
     for update
  ), done as (
    update public.parcels x
       set remap_status = 'assigned', remap_surveyor = p_surveyor, remap_requested_at = now(),
           remap_requested_by = auth.uid(), remap_note = v_note, remap_done_at = null
      from picked where x.id = picked.id
    returning x.id
  )
  select coalesce(array_agg(id), '{}') into v_ids from done;
  if cardinality(v_ids) = 0 then
    perform private.raise_app_error('CONFLICT', 'nothing_to_remap');
  end if;
  foreach v_id in array v_ids loop
    perform private.parcel_event(v_id, 'remap_assigned', v_note, jsonb_build_object('surveyor', p_surveyor, 'area', p_level, 'area_id', p_id));
  end loop;
  perform private.notify(p_surveyor, 'parcel.remap',
    cardinality(v_ids) || ' dhul oo ' || coalesce(a.name_so, '') || ' ah dib u sawir',
    'Remap ' || cardinality(v_ids) || ' plots in ' || coalesce(a.name_en, 'an area'),
    '/surveys?status=remapping');
  return cardinality(v_ids);
end;
$$;
revoke all on function public.area_remap_assign(text, uuid, uuid, text, boolean) from public, anon;
grant execute on function public.area_remap_assign(text, uuid, uuid, text, boolean) to authenticated;

-- Every land with no real map yet (placed by guess) in the caller's districts, or in one area; waiting, given out, or all.
create or replace function public.unmapped_land_list(p_level text default null, p_id uuid default null, p_state text default 'all',
                                                     p_limit integer default 50, p_offset integer default 0)
returns table(id uuid, pun text, house_no text, owners text, area_m2 numeric, property_type text,
              neighbourhood_id uuid, nbhd_code text, nbhd_so text, nbhd_en text, district_so text, district_en text,
              remap_status text, surveyor_id uuid, surveyor text, created_at timestamptz,
              total bigint, waiting bigint, assigned bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_district uuid;
  v_nbhds uuid[];
begin
  if not (private.caller_is_active() and public.has_permission('parcels.view')) then
    perform private.raise_app_error('PERMISSION_DENIED', 'unmapped_list');
  end if;
  if p_level is not null and p_id is not null then
    select r.district_id, r.nbhds into v_district, v_nbhds from private.remap_area(p_level, p_id) r;
    if v_district is null or not public.can_access_district(v_district) then
      perform private.raise_app_error('NOT_FOUND', 'area');
    end if;
  end if;
  return query
    with land as (
      select p.id, p.pun, p.house_no, p.area_m2, p.property_type, p.neighbourhood_id, p.district_id,
             p.remap_status, p.remap_surveyor, p.created_at
        from public.parcels p
       where p.geom_provisional and p.deleted_at is null and p.parent_id is null
         and p.status <> 'archived' and p.building_state is distinct from 'demolished'
         and (case when v_district is null then public.can_access_district(p.district_id)
                   else p.district_id = v_district and (v_nbhds is null or p.neighbourhood_id = any(v_nbhds)) end)
    ), counted as (
      select l.*, count(*) over () as all_n,
             count(*) filter (where l.remap_status is distinct from 'assigned') over () as waiting_n,
             count(*) filter (where l.remap_status = 'assigned') over () as assigned_n
        from land l
    )
    select c.id, c.pun, c.house_no,
           (select string_agg(pa.full_name, ', ' order by pa.full_name) from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = c.id and po.valid_to is null),
           c.area_m2, c.property_type, c.neighbourhood_id, n.code, n.name_so, n.name_en, d.name_so, d.name_en,
           c.remap_status, c.remap_surveyor, sp.full_name, c.created_at, c.all_n, c.waiting_n, c.assigned_n
      from counted c
      left join public.neighbourhoods n on n.id = c.neighbourhood_id
      join public.districts d on d.id = c.district_id
      left join public.profiles sp on sp.user_id = c.remap_surveyor
     where case coalesce(p_state, 'all')
             when 'waiting' then c.remap_status is distinct from 'assigned'
             when 'assigned' then c.remap_status = 'assigned'
             else true end
     order by d.name_en, n.code nulls last, c.house_no nulls last, c.created_at
     limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.unmapped_land_list(text, uuid, text, integer, integer) from public, anon;
grant execute on function public.unmapped_land_list(text, uuid, text, integer, integer) to authenticated;
