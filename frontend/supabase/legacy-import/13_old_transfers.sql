-- The old LRMIS land transfers (LRMIS_land_transfers.json, 1,509 rows), run on the live database on 18 Dec 2026.
-- Result: 1,507 transfers (OLD-TRF-nnnn), today's owner changed on 1,320 lands, 1,166 new owner records.
-- Input: public.old_transfers_staging (one json row per transfer, matched beforehand to the old owner list and to the
-- phone on each land's latest bill), dropped afterwards. What changed, for undoing: backup_20261218.transfer_owner_changes.
-- Certificates were left as they were (user decision). Needs migration 0382.
create schema if not exists backup_20261218;
revoke all on schema backup_20261218 from public, anon, authenticated;
create or replace function private.import_old_transfers() returns jsonb language plpgsql security definer set search_path to '' as $f$
declare r jsonb;
begin
  if exists (select 1 from public.transfers where kind = 'old_system') then raise exception 'already imported'; end if;
  -- Every transfer, with the land and its owner today.
  create temp table w on commit drop as
  select gen_random_uuid() tid, (d ->> 'id')::int old_id, d ->> 'raw' raw, (d ->> 'date')::date dt, d ->> 'old' old_name, d ->> 'new' new_name,
         d ->> 'act' act, d ->> 'why' why, d ->> 'nid' nid, d ->> 'name' nm, d ->> 'phone' ph, d ->> 'ophone' oph, d ->> 'oid' oid,
         d ->> 'mother' mother, d ->> 'address' addr, (d ->> 'dob')::date dob,
         p.id pid, p.district_id, o.id po_id, o.party_id cur_id, o.valid_from, c.full_name cur_name, c.phone cur_phone, c.legacy_id cur_legacy, null::uuid new_id
    from public.old_transfers_staging s
    join public.parcels p on p.pun = s.d ->> 'pun' and p.deleted_at is null
    join public.parcel_owners o on o.parcel_id = p.id and o.valid_to is null
    join public.parties c on c.id = o.party_id;
  if (select count(*) <> count(distinct old_id) from w) then raise exception 'land with several owners'; end if;
  update w set act = 'history', why = 'the site already had the new owner' where act = 'move' and lower(cur_name) = lower(nm);
  -- The new owner: the same old owner number, else the same name and phone, else a new record.
  update w set new_id = q.id from public.parties q where act = 'move' and q.legacy_id = nid and q.deleted_at is null;
  update w set new_id = (select q.id from public.parties q where q.phone = w.ph and lower(q.full_name) = lower(w.nm) and q.deleted_at is null order by q.created_at limit 1)
   where act = 'move' and new_id is null;
  create temp table np on commit drop as
  select distinct on (lower(nm), ph) gen_random_uuid() id, nid, nm, ph, mother, addr, dob, district_id, greatest(valid_from, coalesce(dt, current_date)) since
    from w where act = 'move' and new_id is null order by lower(nm), ph, old_id;
  insert into public.parties (id, full_name, phone, mother_name, address, date_of_birth, district_id, legacy_id, created_at, registered_at)
  select id, nm, ph, mother, addr, dob, district_id, nid, since, since from np;
  update w set new_id = np.id from np where w.act = 'move' and w.new_id is null and lower(np.nm) = lower(w.nm) and np.ph is not distinct from w.ph;
  if exists (select 1 from w where act = 'move' and (new_id is null or new_id = cur_id)) then raise exception 'new owner missing'; end if;

  insert into public.transfers (id, number, parcel_id, district_id, kind, from_owners, to_owners, status, note, created_at, submitted_at, decided_at)
  select tid, 'OLD-TRF-' || lpad(old_id::text, 4, '0'), pid, district_id, 'old_system',
         jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('party_id', case when act = 'move' or lower(cur_name) = lower(old_name) then cur_id end, 'full_name', old_name, 'role', 'owner', 'share_pct', 100))),
         jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('party_id', new_id, 'full_name', new_name, 'role', 'owner', 'share_pct', 100))),
         'approved',
         concat_ws(' ', 'Old LRMIS transfer ' || old_id || '.', case when dt is null then 'The old system has no real date for it (' || raw || ').' end,
                   case when why is not null then 'Today''s owner was not changed: ' || why || '.' end),
         coalesce(dt + time '09:00', now()), dt + time '09:00', dt + time '09:00'
    from w;
  update public.transfer_events e set at = t.created_at from public.transfers t where t.id = e.transfer_id and t.kind = 'old_system';
  insert into public.transfer_events (transfer_id, kind, note, data, at)
  select tid, 'approved', 'Old LRMIS', '{}', coalesce(dt + time '09:00', now()) from w;
  insert into public.parcel_history (parcel_id, action, note, data, at)
  select w.pid, 'transferred', t.note, jsonb_build_object('transfer_id', w.tid, 'from', t.from_owners, 'to', t.to_owners), t.created_at
    from w join public.transfers t on t.id = w.tid;

  create table backup_20261218.transfer_owner_changes as
  select tid transfer_id, old_id, pid parcel_id, po_id old_parcel_owner_id, cur_id old_party_id, valid_from old_valid_from, cur_phone old_party_phone, new_id new_party_id,
         new_id in (select id from np) new_party_created, (cur_phone = ph and oph is null and cur_legacy = oid) phone_removed
    from w where act = 'move';
  update public.parcel_owners o set valid_to = greatest(w.valid_from, coalesce(w.dt, current_date)), ended_transfer_id = w.tid from w where w.act = 'move' and o.id = w.po_id;
  insert into public.parcel_owners (parcel_id, party_id, role, share_pct, valid_from, source_transfer_id)
  select pid, new_id, 'owner', 100, greatest(valid_from, coalesce(dt, current_date)), tid from w where act = 'move';
  -- The phone import of 14 Dec gave these previous owners the new owner's number (it came from the land's bills).
  update public.parties q set phone = null from backup_20261218.transfer_owner_changes b where b.phone_removed and q.id = b.old_party_id;

  select jsonb_build_object(
    'transfers', (select count(*) from public.transfers where kind = 'old_system'), 'moved', (select count(*) from w where act = 'move'), 'history_only', (select count(*) from w where act <> 'move'),
    'owners_new', (select count(*) from np), 'owners_reused', (select count(distinct new_id) from w where act = 'move' and new_id not in (select id from np)),
    'phones_removed', (select count(distinct old_party_id) from backup_20261218.transfer_owner_changes where phone_removed),
    'lands_not_one_owner', (select count(*) from (select pid from w group by 1) z where (select count(*) from public.parcel_owners o where o.parcel_id = z.pid and o.valid_to is null) <> 1),
    'events', (select jsonb_object_agg(kind, n) from (select e.kind, count(*) n from public.transfer_events e join w on w.tid = e.transfer_id group by 1) z),
    'history', (select count(*) from public.parcel_history h join w on h.data ->> 'transfer_id' = w.tid::text),
    'valid_certs', (select count(*) from public.issued_documents i join w on w.pid = i.parcel_id and w.act = 'move' where i.type = 'certificate' and i.status = 'valid'),
    'messages', (select count(*) from public.messages where created_at >= now()), 'jobs', (select count(*) from public.jobs where created_at >= now()), 'notices', (select count(*) from public.notifications where created_at >= now())) into r;
  return r;
end $f$;
revoke all on function private.import_old_transfers() from public, anon, authenticated;
-- select private.import_old_transfers();
