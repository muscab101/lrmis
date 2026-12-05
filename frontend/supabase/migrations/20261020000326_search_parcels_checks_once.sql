-- Parcels page failed with a timeout (2026-12-02) when searching on Registered / Paid / Not paid: the search re-checked,
-- for each of the ~36,000 land rows, which applications the viewer may see, and ran the bill-number, owner-name and
-- applicant-name searches once per land row. Now each is worked out once per search: the visible applications are
-- read once, and the matching bills, owners and applicants are found once and compared as lists.
-- Same results (same tables, same access rules): compared old and new on the live data for 64 searches (empty, text,
-- numbers, names; every tab; a neighbourhood; Super Admin and four other staff; 18 of them returned no rows) — all identical.
-- Measured: name/number searches on Registered 8–12 s → 0.3–0.65 s; Paid / Not paid 4–9.5 s → 0.3–0.6 s; others unchanged.

do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('public.search_parcels'::regproc);
  n := d;
  n := replace(n, '  ), picked as (
    select p.* from public.parcels p
      left join public.applications a on a.id = p.application_id', '  ), app_numbers as materialized (
    -- The applications this viewer can see, checked once (not again for every land row).
    select a.id, a.number from public.applications a
  ), picked as (
    select p.* from public.parcels p
      left join app_numbers a on a.id = p.application_id');
  n := replace(n, 'or exists (select 1 from public.invoices i where i.parcel_id = p.id and i.number ilike trim(p_q) || ''%'')',
                  'or p.id in (select i.parcel_id from public.invoices i where i.number ilike trim(p_q) || ''%'')');
  n := replace(n, 'or exists (select 1 from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                        where po.parcel_id = p.id and po.valid_to is null and pa.full_name ilike ''%'' || trim(p_q) || ''%'')',
                  'or p.id in (select po.parcel_id from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                        where po.valid_to is null and pa.full_name ilike ''%'' || trim(p_q) || ''%'')');
  n := replace(n, 'or exists (select 1 from public.application_parties ap join public.parties pa on pa.id = ap.party_id
                        where ap.application_id = p.application_id and pa.full_name ilike ''%'' || trim(p_q) || ''%''))',
                  'or p.application_id in (select ap.application_id from public.application_parties ap join public.parties pa on pa.id = ap.party_id
                        where pa.full_name ilike ''%'' || trim(p_q) || ''%''))');
  if position('or exists' in n) > 0
     or position('app_numbers a on' in n) = 0
     or position('p.id in (select i.parcel_id' in n) = 0
     or position('p.id in (select po.parcel_id' in n) = 0
     or position('p.application_id in (select ap.application_id' in n) = 0 then
    raise exception 'search_parcels: expected text not found';
  end if;
  execute n;
end $do$;
