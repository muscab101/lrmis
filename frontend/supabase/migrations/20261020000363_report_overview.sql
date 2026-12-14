-- Reports → Summary: the whole register in numbers (2026-12-14, at the user's request).
-- Everything the system holds, counted as it stands today, for the viewer's districts (or the chosen district /
-- section / sector / neighbourhood): land, owners, bills, payments, certificates, requests and the office.
-- Same rules as report_summary (house plots; a plot counts as registered while registered or disputed and standing).
-- Read-only.

create or replace function public.report_overview(
  p_district uuid default null, p_section uuid default null, p_sector uuid default null, p_neighbourhood uuid default null)
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_all boolean := private.viewer_sees_all_districts();
  v_dists uuid[] := private.viewer_district_ids();
  v_place boolean := coalesce(p_section, p_sector, p_neighbourhood) is not null;
  v jsonb;
begin
  if not public.has_permission('reports.view') then
    perform private.raise_app_error('PERMISSION_DENIED', 'reports');
  end if;
  with places as materialized (
    -- Land inside the chosen section / sector / neighbourhood (only worked out when one is chosen).
    select p.id from public.parcels p
      join public.neighbourhoods n on n.id = p.neighbourhood_id
      join public.sectors s on s.id = n.sector_id
     where v_place
       and (p_neighbourhood is null or n.id = p_neighbourhood)
       and (p_sector is null or s.id = p_sector)
       and (p_section is null or s.section_id = p_section)
  ), land as materialized (
    select p.id, p.status, p.building_state, p.site_check_status, p.location_guessed
      from public.parcels p
     where p.deleted_at is null and p.layout = 'house'
       and (v_all or p.district_id = any (v_dists)) and (p_district is null or p.district_id = p_district)
       and (not v_place or p.id in (select id from places))
  ), land_n as (
    select jsonb_build_object(
      'total', count(*),
      'registered', count(*) filter (where status in ('registered', 'disputed') and building_state = 'standing'),
      'partial', count(*) filter (where status in ('draft', 'surveyed', 'verified')),
      'disputed', count(*) filter (where status = 'disputed'),
      'demolished', count(*) filter (where building_state = 'demolished'),
      'to_check', count(*) filter (where site_check_status = 'pending'),
      'no_map', count(*) filter (where location_guessed)) j
      from land
  ), owners_n as (
    select jsonb_build_object(
      'total', count(*),
      'people', count(*) filter (where a.kind = 'person'),
      'organisations', count(*) filter (where a.kind <> 'person'),
      'with_phone', count(*) filter (where a.phone is not null),
      'without_phone', count(*) filter (where a.phone is null)) j
      from (select po.party_id from public.parcel_owners po join land l on l.id = po.parcel_id
             where po.valid_to is null group by 1) h
      join public.parties a on a.id = h.party_id
     where a.deleted_at is null
  ), bills_n as (
    select jsonb_build_object(
      'total', count(*),
      'billed', coalesce(sum(i.total), 0),
      'paid_amount', coalesce(sum(i.total - i.balance), 0),
      'outstanding', coalesce(sum(i.balance) filter (where i.status in ('issued', 'partially_paid')), 0),
      'overdue', coalesce(sum(i.balance) filter (where i.status in ('issued', 'partially_paid') and i.due_date < current_date), 0),
      'paid', count(*) filter (where i.status = 'paid'),
      'part_paid', count(*) filter (where i.status = 'partially_paid'),
      'unpaid', count(*) filter (where i.status = 'issued'),
      -- Plots with money still owing: grouped first, which uses the owing-bills index (a distinct count took 7 s).
      'plots_owing', (select count(*) from (
          select o.parcel_id from public.invoices o
           where o.status in ('issued', 'partially_paid') and o.balance > 0
             and (v_all or o.district_id = any (v_dists)) and (p_district is null or o.district_id = p_district)
             and (not v_place or o.parcel_id in (select id from places))
           group by 1) w)) j
      from public.invoices i
     where i.status <> 'cancelled'
       and (v_all or i.district_id = any (v_dists)) and (p_district is null or i.district_id = p_district)
       and (not v_place or i.parcel_id in (select id from places))
  ), pays_n as (
    select jsonb_build_object(
      'total', count(*) filter (where y.status = 'completed'),
      'collected', coalesce(sum(y.amount_base) filter (where y.status = 'completed'), 0),
      'credit', coalesce(sum(y.unallocated) filter (where y.status = 'completed' and y.unallocated > 0), 0),
      'unmatched', count(*) filter (where y.status = 'unmatched'),
      'reversed', count(*) filter (where y.status = 'reversed')) j
      from public.payments y
     where (y.district_id is null and v_all and p_district is null and not v_place)
        or ((v_all or y.district_id = any (v_dists)) and (p_district is null or y.district_id = p_district)
            and (not v_place or y.parcel_id in (select id from places)))
  ), docs_n as (
    select jsonb_build_object(
      'certificates', count(*),
      'valid', count(*) filter (where d.status = 'valid' and (d.expires_at is null or d.expires_at >= current_date)),
      'expired', count(*) filter (where d.status = 'expired' or (d.status = 'valid' and d.expires_at < current_date)),
      'cancelled', count(*) filter (where d.status = 'cancelled')) j
      from public.issued_documents d
     where d.type = 'certificate'
       and (v_all or d.district_id = any (v_dists)) and (p_district is null or d.district_id = p_district)
       and (not v_place or d.parcel_id in (select id from places))
  )
  select jsonb_build_object(
    'land', (select j from land_n),
    'owners', (select j from owners_n),
    'bills', (select j from bills_n),
    'payments', (select j from pays_n),
    'certificates', (select j from docs_n),
    'work', jsonb_build_object(
      'transfers', (select count(*) from public.transfers t where t.status = 'approved'
                     and (v_all or t.district_id = any (v_dists)) and (p_district is null or t.district_id = p_district)
                     and (not v_place or t.parcel_id in (select id from places))),
      'transfers_waiting', (select count(*) from public.transfers t where t.status = 'submitted'
                     and (v_all or t.district_id = any (v_dists)) and (p_district is null or t.district_id = p_district)
                     and (not v_place or t.parcel_id in (select id from places))),
      'applications_open', (select count(*) from public.applications a where a.status not in ('draft', 'approved', 'rejected', 'cancelled')
                     and (v_all or a.district_id = any (v_dists)) and (p_district is null or a.district_id = p_district)
                     and (not v_place or a.parcel_id in (select id from places))),
      'permits', (select count(*) from public.permits m where m.status = 'approved'
                     and (v_all or m.district_id = any (v_dists)) and (p_district is null or m.district_id = p_district)
                     and (not v_place or m.parcel_id in (select id from places))),
      'disputes_open', (select count(*) from public.disputes x where x.status = 'open'
                     and (v_all or x.district_id = any (v_dists)) and (p_district is null or x.district_id = p_district)
                     and (not v_place or x.parcel_id in (select id from places))),
      'surveys_open', (select count(*) from public.surveys s where s.status in ('assigned', 'in_progress', 'submitted', 'overlap_review', 'returned')
                     and (v_all or s.district_id = any (v_dists)) and (p_district is null or s.district_id = p_district)
                     and (not v_place or s.parcel_id in (select id from places)))),
    -- The office is counted per district (a section or neighbourhood has no staff or desks of its own).
    'office', jsonb_build_object(
      'staff', (select count(*) from public.profiles pr where pr.kind = 'staff' and pr.status = 'active' and pr.deleted_at is null
                 and (p_district is null or exists (select 1 from public.user_districts ud where ud.user_id = pr.user_id and ud.district_id = p_district))),
      'desks', (select count(*) from public.points_of_sale ps
                 where (v_all or ps.district_id = any (v_dists)) and (p_district is null or ps.district_id = p_district)),
      'districts', (select count(*) from public.districts d where d.deleted_at is null
                     and (v_all or d.id = any (v_dists)) and (p_district is null or d.id = p_district)),
      'neighbourhoods', (select count(*) from public.neighbourhoods n where n.deleted_at is null
                     and (v_all or n.district_id = any (v_dists)) and (p_district is null or n.district_id = p_district)))
  ) into v;
  return v;
end $$;

revoke all on function public.report_overview(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_overview(uuid, uuid, uuid, uuid) to authenticated;
