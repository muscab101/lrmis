-- Who may see what is worked out once per query, not once per row. With 187,000 plots and 500,000 bills the per-row
-- check alone passed the 8-second limit, so the dashboard, approvals, invoices, payments and the map check failed.
-- The rules are the same: can_access_district(x) is "sees all districts, or x is one of theirs".

create or replace function private.access_once(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(regexp_replace(p,
    '(?<!\w)private\.can_view_payment\(((?:\w+\.)?\w+), ((?:\w+\.)?\w+)\)',
    '((\1 is null and (select public.has_permission(''payments.approve''))) or ((select public.has_permission(''payments.view'') or public.has_permission(''cashier.view'')) and \1 is not null and ((select private.viewer_sees_all_districts()) or \1 = any ((select private.viewer_district_ids())::uuid[]))) or (\2 is not null and \2 in (select private.my_owned_parcel_ids())))', 'g'),
    '(?<!\w)private\.can_view_invoice_district\(((?:\w+\.)?\w+)\)',
    '((select public.has_permission(''invoices.view'') or public.has_permission(''billing.view'')) and ((select private.viewer_sees_all_districts()) or \1 = any ((select private.viewer_district_ids())::uuid[])))', 'g'),
    '(?<!not )(?<![\w.])(?:public\.)?can_access_district\(((?:\w+\.)?\w+)\)',
    '((select private.viewer_sees_all_districts()) or \1 = any ((select private.viewer_district_ids())::uuid[]))', 'g');
$$;
revoke all on function private.access_once(text) from public, anon, authenticated;

-- Every function that only reads.
do $do$
declare r record; v_def text; v_new text;
begin
  for r in select p.oid from pg_proc p
            where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.provolatile = 's' and p.prokind = 'f'
              and p.prosrc ~ '(can_access_district|can_view_payment|can_view_invoice_district)\('
              and p.proname not in ('can_view_payment', 'can_view_invoice_district', 'can_access_district', 'access_once') loop
    v_def := pg_get_functiondef(r.oid);
    v_new := private.access_once(v_def);
    if v_new <> v_def then execute v_new; end if;
  end loop;
end $do$;
