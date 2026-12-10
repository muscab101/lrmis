-- "See ID card": a power (on/off per role or per user) to see what an ID card looks like — on its page and in the print
-- preview. Without it a person who may print still sends the card to the printer, but the card itself stays hidden
-- (owner, 2026-12-08). Certificates already have the same power ("See certificate", certificates.design).
-- Everyone who can open ID cards today keeps seeing them: the power is given to every role (and every person given the
-- power on their own) that can open documents or the ID cards list. Take it away from whoever should only print.

insert into public.permissions (key, module, action, is_special, description_en, description_so, sort)
values ('certificates.see_card', 'certificates', 'see_card', true, 'See ID card (its page and print preview)',
        'Arag kaarka aqoonsiga (boggiisa iyo horudhaca daabacaadda)', 367)
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_key)
select distinct rp.role_id, 'certificates.see_card'
  from public.role_permissions rp
 where rp.permission_key in ('certificates.view', 'certificates.id_cards')
on conflict do nothing;

update public.roles
   set default_permissions = array(select distinct x from unnest(default_permissions || array['certificates.see_card']) x)
 where not is_protected and default_permissions && array['certificates.view', 'certificates.id_cards'];

insert into public.user_permission_overrides (user_id, permission_key, allow, created_by)
select distinct o.user_id, 'certificates.see_card', true, null::uuid
  from public.user_permission_overrides o
 where o.allow and o.permission_key in ('certificates.view', 'certificates.id_cards')
on conflict do nothing;
