-- The organisation is Dowladda Hoose ee Muqdisho / Mogadishu Municipality (owner, 2026-12-10), not Banadir Regional
-- Administration: the app's name setting follows.
update public.settings
   set value = '{"so": "LRMIS — Dowladda Hoose ee Muqdisho", "en": "LRMIS — Mogadishu Municipality"}'::jsonb
 where key = 'app.name';
