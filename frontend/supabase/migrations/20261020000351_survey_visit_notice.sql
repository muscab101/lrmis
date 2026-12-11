-- When a surveyor saves new land, its owner gets a text (owner, 2026-12-11): come to the district office within
-- 3 days to complete the land's registration. One template, in Somali and English (the owner's language), shown and
-- editable under Messages → Templates. Sent once per land and owner; never to DEMO owners (queue_message).
insert into public.message_templates (code, channel, body_so, body_en, description, is_system, active)
values ('survey_visit_notice', 'sms',
        'LRMIS: Mudane {name}, dhulkaaga {pun} ({house_no}) waa la sahamiyay. Fadlan imow xafiiska degmada {district} {days} maalmood gudahood (ugu dambayn {deadline}) si aad u dhammaystirto diiwaangelinta dhulkaaga.',
        'LRMIS: Dear {name}, your land {pun} ({house_no}) has been surveyed. Please come to the {district} district office within {days} days (by {deadline}) to complete your land registration.',
        'Sent to the owner when a surveyor saves new land.', true, true)
on conflict (code) do nothing;

insert into public.settings (key, value, is_public, description)
values ('messages.survey_visit_days', '3'::jsonb, false, 'Days the owner has to come to the district office after the survey')
on conflict (key) do nothing;

-- New land saved by a surveyor gets its owner in the same step: text each owner then.
create or replace function private.on_survey_owner_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pc record;
  pa record;
  v_days int := greatest(coalesce(private.setting_int('messages.survey_visit_days', 3), 3), 1);
begin
  if new.valid_to is not null or new.role = 'manager' then
    return new;
  end if;
  select p.id, p.pun, p.house_no, p.district_id, p.status, p.created_at, n.code as nb_code, d.name_so, d.name_en
    into pc
    from public.parcels p
    join public.districts d on d.id = p.district_id
    left join public.neighbourhoods n on n.id = p.neighbourhood_id
   where p.id = new.parcel_id;
  -- Only land saved just now (in this same step) and not registered yet.
  if pc.id is null or pc.status not in ('draft', 'surveyed') or pc.created_at <> now() then
    return new;
  end if;
  select id, phone into pa from public.parties where id = new.party_id;
  perform private.queue_message('survey_visit_notice', pa.phone, pa.id, private.party_lang(pa.id),
    jsonb_build_object(
      'name', (select full_name from public.parties where id = pa.id),
      'pun', coalesce(pc.pun, ''),
      'house_no', coalesce(nullif(trim(concat_ws(' ', pc.nb_code, pc.house_no)), ''), '—'),
      'district', case when private.party_lang(pa.id) = 'en' then pc.name_en else pc.name_so end,
      'days', v_days,
      'deadline', to_char(current_date + v_days, 'DD/MM/YYYY')),
    pc.district_id, 'parcel', pc.id, 'survey_visit:' || pc.id || ':' || pa.id);
  return new;
end;
$$;

drop trigger if exists survey_visit_notice on public.parcel_owners;
create trigger survey_visit_notice after insert on public.parcel_owners
  for each row execute function private.on_survey_owner_added();
