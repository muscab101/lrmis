-- The certificate and ID card lists open on the newest of their own kind. Type first, so a kind with few documents
-- is found at once instead of reading every document by date.
drop index if exists public.issued_documents_issued_idx;
create index if not exists issued_documents_type_issued_idx on public.issued_documents (type, issued_at desc);
