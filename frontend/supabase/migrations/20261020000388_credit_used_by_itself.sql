-- A land's credit (money paid over, 0336) is used by the system, with no staff step (user decision, 19 Dec 2026).
-- New tax bills already take it when they are made. This covers credit and open bills that stand side by side: credit made
-- while an older bill is open, a payment reversed, and land brought from the old system. Tax bills only (as 0336),
-- the oldest first. No message is sent and no new money is counted: it only moves from "held for the owner" to the bill.
create or replace function private.land_use_credit(p_parcel uuid)
returns numeric language plpgsql security definer set search_path = '' as $$
declare
  i record; p record;
  v_left numeric; v_take numeric; v_bill numeric; v_total numeric := 0;
begin
  for i in
    select v.id, v.number from public.invoices v join public.fee_types f on f.id = v.fee_type_id
     where v.parcel_id = p_parcel and v.status in ('issued', 'partially_paid') and v.balance > 0
       and f.code in ('property_bill', 'property_tax')
     order by v.due_date, v.issue_date, v.number
     for update of v
  loop
    v_bill := 0;
    for p in
      select id, unallocated, receipt_no, district_id from public.payments
       where parcel_id = p_parcel and status = 'completed' and unallocated > 0
       order by received_at, id
       for update
    loop
      select balance into v_left from public.invoices where id = i.id;
      exit when coalesce(v_left, 0) <= 0;
      v_take := private.invoice_apply_payment(i.id, least(p.unallocated, v_left));
      continue when v_take <= 0;
      perform private.plan_apply(i.id, v_take);
      insert into public.payment_allocations (payment_id, invoice_id, amount, discount) values (p.id, i.id, v_take, 0);
      update public.payments set unallocated = unallocated - v_take where id = p.id;
      perform private.post_journal(current_date, 'payment', p.id, 'Credit used on ' || i.number || ' from ' || p.receipt_no,
        jsonb_build_array(jsonb_build_object('account', '2100', 'debit', v_take, 'district_id', p.district_id),
                          jsonb_build_object('account', '1200', 'credit', v_take, 'district_id', p.district_id)));
      v_bill := v_bill + v_take;
    end loop;
    exit when v_bill = 0;
    perform private.parcel_event(p_parcel, 'credit_applied', null, jsonb_build_object('invoice', i.number, 'amount', v_bill));
    v_total := v_total + v_bill;
  end loop;
  return v_total;
end;
$$;
revoke all on function private.land_use_credit(uuid) from public, anon, authenticated;

-- Every night, before late penalties: each land that has both credit and an open bill.
create or replace function private.credits_use_daily(p_max integer default 500)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_used numeric; v_lands int := 0; v_total numeric := 0; v_failed int := 0;
begin
  for r in
    select distinct y.parcel_id from public.payments y
     where y.status = 'completed' and y.unallocated > 0 and y.parcel_id is not null
       and exists (select 1 from public.invoices i join public.fee_types f on f.id = i.fee_type_id
                    where i.parcel_id = y.parcel_id and i.status in ('issued', 'partially_paid') and i.balance > 0
                      and f.code in ('property_bill', 'property_tax'))
     order by y.parcel_id
     limit p_max
  loop
    -- One land that fails never stops the others.
    begin
      v_used := private.land_use_credit(r.parcel_id);
      if v_used > 0 then v_lands := v_lands + 1; v_total := v_total + v_used; end if;
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('lands', v_lands, 'used', v_total, 'failed', v_failed);
end;
$$;
revoke all on function private.credits_use_daily(integer) from public, anon, authenticated;

create index if not exists payments_credit_idx on public.payments (parcel_id) where status = 'completed' and unallocated > 0;

-- Credit made by a lower tax pays the land's older open bills at once.
do $do$
declare v text := pg_get_functiondef('private.tax_overpaid_credit(uuid)'::regprocedure); n text;
begin
  n := replace(v, '  return jsonb_build_object(''invoice'', v_bills -> 0 ->> ''invoice''', '  perform private.land_use_credit(p_parcel);
  return jsonb_build_object(''invoice'', v_bills -> 0 ->> ''invoice''');
  if n = v then raise exception 'tax_overpaid_credit not changed'; end if;
  execute n;
end $do$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- 4:30–5:25 Mogadishu time, a part at a time; late penalties run at 5:30.
    perform cron.schedule('credits-use', '30-59/5 1 * * *', 'select private.credits_use_daily()');
    perform cron.schedule('credits-use-2', '0-25/5 2 * * *', 'select private.credits_use_daily()');
  end if;
end $$;
