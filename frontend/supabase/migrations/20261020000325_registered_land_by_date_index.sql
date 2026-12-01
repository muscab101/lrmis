-- Applications page failed with a timeout (2026-12-01): its approvals inbox finds the 300 oldest registered houses
-- ready for a certificate, and checked all ~36,000 registered houses (about 18,000 qualify) before sorting. This index
-- lists registered houses by registration date, so it reads in date order and stops after 300 (about 5,000 checked).
-- Measured on the live data: the whole inbox 1–1.8 s (5–7 s under load) → 0.37–0.49 s; same 645 items. An index never
-- changes what a query returns.

create index if not exists parcels_registered_house_at_idx on public.parcels (registered_at)
  where deleted_at is null and status = 'registered' and layout = 'house';
