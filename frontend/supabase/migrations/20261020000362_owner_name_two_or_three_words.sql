-- Owner names: a person's name has 2 or 3 words (name, father, grandfather), at the user's request (2026-12-14).
-- Organisation names are not limited.
--
-- 1. Names longer than 3 words (11,315 people, mostly from the old LRMIS, some with notes such as
--    "... ka so horjeedka Seytuun E17" typed into the name) keep their first 3 words.
--    The full old name is kept in private.owner_name_backup_20261214 so it can be put back.
-- 2. From now on a person's name must have 2 or 3 words whenever it is entered or changed
--    (the website form checks the same rule). One-word names already in the register stay as they
--    are until someone edits the name; their other details can still be edited.

create table if not exists private.owner_name_backup_20261214 (
  party_id uuid primary key,
  old_full_name text not null,
  new_full_name text not null,
  saved_at timestamptz not null default now()
);
revoke all on private.owner_name_backup_20261214 from public, anon, authenticated;

insert into private.owner_name_backup_20261214 (party_id, old_full_name, new_full_name)
select id, full_name, array_to_string((regexp_split_to_array(btrim(full_name), '\s+'))[1:3], ' ')
  from public.parties
 where kind = 'person' and array_length(regexp_split_to_array(btrim(full_name), '\s+'), 1) > 3
on conflict (party_id) do nothing;

update public.parties p
   set full_name = b.new_full_name
  from private.owner_name_backup_20261214 b
 where b.party_id = p.id and p.full_name = b.old_full_name;

create or replace function private.parties_name_words()
returns trigger language plpgsql set search_path to '' as $$
declare n int;
begin
  if new.kind = 'person' then
    n := coalesce(array_length(regexp_split_to_array(btrim(new.full_name), '\s+'), 1), 0);
    if n not between 2 and 3 then
      perform private.raise_app_error('VALIDATION', 'name_words');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists name_words on public.parties;
create trigger name_words before insert or update of full_name, kind on public.parties
  for each row execute function private.parties_name_words();
