-- Citizen sign-in for made-up DEMO owners (owner, 2026-12-11): their phones belong to nobody and are never texted,
-- so the sign-in code is shown on screen instead. True only when every owner with that phone is a DEMO owner.
create or replace function public.citizen_phone_demo(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.parties p where p.phone = p_phone and p.deleted_at is null)
     and not exists (select 1 from public.parties p where p.phone = p_phone and p.deleted_at is null
                      and not private.is_demo_party(p.id));
$$;

revoke all on function public.citizen_phone_demo(text) from public, anon, authenticated;
grant execute on function public.citizen_phone_demo(text) to service_role;
