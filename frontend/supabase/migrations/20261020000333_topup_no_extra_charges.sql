-- A top-up invoice (0332) is only the rest of the year's tax bill (owner, 2026-12-07: the Villa had no service charge,
-- so the Storey building's top-up must not bring one). It never sets off the extra fees a land's first bill brings:
-- no registration fees, no service charge.
do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('private.invoice_custom_fees()'::regprocedure);
  n := replace(d, $a$  if new.parcel_id is null or new.status = 'cancelled' then$a$,
                  $b$  if new.parcel_id is null or new.status = 'cancelled' or new.topup_of is not null then$b$);
  if n = d then
    raise exception 'invoice_custom_fees: anchor not found';
  end if;
  execute n;
end;
$do$;
