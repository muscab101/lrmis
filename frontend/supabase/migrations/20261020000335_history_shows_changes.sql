-- A land's history says what an Edit changed (owner, 2026-12-07): "Details updated" alone didn't show that a Storey
-- building became a Villa. The event now keeps each change as before → after: the type and the width × length.

do $do$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('public.parcel_update_details(uuid,jsonb)'::regprocedure);
  n := replace(d, $a$  perform private.parcel_event(p_id, 'details_updated', null, p);$a$,
                  $b$  -- What changed, before → after (0335).
  p := p || jsonb_build_object('changes', jsonb_strip_nulls(jsonb_build_object(
    'type', case when p ? 'property_type' and v_type is distinct from v.property_type
                 then jsonb_build_object('from', v.property_type, 'to', v_type) end,
    'size', case when v_width is not null and (v_width, v_length) is distinct from (v.plot_width_m, v.plot_length_m)
                 then jsonb_build_object('from', private.num_text(v.plot_width_m) || ' × ' || private.num_text(v.plot_length_m),
                                         'to', private.num_text(v_width) || ' × ' || private.num_text(v_length)) end)));
  perform private.parcel_event(p_id, 'details_updated', null, p);$b$);
  if n = d then
    raise exception 'parcel_update_details: anchor not found';
  end if;
  execute n;
end;
$do$;

-- The two type changes made on 2026-12-07 before this, from their bills: 375151453 Villa → Storey building,
-- 401331528 Storey building → Villa.
update public.parcel_history h
   set data = h.data || jsonb_build_object('changes', jsonb_build_object('type', jsonb_build_object('from', x.from_type, 'to', x.to_type)))
  from (values ('375151453', 'villa', 'storey'), ('401331528', 'storey', 'villa')) as x (pun, from_type, to_type),
       public.parcels p
 where p.pun = x.pun and h.parcel_id = p.id and h.action = 'details_updated'
   and h.at::date = date '2026-12-07' and h.data ->> 'property_type' = x.to_type and not h.data ? 'changes'
   -- Only the save that changed the type: a later save of the same land changed nothing.
   and h.id = (select min(h2.id) from public.parcel_history h2
                where h2.parcel_id = h.parcel_id and h2.action = 'details_updated' and h2.at::date = date '2026-12-07');
