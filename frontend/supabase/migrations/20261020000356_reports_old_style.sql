-- Reports like the old LRMIS (owner, 2026-12-12): single-record reports (Land Owner Statement, Parcel Statement,
-- Parcel Card), an owner search for the statement, and one list of issued documents for Certificates and
-- Card applications. All read-only; each checks its own report power and the user's districts.

-- Owners to choose from for the Land Owner Statement: by name, phone or ID number (at most 20).
create or replace function public.report_find_owners(p_q text)
returns table (party_id uuid, full_name text, phone text, lands bigint, district_so text, district_en text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  q text := nullif(btrim(coalesce(p_q, '')), '');
  digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.owners');
  if q is null or length(q) < 3 then return; end if;
  return query
    select pa.id, pa.full_name, pa.phone,
           (select count(*) from public.parcel_owners po join public.parcels p on p.id = po.parcel_id
             where po.party_id = pa.id and po.valid_to is null and p.deleted_at is null),
           d.name_so, d.name_en
      from public.parties pa
      left join public.districts d on d.id = pa.district_id
     where pa.deleted_at is null
       and (pa.full_name ilike '%' || q || '%'
            or (length(digits) >= 5 and regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') like '%' || digits || '%')
            or pa.id_number = q)
       and exists (select 1 from public.parcel_owners po join public.parcels p on p.id = po.parcel_id
                    where po.party_id = pa.id and p.deleted_at is null and public.can_access_district(p.district_id))
     order by pa.full_name
     limit 20;
end;
$$;

-- Land Owner Statement: the bills and payments of every land the owner holds now, in the period, oldest first.
create or replace function public.report_owner_statement(p_party uuid, p_from date, p_to date)
returns table (at date, parcel_id uuid, pun text, kind text, number text, detail_so text, detail_en text,
               charged numeric, paid numeric, doc_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.owners');
  return query
    with lands as (
      select distinct p.id, p.pun from public.parcel_owners po join public.parcels p on p.id = po.parcel_id
       where po.party_id = p_party and po.valid_to is null and p.deleted_at is null
         and public.can_access_district(p.district_id)
    )
    select * from (
      select i.issue_date, l.id, l.pun, 'bill'::text, i.number, f.name_so || coalesce(' ' || i.period, ''),
             f.name_en || coalesce(' ' || i.period, ''), i.total, 0::numeric, i.id
        from lands l join public.invoices i on i.parcel_id = l.id join public.fee_types f on f.id = i.fee_type_id
       where i.status <> 'cancelled' and i.issue_date between p_from and p_to
      union all
      select (pm.received_at at time zone 'Africa/Mogadishu')::date, l.id, l.pun, 'payment'::text, pm.receipt_no,
             pm.method::text, pm.method::text, 0::numeric, pm.amount, pm.id
        from lands l join public.payments pm on pm.parcel_id = l.id
       where pm.status = 'completed'
         and pm.received_at >= p_from and pm.received_at < p_to + 1
    ) x (at, parcel_id, pun, kind, number, detail_so, detail_en, charged, paid, doc_id)
    order by x.at, x.kind, x.number
    limit 5000;
end;
$$;

-- Parcel Statement: every bill and payment of one land, by its PUN (or account number), oldest first.
create or replace function public.report_parcel_statement(p_pun text)
returns table (at date, parcel_id uuid, pun text, kind text, number text, detail_so text, detail_en text,
               charged numeric, paid numeric, doc_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_parcel uuid;
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.parcels');
  select p.id into v_parcel from public.parcels p
   where p.deleted_at is null and public.can_access_district(p.district_id)
     and (upper(p.pun) = upper(btrim(p_pun)) or upper(p.account_no) = upper(btrim(p_pun)))
   order by p.created_at limit 1;
  if v_parcel is null then return; end if;
  return query
    select * from (
      select i.issue_date, p.id, p.pun, 'bill'::text, i.number, f.name_so || coalesce(' ' || i.period, ''),
             f.name_en || coalesce(' ' || i.period, ''), i.total, 0::numeric, i.id
        from public.parcels p join public.invoices i on i.parcel_id = p.id join public.fee_types f on f.id = i.fee_type_id
       where p.id = v_parcel and i.status <> 'cancelled'
      union all
      select (pm.received_at at time zone 'Africa/Mogadishu')::date, p.id, p.pun, 'payment'::text, pm.receipt_no,
             pm.method::text, pm.method::text, 0::numeric, pm.amount, pm.id
        from public.parcels p join public.payments pm on pm.parcel_id = p.id
       where p.id = v_parcel and pm.status = 'completed'
    ) x (at, parcel_id, pun, kind, number, detail_so, detail_en, charged, paid, doc_id)
    order by x.at, x.kind, x.number
    limit 5000;
end;
$$;

-- Parcel Card: the facts of one land, by its account number (or PUN).
create or replace function public.report_parcel_card(p_account text)
returns table (parcel_id uuid, pun text, account_no text, district_so text, district_en text,
               neighbourhood_so text, neighbourhood_en text, house_no text, area_m2 numeric, land_use text,
               property_type text, status text, registered_at timestamptz, created_at timestamptz,
               owners text, phones text, certificate text, id_card text, billed numeric, paid numeric, owing numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_report(current_date, current_date);
  perform private.assert_permission('reports.parcels');
  return query
    select p.id, p.pun, p.account_no, d.name_so, d.name_en, n.name_so, n.name_en, p.house_no, p.area_m2,
           p.land_use::text, p.property_type::text, p.status::text, p.registered_at, p.created_at,
           (select string_agg(pa.full_name, ', ' order by po.share_pct desc nulls last, pa.full_name)
              from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = p.id and po.valid_to is null and po.role in ('owner', 'co_owner', 'heir')),
           (select string_agg(distinct pa.phone, ', ')
              from public.parcel_owners po join public.parties pa on pa.id = po.party_id
             where po.parcel_id = p.id and po.valid_to is null and po.role in ('owner', 'co_owner', 'heir')),
           (select doc.serial from public.issued_documents doc
             where doc.parcel_id = p.id and doc.type = 'certificate' and doc.status = 'valid'
             order by doc.issued_at desc limit 1),
           (select doc.serial from public.issued_documents doc
             where doc.parcel_id = p.id and doc.type = 'id_card' and doc.status = 'valid'
             order by doc.issued_at desc limit 1),
           coalesce((select sum(i.total) from public.invoices i where i.parcel_id = p.id and i.status <> 'cancelled'), 0),
           coalesce((select sum(i.paid) from public.invoices i where i.parcel_id = p.id and i.status <> 'cancelled'), 0),
           coalesce((select sum(i.balance) from public.invoices i where i.parcel_id = p.id and i.status <> 'cancelled'), 0)
      from public.parcels p
      join public.districts d on d.id = p.district_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
     where p.deleted_at is null and public.can_access_district(p.district_id)
       and (upper(p.account_no) = upper(btrim(p_account)) or upper(p.pun) = upper(btrim(p_account)))
     order by p.created_at
     limit 1;
end;
$$;

-- Certificates (p_type 'certificate') and Card applications (p_type 'id_card'): every document issued in the
-- period, with its printing and print fee.
create or replace function public.report_documents(p_type text, p_from date, p_to date, p_district uuid default null,
  p_section uuid default null, p_sector uuid default null, p_neighbourhood uuid default null)
returns table (document_id uuid, parcel_id uuid, serial text, pun text, account_no text, owner text, phone text,
               district_so text, district_en text, neighbourhood_so text, neighbourhood_en text,
               issued_at timestamptz, issued_by text, print_count integer, printed_at timestamptz,
               reprint boolean, fee_due numeric, status text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_report(p_from, p_to);
  if p_type not in ('certificate', 'id_card') then
    perform private.raise_app_error('VALIDATION', 'type');
  end if;
  perform private.assert_permission(case p_type when 'certificate' then 'reports.certificates' else 'reports.certificate_status' end);
  return query
    select doc.id, p.id, doc.serial, p.pun, p.account_no,
           coalesce(pa.full_name, (select string_agg(op.full_name, ', ' order by o.share_pct desc nulls last, op.full_name)
                                     from public.parcel_owners o join public.parties op on op.id = o.party_id
                                    where o.parcel_id = doc.parcel_id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir'))),
           pa.phone, d.name_so, d.name_en, n.name_so, n.name_en, doc.issued_at, pr.full_name,
           coalesce(doc.print_count, 0),
           (select max(j.printed_at) from public.print_jobs j where j.document_id = doc.id),
           doc.replaces_id is not null,
           coalesce((select i.balance from public.invoices i where i.id = doc.print_fee_invoice_id and i.status <> 'cancelled'), 0),
           doc.status::text
      from public.issued_documents doc
      left join public.parcels p on p.id = doc.parcel_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
      left join public.parties pa on pa.id = doc.party_id
      left join public.districts d on d.id = doc.district_id
      left join public.profiles pr on pr.user_id = doc.issued_by
     where doc.type::text = p_type
       and doc.issued_at >= p_from and doc.issued_at < p_to + 1
       and (doc.district_id is null or public.can_access_district(doc.district_id))
       and (p_district is null or doc.district_id = p_district)
       and private.in_area(p.neighbourhood_id, p_section, p_sector, p_neighbourhood)
     order by doc.issued_at desc
     limit 10000;
end;
$$;

revoke all on function public.report_find_owners(text) from public, anon;
revoke all on function public.report_owner_statement(uuid, date, date) from public, anon;
revoke all on function public.report_parcel_statement(text) from public, anon;
revoke all on function public.report_parcel_card(text) from public, anon;
revoke all on function public.report_documents(text, date, date, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_find_owners(text) to authenticated;
grant execute on function public.report_owner_statement(uuid, date, date) to authenticated;
grant execute on function public.report_parcel_statement(text) to authenticated;
grant execute on function public.report_parcel_card(text) to authenticated;
grant execute on function public.report_documents(text, date, date, uuid, uuid, uuid, uuid) to authenticated;

-- Parcel Registrations: land registered (registered), saved and not registered (partial) or saved (created) in the
-- period, approved (verified or registered) or not yet. The same columns as report_parcels.
create or replace function public.report_parcel_registrations(p_from date, p_to date, p_district uuid default null,
  p_section uuid default null, p_sector uuid default null, p_neighbourhood uuid default null,
  p_type text default null, p_approval text default null)
returns table (parcel_id uuid, pun text, district_so text, district_en text, neighbourhood_so text, neighbourhood_en text,
               house_no text, area_m2 numeric, land_use text, grade_so text, grade_en text, status text,
               provisional boolean, owners text, registered_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_report(p_from, p_to);
  perform private.assert_permission('reports.parcels');
  if coalesce(p_type, 'created') not in ('registered', 'partial', 'created')
     or coalesce(p_approval, 'all') not in ('all', 'approved', 'not_approved') then
    perform private.raise_app_error('VALIDATION', 'filter');
  end if;
  return query
    select p.id, p.pun, d.name_so, d.name_en, n.name_so, n.name_en, p.house_no, p.area_m2, p.land_use::text,
           g.name_so, g.name_en, p.status::text, p.geom_provisional,
           (select string_agg(pa.full_name, ', ' order by o.share_pct desc nulls last, pa.full_name)
              from public.parcel_owners o join public.parties pa on pa.id = o.party_id
             where o.parcel_id = p.id and o.valid_to is null and o.role in ('owner', 'co_owner', 'heir')),
           p.registered_at, p.created_at
      from public.parcels p
      join public.districts d on d.id = p.district_id
      left join public.neighbourhoods n on n.id = p.neighbourhood_id
      left join public.property_grades g on g.code = p.property_type
     where p.deleted_at is null and p.status <> 'archived'
       and public.can_access_district(p.district_id) and (p_district is null or p.district_id = p_district)
       and private.in_area(p.neighbourhood_id, p_section, p_sector, p_neighbourhood)
       and case coalesce(p_approval, 'all')
             when 'approved' then p.status in ('verified', 'registered')
             when 'not_approved' then p.status not in ('verified', 'registered')
             else true end
       and case coalesce(p_type, 'created')
             when 'registered' then p.status = 'registered'
                                    and (p.registered_at at time zone 'Africa/Mogadishu')::date between p_from and p_to
             when 'partial' then p.status in ('draft', 'surveyed', 'verified')
                                 and (p.created_at at time zone 'Africa/Mogadishu')::date between p_from and p_to
             else (p.created_at at time zone 'Africa/Mogadishu')::date between p_from and p_to
                  or (p.status = 'registered' and (p.registered_at at time zone 'Africa/Mogadishu')::date between p_from and p_to)
           end
     order by coalesce(p.registered_at, p.created_at) desc, p.pun nulls last
     limit 20000;
end;
$$;

revoke all on function public.report_parcel_registrations(date, date, uuid, uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.report_parcel_registrations(date, date, uuid, uuid, uuid, uuid, text, text) to authenticated;
