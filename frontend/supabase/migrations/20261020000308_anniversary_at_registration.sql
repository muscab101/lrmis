-- No registered land left out of yearly billing (2026-11-28). The yearly tax comes on each property's anniversary
-- (0233), but the anniversary was only set when the first certificate was issued (and once, in 0233, for land
-- registered before). Land registered after that whose owner never paid — so never got a certificate — had no
-- anniversary and would never get a yearly bill. Now the anniversary is set the day the land is registered (when it
-- has none), and the registered land still without one gets its registration day.

create or replace function private.parcel_set_anniversary()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.tax_anniversary is null and new.status in ('registered', 'disputed') and new.registered_at is not null
     and (tg_op = 'INSERT' or old.status is distinct from new.status or old.registered_at is distinct from new.registered_at) then
    new.tax_anniversary := new.registered_at::date;
  end if;
  return new;
end;
$$;

drop trigger if exists set_anniversary on public.parcels;
create trigger set_anniversary
  before insert or update of status, registered_at on public.parcels
  for each row execute function private.parcel_set_anniversary();

-- Registered (standing) land without one: its registration day — except the made-up DEMO data
-- (legacy-import 08–11), which is left as it is.
update public.parcels p
   set tax_anniversary = p.registered_at::date
 where p.tax_anniversary is null and p.registered_at is not null and p.deleted_at is null
   and p.status in ('registered', 'disputed') and p.building_state = 'standing'
   and (p.legacy_ref is null or p.legacy_ref not like 'DEMO%');
