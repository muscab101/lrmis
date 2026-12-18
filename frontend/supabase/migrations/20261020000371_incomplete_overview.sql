-- Incomplete page: figures for everything unfinished, one row per district, read in parts that load side by side:
--   districts (names and capacity), land, owners, bills, certificates, approvals (one row, no district).
-- Every part needs the same permission as the page it opens, and only the viewer's districts are counted. Permissions
-- and districts are worked out once, not again for every row. A part the viewer may not see gives no rows.
-- "return query" (not "select into"): only that lets Postgres use its parallel workers, about three times faster here.
create index if not exists issued_documents_unprinted_idx on public.issued_documents (district_id, parcel_id)
  where type = 'certificate' and status = 'valid' and print_count = 0;
create index if not exists issued_documents_cert_expiry_idx on public.issued_documents (expires_at) include (district_id, parcel_id)
  where type = 'certificate' and status = 'valid';

drop function if exists public.incomplete_overview(uuid);
create or replace function public.incomplete_part(p_part text, p_district uuid default null)
returns setof jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_d uuid[];
  v_all boolean;
  v_mine uuid[];
  v_registered boolean := public.has_permission('parcels.registered');
  v_owners_reg boolean := public.has_permission('owners.registered');
  v_pay boolean;
  v_pay_null boolean;
begin
  if not private.caller_is_active() or not public.has_permission('incomplete.view') then
    perform private.raise_app_error('PERMISSION_DENIED', 'incomplete.view');
  end if;
  v_all := private.viewer_sees_all_districts();
  v_mine := private.viewer_district_ids();
  v_d := array(select d.id from public.districts d
                where d.deleted_at is null and (p_district is null or d.id = p_district) and (v_all or d.id = any (v_mine)));

  if p_part = 'districts' then
    return query
    select jsonb_build_object('id', d.id, 'name_so', d.name_so, 'name_en', d.name_en,
                              'capacity', coalesce(n.capacity, 0), 'neighbourhoods', coalesce(n.places, 0))
      from public.districts d
      left join (select x.district_id, sum(x.capacity) as capacity, count(*) as places
                   from public.neighbourhoods x where x.deleted_at is null group by 1) n on n.district_id = d.id
     where d.id = any (v_d)
     order by d.name_en;

  elsif p_part = 'land' and public.has_permission('parcels.view') then
    return query
    select jsonb_build_object('id', p.district_id,
             'registered', count(*) filter (where p.parent_id is null and p.status in ('registered', 'disputed')),
             'waiting', count(*) filter (where p.layout = 'house' and p.status in ('draft', 'surveyed', 'verified')),
             'plots', count(*) filter (where p.parent_id is null),
             'no_map', count(*) filter (where p.parent_id is null and p.location_guessed),
             'no_type', count(*) filter (where p.parent_id is null and p.layout <> 'compound' and p.property_type is null),
             'no_size', count(*) filter (where p.parent_id is null and (coalesce(p.plot_width_m, 0) <= 0 or coalesce(p.plot_length_m, 0) <= 0)),
             'no_house', count(*) filter (where p.parent_id is null and (p.house_no is null or p.house_no = '')),
             'no_pun', count(*) filter (where p.parent_id is null and p.pun is null))
      from public.parcels p
     where p.deleted_at is null and p.district_id = any (v_d) and (v_registered or p.status not in ('registered', 'disputed'))
     group by p.district_id;

  elsif p_part = 'owners' and public.has_permission('owners.view') then
    return query
    select jsonb_build_object('id', o.district_id, 'owners', count(*),
             'owners_waiting', count(*) filter (where o.registered_at is null),
             'no_phone', count(*) filter (where o.phone is null or o.phone = ''),
             'no_owner_type', count(*) filter (where o.owner_type_id is null))
      from public.parties o
     where o.deleted_at is null and o.district_id = any (v_d)
       and (v_owners_reg or o.registered_at is null)
     group by o.district_id;

  elsif p_part = 'bills' and public.has_permission('invoices.view') then
    -- "payable": bills on registered, standing land, which the cashier can take money for today.
    return query
    select jsonb_build_object('id', i.district_id, 'bills', count(*), 'owed', sum(i.balance),
             'overdue', count(*) filter (where i.due_date < current_date),
             'overdue_owed', coalesce(sum(i.balance) filter (where i.due_date < current_date), 0),
             'payable', count(*) filter (where p.status not in ('draft', 'surveyed', 'verified') and p.building_state = 'standing'),
             'payable_owed', coalesce(sum(i.balance) filter (where p.status not in ('draft', 'surveyed', 'verified') and p.building_state = 'standing'), 0))
      from public.invoices i
      join public.parcels p on p.id = i.parcel_id
     where i.status in ('issued', 'partially_paid') and i.balance > 0 and i.district_id = any (v_d)
     group by i.district_id;

  elsif p_part = 'certificates' and public.has_permission('certificates.view') then
    return query
    with missing as (
      select p.district_id as d, count(*) as n
        from public.parcels p
       where public.has_permission('parcels.view') and v_registered
         and p.deleted_at is null and p.status = 'registered' and p.layout = 'house'
         and p.building_state = 'standing' and p.district_id = any (v_d)
         and not exists (select 1 from public.issued_documents c
                          where c.parcel_id = p.id and c.type = 'certificate' and c.status = 'valid')
       group by 1
    ), unprinted as (
      select c.district_id as d, count(*) as n
        from public.issued_documents c
        join public.parcels p on p.id = c.parcel_id and p.building_state = 'standing'
       where c.type = 'certificate' and c.status = 'valid' and c.print_count = 0 and c.district_id = any (v_d)
       group by 1
    ), expiring as (
      select c.district_id as d, count(*) as n
        from public.issued_documents c
        join public.parcels p on p.id = c.parcel_id and p.building_state = 'standing'
       where c.type = 'certificate' and c.status = 'valid' and c.expires_at < current_date + 30 and c.district_id = any (v_d)
       group by 1
    )
    select jsonb_build_object('id', d.id, 'no_certificate', coalesce(m.n, 0), 'unprinted', coalesce(u.n, 0), 'expiring', coalesce(e.n, 0))
      from public.districts d
      left join missing m on m.d = d.id
      left join unprinted u on u.d = d.id
      left join expiring e on e.d = d.id
     where d.id = any (v_d);

  elsif p_part = 'approvals' then
    v_pay := public.has_permission('payments.approve') or public.has_permission('reconciliation.view');
    v_pay_null := public.has_permission('payments.approve');
    return query
    select jsonb_build_object(
      'changes', case when public.has_permission('parcels.approve') or public.has_permission('applications.approve') then
          (select count(*) from public.parcel_changes x where x.status = 'submitted' and x.district_id = any (v_d)) end,
      'movements', case when public.has_permission('accounting.view') then
          (select count(*) from public.money_movements x where x.status = 'pending'
              and (x.district_id = any (v_d) or (p_district is null and x.district_id is null))) end,
      'pos_waiting', case when v_pay then
          (select count(*) from public.payments x where x.verify_status = 'pending' and x.status <> 'reversed'
              and (x.district_id = any (v_d) or (p_district is null and x.district_id is null and v_pay_null))) end,
      'pos_disputed', case when v_pay then
          (select count(*) from public.payments x where x.verify_status = 'disputed' and x.status <> 'reversed'
              and (x.district_id = any (v_d) or (p_district is null and x.district_id is null and v_pay_null))) end,
      -- These two belong to no district: only shown when no district is chosen.
      'print_queue', case when p_district is null and (public.has_permission('documents.print') or public.has_permission('certificates.print')) then
          (select count(*) from public.printer_queue x where x.status in ('queued', 'printing', 'failed')) end,
      'invited', case when p_district is null and public.has_permission('users.view') then
          (select count(*) from public.profiles x where x.kind = 'staff' and x.status = 'invited' and x.deleted_at is null) end);
  end if;
end;
$$;

revoke all on function public.incomplete_part(text, uuid) from public, anon;
grant execute on function public.incomplete_part(text, uuid) to authenticated;

-- The "no certificate" list (0370), for one district when one is chosen.
drop function if exists public.parcels_without_certificate(int);
create or replace function public.parcels_without_certificate(p_limit int default 30, p_district uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_all boolean;
  v_districts uuid[];
  v_out jsonb;
begin
  if not (private.caller_is_active() and public.has_permission('parcels.view') and public.has_permission('parcels.registered')
          and public.has_permission('certificates.view')) then
    return jsonb_build_object('count', 0, 'rows', '[]'::jsonb);
  end if;
  v_all := coalesce(private.viewer_sees_all_districts(), false);
  v_districts := coalesce(private.viewer_district_ids()::uuid[], '{}');
  with missing as materialized (
    select p.id, p.pun, p.area_m2, p.registered_at
      from public.parcels p
     where p.deleted_at is null and p.status = 'registered' and p.layout = 'house' and p.building_state = 'standing'
       and (v_all or p.district_id = any (v_districts))
       and (p_district is null or p.district_id = p_district)
       and not exists (select 1 from public.issued_documents d
                        where d.parcel_id = p.id and d.type = 'certificate' and d.status = 'valid')
  )
  select jsonb_build_object(
           'count', (select count(*) from missing),
           'rows', coalesce((select jsonb_agg(to_jsonb(m)) from (
                      select * from missing order by registered_at desc nulls last, id limit least(greatest(p_limit, 0), 200)) m), '[]'::jsonb))
    into v_out;
  return v_out;
end;
$$;

revoke all on function public.parcels_without_certificate(int, uuid) from public, anon;
grant execute on function public.parcels_without_certificate(int, uuid) to authenticated;
