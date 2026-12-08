import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { MyBooking, RideAlert, RideDetails, RideGroup, RideKind, RideSummary, Stop } from "@/lib/rides/types";
import { clockOf } from "@/lib/utils/dates";
import { asRecentSearch, MAX_RECENT_SEARCHES, type RecentSearch } from "@/lib/rides/recentSearches";

// Data Access Layer for rides. All reads go through Postgres functions
// (supabase/migrations/0002_rides.sql) that check auth.uid() themselves.

// Wrapped in cache() so the search's filter bar and its results share one
// lookup per request.
export const getRideGroups = cache(async (): Promise<RideGroup[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("ride_groups")
    .select("id, origin, destination, origin_city, origin_place_id, destination_city, destination_place_id")
    .eq("is_active", true)
    .order("origin")
    .order("destination");
  return data ?? [];
});

type SearchFilters = {
  groupIds?: string[]; // any of these groups; none = all
  date?: string;
  kind?: RideKind;
  from?: string; // "HH:MM": rides leaving at or after this time…
  to?: string; //  …and at or before this one
};

export async function searchRides({ groupIds = [], ...filters }: SearchFilters): Promise<RideSummary[]> {
  if (groupIds.length <= 1) return searchGroup(groupIds[0] ?? null, filters);
  // search_rides takes one group, so search each and merge in its order (date, then time).
  const results = await Promise.all(groupIds.map((id) => searchGroup(id, filters)));
  return results
    .flat()
    .sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.out_time.localeCompare(b.out_time));
}

async function searchGroup(groupId: string | null, filters: Omit<SearchFilters, "groupIds">): Promise<RideSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("search_rides", {
    p_group_id: groupId,
    p_date: filters.date ?? null,
    p_kind: filters.kind ?? null,
    p_from_time: filters.from ?? null,
    p_to_time: filters.to ? minuteAfter(filters.to) : null,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as RideSummary[];
}

// The minute after "HH:MM" (search_rides' upper bound is exclusive); null after 23:59.
function minuteAfter(time: string) {
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 1;
  return minutes >= 24 * 60 ? null : clockOf(minutes);
}

// Her recent searches (search_history, 0050; the table's rules show her her
// own only): the latest first, none whose date has passed.
export async function getRecentSearches(today: string): Promise<RecentSearch[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("search_history")
    .select("origins, destinations, ride_date, depart_from, depart_to, kind")
    .or(`ride_date.is.null,ride_date.gte.${today}`)
    .order("searched_at", { ascending: false })
    .limit(MAX_RECENT_SEARCHES);
  type Row = { origins: string[]; destinations: string[]; ride_date: string | null; depart_from: string | null; depart_to: string | null; kind: RideKind | null };
  return ((data ?? []) as Row[]).map((row) =>
    asRecentSearch({
      origins: row.origins,
      destinations: row.destinations,
      date: row.ride_date ?? undefined,
      from: row.depart_from?.slice(0, 5),
      to: row.depart_to?.slice(0, 5),
      kind: row.kind ?? undefined,
    }),
  );
}

// The dates a route runs in the coming week, as search lists them (departed
// and cancelled dates left out) — for switching days on the ride page.
// The dates some routes run in the coming week, as search lists them (departed
// and cancelled dates left out) — for switching days on the ride page. A route
// and the other leg of its return trip share one search.
export async function getRouteDates(...routeIds: string[]): Promise<RideSummary[]> {
  return (await searchRides({})).filter((ride) => routeIds.includes(ride.route_id));
}

// A route's current stops, in the order the driver set.
export async function getRouteStops(routeId: string): Promise<Stop[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("stops")
    .select("id, kind, label, lat, lng")
    .eq("route_id", routeId)
    .eq("is_active", true)
    .order("position");
  return (data ?? []) as Stop[];
}

export async function getRide(routeId: string, date: string) {
  const supabase = await createClient();
  const [{ data: rows }, stops] = await Promise.all([
    supabase.rpc("get_ride", { p_route_id: routeId, p_date: date }),
    getRouteStops(routeId),
  ]);
  const ride = (rows as RideDetails[] | null)?.[0];
  if (!ride) return null;
  return { ride, stops };
}

// Her ride alerts that haven't expired (ride_alerts, 0051; the table's rules
// show her her own only), oldest first. Expired ones are deleted on the next
// email run; until then they're left out here.
export async function getMyAlerts(): Promise<RideAlert[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ride_alerts")
    .select("id, origins, destinations, start_date, end_date, from_time, until_time, expires_at")
    .gt("expires_at", new Date().toISOString())
    .order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as RideAlert[];
}

export async function getMyBookings(): Promise<MyBooking[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_bookings");
  if (error) throw new Error(error.message);
  return (data ?? []) as MyBooking[];
}
