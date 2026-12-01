-- Extra powers for tasks that shared one standard power (2026-12-01, at the user's request: "add every module's
-- specials"). Each is a separate part of the website that can now be given on its own:
--   Valuation → Neighbourhood rates / Property grades & building types / Fees, transfer & owner types (were update)
--   Surveys   → Assign work to surveyors (zones, surveys, remapping)                                   (was approve)
--   Messages  → Edit message templates                                                                (was update)
--   Collections → Verify payments (approve a cashier's payments, verify or dispute a payment)         (was update)
-- Nobody loses access: each new power goes to the roles (and per-user changes) that had the power it came from, as in
-- 0240 and 0322. Only the functions doing that task switch to the new power. (Settings security and the old-LRMIS
-- accounting import were left out: Settings can't be changed in the website, and the import is Super Admin only.)

insert into public.permissions (key, module, action, is_special, description_en, description_so, sort)
values ('valuation.rates', 'valuation', 'rates', true, 'Set neighbourhood rates and re-bill a neighbourhood', 'Dejin qiimaha xaafadaha oo dib u biilee xaafad', 413),
       ('valuation.grades', 'valuation', 'grades', true, 'Change property grades and building types', 'Beddel heerarka hantida iyo noocyada dhismaha', 414),
       ('valuation.fees', 'valuation', 'fees', true, 'Change fees, transfer types and owner types', 'Beddel khidmadaha, noocyada wareejinta iyo milkiilayaasha', 415),
       ('surveys.assign', 'surveys', 'assign', true, 'Give survey zones, surveys and remapping to surveyors', 'U dir sahamiyaasha aagagga, sahamada iyo dib-u-sawirka', 416),
       ('messages.templates', 'messages', 'templates', true, 'Edit message templates', 'Wax ka beddel qaababka fariimaha', 417),
       ('reconciliation.verify', 'reconciliation', 'verify', true, 'Verify, approve or dispute payments', 'Hubi, ansixi ama diid lacag-bixinnada', 418)
on conflict (key) do nothing;

create temporary table power_from (new_key text, old_key text) on commit drop;
insert into power_from values
  ('valuation.rates', 'valuation.update'),
  ('valuation.grades', 'valuation.update'),
  ('valuation.fees', 'valuation.update'),
  ('surveys.assign', 'surveys.approve'),
  ('messages.templates', 'messages.update'),
  ('reconciliation.verify', 'reconciliation.update');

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

-- The functions that do each task ask for its new power (every mention of the old power in them is about that task).
do $do$
declare
  r record;
  d text;
begin
  for r in select * from (values
      ('neighbourhood_grade_prices_save', 'valuation.update', 'valuation.rates'),
      ('neighbourhood_rebill', 'valuation.update', 'valuation.rates'),
      ('valuation_set_rate', 'valuation.update', 'valuation.rates'),
      ('assert_rate_editable', 'valuation.update', 'valuation.rates'),
      ('valuation_save_grade', 'valuation.update', 'valuation.grades'),
      ('valuation_delete_grade', 'valuation.update', 'valuation.grades'),
      ('building_type_save', 'valuation.update', 'valuation.grades'),
      ('building_type_delete', 'valuation.update', 'valuation.grades'),
      ('valuation_save_fee_type', 'valuation.update', 'valuation.fees'),
      ('valuation_delete_fee_type', 'valuation.update', 'valuation.fees'),
      ('transfer_type_save', 'valuation.update', 'valuation.fees'),
      ('transfer_type_delete', 'valuation.update', 'valuation.fees'),
      ('owner_type_save', 'valuation.update', 'valuation.fees'),
      ('owner_type_delete', 'valuation.update', 'valuation.fees'),
      ('survey_zone_assign', 'surveys.approve', 'surveys.assign'),
      ('survey_assign', 'surveys.approve', 'surveys.assign'),
      ('can_assign_remap', 'surveys.approve', 'surveys.assign'),
      ('message_template_update', 'messages.update', 'messages.templates'),
      ('payment_verify', 'reconciliation.update', 'reconciliation.verify'),
      ('pos_cashier_approve', 'reconciliation.update', 'reconciliation.verify'),
      ('payment_dispute', 'reconciliation.update', 'reconciliation.verify'),
      ('approvals_inbox', 'reconciliation.update', 'reconciliation.verify')
    ) v(fn, old_key, new_key) loop
    select pg_get_functiondef(p.oid) into d
      from pg_proc p where p.proname = r.fn and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace);
    if d is null or position('''' || r.old_key || '''' in d) = 0 then
      raise exception '%: % not found', r.fn, r.old_key;
    end if;
    execute replace(d, '''' || r.old_key || '''', '''' || r.new_key || '''');
  end loop;
end $do$;
