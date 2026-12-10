-- A service charge prints with the same land details as a tax bill (owner, 2026-12-10): the print program gets the
-- flat number, the land's size and its house type for every invoice, not only what the bill's lines say.
do $$
declare
  d text;
  a text := $a$'parcel', (select jsonb_build_object('pun', p.pun, 'account_no', p.account_no, 'house_no', p.house_no,$a$;
begin
  d := pg_get_functiondef('public.agent_job_document(text)'::regprocedure);
  if position(a in d) = 0 then
    raise exception 'agent_job_document: anchor not found';
  end if;
  d := replace(d, a, $a$'parcel', (select jsonb_build_object('pun', p.pun, 'account_no', p.account_no, 'house_no', p.house_no,
                   'unit_no', p.unit_no, 'area_m2', p.area_m2,
                   'property_type', (select jsonb_build_object('name_so', g.name_so, 'name_en', g.name_en) from public.property_grades g where g.code = p.property_type),$a$);
  execute d;
end;
$$;
