-- Land near a pin: the nearest first (it had no order).
do $do$
declare v text := pg_get_functiondef('public.pin_nearby(double precision,double precision,uuid,numeric)'::regprocedure); n text;
begin
  n := replace(v, 'round(st_distance(p.geom::geography, v_pt)::numeric, 1)))', 'round(st_distance(p.geom::geography, v_pt)::numeric, 1)) order by st_distance(p.geom::geography, v_pt), p.pun)');
  if n = v then raise exception 'pin_nearby not changed'; end if;
  execute n;
end $do$;

-- Visitors who are not signed in never write to a table. Newer tables still carried the default grant (the row rules
-- already refused them); this takes the grant away too.
do $do$
declare r record;
begin
  for r in select c.oid::regclass t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
            and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e') loop
    execute format('revoke insert, update, delete, truncate on %s from anon', r.t);
  end loop;
end $do$;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon;
