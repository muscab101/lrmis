-- Apartments → Apartment / Storey building lists in one read (2026-11-29). "Still owing" first fetched every owing
-- building's id (2,000+) and sent them back in one URL, which the API refused (400 → the page failed); without it the
-- list took ~13 s. Now the filter, count, page, owners and what each owes come from one query. Runs as the caller, so
-- the access rules still decide which land they see.

create or replace function public.single_buildings(p_q text, p_owing boolean, p_type text, p_offset int, p_limit int)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with owed as (
    select i.parcel_id, sum(i.balance) as owed
      from public.invoices i
     where i.status in ('issued', 'partially_paid') and i.balance > 0
     group by i.parcel_id
  ),
  base as (
    select p.id, p.pun, p.house_no, p.property_type, p.upper_storeys, p.status, p.neighbourhood_id, p.district_id,
           coalesce(o.owed, 0) as owed
      from public.parcels p
      left join owed o on o.parcel_id = p.id
     where p.deleted_at is null and p.layout = 'house' and p.parent_id is null
       and p.property_type = any (case when p_type in ('apartment', 'storey') then array[p_type] else array['apartment', 'storey'] end)
       and (coalesce(p_q, '') = '' or strpos(lower(p.pun), lower(p_q)) > 0 or strpos(lower(coalesce(p.house_no, '')), lower(p_q)) > 0)
       and (not coalesce(p_owing, false) or o.parcel_id is not null)
  ),
  page as (
    select * from base
     order by upper_storeys desc nulls last, pun
     limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', pg.id, 'pun', pg.pun, 'house_no', pg.house_no, 'property_type', pg.property_type,
               'upper_storeys', pg.upper_storeys, 'status', pg.status, 'owed', pg.owed,
               'neighbourhood', case when n.id is not null then jsonb_build_object('code', n.code, 'name_so', n.name_so, 'name_en', n.name_en) end,
               'district', case when d.id is not null then jsonb_build_object('name_so', d.name_so, 'name_en', d.name_en) end,
               'owners', coalesce((select string_agg(pa.full_name, ', ' order by pa.full_name)
                                     from public.parcel_owners po join public.parties pa on pa.id = po.party_id
                                    where po.parcel_id = pg.id and po.valid_to is null), '—'))
             order by pg.upper_storeys desc nulls last, pg.pun)
        from page pg
        left join public.neighbourhoods n on n.id = pg.neighbourhood_id
        left join public.districts d on d.id = pg.district_id), '[]'::jsonb));
$$;
revoke all on function public.single_buildings(text, boolean, text, int, int) from public, anon;
grant execute on function public.single_buildings(text, boolean, text, int, int) to authenticated;
