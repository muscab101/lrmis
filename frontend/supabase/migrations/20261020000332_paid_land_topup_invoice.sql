-- A paid land that changes its type, size or upper floors gets a new top-up invoice (owner's choice, 2026-12-07):
-- 0281 only re-billed unpaid bills, so a Villa paid for 2026 and changed to a Storey building with 4 upper floors owed
-- nothing more. Now, when this year's tax bills are all paid and the land's bill is now higher, a new invoice is issued:
--   + the land's bill for the year now (type, size, upper floors)
--   − already paid for the year on INV-… (the old paid invoice, by number)
-- so its amount due is the balance the owner still has to pay. Paid bills stay as they are; a lower bill gives no refund.
-- An open bill of the year (a first bill or an earlier top-up) is set to the year's bill less the year's other bills.

alter table public.invoices add column if not exists topup_of uuid references public.invoices (id);
comment on column public.invoices.topup_of is 'Top-up invoice: the paid invoice of the same year it adds to (0332).';
create index if not exists invoices_topup_of_idx on public.invoices (topup_of) where topup_of is not null;

-- A top-up is the second tax bill of its year on purpose: the one-bill-a-year guard lets it through.
do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('private.invoice_duplicate_guard()'::regprocedure);
  n := replace(d, $a$  if new.status = 'cancelled' or v_code not in ('property_bill', 'service_charge', 'property_tax') then$a$,
                  $b$  if new.status = 'cancelled' or new.topup_of is not null or v_code not in ('property_bill', 'service_charge', 'property_tax') then$b$);
  if n = d then
    raise exception 'invoice_duplicate_guard: anchor not found';
  end if;
  execute n;
end;
$do$;

/** The land's tax bill for a year now: amount and the line that explains it (null when it can't be billed). */
create or replace function private.tax_bill_now(p_parcel uuid)
returns table (amount numeric, line text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.parcels;
  v_grade public.property_grades;
  v_area numeric;
begin
  select * into v from public.parcels where id = p_parcel;
  if v.id is null or v.layout <> 'house' or v.property_type is null then
    return;
  end if;
  select * into v_grade from public.property_grades where code = v.property_type;
  v_grade.amount := private.grade_price_here(v_grade.id, v.neighbourhood_id, v_grade.amount);
  v_area := case when v.parent_id is not null then v.area_m2
                 else coalesce(nullif(round(v.plot_width_m * v.plot_length_m, 2), 0), v.area_m2) end;
  if coalesce(v_grade.amount, 0) <= 0 or coalesce(v_area, 0) <= 0 then
    return;
  end if;
  amount := round(v_area * v_grade.amount, 2);
  line := v_grade.name_en || ': ' || trim(to_char(v_area, 'FM9999990.##')) || ' m² × ' || trim(to_char(v_grade.amount, 'FM9999990.00')) || ' USD per m²';
  if v.parent_id is null then
    amount := amount + private.upper_storeys_amount(v.id);
    line := line || coalesce(' + ' || private.upper_storeys_line(v.id), '');
  end if;
  return next;
end;
$$;

revoke all on function private.tax_bill_now(uuid) from public, anon, authenticated;

/** This year's tax bills all paid and the land's bill now higher: a new top-up invoice for the rest. Returns it or null. */
create or replace function private.tax_topup(p_parcel uuid)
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
  v_paid_on text;
  v_last uuid;
  v_fee public.fee_types;
  v_inv public.invoices;
begin
  select * into v from public.parcels where id = p_parcel;
  if v.id is null or v.status = 'archived' or v.building_state <> 'standing' then
    return null;
  end if;
  select b.amount, b.line into v_want, v_line from private.tax_bill_now(p_parcel) b;
  if v_want is null then
    return null;
  end if;
  -- Only when this year has tax bills and none is open (an open one follows the new bill itself).
  if exists (select 1 from public.invoices i join public.fee_types f on f.id = i.fee_type_id
              where i.parcel_id = p_parcel and f.code in ('property_bill', 'property_tax')
                and i.status in ('issued', 'partially_paid')
                and private.invoice_bill_year(i.period, i.issue_date) = v_year) then
    return null;
  end if;
  select sum(i.total), string_agg(i.number || ' (' || trim(to_char(i.total, 'FM9999990.00')) || ' USD)', ', ' order by i.issue_date, i.created_at),
         (array_agg(i.id order by i.issue_date desc, i.created_at desc))[1]
    into v_have, v_paid_on, v_last
    from public.invoices i join public.fee_types f on f.id = i.fee_type_id
   where i.parcel_id = p_parcel and f.code in ('property_bill', 'property_tax') and i.status = 'paid'
     and private.invoice_bill_year(i.period, i.issue_date) = v_year;
  if v_have is null or v_want - v_have < 0.01 then
    return null;
  end if;

  select * into v_fee from public.fee_types where code = 'property_bill';
  insert into public.invoices (number, parcel_id, district_id, fee_type_id, period, issue_date, due_date, total, note, topup_of, created_by)
  values (private.invoice_number(v_year), p_parcel, v.district_id, v_fee.id,
          v_year || '-topup/' || private.next_serial('TOPUP-' || p_parcel || '-' || v_year),
          current_date, current_date + 30, v_want - v_have,
          'Top-up ' || v_year || ': the land''s bill changed after it was paid', v_last, auth.uid())
  returning * into v_inv;
  insert into public.invoice_lines (invoice_id, kind, description, amount, created_by)
  values (v_inv.id, 'tax', v_line || ' — ' || v_year || ' bill now', v_want, auth.uid()),
         (v_inv.id, 'tax', 'Already paid for ' || v_year || ' on ' || v_paid_on, -v_have, auth.uid());
  perform private.parcel_event(p_parcel, 'topup_billed', null,
    jsonb_build_object('invoice', v_inv.number, 'year', v_year, 'bill_now', v_want, 'paid_before', v_have, 'to_pay', v_want - v_have));
  return jsonb_build_object('invoice', v_inv.number, 'from', v_have, 'to', v_want, 'to_pay', v_want - v_have);
end;
$$;

revoke all on function private.tax_topup(uuid) from public, anon, authenticated;

-- 0281's re-bill: an open bill is set to the year's bill less the year's other bills (so a top-up never doubles),
-- and paid land gets its top-up.
create or replace function private.rebill_unpaid_tax(p_parcel uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.parcels;
  v_want numeric;
  v_line text;
  v_others numeric;
  v_to numeric;
  v_topup jsonb;
  r public.invoices;
  v_done jsonb := '[]'::jsonb;
begin
  select * into v from public.parcels where id = p_parcel;
  if v.id is null then
    return v_done;
  end if;
  select b.amount, b.line into v_want, v_line from private.tax_bill_now(p_parcel) b;
  if v_want is null then
    return v_done;
  end if;

  if v.status in ('draft', 'surveyed', 'verified') and not exists (
       select 1 from public.invoices i join public.fee_types f on f.id = i.fee_type_id
        where i.parcel_id = p_parcel and f.code in ('property_bill', 'property_tax') and i.status <> 'cancelled') then
    perform private.parcel_bill(p_parcel);
    return v_done;
  end if;

  for r in
    select i.* from public.invoices i join public.fee_types f on f.id = i.fee_type_id
     where i.parcel_id = p_parcel and f.code in ('property_bill', 'property_tax') and i.status in ('issued', 'partially_paid')
     order by i.issue_date, i.created_at
     for update of i
  loop
    select coalesce(sum(o.total), 0) into v_others
      from public.invoices o join public.fee_types f on f.id = o.fee_type_id
     where o.parcel_id = p_parcel and o.id <> r.id and f.code in ('property_bill', 'property_tax') and o.status <> 'cancelled'
       and private.invoice_bill_year(o.period, o.issue_date) = private.invoice_bill_year(r.period, r.issue_date);
    v_to := greatest(v_want - v_others, r.paid + r.credited, 0);
    if v_to <> r.total then
      insert into public.invoice_lines (invoice_id, kind, description, amount, created_by)
      values (r.id, 'tax', 'Re-bill: ' || v_line
              || case when v_others > 0 then ' less ' || trim(to_char(v_others, 'FM9999990.00')) || ' USD on the year''s other bills' else '' end
              || ' (was ' || r.total || ' USD)', v_to - r.total, auth.uid());
      update public.invoices set total = v_to where id = r.id;
      perform private.invoice_refresh_status(r.id);
      perform private.parcel_event(p_parcel, 'rebilled', null, jsonb_build_object('invoice', r.number, 'from', r.total, 'to', v_to));
      v_done := v_done || jsonb_build_array(jsonb_build_object('invoice', r.number, 'from', r.total, 'to', v_to));
    end if;
  end loop;

  v_topup := private.tax_topup(p_parcel);
  if v_topup is not null then
    v_done := v_done || jsonb_build_array(v_topup);
  end if;
  return v_done;
end;
$$;

revoke all on function private.rebill_unpaid_tax(uuid) from public, anon, authenticated;

-- Upper floors on registered land with no open bill this year (it was paid): the top-up too.
do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('public.parcel_set_upper_storeys(uuid,integer)'::regprocedure);
  n := replace(d, $a$      update public.invoices set total = total + (v_after - v_before) where id = v_inv.id;
      perform private.invoice_refresh_status(v_inv.id);
    end if;$a$,
                  $b$      update public.invoices set total = total + (v_after - v_before) where id = v_inv.id;
      perform private.invoice_refresh_status(v_inv.id);
    else
      v_inv.number := private.tax_topup(p_parcel) ->> 'invoice';
    end if;$b$);
  if n = d then
    raise exception 'parcel_set_upper_storeys: anchor not found';
  end if;
  execute n;
end;
$do$;

-- Land 375151453 (Villa paid for 2026, then a Storey building with 4 upper floors): its top-up made by hand on
-- 2026-12-07 is marked as the top-up of the paid Villa invoice, like the ones made from now on.
update public.invoices t
   set topup_of = o.id,
       note = 'Top-up 2026: the land''s bill changed after it was paid'
  from public.invoices o
 where t.number = 'INV-2026-064955' and o.number = 'INV-2026-030427' and t.parcel_id = o.parcel_id and t.topup_of is null;
