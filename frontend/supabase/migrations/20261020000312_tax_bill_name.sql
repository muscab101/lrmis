-- One name for the yearly tax (2026-11-29, at the user's request): pages showed both "Property tax" (the yearly
-- bill, fee type property_tax) and "Tax bill" (property_bill). Everything now says "Tax bill" / "Biilka canshuurta".
-- Only names and line text change — amounts, codes and accounting stay as they are.

update public.fee_types
   set name_en = 'Tax bill', name_so = 'Biilka canshuurta'
 where code = 'property_tax';

-- New yearly bills: their line reads "Tax bill 2027 (200.0 m² × 0.25)".
do $do$
declare
  d text := pg_get_functiondef('private.billing_run_candidates_all'::regproc);
begin
  if position($a$'Property tax ' || p_run.period$a$ in d) = 0 then
    raise exception 'billing_run_candidates_all: anchor not found';
  end if;
  execute replace(d, $a$'Property tax ' || p_run.period$a$, $a$'Tax bill ' || p_run.period$a$);
end $do$;

-- Bills already made: the same words on their lines.
update public.invoice_lines
   set description = 'Tax bill ' || substr(description, length('Property tax ') + 1)
 where description like 'Property tax %';
