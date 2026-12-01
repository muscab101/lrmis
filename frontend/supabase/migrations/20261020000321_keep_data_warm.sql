-- Keep the main tables in memory (2026-12-01, at the user's request). Pages only failed on the day's first visits:
-- overnight the database drops data it hasn't used from memory, and the first pages then read it from disk while
-- several load at once and pass the 8 s limit (Yet to register, the dashboard). Warm, the same pages take ~0.1 s.
-- Every 10 minutes this loads the land, bills, payments and owners tables and their main indexes (~106 MB of the
-- 224 MB the database keeps in memory) so pages never start cold. Changes no results; when a table is already in
-- memory the check costs next to nothing.

do $$
begin
  create extension if not exists pg_prewarm with schema extensions;
exception when others then
  -- Not available (the test database): the warm-up below then does nothing.
  null;
end;
$$;

create or replace function private.keep_data_warm()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_prewarm') then
    return;
  end if;
  foreach r in array array[
    'public.parcels', 'public.invoices', 'public.payments', 'public.invoice_lines', 'public.parties',
    'public.parcel_owners', 'public.payment_allocations', 'public.neighbourhoods', 'public.districts',
    'public.applications', 'public.profiles', 'public.user_roles',
    'public.parcels_pkey', 'public.invoices_pkey', 'public.invoices_parcel_idx', 'public.payments_pkey',
    'public.payments_parcel_idx', 'public.parties_pkey'
  ] loop
    if to_regclass(r) is not null then
      execute format('select extensions.pg_prewarm(%L::regclass)', r);
    end if;
  end loop;
end;
$$;
revoke all on function private.keep_data_warm() from public;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'keep-data-warm';
    perform cron.schedule('keep-data-warm', '*/10 * * * *', 'select private.keep_data_warm()');
  end if;
end;
$$;
