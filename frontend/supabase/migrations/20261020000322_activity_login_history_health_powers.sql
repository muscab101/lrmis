-- Own powers for Activity, Login history and Health (2026-12-01, at the user's request: every part of the system with
-- its own row on Roles and a user's Powers tab). They borrowed another part's power: Activity and Login history used
-- Audit → view, Health used Settings → view. Nobody loses access: each new power goes to the roles (and per-user
-- changes) that had the power it borrowed, the same way as 0240.

insert into public.permissions (key, module, action, is_special, description_en, description_so, sort)
values ('activity.view', 'activity', 'view', true, 'Watch staff activity and recordings', 'Daawo hawlaha iyo duubitaannada shaqaalaha', 410),
       ('login_history.view', 'login_history', 'view', true, 'See everyone''s sign-ins', 'Arag galitaannada qof walba', 411),
       ('health.view', 'health', 'view', true, 'See the system health page', 'Arag bogga caafimaadka nidaamka', 412)
on conflict (key) do nothing;

create temporary table power_from (new_key text, old_key text) on commit drop;
insert into power_from values
  ('activity.view', 'audit.view'),
  ('login_history.view', 'audit.view'),
  ('health.view', 'settings.view');

insert into public.role_permissions (role_id, permission_key)
select distinct r.id, f.new_key
  from public.roles r join power_from f on true
 where not r.grants_all
   and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = f.old_key)
on conflict do nothing;

update public.roles r
   set default_permissions = array(select distinct x from unnest(r.default_permissions || array(
         select f.new_key from power_from f where f.old_key = any (r.default_permissions))) x)
 where not r.grants_all;

insert into public.user_permission_overrides (user_id, permission_key, allow, created_by)
select o.user_id, f.new_key, bool_or(o.allow), (array_agg(o.created_by))[1]
  from public.user_permission_overrides o join power_from f on f.old_key = o.permission_key
 group by o.user_id, f.new_key
on conflict do nothing;

-- The pages' data asks for the new power.
do $do$
declare
  f text;
  d text;
begin
  foreach f in array array['staff_activity_list', 'staff_activity_timeline', 'staff_work_done'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f;
    if d is null or position($a$private.assert_permission('audit.view')$a$ in d) = 0 then
      raise exception '%: anchor not found', f;
    end if;
    execute replace(d, $a$private.assert_permission('audit.view')$a$, $a$private.assert_permission('activity.view')$a$);
  end loop;

  d := pg_get_functiondef('public.system_health'::regproc);
  if position($a$public.has_permission('settings.view')$a$ in d) = 0 then
    raise exception 'system_health: anchor not found';
  end if;
  execute replace(d, $a$public.has_permission('settings.view')$a$, $a$public.has_permission('health.view')$a$);
end $do$;

drop policy if exists login_events_select on public.login_events;
create policy login_events_select on public.login_events for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('login_history.view')) or (select public.has_permission('users.view')));
