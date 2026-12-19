-- Staff activity: a percentage for each staff member over the last 30 days (user request, 19 Dec 2026).
--   35 days worked   days with work (or pages opened) out of the working days (every day but Friday)
--   50 amount        jobs on a day worked, out of the daily target; more than the target still counts as a full day
--   15 no mistakes   payments reversed or corrected and surveys sent back: one mistake in 20 jobs takes a quarter of it
-- A job is one thing saved on the website (one request, however many rows it wrote). Imports, scripts and the nightly
-- jobs carry no request, so they never count; neither does a super admin testing somebody's account.
insert into public.settings (key, value, description)
values ('activity.daily_target', to_jsonb(10), 'Staff activity: the jobs a day that count as a full day''s work')
on conflict (key) do nothing;

create or replace function public.staff_scores(p_day date default null, p_user uuid default null)
returns table (user_id uuid, score integer, level text, days_worked integer, days_expected integer, jobs integer, per_day numeric,
               target integer, mistakes integer, part_days integer, part_work integer, part_quality integer, day_from date, day_to date)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Africa/Mogadishu')::date;
  v_to date := least(coalesce(p_day, (now() at time zone 'Africa/Mogadishu')::date), (now() at time zone 'Africa/Mogadishu')::date);
  v_from date := v_to - 29;
  v_target int := greatest(coalesce(private.setting_int('activity.daily_target', 10), 10), 1);
begin
  perform private.assert_permission('activity.view');
  return query
  with staff as (
    select p.user_id as uid
      from public.profiles p
     where p.kind = 'staff' and p.status <> 'deleted' and (p_user is null or p.user_id = p_user)
  ), worked as (
    -- 60 days are read: the 30 before only tell whether the person had already started.
    select s.uid, d.day::date as day, w.jobs,
           exists (select 1 from public.staff_page_views v where v.user_id = s.uid
                    and v.at >= d.day at time zone 'Africa/Mogadishu' and v.at < (d.day + interval '1 day') at time zone 'Africa/Mogadishu')
             -- Pages opened on a day a super admin tested the account may be the tester's.
             and not exists (select 1 from public.audit_log t where t.table_name = 'profiles' and t.record_id = s.uid::text and t.action = 'test_login.start'
                              and t.at >= d.day at time zone 'Africa/Mogadishu' and t.at < (d.day + interval '1 day') at time zone 'Africa/Mogadishu') as seen
      from staff s
     cross join generate_series((v_from - 30)::timestamp, v_to::timestamp, interval '1 day') d(day)
     cross join lateral (
       select count(distinct a.request_id)::int as jobs from (
         -- The day's latest 1,500 rows are plenty for a person, and keep an import day from being read whole.
         select l.request_id, l.action, l.table_name, l.record_id, l.at from public.audit_log l
          where l.actor_id = s.uid and l.at >= d.day at time zone 'Africa/Mogadishu' and l.at < (d.day + interval '1 day') at time zone 'Africa/Mogadishu'
          order by l.at desc limit 1500) a
        where a.request_id is not null
          and a.action not like 'recording.%' and a.action not like 'test_login.%'
          and not (a.table_name = 'profiles' and a.record_id = s.uid::text)
          and not exists (
            select 1 from public.audit_log st
             where st.table_name = 'profiles' and st.record_id = s.uid::text and st.action = 'test_login.start'
               and st.at <= a.at and st.at > a.at - interval '2 hours'
               and not exists (select 1 from public.audit_log sp where sp.table_name = 'profiles' and sp.record_id = s.uid::text
                                and sp.action = 'test_login.stop' and sp.at > st.at and sp.at < a.at))
     ) w
  ), sums as (
    select w.uid,
           count(*) filter (where w.day >= v_from and (w.jobs > 0 or w.seen))::int as days,
           coalesce(sum(w.jobs) filter (where w.day >= v_from), 0)::int as jobs,
           coalesce(sum(least(w.jobs, v_target)) filter (where w.day >= v_from), 0)::numeric as capped,
           -- Counted from the day they started working, when that is inside the 30 days.
           case when bool_or(w.day < v_from and (w.jobs > 0 or w.seen)) then v_from
                else min(w.day) filter (where w.jobs > 0 or w.seen) end as started,
           bool_or(w.day = v_today and (w.jobs > 0 or w.seen)) as today
      from worked w group by w.uid
  ), wrong as (
    select x.uid, count(*)::int as n from (
      select y.created_by as uid from public.payment_reversals r join public.payments y on y.id = r.payment_id
       where r.status = 'approved' and r.decided_at >= v_from::timestamp at time zone 'Africa/Mogadishu' and r.decided_at < (v_to + 1)::timestamp at time zone 'Africa/Mogadishu'
      union all
      select y.created_by from public.payment_corrections c join public.payments y on y.id = c.payment_id
       where c.status = 'approved' and c.decided_at >= v_from::timestamp at time zone 'Africa/Mogadishu' and c.decided_at < (v_to + 1)::timestamp at time zone 'Africa/Mogadishu'
      union all
      select u.surveyor_id from public.surveys u
       where u.status = 'returned' and u.reviewed_at >= v_from::timestamp at time zone 'Africa/Mogadishu' and u.reviewed_at < (v_to + 1)::timestamp at time zone 'Africa/Mogadishu'
    ) x where x.uid is not null group by 1
  ), base as (
    select m.*, coalesce(g.n, 0) as bad,
           -- Friday is the day off; today counts only once they have worked.
           (select count(*)::int from generate_series(m.started::timestamp, v_to::timestamp, interval '1 day') c(day)
             where extract(isodow from c.day) <> 5 and (c.day::date <> v_today or m.today)) as expected
      from sums m left join wrong g on g.uid = m.uid
  ), parts as (
    select b.*,
           case when b.days = 0 then 0 else round(100 * least(1, b.days::numeric / greatest(b.expected, 1)))::int end as pd,
           case when b.days = 0 then 0 else round(100 * b.capped / (b.days * v_target))::int end as pw,
           case when b.jobs = 0 then 0 else round(100 * greatest(0, 1 - 5.0 * b.bad / b.jobs))::int end as pq
      from base b
  ), final as (
    select q.*, round(0.35 * q.pd + 0.5 * q.pw + 0.15 * q.pq)::int as total from parts q
  )
  select f.uid, case when f.days = 0 or f.expected < 3 then null else f.total end,
         case when f.days = 0 then 'none' when f.expected < 3 then 'new'
              when f.total >= 80 then 'very_good' when f.total >= 60 then 'good' when f.total >= 40 then 'improve' else 'bad' end,
         f.days, coalesce(f.expected, 0), f.jobs, case when f.days = 0 then 0 else round(f.jobs::numeric / f.days, 1) end,
         v_target, f.bad, f.pd, f.pw, f.pq, coalesce(f.started, v_from), v_to
    from final f;
end;
$$;
revoke all on function public.staff_scores(date, uuid) from public, anon;
grant execute on function public.staff_scores(date, uuid) to authenticated;
