-- Reports (old-LRMIS columns, 2026-12-14, at the user's request):
--   Payments            + payer's telephone
--   Invoices            + owner name(s) and the owner's telephone
--   Parcel Registrations + account number and the owner's telephone
-- New columns go at the end; everything else is unchanged. The output changes, so each function is dropped and
-- created again (with the same grants: authenticated only). Read-only.

-- Payments ----------------------------------------------------------------------------------------------------------
drop function public.report_payments(date, date, uuid, uuid, uuid, uuid, text, text, uuid);
create function public.report_payments(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_method text DEFAULT NULL::text, p_fee_type text DEFAULT NULL::text, p_pos uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payment_id uuid, parcel_id uuid, receipt_no text, received_at timestamp with time zone, pun text, invoices text, fee_types_so text, fee_types_en text, method text, cashier text, point_of_sale text, payer text, amount numeric, status text, payer_phone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select pm.id, p.id, pm.receipt_no, pm.received_at, p.pun,
           bl.nums, bl.fee_so, bl.fee_en,
           pm.method::text, pr.full_name, case when pos.id is null then null else pos.code || ' · ' || pos.name end,
           pm.payer_name, pm.amount, pm.status::text, pm.payer_phone
      from public.payments pm
      left join public.parcels p on p.id = pm.parcel_id
      left join public.profiles pr on pr.user_id = pm.created_by
      left join public.points_of_sale pos on pos.id = pm.pos_id
      -- Bill numbers and fee names in one look-up (every bill has a fee type), not three.
      left join lateral (
        select string_agg(i.number, ', ' order by i.number) nums,
               string_agg(distinct ft.name_so, ', ') fee_so, string_agg(distinct ft.name_en, ', ') fee_en
          from public.payment_allocations a join public.invoices i on i.id = a.invoice_id
          join public.fee_types ft on ft.id = i.fee_type_id
         where a.payment_id = pm.id) bl on true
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
     order by pm.received_at desc
     limit 10000;
end;
$function$;
revoke all on function public.report_payments(date, date, uuid, uuid, uuid, uuid, text, text, uuid) from public, anon;
grant execute on function public.report_payments(date, date, uuid, uuid, uuid, uuid, text, text, uuid) to authenticated;

-- Invoices ----------------------------------------------------------------------------------------------------------
drop function public.report_invoices(date, date, uuid, uuid, uuid, uuid);
create function public.report_invoices(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(invoice_id uuid, parcel_id uuid, number text, pun text, district_so text, district_en text, fee_name_so text, fee_name_en text, period text, issue_date date, due_date date, total numeric, paid numeric, balance numeric, status text, owner text, owner_phone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.invoices');
  return query
    select i.id, p.id, i.number, p.pun, d.name_so, d.name_en, ft.name_so, ft.name_en, i.period, i.issue_date, i.due_date,
           i.total, i.paid + i.credited, i.balance, i.status::text, ow.names, ow.phone
      from public.invoices i
      join public.districts d on d.id = i.district_id
      join public.fee_types ft on ft.id = i.fee_type_id
      left join public.parcels p on p.id = i.parcel_id
      -- The land's owners today (same order as everywhere: biggest share first) and the first owner's telephone.
      left join lateral (
        select string_agg(pa.full_name, ', ' order by o.share_pct desc nulls last, pa.full_name) names,
               (array_agg(pa.phone order by o.share_pct desc nulls last, pa.full_name) filter (where pa.phone is not null))[1] phone
          from public.parcel_owners o join public.parties pa on pa.id = o.party_id
         where o.parcel_id = p.id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir')) ow on true
     where i.issue_date between p_from and p_to
       and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by i.issue_date desc, i.number desc
     limit 10000;
end;
$function$;
revoke all on function public.report_invoices(date, date, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_invoices(date, date, uuid, uuid, uuid, uuid) to authenticated;

-- Parcel Registrations ------------------------------------------------------------------------------------------------
drop function public.report_parcel_registrations(date, date, uuid, uuid, uuid, uuid, text, text);
create function public.report_parcel_registrations(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_type text DEFAULT NULL::text, p_approval text DEFAULT NULL::text)
 RETURNS TABLE(parcel_id uuid, pun text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, house_no text, area_m2 numeric, land_use text, grade_so text, grade_en text, status text, provisional boolean, owners text, registered_at timestamp with time zone, created_at timestamp with time zone, account_no text, owner_phone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.parcels');
  if coalesce(p_type, 'created') not in ('registered', 'partial', 'created')
     or coalesce(p_approval, 'all') not in ('all', 'approved', 'not_approved') then
    perform private.raise_app_error('VALIDATION', 'filter');
  end if;
  return query
    select p.id, p.pun, d.name_so, d.name_en, n.name_so, n.name_en, p.house_no, p.area_m2, p.land_use::text,
           g.name_so, g.name_en, p.status::text, p.geom_provisional,
           ow.names, p.registered_at, p.created_at, p.account_no, ow.phone
      from public.parcels p
      join public.districts d on d.id = p.district_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
      left join public.property_grades g on g.code = p.property_type
      left join lateral (
        select string_agg(pa.full_name, ', ' order by o.share_pct desc nulls last, pa.full_name) names,
               (array_agg(pa.phone order by o.share_pct desc nulls last, pa.full_name) filter (where pa.phone is not null))[1] phone
          from public.parcel_owners o join public.parties pa on pa.id = o.party_id
         where o.parcel_id = p.id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir')) ow on true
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
     order by coalesce(p.registered_at, p.created_at) desc, p.pun nulls last
     limit 20000;
end;
$function$;
revoke all on function public.report_parcel_registrations(date, date, uuid, uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.report_parcel_registrations(date, date, uuid, uuid, uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
