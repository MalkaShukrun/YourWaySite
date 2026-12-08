-- YourWay — return trips: an outbound and a return route of the same driver, linked.
-- Run after 0054_admin_weekly_stats.sql. Safe to run again.
-- Spec: docs/RETURN-TRIP-SPEC.md. Before running it on the live database, run
-- supabase/snippets/return_trip_pairs_dry_run.sql and review the pairs it lists.
--
-- A driver who goes and comes back publishes two routes. They stay two separate
-- routes — each with its own card, seats, bookings, cancellations and charges —
-- and are now linked as a pair: both legs share a pair_id, and leg says which
-- is the outbound ("הלוך", the earlier) and which the return ("חזור"). The link
-- is only for creating both at once, showing the partner, and booking both at
-- once; it never changes either route's details, so it isn't part of the lock
-- on booked routes (0037).
--
--   • save_route_pair: creates both legs and links them, in one transaction.
--   • add_opposite_route: creates the other direction for an existing route.
--   • link_routes / unlink_route: link two existing routes of hers, or undo it.
--   • remove_route: removes a route, and with p_with_partner its partner too.
--   • Removing a leg (is_active → false) unlinks both legs: the other one
--     becomes a standalone route.
--   • get_ride, search_rides, driver_rides, my_bookings and claim_ride_emails
--     return the leg and the partner.
--   • Existing obvious pairs are linked once, below (spec §7.2).
--   • routes.return_time (since 0002, always null, never used) is dropped.

-- ─── routes.return_time ──────────────────────────────────────────────────────

-- Stops here, before anything changes, if any route has a return_time.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'routes' and column_name = 'return_time') then
    if exists (select 1 from public.routes where return_time is not null) then
      raise exception 'RETURN_TIME_IN_USE: some routes have a return_time — nothing was changed';
    end if;
  end if;
end $$;

-- These return it; they are recreated below with their new columns.
drop function if exists public.search_rides(uuid, date, text, time, time);
drop function if exists public.get_ride(uuid, date);
drop function if exists public.driver_rides(date);
drop function if exists public.my_bookings();

alter table public.routes drop column if exists return_time;

-- ─── The link ────────────────────────────────────────────────────────────────

alter table public.routes add column if not exists pair_id uuid;
alter table public.routes add column if not exists leg text;

alter table public.routes drop constraint if exists routes_leg_check;
alter table public.routes add constraint routes_leg_check check (leg in ('out', 'return'));
alter table public.routes drop constraint if exists routes_pair_leg_together;
alter table public.routes add constraint routes_pair_leg_together check ((pair_id is null) = (leg is null));

-- At most one outbound and one return per pair.
create unique index if not exists routes_pair_leg on public.routes (pair_id, leg) where pair_id is not null;

-- ─── The lock ignores the link ───────────────────────────────────────────────

-- As in 0037, with pair_id and leg left out of the booked-route check, like
-- notes: linking or unlinking a booked route changes nothing a passenger booked.
create or replace function public.lock_route()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if auth.uid() is null then return new; end if;
  -- Never put back on the schedule, and nothing changes on a removed route.
  if (new.is_active and not old.is_active)
     or (not old.is_active and to_jsonb(new) - 'is_active' is distinct from to_jsonb(old) - 'is_active') then
    raise exception 'ROUTE_LOCKED';
  end if;
  if to_jsonb(new) - 'is_active' - 'notes' - 'pair_id' - 'leg'
       is distinct from to_jsonb(old) - 'is_active' - 'notes' - 'pair_id' - 'leg'
     and exists (select 1 from public.bookings where route_id = old.id) then
    raise exception 'ROUTE_LOCKED';
  end if;
  return new;
end;
$$;

revoke execute on function public.lock_route from anon, authenticated, public;

-- ─── Keeping a pair whole ────────────────────────────────────────────────────

-- Removing a leg unlinks both: the other leg becomes a standalone route. Only
-- pair_id and leg change on the other leg — not the columns that cancel its
-- bookings (0018) — so its bookings stay as they are.
create or replace function public.unlink_removed_route()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if old.is_active and not new.is_active and old.pair_id is not null then
    update public.routes set pair_id = null, leg = null where pair_id = old.pair_id and id <> old.id;
    new.pair_id := null;
    new.leg := null;
  end if;
  return new;
end;
$$;

revoke execute on function public.unlink_removed_route from anon, authenticated, public;

drop trigger if exists routes_unlink_on_remove on public.routes;
create trigger routes_unlink_on_remove
  before update of is_active on public.routes
  for each row execute function public.unlink_removed_route();

-- Whatever sets or changes a linked route — the functions below, the editor
-- (save_route) or a direct update — a pair is always one outbound and one
-- return, both active, of the same driver, in different groups, the return
-- leaving later. Checked after the statement, so both legs can be set in one.
create or replace function public.check_route_pair()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_pair uuid;
  v_out  public.routes;
  v_ret  public.routes;
begin
  select pair_id into v_pair from public.routes where id = new.id;
  if v_pair is null then return null; end if;
  select * into v_out from public.routes where pair_id = v_pair and leg = 'out';
  select * into v_ret from public.routes where pair_id = v_pair and leg = 'return';
  if v_out.id is null or v_ret.id is null or v_out.driver_id <> v_ret.driver_id
     or not v_out.is_active or not v_ret.is_active then
    raise exception 'CANNOT_LINK';
  end if;
  if v_out.group_id = v_ret.group_id then raise exception 'RETURN_SAME_GROUP'; end if;
  if v_ret.out_time <= v_out.out_time then raise exception 'RETURN_TIME_ORDER'; end if;
  return null;
end;
$$;

revoke execute on function public.check_route_pair from anon, authenticated, public;

drop trigger if exists routes_check_pair on public.routes;
create trigger routes_check_pair
  after insert or update of pair_id, leg, out_time, group_id, driver_id, is_active on public.routes
  for each row execute function public.check_route_pair();

-- A route a pair can still be made with: recurring, or a one-time ride that
-- hasn't departed and wasn't cancelled for its date.
create or replace function public.route_is_current(r public.routes)
returns boolean
language sql stable
set search_path = ''
as $$
  select r.is_active
     and (r.kind = 'recurring'
          or (public.departure_at(r.ride_date, r.out_time) > now()
              and not exists (select 1 from public.ride_exceptions x
                              where x.route_id = r.id and x.ride_date = r.ride_date and x.cancelled)))
$$;

-- Two standalone routes of hers that link_routes accepts: different groups,
-- the same kind, at least one weekday in common (recurring) or the same date
-- (one-time), and different times. lib/driver/pairs.ts (canLink) mirrors it.
create or replace function public.routes_can_link(a public.routes, b public.routes)
returns boolean
language sql stable
set search_path = ''
as $$
  select a.id <> b.id and a.driver_id = b.driver_id
     and a.pair_id is null and b.pair_id is null
     and public.route_is_current(a) and public.route_is_current(b)
     and a.group_id <> b.group_id and a.kind = b.kind and a.out_time <> b.out_time
     and case when a.kind = 'recurring' then a.weekdays && b.weekdays else a.ride_date = b.ride_date end
$$;

revoke execute on function public.route_is_current, public.routes_can_link from anon, public;
grant execute on function public.route_is_current, public.routes_can_link to authenticated;

-- ─── Saving ──────────────────────────────────────────────────────────────────

-- As in 0011, without return_time. Editing a leg of a pair goes through it too:
-- check_route_pair refuses a time that puts the return at or before the
-- outbound (RETURN_TIME_ORDER), or the partner's group (RETURN_SAME_GROUP).
create or replace function public.save_route(p_route_id uuid, p_route jsonb, p_stops jsonb)
returns uuid
language plpgsql
security invoker set search_path = ''
as $$
declare
  v_id        uuid;
  v_kind      public.route_kind := (p_route ->> 'kind')::public.route_kind;
  v_weekdays  smallint[];
  v_stop      jsonb;
  v_stop_kind public.stop_kind;
  v_stop_id   uuid;
  v_keep      uuid[] := '{}';
  v_pickups   smallint := 0;
  v_dropoffs  smallint := 0;
  v_position  smallint;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;

  select coalesce(array_agg(d::smallint order by d::smallint), '{}')
  into v_weekdays
  from jsonb_array_elements_text(coalesce(p_route -> 'weekdays', '[]')) d;

  if p_route_id is null then
    insert into public.routes (driver_id, group_id, kind, weekdays, ride_date, out_time, seats, price, notes)
    values (
      auth.uid(),
      (p_route ->> 'group_id')::uuid,
      v_kind,
      case when v_kind = 'recurring' then v_weekdays else '{}' end,
      nullif(p_route ->> 'ride_date', '')::date,
      (p_route ->> 'out_time')::time,
      (p_route ->> 'seats')::smallint,
      (p_route ->> 'price')::numeric,
      nullif(btrim(p_route ->> 'notes'), '')
    )
    returning id into v_id;
  else
    update public.routes set
      group_id    = (p_route ->> 'group_id')::uuid,
      kind        = v_kind,
      weekdays    = case when v_kind = 'recurring' then v_weekdays else '{}' end,
      ride_date   = nullif(p_route ->> 'ride_date', '')::date,
      out_time    = (p_route ->> 'out_time')::time,
      seats       = (p_route ->> 'seats')::smallint,
      price       = (p_route ->> 'price')::numeric,
      notes       = nullif(btrim(p_route ->> 'notes'), '')
    where id = p_route_id and driver_id = auth.uid() and is_active
    returning id into v_id;
    if v_id is null then raise exception 'ROUTE_NOT_FOUND'; end if;
  end if;

  for v_stop in select * from jsonb_array_elements(p_stops) loop
    v_stop_kind := (v_stop ->> 'kind')::public.stop_kind;
    if v_stop_kind = 'pickup' then
      v_pickups := v_pickups + 1; v_position := v_pickups;
    else
      v_dropoffs := v_dropoffs + 1; v_position := v_dropoffs;
    end if;

    v_stop_id := nullif(v_stop ->> 'id', '')::uuid;
    if v_stop_id is not null then
      update public.stops set
        kind = v_stop_kind, label = v_stop ->> 'label',
        lat = (v_stop ->> 'lat')::double precision, lng = (v_stop ->> 'lng')::double precision,
        position = v_position, is_active = true
      where id = v_stop_id and route_id = v_id
      returning id into v_stop_id;
    end if;
    if v_stop_id is null then
      insert into public.stops (route_id, kind, label, lat, lng, position)
      values (v_id, v_stop_kind, v_stop ->> 'label',
              (v_stop ->> 'lat')::double precision, (v_stop ->> 'lng')::double precision, v_position)
      returning id into v_stop_id;
    end if;
    v_keep := v_keep || v_stop_id;
  end loop;

  if v_pickups = 0 or v_dropoffs = 0 then raise exception 'STOPS_REQUIRED'; end if;

  -- Stops removed from the route: archive the ones bookings point at, delete the rest.
  update public.stops s set is_active = false
  where s.route_id = v_id and s.is_active and not (s.id = any (v_keep))
    and exists (select 1 from public.bookings b where b.pickup_stop_id = s.id or b.dropoff_stop_id = s.id);
  delete from public.stops s
  where s.route_id = v_id and not (s.id = any (v_keep))
    and not exists (select 1 from public.bookings b where b.pickup_stop_id = s.id or b.dropoff_stop_id = s.id);

  return v_id;
end;
$$;

-- A new ride with its return, published together or not at all (spec §5.1).
-- The return runs on the outbound's kind, days and date [Q1] and leaves later
-- the same day [Q3]. An error in the return's part is prefixed RETURN_
-- (RETURN_STOPS_REQUIRED), so the editor can say which leg it is about.
create or replace function public.save_route_pair(p_out jsonb, p_out_stops jsonb, p_return jsonb, p_return_stops jsonb)
returns table (out_route_id uuid, return_route_id uuid)
language plpgsql
security invoker set search_path = ''
as $$
declare
  v_out    uuid;
  v_return uuid;
  v_pair   uuid := gen_random_uuid();
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if (p_return ->> 'group_id') = (p_out ->> 'group_id') then raise exception 'RETURN_SAME_GROUP'; end if;
  if (p_return ->> 'out_time')::time <= (p_out ->> 'out_time')::time then raise exception 'RETURN_TIME_ORDER'; end if;

  v_out := public.save_route(null, p_out, p_out_stops);
  begin
    v_return := public.save_route(
      null,
      p_return || jsonb_build_object(
        'kind', p_out -> 'kind',
        'weekdays', coalesce(p_out -> 'weekdays', '[]'::jsonb),
        'ride_date', p_out -> 'ride_date'),
      p_return_stops);
  exception when others then
    raise exception 'RETURN_%', sqlerrm using errcode = sqlstate;
  end;

  update public.routes set pair_id = v_pair, leg = case when id = v_out then 'out' else 'return' end
  where id in (v_out, v_return);
  return query select v_out, v_return;
end;
$$;

-- The other direction for an existing standalone route of hers — booked or
-- not: the existing route isn't changed (spec §5.5). The new route runs on its
-- kind, days and date; the earlier of the two is the outbound.
create or replace function public.add_opposite_route(p_route_id uuid, p_route jsonb, p_stops jsonb)
returns uuid
language plpgsql
security invoker set search_path = ''
as $$
declare
  v_route    public.routes;
  v_new      uuid;
  v_new_time time := (p_route ->> 'out_time')::time;
  v_pair     uuid := gen_random_uuid();
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  select * into v_route from public.routes
  where id = p_route_id and driver_id = auth.uid() and is_active
  for update;
  if not found or not public.route_is_current(v_route) then raise exception 'ROUTE_NOT_FOUND'; end if;
  if v_route.pair_id is not null then raise exception 'ALREADY_PAIRED'; end if;
  if (p_route ->> 'group_id')::uuid = v_route.group_id then raise exception 'RETURN_SAME_GROUP'; end if;
  if v_new_time = v_route.out_time then raise exception 'RETURN_TIME_ORDER'; end if;

  v_new := public.save_route(
    null,
    p_route || jsonb_build_object('kind', v_route.kind, 'weekdays', to_jsonb(v_route.weekdays), 'ride_date', v_route.ride_date),
    p_stops);

  update public.routes set
    pair_id = v_pair,
    leg = case when (id = v_new) = (v_new_time > v_route.out_time) then 'return' else 'out' end
  where id in (p_route_id, v_new);
  return v_new;
end;
$$;

-- Link two existing standalone routes of hers (spec §5.5a). Nothing else changes.
create or replace function public.link_routes(p_route_id uuid, p_other_route_id uuid)
returns void
language plpgsql
security invoker set search_path = ''
as $$
declare
  v_a    public.routes;
  v_b    public.routes;
  v_pair uuid := gen_random_uuid();
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  select * into v_a from public.routes where id = p_route_id and driver_id = auth.uid() and is_active for update;
  if not found then raise exception 'ROUTE_NOT_FOUND'; end if;
  select * into v_b from public.routes where id = p_other_route_id and driver_id = auth.uid() and is_active for update;
  if not found then raise exception 'ROUTE_NOT_FOUND'; end if;
  if v_a.pair_id is not null or v_b.pair_id is not null then raise exception 'ALREADY_PAIRED'; end if;
  if not public.routes_can_link(v_a, v_b) then raise exception 'CANNOT_LINK'; end if;

  update public.routes set
    pair_id = v_pair,
    leg = case when out_time = least(v_a.out_time, v_b.out_time) then 'out' else 'return' end
  where id in (v_a.id, v_b.id);
end;
$$;

-- Both legs become standalone routes again, still published (spec §5.6).
create or replace function public.unlink_route(p_route_id uuid)
returns void
language plpgsql
security invoker set search_path = ''
as $$
declare
  v_pair uuid;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  select pair_id into v_pair from public.routes where id = p_route_id and driver_id = auth.uid() and is_active;
  if not found then raise exception 'ROUTE_NOT_FOUND'; end if;
  if v_pair is null then return; end if;
  update public.routes set pair_id = null, leg = null where pair_id = v_pair and driver_id = auth.uid();
end;
$$;

-- "הסרת המסלול" (spec §5.7): takes the route off the schedule, and with
-- p_with_partner its partner too, together. Each by today's rules: upcoming
-- bookings are cancelled (0018), and a one-time ride that already departed
-- can't be removed (RIDE_PAST, 0024).
create or replace function public.remove_route(p_route_id uuid, p_with_partner boolean default false)
returns void
language plpgsql
security invoker set search_path = ''
as $$
declare
  v_pair uuid;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  select pair_id into v_pair from public.routes where id = p_route_id and driver_id = auth.uid() and is_active;
  if not found then raise exception 'ROUTE_NOT_FOUND'; end if;
  -- The partner first: removing it unlinks both, so the route itself then
  -- goes as a standalone one.
  if p_with_partner and v_pair is not null then
    update public.routes set is_active = false
    where pair_id = v_pair and id <> p_route_id and driver_id = auth.uid() and is_active;
  end if;
  update public.routes set is_active = false where id = p_route_id and driver_id = auth.uid();
end;
$$;

revoke execute on function public.save_route, public.save_route_pair, public.add_opposite_route,
  public.link_routes, public.unlink_route, public.remove_route from anon, public;
grant execute on function public.save_route, public.save_route_pair, public.add_opposite_route,
  public.link_routes, public.unlink_route, public.remove_route to authenticated;

-- ─── Reading ─────────────────────────────────────────────────────────────────

-- As in 0020, without return_time, plus the leg and the partner's time on that
-- date: null when the route is standalone, or when the partner isn't available
-- that date (doesn't run, removed, cancelled, departed, or its group hidden).
create function public.search_rides(
  p_group_id  uuid default null,
  p_date      date default null,
  p_kind      text default null,
  p_from_time time default null,
  p_to_time   time default null
)
returns table (
  route_id      uuid,
  ride_date     date,
  kind          text,
  driver_id     uuid,
  driver_name   text,
  origin        text,
  destination   text,
  out_time      time,
  seats         smallint,
  seats_left    integer,
  price         numeric,
  notes         text,
  leg           text,
  partner_time  time
)
language sql stable
security definer set search_path = ''
as $$
  with days as (
    select d::date as ride_date
    from generate_series(
      coalesce(p_date, public.israel_today()),
      coalesce(p_date, public.israel_today() + 6),
      interval '1 day'
    ) d
  )
  select r.id, days.ride_date, r.kind::text, r.driver_id, p.full_name, g.origin, g.destination,
         coalesce(x.out_time, r.out_time), r.seats,
         r.seats - (select count(*) from public.bookings b
                    where b.route_id = r.id and b.ride_date = days.ride_date and b.status = 'active')::integer,
         r.price, r.notes, r.leg,
         (select coalesce(qx.out_time, q.out_time)
          from public.routes q
          join public.ride_groups qg on qg.id = q.group_id and qg.is_active
          left join public.ride_exceptions qx on qx.route_id = q.id and qx.ride_date = days.ride_date
          where r.pair_id is not null and q.pair_id = r.pair_id and q.id <> r.id and q.is_active
            and public.route_runs_on(q, days.ride_date)
            and coalesce(qx.cancelled, false) = false
            and public.departure_at(days.ride_date, coalesce(qx.out_time, q.out_time)) > now())
  from public.routes r
  join days on public.route_runs_on(r, days.ride_date)
  join public.ride_groups g on g.id = r.group_id and g.is_active
  join public.profiles p on p.id = r.driver_id
  left join public.ride_exceptions x on x.route_id = r.id and x.ride_date = days.ride_date
  where auth.uid() is not null
    and r.is_active
    and coalesce(x.cancelled, false) = false
    and public.departure_at(days.ride_date, coalesce(x.out_time, r.out_time)) > now()
    and (p_group_id is null or r.group_id = p_group_id)
    and (p_kind is null or r.kind = p_kind::public.route_kind)
    and (p_from_time is null or coalesce(x.out_time, r.out_time) >= p_from_time)
    and (p_to_time is null or coalesce(x.out_time, r.out_time) < p_to_time)
  order by days.ride_date, coalesce(x.out_time, r.out_time)
$$;

-- As in 0027, without return_time, plus the leg and the partner on that date:
-- its route, leg, places, time, seats left and price, whether it can be booked
-- that date (active, runs, not cancelled, not departed, group visible) and her
-- own booking on it. The partner columns are null for a standalone route.
create function public.get_ride(p_route_id uuid, p_date date)
returns table (
  route_id               uuid,
  ride_date              date,
  kind                   text,
  driver_id              uuid,
  driver_name            text,
  driver_phone           text,
  driver_email           text,
  vehicle_model          text,
  vehicle_color          text,
  origin                 text,
  destination            text,
  out_time               time,
  seats                  smallint,
  seats_left             integer,
  price                  numeric,
  notes                  text,
  is_available           boolean,
  my_booking_id          uuid,
  leg                    text,
  partner_route_id       uuid,
  partner_leg            text,
  partner_origin         text,
  partner_destination    text,
  partner_time           time,
  partner_seats_left     integer,
  partner_price          numeric,
  partner_available      boolean,
  partner_my_booking_id  uuid
)
language sql stable
security definer set search_path = ''
as $$
  with mine as (
    select b.id from public.bookings b
    where b.route_id = p_route_id and b.ride_date = p_date
      and b.passenger_id = auth.uid() and b.status = 'active'
  )
  select r.id, p_date, r.kind::text, r.driver_id, p.full_name,
         case when exists (select 1 from mine) then p.phone end,
         case when exists (select 1 from mine) then p.email end,
         p.vehicle_model, p.vehicle_color, g.origin, g.destination,
         r.out_time, r.seats,
         r.seats - (select count(*) from public.bookings b
                    where b.route_id = r.id and b.ride_date = p_date and b.status = 'active')::integer,
         r.price, r.notes,
         r.is_active and g.is_active and public.route_runs_on(r, p_date) and coalesce(x.cancelled, false) = false
           and public.departure_at(p_date, r.out_time) > now(),
         (select id from mine),
         r.leg,
         q.id, q.leg, qg.origin, qg.destination, q.out_time,
         q.seats - (select count(*) from public.bookings b
                    where b.route_id = q.id and b.ride_date = p_date and b.status = 'active')::integer,
         q.price,
         q.is_active and qg.is_active and public.route_runs_on(q, p_date) and coalesce(qx.cancelled, false) = false
           and public.departure_at(p_date, q.out_time) > now(),
         (select b.id from public.bookings b
          where b.route_id = q.id and b.ride_date = p_date and b.passenger_id = auth.uid() and b.status = 'active')
  from public.routes r
  join public.ride_groups g on g.id = r.group_id
  join public.profiles p on p.id = r.driver_id
  left join public.ride_exceptions x on x.route_id = r.id and x.ride_date = p_date
  left join public.routes q on r.pair_id is not null and q.pair_id = r.pair_id and q.id <> r.id
  left join public.ride_groups qg on qg.id = q.group_id
  left join public.ride_exceptions qx on qx.route_id = q.id and qx.ride_date = p_date
  where auth.uid() is not null and r.id = p_route_id
$$;

-- As in 0003, without return_time, plus the leg and the partner on that date:
-- its route and time, and whether it can still be cancelled together with this
-- one (runs that date, not cancelled, not departed). Null when standalone.
create function public.driver_rides(p_date date)
returns table (
  route_id            uuid,
  kind                text,
  origin              text,
  destination         text,
  out_time            time,
  scheduled_out_time  time,
  seats               smallint,
  price               numeric,
  cancelled           boolean,
  booked              integer,
  leg                 text,
  pair_id             uuid,
  partner_route_id    uuid,
  partner_time        time,
  partner_cancellable boolean
)
language sql stable
security definer set search_path = ''
as $$
  select r.id, r.kind::text, g.origin, g.destination,
         coalesce(x.out_time, r.out_time), r.out_time, r.seats, r.price,
         coalesce(x.cancelled, false),
         (select count(*) from public.bookings b
          where b.route_id = r.id and b.ride_date = p_date and b.status = 'active')::integer,
         r.leg, r.pair_id, q.id, coalesce(qx.out_time, q.out_time),
         case when q.id is not null then
           q.is_active and public.route_runs_on(q, p_date) and coalesce(qx.cancelled, false) = false
             and public.departure_at(p_date, coalesce(qx.out_time, q.out_time)) > now()
         end
  from public.routes r
  join public.ride_groups g on g.id = r.group_id
  left join public.ride_exceptions x on x.route_id = r.id and x.ride_date = p_date
  left join public.routes q on r.pair_id is not null and q.pair_id = r.pair_id and q.id <> r.id
  left join public.ride_exceptions qx on qx.route_id = q.id and qx.ride_date = p_date
  where r.driver_id = auth.uid() and r.is_active and public.route_runs_on(r, p_date)
  order by coalesce(x.out_time, r.out_time)
$$;

-- As in 0019, plus the route's leg and pair, for the tag and the cancel
-- choice in my rides (spec §6.3).
create function public.my_bookings()
returns table (
  booking_id      uuid,
  route_id        uuid,
  ride_date       date,
  status          text,
  is_paid         boolean,
  ride_cancelled  boolean,
  kind            text,
  origin          text,
  destination     text,
  out_time        time,
  departure_at    timestamptz,
  price           numeric,
  pickup_label    text,
  dropoff_label   text,
  driver_id       uuid,
  driver_name     text,
  driver_phone    text,
  driver_email    text,
  leg             text,
  pair_id         uuid
)
language sql stable
security definer set search_path = ''
as $$
  select b.id, b.route_id, b.ride_date, b.status::text, b.is_paid, coalesce(x.cancelled, false),
         r.kind::text, g.origin, g.destination,
         coalesce(x.out_time, r.out_time),
         public.departure_at(b.ride_date, coalesce(x.out_time, r.out_time)),
         b.price, ps.label, ds.label,
         r.driver_id, p.full_name,
         case when b.status in ('active', 'late_cancelled') then p.phone end,
         case when b.status in ('active', 'late_cancelled') then p.email end,
         r.leg, r.pair_id
  from public.bookings b
  join public.routes r on r.id = b.route_id
  join public.ride_groups g on g.id = r.group_id
  join public.profiles p on p.id = r.driver_id
  join public.stops ps on ps.id = b.pickup_stop_id
  join public.stops ds on ds.id = b.dropoff_stop_id
  left join public.ride_exceptions x on x.route_id = r.id and x.ride_date = b.ride_date
  where b.passenger_id = auth.uid()
  order by b.ride_date, coalesce(x.out_time, r.out_time)
$$;

revoke execute on function public.search_rides, public.get_ride, public.driver_rides, public.my_bookings from anon, public;
grant execute on function public.search_rides, public.get_ride, public.driver_rides, public.my_bookings to authenticated;

-- ─── Emails ──────────────────────────────────────────────────────────────────

-- As in 0043, plus each ride's pair_id and leg, so an email whose rides are
-- all outbound-and-return pairs of the same date can say so in its subject
-- (ride-emails.ts, spec §6.4).
create or replace function public.claim_ride_emails()
returns table (
  ids      bigint[],
  kind     text,
  to_name  text,
  to_email text,
  rides    jsonb
)
language plpgsql
security definer set search_path = ''
as $$
begin
  delete from public.email_outbox o where o.sent_at < now() - interval '30 days';

  return query
  with waiting as (
    select o.recipient from public.email_outbox o
    where o.sent_at is null
    group by o.recipient
    order by min(o.id)
    limit 50
  ),
  picked as (
    select o.id, o.kind, o.recipient, o.booking_id
    from public.email_outbox o
    where o.sent_at is null and o.recipient in (select w.recipient from waiting w)
    for update skip locked
  ),
  marked as (
    update public.email_outbox u set sent_at = now()
    from picked k
    where u.id = k.id
    returning u.id
  ),
  items as (
    select k.id, k.kind, k.recipient, b.ride_date, r.out_time,
           jsonb_strip_nulls(jsonb_build_object(
             'ride_date',      b.ride_date,
             'out_time',       to_char(r.out_time, 'HH24:MI'),
             'origin',         g.origin,
             'destination',    g.destination,
             'pickup',         pu.label,
             'dropoff',        dr.label,
             'price',          case when k.kind = 'booked' then b.price end,
             'driver_name',    case when k.kind <> 'passenger_cancelled' then d.full_name end,
             'driver_phone',   case when k.kind in ('booked', 'ride_cancelled') then d.phone end,
             'passenger_name', case when k.kind = 'passenger_cancelled' then pa.full_name end,
             'pair_id',        r.pair_id,
             'leg',            r.leg
           )) as ride
    from picked k
    join public.bookings b on b.id = k.booking_id
    join public.routes r on r.id = b.route_id
    join public.ride_groups g on g.id = r.group_id
    join public.stops pu on pu.id = b.pickup_stop_id
    join public.stops dr on dr.id = b.dropoff_stop_id
    join public.profiles d on d.id = r.driver_id
    left join public.profiles pa on pa.id = b.passenger_id
    where public.departure_at(b.ride_date, r.out_time) > now()
      and (k.kind <> 'booked'
           or (b.status = 'active'
               and not exists (select 1 from public.ride_exceptions x
                               where x.route_id = b.route_id and x.ride_date = b.ride_date and x.cancelled)))
  )
  select array_agg(i.id order by i.id), i.kind::text, p.full_name, p.email,
         jsonb_agg(i.ride order by i.ride_date, i.out_time, i.id)
  from items i
  join public.profiles p on p.id = i.recipient
  where p.email <> '' and p.ride_emails_enabled
  group by i.recipient, i.kind, p.full_name, p.email;
end;
$$;

revoke execute on function public.claim_ride_emails from anon, authenticated, public;
grant execute on function public.claim_ride_emails to service_role;

-- ─── Linking the obvious pairs already published (spec §7.2) ─────────────────

-- The same rules as supabase/snippets/return_trip_pairs_dry_run.sql: same
-- driver, both current, groups that are exact reverses, same kind, the same
-- weekdays (recurring) or date (one-time), different times — and the match is
-- unique on both sides. The earlier is the outbound. Routes already linked are
-- left alone, so running it again links nothing twice. p_driver_id limits it
-- to one driver's routes (the tests). Returns how many pairs it linked. For
-- maintenance only: run once below, and by the service role.
create or replace function public.link_obvious_route_pairs(p_driver_id uuid default null)
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  v_linked integer;
begin
  with eligible as (
    select r.* from public.routes r
    where r.pair_id is null and public.route_is_current(r)
      and (p_driver_id is null or r.driver_id = p_driver_id)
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
  ),
  pairs as materialized (
    select c.a_id as out_id, c.b_id as return_id, gen_random_uuid() as pair
    from counted c
    join public.routes a on a.id = c.a_id
    join public.routes b on b.id = c.b_id
    where c.a_count = 1 and c.b_count = 1 and a.out_time < b.out_time
  )
  update public.routes r
  set pair_id = p.pair, leg = case when r.id = p.out_id then 'out' else 'return' end
  from pairs p
  where r.id in (p.out_id, p.return_id);

  get diagnostics v_linked = row_count;
  return v_linked / 2;
end;
$$;

revoke execute on function public.link_obvious_route_pairs from anon, authenticated, public;
grant execute on function public.link_obvious_route_pairs to service_role;

select public.link_obvious_route_pairs();
