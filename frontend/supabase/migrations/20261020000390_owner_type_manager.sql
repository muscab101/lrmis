-- "Manager" as an owner type (Valuation → Owner types), and the Owners page's type list reads from there (2026-12-19).
-- `code` marks a type the site treats specially, whatever it is renamed to: 'manager' opens the building managers.
alter table public.owner_types add column if not exists code text unique;

insert into public.owner_types (name_so, name_en, sort, code)
values ('Maamule', 'Manager', 70, 'manager')
on conflict do nothing;

-- A "Manager" staff had already added by hand becomes this one.
update public.owner_types set code = 'manager'
 where lower(trim(name_en)) = 'manager' and code is null
   and not exists (select 1 from public.owner_types where code = 'manager');

notify pgrst, 'reload schema';
