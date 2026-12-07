-- Sizes on bill lines are written plainly (owner, 2026-12-07): 12.5 m, 166.75 m², 12 m.
--  1. Lines brought over from the old system on 2026-11-28 read "12.5000000000000000 m": the trailing zeros go.
--  2. The bill functions wrote sizes with to_char(x, 'FM9990.##'), which in Postgres rounds to a whole number
--     ("12 m × 15 m = 167 m²" for 11.5 × 14.5 = 166.75). They now use private.num_text: 2 decimals at most, no
--     trailing zeros. The amounts were always right; only the text changes.

/** A size as people write it: at most 2 decimals, no trailing zeros (11.5, 166.75, 12). */
create or replace function private.num_text(p numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select trim_scale(round(p, 2))::text;
$$;

-- Every bill function: to_char(x, 'FM…0.##') → private.num_text(x).
do $do$
declare
  r record;
  d text;
  n text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname in ('public', 'private') and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%.##''%'
  loop
    d := pg_get_functiondef(r.oid);
    n := regexp_replace(d, 'to_char\(([^,;]+?), ''FM9*0\.##''\)', 'private.num_text(\1)', 'g');
    if n = d then
      raise exception 'bill_line_sizes: % uses another .## format', r.oid::regprocedure;
    end if;
    execute n;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
              where s.nspname in ('public', 'private') and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%.##''%') then
    raise exception 'bill_line_sizes: a .## format is left';
  end if;
end;
$do$;

-- 1. The old system's long decimals: "12.5000000000000000" → "12.5", "10.0000000000000000" → "10".
update public.invoice_lines
   set description = regexp_replace(regexp_replace(description, '(\d+\.\d*[1-9])0{4,}', '\1', 'g'), '(\d+)\.0{4,}', '\1', 'g')
 where description ~ '\d\.\d*0{4,}';

-- 2. Lines written rounded where the land's real size has decimals: rebuilt from its width and length, when those
--    still round to what the line says.
with x as (
  select l.id, l.description, p.plot_width_m w, p.plot_length_m len,
         regexp_match(l.description, '(\d+) m × (\d+) m = (\d+) m²') m
    from public.invoice_lines l
    join public.invoices i on i.id = l.invoice_id
    join public.parcels p on p.id = i.parcel_id
   where l.description ~ '\d+ m × \d+ m = \d+ m²'
     and (p.plot_width_m <> trunc(p.plot_width_m) or p.plot_length_m <> trunc(p.plot_length_m))
)
update public.invoice_lines l
   set description = replace(
         replace(x.description, x.m[1] || ' m × ' || x.m[2] || ' m = ' || x.m[3] || ' m²',
                 private.num_text(x.w) || ' m × ' || private.num_text(x.len) || ' m = ' || private.num_text(x.w * x.len) || ' m²'),
         ' × ' || x.m[3] || ' m² × ', ' × ' || private.num_text(x.w * x.len) || ' m² × ')
  from x
 where l.id = x.id and round(x.w)::text = x.m[1] and round(x.len)::text = x.m[2];
