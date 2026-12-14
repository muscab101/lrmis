-- Reports (old-LRMIS rebuild brief, 2026-12-14, at the user's request). Read-only.
--
-- 1. Collections by branch: one line per branch (point of sale) — amount invoiced, amount collected, difference.
--    A payment belongs to its point of sale, or (when it has none, as with the old LRMIS payments) to its
--    district's office. Invoiced = bills issued in the period in the branch's district (cancelled left out).
--    Same filters, basis (verified only / everything) and rules about who sees what as report_collections.
-- 2. Zone Statement: the land in one zone (neighbourhood) — owner, telephone, house number, area, status, and for the
--    period the amount invoiced and paid, with what is still owed today.

create or replace function public.report_collections_branch(
  p_from date, p_to date, p_basis text default 'verified', p_district uuid default null, p_section uuid default null,
  p_sector uuid default null, p_neighbourhood uuid default null, p_pos uuid default null)
returns table (pos_id uuid, branch text, payments bigint, invoiced numeric, collected numeric, difference numeric)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_all boolean := private.viewer_sees_all_districts();
  v_ds uuid[] := private.viewer_district_ids();
  v_desk uuid := private.my_desk();
  v_place boolean := coalesce(p_section, p_sector, p_neighbourhood) is not null;
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.collections');
  perform private.assert_basis(p_basis, 'day');
  return query
    with office as materialized (
      -- Each district's own office (its cashier point of sale).
      select distinct on (ps.district_id) ps.district_id, ps.id
        from public.points_of_sale ps
       where ps.kind = 'cashier' and ps.district_id is not null
       order by ps.district_id, ps.code
    ), places as materialized (
      select p.id from public.parcels p
        join public.neighbourhoods n on n.id = p.neighbourhood_id
        join public.sectors s on s.id = n.sector_id
       where v_place
         and (p_neighbourhood is null or n.id = p_neighbourhood)
         and (p_sector is null or s.id = p_sector)
         and (p_section is null or s.section_id = p_section)
    ), got as (
      select coalesce(y.pos_id, o.id) b, count(*) n, sum(y.amount_base) amt
        from public.payments y
        left join office o on o.district_id = y.district_id
       where y.status <> 'reversed' and y.received_at >= p_from and y.received_at < p_to + 1
         and (y.district_id is null or (v_all or y.district_id = any (v_ds))) and (p_district is null or y.district_id = p_district)
         and (not v_place or y.parcel_id in (select id from places))
         and (coalesce(p_basis, 'verified') = 'all' or y.verify_status in ('verified', 'reconciled'))
       group by 1
    ), billed as (
      select o.id b, sum(i.total) amt
        from public.invoices i
        join office o on o.district_id = i.district_id
       where i.issue_date between p_from and p_to and i.status <> 'cancelled'
         and (v_all or i.district_id = any (v_ds)) and (p_district is null or i.district_id = p_district)
         and (not v_place or i.parcel_id in (select id from places))
       group by 1
    )
    select ps.id, ps.code || ' · ' || ps.name, coalesce(g.n, 0), coalesce(bl.amt, 0), coalesce(g.amt, 0),
           coalesce(bl.amt, 0) - coalesce(g.amt, 0)
      from got g
      full join billed bl on bl.b = g.b
      left join public.points_of_sale ps on ps.id = coalesce(g.b, bl.b)
     where (case when v_desk is not null then coalesce(g.b, bl.b) is not distinct from v_desk
                 else p_pos is null or coalesce(g.b, bl.b) = p_pos end)
     order by ps.code nulls last;
end $$;

revoke all on function public.report_collections_branch(date, date, text, uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_collections_branch(date, date, text, uuid, uuid, uuid, uuid, uuid) to authenticated;

create or replace function public.report_zone_statement(
  p_from date, p_to date, p_district uuid default null, p_section uuid default null, p_sector uuid default null,
  p_neighbourhood uuid default null)
returns table (parcel_id uuid, pun text, account_no text, owner text, owner_phone text, neighbourhood_so text,
               neighbourhood_en text, house_no text, area_m2 numeric, status text, invoiced numeric, paid numeric,
               balance numeric)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_all boolean := private.viewer_sees_all_districts();
  v_ds uuid[] := private.viewer_district_ids();
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.parcels');
  -- A statement is for one zone.
  if p_neighbourhood is null then
    perform private.raise_app_error('VALIDATION', 'zone');
  end if;
  return query
    with land as materialized (
      select p.id, p.pun, p.account_no, p.house_no, p.area_m2, p.status, n.name_so, n.name_en
        from public.parcels p
        join public.neighbourhoods n on n.id = p.neighbourhood_id
       where p.neighbourhood_id = p_neighbourhood
         and p.deleted_at is null and p.status <> 'archived'
         and (v_all or p.district_id = any (v_ds)) and (p_district is null or p.district_id = p_district)
    ), bills as (
      select i.parcel_id,
             sum(i.total) filter (where i.issue_date between p_from and p_to) inv,
             sum(i.balance) filter (where i.status in ('issued', 'partially_paid')) bal
        from public.invoices i
       where i.parcel_id in (select id from land) and i.status <> 'cancelled'
       group by 1
    ), pays as (
      select y.parcel_id, sum(y.amount_base) amt
        from public.payments y
       where y.parcel_id in (select id from land) and y.status <> 'reversed'
         and y.received_at >= p_from and y.received_at < p_to + 1
       group by 1
    )
    select l.id, l.pun, l.account_no, ow.names, ow.phone, l.name_so, l.name_en, l.house_no, l.area_m2, l.status::text,
           coalesce(b.inv, 0), coalesce(y.amt, 0), coalesce(b.bal, 0)
      from land l
      left join bills b on b.parcel_id = l.id
      left join pays y on y.parcel_id = l.id
      left join lateral (
        select string_agg(pa.full_name, ', ' order by o.share_pct desc nulls last, pa.full_name) names,
               (array_agg(pa.phone order by o.share_pct desc nulls last, pa.full_name) filter (where pa.phone is not null))[1] phone
          from public.parcel_owners o join public.parties pa on pa.id = o.party_id
         where o.parcel_id = l.id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir')) ow on true
     order by l.house_no nulls last, l.pun nulls last
     limit 20000;
end $$;

revoke all on function public.report_zone_statement(date, date, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_zone_statement(date, date, uuid, uuid, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
