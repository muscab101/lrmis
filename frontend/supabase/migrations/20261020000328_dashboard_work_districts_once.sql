-- Dashboard, second step (2026-12-05): after 0327 the dashboard still took about 1.1 s warm and 2.4 s on a fresh
-- connection, most of it asking "may this viewer see this district?" once per row (e.g. ~0.45 s for land without a
-- certificate). The answer is now worked out once per dashboard, from the same check (public.can_access_district):
-- whether the viewer sees every district (its answer for no district), and which districts it allows. Every district
-- column used here points at public.districts, so a row's district is allowed exactly when it is in that list.
-- Same results: compared old and new for all 19 active staff accounts — identical. Measured (warm): slowest dashboard
-- 1.3 s → 0.12 s; all 19 together 9.5 s → 0.5 s.

do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('public.dashboard_work'::regproc);
  n := regexp_replace(d, 'public\.can_access_district\(([a-z_]+(\.[a-z_]+)?)\)', '(v_acc_all or \1 = any (v_acc))', 'g');
  n := replace(n, $a$  v_month_open boolean;
$a$, $b$  v_month_open boolean;
  v_acc_all boolean;
  v_acc uuid[];
$b$);
  n := replace(n, $a$    perform private.raise_app_error('PERMISSION_DENIED', 'dashboard');
  end if;
$a$, $b$    perform private.raise_app_error('PERMISSION_DENIED', 'dashboard');
  end if;

  -- The viewer's districts, worked out once (not again for every row): every district, or the ones allowed.
  v_acc_all := coalesce(public.can_access_district(null), false);
  v_acc := array(select x.id from public.districts x where public.can_access_district(x.id));
$b$);
  if (length(n) - length(replace(n, 'can_access_district', ''))) / length('can_access_district') <> 2
     or position('v_acc uuid[];' in n) = 0
     or position('v_acc_all := coalesce' in n) = 0 then
    raise exception 'dashboard_work: expected text not found';
  end if;
  execute n;
end $do$;
