-- Undo 0309 (2026-11-29, at the user's request during a presentation): the dashboard figures are read as before
-- and the four dashboard indexes are removed.

do $do$
declare
  d text := pg_get_functiondef('public.dashboard_period(int)'::regprocedure);
  a1 text := $a$        from public.payments where status = 'completed' and received_at >= v_pfrom
          and (district_id is null or (v_all or district_id = any (v_dists)))),$a$;
begin
  if position(a1 in d) > 0 then
    d := replace(d, a1, $b$        from public.payments where status = 'completed' and (district_id is null or (v_all or district_id = any (v_dists)))),$b$);
    execute d;
  end if;
end $do$;
drop index if exists public.parcels_dashboard_idx;
drop index if exists public.parties_dashboard_idx;
drop index if exists public.payments_dashboard_idx;
drop index if exists public.invoices_dashboard_idx;
