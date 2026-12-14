-- Reports → Payments, View = Summary (2026-12-14, at the user's request): one line like the old LRMIS —
-- houses, service charge, tax, credit and total — for exactly the payments the Payments report would list
-- (same filters and the same rules about who sees what), but over all of them, not only the first 10,000.
-- Tax = both tax fees (property_tax and property_bill); credit = money paid beyond the bills. Read-only.

create or replace function public.report_payments_summary(
  p_from date, p_to date, p_district uuid default null, p_section uuid default null, p_sector uuid default null,
  p_neighbourhood uuid default null, p_method text default null, p_fee_type text default null, p_pos uuid default null)
returns table (houses bigint, payments bigint, service_charge numeric, tax numeric, credit numeric, total numeric)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.payments');
  if p_method is not null and p_method not in ('cash', 'evc_plus', 'edahab', 'zaad', 'mobile_money', 'bank_transfer', 'card', 'other') then
    perform private.raise_app_error('VALIDATION', 'method');
  end if;
  return query
    with pm as materialized (
      -- The same payments as report_payments (its where clause, without the 10,000 limit).
      select pm.id, pm.parcel_id, pm.amount, pm.unallocated
        from public.payments pm
        left join public.parcels p on p.id = pm.parcel_id
       where pm.received_at >= p_from and pm.received_at < p_to + 1
         and (pm.district_id is null or (v_rpt_all or pm.district_id = any (v_rpt_ds)))
         and (p_district is null or pm.district_id = p_district)
         and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
         and (case when v_rpt_desk is not null then pm.pos_id is not distinct from v_rpt_desk else p_pos is null or pm.pos_id = p_pos end)
         and (p_method is null or pm.method::text = p_method or private.collection_channel(pm.method, pm.wallet) = p_method)
         and (p_fee_type is null
              or exists (select 1 from public.payment_allocations a join public.invoices i on i.id = a.invoice_id
                           join public.fee_types ft on ft.id = i.fee_type_id
                          where a.payment_id = pm.id and ft.code = p_fee_type)
              or (p_fee_type = 'credit' and pm.unallocated > 0))
    ), al as (
      select coalesce(sum(a.amount) filter (where ft.code = 'service_charge'), 0) sc,
             coalesce(sum(a.amount) filter (where ft.code <> 'service_charge'), 0) tx
        from public.payment_allocations a
        join pm on pm.id = a.payment_id
        join public.invoices i on i.id = a.invoice_id
        join public.fee_types ft on ft.id = i.fee_type_id
    )
    select (select count(*) from (select x.parcel_id from pm x where x.parcel_id is not null group by 1) h),
           (select count(*) from pm),
           al.sc, al.tx,
           (select coalesce(sum(greatest(x.unallocated, 0)), 0) from pm x),
           (select coalesce(sum(x.amount), 0) from pm x)
      from al;
end $$;

revoke all on function public.report_payments_summary(date, date, uuid, uuid, uuid, uuid, text, text, uuid) from public, anon;
grant execute on function public.report_payments_summary(date, date, uuid, uuid, uuid, uuid, text, text, uuid) to authenticated;
