-- One power per report type (2026-12-01, at the user's request: report types as extra powers on Reports). Before,
-- Reports → view opened all 24 reports (Staff work also needed Audit → view). Now each report has its own power,
-- shown as an extra on the Reports row; Reports → view still opens the page and its shared parts (summaries,
-- comparisons, account totals). Nobody loses a report: every role (and per-user change) with Reports → view gets all
-- of them — Staff work only where Audit → view is held too, as before. Each report's function also asks for its power.

insert into public.permissions (key, module, action, is_special, description_en, description_so, sort)
values ('reports.revenue', 'reports', 'revenue', true, 'Open the report: Revenue', 'Fur warbixinta: Dakhliga', 3100),
       ('reports.billing', 'reports', 'billing', true, 'Open the report: Billed vs collected', 'Fur warbixinta: La biileeyay iyo la ururiyay', 3101),
       ('reports.invoices', 'reports', 'invoices', true, 'Open the report: Invoices', 'Fur warbixinta: Biilasha', 3102),
       ('reports.payments', 'reports', 'payments', true, 'Open the report: Payments', 'Fur warbixinta: Lacag-bixinnada', 3103),
       ('reports.payment_types', 'reports', 'payment_types', true, 'Open the report: Collections by revenue category', 'Fur warbixinta: Ururinta nooc dakhli ahaan', 3104),
       ('reports.certificates', 'reports', 'certificates', true, 'Open the report: Certificates', 'Fur warbixinta: Shahaadooyinka', 3105),
       ('reports.parcels', 'reports', 'parcels', true, 'Open the report: Parcels', 'Fur warbixinta: Dhulalka', 3106),
       ('reports.owners', 'reports', 'owners', true, 'Open the report: Owners & parcels', 'Fur warbixinta: Milkiilayaasha iyo dhulkooda', 3107),
       ('reports.locations', 'reports', 'locations', true, 'Open the report: Locations', 'Fur warbixinta: Goobaha', 3108),
       ('reports.arrears', 'reports', 'arrears', true, 'Open the report: Arrears', 'Fur warbixinta: Deymaha', 3109),
       ('reports.collection', 'reports', 'collection', true, 'Open the report: Collection rate', 'Fur warbixinta: Heerka ururinta', 3110),
       ('reports.income', 'reports', 'income', true, 'Open the report: Income & outgoings', 'Fur warbixinta: Dakhliga iyo kharashka', 3111),
       ('reports.registrations', 'reports', 'registrations', true, 'Open the report: Registrations', 'Fur warbixinta: Diiwaangelinta', 3112),
       ('reports.cashiers', 'reports', 'cashiers', true, 'Open the report: Cashiers', 'Fur warbixinta: Khasnajiyada', 3113),
       ('reports.collections', 'reports', 'collections', true, 'Open the report: Daily, weekly & monthly collections', 'Fur warbixinta: Ururinta maalinlaha, toddobaadlaha iyo bishii', 3114),
       ('reports.collections_cashier', 'reports', 'collections_cashier', true, 'Open the report: Collections by cashier', 'Fur warbixinta: Ururinta khasnaji ahaan', 3115),
       ('reports.shortages', 'reports', 'shortages', true, 'Open the report: Cashier shortages & excess', 'Fur warbixinta: Yaraanshaha iyo dheeraadka khasnajiyada', 3116),
       ('reports.unreconciled', 'reports', 'unreconciled', true, 'Open the report: Unreconciled transactions', 'Fur warbixinta: Lacag-bixinno aan la isku dheelitirin', 3117),
       ('reports.transfers', 'reports', 'transfers', true, 'Open the report: Transfers', 'Fur warbixinta: Wareejinta', 3118),
       ('reports.demolished', 'reports', 'demolished', true, 'Open the report: Demolished houses', 'Fur warbixinta: Guryaha la dumiyay', 3119),
       ('reports.survey_zones', 'reports', 'survey_zones', true, 'Open the report: Survey zones', 'Fur warbixinta: Aagagga sahanka', 3120),
       ('reports.certificate_status', 'reports', 'certificate_status', true, 'Open the report: This year''s certificates', 'Fur warbixinta: Shahaadooyinka sannadkan', 3121),
       ('reports.staff_activity', 'reports', 'staff_activity', true, 'Open the report: Staff work', 'Fur warbixinta: Shaqada shaqaalaha', 3122),
       ('reports.messages', 'reports', 'messages', true, 'Open the report: SMS & messages', 'Fur warbixinta: SMS iyo fariimaha', 3123)
on conflict (key) do nothing;

create temporary table report_powers (key text) on commit drop;
insert into report_powers values ('reports.revenue'), ('reports.billing'), ('reports.invoices'), ('reports.payments'), ('reports.payment_types'), ('reports.certificates'), ('reports.parcels'), ('reports.owners'), ('reports.locations'), ('reports.arrears'), ('reports.collection'), ('reports.income'), ('reports.registrations'), ('reports.cashiers'), ('reports.collections'), ('reports.collections_cashier'), ('reports.shortages'), ('reports.unreconciled'), ('reports.transfers'), ('reports.demolished'), ('reports.survey_zones'), ('reports.certificate_status'), ('reports.staff_activity'), ('reports.messages');

-- Roles: everyone with Reports → view; Staff work only with Audit → view as well.
insert into public.role_permissions (role_id, permission_key)
select distinct r.id, p.key
  from public.roles r cross join report_powers p
 where not r.grants_all
   and exists (select 1 from public.role_permissions x where x.role_id = r.id and x.permission_key = 'reports.view')
   and (p.key <> 'reports.staff_activity'
        or exists (select 1 from public.role_permissions x where x.role_id = r.id and x.permission_key = 'audit.view'))
on conflict do nothing;

update public.roles r
   set default_permissions = array(select distinct x from unnest(r.default_permissions || array(
         select p.key from report_powers p
          where p.key <> 'reports.staff_activity' or 'audit.view' = any (r.default_permissions))) x)
 where not r.grants_all and 'reports.view' = any (r.default_permissions);

-- Per-user changes to Reports → view carry over the same way.
insert into public.user_permission_overrides (user_id, permission_key, allow, created_by)
select o.user_id, p.key, o.allow, o.created_by
  from public.user_permission_overrides o cross join report_powers p
 where o.permission_key = 'reports.view'
on conflict do nothing;

-- Each report's function asks for its own power, right after the shared report check.
-- (Not report_income_expense: the Reports overview, open to everyone with Reports → view, uses it too; the Income &
-- outgoings report itself is limited by its power on the page and in exports.)
do $do$
declare
  r record;
  d text;
  n text;
begin
  for r in select * from (values
      ('report_revenue', 'reports.revenue'),
      ('report_revenue_detail', 'reports.revenue'),
      ('report_billing', 'reports.billing'),
      ('report_invoices', 'reports.invoices'),
      ('report_payments', 'reports.payments'),
      ('report_payment_types', 'reports.payment_types'),
      ('report_certificates', 'reports.certificates'),
      ('report_parcels', 'reports.parcels'),
      ('report_owners', 'reports.owners'),
      ('report_locations', 'reports.locations'),
      ('report_arrears', 'reports.arrears'),
      ('report_collection', 'reports.collection'),
      ('report_registrations', 'reports.registrations'),
      ('report_cashiers', 'reports.cashiers'),
      ('report_collections', 'reports.collections'),
      ('report_collections_cashier', 'reports.collections_cashier'),
      ('report_cashier_shortages', 'reports.shortages'),
      ('report_unreconciled', 'reports.unreconciled'),
      ('report_transfers', 'reports.transfers'),
      ('report_demolished', 'reports.demolished'),
      ('report_survey_zones', 'reports.survey_zones'),
      ('report_certificate_status', 'reports.certificate_status'),
      ('report_staff_activity', 'reports.staff_activity'),
      ('report_messages', 'reports.messages')
    ) v(fn, key) loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = r.fn and p.pronamespace = 'public'::regnamespace;
    if d is null or d !~ 'private\.assert_report\([^)]*\);' then
      raise exception '%: report check not found', r.fn;
    end if;
    n := regexp_replace(d, 'private\.assert_report\(([^)]*)\);',
                        'private.assert_report(\1);' || chr(10) || '  perform private.assert_permission(' || quote_literal(r.key) || ');');
    execute n;
  end loop;
end $do$;
