-- Land with no location at all (imported from Excel, parcels.location_guessed) keeps the spot it was saved with only
-- inside the system (the field form needs one). It is not a place (owner, 2026-12-08): the Map leaves it out, and it
-- never counts as overlapping land a surveyor draws or corrects nearby. The land's page shows no map, only "send for
-- remapping"; the owner's portal shows no map for it. Once remapped it has a real outline and shows everywhere as usual.

do $$
declare
  v_def text;
begin
  -- The Map: no shape and no pin.
  v_def := pg_get_functiondef('public.parcel_tile(integer, integer, integer)'::regprocedure);
  if (length(v_def) - length(replace(v_def, 'where p.deleted_at is null and p.parent_id is null', ''))) / length('where p.deleted_at is null and p.parent_id is null') <> 2 then
    raise exception 'parcel_tile: anchors not found';
  end if;
  execute replace(v_def, 'where p.deleted_at is null and p.parent_id is null', 'where p.deleted_at is null and p.parent_id is null and not p.location_guessed');

  -- Overlaps found when land is surveyed or drawn.
  v_def := pg_get_functiondef('private.parcel_overlaps(extensions.geometry, uuid)'::regprocedure);
  if position('  where p.deleted_at is null' in v_def) = 0 then
    raise exception 'parcel_overlaps: anchor not found';
  end if;
  execute replace(v_def, '  where p.deleted_at is null', '  where p.deleted_at is null and not p.location_guessed');

  -- Overlaps checked when a land's shape is corrected.
  v_def := pg_get_functiondef('private.validate_correction(uuid, jsonb)'::regprocedure);
  if position('o.deleted_at is null and o.status in' in v_def) = 0 then
    raise exception 'validate_correction: anchor not found';
  end if;
  execute replace(v_def, 'o.deleted_at is null and o.status in', 'o.deleted_at is null and not o.location_guessed and o.status in');

  -- The owner's portal: no map for it either.
  v_def := pg_get_functiondef('public.citizen_overview()'::regprocedure);
  if (length(v_def) - length(replace(v_def, 'extensions.st_asgeojson(pc.geom)::jsonb', ''))) / length('extensions.st_asgeojson(pc.geom)::jsonb') <> 1 then
    raise exception 'citizen_overview: anchor not found';
  end if;
  execute replace(v_def, 'extensions.st_asgeojson(pc.geom)::jsonb', 'case when not pc.location_guessed then extensions.st_asgeojson(pc.geom)::jsonb end');
end;
$$;
