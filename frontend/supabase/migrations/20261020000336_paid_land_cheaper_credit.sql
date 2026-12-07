-- Paid land whose bill goes down keeps what it paid over as credit for its next bill (owner's choice, 2026-12-07):
-- 401331528 paid 187.50 for 2026 as a Storey building with 4 upper floors, then became a Villa (46.88 for the year).
--  1. This year's paid tax bill comes down to the year's bill now (a line says so); it stays paid.
--  2. The 140.62 paid over goes back on the payments that paid it, as unused credit (on the books: 1200 → 2100, money
--     held for the owner).
--  3. A new tax bill of that land (the next year's bill, or a top-up) takes the credit by itself (2100 → 1200).
-- No money is paid back in cash. Service charges and other fees are not touched.

/** This year's tax bills all paid and the land's bill now lower: the rest becomes credit for the next bill. */
create or replace function private.tax_overpaid_credit(p_parcel uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.parcels;
  v_year int := extract(year from current_date)::int;
  v_want numeric;
  v_line text;
  v_have numeric;
  v_excess numeric;
  v_cut numeric;
  v_left numeric;
  v_take numeric;
  v_total numeric := 0;
  r public.invoices;
  a record;
  v_bills jsonb := '[]'::jsonb;
begin
  select * into v from public.parcels where id = p_parcel;
  if v.id is null or v.status = 'archived' or v.building_state <> 'standing' then
    return null;
  end if;
  select b.amount, b.line into v_want, v_line from private.tax_bill_now(p_parcel) b;
  if v_want is null then
    return null;
  end if;
  -- An open bill of the year follows the new bill itself (0281/0332): only when the year is all paid.
  if exists (select 1 from public.invoices i join public.fee_types f on f.id = i.fee_type_id
              where i.parcel_id = p_parcel and f.code in ('property_bill', 'property_tax')
                and i.status in ('issued', 'partially_paid')
                and private.invoice_bill_year(i.period, i.issue_date) = v_year) then
    return null;
  end if;
  select sum(i.total) into v_have
    from public.invoices i join public.fee_types f on f.id = i.fee_type_id
   where i.parcel_id = p_parcel and f.code in ('property_bill', 'property_tax') and i.status = 'paid'
     and private.invoice_bill_year(i.period, i.issue_date) = v_year;
  if v_have is null or v_have - v_want < 0.01 then
    return null;
  end if;
  v_excess := v_have - v_want;

  -- The newest paid bills of the year give back first.
  for r in
    select i.* from public.invoices i join public.fee_types f on f.id = i.fee_type_id
     where i.parcel_id = p_parcel and f.code in ('property_bill', 'property_tax') and i.status = 'paid'
       and private.invoice_bill_year(i.period, i.issue_date) = v_year
     order by i.issue_date desc, i.created_at desc
     for update of i
  loop
    exit when v_excess < 0.01;
    -- Only money a payment can take back (paid, not credited).
    select least(v_excess, r.paid, coalesce(sum(pa.amount), 0)) into v_cut
      from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
     where pa.invoice_id = r.id and p.status = 'completed';
    continue when v_cut < 0.01;

    insert into public.invoice_lines (invoice_id, kind, description, amount, created_by)
    values (r.id, 'tax', 'Bill now ' || v_line || ': ' || trim(to_char(v_want, 'FM9999990.00')) || ' USD for ' || v_year
            || '; ' || trim(to_char(v_cut, 'FM9999990.00')) || ' USD paid over is kept as credit for the next bill', -v_cut, auth.uid());
    update public.invoices set total = total - v_cut, paid = paid - v_cut where id = r.id;
    perform private.invoice_refresh_status(r.id);

    -- Back on the payments that paid it, the newest first, as unused credit.
    v_left := v_cut;
    for a in
      select pa.id, pa.payment_id, pa.amount from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
       where pa.invoice_id = r.id and p.status = 'completed'
       order by p.received_at desc, pa.id desc
       for update of pa
    loop
      exit when v_left <= 0;
      v_take := least(v_left, a.amount);
      if v_take >= a.amount then
        delete from public.payment_allocations where id = a.id;
      else
        update public.payment_allocations set amount = amount - v_take where id = a.id;
      end if;
      update public.payments set unallocated = unallocated + v_take where id = a.payment_id;
      v_left := v_left - v_take;
    end loop;
    perform private.post_journal(current_date, 'invoice', r.id, r.number || ' — paid over, kept as credit for the next bill',
      jsonb_build_array(jsonb_build_object('account', '1200', 'debit', v_cut, 'district_id', r.district_id),
                        jsonb_build_object('account', '2100', 'credit', v_cut, 'district_id', r.district_id)));
    perform private.parcel_event(p_parcel, 'credited', null,
      jsonb_build_object('invoice', r.number, 'amount', v_cut, 'year', v_year, 'bill_now', v_want));
    v_bills := v_bills || jsonb_build_array(jsonb_build_object('invoice', r.number, 'credit', v_cut));
    v_total := v_total + v_cut;
    v_excess := v_excess - v_cut;
  end loop;
  if v_total = 0 then
    return null;
  end if;
  return jsonb_build_object('invoice', v_bills -> 0 ->> 'invoice', 'credit', v_total, 'bills', v_bills);
end;
$$;

revoke all on function private.tax_overpaid_credit(uuid) from public, anon, authenticated;

/** A new tax bill takes the land's unused credit by itself, the oldest first (no early-payment discount on credit). */
create or replace function private.invoice_take_credit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_left numeric;
  v_take numeric;
  v_total numeric := 0;
  p record;
begin
  if new.parcel_id is null or new.status <> 'issued' or current_setting('app.migration', true) = 'on' then
    return null;
  end if;
  select code into v_code from public.fee_types where id = new.fee_type_id;
  if v_code not in ('property_bill', 'property_tax') then
    return null;
  end if;
  for p in
    select id, unallocated, receipt_no, district_id from public.payments
     where parcel_id = new.parcel_id and status = 'completed' and unallocated > 0
     order by received_at, id
     for update
  loop
    select balance into v_left from public.invoices where id = new.id;
    exit when coalesce(v_left, 0) <= 0;
    v_take := private.invoice_apply_payment(new.id, least(p.unallocated, v_left));
    continue when v_take <= 0;
    insert into public.payment_allocations (payment_id, invoice_id, amount, discount) values (p.id, new.id, v_take, 0);
    update public.payments set unallocated = unallocated - v_take where id = p.id;
    perform private.post_journal(current_date, 'payment', p.id, 'Credit used on ' || new.number || ' from ' || p.receipt_no,
      jsonb_build_array(jsonb_build_object('account', '2100', 'debit', v_take, 'district_id', p.district_id),
                        jsonb_build_object('account', '1200', 'credit', v_take, 'district_id', p.district_id)));
    v_total := v_total + v_take;
  end loop;
  if v_total > 0 then
    perform private.parcel_event(new.parcel_id, 'credit_applied', null, jsonb_build_object('invoice', new.number, 'amount', v_total));
  end if;
  return null;
end;
$$;

revoke all on function private.invoice_take_credit() from public, anon, authenticated;

drop trigger if exists take_credit on public.invoices;
create trigger take_credit after insert on public.invoices
  for each row execute function private.invoice_take_credit();

-- Re-billing (0281/0332) and upper floors: a lower bill on a paid year gives credit, as a higher one gives a top-up.
do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('private.rebill_unpaid_tax(uuid)'::regprocedure);
  n := replace(d, $a$  v_topup := private.tax_topup(p_parcel);$a$,
                  $b$  v_topup := coalesce(private.tax_topup(p_parcel), private.tax_overpaid_credit(p_parcel));$b$);
  if n = d then
    raise exception 'rebill_unpaid_tax: anchor not found';
  end if;
  execute n;

  d := pg_get_functiondef('public.parcel_set_upper_storeys(uuid,integer)'::regprocedure);
  n := replace(d, $a$      v_inv.number := private.tax_topup(p_parcel) ->> 'invoice';$a$,
                  $b$      v_inv.number := coalesce(private.tax_topup(p_parcel), private.tax_overpaid_credit(p_parcel)) ->> 'invoice';$b$);
  if n = d then
    raise exception 'parcel_set_upper_storeys: anchor not found';
  end if;
  execute n;
end;
$do$;

-- 401331528, changed from a Storey building with 4 upper floors to a Villa on 2026-12-07 after paying 187.50 for 2026:
-- its bill comes down to the Villa's 46.88 and 140.62 is kept as credit for its 2027 bill.
select private.tax_overpaid_credit(id) from public.parcels where pun = '401331528';
