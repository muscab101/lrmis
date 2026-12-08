-- Remapping "No map yet" (owner, 2026-12-08): old LRMIS land placed near its sector during the import has a point on
-- the map, so it is not "no map" and leaves the list. Only land that came with no location at all (imported from
-- Excel) is listed. parcels.location_guessed now means just that; it still clears once the land gets a real outline.

select set_config('app.land_change', 'on', true);
update public.parcels set location_guessed = false where location_guessed and legacy_ref is not null;
select set_config('app.land_change', '', true);

-- New land is never marked by itself any more (the Excel import marks its own land); a real outline ends it.
create or replace function private.parcels_location_guessed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not new.geom_provisional then
    new.location_guessed := false;
  end if;
  return new;
end;
$$;

comment on column public.parcels.location_guessed is 'Came with no location at all (imported from Excel): listed under Remapping → No map yet until remapped.';
