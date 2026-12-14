-- Certificates brought in from the old LRMIS keep their old 13-character codes (the token in the old PDF link).
-- New certificates still have 12. Accept both on the verify page, WhatsApp/SMS and the assistant.
create or replace function public.verify_document(p_code text)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object(
    'type', d.type, 'status', case when d.status = 'valid' and d.expires_at is not null and d.expires_at < current_date then 'expired' else d.status::text end,
    'serial', d.serial, 'pun', d.snapshot ->> 'pun', 'issued_at', d.issued_at, 'expires_at', d.expires_at,
    'tax_year', case when d.type = 'certificate' then coalesce((d.snapshot ->> 'tax_year')::int, extract(year from d.issued_at)::int) end,
    'paid_in_full', (d.snapshot -> 'paid_in_full')::boolean,
    'district', d.snapshot -> 'district' ->> 'name_so', 'district_en', d.snapshot -> 'district' ->> 'name_en',
    'neighbourhood', d.snapshot -> 'neighbourhood' ->> 'name_so', 'neighbourhood_en', d.snapshot -> 'neighbourhood' ->> 'name_en',
    'area_m2', d.snapshot -> 'area_m2', 'cancelled_at', d.cancelled_at,
    'owners', (select jsonb_agg(regexp_replace(o ->> 'full_name', '(\S)\S*', '\1.', 'g'))
               from jsonb_array_elements(case when d.type = 'id_card' then jsonb_build_array(d.snapshot -> 'holder') else d.snapshot -> 'owners' end) o))
  from public.issued_documents d
  where d.verify_code = upper(trim(p_code)) and length(trim(p_code)) in (12, 13);
$function$;
