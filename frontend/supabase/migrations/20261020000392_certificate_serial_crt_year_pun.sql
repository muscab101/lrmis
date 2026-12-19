-- New certificates' serial is CRT-year-PUN (user decision 2026-12-19, replaces 0391's account number, which was too
-- long): CRT-2026-507048, and for another one of the same land in the same year CRT-2026-507048-2, -3 …
-- Certificates already issued keep theirs. A land with no PUN still gets issue_document's numbered serial.
create or replace function private.certificate_serial(p_parcel uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_base text := (select 'CRT-' || extract(year from current_date)::int || '-' || nullif(trim(pun), '') from public.parcels where id = p_parcel);
  v_serial text := v_base;
  v_n int := 1;
begin
  while v_serial is not null and exists (select 1 from public.issued_documents where serial = v_serial) loop
    v_n := v_n + 1;
    v_serial := v_base || '-' || v_n;
  end loop;
  return v_serial;
end;
$$;
revoke all on function private.certificate_serial(uuid) from public, anon, authenticated;
