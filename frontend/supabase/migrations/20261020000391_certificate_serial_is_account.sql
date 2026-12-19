-- New certificates carry the land's account number as their serial, as the old LRMIS did (user decision 2026-12-19):
-- 2581497188405, and for the land's next ones 2581497188405-2, -3 … (a serial is never used twice).
-- Certificates already issued keep theirs, and ID cards keep IDC-year-number.
create or replace function private.certificate_serial(p_parcel uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_account text := (select nullif(trim(account_no), '') from public.parcels where id = p_parcel);
  v_serial text := v_account;
  v_n int := 1;
begin
  while v_serial is not null and exists (select 1 from public.issued_documents where serial = v_serial) loop
    v_n := v_n + 1;
    v_serial := v_account || '-' || v_n;
  end loop;
  return v_serial;
end;
$$;
revoke all on function private.certificate_serial(uuid) from public, anon, authenticated;

create or replace function private.issue_document(p_type document_type, p_parcel uuid, p_party uuid, p_replaces uuid)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_p public.parcels;
  v_snap jsonb;
  v_id uuid;
  v_year int := extract(year from current_date)::int;
  v_prefix text := case when p_type = 'certificate' then 'CERT' else 'IDC' end;
  v_serial text;
begin
  select * into v_p from public.parcels where id = p_parcel;
  v_snap := private.certificate_snapshot(p_parcel);
  if p_type = 'certificate' then
    v_snap := v_snap || private.certificate_year_facts(p_parcel, v_year);
    v_serial := private.certificate_serial(p_parcel);
  end if;
  if p_type = 'id_card' then
    v_snap := v_snap || jsonb_build_object('holder', (select o from jsonb_array_elements(v_snap -> 'owners') o where (o ->> 'party_id')::uuid = p_party));
  end if;
  if p_type = 'certificate' and v_p.tax_anniversary is null then
    update public.parcels set tax_anniversary = current_date where id = p_parcel returning * into v_p;
  end if;
  -- ID cards, and a land with no account number: the numbered serial of the year.
  if v_serial is null then
    v_serial := v_prefix || '-' || v_year || '-' || lpad(private.next_serial(v_prefix || '-' || v_year)::text, 6, '0');
  end if;
  insert into public.issued_documents (type, serial, verify_code, parcel_id, party_id, district_id, snapshot, issued_by, expires_at, replaces_id)
  values (p_type, v_serial,
          private.new_verify_code(), p_parcel, p_party, v_p.district_id, v_snap, auth.uid(),
          case when p_type = 'id_card' then (current_date + make_interval(years => private.setting_int('certificates.id_card_years', 5)))::date
               else private.next_anniversary(v_p.tax_anniversary) end,
          p_replaces)
  returning id into v_id;
  perform private.parcel_event(p_parcel, p_type::text || '_issued', null, jsonb_build_object('document_id', v_id));
  return v_id;
end;
$function$;
