-- The plots around a certificate's land: the map index finds them first. Reading every plot took longer than
-- the 8 second limit, so a certificate could not be issued. 30 m is at most 0.0003 degrees; the box is wider.
do $do$
declare v text := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'certificate_snapshot' and p.pronamespace = 'private'::regnamespace)); n text;
begin
  n := replace(v, 'where q.id <> p.id and q.deleted_at is null and st_dwithin',
                  'where q.geom operator(extensions.&&) extensions.st_expand(p.geom, 0.001) and q.id <> p.id and q.deleted_at is null and st_dwithin');
  if n = v then raise exception 'certificate_snapshot not changed'; end if;
  execute n;
end $do$;

-- System health: the audit log has millions of rows, so its size is the database's own estimate.
do $do$
declare v text := pg_get_functiondef('public.system_health()'::regprocedure); n text;
begin
  n := replace(v, '(select count(*) from public.audit_log)', '(select greatest(c.reltuples, 0)::bigint from pg_catalog.pg_class c where c.oid = ''public.audit_log''::regclass)');
  if n = v then raise exception 'system_health not changed'; end if;
  execute n;
end $do$;

-- One record's history, whatever its table (a staff member's page, the audit log filtered by record).
-- Made on the live database with "concurrently", so nobody had to wait.
create index if not exists audit_log_record_at_idx on public.audit_log (record_id, at desc);
