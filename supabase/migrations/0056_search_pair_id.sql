-- YourWay — search_rides returns each route's pair_id, so search can show the
-- two legs of a return trip side by side, the outbound first, placed as one.
-- Run after 0055_return_trips.sql. Safe to run again.

-- A function's result type can't change in place: dropped and recreated.
drop function if exists public.search_rides(uuid, date, text, time, time);

-- As in 0055, plus pair_id: shared by the two legs of a return trip, null for
-- a standalone route.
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
  pair_id       uuid,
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
         r.price, r.notes, r.leg, r.pair_id,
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

revoke execute on function public.search_rides from anon, public;
grant execute on function public.search_rides to authenticated;
