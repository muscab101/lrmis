-- Undo the speed changes of 2026-11-28/29 (2026-11-30, at the user's request: "re-back as originally").
-- Puts back the functions as they were before 0303–0307 (taken from migrations up to 0302), removes the two read
-- helpers added for speed (0307 parcel_stage_counts, 0315 single_buildings) and the indexes of 0311, and returns the
-- signed-in users' statement time limit to 8 s. (0309's dashboard indexes were already undone by 0310.)

-- Original parcel_tile(integer,integer,integer)
CREATE OR REPLACE FUNCTION public.parcel_tile(p_z integer, p_x integer, p_y integer)
 RETURNS bytea
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'extensions'
AS $function$
declare
  v_env geometry := st_tileenvelope(p_z, p_x, p_y);
  v bytea;
  v_pins bytea;
  v_all boolean;
  v_districts uuid[];
begin
  if p_z < 11 or p_z > 22 or not public.has_permission('map.view') then
    return ''::bytea;
  end if;
  v_all := private.user_has_all_districts(auth.uid());
  v_districts := private.user_district_ids(auth.uid());
  if p_z >= 13 then
    select st_asmvt(t.*, 'parcels') into v from (
      select st_asmvtgeom(st_transform(p.geom, 3857), v_env) as geom, p.id::text as id, p.pun, p.status::text as status,
             p.land_use::text as land_use, p.area_m2::float8 as area_m2, p.application_id::text as application_id,
             p.geom_provisional as provisional, p.building_state = 'demolished' as demolished,
             exists (select 1 from public.invoices i join public.parcels o on o.id = i.parcel_id
                      where (o.id = p.id or o.parent_id = p.id) and i.status in ('issued', 'partially_paid')) as owing
      from public.parcels p
      where p.deleted_at is null and p.parent_id is null and p.status <> 'archived' and (not p.geom_provisional or p.status = 'registered')
        and p.geom && st_transform(v_env, 4326)
        and (v_all or p.district_id = any (v_districts))) t;
  end if;
  select st_asmvt(t.*, 'parcel_pins') into v_pins from (
    select st_asmvtgeom(st_transform(case when st_contains(p.geom, st_centroid(p.geom)) then st_centroid(p.geom) else st_pointonsurface(p.geom) end, 3857), v_env) as geom, p.id::text as id, p.pun, p.house_no,
           exists (select 1 from public.invoices i join public.parcels o on o.id = i.parcel_id
                    where (o.id = p.id or o.parent_id = p.id) and i.status in ('issued', 'partially_paid')) as owing,
           p.building_state = 'demolished' as demolished,
           p.status in ('draft', 'surveyed', 'verified') as partial
    from public.parcels p
    where p.deleted_at is null and p.parent_id is null and p.status <> 'archived' and p.geom is not null
      and p.geom && st_transform(v_env, 4326)
      and (v_all or p.district_id = any (v_districts))) t;
  return coalesce(v, ''::bytea) || coalesce(v_pins, ''::bytea);
end;
$function$;

-- Original private.next_receipt_no(text,integer)
CREATE OR REPLACE FUNCTION private.next_receipt_no(p_prefix text, p_year integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_scope text := 'RCP-' || p_prefix || '-' || p_year;
  v_base text := p_prefix || '-' || p_year || '-';
  v_used int;
  v_no text;
begin
  insert into public.serial_counters (scope) values (v_scope) on conflict do nothing;
  select coalesce(max(nullif(regexp_replace(substr(receipt_no, length(v_base) + 1), '\D', '', 'g'), '')::int), 0) into v_used
    from public.payments where receipt_no like v_base || '%';
  update public.serial_counters set last_serial = greatest(last_serial, v_used) where scope = v_scope;
  loop
    v_no := v_base || lpad(private.next_serial(v_scope)::text, 6, '0');
    exit when not exists (select 1 from public.payments where receipt_no = v_no);
  end loop;
  return v_no;
end;
$function$;

-- Original search_parcels(text,integer,text,uuid)
CREATE OR REPLACE FUNCTION public.search_parcels(p_q text, p_limit integer DEFAULT 20, p_stage text DEFAULT NULL::text, p_neighbourhood uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, pun text, status parcel_status, area_m2 numeric, district text, neighbourhood text, owners text, created_at timestamp with time zone, house_no text, govt_receipt_no text, invoice text, balance numeric, locked_at timestamp with time zone, lock_reason text, application_number text, district_en text, neighbourhood_en text, plot_no text, building_state text, parent_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with owing as (
    -- Land with an unpaid bill (itself or one of its flats), worked out once for the Paid and Not paid tabs.
    -- (a flat with an unpaid bill is owing, and so is its building)
    select x.land_id
      from public.invoices i join public.parcels c on c.id = i.parcel_id
      cross join lateral (values (c.id), (c.parent_id)) x(land_id)
     where p_stage in ('paid', 'owing') and i.status in ('issued', 'partially_paid') and i.balance > 0 and c.deleted_at is null
       and x.land_id is not null
     group by 1
  ), picked as (
    select p.* from public.parcels p
      left join public.applications a on a.id = p.application_id
     where p.deleted_at is null and p.status <> 'archived' and p.layout = 'house'
       and (p_neighbourhood is null or p.neighbourhood_id = p_neighbourhood)
       -- Partial registration: not registered yet; every other tab: registered land (Demolished: demolished only).
       and (p_stage is null
            or (p_stage = 'draft' and p.status in ('draft', 'surveyed', 'verified'))
            or (p_stage in ('registered', 'paid', 'owing', 'demolished') and p.status not in ('draft', 'surveyed', 'verified')))
       and (p_stage is distinct from 'demolished' or p.building_state = 'demolished')
       and (p_stage is distinct from 'owing' or p.id in (select land_id from owing))
       and (p_stage is distinct from 'paid' or p.id not in (select land_id from owing))
       and (coalesce(trim(p_q), '') = ''
            or (p.pun ilike '%' || trim(p_q) || '%' or coalesce(p.pun_old, '') ilike '%' || trim(p_q) || '%')
            or p.account_no ilike trim(p_q) || '%'
            or p.house_no ilike trim(p_q) || '%'
            or p.govt_receipt_no ilike trim(p_q) || '%'
            or a.number ilike trim(p_q) || '%'
            or exists (select 1 from public.invoices i where i.parcel_id = p.id and i.number ilike trim(p_q) || '%')
            or exists (select 1 from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                        where po.parcel_id = p.id and po.valid_to is null and pa.full_name ilike '%' || trim(p_q) || '%')
            or exists (select 1 from public.application_parties ap join public.parties pa on pa.id = ap.party_id
                        where ap.application_id = p.application_id and pa.full_name ilike '%' || trim(p_q) || '%'))
     order by p.created_at desc
     limit least(greatest(p_limit, 1), 5000)
  ), family as (
    -- Each listed land and its flats.
    select p.id as land_id, p.id as pid, true as live from picked p
    union all
    select p.id, c.id, c.status <> 'archived' from picked p join public.parcels c on c.parent_id = p.id and c.deleted_at is null
  ), owner_names as (
    select f.land_id, string_agg(distinct pa.full_name, ', ') as names
      from family f join public.parcel_owners po on po.parcel_id = f.pid and po.valid_to is null
      join public.parties pa on pa.id = po.party_id
     where f.live
     group by 1
  ), applicant_names as (
    select p.id as land_id, string_agg(pa.full_name, ', ' order by ap.share_pct desc nulls last) as names
      from picked p join public.application_parties ap on ap.application_id = p.application_id and ap.role in ('owner', 'co_owner')
      join public.parties pa on pa.id = ap.party_id
     group by 1
  ), balances as (
    select f.land_id, sum(i.balance) as balance
      from family f join public.invoices i on i.parcel_id = f.pid and i.status in ('issued', 'partially_paid')
     group by 1
  ), last_bill as (
    select distinct on (i.parcel_id) i.parcel_id, i.number
      from picked p join public.invoices i on i.parcel_id = p.id and i.status <> 'cancelled'
     order by i.parcel_id, (i.status in ('issued', 'partially_paid')) desc, i.created_at desc
  )
  select p.id, p.pun, p.status, p.area_m2, d.name_so, n.name_so,
         coalesce(o.names, an.names), p.created_at, p.house_no, p.govt_receipt_no,
         lb.number, coalesce(b.balance, 0),
         p.locked_at, p.lock_reason, a.number, d.name_en, n.name_en, p.plot_no, p.building_state, p.parent_id
    from picked p
    join public.districts d on d.id = p.district_id
    left join public.neighbourhoods n on n.id = p.neighbourhood_id
    left join public.applications a on a.id = p.application_id
    left join owner_names o on o.land_id = p.id
    left join applicant_names an on an.land_id = p.id
    left join balances b on b.land_id = p.id
    left join last_bill lb on lb.parcel_id = p.id
   order by p.created_at desc;
$function$;

drop function if exists public.parcel_stage_counts();
drop function if exists public.single_buildings(text, boolean, text, int, int);

drop index if exists public.journal_entries_reverses_idx;
drop index if exists public.journal_entries_reversed_by_idx;
drop index if exists public.issued_documents_print_fee_invoice_idx;

alter role authenticated set statement_timeout = '8s';
notify pgrst, 'reload config';
