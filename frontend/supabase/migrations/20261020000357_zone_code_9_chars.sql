-- Old LRMIS zone codes go up to 9 characters (DSKLCM100–DSKLCM146, KRWJCC17B).
-- Allow 9 on neighbourhoods so the old codes can be kept exactly. Sections and
-- sectors keep their 8-character limit.
alter table public.neighbourhoods drop constraint neighbourhoods_code_check;
alter table public.neighbourhoods add constraint neighbourhoods_code_check check (code ~ '^[A-Z0-9]{1,9}$');
