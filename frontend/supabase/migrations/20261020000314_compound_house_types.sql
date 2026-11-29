-- A compound has no rate of its own (2026-11-29, at the user's request): "Compound of houses" was tied to the Brick
-- house rate, so every house in a compound was billed as a brick house. A compound holds houses of any type, so each
-- house now has its own house type (Villa, Brick house, Cariish…) and is billed at that type's rate; the compound
-- building type carries no rate.

-- 1. Building types: a compound has no rate; every other kind still needs one.
alter table public.building_types alter column grade_code drop not null;
update public.building_types set grade_code = null where layout = 'compound';
alter table public.building_types add constraint building_types_grade_unless_compound
  check (layout = 'compound' or grade_code is not null);

create or replace function public.building_type_save(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_layout text := coalesce(p ->> 'layout', '');
  -- A compound's houses each have their own type, so a compound has no rate.
  v_grade text := case when v_layout = 'compound' then null else nullif(p ->> 'grade_code', '') end;
begin
  perform private.assert_permission('valuation.update');
  if v_layout not in ('house', 'flats', 'compound') then
    perform private.raise_app_error('VALIDATION', 'building_layout');
  end if;
  if v_layout <> 'compound' and not exists (select 1 from public.property_grades where code = v_grade) then
    perform private.raise_app_error('VALIDATION', 'building_grade');
  end if;
  if v_id is null then
    insert into public.building_types (name_so, name_en, layout, grade_code, active, created_by)
    values (trim(p ->> 'name_so'), trim(p ->> 'name_en'), v_layout, v_grade, coalesce((p ->> 'active')::boolean, true), auth.uid())
    returning id into v_id;
  else
    update public.building_types
       set name_so = trim(p ->> 'name_so'), name_en = trim(p ->> 'name_en'), layout = v_layout, grade_code = v_grade,
           active = coalesce((p ->> 'active')::boolean, active)
     where id = v_id;
    if not found then
      perform private.raise_app_error('NOT_FOUND', 'building_type');
    end if;
  end if;
  return v_id;
exception
  when unique_violation then
    perform private.raise_app_error('CONFLICT', 'building_type_taken');
  when check_violation then
    perform private.raise_app_error('VALIDATION', 'name');
end;
$$;

-- 2. Saving a compound: each house needs its own house type and is billed at it; the compound itself has none.
do $do$
declare
  d text := pg_get_functiondef('public.land_with_units_create'::regproc);
  a1 text := $a$    if v_layout = 'flats' and coalesce(nullif(v_u ->> 'floor', '')::int, -1) not between 0 and v_floors then$a$;
  a2 text := $a$v_house, v_type, v_use, v_land$a$;
  a3 text := $a$case when v_layout = 'flats' then private.flat_grade((v_u ->> 'floor')::int, v_type) else v_type end, v_use,$a$;
begin
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then
    raise exception 'land_with_units_create: anchor not found';
  end if;
  d := replace(d, a1, $b$    if v_layout = 'compound' and not exists (select 1 from public.property_grades g
                                              where g.code = nullif(trim(v_u ->> 'property_type'), '') and g.active and g.code <> 'upper') then
      perform private.raise_app_error('VALIDATION', 'unit_type');
    end if;
$b$ || a1);
  d := replace(d, a2, $b$v_house, case when v_layout = 'compound' then null else v_type end, v_use, v_land$b$);
  d := replace(d, a3, $b$case when v_layout = 'flats' then private.flat_grade((v_u ->> 'floor')::int, v_type) else trim(v_u ->> 'property_type') end, v_use,$b$);
  execute d;
end $do$;

-- 3. A compound with no house type of its own is not "missing" one (its houses have theirs).
do $do$
declare
  d text := pg_get_functiondef('private.parcel_missing'::regproc);
  a1 text := $a$(2, 'property_type', p.parent_id is null and p.property_type is null)$a$;
begin
  if position(a1 in d) = 0 then
    raise exception 'parcel_missing: anchor not found';
  end if;
  execute replace(d, a1, $b$(2, 'property_type', p.parent_id is null and p.layout <> 'compound' and p.property_type is null)$b$);
end $do$;
