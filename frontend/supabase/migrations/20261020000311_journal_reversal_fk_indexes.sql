-- Indexes for links that had none (2026-11-29): deleting a journal entry or a bill checked every other entry
-- (reverses / reversed_by) or every issued document (print fee bill) one by one — a whole-table read each time.

create index if not exists journal_entries_reverses_idx on public.journal_entries (reverses) where reverses is not null;
create index if not exists journal_entries_reversed_by_idx on public.journal_entries (reversed_by) where reversed_by is not null;
create index if not exists issued_documents_print_fee_invoice_idx on public.issued_documents (print_fee_invoice_id) where print_fee_invoice_id is not null;
