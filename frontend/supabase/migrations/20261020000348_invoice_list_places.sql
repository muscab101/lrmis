-- Invoices filter: after the district, a section, sector and neighbourhood (owner, 2026-12-10). Nothing changes when
-- they are not chosen.
do $$
declare
  d text;
  a text := $a$       and (p ->> 'district' is null or i.district_id = (p ->> 'district')::uuid)$a$;
begin
  d := pg_get_functiondef('public.invoice_list(jsonb)'::regprocedure);
  if position(a in d) = 0 then
    raise exception 'invoice_list: anchor not found';
  end if;
  d := replace(d, a, a || $a$
       and (p ->> 'section' is null or exists (select 1 from public.sectors sx where sx.id = nb.sector_id and sx.section_id = (p ->> 'section')::uuid))
       and (p ->> 'sector' is null or nb.sector_id = (p ->> 'sector')::uuid)
       and (p ->> 'neighbourhood' is null or pc.neighbourhood_id = (p ->> 'neighbourhood')::uuid)$a$);
  execute d;
end;
$$;
