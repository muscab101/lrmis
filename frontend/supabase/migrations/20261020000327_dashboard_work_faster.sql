-- Dashboard failed with "canceling statement due to statement timeout" (2026-12-05): dashboard_work took 2.7–2.8 s warm
-- and about 10 s on a cold connection (limit 8 s). Two parts took most of it:
--  * "Entries this month" compared the entry date with a timestamp, so the date index was not used (1.5 s over 71,500
--    entries). Now compared with the first day of the month as a date: same rows, uses the index.
--  * Payments waiting approval, disputed and collected today checked who may see each payment one by one (about 24,000
--    payments, twice). The viewer's districts, rights and own land are now worked out once, then the same rule is applied
--    to every payment (private.can_view_payment: no district → payments.approve; a district → payments.view or
--    cashier.view and that district; or the viewer owns the land).
-- Same results: compared old and new for all 19 active staff accounts — identical. Measured (warm): admin dashboards
-- 2.9 s → 1.2 s, finance 2.1–2.5 s → 0.4–0.45 s; others unchanged.

do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('public.dashboard_work'::regproc);
  n := d;
  n := replace(n, $a$  v_month_open boolean;
$a$, $b$  v_month_open boolean;
  v_pay_null boolean;
  v_pay_view boolean;
  v_pay_districts uuid[];
  v_owned uuid[];
$b$);
  n := replace(n, $a$  if public.has_permission('payments.approve') or public.has_permission('reconciliation.view') then
$a$, $b$  if public.has_permission('payments.approve') or public.has_permission('reconciliation.view') then
    -- Who may see which payment (same rule as the payment-view check), worked out once instead of for every payment.
    v_pay_null := public.has_permission('payments.approve');
    v_pay_view := public.has_permission('payments.view') or public.has_permission('cashier.view');
    v_pay_districts := array(select x.id from public.districts x where public.can_access_district(x.id));
    v_owned := array(select po.parcel_id from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                      where po.valid_to is null and pa.id in (select private.my_party_ids()));
$b$);
  n := replace(n, 'private.can_view_payment(district_id, parcel_id)',
                  '((district_id is null and v_pay_null) or (v_pay_view and district_id = any (v_pay_districts)) or parcel_id = any (v_owned))');
  n := replace(n, $a$where entry_date >= date_trunc('month', current_date))$a$,
                  $b$where entry_date >= date_trunc('month', current_date)::date)$b$);
  if position('can_view_payment' in n) > 0
     or position('v_pay_districts := array' in n) = 0
     or position('v_owned uuid[];' in n) = 0
     or position($c$date_trunc('month', current_date)::date)$c$ in n) = 0 then
    raise exception 'dashboard_work: expected text not found';
  end if;
  execute n;
end $do$;
