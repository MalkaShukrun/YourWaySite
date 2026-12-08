-- YourWay — return trips: which routes migration 0055 would link (dry run).
-- Read-only: run it in Supabase → SQL Editor BEFORE 0055_return_trips.sql and
-- review the list. Nothing is changed. Spec: docs/RETURN-TRIP-SPEC.md §7.2.
--
-- Two routes are linked when ALL of these hold, and the match is unique on
-- both sides:
--   • same driver, both active; a one-time ride not departed and not
--     cancelled for its date;
--   • their groups are exact reverses (A ← B and B ← A);
--   • same kind; recurring: the same set of weekdays; one-time: the same date;
--   • different departure times — the earlier is the outbound ("הלוך").
--
-- The result has one row per route that has at least one candidate:
--   status = 'link'      → it would be linked to `partner` (listed once, outbound first);
--   status = 'ambiguous' → skipped: more than one candidate on one side.
-- Also safe to run after 0055: routes already linked are left out.

with eligible as (
  select r.*
  from public.routes r
  where r.is_active
    and (to_jsonb(r) ->> 'pair_id') is null
    and (r.kind = 'recurring'
         or (public.departure_at(r.ride_date, r.out_time) > now()
             and not exists (select 1 from public.ride_exceptions x
                             where x.route_id = r.id and x.ride_date = r.ride_date and x.cancelled)))
),
candidates as (
  select a.id as a_id, b.id as b_id
  from eligible a
  join eligible b on b.driver_id = a.driver_id and b.id <> a.id and b.kind = a.kind
  join public.ride_groups ga on ga.id = a.group_id
  join public.ride_groups gb on gb.id = b.group_id
  where gb.origin = ga.destination and gb.destination = ga.origin
    and a.out_time <> b.out_time
    and case when a.kind = 'recurring'
             then a.weekdays @> b.weekdays and a.weekdays <@ b.weekdays
             else a.ride_date = b.ride_date end
),
counted as (
  select c.a_id, c.b_id,
         count(*) over (partition by c.a_id) as a_count,
         (select count(*) from candidates c2 where c2.a_id = c.b_id) as b_count
  from candidates c
)
select case when c.a_count = 1 and c.b_count = 1 then 'link' else 'ambiguous' end as status,
       p.full_name as driver,
       p.email     as driver_email,
       a.kind,
       case when a.kind = 'recurring' then array_to_string(a.weekdays, ',') else a.ride_date::text end as days_or_date,
       ga.origin || ' ← ' || ga.destination as route,
       to_char(a.out_time, 'HH24:MI') as time,
       gb.origin || ' ← ' || gb.destination as partner_route,
       to_char(b.out_time, 'HH24:MI') as partner_time,
       a.id as route_id,
       b.id as partner_id
from counted c
join public.routes a on a.id = c.a_id
join public.routes b on b.id = c.b_id
join public.ride_groups ga on ga.id = a.group_id
join public.ride_groups gb on gb.id = b.group_id
join public.profiles p on p.id = a.driver_id
-- A pair once, from its outbound; every ambiguous route on its own row.
where (c.a_count = 1 and c.b_count = 1 and a.out_time < b.out_time)
   or not (c.a_count = 1 and c.b_count = 1)
order by status desc, driver, a.out_time;
