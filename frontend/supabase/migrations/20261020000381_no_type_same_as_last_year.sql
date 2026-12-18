-- Land with no house type (all land brought over from the old LRMIS) gets the same tax as the year before
-- (company decision, 18 Dec 2026). Before this it was skipped, so it would have had no 2027 bill.
--  * Land with a size and a type is priced as before; giving a land its type switches it over by itself.
--  * Only the tax lines of last year's tax bill count: no late penalty, discount or service charge is carried over.
--  * Land with no tax bill the year before is still skipped ('no_assessment') until staff choose its type.
do $do$
declare v text := pg_get_functiondef('private.billing_run_candidates_all(public.billing_runs)'::regprocedure); n text;
begin
  n := replace(v, 'when s.extras > 0 then s.extras end as auto_amount', 'when s.extras > 0 then s.extras else ly.tax end as auto_amount,
           ly.tax is not null as same_as_last');
  if n = v then raise exception 'amount not changed'; end if;
  v := n;
  n := replace(v, 'and a.year = p_run.year and a.status = ''issued''', 'and a.year = p_run.year and a.status = ''issued''
    left join lateral (
      select sum(il.amount) as tax
        from public.invoices li
        join public.fee_types lf on lf.id = li.fee_type_id and lf.code in (''property_tax'', ''property_bill'')
        join public.invoice_lines il on il.invoice_id = li.id and il.kind = ''tax''
       where v_tax and (coalesce(s.size_m2, 0) <= 0 or s.price is null) and coalesce(s.extras, 0) <= 0
         and li.parcel_id = s.id and li.period = (p_run.year - 1)::text and li.status <> ''cancelled''
    ) ly on true');
  if n = v then raise exception 'last year not added'; end if;
  v := n;
  n := replace(v, '              else
                jsonb_build_array(jsonb_build_object(''kind'', ''tax'',', '              when x.same_as_last then
                jsonb_build_array(jsonb_build_object(''kind'', ''tax'',
                  ''description'', ''Tax bill '' || p_run.period || '' (same as '' || (p_run.year - 1) || '')'', ''amount'', x.auto_amount))
              else
                jsonb_build_array(jsonb_build_object(''kind'', ''tax'',');
  if n = v then raise exception 'line not added'; end if;
  execute n;
end $do$;
