-- My land, Messages (owner, 2026-12-11): every owner follows their land from the field to the next bill: surveyed
-- (come to the district within 3 days), registered, each bill, each payment, certificate ready, and when the next bill
-- comes (its tax day, or a year after its last bill). Bills are dated on their issue date. Two new templates (registered, next bill), editable under Messages -> Templates. Page-only: nothing is texted.
insert into public.message_templates (code, channel, body_so, body_en, description, is_system, active) values
  ('parcel_registered', 'sms',
   'LRMIS: Hambalyo {name}, dhulkaaga {pun} waa la diiwaangeliyay ({date}). Biilasha waxaad ku bixin kartaa online ama xafiiska degmada.',
   'LRMIS: Congratulations {name}, your land {pun} was registered on {date}. You can pay its bills online or at the district office.',
   'Shown to the owner when their land is registered.', true, true),
  ('next_bill_notice', 'sms',
   'LRMIS: {name}, biilka xiga ee dhulka {pun} wuxuu soo bixi doonaa {date}.',
   'LRMIS: {name}, the next bill for land {pun} will be issued on {date}.',
   'Shown to the owner: when the next bill for their land comes.', true, true)
on conflict (code) do nothing;

do $do$
declare
  v_def text := pg_get_functiondef('public.citizen_overview()'::regprocedure);
  v_from int := position($a$'messages', coalesce($a$ in v_def);
  v_to int := position($b$'payments', coalesce($b$ in v_def);
  v_new text := $n$'messages', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'body', x.body, 'status', x.status, 'created_at', x.created_at,
          'parcel_id', x.parcel_id, 'pun', (select pp.pun from public.parcels pp where pp.id = x.parcel_id)) order by x.created_at desc)
        from (select * from (
          select m.id::text as id, m.body, m.status::text as status, m.created_at,
                 case m.related_kind
                   when 'parcel' then m.related_id
                   when 'document' then (select d.parcel_id from public.issued_documents d where d.id = m.related_id)
                   when 'payment' then (select y.parcel_id from public.payments y where y.id = m.related_id)
                   when 'invoice' then (select i.parcel_id from public.invoices i where i.id = m.related_id) end as parcel_id
            from public.messages m where m.party_id in (select id from me)
          union all
          select i.id::text,
                 case when (select private.party_lang(id) from me limit 1) = 'en'
                   then 'LRMIS: ' || ft.name_en || ' for land ' || coalesce(pc.pun, '') || ' is $' || to_char(i.total, 'FM999,999,990.00')
                        || ', due ' || to_char(i.due_date, 'DD/MM/YYYY') || '. Bill ' || i.number || '.'
                   else 'LRMIS: ' || ft.name_so || ' dhulka ' || coalesce(pc.pun, '') || ' waa $' || to_char(i.total, 'FM999,999,990.00')
                        || ', waxaa la bixinayaa ' || to_char(i.due_date, 'DD/MM/YYYY') || '. Biil ' || i.number || '.' end,
                 'notice', i.issue_date::timestamptz, pc.id
            from public.invoices i join my_parcels pc on pc.id = i.parcel_id join public.fee_types ft on ft.id = i.fee_type_id
           where i.status <> 'cancelled' and not (pc.status in ('draft', 'surveyed', 'verified')
                  or exists (select 1 from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                              where po.parcel_id = pc.id and po.valid_to is null and po.party_id in (select id from me)
                                and pa.registered_at is null))
             and not exists (select 1 from public.messages m where m.related_id = i.id and m.party_id in (select id from me))
          union all
          select y.id::text, private.render_template('payment_receipt', (select private.party_lang(id) from me limit 1),
                   jsonb_build_object('amount', to_char(y.amount_base, 'FM999,999,990.00'), 'receipt', y.receipt_no, 'pun', pc.pun)),
                 'notice', y.received_at, pc.id
            from public.payments y join my_parcels pc on pc.id = y.parcel_id
           where y.status = 'completed' and not (pc.status in ('draft', 'surveyed', 'verified')
                  or exists (select 1 from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                              where po.parcel_id = pc.id and po.valid_to is null and po.party_id in (select id from me)
                                and pa.registered_at is null))
             and not exists (select 1 from public.messages m where m.related_id = y.id and m.party_id in (select id from me))
          union all
          select d.id::text, private.render_template('certificate_ready', (select private.party_lang(id) from me limit 1),
                   jsonb_build_object('pun', pc.pun, 'serial', d.serial)),
                 'notice', d.issued_at, pc.id
            from public.issued_documents d join my_parcels pc on pc.id = d.parcel_id
           where d.type = 'certificate' and d.status = 'valid'
             and not exists (select 1 from public.messages m where m.related_id = d.id and m.party_id in (select id from me))
          union all
          select pc.id::text || ':survey', private.render_template('survey_visit_notice', (select private.party_lang(id) from me limit 1),
                   jsonb_build_object('name', (select pa.full_name from public.parties pa where pa.id in (select id from me) limit 1),
                     'pun', coalesce(pc.pun, ''),
                     'house_no', coalesce(nullif(trim(concat_ws(' ', (select n.code from public.neighbourhoods n where n.id = pc.neighbourhood_id), pc.house_no)), ''), '—'),
                     'district', (select case when (select private.party_lang(id) from me limit 1) = 'en' then dd.name_en else dd.name_so end
                                    from public.districts dd where dd.id = pc.district_id),
                     'days', greatest(coalesce(private.setting_int('messages.survey_visit_days', 3), 3), 1),
                     'deadline', to_char(coalesce((select min(h.at) from public.parcel_history h where h.parcel_id = pc.id and h.action = 'field_land_created'), pc.created_at)::date + greatest(coalesce(private.setting_int('messages.survey_visit_days', 3), 3), 1), 'DD/MM/YYYY'))),
                 'notice', coalesce((select min(h.at) from public.parcel_history h where h.parcel_id = pc.id and h.action = 'field_land_created'), pc.created_at), pc.id
            from my_parcels pc
           where (exists (select 1 from public.parcel_history h where h.parcel_id = pc.id and h.action = 'field_land_created') or (pc.status in ('draft', 'surveyed', 'verified')
                  or exists (select 1 from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                              where po.parcel_id = pc.id and po.valid_to is null and po.party_id in (select id from me)
                                and pa.registered_at is null)))
             and not exists (select 1 from public.messages m where m.related_id = pc.id and m.party_id in (select id from me))
          union all
          select pc.id::text || ':registered', private.render_template('parcel_registered', (select private.party_lang(id) from me limit 1),
                   jsonb_build_object('name', (select pa.full_name from public.parties pa where pa.id in (select id from me) limit 1), 'pun', coalesce(pc.pun, ''), 'date', to_char(pc.registered_at, 'DD/MM/YYYY'))),
                 'notice', pc.registered_at, pc.id
            from my_parcels pc
           where pc.registered_at is not null and not (pc.status in ('draft', 'surveyed', 'verified')
                  or exists (select 1 from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                              where po.parcel_id = pc.id and po.valid_to is null and po.party_id in (select id from me)
                                and pa.registered_at is null))
          union all
          select pc.id::text || ':next', private.render_template('next_bill_notice', (select private.party_lang(id) from me limit 1),
                   jsonb_build_object('name', (select pa.full_name from public.parties pa where pa.id in (select id from me) limit 1), 'pun', coalesce(pc.pun, ''),
                     'date', to_char(coalesce(private.next_anniversary(pc.tax_anniversary),
                       (select (max(i.issue_date) + interval '1 year')::date from public.invoices i
                         where i.parcel_id = pc.id and i.status <> 'cancelled' and i.topup_of is null
                        having max(i.issue_date) + interval '1 year' > current_date)), 'DD/MM/YYYY'))),
                 'upcoming', now(), pc.id
            from my_parcels pc
           where coalesce(private.next_anniversary(pc.tax_anniversary),
                       (select (max(i.issue_date) + interval '1 year')::date from public.invoices i
                         where i.parcel_id = pc.id and i.status <> 'cancelled' and i.topup_of is null
                        having max(i.issue_date) + interval '1 year' > current_date)) is not null
             and pc.building_state is distinct from 'demolished' and not (pc.status in ('draft', 'surveyed', 'verified')
                  or exists (select 1 from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                              where po.parcel_id = pc.id and po.valid_to is null and po.party_id in (select id from me)
                                and pa.registered_at is null))
        ) u where u.body is not null order by u.created_at desc limit 40) x), '[]'::jsonb),
    $n$;
begin
  if v_from = 0 or v_to = 0 or v_to < v_from then
    raise exception 'citizen_overview: messages part not found';
  end if;
  execute substr(v_def, 1, v_from - 1) || v_new || substr(v_def, v_to);
end;
$do$;
