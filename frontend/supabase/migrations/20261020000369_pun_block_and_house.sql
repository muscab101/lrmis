-- New plots get their PUN the old LRMIS way: the neighbourhood's 4-digit block + the 2-digit house number
-- (block 0710, house 15 → 071015), the same as the 187,809 plots brought over from the old system.
--  * Each neighbourhood keeps one block (neighbourhoods.pun_block), filled from its old plots. A neighbourhood with no
--    plots yet gets the next free block the first time a plot is numbered there (after 6334 today), kept for good.
--  * The house number must be 1–99, and block + house must not already be a PUN (or an old PUN): saving stops with a
--    sentence for staff instead of making an odd number.
--  * Used by: registering a plot, field land, new building (flats/houses/compound), applications. Merging (spawn_parcel),
--    splitting (parent PUN + letter), the old accounting import and the demo data keep their own numbers.

alter table public.neighbourhoods add column if not exists pun_block text check (pun_block ~ '^\d{4}$');
create unique index if not exists neighbourhoods_pun_block_key on public.neighbourhoods (pun_block) where pun_block is not null;

-- Fill: each block goes to the neighbourhood with most of its plots; each neighbourhood then takes its biggest block.
with used as (
  select x.neighbourhood_id nb, left(x.pun, 4) block, count(*) n
    from public.parcels x
   where x.pun ~ '^\d{6}$' and x.parent_id is null and x.deleted_at is null and x.neighbourhood_id is not null
   group by 1, 2
), owner as (
  select distinct on (block) block, nb, n from used order by block, n desc, nb
), pick as (
  select distinct on (nb) nb, block from owner order by nb, n desc, block
)
update public.neighbourhoods n set pun_block = pick.block from pick where n.id = pick.nb and n.pun_block is null;

comment on column public.neighbourhoods.pun_block is
  'The 4-digit block at the start of this neighbourhood''s PUNs (block + 2-digit house number). Filled from the old LRMIS plots; new neighbourhoods get the next free block when their first plot is numbered.';

-- The neighbourhood's block, giving it the next free one if it has none yet.
create or replace function private.pun_block_for(p_neighbourhood uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_block text;
  v_next int;
begin
  select pun_block into v_block from public.neighbourhoods where id = p_neighbourhood;
  if v_block is not null then
    return v_block;
  end if;
  perform pg_advisory_xact_lock(hashtext('pun_block'));
  select pun_block into v_block from public.neighbourhoods where id = p_neighbourhood;
  if v_block is not null then
    return v_block;
  end if;
  select coalesce(max(pun_block::int), 0) + 1 into v_next from public.neighbourhoods;
  loop
    if v_next > 9999 then
      perform private.raise_app_error('CONFLICT', 'pun_blocks_full');
    end if;
    v_block := lpad(v_next::text, 4, '0');
    -- Skip a block some old plot already uses.
    exit when not exists (select 1 from public.parcels where pun between v_block || '00' and v_block || '99' and length(pun) = 6)
          and not exists (select 1 from public.parcels where pun_old like v_block || '__' and length(pun_old) = 6);
    v_next := v_next + 1;
  end loop;
  update public.neighbourhoods set pun_block = v_block where id = p_neighbourhood;
  return v_block;
end;
$$;

-- Block + house number, and the next account number of the district.
create or replace function private.next_pun_house(p_district uuid, p_neighbourhood uuid, p_house text)
returns table(pun text, account_no text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_house text := trim(coalesce(p_house, ''));
  v_pun text;
  v_account int;
begin
  if v_house !~ '^\d{1,2}$' or v_house::int not between 1 and 99 then
    perform private.raise_app_error('VALIDATION', 'pun_house_number');
  end if;
  if p_neighbourhood is null then
    perform private.raise_app_error('VALIDATION', 'neighbourhood');
  end if;
  v_pun := private.pun_block_for(p_neighbourhood) || lpad(v_house::int::text, 2, '0');
  if exists (select 1 from public.parcels p where p.pun = v_pun or p.pun_old = v_pun) then
    perform private.raise_app_error('CONFLICT', 'pun_house_taken');
  end if;
  insert into public.pun_counters (district_id) values (p_district) on conflict do nothing;
  update public.pun_counters set last_account = last_account + 1 where district_id = p_district returning last_account into v_account;
  return query select v_pun,
    private.format_serial(coalesce((select value #>> '{}' from public.settings where key = 'registration.account_format'),
                                   '{district}{serial:7}'),
                          (select code from public.districts where id = p_district),
                          (select code from public.neighbourhoods where id = p_neighbourhood), v_account);
end;
$$;

revoke all on function private.pun_block_for(uuid) from public, anon, authenticated;
revoke all on function private.next_pun_house(uuid, uuid, text) from public, anon, authenticated;

-- Point the staff paths at it. Field land and new buildings saved without a house number get their PUN when registered.
do $$
declare
  r record;
  v_def text;
  v_new text;
begin
  for r in
    select * from (values
      ('private.parcel_register_one(uuid,public.land_use,text)',
       'private.next_pun(v.district_id, v.neighbourhood_id)',
       'private.next_pun_house(v.district_id, v.neighbourhood_id, v.house_no)'),
      ('public.application_register(uuid,public.land_use,text)',
       'private.next_pun(v_parcel.district_id, v_parcel.neighbourhood_id)',
       'private.next_pun_house(v_parcel.district_id, v_parcel.neighbourhood_id, v_parcel.house_no)'),
      ('public.application_register_confirmed(uuid,public.land_use,text)',
       'private.next_pun(v_parcel.district_id, v_parcel.neighbourhood_id)',
       'private.next_pun_house(v_parcel.district_id, v_parcel.neighbourhood_id, v_parcel.house_no)'),
      ('public.field_land_create(jsonb)',
       'select * into v_ids from private.next_pun(v_district, v_nbhd);',
       'if v_house is null then select null::text as pun, null::text as account_no into v_ids; else select * into v_ids from private.next_pun_house(v_district, v_nbhd, v_house); end if;'),
      ('public.land_with_units_create(jsonb)',
       'select * into v_ids from private.next_pun(v_district, v_nbhd);',
       'if v_house is null then select null::text as pun, null::text as account_no into v_ids; else select * into v_ids from private.next_pun_house(v_district, v_nbhd, v_house); end if;')
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text) <> 1 then
      raise exception '% : expected the old call once', r.fn;
    end if;
    v_new := replace(v_def, r.old_text, r.new_text);
    execute v_new;
  end loop;
end;
$$;
