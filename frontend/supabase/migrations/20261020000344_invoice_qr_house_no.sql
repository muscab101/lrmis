-- Every bill has a pay link (the QR code on the printed invoice and on the bill's page). Bills added while the
-- invoice_token trigger did not run (restored and imported bills, some billing runs) had none, so their QR code was
-- missing (owner, 2026-12-10): they get one now. The printed invoice also shows the house number with its
-- neighbourhood ("KRWJXL01 11-1"), so the print program gets the house number and the neighbourhood code.

insert into public.invoice_tokens (invoice_id)
select i.id from public.invoices i
 where not exists (select 1 from public.invoice_tokens t where t.invoice_id = i.id)
on conflict do nothing;

do $$
declare
  d text;
  a text := $a$'parcel', (select jsonb_build_object('pun', p.pun, 'account_no', p.account_no,$a$;
  b text := $a$'neighbourhood', (select jsonb_build_object('name_so', n.name_so, 'name_en', n.name_en) from public.neighbourhoods n where n.id = p.neighbourhood_id),$a$;
begin
  d := pg_get_functiondef('public.agent_job_document(text)'::regprocedure);
  if position(a in d) = 0 or position(b in d) = 0 then
    raise exception 'agent_job_document: anchors not found';
  end if;
  d := replace(d, a, $a$'parcel', (select jsonb_build_object('pun', p.pun, 'account_no', p.account_no, 'house_no', p.house_no,$a$);
  d := replace(d, b, $a$'neighbourhood', (select jsonb_build_object('code', n.code, 'name_so', n.name_so, 'name_en', n.name_en) from public.neighbourhoods n where n.id = p.neighbourhood_id),$a$);
  execute d;
end;
$$;
