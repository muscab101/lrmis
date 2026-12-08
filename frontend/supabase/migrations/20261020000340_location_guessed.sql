-- Remapping "No map yet" (owner, 2026-12-08): land a surveyor saved in the field from their GPS pin was listed as
-- having no map, because its outline is a square drawn around the pin (geom_provisional). Its place is real. Only land
-- whose place the system guessed has no map: old LRMIS land brought in without a GPS point, and land imported from
-- Excel. That is now kept apart (location_guessed); Remapping lists and counts use it. It clears once the land gets a
-- real outline (remapped or drawn).

alter table public.parcels add column if not exists location_guessed boolean not null default false;

-- Demolished land too (it is kept as it was if it is ever brought back).
select set_config('app.land_change', 'on', true);
update public.parcels p set location_guessed = true
 where p.geom_provisional
   and (p.legacy_ref is not null
        or exists (select 1 from public.parcel_history h
                    where h.parcel_id = p.id and h.action = 'field_land_created' and h.note like 'Imported from Excel:%'));

select set_config('app.land_change', '', true);

create index if not exists parcels_location_guessed_idx on public.parcels (district_id) where location_guessed and deleted_at is null;

-- Old land brought in without a GPS point is guessed; a real outline (remap, drawn shape) ends the guess.
create or replace function private.parcels_location_guessed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not new.geom_provisional then
    new.location_guessed := false;
  elsif tg_op = 'INSERT' and new.legacy_ref is not null then
    new.location_guessed := true;
  end if;
  return new;
end;
$$;
drop trigger if exists parcels_location_guessed on public.parcels;
create trigger parcels_location_guessed before insert or update of geom_provisional, location_guessed on public.parcels
  for each row execute function private.parcels_location_guessed();

-- Excel import: the land's place is a guess near the district's centre.
do $$
declare
  v_def text := pg_get_functiondef('public.land_import_row(jsonb)'::regprocedure);
  v_from text := '  return v_out || jsonb_build_object(''owner_existing'', v_owner is not null);';
begin
  if position(v_from in v_def) = 0 then
    raise exception 'land_import_row: anchor not found';
  end if;
  execute replace(v_def, v_from,
    '  update public.parcels set location_guessed = true where id = (v_out ->> ''parcel_id'')::uuid;' || chr(10) || v_from);
end;
$$;

-- Remapping lists and counts: "placed by guess" is the guessed place, not the square around a real pin.
do $$
declare
  f text;
  v_def text;
begin
  foreach f in array array[
    'public.area_remap_summary(text, uuid)',
    'public.area_remap_assign(text, uuid, uuid, text, boolean)',
    'public.unmapped_land_list(text, uuid, text, integer, integer)',
    'public.neighbourhood_remap_summary(uuid)',
    'public.neighbourhood_remap_assign(uuid, uuid, text, boolean)',
    'public.remap_zone_list(boolean, boolean)'
  ] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if position('geom_provisional' in v_def) = 0 then
      raise exception '%: geom_provisional not found', f;
    end if;
    execute replace(v_def, 'geom_provisional', 'location_guessed');
  end loop;
end;
$$;
