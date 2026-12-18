-- Owners search (search_parties): the same matches, order and access rules, without timing out (2026-12-14).
--
-- Why it was slow: the owners' access rule (RLS on parties) runs first, and while it is in force Postgres may not use
-- the name/phone indexes for ilike, like or % (they are not "leakproof"), so every search read all ~176,000 owners
-- with the rule on each — 3 to 9 seconds, over the 8 s limit for common names.
--
-- Now: private.search_party_candidates finds the ids that can match, by index, without the rule; search_parties then
-- reads only those owners, still under the access rule, with exactly the old conditions, order and limit. The
-- candidates are a superset of the old matches (the four tests below cover the four old ones; similarity > 0.35
-- implies full_name % q at the 0.3 threshold), so the results are the same. Checked 2026-12-14 on 15 searches as an
-- all-districts user and 5 searches each as three one-district users: same names, closeness and order; the only
-- differences were people with the identical name tied at the 50-row cut-off, which the old search picked between
-- arbitrarily too. Times: 3–8.4 s before, 2 ms–2.2 s after.

create index if not exists parties_phone_trgm on public.parties using gin (phone extensions.gin_trgm_ops) where deleted_at is null;
create index if not exists parties_id_norm_idx on public.parties (private.normalise_id_number(id_number)) where deleted_at is null;

create or replace function private.search_party_candidates(p_q text) returns uuid[]
language plpgsql stable security definer set search_path to 'extensions' set pg_trgm.similarity_threshold to '0.3' as $f$
declare
  v_t text := trim(p_q);
  v_ph text := regexp_replace(p_q, '[^0-9+]', '', 'g');
  v_nd int := length(regexp_replace(p_q, '[^0-9]', '', 'g'));
  v_idn text := private.normalise_id_number(p_q);
  v_ids uuid[];
begin
  -- Ids only, never shown as they are: search_parties applies the access rule and the exact tests to them.
  select array_agg(distinct c.id) into v_ids from (
    select p.id from public.parties p where p.deleted_at is null and p.full_name ilike '%' || v_t || '%'
    union all
    select p.id from public.parties p where v_nd >= 4 and p.deleted_at is null and p.phone like '%' || v_ph || '%'
    union all
    select p.id from public.parties p where v_idn is not null and p.deleted_at is null and private.normalise_id_number(p.id_number) = v_idn
    union all
    select p.id from public.parties p where p.deleted_at is null and p.full_name % v_t
  ) c;
  return coalesce(v_ids, '{}');
end $f$;

revoke all on function private.search_party_candidates(text) from public, anon;
grant execute on function private.search_party_candidates(text) to authenticated;

-- Same name, arguments, columns and grants as before; runs as the caller, so the access rule still applies.
create or replace function public.search_parties(p_q text, p_limit integer default 20)
returns table(id uuid, kind party_kind, full_name text, mother_name text, id_type id_document_type, id_number text, phone text)
language plpgsql stable set search_path to 'extensions' as $f$
begin
  if coalesce(trim(p_q), '') = '' then
    return query
    select p.id, p.kind, p.full_name, p.mother_name, p.id_type, p.id_number, p.phone
      from public.parties p where p.deleted_at is null
     order by similarity(p.full_name, coalesce(p_q, '')) desc, p.full_name
     limit least(greatest(p_limit, 1), 50);
    return;
  end if;
  return query
  select p.id, p.kind, p.full_name, p.mother_name, p.id_type, p.id_number, p.phone
    from public.parties p
   where p.id = any (private.search_party_candidates(p_q))
     and p.deleted_at is null
     and (p.full_name ilike '%' || trim(p_q) || '%'
          or p.phone like '%' || regexp_replace(p_q, '[^0-9+]', '', 'g') || '%' and length(regexp_replace(p_q, '[^0-9]', '', 'g')) >= 4
          or private.normalise_id_number(p.id_number) = private.normalise_id_number(p_q)
          or similarity(p.full_name, trim(p_q)) > 0.35)
   order by similarity(p.full_name, coalesce(p_q, '')) desc, p.full_name
   limit least(greatest(p_limit, 1), 50);
end $f$;

notify pgrst, 'reload schema';
