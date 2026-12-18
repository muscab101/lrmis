-- The same rule as 0383 for survey tasks on applications and "check that this land exists": only people with the
-- Surveyor role are listed, chosen automatically, or accepted. Work already given out stays as it is.
-- Only that one condition changes in each function; everything else stays word for word.
do $do$
declare
  f text;
  v_old text;
  v_new text;
begin
  foreach f in array array[
    'public.survey_candidates(uuid)',
    'public.survey_assign(uuid, uuid, date)',
    'public.parcel_request_site_check(uuid, uuid, text)',
    'public.application_request_site_check(uuid, uuid, text)'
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
