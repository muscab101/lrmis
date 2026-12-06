-- Map: a house that has paid shows red only when a bill is late.
--
-- The map drew a house red while any bill was open ("issued" or "partly paid"), even one not due yet. When next
-- year's bills (2027, due in January) were issued, 4,866 houses that had paid showed red. Now a house is red when
-- an open bill is past its due date, or when it has never paid anything (its first bill is still open). Grey for
-- demolished and red for land not registered yet are unchanged.

do $do$
declare
  d text;
  n text;
  v_old constant text := $a$and i.status in ('issued', 'partially_paid')) as owing$a$;
  v_new constant text := $b$and i.status in ('issued', 'partially_paid')
                        and (i.due_date < current_date
                             or not exists (select 1 from public.invoices j join public.parcels q on q.id = j.parcel_id
                                             where (q.id = p.id or q.parent_id = p.id) and j.paid > 0))) as owing$b$;
begin
  d := pg_get_functiondef('public.parcel_tile'::regproc);
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'parcel_tile: expected text not found';
  end if;
  n := replace(d, v_old, v_new);
  execute n;
end $do$;
