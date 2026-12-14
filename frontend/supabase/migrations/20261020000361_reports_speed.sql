-- Reports: same results, much faster (2026-12-14).
--
-- After the old LRMIS import (828k bills, 436k payments, 188k plots) many report pages ran past the
-- 8-second limit. Nothing a report returns has changed; each one was compared with its old version
-- (as an admin and as district staff). Where a report stops at its row limit, rows with the same
-- date or name may come back in a different order, as they already could before.
--
-- What changed:
--  * Which districts / desk the viewer may see is worked out once per report, not again for every row
--    (can_access_district, in_area and desk_ok were called once per row).
--  * collection_rows (behind the collections reports) does the same, in a one-row step that runs first.
--  * report_locations counts the land once, grouped by place, instead of once for every place.
--  * report_staff_activity counts each table once, grouped by staff member.
--  * report_certificate_status picks its 10,000 rows first, then looks up owners and money owed for those.
--  * report_payments reads each payment's bills once instead of three times.
--  * report_summary and dashboard_period count straight from the tables (dashboard: only the dates shown,
--    plus the open bills for the amount still owed).

-- A plot's latest certificate, read from the index alone.
create index if not exists issued_documents_cert_latest_idx
  on public.issued_documents (parcel_id, issued_at desc) include (id, serial, expires_at, status)
  where type = 'certificate';

-- Owing bills per plot now also carry the balance, so the amount owed is read from the index alone.
drop index if exists public.invoices_owing_parcel_idx;
create index invoices_owing_parcel_idx on public.invoices (parcel_id) include (district_id, balance)
  where status in ('issued', 'partially_paid') and balance > 0;

CREATE OR REPLACE FUNCTION private.collection_rows(p_from date, p_to date, p_basis text, p_district uuid, p_section uuid, p_sector uuid, p_neighbourhood uuid, p_pos uuid)
 RETURNS TABLE(id uuid, received_at timestamp with time zone, created_by uuid, channel text, amount numeric, verify_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- The viewer's districts and desk, worked out once (not again for every payment).
  with v as materialized (select private.viewer_sees_all_districts() a, private.viewer_district_ids() ds, private.my_desk() desk)
  select p.id, p.received_at, p.created_by, private.collection_channel(p.method, p.wallet), p.amount_base, p.verify_status
    from public.payments p
    cross join v
    left join public.parcels pa on pa.id = p.parcel_id
   where p.status <> 'reversed' and p.received_at >= p_from and p.received_at < p_to + 1
     and (p.district_id is null or (v.a or p.district_id = any (v.ds))) and (p_district is null or p.district_id = p_district)
     and ((p_section is null and p_sector is null and p_neighbourhood is null)
          or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id
                      where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood)
                        and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     and (coalesce(p_basis, 'verified') = 'all' or p.verify_status in ('verified', 'reconciled'))
     and (case when v.desk is not null then p.pos_id is not distinct from v.desk else p_pos is null or p.pos_id = p_pos end);
$function$
;
CREATE OR REPLACE FUNCTION public.dashboard_period(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_all boolean := private.viewer_sees_all_districts();
  v_dists uuid[] := private.viewer_district_ids();
  v_days int := least(greatest(coalesce(p_days, 30), 7), 365);
  v_to date := current_date;
  v_from date := current_date - (v_days - 1);
  v_pfrom date := current_date - (2 * v_days - 1);
  v_pto date := current_date - v_days;
  v_fin boolean := public.has_permission('reports.view') or public.has_permission('invoices.view') or public.has_permission('payments.view');
  v_apps boolean := public.has_permission('applications.view') or public.has_permission('reports.view');
  v_out jsonb;
begin
  if auth.uid() is null or not public.has_permission('dashboard.view') then
    perform private.raise_app_error('PERMISSION_DENIED', 'dashboard');
  end if;
  v_out := jsonb_build_object('days', v_days, 'from', v_from, 'to', v_to, 'prev_from', v_pfrom, 'prev_to', v_pto);
  if v_apps then
    v_out := v_out || jsonb_build_object(
      'applications', (select jsonb_build_object(
          'cur', count(*) filter (where submitted_at::date between v_from and v_to),
          'prev', count(*) filter (where submitted_at::date between v_pfrom and v_pto))
        from public.applications where (v_all or district_id = any (v_dists))),
      'weekday', (select coalesce(jsonb_agg(coalesce(x.n, 0) order by d), '[]'::jsonb)
        from generate_series(1, 7) d
        left join (select extract(isodow from submitted_at)::int dw, count(*) n from public.applications
                    where submitted_at::date between v_from and v_to and (v_all or district_id = any (v_dists)) group by 1) x on x.dw = d),
      'recent', (select coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb) from (
          select a.id, a.number, a.status, a.created_at,
                 (select d.name_en from public.districts d where d.id = a.district_id) as district_en,
                 (select d.name_so from public.districts d where d.id = a.district_id) as district_so,
                 (select string_agg(pa.full_name, ', ') from public.application_parties ap join public.parties pa on pa.id = ap.party_id
                   where ap.application_id = a.id and ap.role in ('owner', 'co_owner')) as owners
            from public.applications a where (v_all or a.district_id = any (v_dists))
           order by a.created_at desc limit 6) r));
  end if;
  if public.has_permission('parcels.view') or public.has_permission('reports.view') then
    v_out := v_out || jsonb_build_object('registered', (select jsonb_build_object(
        'cur', count(*) filter (where registered_at::date between v_from and v_to),
        'prev', count(*) filter (where registered_at::date between v_pfrom and v_pto),
        'total', count(*) filter (where status in ('registered', 'disputed')))
      from public.parcels where deleted_at is null and (v_all or district_id = any (v_dists))));
  end if;
  if public.has_permission('owners.view') or public.has_permission('reports.view') then
    v_out := v_out || jsonb_build_object('owners', (select jsonb_build_object(
        'cur', count(*) filter (where created_at::date between v_from and v_to),
        'prev', count(*) filter (where created_at::date between v_pfrom and v_pto),
        'total', count(*))
      from public.parties where deleted_at is null and (district_id is null or (v_all or district_id = any (v_dists)))));
  end if;
  if v_fin then
    v_out := v_out || jsonb_build_object(
      'collected', (select jsonb_build_object(
          'cur', coalesce(sum(amount_base) filter (where received_at::date between v_from and v_to), 0),
          'prev', coalesce(sum(amount_base) filter (where received_at::date between v_pfrom and v_pto), 0))
        from public.payments where status = 'completed' and received_at >= v_pfrom and received_at < v_to + 1
                                   and (district_id is null or (v_all or district_id = any (v_dists)))),
      'billed', (select jsonb_build_object(
          'cur', coalesce(sum(total) filter (where issue_date between v_from and v_to), 0),
          'prev', coalesce(sum(total) filter (where issue_date between v_pfrom and v_pto), 0),
          'paid_cur', coalesce(sum(paid + credited) filter (where issue_date between v_from and v_to), 0))
        from public.invoices where status <> 'cancelled' and issue_date between v_pfrom and v_to and (v_all or district_id = any (v_dists)))
        || jsonb_build_object('outstanding', (select coalesce(sum(balance), 0)
        from public.invoices where status in ('issued', 'partially_paid') and (v_all or district_id = any (v_dists)))),
      'series', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'collected', coalesce(c.amount, 0), 'billed', coalesce(b.amount, 0)) order by d), '[]'::jsonb)
        from generate_series(v_from, v_to, interval '1 day') d
        left join (select received_at::date dd, sum(amount_base) amount from public.payments
                    where status = 'completed' and received_at::date between v_from and v_to
                      and (district_id is null or (v_all or district_id = any (v_dists))) group by 1) c on c.dd = d::date
        left join (select issue_date dd, sum(total) amount from public.invoices
                    where status <> 'cancelled' and issue_date between v_from and v_to and (v_all or district_id = any (v_dists)) group by 1) b on b.dd = d::date),
      'by_fee', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name_en', name_en, 'name_so', name_so, 'amount', amount) order by amount desc), '[]'::jsonb) from (
          select f.code, f.name_en, f.name_so, sum(al.amount) amount
            from public.payment_allocations al
            join public.payments p on p.id = al.payment_id and p.status = 'completed' and p.received_at::date between v_from and v_to
            join public.invoices i on i.id = al.invoice_id
            join public.fee_types f on f.id = i.fee_type_id
           where (v_all or i.district_id = any (v_dists))
           group by 1, 2, 3) x),
      'districts', (select coalesce(jsonb_agg(jsonb_build_object('name_en', name_en, 'name_so', name_so, 'amount', amount) order by amount desc), '[]'::jsonb) from (
          select d.name_en, d.name_so, sum(p.amount_base) amount
            from public.payments p join public.districts d on d.id = p.district_id
           where p.status = 'completed' and p.received_at::date between v_from and v_to and (v_all or p.district_id = any (v_dists))
           group by 1, 2 order by 3 desc limit 5) x));
  end if;
  return v_out;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_accounts(p_from date, p_to date)
 RETURNS TABLE(code text, name_so text, name_en text, type text, debit numeric, credit numeric, net numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
  v_all boolean := private.user_has_all_districts(auth.uid());
begin
  perform private.assert_report(p_from, p_to);
  return query
    select a.code, a.name_so, a.name_en, a.type::text, coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0),
           case when a.type::text in ('income', 'liability', 'equity') then coalesce(sum(l.credit - l.debit), 0) else coalesce(sum(l.debit - l.credit), 0) end
      from public.gl_accounts a
      left join public.journal_lines l on l.account = a.code
        and exists (select 1 from public.journal_entries e where e.id = l.entry_id and e.entry_date between p_from and p_to)
        and (case when l.district_id is null then v_all else (v_rpt_all or l.district_id = any (v_rpt_ds)) end)
     group by a.code, a.name_so, a.name_en, a.type
     order by case a.type::text when 'income' then 1 when 'expense' then 2 when 'asset' then 3 else 4 end, a.code;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_arrears(p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(district_id uuid, district_so text, district_en text, invoices bigint, not_due numeric, d1_30 numeric, d31_90 numeric, d91_180 numeric, d180 numeric, total numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.arrears');
  return query
    select d.id, d.name_so, d.name_en, count(*),
           coalesce(sum(i.balance) filter (where i.due_date >= current_date), 0),
           coalesce(sum(i.balance) filter (where current_date - i.due_date between 1 and 30), 0),
           coalesce(sum(i.balance) filter (where current_date - i.due_date between 31 and 90), 0),
           coalesce(sum(i.balance) filter (where current_date - i.due_date between 91 and 180), 0),
           coalesce(sum(i.balance) filter (where current_date - i.due_date > 180), 0),
           sum(i.balance)
      from public.invoices i join public.districts d on d.id = i.district_id
      left join public.parcels pa on pa.id = i.parcel_id
     where i.status in ('issued', 'partially_paid') and i.balance > 0
       and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     group by d.id, d.name_so, d.name_en
     order by sum(i.balance) desc;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_billing(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(month text, district_id uuid, district_so text, district_en text, fee_type text, fee_name_so text, fee_name_en text, invoices bigint, billed numeric, collected numeric, credited numeric, outstanding numeric)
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
  perform private.assert_permission('reports.billing');
  return query
    select to_char(i.issue_date, 'YYYY-MM'), d.id, d.name_so, d.name_en, ft.code, ft.name_so, ft.name_en,
           count(*), sum(i.total), sum(i.paid), sum(i.credited), sum(i.balance)
      from public.invoices i
      join public.districts d on d.id = i.district_id
      join public.fee_types ft on ft.id = i.fee_type_id
      left join public.parcels pa on pa.id = i.parcel_id
     where i.status <> 'cancelled' and i.issue_date between p_from and p_to
       and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     group by 1, d.id, d.name_so, d.name_en, ft.code, ft.name_so, ft.name_en, ft.sort
     order by 1, d.name_en, ft.sort;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_cashier_shortages(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid)
 RETURNS TABLE(reconciliation_id uuid, number text, business_date date, cashier_id uuid, cashier text, recorded numeric, actual numeric, cash numeric, evc_plus numeric, edahab numeric, zaad numeric, bank_transfer numeric, card numeric, other numeric, difference numeric, shortage numeric, excess numeric, status text, prepared_by text, approved_by text, decided_at timestamp with time zone)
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
  perform private.assert_permission('reports.shortages');
  return query
    select c.id, c.number, c.business_date, c.cashier_id, pr.full_name, c.recorded, c.actual,
           coalesce(sum(l.difference) filter (where l.channel = 'cash'), 0), coalesce(sum(l.difference) filter (where l.channel = 'evc_plus'), 0),
           coalesce(sum(l.difference) filter (where l.channel = 'edahab'), 0), coalesce(sum(l.difference) filter (where l.channel = 'zaad'), 0),
           coalesce(sum(l.difference) filter (where l.channel = 'bank_transfer'), 0), coalesce(sum(l.difference) filter (where l.channel = 'card'), 0),
           coalesce(sum(l.difference) filter (where l.channel = 'other'), 0),
           c.difference, coalesce(sum(l.shortage), 0), coalesce(sum(l.excess), 0), c.status, pp.full_name,
           case when c.status = 'approved' then dp.full_name end, c.decided_at
      from public.cashier_reconciliations c
      left join public.cashier_reconciliation_lines l on l.reconciliation_id = c.id
      left join public.profiles pr on pr.user_id = c.cashier_id
      left join public.profiles pp on pp.user_id = c.prepared_by
      left join public.profiles dp on dp.user_id = c.decided_by
     where c.status <> 'rejected' and c.business_date between p_from and p_to
       and (c.district_id is null or (v_rpt_all or c.district_id = any (v_rpt_ds))) and (p_district is null or c.district_id = p_district)
     group by c.id, pr.full_name, pp.full_name, dp.full_name
     order by c.business_date desc, pr.full_name;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_cashiers(p_from date, p_to date)
 RETURNS TABLE(cashier_id uuid, cashier_name text, shifts bigint, payments bigint, amount numeric, difference numeric)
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
  perform private.assert_permission('reports.cashiers');
  return query
    select s.cashier_id, pr.full_name, count(distinct s.id),
           (select count(*) from public.payments p where p.shift_id = any (array_agg(s.id)) and p.status = 'completed'),
           (select coalesce(sum(p.amount_base), 0) from public.payments p where p.shift_id = any (array_agg(s.id)) and p.status = 'completed'),
           coalesce(sum(s.difference), 0)
      from public.cashier_shifts s join public.profiles pr on pr.user_id = s.cashier_id
     where s.opened_at >= p_from and s.opened_at < p_to + 1 and (s.district_id is null or (v_rpt_all or s.district_id = any (v_rpt_ds)))
     group by s.cashier_id, pr.full_name
     order by 5 desc;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_certificate_status(p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(parcel_id uuid, pun text, owner text, phone text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, serial text, issued_at timestamp with time zone, expires_at date, cert_status text, owing numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.certificate_status');
  -- The 10,000 rows shown are picked first (same order as always); owners, phone and money owed
  -- are then looked up for those rows only, not for every registered plot.
  return query
    with b as materialized (
      select p.id b_id, p.pun b_pun, p.district_id b_district, p.neighbourhood_id b_nbhd,
             c.id c_id, c.serial c_serial, c.issued_at c_issued, c.expires_at c_expires, c.status c_status,
             (c.id is not null and c.status = 'valid' and (c.expires_at is null or c.expires_at >= current_date)) b_ok
        from public.parcels p
        join public.districts d on d.id = p.district_id
        left join lateral (
          select doc.id, doc.serial, doc.issued_at, doc.expires_at, doc.status
            from public.issued_documents doc
           where doc.parcel_id = p.id and doc.type = 'certificate'
           order by doc.issued_at desc limit 1) c on true
       where p.status in ('registered', 'disputed') and p.deleted_at is null and p.parent_id is null
         and (v_rpt_all or p.district_id = any (v_rpt_ds))
         and (p_district is null or p.district_id = p_district)
         and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       order by 10, p.pun
       limit 10000)
    select b.b_id, b.b_pun,
           (select string_agg(op.full_name, ', ' order by o.share_pct desc nulls last, op.full_name)
              from public.parcel_owners o join public.parties op on op.id = o.party_id
             where o.parcel_id = b.b_id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir')),
           (select op.phone from public.parcel_owners o join public.parties op on op.id = o.party_id
             where o.parcel_id = b.b_id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir') and op.phone is not null
             order by o.share_pct desc nulls last limit 1),
           d.name_so, d.name_en, n.name_so, n.name_en, b.c_serial, b.c_issued, b.c_expires,
           case when b.c_id is null then 'none'
                when b.c_status = 'valid' and (b.c_expires is null or b.c_expires >= current_date) then 'valid'
                when b.c_status = 'cancelled' then 'cancelled'
                else 'expired' end,
           coalesce((select sum(i.balance) from public.invoices i
                      where i.parcel_id = b.b_id and i.status in ('issued', 'partially_paid') and i.balance > 0), 0)
      from b
      join public.districts d on d.id = b.b_district
      left join public.neighbourhoods n on n.id = b.b_nbhd
     order by b.b_ok, b.b_pun;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_certificates(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(document_id uuid, parcel_id uuid, serial text, type text, pun text, owner text, district_so text, district_en text, issued_at timestamp with time zone, issued_by text, status text)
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
  perform private.assert_permission('reports.certificates');
  return query
    select doc.id, p.id, doc.serial, doc.type::text, p.pun,
           coalesce(pa.full_name, (select string_agg(op.full_name, ', ' order by o.share_pct desc nulls last, op.full_name)
                                     from public.parcel_owners o join public.parties op on op.id = o.party_id
                                    where o.parcel_id = doc.parcel_id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir'))),
           d.name_so, d.name_en, doc.issued_at, pr.full_name, doc.status::text
      from public.issued_documents doc
      left join public.parcels p on p.id = doc.parcel_id
      left join public.parties pa on pa.id = doc.party_id
      left join public.districts d on d.id = doc.district_id
      left join public.profiles pr on pr.user_id = doc.issued_by
     where doc.issued_at >= p_from and doc.issued_at < p_to + 1
       and (doc.district_id is null or (v_rpt_all or doc.district_id = any (v_rpt_ds)))
       and (p_district is null or doc.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by doc.issued_at desc
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_collection(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(district_id uuid, district_so text, district_en text, invoices bigint, billed numeric, collected numeric, credited numeric, outstanding numeric, rate numeric)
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
  perform private.assert_permission('reports.collection');
  return query
    select d.id, d.name_so, d.name_en, count(*), sum(i.total), sum(i.paid), sum(i.credited), sum(i.balance),
           case when sum(i.total) > 0 then round(100 * sum(i.paid + i.credited) / sum(i.total), 1) else 0 end
      from public.invoices i join public.districts d on d.id = i.district_id
      left join public.parcels pa on pa.id = i.parcel_id
     where i.status <> 'cancelled' and i.issue_date between p_from and p_to and (v_rpt_all or i.district_id = any (v_rpt_ds))
       and (p_district is null or i.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     group by d.id, d.name_so, d.name_en
     order by d.name_en;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_collections(p_from date, p_to date, p_by text DEFAULT 'day'::text, p_basis text DEFAULT 'verified'::text, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_pos uuid DEFAULT NULL::uuid)
 RETURNS TABLE(period date, period_end date, payments bigint, cash numeric, evc_plus numeric, edahab numeric, zaad numeric, bank_transfer numeric, card numeric, other numeric, total numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.collections');
  perform private.assert_basis(p_basis, p_by);
  return query
    with r as (select date_trunc(coalesce(p_by, 'day'), x.received_at)::date pd, x.* from private.collection_rows(p_from, p_to, p_basis, p_district, p_section, p_sector, p_neighbourhood, p_pos) x)
    select r.pd,
           least(case coalesce(p_by, 'day') when 'day' then r.pd when 'week' then r.pd + 6 else (r.pd + interval '1 month' - interval '1 day')::date end, p_to),
           count(*),
           coalesce(sum(r.amount) filter (where r.channel = 'cash'), 0), coalesce(sum(r.amount) filter (where r.channel = 'evc_plus'), 0),
           coalesce(sum(r.amount) filter (where r.channel = 'edahab'), 0), coalesce(sum(r.amount) filter (where r.channel = 'zaad'), 0),
           coalesce(sum(r.amount) filter (where r.channel = 'bank_transfer'), 0), coalesce(sum(r.amount) filter (where r.channel = 'card'), 0),
           coalesce(sum(r.amount) filter (where r.channel = 'other'), 0), sum(r.amount)
      from r group by r.pd order by r.pd;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_collections_cashier(p_from date, p_to date, p_basis text DEFAULT 'verified'::text, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_pos uuid DEFAULT NULL::uuid)
 RETURNS TABLE(cashier_id uuid, cashier text, payments bigint, cash numeric, evc_plus numeric, edahab numeric, zaad numeric, bank_transfer numeric, card numeric, other numeric, total numeric, unchecked numeric, days bigint, reconciled_days bigint, shortage numeric, excess numeric)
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
  perform private.assert_permission('reports.collections_cashier');
  perform private.assert_basis(p_basis);
  return query
    with r as (select * from private.collection_rows(p_from, p_to, p_basis, p_district, p_section, p_sector, p_neighbourhood, p_pos)),
    al as (select * from private.collection_rows(p_from, p_to, 'all', p_district, p_section, p_sector, p_neighbourhood, p_pos)),
    rec as (
      select c.cashier_id, count(*) filter (where c.status = 'approved') n,
             coalesce(sum(l.sh), 0) sh, coalesce(sum(l.ex), 0) ex
        from public.cashier_reconciliations c
        left join lateral (select sum(cl.shortage) sh, sum(cl.excess) ex from public.cashier_reconciliation_lines cl where cl.reconciliation_id = c.id) l on true
       where c.status <> 'rejected' and c.business_date between p_from and p_to
         and (c.district_id is null or (v_rpt_all or c.district_id = any (v_rpt_ds))) and (p_district is null or c.district_id = p_district)
       group by c.cashier_id
    ), who as (select distinct al.created_by from al)
    select w.created_by, coalesce(pr.full_name, 'Online'),
           (select count(*) from r where r.created_by is not distinct from w.created_by),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by and r.channel = 'cash'),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by and r.channel = 'evc_plus'),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by and r.channel = 'edahab'),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by and r.channel = 'zaad'),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by and r.channel = 'bank_transfer'),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by and r.channel = 'card'),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by and r.channel = 'other'),
           (select coalesce(sum(r.amount), 0) from r where r.created_by is not distinct from w.created_by),
           (select coalesce(sum(al.amount), 0) from al where al.created_by is not distinct from w.created_by and al.verify_status in ('pending', 'disputed')),
           (select count(distinct (al.received_at at time zone 'UTC')::date) from al where al.created_by is not distinct from w.created_by),
           coalesce(rec.n, 0), coalesce(rec.sh, 0), coalesce(rec.ex, 0)
      from who w
      left join public.profiles pr on pr.user_id = w.created_by
      left join rec on rec.cashier_id = w.created_by
     order by 2;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_collections_compare(p_from date, p_to date, p_basis text DEFAULT 'verified'::text, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_pos uuid DEFAULT NULL::uuid)
 RETURNS TABLE(channel text, current_amount numeric, previous_amount numeric, current_count bigint, previous_count bigint, previous_from date, previous_to date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_days int := p_to - p_from + 1;
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_basis(p_basis);
  return query
    with ch(c, sort) as (values ('cash', 1), ('evc_plus', 2), ('edahab', 3), ('zaad', 4), ('bank_transfer', 5), ('card', 6), ('other', 7)),
    cur as (select x.channel, sum(x.amount) a, count(*) n from private.collection_rows(p_from, p_to, p_basis, p_district, p_section, p_sector, p_neighbourhood, p_pos) x group by 1),
    prev as (select x.channel, sum(x.amount) a, count(*) n from private.collection_rows(p_from - v_days, p_from - 1, p_basis, p_district, p_section, p_sector, p_neighbourhood, p_pos) x group by 1)
    select ch.c, coalesce(cur.a, 0), coalesce(prev.a, 0), coalesce(cur.n, 0), coalesce(prev.n, 0), p_from - v_days, p_from - 1
      from ch left join cur on cur.channel = ch.c left join prev on prev.channel = ch.c
     order by ch.sort;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_collections_status(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_pos uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
  v jsonb;
begin
  perform private.assert_report(p_from, p_to);
  select jsonb_build_object(
           'pending', jsonb_build_object('n', count(*) filter (where x.verify_status = 'pending'), 'amount', coalesce(sum(x.amount) filter (where x.verify_status = 'pending'), 0)),
           'verified', jsonb_build_object('n', count(*) filter (where x.verify_status = 'verified'), 'amount', coalesce(sum(x.amount) filter (where x.verify_status = 'verified'), 0)),
           'reconciled', jsonb_build_object('n', count(*) filter (where x.verify_status = 'reconciled'), 'amount', coalesce(sum(x.amount) filter (where x.verify_status = 'reconciled'), 0)),
           'disputed', jsonb_build_object('n', count(*) filter (where x.verify_status = 'disputed'), 'amount', coalesce(sum(x.amount) filter (where x.verify_status = 'disputed'), 0)))
    into v
    from private.collection_rows(p_from, p_to, 'all', p_district, p_section, p_sector, p_neighbourhood, p_pos) x;
  return v || (
    select jsonb_build_object(
             'approved', count(*) filter (where c.status = 'approved'),
             'waiting', count(*) filter (where c.status = 'submitted'),
             'approvers', coalesce(string_agg(distinct dp.full_name, ', ') filter (where c.status = 'approved'), ''),
             'last_approved_at', max(c.decided_at) filter (where c.status = 'approved'))
      from public.cashier_reconciliations c
      left join public.profiles dp on dp.user_id = c.decided_by
     where c.business_date between p_from and p_to and c.status <> 'rejected'
       and (c.district_id is null or (v_rpt_all or c.district_id = any (v_rpt_ds))) and (p_district is null or c.district_id = p_district));
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_demolished(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(demolition_id uuid, parcel_id uuid, number text, pun text, house_no text, owners text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, demolition_date date, reason text, status text, rebuilt boolean)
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
  perform private.assert_permission('reports.demolished');
  return query
    select dm.id, dm.parcel_id, dm.number, dm.pun, dm.house_no, dm.owner_names, d.name_so, d.name_en,
           n.name_so, n.name_en, coalesce(dm.demolition_date, dm.requested_at::date), dm.reason, dm.status,
           dm.rebuilt_at is not null
      from public.demolitions dm
      join public.districts d on d.id = dm.district_id
      left join public.neighbourhoods n on n.id = dm.neighbourhood_id
     where coalesce(dm.demolition_date, dm.requested_at::date) between p_from and p_to
       and (v_rpt_all or dm.district_id = any (v_rpt_ds))
       and (p_district is null or dm.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = dm.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by coalesce(dm.demolition_date, dm.requested_at::date) desc
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_disputes(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(dispute_id uuid, parcel_id uuid, number text, pun text, kind text, claimant text, court_case_no text, district_so text, district_en text, opened_at timestamp with time zone, resolved_at timestamp with time zone, days_open integer, status text, resolution text)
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
  return query
    select x.id, p.id, x.number, p.pun, x.kind::text, x.claimant_name, x.court_case_no, d.name_so, d.name_en,
           x.opened_at, x.resolved_at, (coalesce(x.resolved_at, now())::date - x.opened_at::date)::int,
           x.status::text, x.resolution
      from public.disputes x
      join public.districts d on d.id = x.district_id
      left join public.parcels p on p.id = x.parcel_id
     where ((x.opened_at >= p_from and x.opened_at < p_to + 1) or x.status = 'open')
       and (v_rpt_all or x.district_id = any (v_rpt_ds))
       and (p_district is null or x.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by x.status = 'open' desc, x.opened_at desc
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_documents(p_type text, p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(document_id uuid, parcel_id uuid, serial text, pun text, account_no text, owner text, phone text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, issued_at timestamp with time zone, issued_by text, print_count integer, printed_at timestamp with time zone, reprint boolean, fee_due numeric, status text)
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
  if p_type not in ('certificate', 'id_card') then
    perform private.raise_app_error('VALIDATION', 'type');
  end if;
  perform private.assert_permission(case p_type when 'certificate' then 'reports.certificates' else 'reports.certificate_status' end);
  return query
    select doc.id, p.id, doc.serial, p.pun, p.account_no,
           coalesce(pa.full_name, (select string_agg(op.full_name, ', ' order by o.share_pct desc nulls last, op.full_name)
                                     from public.parcel_owners o join public.parties op on op.id = o.party_id
                                    where o.parcel_id = doc.parcel_id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir'))),
           pa.phone, d.name_so, d.name_en, n.name_so, n.name_en, doc.issued_at, pr.full_name,
           coalesce(doc.print_count, 0),
           (select max(j.printed_at) from public.print_jobs j where j.document_id = doc.id),
           doc.replaces_id is not null,
           coalesce((select i.balance from public.invoices i where i.id = doc.print_fee_invoice_id and i.status <> 'cancelled'), 0),
           doc.status::text
      from public.issued_documents doc
      left join public.parcels p on p.id = doc.parcel_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
      left join public.parties pa on pa.id = doc.party_id
      left join public.districts d on d.id = doc.district_id
      left join public.profiles pr on pr.user_id = doc.issued_by
     where doc.type::text = p_type
       and doc.issued_at >= p_from and doc.issued_at < p_to + 1
       and (doc.district_id is null or (v_rpt_all or doc.district_id = any (v_rpt_ds)))
       and (p_district is null or doc.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by doc.issued_at desc
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_find_owners(p_q text)
 RETURNS TABLE(party_id uuid, full_name text, phone text, lands bigint, district_so text, district_en text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
  q text := nullif(btrim(coalesce(p_q, '')), '');
  digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.owners');
  if q is null or length(q) < 3 then return; end if;
  return query
    select pa.id, pa.full_name, pa.phone,
           (select count(*) from public.parcel_owners po join public.parcels p on p.id = po.parcel_id
             where po.party_id = pa.id and po.valid_to is null and p.deleted_at is null),
           d.name_so, d.name_en
      from public.parties pa
      left join public.districts d on d.id = pa.district_id
     where pa.deleted_at is null
       and (pa.full_name ilike '%' || q || '%'
            or (length(digits) >= 5 and regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') like '%' || digits || '%')
            or pa.id_number = q)
       and exists (select 1 from public.parcel_owners po join public.parcels p on p.id = po.parcel_id
                    where po.party_id = pa.id and p.deleted_at is null and (v_rpt_all or p.district_id = any (v_rpt_ds)))
     order by pa.full_name
     limit 20;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_income_expense(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid)
 RETURNS TABLE(month text, income numeric, expenses numeric, cash_in numeric, cash_out numeric, net numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
  v_all boolean := private.user_has_all_districts(auth.uid());
begin
  perform private.assert_report(p_from, p_to);
  return query
    with lines as (
      select to_char(e.entry_date, 'YYYY-MM') m, l.account, l.debit, l.credit
        from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
       where e.entry_date between p_from and p_to
         and (case when l.district_id is null then v_all else (v_rpt_all or l.district_id = any (v_rpt_ds)) end)
         and (p_district is null or l.district_id = p_district)
    ), months as (
      select to_char(m, 'YYYY-MM') m from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m
    )
    select months.m,
           coalesce(sum(l.credit - l.debit) filter (where l.account like '4%'), 0),
           coalesce(sum(l.debit - l.credit) filter (where l.account like '5%'), 0),
           coalesce(sum(l.debit) filter (where l.account like '11%'), 0),
           coalesce(sum(l.credit) filter (where l.account like '11%'), 0),
           coalesce(sum(l.debit) filter (where l.account like '11%'), 0) - coalesce(sum(l.credit) filter (where l.account like '11%'), 0)
      from months left join lines l on l.m = months.m
     group by months.m
     order by 1;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_invoices(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(invoice_id uuid, parcel_id uuid, number text, pun text, district_so text, district_en text, fee_name_so text, fee_name_en text, period text, issue_date date, due_date date, total numeric, paid numeric, balance numeric, status text)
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
           i.total, i.paid + i.credited, i.balance, i.status::text
      from public.invoices i
      join public.districts d on d.id = i.district_id
      join public.fee_types ft on ft.id = i.fee_type_id
      left join public.parcels p on p.id = i.parcel_id
     where i.issue_date between p_from and p_to
       and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by i.issue_date desc, i.number desc
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_locations(p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(level text, code text, name_so text, name_en text, district_so text, district_en text, parcels bigint, registered bigint, partial bigint, has_boundary boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.locations');
  -- The land is counted once, grouped by district / section / sector / neighbourhood,
  -- instead of going through all the land again for every place.
  return query
    with pc as materialized (
      select p.district_id, p.neighbourhood_id, n.sector_id, k.section_id,
             (p.status = 'registered') is_reg, (p.status in ('draft', 'surveyed', 'verified')) is_part
        from public.parcels p
        left join public.neighbourhoods n on n.id = p.neighbourhood_id
        left join public.sectors k on k.id = n.sector_id
       where p.deleted_at is null and p.status <> 'archived'
    ), agg as (
      select 0 a_lvl, pc.district_id a_id, count(*) a_total, count(*) filter (where pc.is_reg) a_reg, count(*) filter (where pc.is_part) a_part from pc group by pc.district_id
      union all
      select 1, pc.section_id, count(*), count(*) filter (where pc.is_reg), count(*) filter (where pc.is_part) from pc where pc.section_id is not null group by pc.section_id
      union all
      select 2, pc.sector_id, count(*), count(*) filter (where pc.is_reg), count(*) filter (where pc.is_part) from pc where pc.sector_id is not null group by pc.sector_id
      union all
      select 3, pc.neighbourhood_id, count(*), count(*) filter (where pc.is_reg), count(*) filter (where pc.is_part) from pc where pc.neighbourhood_id is not null group by pc.neighbourhood_id
    ), loc as (
      select 0 lvl, 'district' l_level, d.id l_id, d.code l_code, d.name_so l_so, d.name_en l_en, d.id l_district, d.has_geom l_geom,
             d.code sort_key, null::uuid l_section, null::uuid l_sector, null::uuid l_nbhd
        from public.districts d where d.deleted_at is null
      union all
      select 1, 'section', s.id, s.code, s.name_so, s.name_en, s.district_id, s.has_geom, d.code || '/' || s.code, s.id, null, null
        from public.sections s join public.districts d on d.id = s.district_id where s.deleted_at is null
      union all
      select 2, 'sector', k.id, k.code, k.name_so, k.name_en, k.district_id, k.has_geom, d.code || '/' || s.code || '/' || k.code, s.id, k.id, null
        from public.sectors k join public.sections s on s.id = k.section_id join public.districts d on d.id = k.district_id
       where k.deleted_at is null
      union all
      select 3, 'neighbourhood', n.id, n.code, n.name_so, n.name_en, n.district_id, n.has_geom,
             d.code || '/' || s.code || '/' || k.code || '/' || n.code, s.id, k.id, n.id
        from public.neighbourhoods n join public.sectors k on k.id = n.sector_id join public.sections s on s.id = k.section_id
        join public.districts d on d.id = n.district_id
       where n.deleted_at is null
    )
    select l.l_level, l.l_code, l.l_so, l.l_en, d.name_so, d.name_en,
           coalesce(a.a_total, 0), coalesce(a.a_reg, 0), coalesce(a.a_part, 0), coalesce(l.l_geom, false)
      from loc l
      join public.districts d on d.id = l.l_district
      left join agg a on a.a_lvl = l.lvl and a.a_id = l.l_id
     where (v_rpt_all or l.l_district = any (v_rpt_ds)) and (p_district is null or l.l_district = p_district)
       and (p_section is null or l.l_section = p_section)
       and (p_sector is null or l.l_sector = p_sector)
       and (p_neighbourhood is null or l.l_nbhd = p_neighbourhood)
     order by l.sort_key
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_messages(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid)
 RETURNS TABLE(template_code text, channel text, total bigint, sent bigint, waiting bigint, failed bigint, cancelled bigint, rate numeric)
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
  perform private.assert_permission('reports.messages');
  return query
    select coalesce(m.template_code, 'other'), m.channel::text, count(*),
           count(*) filter (where m.status = 'sent'),
           count(*) filter (where m.status in ('queued', 'sending')),
           count(*) filter (where m.status = 'failed'),
           count(*) filter (where m.status = 'cancelled'),
           round(count(*) filter (where m.status = 'sent') * 100.0 / nullif(count(*) filter (where m.status <> 'cancelled'), 0), 1)
      from public.messages m
     where m.created_at >= p_from and m.created_at < p_to + 1
       and (m.district_id is null or (v_rpt_all or m.district_id = any (v_rpt_ds)))
       and (p_district is null or m.district_id = p_district)
     group by 1, 2
     order by count(*) desc;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_owner_statement(p_party uuid, p_from date, p_to date)
 RETURNS TABLE(at date, parcel_id uuid, pun text, kind text, number text, detail_so text, detail_en text, charged numeric, paid numeric, doc_id uuid)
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
  perform private.assert_permission('reports.owners');
  return query
    with lands as (
      select distinct p.id, p.pun from public.parcel_owners po join public.parcels p on p.id = po.parcel_id
       where po.party_id = p_party and po.valid_to is null and p.deleted_at is null
         and (v_rpt_all or p.district_id = any (v_rpt_ds))
    )
    select * from (
      select i.issue_date, l.id, l.pun, 'bill'::text, i.number, f.name_so || coalesce(' ' || i.period, ''),
             f.name_en || coalesce(' ' || i.period, ''), i.total, 0::numeric, i.id
        from lands l join public.invoices i on i.parcel_id = l.id join public.fee_types f on f.id = i.fee_type_id
       where i.status <> 'cancelled' and i.issue_date between p_from and p_to
      union all
      select (pm.received_at at time zone 'Africa/Mogadishu')::date, l.id, l.pun, 'payment'::text, pm.receipt_no,
             pm.method::text, pm.method::text, 0::numeric, pm.amount, pm.id
        from lands l join public.payments pm on pm.parcel_id = l.id
       where pm.status = 'completed'
         and pm.received_at >= p_from and pm.received_at < p_to + 1
    ) x (at, parcel_id, pun, kind, number, detail_so, detail_en, charged, paid, doc_id)
    order by x.at, x.kind, x.number
    limit 5000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_owners(p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(party_id uuid, parcel_id uuid, owner text, phone text, id_type text, id_number text, role text, share_pct numeric, pun text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, area_m2 numeric, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.owners');
  return query
    select pa.id, p.id, pa.full_name, pa.phone, pa.id_type::text, pa.id_number, o.role::text, o.share_pct, p.pun,
           d.name_so, d.name_en, n.name_so, n.name_en, p.area_m2, p.status::text
      from public.parcel_owners o
      join public.parties pa on pa.id = o.party_id and pa.deleted_at is null
      join public.parcels p on p.id = o.parcel_id and p.deleted_at is null
      join public.districts d on d.id = p.district_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
     where o.valid_to is null and o.role <> 'agent'
       and (v_rpt_all or p.district_id = any (v_rpt_ds)) and (p_district is null or p.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by pa.full_name, p.pun nulls last
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_parcel_card(p_account text)
 RETURNS TABLE(parcel_id uuid, pun text, account_no text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, house_no text, area_m2 numeric, land_use text, property_type text, status text, registered_at timestamp with time zone, created_at timestamp with time zone, owners text, phones text, certificate text, id_card text, billed numeric, paid numeric, owing numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.parcels');
  return query
    select p.id, p.pun, p.account_no, d.name_so, d.name_en, n.name_so, n.name_en, p.house_no, p.area_m2,
           p.land_use::text, p.property_type::text, p.status::text, p.registered_at, p.created_at,
           (select string_agg(pa.full_name, ', ' order by po.share_pct desc nulls last, pa.full_name)
              from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = p.id and po.valid_to is null and po.role in ('owner', 'co_owner', 'heir')),
           (select string_agg(distinct pa.phone, ', ')
              from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = p.id and po.valid_to is null and po.role in ('owner', 'co_owner', 'heir')),
           (select doc.serial from public.issued_documents doc
             where doc.parcel_id = p.id and doc.type = 'certificate' and doc.status = 'valid'
             order by doc.issued_at desc limit 1),
           (select doc.serial from public.issued_documents doc
             where doc.parcel_id = p.id and doc.type = 'id_card' and doc.status = 'valid'
             order by doc.issued_at desc limit 1),
           coalesce((select sum(i.total) from public.invoices i where i.parcel_id = p.id and i.status <> 'cancelled'), 0),
           coalesce((select sum(i.paid) from public.invoices i where i.parcel_id = p.id and i.status <> 'cancelled'), 0),
           coalesce((select sum(i.balance) from public.invoices i where i.parcel_id = p.id and i.status <> 'cancelled'), 0)
      from public.parcels p
      join public.districts d on d.id = p.district_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
     where p.deleted_at is null and (v_rpt_all or p.district_id = any (v_rpt_ds))
       and (upper(p.account_no) = upper(btrim(p_account)) or upper(p.pun) = upper(btrim(p_account)))
     order by p.created_at
     limit 1;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_parcel_registrations(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_type text DEFAULT NULL::text, p_approval text DEFAULT NULL::text)
 RETURNS TABLE(parcel_id uuid, pun text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, house_no text, area_m2 numeric, land_use text, grade_so text, grade_en text, status text, provisional boolean, owners text, registered_at timestamp with time zone, created_at timestamp with time zone)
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
           (select string_agg(pa.full_name, ', ' order by o.share_pct desc nulls last, pa.full_name)
              from public.parcel_owners o join public.parties pa on pa.id = o.party_id
             where o.parcel_id = p.id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir')),
           p.registered_at, p.created_at
      from public.parcels p
      join public.districts d on d.id = p.district_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
      left join public.property_grades g on g.code = p.property_type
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
$function$
;
CREATE OR REPLACE FUNCTION public.report_parcel_statement(p_pun text)
 RETURNS TABLE(at date, parcel_id uuid, pun text, kind text, number text, detail_so text, detail_en text, charged numeric, paid numeric, doc_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
  v_parcel uuid;
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.parcels');
  select p.id into v_parcel from public.parcels p
   where p.deleted_at is null and (v_rpt_all or p.district_id = any (v_rpt_ds))
     and (upper(p.pun) = upper(btrim(p_pun)) or upper(p.account_no) = upper(btrim(p_pun)))
   order by p.created_at limit 1;
  if v_parcel is null then return; end if;
  return query
    select * from (
      select i.issue_date, p.id, p.pun, 'bill'::text, i.number, f.name_so || coalesce(' ' || i.period, ''),
             f.name_en || coalesce(' ' || i.period, ''), i.total, 0::numeric, i.id
        from public.parcels p join public.invoices i on i.parcel_id = p.id join public.fee_types f on f.id = i.fee_type_id
       where p.id = v_parcel and i.status <> 'cancelled'
      union all
      select (pm.received_at at time zone 'Africa/Mogadishu')::date, p.id, p.pun, 'payment'::text, pm.receipt_no,
             pm.method::text, pm.method::text, 0::numeric, pm.amount, pm.id
        from public.parcels p join public.payments pm on pm.parcel_id = p.id
       where p.id = v_parcel and pm.status = 'completed'
    ) x (at, parcel_id, pun, kind, number, detail_so, detail_en, charged, paid, doc_id)
    order by x.at, x.kind, x.number
    limit 5000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_parcels(p_district uuid DEFAULT NULL::uuid, p_kind text DEFAULT 'all'::text, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(parcel_id uuid, pun text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text, house_no text, area_m2 numeric, land_use text, grade_so text, grade_en text, status text, provisional boolean, owners text, registered_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.parcels');
  if coalesce(p_kind, 'all') not in ('all', 'registered', 'partial') then
    perform private.raise_app_error('VALIDATION', 'kind');
  end if;
  return query
    select p.id, p.pun, d.name_so, d.name_en, n.name_so, n.name_en, p.house_no, p.area_m2, p.land_use::text,
           g.name_so, g.name_en, p.status::text, p.geom_provisional,
           (select string_agg(pa.full_name, ', ' order by o.share_pct desc nulls last, pa.full_name)
              from public.parcel_owners o join public.parties pa on pa.id = o.party_id
             where o.parcel_id = p.id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir')),
           p.registered_at, p.created_at
      from public.parcels p
      join public.districts d on d.id = p.district_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
      left join public.property_grades g on g.code = p.property_type
     where p.deleted_at is null and p.status <> 'archived'
       and (v_rpt_all or p.district_id = any (v_rpt_ds)) and (p_district is null or p.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       and case coalesce(p_kind, 'all')
             when 'registered' then p.status = 'registered'
             when 'partial' then p.status in ('draft', 'surveyed', 'verified')
             else true end
     order by d.name_en, p.pun nulls last, p.created_at
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_payment_types(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_basis text DEFAULT 'verified'::text)
 RETURNS TABLE(fee_type text, fee_name_so text, fee_name_en text, payments bigint, cash numeric, evc_plus numeric, edahab numeric, zaad numeric, bank_transfer numeric, card numeric, other numeric, total numeric)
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
  perform private.assert_permission('reports.payment_types');
  perform private.assert_basis(p_basis);
  return query
    with paid as (
      select ft.code, ft.name_so, ft.name_en, ft.sort, p.id payment_id, private.collection_channel(p.method, p.wallet) channel, a.amount
        from public.payment_allocations a
        join public.payments p on p.id = a.payment_id and p.status = 'completed'
        join public.invoices i on i.id = a.invoice_id
        join public.fee_types ft on ft.id = i.fee_type_id
        left join public.parcels pa on pa.id = i.parcel_id
       where p.received_at >= p_from and p.received_at < p_to + 1
         and (coalesce(p_basis, 'verified') = 'all' or p.verify_status in ('verified', 'reconciled'))
         and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
         and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
      union all
      select 'credit', 'Lacag aan la qoondeyn', 'Unallocated credit', 10000, p.id, private.collection_channel(p.method, p.wallet), p.unallocated
        from public.payments p
        left join public.parcels pa on pa.id = p.parcel_id
       where p.status = 'completed' and p.unallocated > 0 and p.received_at >= p_from and p.received_at < p_to + 1
         and (coalesce(p_basis, 'verified') = 'all' or p.verify_status in ('verified', 'reconciled'))
         and (p.district_id is null or (v_rpt_all or p.district_id = any (v_rpt_ds))) and (p_district is null or p.district_id = p_district)
         and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
    )
    select x.code, x.name_so, x.name_en, count(distinct x.payment_id),
           coalesce(sum(x.amount) filter (where x.channel = 'cash'), 0), coalesce(sum(x.amount) filter (where x.channel = 'evc_plus'), 0),
           coalesce(sum(x.amount) filter (where x.channel = 'edahab'), 0), coalesce(sum(x.amount) filter (where x.channel = 'zaad'), 0),
           coalesce(sum(x.amount) filter (where x.channel = 'bank_transfer'), 0), coalesce(sum(x.amount) filter (where x.channel = 'card'), 0),
           coalesce(sum(x.amount) filter (where x.channel = 'other'), 0), sum(x.amount)
      from paid x
     group by x.code, x.name_so, x.name_en, x.sort
     order by x.sort, x.code;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_payments(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_method text DEFAULT NULL::text, p_fee_type text DEFAULT NULL::text, p_pos uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payment_id uuid, parcel_id uuid, receipt_no text, received_at timestamp with time zone, pun text, invoices text, fee_types_so text, fee_types_en text, method text, cashier text, point_of_sale text, payer text, amount numeric, status text)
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
           pm.payer_name, pm.amount, pm.status::text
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
$function$
;
CREATE OR REPLACE FUNCTION public.report_permits(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(permit_id uuid, parcel_id uuid, number text, pun text, kind text, applicant text, phone text, floors integer, area_m2 numeric, district_so text, district_en text, requested_at timestamp with time zone, decided_at timestamp with time zone, decided_by text, status text, valid_until date)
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
  return query
    select pm.id, p.id, pm.number, p.pun, pm.kind::text, pm.applicant_name, pm.applicant_phone, pm.floors, pm.area_m2,
           d.name_so, d.name_en, pm.requested_at, pm.decided_at, pr.full_name, pm.status::text, pm.valid_until
      from public.permits pm
      join public.districts d on d.id = pm.district_id
      left join public.parcels p on p.id = pm.parcel_id
      left join public.profiles pr on pr.user_id = pm.decided_by
     where coalesce(pm.decided_at, pm.requested_at) >= p_from and coalesce(pm.decided_at, pm.requested_at) < p_to + 1
       and (v_rpt_all or pm.district_id = any (v_rpt_ds))
       and (p_district is null or pm.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by pm.requested_at desc
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_registrations(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(month text, registered bigint, houses bigint, buildings bigint, flats bigint, area_m2 numeric, billed numeric, waiting bigint, registered_total bigint)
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
  perform private.assert_permission('reports.registrations');
  return query
    with scope as (
      select p.id, p.parent_id, p.layout, p.status, p.area_m2, p.registered_at, p.created_at
        from public.parcels p
       where p.deleted_at is null and (v_rpt_all or p.district_id = any (v_rpt_ds))
         and (p_district is null or p.district_id = p_district)
         and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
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
$function$
;
CREATE OR REPLACE FUNCTION public.report_revenue(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_check_status text DEFAULT NULL::text, p_bill_status text DEFAULT NULL::text)
 RETURNS TABLE(month text, fee_type text, fee_name_so text, fee_name_en text, amount numeric, payments bigint)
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
  perform private.assert_permission('reports.revenue');
  return query
    select to_char(date_trunc('month', p.received_at), 'YYYY-MM'), ft.code, ft.name_so, ft.name_en, sum(a.amount)::numeric, count(distinct p.id)
      from public.payment_allocations a
      join public.payments p on p.id = a.payment_id and p.status = 'completed'
      join public.invoices i on i.id = a.invoice_id
      join public.fee_types ft on ft.id = i.fee_type_id
      left join public.parcels pa on pa.id = i.parcel_id
     where p.received_at >= p_from and p.received_at < p_to + 1
       and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       and (p_check_status is null or p.verify_status = p_check_status)
       and (p_bill_status is null or i.status::text = p_bill_status)
     group by 1, 2, 3, 4
    union all
    select to_char(date_trunc('month', p.received_at), 'YYYY-MM'), 'credit', 'Lacag aan la qoondeyn', 'Unallocated credit', sum(p.unallocated)::numeric, count(*)
      from public.payments p
      left join public.parcels pa on pa.id = p.parcel_id
     where p.status = 'completed' and p.unallocated > 0 and p.received_at >= p_from and p.received_at < p_to + 1
       and (p.district_id is null or (v_rpt_all or p.district_id = any (v_rpt_ds))) and (p_district is null or p.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       and (p_check_status is null or p.verify_status = p_check_status)
       and p_bill_status is null
     group by 1
     order by 1, 2;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_revenue_detail(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_check_status text DEFAULT NULL::text, p_bill_status text DEFAULT NULL::text)
 RETURNS TABLE(received_at timestamp with time zone, receipt_no text, pun text, payer text, fee_type text, fee_name_so text, fee_name_en text, invoice_number text, bill_status text, check_status text, channel text, amount numeric)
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
  perform private.assert_permission('reports.revenue');
  return query
    select p.received_at, p.receipt_no, pa.pun, p.payer_name, ft.code, ft.name_so, ft.name_en, i.number, i.status::text, p.verify_status,
           private.collection_channel(p.method, p.wallet), a.amount::numeric
      from public.payment_allocations a
      join public.payments p on p.id = a.payment_id and p.status = 'completed'
      join public.invoices i on i.id = a.invoice_id
      join public.fee_types ft on ft.id = i.fee_type_id
      left join public.parcels pa on pa.id = i.parcel_id
     where p.received_at >= p_from and p.received_at < p_to + 1
       and (v_rpt_all or i.district_id = any (v_rpt_ds)) and (p_district is null or i.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       and (p_check_status is null or p.verify_status = p_check_status)
       and (p_bill_status is null or i.status::text = p_bill_status)
    union all
    select p.received_at, p.receipt_no, pa.pun, p.payer_name, 'credit', 'Lacag aan la qoondeyn', 'Unallocated credit', null, null, p.verify_status,
           private.collection_channel(p.method, p.wallet), p.unallocated::numeric
      from public.payments p
      left join public.parcels pa on pa.id = p.parcel_id
     where p.status = 'completed' and p.unallocated > 0 and p.received_at >= p_from and p.received_at < p_to + 1
       and (p.district_id is null or (v_rpt_all or p.district_id = any (v_rpt_ds))) and (p_district is null or p.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       and (p_check_status is null or p.verify_status = p_check_status)
       and p_bill_status is null
     order by 1 desc, 2;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_staff_activity(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid)
 RETURNS TABLE(user_id uuid, staff text, role text, parcels_added bigint, parcels_registered bigint, payments bigint, payments_amount numeric, certificates bigint, decisions bigint, changes bigint, last_active timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.staff_activity');
  if not public.has_permission('audit.view') then
    perform private.raise_app_error('PERMISSION_DENIED', 'audit.view');
  end if;
  -- Each table is gone through once and counted per staff member, instead of once for every staff member.
  return query
    with s as (
      select pr.user_id s_id, pr.full_name s_name,
             (select string_agg(distinct r.name_en, ', ') from public.user_roles ur join public.roles r on r.id = ur.role_id
               where ur.user_id = pr.user_id) as role_names
        from public.profiles pr
       where p_district is null
          or exists (select 1 from public.user_districts ud where ud.user_id = pr.user_id and ud.district_id = p_district)
    ), pa as (
      select p.created_by u, count(*) c from public.parcels p
       where p.created_at >= p_from and p.created_at < p_to + 1
         and (v_rpt_all or p.district_id = any (v_rpt_ds)) and (p_district is null or p.district_id = p_district)
       group by 1
    ), pr2 as (
      select p.registered_by u, count(*) c from public.parcels p
       where p.registered_at >= p_from and p.registered_at < p_to + 1
         and (v_rpt_all or p.district_id = any (v_rpt_ds)) and (p_district is null or p.district_id = p_district)
       group by 1
    ), py as (
      select y.created_by u, count(*) c, sum(y.amount_base) amt from public.payments y
       where y.received_at >= p_from and y.received_at < p_to + 1
         and y.reversed_at is null and (v_rpt_all or y.district_id = any (v_rpt_ds)) and (p_district is null or y.district_id = p_district)
       group by 1
    ), dc as (
      select doc.issued_by u, count(*) c from public.issued_documents doc
       where doc.issued_at >= p_from and doc.issued_at < p_to + 1
         and (doc.district_id is null or (v_rpt_all or doc.district_id = any (v_rpt_ds))) and (p_district is null or doc.district_id = p_district)
       group by 1
    ), tr as (
      select t.decided_by u, count(*) c from public.transfers t
       where t.decided_at >= p_from and t.decided_at < p_to + 1
         and (v_rpt_all or t.district_id = any (v_rpt_ds)) and (p_district is null or t.district_id = p_district)
       group by 1
    ), pm as (
      select m.decided_by u, count(*) c from public.permits m
       where m.decided_at >= p_from and m.decided_at < p_to + 1
         and (v_rpt_all or m.district_id = any (v_rpt_ds)) and (p_district is null or m.district_id = p_district)
       group by 1
    ), x as (
      select s.s_id, s.s_name, s.role_names,
             coalesce(pa.c, 0) added, coalesce(pr2.c, 0) reg, coalesce(py.c, 0) pays, coalesce(py.amt, 0) pay_amt,
             coalesce(dc.c, 0) certs, coalesce(tr.c, 0) + coalesce(pm.c, 0) dec,
             (select count(*) from public.audit_log a where a.actor_id = s.s_id and a.at >= p_from and a.at < p_to + 1) as chg,
             (select max(a.at) from public.audit_log a where a.actor_id = s.s_id and a.at < p_to + 1) as last_at
        from s
        left join pa on pa.u = s.s_id
        left join pr2 on pr2.u = s.s_id
        left join py on py.u = s.s_id
        left join dc on dc.u = s.s_id
        left join tr on tr.u = s.s_id
        left join pm on pm.u = s.s_id
    )
    select x.s_id, x.s_name, x.role_names, x.added, x.reg, x.pays, x.pay_amt, x.certs, x.dec, x.chg, x.last_at
      from x
     where x.added + x.reg + x.pays + x.certs + x.dec + x.chg > 0
     order by x.chg desc, x.s_name
     limit 1000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_summary(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_all boolean := private.viewer_sees_all_districts();
  v_dists uuid[] := private.viewer_district_ids();
  v_end timestamptz := (p_to + 1)::timestamptz;
  v_place boolean := coalesce(p_section, p_sector, p_neighbourhood) is not null;
  v jsonb;
begin
  perform private.assert_report(p_from, p_to);
  with places as (
    -- Land inside the chosen section / sector / neighbourhood (only worked out when one is chosen).
    select p.id from public.parcels p
      join public.neighbourhoods n on n.id = p.neighbourhood_id
      join public.sectors s on s.id = n.sector_id
     where v_place
       and (p_neighbourhood is null or n.id = p_neighbourhood)
       and (p_sector is null or s.id = p_sector)
       and (p_section is null or s.section_id = p_section)
  ), land as not materialized (
    select p.* from public.parcels p
     where p.deleted_at is null and p.layout = 'house'
       and (v_all or p.district_id = any (v_dists)) and (p_district is null or p.district_id = p_district)
       and (not v_place or p.id in (select id from places))
  ), bills as not materialized (
    select i.* from public.invoices i
     where i.status <> 'cancelled'
       and (v_all or i.district_id = any (v_dists)) and (p_district is null or i.district_id = p_district)
       and (not v_place or i.parcel_id in (select id from places))
  ), pays as not materialized (
    select y.* from public.payments y
     where y.status = 'completed' and y.received_at >= p_from and y.received_at < v_end
       and ((y.district_id is null and v_all and p_district is null and not v_place)
            or ((v_all or y.district_id = any (v_dists)) and (p_district is null or y.district_id = p_district)
                and (not v_place or y.parcel_id in (select id from places))))
  ), holders as (
    select po.party_id
      from public.parcel_owners po join land p on p.id = po.parcel_id
     where po.valid_to is null
     group by 1
  )
  select jsonb_build_object(
    'land_registered', (select count(*) from land where status in ('registered', 'disputed') and building_state = 'standing'),
    'land_registered_new', (select count(*) from land where status in ('registered', 'disputed') and registered_at >= p_from and registered_at < v_end),
    'land_partial', (select count(*) from land where status in ('draft', 'surveyed', 'verified')),
    'land_demolished', (select count(*) from land where building_state = 'demolished'),
    'land_to_check', (select count(*) from land where site_check_status = 'pending'),
    'owners', (select count(*) from holders h join public.parties a on a.id = h.party_id where a.deleted_at is null),
    'owners_new', (select count(*) from holders h join public.parties a on a.id = h.party_id
                    where a.deleted_at is null and a.created_at >= p_from and a.created_at < v_end),
    'bills_issued', (select count(*) from bills where issue_date between p_from and p_to),
    'billed', (select coalesce(sum(total), 0) from bills where issue_date between p_from and p_to),
    'bills_paid', (select count(*) from bills where issue_date between p_from and p_to and status = 'paid'),
    'outstanding', (select coalesce(sum(balance), 0) from bills where status in ('issued', 'partially_paid')),
    'overdue', (select coalesce(sum(balance), 0) from bills where status in ('issued', 'partially_paid') and due_date < current_date),
    'payments', (select count(*) from pays),
    'collected', (select coalesce(sum(amount_base), 0) from pays),
    'certificates', (select count(*) from public.issued_documents d
                      where d.type = 'certificate' and d.issued_at >= p_from and d.issued_at < v_end
                        and (v_all or d.district_id = any (v_dists)) and (p_district is null or d.district_id = p_district)
                        and (not v_place or d.parcel_id in (select id from places))),
    'transfers', (select count(*) from public.transfers t
                   where t.status = 'approved' and t.decided_at >= p_from and t.decided_at < v_end
                     and (v_all or t.district_id = any (v_dists)) and (p_district is null or t.district_id = p_district)
                     and (not v_place or t.parcel_id in (select id from places)))
  ) into v;
  return v;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_survey_zones(p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(zone_id uuid, code text, name_so text, name_en text, district_so text, district_en text, surveyor text, target integer, recorded bigint, partial bigint, registered bigint, pct numeric, owners_waiting bigint, assigned_at timestamp with time zone, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rpt_all boolean := private.viewer_sees_all_districts();
  v_rpt_ds uuid[] := private.viewer_district_ids();
  v_rpt_desk uuid := private.my_desk();
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.survey_zones');
  return query
    select q.id, q.code, q.name_so, q.name_en, q.dso, q.den, q.full_name, q.tgt, q.rec, q.part, q.reg,
           round(least(100, q.rec * 100.0 / nullif(q.tgt, 0)), 1),
           (select count(*) from public.parties pa
             where pa.deleted_at is null and pa.created_by = q.surveyor_id and pa.created_at >= q.assigned
               and (pa.district_id is null or pa.district_id = q.district_id)
               and not exists (select 1 from public.parcel_owners po where po.party_id = pa.id)
               and not exists (select 1 from public.application_parties ap where ap.party_id = pa.id)),
           q.assigned, q.st
      from (
        select z.id, n.code, n.name_so, n.name_en, d.name_so as dso, d.name_en as den, sp.full_name, z.target as tgt,
               (select count(*) from public.parcels p where p.neighbourhood_id = n.id and p.parent_id is null and p.deleted_at is null and p.status <> 'archived') as rec,
               (select count(*) from public.parcels p where p.neighbourhood_id = n.id and p.parent_id is null and p.deleted_at is null and p.status in ('draft', 'surveyed', 'verified')),
               (select count(*) from public.parcels p where p.neighbourhood_id = n.id and p.parent_id is null and p.deleted_at is null and p.status in ('registered', 'disputed')),
               z.surveyor_id, z.district_id, z.assigned_at as assigned, z.status as st
          from public.survey_zones z
          join public.neighbourhoods n on n.id = z.neighbourhood_id
          join public.districts d on d.id = z.district_id
          left join public.profiles sp on sp.user_id = z.surveyor_id
         where (v_rpt_all or z.district_id = any (v_rpt_ds))
           and (p_district is null or z.district_id = p_district)
           and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = n.id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
      ) q (id, code, name_so, name_en, dso, den, full_name, tgt, rec, part, reg, surveyor_id, district_id, assigned, st)
     order by q.st = 'open' desc, q.assigned desc
     limit 1000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_transfers(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(transfer_id uuid, parcel_id uuid, number text, pun text, kind text, from_owners text, to_owners text, declared_value numeric, district_so text, district_en text, created_at timestamp with time zone, decided_at timestamp with time zone, decided_by text, status text, duty_balance numeric)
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
  perform private.assert_permission('reports.transfers');
  return query
    select t.id, p.id, t.number, p.pun, t.kind::text,
           (select string_agg(o ->> 'full_name', ', ') from jsonb_array_elements(coalesce(t.from_owners, '[]'::jsonb)) o),
           (select string_agg(o ->> 'full_name', ', ') from jsonb_array_elements(coalesce(t.to_owners, '[]'::jsonb)) o),
           t.declared_value, d.name_so, d.name_en, t.created_at, t.decided_at, pr.full_name, t.status::text,
           (select i.balance from public.invoices i where i.id = t.duty_invoice_id)
      from public.transfers t
      join public.districts d on d.id = t.district_id
      left join public.parcels p on p.id = t.parcel_id
      left join public.profiles pr on pr.user_id = t.decided_by
     where coalesce(t.decided_at, t.submitted_at, t.created_at) >= p_from
       and coalesce(t.decided_at, t.submitted_at, t.created_at) < p_to + 1
       and (v_rpt_all or t.district_id = any (v_rpt_ds))
       and (p_district is null or t.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = p.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
     order by t.created_at desc
     limit 10000;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.report_unreconciled(p_from date, p_to date, p_district uuid DEFAULT NULL::uuid, p_section uuid DEFAULT NULL::uuid, p_sector uuid DEFAULT NULL::uuid, p_neighbourhood uuid DEFAULT NULL::uuid, p_pos uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payment_id uuid, parcel_id uuid, receipt_no text, received_at timestamp with time zone, cashier text, channel text, reference text, pun text, amount numeric, verify_status text, age_days integer, dispute_reason text)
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
  perform private.assert_permission('reports.unreconciled');
  return query
    select p.id, pa.id, p.receipt_no, p.received_at, coalesce(pr.full_name, 'Online'), private.collection_channel(p.method, p.wallet),
           coalesce(p.reference, p.provider_ref), pa.pun, p.amount_base, p.verify_status, (current_date - p.received_at::date)::int, p.dispute_reason
      from public.payments p
      left join public.parcels pa on pa.id = p.parcel_id
      left join public.profiles pr on pr.user_id = p.created_by
     where p.status <> 'reversed' and p.verify_status <> 'reconciled' and p.received_at >= p_from and p.received_at < p_to + 1
       and (p.district_id is null or (v_rpt_all or p.district_id = any (v_rpt_ds))) and (p_district is null or p.district_id = p_district)
       and ((p_section is null and p_sector is null and p_neighbourhood is null) or exists (select 1 from public.neighbourhoods n_ia join public.sectors k_ia on k_ia.id = n_ia.sector_id where n_ia.id = pa.neighbourhood_id and (p_neighbourhood is null or n_ia.id = p_neighbourhood) and (p_sector is null or k_ia.id = p_sector) and (p_section is null or k_ia.section_id = p_section)))
       and (case when v_rpt_desk is not null then p.pos_id is not distinct from v_rpt_desk else p_pos is null or p.pos_id = p_pos end)
     order by p.received_at
     limit 10000;
end;
$function$
;
