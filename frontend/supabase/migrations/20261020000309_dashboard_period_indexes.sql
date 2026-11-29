-- Dashboard "Something went wrong" (2026-11-29): the dashboard's figures (dashboard_period) read the whole bills,
-- payments, land and owners tables — ~150 MB with the DEMO data. When those had dropped out of the database's
-- memory (first visit of the morning) reading them from disk passed the 8 s limit and the page failed.
-- Now each figure is read from a small index holding just the columns it adds up (a few MB in all), and the money
-- collected only looks at payments since the start of the earlier period.

create index if not exists parcels_dashboard_idx
  on public.parcels (registered_at, district_id, status) where deleted_at is null;

create index if not exists parties_dashboard_idx
  on public.parties (created_at, district_id) where deleted_at is null;

create index if not exists payments_dashboard_idx
  on public.payments (received_at, district_id) include (amount_base) where status = 'completed';

create index if not exists invoices_dashboard_idx
  on public.invoices (issue_date, district_id) include (status, total, paid, credited, balance)
  where status <> 'cancelled';

do $do$
declare
  d text := pg_get_functiondef('public.dashboard_period(int)'::regprocedure);
  a1 text := $a$        from public.payments where status = 'completed' and (district_id is null or (v_all or district_id = any (v_dists)))),$a$;
begin
  if position(a1 in d) = 0 then
    raise exception 'dashboard_period: anchor not found';
  end if;
  d := replace(d, a1, $b$        from public.payments where status = 'completed' and received_at >= v_pfrom
          and (district_id is null or (v_all or district_id = any (v_dists)))),$b$);
  execute d;
end $do$;

analyze public.parcels, public.parties, public.payments, public.invoices;
