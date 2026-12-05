-- Accounting entries point at the entry they reverse (reverses / reversed_by), but those columns had no index, so
-- deleting or changing any entry scanned all ~71,500 entries twice to check nobody points at it (found 2026-12-05 while
-- removing DEMO data: 6,000 entries could not be deleted within 2 minutes). Partial indexes (only rows that point at
-- something; none today) make that check instant. No results change.
create index if not exists journal_entries_reverses_idx on public.journal_entries (reverses) where reverses is not null;
create index if not exists journal_entries_reversed_by_idx on public.journal_entries (reversed_by) where reversed_by is not null;
