-- After the old LRMIS import (828k bills, 436k payments, 122k certificates) the dashboard and the land
-- list counted by reading whole tables, and pages ran past the 8-second limit ("Something went wrong").
-- Only indexes here: every count and sum gives exactly the same answer, it just reads less.

-- Land that still owes (Parcels "Not paid" tab, dashboard "houses owing").
create index if not exists invoices_owing_parcel_idx on public.invoices (parcel_id) include (district_id)
  where status in ('issued', 'partially_paid') and balance > 0;

-- Billed / paid this year (dashboard).
create index if not exists invoices_issue_date_idx on public.invoices (issue_date)
  include (status, district_id, total, paid, credited);

-- Collected this month / year and the 6-month trend (dashboard).
create index if not exists payments_completed_received_idx on public.payments (received_at)
  include (amount_base, district_id) where status = 'completed';

-- Certificates not printed yet (dashboard printing panel).
create index if not exists issued_documents_unprinted_idx on public.issued_documents (parcel_id)
  include (district_id) where type = 'certificate' and status = 'valid' and print_count = 0;

-- Registered standing houses (dashboard "no certificate").
create index if not exists parcels_registered_house_idx on public.parcels (id)
  include (district_id) where deleted_at is null and status = 'registered' and layout = 'house' and building_state = 'standing';

-- Open and overdue bills: count and amount (dashboard, Bills list).
create index if not exists invoices_open_due_idx on public.invoices (due_date) include (balance, district_id, parcel_id)
  where status in ('issued', 'partially_paid');

-- Registered land (dashboard "houses owing" join).
create index if not exists parcels_registered_idx on public.parcels (id)
  where deleted_at is null and status in ('registered', 'disputed');

-- Unmatched payments (dashboard collections panel).
create index if not exists payments_unmatched_idx on public.payments (received_at) where status = 'unmatched';

-- Certificates: the same rule as before (private.can_view_document = certificates.view in one of the viewer's
-- districts, or the viewer owns the land), written so it is worked out once per query instead of once per row.
-- With 122k certificates the per-row form ran an owner lookup for every row outside the viewer's districts.
drop policy if exists issued_documents_select on public.issued_documents;
create policy issued_documents_select on public.issued_documents for select to authenticated using (
  ((select public.has_permission('certificates.view'))
    and ((select private.viewer_sees_all_districts()) or district_id = any ((select private.viewer_district_ids())::uuid[])))
  or parcel_id in (select private.my_owned_parcel_ids())
);
