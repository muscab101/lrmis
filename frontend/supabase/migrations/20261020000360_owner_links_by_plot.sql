-- A plot's owners, past and present (the bill list embeds parcel_owners without "valid_to is null").
-- The only plot index on parcel_owners was for current owners, so with 188k owner links the embed
-- scanned the whole table for each bill and the plot page's bill list ran past the 8-second limit.
-- Index only: the same rows come back.
create index if not exists parcel_owners_parcel_all_idx on public.parcel_owners (parcel_id);
