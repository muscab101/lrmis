-- Undo 0319 (2026-12-01): measured after adding it, the database never uses this index for the neighbourhood counts
-- (reading the 3,500-page land table straight through takes 0.04 s and is cheaper), so it only added work on every
-- land save. Removed; the counts are unchanged either way.

drop index if exists public.parcels_neighbourhood_counts_idx;
