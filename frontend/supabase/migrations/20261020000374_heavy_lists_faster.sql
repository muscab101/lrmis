-- The heaviest reads, with the same results: each works out details only for the rows it shows.

-- Payments that look entered twice: counted once per group instead of once per payment.
do $do$
declare v text := pg_get_functiondef('public.payment_duplicates(date,date)'::regprocedure); n text;
begin
  n := replace(v, $a$), dup as (
      select 'same_reference'::text kind, upper(pm.reference) k, pm.id from pm
       where pm.reference is not null
         and (select count(*) from pm b where upper(b.reference) = upper(pm.reference)) > 1
      union all
      select 'same_amount', pm.who || '|' || pm.amount || '|' || pm.received_at::date, pm.id from pm
       where pm.who is not null
         and (select count(*) from pm b where b.who = pm.who and b.amount = pm.amount and b.received_at::date = pm.received_at::date) > 1
    )$a$, $b$), dup as (
      select 'same_reference'::text kind, r.k, r.id
        from (select upper(pm.reference) k, pm.id, count(*) over (partition by upper(pm.reference)) c from pm where pm.reference is not null) r
       where r.c > 1
      union all
      select 'same_amount', a.who || '|' || a.amount || '|' || a.d, a.id
        from (select pm.who, pm.amount, pm.received_at::date d, pm.id, count(*) over (partition by pm.who, pm.amount, pm.received_at::date) c
                from pm where pm.who is not null) a
       where a.c > 1
    )$b$);
  if n = v then raise exception 'payment_duplicates not changed'; end if;
  execute n;
end $do$;

-- Bills raised twice: only lands with more than one bill of a kind are looked at.
do $do$
declare v text := pg_get_functiondef('public.invoice_duplicates()'::regprocedure); n text;
begin
  n := replace(v, '  with bills as (', $b$  with twice as materialized (
    select i.parcel_id, i.fee_type_id from public.invoices i
     where i.status <> 'cancelled' and i.fee_type_id in (select f.id from public.fee_types f where f.code in ('property_bill', 'service_charge', 'property_tax'))
     group by 1, 2 having count(*) > 1
  ), bills as ($b$);
  n := replace(n, 'from public.invoices i
      join public.parcels p', 'from twice tw
      join public.invoices i on i.parcel_id = tw.parcel_id and i.fee_type_id = tw.fee_type_id
      join public.parcels p');
  if n not like '%from twice tw%' then raise exception 'invoice_duplicates not changed'; end if;
  execute n;
end $do$;

-- Bills a land should have and doesn't: the price and owners only for land that misses one.
create or replace function public.invoice_missing() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
  v_all boolean := private.viewer_sees_all_districts();
  v_dists uuid[] := private.viewer_district_ids();
begin
  perform private.assert_permission('invoices.create');
  with lands as materialized (
    select p.id, p.pun, p.house_no, p.status, p.neighbourhood_id, p.property_type,
           case when p.parent_id is not null then p.area_m2 else round(p.plot_width_m * p.plot_length_m, 2) end as area,
           not exists (select 1 from public.invoices i join public.fee_types x on x.id = i.fee_type_id
                        where i.parcel_id = p.id and i.status <> 'cancelled' and x.code in ('property_bill', 'property_tax')) as no_tax,
           not exists (select 1 from public.invoices i join public.fee_types x on x.id = i.fee_type_id
                        where i.parcel_id = p.id and i.status <> 'cancelled' and x.code = 'service_charge') as no_service
      from public.parcels p
     where p.deleted_at is null and p.layout = 'house' and p.building_state = 'standing'
       and p.status in ('draft', 'surveyed', 'verified', 'registered', 'disputed')
       and (v_all or p.district_id = any (v_dists))
  ), priced as (
    select l.*, coalesce(private.grade_price_here(g.id, l.neighbourhood_id, g.amount), 0) as price
      from lands l left join public.property_grades g on g.code = l.property_type
     where l.no_tax
  ), wanted as (
    select l.id, l.pun, l.house_no, l.neighbourhood_id, 'property_bill' as code, round(l.area * l.price, 2) as amount
      from priced l where l.price > 0 and coalesce(l.area, 0) > 0
    union all
    select l.id, l.pun, l.house_no, l.neighbourhood_id, 'service_charge', round(s.amount, 2)
      from lands l, public.fee_types s where l.no_service and s.code = 'service_charge' and s.active and coalesce(s.amount, 0) > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('parcel_id', w.id, 'pun', w.pun, 'house_no', w.house_no,
           'neighbourhood_code', (select n.code from public.neighbourhoods n where n.id = w.neighbourhood_id),
           'owners', (select string_agg(pa.full_name, ', ') from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                       where po.parcel_id = w.id and po.valid_to is null),
           'code', w.code, 'fee_so', f.name_so, 'fee_en', f.name_en, 'amount', w.amount) order by w.pun, w.code), '[]'::jsonb)
    into v
    from wanted w
    join public.fee_types f on f.code = w.code;
  return v;
end;
$$;

-- Land near a pin: the map index finds the few plots around it first.
do $do$
declare v text := pg_get_functiondef('public.pin_nearby(double precision,double precision,uuid,numeric)'::regprocedure); n text;
begin
  n := replace(v, 'where p.deleted_at is null and p.status', 'where p.geom operator(extensions.&&) v_box and p.deleted_at is null and p.status');
  n := replace(n, 'where a.pin is not null and', 'where a.pin operator(extensions.&&) v_box and');
  n := regexp_replace(n, '(v_parcels jsonb;)', E'-- 50 m is at most 0.00046 degrees here; the box is wider, so nothing in reach is missed.\n  v_box geometry := st_expand(st_setsrid(st_makepoint(p_lon, p_lat), 4326), 0.001);\n  \\1');
  execute n;
end $do$;

-- Accounting: money in and out per day and balances per account, added up in one pass.
do $do$
declare v text := pg_get_functiondef('public.accounting_overview(date,date)'::regprocedure); n text;
begin
  n := replace(v, $a$      from public.gl_accounts a
      cross join lateral (select coalesce(sum(l.debit), 0) dr, coalesce(sum(l.credit), 0) cr
                            from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                           where l.account = a.code and e.entry_date <= v_to) b$a$, $b$      from public.gl_accounts a
      left join (select l.account, sum(l.debit) dr, sum(l.credit) cr
                   from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                  where e.entry_date <= v_to group by 1) t on t.account = a.code
      cross join lateral (select coalesce(t.dr, 0) dr, coalesce(t.cr, 0) cr) b$b$);
  if n = v then raise exception 'accounting balances not changed'; end if;
  v := n;
  n := replace(v, $a$               'in', coalesce((select sum(amount_base) from public.payments where status <> 'reversed' and received_at::date = d::date), 0)
                     + coalesce((select sum(amount) from public.money_movements where kind = 'income' and status = 'confirmed' and movement_date = d::date), 0),$a$,
    $b$               'in', coalesce(pd.s, 0)
                     + coalesce((select sum(amount) from public.money_movements where kind = 'income' and status = 'confirmed' and movement_date = d::date), 0),$b$);
  n := replace(n, $a$      from generate_series(v_from, v_to, interval '1 day') d),$a$, $b$      from generate_series(v_from, v_to, interval '1 day') d
      left join (select received_at::date dd, sum(amount_base) s from public.payments
                  where status <> 'reversed' and received_at::date between v_from and v_to group by 1) pd on pd.dd = d::date),$b$);
  if n = v or n not like '%pd.dd%' then raise exception 'accounting series not changed'; end if;
  execute n;
end $do$;

-- Payments list: the district rule once.
do $do$
declare v text := pg_get_functiondef('public.payment_list(jsonb)'::regprocedure); n text;
begin
  n := replace(v, 'public.can_access_district(coalesce(pm.district_id, pc.district_id))',
    '(select private.viewer_sees_all_districts()) or coalesce(pm.district_id, pc.district_id) = any ((select private.viewer_district_ids())::uuid[])');
  if n = v then raise exception 'payment_list not changed'; end if;
  execute n;
end $do$;

-- Invoices list: owners and phones for the page shown; a search first finds the lands whose owner matches.
do $do$
declare v text := pg_get_functiondef('public.invoice_list(jsonb)'::regprocedure); n text;
begin
  n := replace(v, $a$           nb.code as nb_code, d.name_so as district_so, d.name_en as district_en,
           (select string_agg(pa.full_name, ', ' order by po.share_pct desc nulls last, pa.full_name)
              from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = pc.id and po.valid_to is null) as owners,
           (select pa.phone from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = pc.id and po.valid_to is null and pa.phone is not null
             order by po.share_pct desc nulls last limit 1) as phone
$a$, $b$           nb.code as nb_code, d.name_so as district_so, d.name_en as district_en
$b$);
  if n = v then raise exception 'invoice_list columns not changed'; end if;
  v := n;
  n := replace(v, $a$or f.house_no ilike v_q or f.owners ilike '%' || v_q || '%'
        or (length(v_digits) >= 5 and regexp_replace(coalesce(f.phone, ''), '\D', '', 'g') like '%' || v_digits || '%')$a$,
$b$or f.house_no ilike v_q or f.parcel_id in (select parcel_id from named) or f.parcel_id in (select parcel_id from phoned)$b$);
  if n = v then raise exception 'invoice_list search not changed'; end if;
  v := n;
  n := replace(v, $a$  with f as ($a$, $b$  with named as materialized (
    -- Lands with an owner whose name has the words (a name search with a comma looks at the whole list of owners).
    select po.parcel_id from public.parties pa join public.parcel_owners po on po.party_id = pa.id and po.valid_to is null
     where v_q is not null and strpos(v_q, ',') = 0 and pa.full_name ilike '%' || v_q || '%'
    union
    select po.parcel_id from public.parcel_owners po join public.parties pa on pa.id = po.party_id
     where v_q is not null and strpos(v_q, ',') > 0 and po.valid_to is null
     group by 1 having string_agg(pa.full_name, ', ' order by po.share_pct desc nulls last, pa.full_name) ilike '%' || v_q || '%'
  ), phoned as materialized (
    select c.parcel_id
      from (select distinct po.parcel_id from public.parties pa join public.parcel_owners po on po.party_id = pa.id and po.valid_to is null
             where length(v_digits) >= 5 and regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') like '%' || v_digits || '%') c
     where regexp_replace(coalesce((select pa.phone from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                                     where po.parcel_id = c.parcel_id and po.valid_to is null and pa.phone is not null
                                     order by po.share_pct desc nulls last limit 1), ''), '\D', '', 'g') like '%' || v_digits || '%'
  ), f as ($b$);
  n := replace(n, $a$(select jsonb_agg(to_jsonb(x) - 'number_key') from ($a$, $b$(select jsonb_agg((to_jsonb(x) - 'number_key') || jsonb_build_object(
        'owners', (select string_agg(pa.full_name, ', ' order by po.share_pct desc nulls last, pa.full_name)
                     from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                    where po.parcel_id = x.parcel_id and po.valid_to is null),
        'phone', (select pa.phone from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                   where po.parcel_id = x.parcel_id and po.valid_to is null and pa.phone is not null
                   order by po.share_pct desc nulls last limit 1))) from ($b$);
  if n not like '%''phone'', (select%' or n not like '%named as materialized%' then raise exception 'invoice_list rows not changed'; end if;
  execute n;
end $do$;

-- Billing counts: the few demolished lands are read once.
do $do$
declare v text := pg_get_functiondef('public.billing_counts()'::regprocedure); n text;
begin
  n := replace(v, $a$and not exists (select 1 from public.parcels p where p.id = i.parcel_id and p.building_state = 'demolished')$a$,
    $b$and (i.parcel_id is null or i.parcel_id <> all (array(select p.id from public.parcels p where p.building_state = 'demolished')))$b$);
  if n = v then raise exception 'billing_counts not changed'; end if;
  execute n;
end $do$;

-- Yearly bills missed: each land's last tax date is worked out once.
do $do$
declare v text := pg_get_functiondef('public.billing_missed()'::regprocedure); n text;
begin
  n := replace(v, '    from public.parcels p
    join public.districts d', '    from (select q.*, private.last_anniversary(q.tax_anniversary) as last_day from public.parcels q
           where q.deleted_at is null and q.tax_anniversary <= (current_date - interval ''1 year'')::date offset 0) p
    join public.districts d');
  if n = v then raise exception 'billing_missed not changed'; end if;
  n := replace(n, 'private.last_anniversary(p.tax_anniversary)', 'p.last_day');
  execute n;
end $do$;
