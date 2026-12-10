-- Registrations report, per month (owner, 2026-12-11): land registered (a building once), how many houses, apartment
-- buildings and flats, the land's area, what was billed at registration, land saved that month and still waiting, and
-- the registered land so far. Applications (submitted, rejected, days) are left out: they are hardly used.
drop function if exists public.report_registrations(date, date, uuid, uuid, uuid, uuid);
create function public.report_registrations(p_from date, p_to date, p_district uuid default null, p_section uuid default null,
                                            p_sector uuid default null, p_neighbourhood uuid default null)
returns table (month text, registered bigint, houses bigint, buildings bigint, flats bigint, area_m2 numeric,
               billed numeric, waiting bigint, registered_total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.registrations');
  return query
    with scope as (
      select p.id, p.parent_id, p.layout, p.status, p.area_m2, p.registered_at, p.created_at
        from public.parcels p
       where p.deleted_at is null and public.can_access_district(p.district_id)
         and (p_district is null or p.district_id = p_district)
         and private.in_area(p.neighbourhood_id, p_section, p_sector, p_neighbourhood)
    ), months as (
      select to_char(m, 'YYYY-MM') m, (m + interval '1 month')::date as month_end
        from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m
    ), reg as (
      select to_char(s.registered_at, 'YYYY-MM') m,
             count(*) filter (where s.parent_id is null) n,
             count(*) filter (where s.parent_id is null and s.layout = 'house') houses,
             count(*) filter (where s.parent_id is null and s.layout = 'flats') buildings,
             count(*) filter (where s.parent_id is not null) flats,
             coalesce(sum(s.area_m2) filter (where s.parent_id is null), 0) area
        from scope s
       where s.registered_at >= p_from and s.registered_at < p_to + 1
       group by 1
    ), bill as (
      select to_char(i.issue_date, 'YYYY-MM') m, sum(i.total) amount
        from public.invoices i join scope s on s.id = i.parcel_id
       where i.note like '%registration%' and i.status <> 'cancelled'
         and i.issue_date >= p_from and i.issue_date < p_to + 1
       group by 1
    ), wait as (
      select to_char(s.created_at, 'YYYY-MM') m, count(*) n
        from scope s
       where s.parent_id is null and s.status in ('draft', 'surveyed', 'verified')
         and s.created_at >= p_from and s.created_at < p_to + 1
       group by 1
    )
    select months.m, coalesce(reg.n, 0), coalesce(reg.houses, 0), coalesce(reg.buildings, 0), coalesce(reg.flats, 0),
           round(coalesce(reg.area, 0), 0), coalesce(bill.amount, 0), coalesce(wait.n, 0),
           (select count(*) from scope s where s.parent_id is null and s.registered_at < months.month_end)
      from months left join reg using (m) left join bill using (m) left join wait using (m)
     order by 1;
end;
$$;

revoke all on function public.report_registrations(date, date, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_registrations(date, date, uuid, uuid, uuid, uuid) to authenticated, service_role;
