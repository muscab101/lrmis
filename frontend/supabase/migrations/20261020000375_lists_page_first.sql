-- The lists find the rows of one page first and only then look up names, so they stay quick with 800,000 bills.
-- Same answers as before, except one fix: payments taken on the same day had no fixed order, so one could show on two
-- pages and another on none. They now follow the receipt number.

create or replace function public.invoice_list(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' set work_mem = '32MB' as $$
declare
  v_size int := least(greatest(coalesce((p ->> 'size')::int, 25), 1), 2000);
  v_page int := greatest(coalesce((p ->> 'page')::int, 1), 1);
  v_q text := nullif(trim(coalesce(p ->> 'q', '')), '');
  v_digits text := nullif(regexp_replace(coalesce(p ->> 'q', ''), '\D', '', 'g'), '');
  v_filter text := coalesce(p ->> 'filter', 'any');
  v_sort text := coalesce(p ->> 'sort', 'number');
  v_dir text := case when coalesce(p ->> 'dir', 'desc') = 'asc' then 'asc' else 'desc' end;
  v_all boolean := private.viewer_sees_all_districts();
  v_dists uuid[] := private.viewer_district_ids();
  v_from text := ' from public.invoices i';
  v_where text := ' where true';
  v_order text;
  v_hits uuid[];
  v_sums jsonb;
  v_rows jsonb;
begin
  perform private.assert_permission('invoices.view');
  if v_sort not in ('number', 'issue_date', 'due_date', 'total', 'paid', 'balance') then
    v_sort := 'number';
  end if;
  v_order := case when v_sort = 'number' then 'i.number_key ' || v_dir || ', i.number'
                  else format('i.%I %s, i.number_key desc, i.number', v_sort, v_dir) end;

  -- Only the conditions asked for. Everything the user typed goes in as a value, never as SQL.
  if p ->> 'land' is not null or p ->> 'section' is not null or p ->> 'sector' is not null or p ->> 'neighbourhood' is not null then
    v_from := v_from || ' join public.parcels pc on pc.id = i.parcel_id left join public.neighbourhoods nb on nb.id = pc.neighbourhood_id';
  end if;
  if not v_all then
    v_where := v_where || ' and i.district_id = any ($2)';
  end if;
  v_where := v_where || case v_filter
    when 'any' then ''
    when 'open' then ' and i.status in (''issued'', ''partially_paid'')'
    when 'overdue' then ' and i.status in (''issued'', ''partially_paid'') and i.balance > 0 and i.due_date < current_date'
    when 'paid' then ' and i.status = ''paid'''
    when 'cancelled' then ' and i.status = ''cancelled'''
    else ' and false' end;
  if p ->> 'land' is not null then
    v_where := v_where || case p ->> 'land'
      when 'partial' then ' and pc.status in (''draft'', ''surveyed'', ''verified'') and pc.building_state = ''standing'''
      when 'registered' then ' and pc.status not in (''draft'', ''surveyed'', ''verified'') and pc.building_state = ''standing'''
      when 'demolished' then ' and pc.building_state = ''demolished'''
      else ' and false' end;
  end if;
  if p ->> 'fee' is not null then
    v_where := v_where || ' and i.fee_type_id in (select ft.id from public.fee_types ft where ft.code = $1 ->> ''fee'')';
  end if;
  if p ->> 'district' is not null then v_where := v_where || ' and i.district_id = ($1 ->> ''district'')::uuid'; end if;
  if p ->> 'section' is not null then
    v_where := v_where || ' and exists (select 1 from public.sectors sx where sx.id = nb.sector_id and sx.section_id = ($1 ->> ''section'')::uuid)';
  end if;
  if p ->> 'sector' is not null then v_where := v_where || ' and nb.sector_id = ($1 ->> ''sector'')::uuid'; end if;
  if p ->> 'neighbourhood' is not null then v_where := v_where || ' and pc.neighbourhood_id = ($1 ->> ''neighbourhood'')::uuid'; end if;
  if p ->> 'period' is not null then v_where := v_where || ' and i.period = $1 ->> ''period'''; end if;
  if p ->> 'from' is not null then v_where := v_where || ' and i.issue_date >= ($1 ->> ''from'')::date'; end if;
  if p ->> 'to' is not null then v_where := v_where || ' and i.issue_date <= ($1 ->> ''to'')::date'; end if;

  -- A search first finds the lands it means: by PUN, account or house number, owner's name or phone.
  if v_q is not null then
    select array_agg(h.id) into v_hits from (
      select pc.id from public.parcels pc
       where pc.pun ilike '%' || v_q || '%' or pc.account_no ilike '%' || v_q || '%' or pc.house_no ilike v_q
      union
      select po.parcel_id from public.parties pa join public.parcel_owners po on po.party_id = pa.id and po.valid_to is null
       where strpos(v_q, ',') = 0 and pa.full_name ilike '%' || v_q || '%'
      union
      -- With a comma the words can run over two owners, so the whole list of names is read.
      select po.parcel_id from public.parcel_owners po join public.parties pa on pa.id = po.party_id
       where strpos(v_q, ',') > 0 and po.valid_to is null
       group by 1 having string_agg(pa.full_name, ', ' order by po.share_pct desc nulls last, pa.full_name) ilike '%' || v_q || '%'
      union
      select c.parcel_id
        from (select distinct po.parcel_id from public.parties pa join public.parcel_owners po on po.party_id = pa.id and po.valid_to is null
               where length(v_digits) >= 5 and regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') like '%' || v_digits || '%') c
       where regexp_replace(coalesce((select pa.phone from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                                       where po.parcel_id = c.parcel_id and po.valid_to is null and pa.phone is not null
                                       order by po.share_pct desc nulls last limit 1), ''), '\D', '', 'g') like '%' || v_digits || '%') h;
    v_where := v_where || ' and (i.number ilike ''%'' || $3 || ''%'' or i.parcel_id = any ($4))';
  end if;

  execute 'select jsonb_build_object(''total'', count(*), ''sums'', jsonb_build_object(
      ''billed'', coalesce(sum(i.total) filter (where i.status <> ''cancelled''), 0),
      ''paid'', coalesce(sum(i.paid) filter (where i.status <> ''cancelled''), 0),
      ''credited'', coalesce(sum(i.credited) filter (where i.status <> ''cancelled''), 0),
      ''outstanding'', coalesce(sum(i.balance) filter (where i.status in (''issued'', ''partially_paid'')), 0),
      ''overdue'', coalesce(sum(i.balance) filter (where i.status in (''issued'', ''partially_paid'') and i.balance > 0 and i.due_date < current_date), 0),
      ''overdue_count'', count(*) filter (where i.status in (''issued'', ''partially_paid'') and i.balance > 0 and i.due_date < current_date)))'
    || v_from || v_where into v_sums using p, v_dists, v_q, v_hits;

  execute 'select jsonb_agg(to_jsonb(x) - ''place'' order by x.place) from (
      select g.place, i.id, i.number, i.period, i.issue_date, i.due_date, i.total, i.paid, i.credited, i.balance,
             i.status::text as status, i.created_at,
             ft.code as fee_code, ft.name_so as fee_so, ft.name_en as fee_en,
             pc.id as parcel_id, pc.pun, pc.house_no, pc.account_no, pc.status::text as land_status, pc.building_state,
             nb.code as nb_code, d.name_so as district_so, d.name_en as district_en,
             (select string_agg(pa.full_name, '', '' order by po.share_pct desc nulls last, pa.full_name)
                from public.parcel_owners po join public.parties pa on pa.id = po.party_id
               where po.parcel_id = pc.id and po.valid_to is null) as owners,
             (select pa.phone from public.parcel_owners po join public.parties pa on pa.id = po.party_id
               where po.parcel_id = pc.id and po.valid_to is null and pa.phone is not null
               order by po.share_pct desc nulls last limit 1) as phone
        from (select s.id, row_number() over () as place from (select i.id' || v_from || v_where || ' order by ' || v_order || ' offset $5 limit $6) s) g
        join public.invoices i on i.id = g.id
        left join public.fee_types ft on ft.id = i.fee_type_id
        left join public.parcels pc on pc.id = i.parcel_id
        left join public.neighbourhoods nb on nb.id = pc.neighbourhood_id
        left join public.districts d on d.id = i.district_id) x'
    into v_rows using p, v_dists, v_q, v_hits, (v_page - 1) * v_size, v_size;

  return v_sums || jsonb_build_object('rows', coalesce(v_rows, '[]'::jsonb));
end;
$$;

create or replace function public.payment_list(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' set work_mem = '32MB' as $$
declare
  v_size int := least(greatest(coalesce((p ->> 'size')::int, 50), 1), 1000);
  v_page int := greatest(coalesce((p ->> 'page')::int, 1), 1);
  v_q text := nullif(trim(coalesce(p ->> 'q', '')), '');
  v_digits text := nullif(regexp_replace(coalesce(p ->> 'q', ''), '\D', '', 'g'), '');
  v_all boolean := private.viewer_sees_all_districts();
  v_dists uuid[] := private.viewer_district_ids();
  v_from text := ' from public.payments pm';
  v_where text := ' where true';
  v_sums jsonb;
  v_rows jsonb;
  v_month numeric;
begin
  perform private.assert_permission('payments.view');
  if not v_all or p ->> 'district' is not null or v_q is not null then
    v_from := v_from || ' left join public.parcels pc on pc.id = pm.parcel_id';
  end if;
  if not v_all then
    v_where := v_where || ' and (coalesce(pm.district_id, pc.district_id) is null or coalesce(pm.district_id, pc.district_id) = any ($2))';
  end if;
  if p ->> 'status' is not null then v_where := v_where || ' and pm.status::text = $1 ->> ''status'''; end if;
  if p ->> 'method' is not null then v_where := v_where || ' and pm.method::text = $1 ->> ''method'''; end if;
  if p ->> 'channel' is not null then
    v_where := v_where || case p ->> 'channel' when 'desk' then ' and pm.shift_id is not null' when 'online' then ' and pm.shift_id is null' else ' and false' end;
  end if;
  if p ->> 'district' is not null then v_where := v_where || ' and coalesce(pm.district_id, pc.district_id) = ($1 ->> ''district'')::uuid'; end if;
  if p ->> 'from' is not null then v_where := v_where || ' and pm.received_at >= ($1 ->> ''from'')::date'; end if;
  if p ->> 'to' is not null then v_where := v_where || ' and pm.received_at < ($1 ->> ''to'')::date + 1'; end if;
  if v_q is not null then
    v_where := v_where || ' and (pm.receipt_no ilike ''%'' || $3 || ''%'' or pm.reference ilike ''%'' || $3 || ''%'' or pm.provider_ref ilike ''%'' || $3 || ''%''
            or pc.pun ilike ''%'' || $3 || ''%'' or pc.house_no ilike $3 or pm.payer_name ilike ''%'' || $3 || ''%'''
      || case when length(v_digits) >= 5 then ' or regexp_replace(coalesce(pm.payer_phone, ''''), ''\D'', '''', ''g'') like ''%'' || $4 || ''%''' else '' end || ')';
  end if;

  execute 'select jsonb_build_object(''total'', count(*), ''sum'', coalesce(sum(pm.amount_base) filter (where pm.status <> ''reversed''), 0))'
    || v_from || v_where into v_sums using p, v_dists, v_q, v_digits;

  execute 'select jsonb_agg(jsonb_build_object(
        ''id'', x.id, ''receipt_no'', x.receipt_no, ''received_at'', x.received_at, ''method'', x.method, ''wallet'', x.wallet,
        ''provider'', x.provider, ''provider_ref'', x.provider_ref, ''reference'', x.reference, ''currency'', x.currency,
        ''amount'', x.amount, ''amount_base'', x.amount_base, ''unallocated'', x.unallocated, ''status'', x.status,
        ''payer_name'', x.payer_name, ''payer_phone'', x.payer_phone, ''parcel_id'', x.parcel_id, ''pun'', pc.pun,
        ''house_no'', pc.house_no, ''nb_code'', nb.code, ''district_so'', d.name_so, ''district_en'', d.name_en,
        ''pos_code'', pos.code, ''pos_name'', pos.name,
        ''taken_by'', (select pr.full_name from public.profiles pr where pr.user_id = x.created_by), ''online'', x.shift_id is null)
        order by x.received_at desc, x.receipt_no desc)
      from (select pm.*' || v_from || v_where || ' order by pm.received_at desc, pm.receipt_no desc offset $5 limit $6) x
      left join public.parcels pc on pc.id = x.parcel_id
      left join public.neighbourhoods nb on nb.id = pc.neighbourhood_id
      left join public.districts d on d.id = coalesce(x.district_id, pc.district_id)
      left join public.points_of_sale pos on pos.id = x.pos_id'
    into v_rows using p, v_dists, v_q, v_digits, (v_page - 1) * v_size, v_size;

  select sum(pm.amount_base) into v_month from public.payments pm
   where pm.status <> 'reversed' and pm.received_at >= date_trunc('month', now())
     and (pm.district_id is null or v_all or pm.district_id = any (v_dists));
  return v_sums || jsonb_build_object('rows', coalesce(v_rows, '[]'::jsonb), 'month', coalesce(v_month, 0));
end;
$$;

-- Yearly bills missed: the last tax bill of each land is read in one pass.
create or replace function public.billing_missed() returns jsonb
language plpgsql stable security definer set search_path = '' set work_mem = '32MB' as $$
declare
  v_from date := coalesce((select (value #>> '{}')::date from public.settings where key = 'billing.anniversary_from'), current_date);
  v_all boolean := private.viewer_sees_all_districts();
  v_dists uuid[] := private.viewer_district_ids();
  v jsonb;
begin
  perform private.assert_permission('billing.view');
  with taxed as materialized (
    select i.parcel_id, max(i.issue_date) as last_bill from public.invoices i
     where i.status <> 'cancelled' and i.fee_type_id in (select f.id from public.fee_types f where f.code in ('property_tax', 'property_bill'))
     group by 1
  ), days as materialized (
    select a.tax_anniversary, private.last_anniversary(a.tax_anniversary) as last_day
      from (select distinct p.tax_anniversary from public.parcels p
             where p.deleted_at is null and p.tax_anniversary <= (current_date - interval '1 year')::date) a
  ), missed as materialized (
    select p.id, p.pun, p.house_no, p.neighbourhood_id, p.district_id, a.last_day
      from public.parcels p
      join days a on a.tax_anniversary = p.tax_anniversary and a.last_day is not null
      left join taxed t on t.parcel_id = p.id
     where p.deleted_at is null and p.status in ('registered', 'disputed') and p.building_state = 'standing'
       and p.layout in ('house', 'flats') and (v_all or p.district_id = any (v_dists))
       and (t.last_bill is null or t.last_bill < a.last_day)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'parcel_id', p.id, 'pun', p.pun, 'house_no', p.house_no,
           'neighbourhood_code', (select n.code from public.neighbourhoods n where n.id = p.neighbourhood_id),
           'district_id', p.district_id,
           'district_so', d.name_so, 'district_en', d.name_en,
           'anniversary', p.last_day,
           'year', extract(year from p.last_day)::int,
           'before_automatic', p.last_day < v_from,
           'owners', (select string_agg(pa.full_name, ', ') from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                       where po.parcel_id = p.id and po.valid_to is null and po.role <> 'manager'))
         order by p.last_day, p.pun), '[]'::jsonb)
    into v from missed p join public.districts d on d.id = p.district_id;
  return v;
end;
$$;

-- Bills raised twice in one year for the same land. A top-up bill (the land grew) is not a copy.
do $do$
declare v text := pg_get_functiondef('public.invoice_duplicates()'::regprocedure); n text;
begin
  n := replace(v, '     group by 1, 2 having count(*) > 1', $b$     group by 1, 2, case when left(i.period, 4) ~ '^[0-9]{4}$' then left(i.period, 4)::int else extract(year from i.issue_date)::int end
    having count(*) > 1$b$);
  n := replace(n, 'select i.parcel_id, i.fee_type_id from public.invoices i', 'select distinct i.parcel_id, i.fee_type_id from public.invoices i');
  n := replace(n, 'where i.status <> ''cancelled'' and', 'where i.status <> ''cancelled'' and i.topup_of is null and');
  if n not like '%select distinct i.parcel_id%' or n not like '%topup_of is null%topup_of is null%' then raise exception 'invoice_duplicates not changed'; end if;
  execute n;
end $do$;

-- Bills a land should have and doesn't.
do $do$
declare v text := pg_get_functiondef('public.invoice_missing()'::regprocedure); n text;
begin
  n := replace(v, '  with lands as materialized (', $b$  with billed as materialized (
    select i.parcel_id, bool_or(x.code in ('property_bill', 'property_tax')) as tax, bool_or(x.code = 'service_charge') as service
      from public.invoices i join public.fee_types x on x.id = i.fee_type_id
     where i.status <> 'cancelled' and x.code in ('property_bill', 'property_tax', 'service_charge')
     group by 1
  ), lands as materialized ($b$);
  n := regexp_replace(n, 'not exists \(select 1 from public\.invoices i join public\.fee_types x on x\.id = i\.fee_type_id\s+where i\.parcel_id = p\.id and i\.status <> ''cancelled'' and x\.code in \(''property_bill'', ''property_tax''\)\) as no_tax', 'not coalesce(b.tax, false) as no_tax');
  n := regexp_replace(n, 'not exists \(select 1 from public\.invoices i join public\.fee_types x on x\.id = i\.fee_type_id\s+where i\.parcel_id = p\.id and i\.status <> ''cancelled'' and x\.code = ''service_charge''\) as no_service', 'not coalesce(b.service, false) as no_service');
  n := replace(n, E'      from public.parcels p\n     where p.deleted_at', E'      from public.parcels p left join billed b on b.parcel_id = p.id\n     where p.deleted_at');
  if n like '%not exists%' or n not like '%left join billed b%' then raise exception 'invoice_missing not changed'; end if;
  execute n;
end $do$;

-- Billing counts in one pass (it still follows the reader's own access).
create or replace function public.billing_counts() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'runs_waiting', (select count(*) from public.billing_runs where status = 'submitted'),
    'invoices_open', o.n, 'invoices_overdue', o.late, 'outstanding', o.owed,
    'credit_notes_pending', (select count(*) from public.credit_notes where status = 'pending'),
    'plans_pending', (select count(*) from public.payment_plans where status = 'pending'))
  from (select count(*) n, count(*) filter (where i.due_date < current_date) late, coalesce(sum(i.balance), 0) owed
          from public.invoices i
         where i.status in ('issued', 'partially_paid')
           and (i.parcel_id is null or i.parcel_id <> all (array(select p.id from public.parcels p where p.building_state = 'demolished')))) o;
$$;

-- Bills to collect at the desk: the 2,000 shown are chosen first, then their owners and pay links.
do $do$
declare v text := pg_get_functiondef('public.cashier_to_collect(uuid)'::regprocedure); n text; a int; b int;
begin
  a := strpos(v, '  return query'); b := strpos(v, '     limit 2000;');
  if a = 0 or b = 0 then raise exception 'cashier_to_collect not changed'; end if;
  n := left(v, a - 1) || $b$  return query
    with top as materialized (
      select i.id as iid, p.id as pid,
             row_number() over (order by d.name_en, n.name_en nulls last, p.house_no nulls last, p.pun, i.issue_date, i.number) as place
        from public.invoices i
        join public.parcels p on p.id = i.parcel_id
        join public.districts d on d.id = p.district_id
        left join public.neighbourhoods n on n.id = p.neighbourhood_id
       where i.status in ('issued', 'partially_paid') and i.balance > 0
         and p.deleted_at is null and p.status in ('registered', 'disputed') and p.building_state = 'standing'
         and ((select private.viewer_sees_all_districts()) or p.district_id = any ((select private.viewer_district_ids())::uuid[]))
         and (v_district is null or p.district_id = v_district)
       order by place limit 2000
    )
    select i.id, i.number, ft.name_so, ft.name_en, i.total, i.balance, i.due_date,
           p.id, p.pun, p.house_no, n.name_so, n.name_en, d.id, d.name_so, d.name_en,
           (select string_agg(pa.full_name, ', ' order by po.share_pct desc nulls last, pa.full_name)
              from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = p.id and po.valid_to is null),
           '/pay/' || t.token,
           p.account_no, n.code
      from top
      join public.invoices i on i.id = top.iid
      join public.parcels p on p.id = top.pid
      join public.districts d on d.id = p.district_id
      join public.fee_types ft on ft.id = i.fee_type_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
      left join public.invoice_tokens t on t.invoice_id = i.id
     order by top.place$b$ || substr(v, b + length('     limit 2000'));
  execute n;
end $do$;

-- A day range the date index can use, instead of turning every row into a date.
do $do$
declare r record; v text; n text;
begin
  for r in select * from (values
      ('public.dashboard_period(integer)', 'received_at::date between v_from and v_to', 'received_at >= v_from and @received_at < v_to + 1'),
      ('public.dashboard_period(integer)', 'received_at::date between v_pfrom and v_pto', 'received_at >= v_pfrom and @received_at < v_pto + 1'),
      ('public.accounting_districts(date,date)', 'received_at::date between p_from and p_to', 'received_at >= p_from and @received_at < p_to + 1'),
      ('public.accounting_overview(date,date)', 'received_at::date between v_from and v_to', 'received_at >= v_from and @received_at < v_to + 1'),
      ('public.payments_counts()', 'received_at::date = current_date', 'received_at >= current_date and @received_at < current_date + 1')) x(fn, a, b) loop
    v := pg_get_functiondef(r.fn::regprocedure);
    n := replace(v, 'p.' || r.a, 'p.' || replace(r.b, '@', 'p.'));
    n := replace(n, 'x.' || r.a, 'x.' || replace(r.b, '@', 'x.'));
    n := replace(n, r.a, replace(r.b, '@', ''));
    if n = v then raise exception 'nothing to change in %', r.fn; end if;
    execute n;
  end loop;
end $do$;

-- Room to sort and join these in memory rather than on disk.
do $do$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and (p.proname in ('invoice_duplicates', 'invoice_missing', 'payment_duplicates', 'cashier_to_collect', 'approvals_inbox', 'dashboard_period',
                                 'dashboard_kpis', 'dashboard_work', 'accounting_overview', 'accounting_districts', 'collections_channels', 'unmapped_land_list')
                   or (p.proname like 'report\_%' and p.provolatile = 's' and p.prosecdef)) loop
    execute format('alter function %s set work_mem = ''32MB''', r.f);
  end loop;
end $do$;
