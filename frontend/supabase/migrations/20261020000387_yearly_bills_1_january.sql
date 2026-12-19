-- All yearly tax bills come on 1 January (user decision, 19 Dec 2026), not on each land's own registration day.
--  * parcels.tax_anniversary keeps the registration day (nothing is overwritten); only what is worked out from it changes:
--    the last and next yearly day are now always 1 January. Land registered this year gets its first yearly bill next 1 January.
--  * A certificate is valid until the next 1 January. Certificates already given out keep the date printed on them.
--  * When the new year's bill is paid while such an older certificate still runs, the new certificate takes its place
--    (before, the land would have been left without one once the old one ended).
create or replace function private.next_anniversary(p_anchor date)
returns date language sql stable set search_path = ''
as $$
  select case when p_anchor is null then null
              else make_date(greatest(extract(year from p_anchor), extract(year from current_date))::int + 1, 1, 1) end;
$$;

create or replace function private.last_anniversary(p_anchor date)
returns date language sql stable set search_path = ''
as $$
  select case when p_anchor is null or p_anchor >= date_trunc('year', current_date)::date then null
              else date_trunc('year', current_date)::date end;
$$;

do $do$
declare
  v text; n text; f text;
begin
  -- The missed-bills list looked only at land a full year old.
  v := pg_get_functiondef('public.billing_missed()'::regprocedure);
  n := replace(v, 'p.tax_anniversary <= (current_date - interval ''1 year'')::date', 'p.tax_anniversary < date_trunc(''year'', current_date)::date');
  if n = v then raise exception 'billing_missed not changed'; end if;
  execute n;

  -- A certificate that ends before the next yearly day makes room for the new one.
  foreach f in array array['private.try_auto_certificate(uuid)', 'public.certificate_issue(uuid)'] loop
    v := pg_get_functiondef(f::regprocedure);
    n := replace(v, 'and type = ''certificate'' and status = ''valid'') then',
                    'and type = ''certificate'' and status = ''valid''
                    and (expires_at is null or expires_at >= private.next_anniversary(current_date))) then');
    if n = v then raise exception 'certificate check not found in %', f; end if;
    v := n;
    n := replace(v, '  v_cert := private.issue_document(', '  update public.issued_documents set status = ''expired'' where parcel_id = p_parcel and type = ''certificate'' and status = ''valid'';
  v_cert := private.issue_document(');
    if n = v then raise exception 'certificate issue not found in %', f; end if;
    execute n;
  end loop;
end $do$;

-- All of the city's bills on one day are about 123,000: made in one go they would be a single 35-minute piece of work
-- that blocks other invoices and is lost whole if one thing fails. So each call makes at most p_max lands' bills, and on
-- 1 January it is called every minute until none is left. Every other night the daily call picks up whatever remains.
do $do$
declare v text := pg_get_functiondef('private.billing_anniversary_daily()'::regprocedure); n text;
begin
  n := replace(v, 'billing_anniversary_daily()', 'billing_anniversary_daily(p_max integer DEFAULT 1000)');
  if n = v then raise exception 'name not changed'; end if;
  v := n;
  n := replace(v, '  v_expired := private.documents_expire(null);', '  -- One at a time: a call that finds another still working leaves it to that one.
  if not pg_try_advisory_xact_lock(hashtext(''billing_anniversary_daily'')) then
    return jsonb_build_object(''busy'', true, ''expired'', 0, ''runs'', 0, ''bills'', 0);
  end if;
  v_expired := private.documents_expire(null);');
  if n = v then raise exception 'lock not added'; end if;
  v := n;
  n := replace(v, 'select p.district_id, extract(year from private.last_anniversary(p.tax_anniversary))::int as yr, array_agg(p.id) as ids
      from public.parcels p', 'select t.district_id, t.yr, array_agg(t.id) as ids from (
    select p.id, p.district_id, extract(year from private.last_anniversary(p.tax_anniversary))::int as yr
      from public.parcels p');
  if n = v then raise exception 'list not changed'; end if;
  v := n;
  n := replace(v, 'and i.issue_date >= private.last_anniversary(p.tax_anniversary))
     group by 1, 2', 'and i.issue_date >= private.last_anniversary(p.tax_anniversary))
       -- Land that can''t be priced is never billed, so it must not use up the places: it is left for staff (Check missing).
       and (p.property_type is not null or p.layout = ''flats''
            or exists (select 1 from public.assessments a where a.parcel_id = p.id and a.status = ''issued'')
            or exists (select 1 from public.invoices b join public.fee_types bf on bf.id = b.fee_type_id
                        where b.parcel_id = p.id and bf.code in (''property_tax'', ''property_bill'') and b.status <> ''cancelled''
                          and b.period = (extract(year from current_date)::int - 1)::text))
     order by p.district_id, p.id
     limit p_max) t
     group by 1, 2');
  if n = v then raise exception 'limit not added'; end if;
  v := n;
  n := replace(v, '''Anniversary bills ''', '''Yearly bills ''');
  if n = v then raise exception 'note not changed'; end if;
  drop function private.billing_anniversary_daily();
  execute n;
end $do$;
revoke all on function private.billing_anniversary_daily(integer) from public, anon, authenticated;

-- 1 January, every minute from 6:00 to 12:59 Mogadishu time (03:00–09:59 UTC).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('billing-new-year', '* 3-9 1 1 *', 'select private.billing_anniversary_daily()');
  end if;
end $$;
