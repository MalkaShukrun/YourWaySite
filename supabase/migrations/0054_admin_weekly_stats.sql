-- YourWay — the admin page's weekly table, and who has a ride alert on.
-- Run after 0053_edit_ride_alerts.sql. Safe to run again.
--
-- The weekly table: each whole week, Sunday to Saturday by Israel's date —
-- this week day by day and as a whole — and a total, counted as the daily
-- charts it replaces were (0042, 0044), so admin_daily_stats goes.
--
-- The email counts (0045) also count the passengers who have an alert (0051)
-- that hasn't expired.

-- ─── Weekly counts ───────────────────────────────────────────────────────────

-- The admin page no longer shows a table of days.
drop function if exists public.admin_daily_stats(date);

-- The counts from the Sunday of p_from's week to today, a row per period:
-- - 'week':      each whole week before this one, oldest first;
-- - 'day':       each day of this week up to today, oldest first;
-- - 'this_week': this week up to today;
-- - 'total':     the whole time.
-- first_day and last_day are the days a row counts; each row is the sum of
-- its days. Members who finished sign-up only, and a member counts once for
-- each day she came in (daily_visits, 0042); one without a route is one who
-- came in on a day she hadn't added any yet, removed ones included. Passengers
-- (0044): each active booking on a ride that has left, guests included, so out
-- and back count twice, leaving out dates the driver cancelled; today counts
-- only rides that have left so far. Returns no rows to anyone but admins.
-- Dropped first, so a re-run can change the returned columns.
drop function if exists public.admin_weekly_stats(date);

create function public.admin_weekly_stats(p_from date)
returns table (
  period               text,
  first_day            date,
  last_day             date,
  new_users            bigint,
  visitors             bigint,
  non_driver_visitors  bigint,
  passengers           bigint
)
language sql stable
security definer set search_path = ''
as $$
  with t as (
    select public.israel_today() as today,
           public.israel_today() - extract(dow from public.israel_today())::int as week_start,
           p_from - extract(dow from p_from)::int as first_sunday
  ),
  periods as (
    select 'week' as period, g::date as first_day, g::date + 6 as last_day, 1 as part
    from t, generate_series(t.first_sunday, t.week_start - 1, interval '7 days') g
    union all
    select 'day', d::date, d::date, 2
    from t, generate_series(t.week_start, t.today, interval '1 day') d
    union all
    select 'this_week', t.week_start, t.today, 3 from t
    union all
    select 'total', t.first_sunday, t.today, 4 from t
  )
  select
    w.period,
    w.first_day,
    w.last_day,
    (select count(*) from public.profiles p
     where p.phone is not null
       and (p.created_at at time zone 'Asia/Jerusalem')::date between w.first_day and w.last_day),
    (select count(*) from public.daily_visits v
     join public.profiles p on p.id = v.user_id
     where v.day between w.first_day and w.last_day and p.phone is not null),
    (select count(*) from public.daily_visits v
     join public.profiles p on p.id = v.user_id
     where v.day between w.first_day and w.last_day and p.phone is not null
       and not exists (select 1 from public.routes r
                       where r.driver_id = v.user_id
                         and (r.created_at at time zone 'Asia/Jerusalem')::date <= v.day)),
    (select count(*) from public.bookings b
     join public.routes r on r.id = b.route_id
     where b.ride_date between w.first_day and w.last_day and b.status = 'active'
       and public.departure_at(b.ride_date, r.out_time) <= now()
       and not exists (select 1 from public.ride_exceptions x
                       where x.route_id = b.route_id and x.ride_date = b.ride_date and x.cancelled))
  from periods w
  where public.is_admin()
  order by w.part, w.first_day
$$;

revoke execute on function public.admin_weekly_stats from anon, public;
grant execute on function public.admin_weekly_stats to authenticated;

-- ─── Email counts (0045, now with ride alerts) ───────────────────────────────

-- As in 0045, plus alert_passengers: members with an alert that hasn't
-- expired. An expired alert waits to be deleted until she next saves one, so
-- expires_at is checked here.
-- Dropped first: "create or replace" can't add a returned column.
drop function if exists public.admin_email_stats();

create function public.admin_email_stats()
returns table (
  ride_emails          bigint,
  daily_email          bigint,
  daily_email_updates  bigint,
  alert_passengers     bigint
)
language sql stable
security definer set search_path = ''
as $$
  select
    count(*) filter (where p.ride_emails_enabled),
    count(*) filter (where p.daily_email_enabled),
    count(*) filter (where p.daily_email_enabled and p.daily_email_updates_enabled),
    count(*) filter (where exists (select 1 from public.ride_alerts a
                                   where a.passenger_id = p.id and a.expires_at > now()))
  from public.profiles p
  where p.phone is not null
  having public.is_admin()
$$;

revoke execute on function public.admin_email_stats from anon, public;
grant execute on function public.admin_email_stats to authenticated;
