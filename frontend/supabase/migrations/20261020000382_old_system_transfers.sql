-- Transfers brought over from the old LRMIS: it kept only the date, the land, the previous owner and the new owner,
-- not why the land changed hands. They get their own kind instead of a made-up reason (sale, gift…).
-- Not offered to staff: transfer types keep working as sale, gift, inheritance or court order.
alter type public.transfer_kind add value if not exists 'old_system';
