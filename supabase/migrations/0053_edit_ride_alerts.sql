-- YourWay — a passenger edits one of her ride alerts.
-- Run after 0052_seat_alerts.sql. Safe to run again.
--
-- "עריכה" in "ההתראות שלי" (spec C11) opens the same form as saving one (C10),
-- filled from the alert. Saving checks what create_ride_alert (0051) checks —
-- places, dates not past, a start not after the end, no duplicate of another
-- of her alerts — but not the limit: the alert stays one of hers. Its expiry is
-- worked out again from the new dates as if saved now (no dates: 7 days from
-- the edit). Matches still waiting to be emailed (0051, 0052) were for what
-- the alert asked before, so they're dropped; those already sent are kept, so
-- a ride date she was told about isn't sent again. As when saving, routes
-- published earlier aren't matched against it.
--
-- The checks both share move to two helpers below, and create_ride_alert is
-- redefined to use them (unchanged otherwise).

-- ─── Shared checks ───────────────────────────────────────────────────────────

-- An alert's picks as kept: each once, in order, without nulls — so the same
-- places picked in another order are a duplicate.
create or replace function public.ride_alert_picks(p_picks text[])
returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce((select array_agg(distinct p order by p) from unnest(p_picks) p where p is not null), '{}')
$$;

-- Raises INVALID_ALERT unless each end has 1–30 picks, each "city:<name>" or a
-- place id (as search keeps them, 0050), and the dates aren't past or reversed.
create or replace function public.check_ride_alert(p_origins text[], p_destinations text[], p_start_date date, p_end_date date)
returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if cardinality(p_origins) not between 1 and 30 or cardinality(p_destinations) not between 1 and 30
     or exists (select 1 from unnest(p_origins || p_destinations) x
                where x !~ '^(city:.{1,40}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$')
     or p_start_date < public.israel_today() or p_end_date < public.israel_today()
     or p_start_date > p_end_date then
    raise exception 'INVALID_ALERT' using errcode = '22023';
  end if;
end
$$;

revoke execute on function public.ride_alert_picks from anon, authenticated, public;
revoke execute on function public.check_ride_alert from anon, authenticated, public;

-- ─── Saving (0051, now with the shared checks) ───────────────────────────────

-- Saves an alert for the signed-in passenger and returns its id. Errors:
-- INVALID_ALERT (bad picks, a past date, a start after the end), ALERT_LIMIT
-- (she already has 3) and ALERT_DUPLICATE (the same places and ranges).
create or replace function public.create_ride_alert(
  p_origins      text[],
  p_destinations text[],
  p_start_date   date default null,
  p_end_date     date default null,
  p_from_time    time default null,
  p_until_time   time default null
)
returns uuid
language plpgsql volatile
security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_origins text[] := public.ride_alert_picks(p_origins);
  v_destinations text[] := public.ride_alert_picks(p_destinations);
  v_id uuid;
begin
  if v_user is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '42501';
  end if;
  perform public.check_ride_alert(v_origins, v_destinations, p_start_date, p_end_date);

  -- One save at a time per passenger, so two at once can't pass the limit.
  perform 1 from public.profiles where id = v_user for update;

  delete from public.ride_alerts where passenger_id = v_user and expires_at <= now();

  if (select count(*) from public.ride_alerts where passenger_id = v_user) >= 3 then
    raise exception 'ALERT_LIMIT' using errcode = '23514';
  end if;

  begin
    insert into public.ride_alerts (passenger_id, origins, destinations, start_date, end_date, from_time, until_time, expires_at)
    values (v_user, v_origins, v_destinations, p_start_date, p_end_date, p_from_time, p_until_time,
            public.ride_alert_expiry(p_start_date, p_end_date, now()))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'ALERT_DUPLICATE' using errcode = '23505';
  end;
  return v_id;
end
$$;

revoke execute on function public.create_ride_alert from anon, public;
grant execute on function public.create_ride_alert to authenticated;

-- ─── Editing ─────────────────────────────────────────────────────────────────

-- Updates one of the signed-in passenger's alerts. Errors: ALERT_NOT_FOUND
-- (not hers, or expired — the same for both, so another's alert isn't
-- revealed), INVALID_ALERT and ALERT_DUPLICATE (as when saving).
create or replace function public.update_ride_alert(
  p_alert_id     uuid,
  p_origins      text[],
  p_destinations text[],
  p_start_date   date default null,
  p_end_date     date default null,
  p_from_time    time default null,
  p_until_time   time default null
)
returns void
language plpgsql volatile
security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_origins text[] := public.ride_alert_picks(p_origins);
  v_destinations text[] := public.ride_alert_picks(p_destinations);
begin
  if v_user is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '42501';
  end if;
  perform public.check_ride_alert(v_origins, v_destinations, p_start_date, p_end_date);

  perform 1 from public.ride_alerts
  where id = p_alert_id and passenger_id = v_user and expires_at > now()
  for update;
  if not found then
    raise exception 'ALERT_NOT_FOUND' using errcode = 'P0002';
  end if;

  begin
    update public.ride_alerts
    set origins = v_origins, destinations = v_destinations,
        start_date = p_start_date, end_date = p_end_date,
        from_time = p_from_time, until_time = p_until_time,
        expires_at = public.ride_alert_expiry(p_start_date, p_end_date, now())
    where id = p_alert_id;
  exception when unique_violation then
    raise exception 'ALERT_DUPLICATE' using errcode = '23505';
  end;

  delete from public.alert_matches where alert_id = p_alert_id and sent_at is null;
  delete from public.alert_seat_matches where alert_id = p_alert_id and sent_at is null;
end
$$;

revoke execute on function public.update_ride_alert from anon, public;
grant execute on function public.update_ride_alert to authenticated;
