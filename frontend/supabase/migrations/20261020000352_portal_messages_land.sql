-- My land (citizen portal): each message says which land it is about, so it can link to it (owner, 2026-12-11).
do $do$
declare
  v_def text := pg_get_functiondef('public.citizen_overview()'::regprocedure);
  v_old text := $o$jsonb_build_object('id', m.id, 'body', m.body, 'status', m.status, 'created_at', m.created_at)$o$;
  v_new text := $n$jsonb_build_object('id', m.id, 'body', m.body, 'status', m.status, 'created_at', m.created_at,
          'parcel_id', (select pp.id from public.parcels pp where pp.id = case m.related_kind
              when 'parcel' then m.related_id
              when 'document' then (select d.parcel_id from public.issued_documents d where d.id = m.related_id)
              when 'payment' then (select y.parcel_id from public.payments y where y.id = m.related_id)
              when 'invoice' then (select i.parcel_id from public.invoices i where i.id = m.related_id) end),
          'pun', (select pp.pun from public.parcels pp where pp.id = case m.related_kind
              when 'parcel' then m.related_id
              when 'document' then (select d.parcel_id from public.issued_documents d where d.id = m.related_id)
              when 'payment' then (select y.parcel_id from public.payments y where y.id = m.related_id)
              when 'invoice' then (select i.parcel_id from public.invoices i where i.id = m.related_id) end))$n$;
begin
  if position(v_old in v_def) = 0 then
    raise exception 'citizen_overview: messages part not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$do$;
