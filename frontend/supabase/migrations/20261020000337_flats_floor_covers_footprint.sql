-- Every floor of a block of flats covers the building's whole built area (owner, 2026-12-07): a 600 m² building with
-- 4 floors has 600 m² on every floor, not 600 ÷ 4 = 150. So the building's footprint (and the empty land the manager
-- pays: plot − footprint) is the ground floor's flats, not all the flats added up.
-- Buildings made before keep the old way (all flats together = the footprint), so their bills don't move: only
-- buildings marked floor_covers_footprint (new ones from the field form, and an apartment split into flats in Edit)
-- use the ground floor.

alter table public.parcels add column if not exists floor_covers_footprint boolean not null default false;

/** A building's flats: each priced by its floor; the footprint is the ground floor (new way) or all flats (old way). */
create or replace function private.flats_apportion(p_building uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.parcels;
  v_total numeric;
  v_plot numeric;
  u record;
begin
  select * into b from public.parcels where id = p_building;
  if b.id is null or b.layout <> 'flats' then
    return;
  end if;
  select sum(own_m2) into v_total from public.parcels
   where parent_id = b.id and deleted_at is null and (not b.floor_covers_footprint or coalesce(unit_floor, 0) = 0);
  if coalesce(v_total, 0) <= 0 then
    return;
  end if;
  v_plot := round(b.plot_width_m * b.plot_length_m, 2);
  perform set_config('app.land_change', 'on', true);
  update public.parcels p
     set area_m2 = p.own_m2, shared_m2 = 0, unit_factor = null,
         property_type = private.flat_grade(p.unit_floor, coalesce(b.property_type, p.property_type)), updated_at = now()
   where p.parent_id = b.id and p.deleted_at is null
     and (p.area_m2 is distinct from p.own_m2 or coalesce(p.shared_m2, 0) <> 0 or p.unit_factor is not null
          or p.property_type is distinct from private.flat_grade(p.unit_floor, coalesce(b.property_type, p.property_type)));
  update public.parcels set footprint_m2 = case when v_plot > 0 then least(v_total, v_plot) else v_total end, updated_at = now()
   where id = b.id and footprint_m2 is distinct from (case when v_plot > 0 then least(v_total, v_plot) else v_total end);
  perform set_config('app.land_change', 'off', true);
  for u in select p.id from public.parcels p where p.parent_id = b.id and p.deleted_at is null loop
    perform private.unit_bill_adjust(u.id);
  end loop;
  perform private.building_ground_bill(b.id);
end;
$$;
revoke all on function private.flats_apportion(uuid) from public, anon, authenticated;

do $do$
declare
  d text;
  n text;
begin
  -- A new building from the field form says which way it was laid out.
  d := pg_get_functiondef('public.land_with_units_create(jsonb)'::regprocedure);
  n := replace(d, $a$  perform private.flats_apportion(v_parent);$a$,
                  $b$  if coalesce((p ->> 'floor_covers_footprint')::boolean, false) then
    perform set_config('app.land_change', 'on', true);
    update public.parcels set floor_covers_footprint = true where id = v_parent;
    perform set_config('app.land_change', 'off', true);
  end if;
  perform private.flats_apportion(v_parent);$b$);
  if n = d then
    raise exception 'land_with_units_create: anchor not found';
  end if;
  execute n;

  -- An apartment split into flats in Edit: the ground floor is the footprint, and only it must fit on the plot.
  d := pg_get_functiondef('public.parcel_split_flats(uuid,jsonb)'::regprocedure);
  n := replace(d, $a$  select sum((x ->> 'own_m2')::numeric) into v_sum from jsonb_array_elements(v_units) x;$a$,
                  $b$  select sum((x ->> 'own_m2')::numeric) into v_sum from jsonb_array_elements(v_units) x
   where coalesce(nullif(x ->> 'floor', '')::int, 0) = 0;$b$);
  if n = d then
    raise exception 'parcel_split_flats: sum anchor not found';
  end if;
  d := n;
  n := replace(d, $a$         footprint_m2 = v_footprint, $a$, $b$         footprint_m2 = v_footprint, floor_covers_footprint = true, $b$);
  if n = d then
    raise exception 'parcel_split_flats: footprint anchor not found';
  end if;
  execute n;
end;
$do$;
