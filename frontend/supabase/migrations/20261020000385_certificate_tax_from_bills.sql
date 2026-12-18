-- The tax boxes on certificates ("Tax paid for …" and "How the yearly tax is worked out") are never empty when the land
-- has a bill for that year.
--  * Certificates brought over from the old LRMIS were saved before their bills were imported, so they hold none. The
--    saved copy stays as it is; the bills, receipts and tax are read from the register when it is shown or printed.
--  * Land with no house type (all old land) has no price to show: its size and the tax on its bill are shown instead, and
--    the price per m² only when size × price gives exactly that tax. New certificates get the same.
do $do$
declare v text := pg_get_functiondef('private.certificate_year_facts(uuid, integer)'::regprocedure); n text;
begin
  n := replace(v, '  select count(*) + 1 into v_seq', '  if v_valuation is null then
    v_valuation := private.valuation_from_bill(p_parcel, v_bill_year);
  end if;

  select count(*) + 1 into v_seq');
  if n = v then raise exception 'certificate_year_facts not changed'; end if;
  execute n;
end $do$;

create or replace function private.valuation_from_bill(p_parcel uuid, p_year int)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('type', null, 'type_so', null, 'type_en', null, 'floors', x.floors, 'area_m2', x.area,
                            'rate_m2', case when round(x.area * x.rate, 2) = x.tax then x.rate end, 'tax', x.tax,
                            'upper_storeys', 0, 'upper_storeys_amount', 0)
    from (select b.floors, b.area, b.tax, round(b.tax / nullif(b.area, 0), 4) as rate
            from (select p.floors,
                         case when p.parent_id is null and p.plot_width_m > 0 and p.plot_length_m > 0
                              then round(p.plot_width_m * p.plot_length_m, 2) else p.area_m2 end as area,
                         (select sum(l.amount)
                            from public.invoices i
                            join public.fee_types ft on ft.id = i.fee_type_id and ft.code in ('property_tax', 'property_bill')
                            join public.invoice_lines l on l.invoice_id = i.id and l.kind = 'tax'
                           where i.parcel_id = p.id and i.status <> 'cancelled'
                             and extract(year from i.issue_date)::int = p_year) as tax
                    from public.parcels p where p.id = p_parcel) b
           where b.tax > 0) x;
$$;
revoke all on function private.valuation_from_bill(uuid, int) from public, anon, authenticated;

-- What a certificate's saved copy is missing about its tax year ({} when nothing is, or the land has no bill that year).
create or replace function private.certificate_tax_missing(p_doc public.issued_documents)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_year int := coalesce((p_doc.snapshot ->> 'tax_year')::int, extract(year from p_doc.issued_at)::int);
  v_no_bills boolean := coalesce(p_doc.snapshot -> 'bills', '[]'::jsonb) in ('[]'::jsonb, 'null'::jsonb);
  v_no_tax boolean := coalesce(p_doc.snapshot -> 'valuation', 'null'::jsonb) = 'null'::jsonb;
  f jsonb;
begin
  if p_doc.type <> 'certificate' or not (v_no_bills or v_no_tax)
     or not exists (select 1 from public.invoices i where i.parcel_id = p_doc.parcel_id and i.status <> 'cancelled'
                      and i.issue_date >= make_date(v_year, 1, 1) and i.issue_date < make_date(v_year + 1, 1, 1)) then
    return '{}'::jsonb;
  end if;
  f := private.certificate_year_facts(p_doc.parcel_id, v_year);
  return case when v_no_bills then jsonb_build_object('bills', f -> 'bills', 'receipts', f -> 'receipts', 'paid_in_full', f -> 'paid_in_full') else '{}'::jsonb end
      || case when v_no_tax then jsonb_build_object('valuation', f -> 'valuation') else '{}'::jsonb end;
end;
$$;
revoke all on function private.certificate_tax_missing(public.issued_documents) from public, anon, authenticated;

create or replace function public.certificate_tax_facts(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v public.issued_documents;
begin
  select * into v from public.issued_documents where id = p_id;
  if v.id is null or not private.can_view_document(v.district_id, v.parcel_id) then
    perform private.raise_app_error('NOT_FOUND', 'document');
  end if;
  return private.certificate_tax_missing(v);
end;
$$;
revoke execute on function public.certificate_tax_facts(uuid) from public, anon;
grant execute on function public.certificate_tax_facts(uuid) to authenticated;

-- The print program prints the same.
do $do$
declare v text := pg_get_functiondef('public.agent_job_document(text)'::regprocedure); n text;
begin
  n := replace(v, '''doc'', to_jsonb(v) || jsonb_build_object(', '''doc'', to_jsonb(v) || jsonb_build_object(
      ''snapshot'', v.snapshot || private.certificate_tax_missing(v),');
  if n = v then raise exception 'agent_job_document not changed'; end if;
  execute n;
end $do$;
