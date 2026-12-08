-- Land → Import from Excel (owner, 2026-12-08): owners and land kept in Excel are added row by row, each exactly as a
-- new registration from the field form (field_land_create: land number, owner, bills, history). The Excel has no map,
-- so each land is placed by guess near its district's centre (inside the district) and marked "Placed by guess"; staff
-- then give it out for Remapping, where a surveyor puts it in its real place.

/** One Excel row: find the owner (same phone and name) or make a new one, place the land by guess, register it. */
create or replace function public.land_import_row(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_district public.districts;
  v_nbhd uuid := nullif(p ->> 'neighbourhood_id', '')::uuid;
  v_name text := nullif(trim(p ->> 'owner_name'), '');
  v_phone text := nullif(trim(p ->> 'owner_phone'), '');
  v_width numeric := nullif(p ->> 'plot_width_m', '')::numeric;
  v_length numeric := nullif(p ->> 'plot_length_m', '')::numeric;
  v_owner uuid;
  v_pin extensions.geometry;
  v_try int := 0;
  v_out jsonb;
begin
  -- The same people who may add land from the field (field_land_create checks again).
  if not (public.has_permission('surveys.create') or public.has_permission('applications.create')) then
    perform private.raise_app_error('PERMISSION_DENIED', 'surveys.create');
  end if;
  select * into v_district from public.districts where id = nullif(p ->> 'district_id', '')::uuid and deleted_at is null;
  if v_district.id is null then
    perform private.raise_app_error('VALIDATION', 'district');
  end if;
  if v_nbhd is null then
    perform private.raise_app_error('VALIDATION', 'neighbourhood');
  end if;

  -- The owner already in the system: the same phone and the same name.
  if v_phone is not null and v_name is not null then
    select pa.id into v_owner from public.parties pa
     where pa.deleted_at is null and private.norm_phone(pa.phone) = private.norm_phone(v_phone)
       and private.norm_name(pa.full_name) = private.norm_name(v_name)
     order by pa.created_at
     limit 1;
  end if;

  -- The same file imported twice: that owner already has land of this size in this neighbourhood.
  if v_owner is not null and exists (
       select 1 from public.parcels l join public.parcel_owners po on po.parcel_id = l.id and po.valid_to is null
        where po.party_id = v_owner and l.neighbourhood_id = v_nbhd and l.deleted_at is null
          and l.plot_width_m = v_width and l.plot_length_m = v_length
          and coalesce(l.house_no, '') = coalesce(nullif(trim(p ->> 'house_no'), ''), '')) then
    perform private.raise_app_error('CONFLICT', 'already_imported');
  end if;

  -- Placed by guess: a spot 50–300 m from the district's centre, inside the district.
  loop
    v_try := v_try + 1;
    v_pin := extensions.st_project(v_district.label_point::extensions.geography, 50 + random() * 250, random() * 2 * pi())::extensions.geometry;
    exit when extensions.st_within(v_pin, v_district.geom) or v_try >= 10;
  end loop;
  if not extensions.st_within(v_pin, v_district.geom) then
    v_pin := v_district.label_point;
  end if;

  v_out := public.field_land_create(p || jsonb_build_object(
    'pin_lon', extensions.st_x(v_pin), 'pin_lat', extensions.st_y(v_pin), 'pin_accuracy_m', null,
    'owner_id', v_owner, 'geom', null,
    'note', left('Imported from Excel: ' || coalesce(nullif(trim(p ->> 'file'), ''), 'file') || ', row ' || coalesce(p ->> 'row', '?'), 400)));
  return v_out || jsonb_build_object('owner_existing', v_owner is not null);
end;
$$;

revoke all on function public.land_import_row(jsonb) from public, anon;
grant execute on function public.land_import_row(jsonb) to authenticated;
