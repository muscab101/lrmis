-- Billing runs: make the yearly tax bill of one land (owner, 2026-12-10). Staff type the PUN and choose the year; it
-- is a billing run of that one land, issued at once (as "Issue now" does), so the bill is priced, numbered and sent
-- exactly as a yearly run would. It stops with the reason when the land has that year's bill already, was not yet
-- registered that year, has no price, or is not billed by yearly runs.
create or replace function public.billing_single_create(p_pun text, p_year int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee uuid := (select id from public.fee_types where code = 'property_tax' and active limit 1);
  p public.parcels;
  v public.billing_runs;
  v_exc text;
  v_found boolean;
  v_inv public.invoices;
begin
  perform private.assert_permission('billing.create');
  if p_year is null or p_year < 2000 or p_year > extract(year from current_date)::int + 1 then
    perform private.raise_app_error('VALIDATION', 'year');
  end if;
  if v_fee is null then
    perform private.raise_app_error('VALIDATION', 'fee_type');
  end if;
  select * into p from public.parcels
   where pun = trim(p_pun) and deleted_at is null
   order by (status in ('registered', 'disputed')) desc limit 1;
  if p.id is null then
    perform private.raise_app_error('NOT_FOUND', 'pun');
  end if;
  if not public.can_access_district(p.district_id) then
    perform private.raise_app_error('DISTRICT_OUT_OF_SCOPE');
  end if;

  -- What a run of this land would do, before anything is saved.
  v.year := p_year;
  v.period := p_year::text;
  v.fee_type_id := v_fee;
  v.district_ids := array[p.district_id];
  v.parcel_ids := array[p.id];
  v.section_ids := '{}';
  v.sector_ids := '{}';
  v.neighbourhood_ids := '{}';
  select true, c.exception into v_found, v_exc from private.billing_run_candidates(v) c limit 1;
  if v_found is null then
    perform private.raise_app_error('CONFLICT', 'not_billable');
  end if;
  if v_exc is not null then
    perform private.raise_app_error('CONFLICT', v_exc);
  end if;

  insert into public.billing_runs (number, year, period, fee_type_id, district_ids, parcel_ids, due_date, note, created_by,
                                   status, submitted_at, approved_by, approved_at)
  values ('BR-' || p_year || '-' || lpad(private.next_serial('BR-' || p_year)::text, 3, '0'), p_year, p_year::text, v_fee,
          array[p.district_id], array[p.id], current_date + private.setting_int('billing.due_days', 60),
          'Single invoice (' || p.pun || ')', auth.uid(), 'approved', now(), auth.uid(), now())
  returning * into v;
  update public.billing_runs set preview = private.billing_run_preview(v) where id = v.id;
  perform private.billing_run_issue(v.id);

  select * into v_inv from public.invoices where run_id = v.id limit 1;
  if v_inv.id is null then
    perform private.raise_app_error('CONFLICT', 'already_invoiced');
  end if;
  return jsonb_build_object('id', v_inv.id, 'number', v_inv.number, 'total', v_inv.total, 'run_id', v.id, 'run_number', v.number);
end;
$$;

revoke all on function public.billing_single_create(text, int) from public, anon;
grant execute on function public.billing_single_create(text, int) to authenticated;
