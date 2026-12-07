-- Split land already saved (one house, often registered) into a block of flats, from the land's Edit.
--
-- The field survey can make a block of flats only for new land (land_with_units_create). Land saved earlier as one
-- house with the type Apartment (1,839 registered ones) could not get its flats. This does it in one go, the same
-- way the survey builds flats:
--   * The current owner becomes the building's manager (pays the empty land).
--   * Every flat becomes its own land (PUN <land>-01, -02 …) with its own owner: the name typed for it, or the
--     current owner when left empty. It has the land's status (registered land gives registered flats).
--   * The land's unpaid bills are re-billed per flat: an unpaid tax or service charge bill is cancelled, a partly
--     paid one is closed at what was paid. Each flat gets its own bills; the manager the empty land. Paid bills stay.
-- The owner's choice (2026-12-06): owners are typed directly in Edit (no transfer), written to the land's history.

create or replace function public.parcel_split_flats(p_parcel uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v public.parcels;
  m public.parties;
  v_floors int := nullif(p ->> 'floors', '')::int;
  v_units jsonb := coalesce(p -> 'units', '[]'::jsonb);
  v_plot numeric;
  v_sum numeric;
  v_footprint numeric;
  v_partial boolean;
  v_rate numeric;
  v_open numeric;
  v_ground numeric;
  v_line text;
  v_inv public.invoices;
  v_u jsonb;
  v_no text;
  v_seen jsonb := '{}'::jsonb;
  v_owners jsonb := '{}'::jsonb;
  v_key text;
  v_party uuid;
  v_child uuid;
  v_bills int := 0;
  v_done jsonb := '[]'::jsonb;
  r record;
  v_reason constant text := 'Land split into flats: billed per flat';
begin
  perform private.assert_permission('parcels.update');
  select * into v from public.parcels where id = p_parcel and deleted_at is null for update;
  if v.id is null or not public.can_access_district(v.district_id) then
    perform private.raise_app_error('NOT_FOUND', 'parcel');
  end if;
  if v.parent_id is not null or v.layout <> 'house' or exists (select 1 from public.parcels c where c.parent_id = v.id) then
    perform private.raise_app_error('CONFLICT', 'flats_already');
  end if;
  if v.locked_at is not null then
    perform private.raise_app_error('CONFLICT', 'locked');
  end if;
  if v.status = 'archived' or v.building_state <> 'standing' then
    perform private.raise_app_error('CONFLICT', 'status');
  end if;
  if v.pun is null then
    perform private.raise_app_error('VALIDATION', 'pun');
  end if;
  v_plot := round(v.plot_width_m * v.plot_length_m, 2);
  if coalesce(v_plot, 0) <= 0 then
    perform private.raise_app_error('VALIDATION', 'plot_size');
  end if;
  v_partial := v.status in ('draft', 'surveyed', 'verified');

  -- The flats: 2 to 200, numbered once each, a size, a floor from the ground (0) to the top; an owner's name, if
  -- typed, of at least 3 letters.
  if v_floors is null or v_floors not between 1 and 100 then
    perform private.raise_app_error('VALIDATION', 'unit_floors');
  end if;
  if jsonb_typeof(v_units) <> 'array' or jsonb_array_length(v_units) not between 2 and 200 then
    perform private.raise_app_error('VALIDATION', 'units_few');
  end if;
  for v_u in select value from jsonb_array_elements(v_units) loop
    v_no := upper(trim(coalesce(v_u ->> 'unit_no', '')));
    if v_no !~ '^[A-Z0-9]{1,6}$' then
      perform private.raise_app_error('VALIDATION', 'unit_no');
    end if;
    if v_seen ? v_no then
      perform private.raise_app_error('VALIDATION', 'unit_no_twice');
    end if;
    v_seen := v_seen || jsonb_build_object(v_no, true);
    if coalesce(nullif(v_u ->> 'own_m2', '')::numeric, 0) <= 0 then
      perform private.raise_app_error('VALIDATION', 'unit_size');
    end if;
    if coalesce(nullif(v_u ->> 'floor', '')::int, -1) not between 0 and v_floors then
      perform private.raise_app_error('VALIDATION', 'unit_floor');
    end if;
    if length(coalesce(trim(v_u ->> 'owner_name'), '')) between 1 and 2 then
      perform private.raise_app_error('VALIDATION', 'owner_name');
    end if;
  end loop;
  -- As in the survey, the flats together are the ground the building covers (shared out over its floors): it can't be
  -- bigger than the plot.
  select sum((x ->> 'own_m2')::numeric) into v_sum from jsonb_array_elements(v_units) x;
  if v_sum > v_plot then
    perform private.raise_app_error('VALIDATION', 'flats_too_big');
  end if;

  -- The current owner becomes the manager.
  select pa.* into m from public.parcel_owners po join public.parties pa on pa.id = po.party_id
   where po.parcel_id = v.id and po.valid_to is null and po.role = 'owner' and pa.deleted_at is null
   order by po.share_pct desc nulls last, po.created_at limit 1;
  if m.id is null then
    perform private.raise_app_error('VALIDATION', 'owner');
  end if;

  -- The land's unpaid bills: cancelled (nothing paid) or closed at what was paid. Each flat is billed below.
  for r in
    select i.* from public.invoices i join public.fee_types f on f.id = i.fee_type_id
     where i.parcel_id = v.id and i.status in ('issued', 'partially_paid')
       and f.code in ('property_bill', 'property_tax', 'service_charge')
     order by i.issue_date, i.created_at
     for update of i
  loop
    if exists (select 1 from public.payment_plan_invoices ppi join public.payment_plans pp on pp.id = ppi.plan_id
                where ppi.invoice_id = r.id and pp.status in ('pending', 'active')) then
      perform private.raise_app_error('CONFLICT', 'in_payment_plan');
    end if;
    if r.paid + r.credited = 0 then
      update public.invoices set status = 'cancelled', cancel_reason = v_reason where id = r.id;
      perform private.parcel_event(v.id, 'invoice_cancelled', v_reason, jsonb_build_object('invoice_id', r.id));
      v_done := v_done || jsonb_build_array(jsonb_build_object('invoice', r.number, 'cancelled', true));
    else
      insert into public.invoice_lines (invoice_id, kind, description, amount, created_by)
      values (r.id, 'tax', v_reason || ' (was ' || r.total || ' USD; closed at what was paid)', r.paid + r.credited - r.total, auth.uid());
      update public.invoices set total = r.paid + r.credited where id = r.id;
      perform private.invoice_refresh_status(r.id);
      v_done := v_done || jsonb_build_array(jsonb_build_object('invoice', r.number, 'from', r.total, 'to', r.paid + r.credited));
    end if;
  end loop;

  -- The land becomes the building: the manager holds it, the flats are below it.
  v_footprint := least(round(v_sum, 2), v_plot);
  perform set_config('app.land_change', 'on', true);
  update public.parcels
     set layout = 'flats', floors = v_floors, units = jsonb_array_length(v_units), upper_storeys = 0, flat_no = null,
         footprint_m2 = v_footprint, manager_party_id = m.id, manager_name = m.full_name, manager_phone = m.phone
   where id = v.id;
  update public.parcel_owners set valid_to = current_date where parcel_id = v.id and valid_to is null and role = 'owner';
  insert into public.parcel_owners (parcel_id, party_id, role) values (v.id, m.id, 'manager');

  for v_u in select x from jsonb_array_elements(v_units) with ordinality t(x, n) order by n loop
    v_no := upper(trim(v_u ->> 'unit_no'));
    -- No name typed: the current owner keeps the flat. One person with several flats is one owner.
    if length(coalesce(trim(v_u ->> 'owner_name'), '')) = 0 then
      v_party := m.id;
    else
      v_key := lower(trim(v_u ->> 'owner_name')) || '|' || coalesce(trim(v_u ->> 'owner_phone'), '');
      if v_key = lower(trim(m.full_name)) || '|' || coalesce(trim(m.phone), '') then
        v_party := m.id;
      elsif v_owners ? v_key then
        v_party := (v_owners ->> v_key)::uuid;
      else
        insert into public.parties (kind, full_name, phone, district_id, owner_type_id, created_by)
        values ('person', trim(v_u ->> 'owner_name'), nullif(trim(coalesce(v_u ->> 'owner_phone', '')), ''), v.district_id, m.owner_type_id, auth.uid())
        returning id into v_party;
        v_owners := v_owners || jsonb_build_object(v_key, v_party);
      end if;
    end if;
    insert into public.parcels (pun, account_no, district_id, neighbourhood_id, house_no, flat_no, property_type, land_use, area_m2,
                                geom, geom_provisional, status, created_by, parent_id, unit_no, unit_floor, own_m2, shared_m2)
    values (v.pun || '-' || v_no, case when v.account_no is not null then v.account_no || '-' || v_no end, v.district_id, v.neighbourhood_id,
            case when v.house_no is not null then v.house_no || '-' || v_no end, v_no,
            private.flat_grade((v_u ->> 'floor')::int, v.property_type), v.land_use,
            (v_u ->> 'own_m2')::numeric, v.geom, v.geom_provisional, 'draft', auth.uid(), v.id, v_no,
            (v_u ->> 'floor')::int, (v_u ->> 'own_m2')::numeric, 0)
    returning id into v_child;
    insert into public.parcel_owners (parcel_id, party_id, role, share_pct) values (v_child, v_party, 'owner', 100);
    perform private.parcel_event(v_child, 'split_from_land', null, jsonb_build_object('land', v.pun));
    v_bills := v_bills + private.parcel_bill(v_child);
    -- Registered land gives registered flats (as registering it would).
    if not v_partial then
      update public.parcels set status = 'registered', registered_at = now(), registered_by = auth.uid() where id = v_child;
      perform private.parcel_event(v_child, 'registered', 'Registered with ' || v.pun, jsonb_build_object('pun', v.pun || '-' || v_no));
    end if;
  end loop;

  -- The manager's bill for the empty land. This year's tax bill on the land (one kept because something was paid on
  -- it) becomes it: at least what was paid. Without one, a new bill. (Bills are one a year a land; older paid bills
  -- are never changed.)
  v_rate := (select private.grade_price_here(g.id, v.neighbourhood_id, g.amount) from public.property_grades g where g.code = 'warehouse' and g.active);
  v_open := round(v_plot - v_footprint, 2);
  v_ground := case when v_open > 0 and coalesce(v_rate, 0) > 0 then round(v_open * v_rate, 2) else 0 end;
  v_line := 'Empty land: ' || trim(to_char(v_plot, 'FM9999990.##')) || ' m² plot − ' || trim(to_char(v_footprint, 'FM9999990.##'))
    || ' m² footprint = ' || trim(to_char(v_open, 'FM9999990.##')) || ' m² × ' || trim(to_char(coalesce(v_rate, 0), 'FM9999990.00')) || ' USD per m²';
  select i.* into v_inv from public.invoices i join public.fee_types f on f.id = i.fee_type_id
   where i.parcel_id = v.id and f.code in ('property_bill', 'property_tax') and i.status <> 'cancelled'
     and private.invoice_bill_year(i.period, i.issue_date) = private.invoice_bill_year(to_char(current_date, 'YYYY-MM-DD') || '/1', current_date)
   order by i.created_at desc limit 1;
  if v_inv.id is not null then
    if greatest(v_ground, v_inv.paid + v_inv.credited) <> v_inv.total then
      insert into public.invoice_lines (invoice_id, kind, description, amount, created_by)
      values (v_inv.id, 'tax', 'Manager''s bill: ' || v_line || ' (was ' || v_inv.total || ' USD)',
              greatest(v_ground, v_inv.paid + v_inv.credited) - v_inv.total, auth.uid());
      update public.invoices set total = greatest(v_ground, v_inv.paid + v_inv.credited) where id = v_inv.id;
      perform private.invoice_refresh_status(v_inv.id);
    end if;
  elsif v_ground > 0 then
    perform private.parcel_raise_invoice(v.id, 'property_bill', v_ground, v_line, 'tax');
    v_bills := v_bills + 1;
  end if;
  perform set_config('app.land_change', 'off', true);

  perform private.parcel_event(v.id, 'split_into_flats', null,
    jsonb_build_object('flats', jsonb_array_length(v_units), 'floors', v_floors, 'manager', m.full_name, 'bills', v_done));
  return jsonb_build_object('parcel_id', v.id, 'flats', jsonb_array_length(v_units), 'bills', v_bills, 'rebilled', v_done);
end;
$function$;

revoke all on function public.parcel_split_flats(uuid, jsonb) from public, anon;
grant execute on function public.parcel_split_flats(uuid, jsonb) to authenticated;
