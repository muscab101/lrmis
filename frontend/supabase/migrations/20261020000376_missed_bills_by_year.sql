-- "Missed yearly bills" listed 114,806 lands that already have this year's bill, only because the bill was dated before
-- the land's anniversary. Land with a tax bill for that year is not missed. (A second bill was always refused.)
do $do$
declare v text := pg_get_functiondef('public.billing_missed()'::regprocedure); n text;
begin
  n := replace(v, 'select i.parcel_id, max(i.issue_date) as last_bill from',
                  'select i.parcel_id, max(i.issue_date) as last_bill,
           max(case when left(i.period, 4) ~ ''^[0-9]{4}$'' then left(i.period, 4)::int else extract(year from i.issue_date)::int end) as last_year from');
  n := replace(n, 'or t.last_bill < a.last_day)', 'or (t.last_bill < a.last_day and t.last_year < extract(year from a.last_day)))');
  if n not like '%as last_year%' or n not like '%t.last_year <%' then raise exception 'billing_missed not changed'; end if;
  execute n;
end $do$;

-- The years that have bills, for the year filter (it read only the newest 1,000 bills, so older years never showed).
create or replace function public.invoice_years() returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(y order by y desc), '{}') from (select distinct left(i.period, 4) y from public.invoices i) x where y ~ '^[0-9]{4}$';
$$;
revoke all on function public.invoice_years() from public, anon;
grant execute on function public.invoice_years() to authenticated;
