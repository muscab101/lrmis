-- One grade for empty land (2026-11-29, at the user's request): the Grades tab had both "Empty Land" (warehouse) and
-- "Open ground (building)" (open_ground), each $0.10 per m². "Empty Land" is the one billing uses
-- (building_ground_bill, the yearly run, neighbourhood re-bills) and the "Empty Land" building type points to.
-- open_ground was only used by 2,156 DEMO land records (legacy-import 08), which move to Empty Land — same price,
-- so no bill changes. Then open_ground goes.

update public.parcels set property_type = 'warehouse' where property_type = 'open_ground';
update public.applications set property_type = 'warehouse' where property_type = 'open_ground';

delete from public.property_grades where code = 'open_ground';
