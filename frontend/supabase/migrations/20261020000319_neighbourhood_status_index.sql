-- Parcels → Yet to register failed with a timeout on a cold start (2026-12-01): its per-neighbourhood counts
-- (neighbourhood_registration_status) read the whole land table, ~27 MB, from disk when it had dropped out of memory
-- (warm: 0.1 s; cold, with other pages loading: over 8 s). This index holds just the columns those counts use, so a
-- cold read is a small index instead of the table. An index never changes what a query returns (checked: same result).

create index if not exists parcels_neighbourhood_counts_idx
  on public.parcels (neighbourhood_id) include (layout, status, parent_id)
  where deleted_at is null and neighbourhood_id is not null;
