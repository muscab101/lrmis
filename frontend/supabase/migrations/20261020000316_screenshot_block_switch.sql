-- A switch for the screenshot block on certificates and ID cards (2026-11-30, at the user's request: off for now, they
-- will say when it goes back on). On: the document page turns the document black when a screenshot starts or the
-- page loses focus (components/documents/screenshot-shield.tsx). Off: the document shows normally.
-- Switch back on: update public.settings set value = 'true' where key = 'security.screenshot_block'.

insert into public.settings (key, value, description)
values ('security.screenshot_block', 'false'::jsonb, 'Certificates and ID cards turn black on screen when a screenshot starts.')
on conflict (key) do update set value = 'false'::jsonb;

create or replace function public.screenshot_block_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.setting_bool('security.screenshot_block', true);
$$;
revoke all on function public.screenshot_block_on() from public, anon;
grant execute on function public.screenshot_block_on() to authenticated;
