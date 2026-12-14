-- Reports, View = Summary (2026-12-14, at the user's request, following the old-LRMIS rebuild brief):
--   Invoices             → one line per receipt type (Service charge / Tax): bills, houses, invoiced, paid, outstanding
--   Parcel Registrations → one line per status: parcels and total area (m²)
-- Same filters and the same rules about who sees what as report_invoices / report_parcel_registrations, but over every
-- record (the lists stop at 10,000 / 20,000 lines). Cancelled bills are left out of the money. Read-only.

create or replace function public.report_invoices_summary(
  p_from date, p_to date, p_district uuid default null, p_section uuid default null, p_sector uuid default null,
  p_neighbourhood uuid default null, p_state text default null)
returns table (kind text, bills bigint, houses bigint, invoiced numeric, paid numeric, outstanding numeric)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.invoices');
  if p_state is not null and p_state not in ('paid', 'pending') then
    perform private.raise_app_error('VALIDATION', 'filter');
  end if;
  return query
    with b as materialized (
      select case when ft.code = 'service_charge' then 'service_charge' else 'tax' end k,
             i.parcel_id, i.total, i.paid + i.credited paid_amt, i.balance
        from public.invoices i
        join public.fee_types ft on ft.id = i.fee_type_id
        left join public.parcels p on p.id = i.parcel_id
       where i.issue_date between p_from and p_to
         and i.status <> 'cancelled'
         and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
         and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
         and (p_state is null
              or (p_state = 'paid' and i.status = 'paid')
              or (p_state = 'pending' and i.status in ('issued', 'partially_paid')))
    )
    select x.k, count(*), (select count(*) from (select y.parcel_id from b y where y.k = x.k and y.parcel_id is not null group by 1) h),
           coalesce(sum(x.total), 0), coalesce(sum(x.paid_amt), 0), coalesce(sum(x.balance), 0)
      from b x
     group by x.k
     order by x.k;
end $$;

revoke all on function public.report_invoices_summary(date, date, uuid, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.report_invoices_summary(date, date, uuid, uuid, uuid, uuid, text) to authenticated;

create or replace function public.report_parcel_registrations_summary(
  p_from date, p_to date, p_district uuid default null, p_section uuid default null, p_sector uuid default null,
  p_neighbourhood uuid default null, p_type text default null, p_approval text default null)
returns table (status text, parcels bigint, area numeric)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.parcels');
  if coalesce(p_type, 'created') not in ('registered', 'partial', 'created')
     or coalesce(p_approval, 'all') not in ('all', 'approved', 'not_approved') then
    perform private.raise_app_error('VALIDATION', 'filter');
  end if;
  return query
    select p.status::text, count(*), coalesce(sum(p.area_m2), 0)
      from public.parcels p
     where p.deleted_at is null and p.status <> 'archived'
       and (v_rpt_all or p.district_id = any (v_rpt_ds)) and (p_district is null or p.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       and case coalesce(p_approval, 'all')
             when 'approved' then p.status in ('verified', 'registered')
             when 'not_approved' then p.status not in ('verified', 'registered')
             else true end
       and case coalesce(p_type, 'created')
             when 'registered' then p.status = 'registered'
                                    and (p.registered_at at time zone 'Africa/Mogadishu')::date between p_from and p_to
             when 'partial' then p.status in ('draft', 'surveyed', 'verified')
                                 and (p.created_at at time zone 'Africa/Mogadishu')::date between p_from and p_to
             else (p.created_at at time zone 'Africa/Mogadishu')::date between p_from and p_to
                  or (p.status = 'registered' and (p.registered_at at time zone 'Africa/Mogadishu')::date between p_from and p_to)
           end
     group by p.status
     order by 2 desc;
end $$;

revoke all on function public.report_parcel_registrations_summary(date, date, uuid, uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.report_parcel_registrations_summary(date, date, uuid, uuid, uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
